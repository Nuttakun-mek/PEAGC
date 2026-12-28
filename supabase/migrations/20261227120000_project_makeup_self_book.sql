-- Make-up classes learners book themselves, and instructors opening them (คาบสำรอง).
--
--   hh69.cohorts.makeup_self_book_enabled  project switch, off by default: learners of the project
--                                          take a seat in a make-up class themselves, with the
--                                          credit they have left, like any class they pick
--   hh69.sessions.opened_by_coach          the class was opened by its instructor
--
--   public.my_take_class      a make-up class (no group, not an extra class) is open to the whole
--                             project while the switch is on: same checks as any class (credit
--                             left, not already in it, no class at the same time, not too close to
--                             the start), no queue. The seat counts once against the credit, a
--                             cancel gives it back by the project's usual rule (my_cancel_class).
--                             Regular classes keep the group rule (own run only).
--   public.my_class_boards    lists those make-up classes on the learner's board.
--   public.coach_open_project_class(...)  the signed-in instructor opens a make-up class of a
--                             project that has the switch on (club switch coach_self_open too),
--                             taught by themselves. Same clash checks as their own rounds.
--   public.coach_remove_project_class(id) takes it back while nobody is in it and it has not started.
--   public.my_opened_project_classes()     the instructor's own opened classes still to come.
--
-- Existing data keeps working: the switch is off for every project, so boards and answers stay as
-- they are until staff turn it on.

alter table hh69.cohorts
  add column if not exists makeup_self_book_enabled boolean not null default false;
alter table hh69.sessions
  add column if not exists opened_by_coach boolean not null default false;

-- ---------- learners ----------
CREATE OR REPLACE FUNCTION public.my_take_class(target_booking uuid, target_session uuid, give_up uuid DEFAULT NULL::uuid, queue boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  b record;
  sess record;
  problem text;
begin
  if not hh69._is_mine(target_booking) then return 'forbidden'; end if;
  select bk.id, bk.cohort_id into b from hh69.bookings bk where bk.id = target_booking;
  perform hh69._lock_places();
  select s.id, s.cohort_id, s.round_id, s.kind, s.is_extra, s.starts_at, s.capacity, c.self_move_enabled, c.waitlist_enabled, c.waitlist_auto_hours, c.max_waits,
         c.makeup_self_book_enabled into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session for update of s;
  if sess.id is null or sess.cohort_id <> b.cohort_id then return 'not-found'; end if;
  if sess.round_id is null then
    -- A make-up class: open to the whole project with the credit left, no queue (staff seat people past it).
    if sess.kind <> 'makeup' or sess.is_extra then return 'other-run'; end if;
    if not sess.makeup_self_book_enabled then return 'disabled'; end if;
    problem := hh69._class_problem(target_booking, target_session, give_up);
    if problem is not null then return problem; end if;
    if sess.starts_at - make_interval(hours => sess.waitlist_auto_hours) < now() then return 'too-late'; end if;
    if (select count(*) from hh69.seats st where st.session_id = target_session and st.status <> 'cancelled') >= sess.capacity then return 'full'; end if;
    return hh69._take_class(target_booking, target_session, give_up, 'self');
  end if;
  if not (sess.self_move_enabled or sess.waitlist_enabled) then return 'disabled'; end if;
  if not hh69._same_run((select bk.round_id from hh69.bookings bk where bk.id = target_booking), sess.round_id) then return 'other-run'; end if;
  -- Whoever is ahead in line and can have it goes first.
  perform hh69.fill_session(target_session);
  problem := hh69._class_problem(target_booking, target_session, give_up);
  if problem is not null then return problem; end if;
  if sess.starts_at - make_interval(hours => sess.waitlist_auto_hours) < now() then return 'too-late'; end if;

  if (select count(*) from hh69.seats st where st.session_id = target_session and st.status <> 'cancelled') < sess.capacity then
    return hh69._take_class(target_booking, target_session, give_up, 'self');
  end if;
  if not queue or not sess.waitlist_enabled then return 'full'; end if;
  if exists (select 1 from hh69.waits w where w.session_id = target_session and w.booking_id = target_booking and w.status = 'waiting') then return 'already-waiting'; end if;
  if hh69._live_waits(target_booking) >= sess.max_waits then return 'max-waits'; end if;
  insert into hh69.waits (cohort_id, booking_id, session_id, give_up_seat) values (b.cohort_id, target_booking, target_session, give_up);
  return 'waiting';
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_class_boards()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'booking_id', b.id, 'project', c.title, 'round_id', b.round_id, 'session_count', c.session_count,
    'credit', c.session_count - hh69.seats_used(b.id),
    'waits', hh69._live_waits(b.id),
    'rules', jsonb_build_object('self_move', c.self_move_enabled, 'self_cancel', c.self_cancel_enabled, 'waitlist', c.waitlist_enabled,
      'move_scope', c.move_scope, 'move_cutoff_hours', c.move_cutoff_hours, 'waitlist_auto_hours', c.waitlist_auto_hours,
      'max_waits', c.max_waits, 'cancel_cutoff_hours', c.cancel_cutoff_hours, 'makeup_self_book', c.makeup_self_book_enabled),
    'groups', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'starts_at', r.starts_at, 'ends_at', r.ends_at, 'weekdays', to_jsonb(hh69._round_days(r.id)), 'coach', r.coach, 'location', r.location,
        'capacity', r.capacity, 'own', r.id = b.round_id,
        -- places kept for people ahead in line count as taken
        'taken', case when r.id = b.round_id then r.booked else least(r.capacity, r.booked + hh69._held_places(r.id, b.id)) end,
        -- classes of the group that are full on their own: not theirs after a move
        'full_classes', (select count(*) from hh69.sessions s where s.round_id = r.id and s.status = 'scheduled' and s.starts_at > now()
                            and not exists (select 1 from hh69.seats x where x.session_id = s.id and x.booking_id = b.id and x.status <> 'cancelled')
                            and (select count(*) from hh69.seats x where x.session_id = s.id and x.status <> 'cancelled') >= s.capacity),
        'next_at', (select min(s.starts_at) from hh69.sessions s where s.round_id = r.id and s.status = 'scheduled' and s.starts_at > now()),
        'waiting', (select count(*) from hh69.waits w where w.round_id = r.id and w.status = 'waiting'),
        'my_wait', (select jsonb_build_object('id', w.id, 'position', (select count(*) from hh69.waits o where o.round_id = r.id and o.status = 'waiting' and (o.created_at, o.id) <= (w.created_at, w.id)))
                      from hh69.waits w where w.round_id = r.id and w.booking_id = b.id and w.status = 'waiting'),
        -- null: can move there now (if it has a place)
        'problem', case when r.id = b.round_id then null else hh69._group_problem(b.id, r.id) end) order by r.starts_at, r.id), '[]'::jsonb)
      from hh69.rounds r where r.cohort_id = c.id
        and (hh69._same_run(b.round_id, r.id) or exists (select 1 from hh69.waits w where w.round_id = r.id and w.booking_id = b.id and w.status = 'waiting'))),
    'classes', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'round_id', s.round_id, 'session_index', s.session_index, 'kind', s.kind, 'is_extra', s.is_extra, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
        'coach', coalesce(s.coach_name, r.coach), 'location', coalesce(s.location, r.location),
        'capacity', s.capacity, 'taken', (select count(*) from hh69.seats x where x.session_id = s.id and x.status <> 'cancelled'),
        'waiting', (select count(*) from hh69.waits w where w.session_id = s.id and w.status = 'waiting'),
        'my_seat', st.id,
        -- until when cancelling (or moving out) gives the credit back
        'free_until', case when st.id is not null then s.starts_at - make_interval(hours => c.cancel_cutoff_hours) end,
        -- until when the system hands out places in it
        'open_until', s.starts_at - make_interval(hours => c.waitlist_auto_hours),
        'my_wait', (select jsonb_build_object('id', w.id, 'give_up_seat', w.give_up_seat, 'position', (select count(*) from hh69.waits o where o.session_id = s.id and o.status = 'waiting' and (o.created_at, o.id) <= (w.created_at, w.id)))
                      from hh69.waits w where w.session_id = s.id and w.booking_id = b.id and w.status = 'waiting')) order by s.starts_at, s.id), '[]'::jsonb)
      from hh69.sessions s
      left join hh69.rounds r on r.id = s.round_id
      left join hh69.seats st on st.session_id = s.id and st.booking_id = b.id and st.status = 'booked'
      where s.cohort_id = c.id and s.status = 'scheduled' and s.starts_at > now()
        and (st.id is not null or (s.round_id is not null and hh69._same_run(b.round_id, s.round_id))
             -- make-up classes (not extra ones) are open to the whole project when staff allow it
             or (s.round_id is null and s.kind = 'makeup' and not s.is_extra and c.makeup_self_book_enabled)
             or exists (select 1 from hh69.waits w where w.session_id = s.id and w.booking_id = b.id and w.status = 'waiting')))
  ) order by b.created_at desc), '[]'::jsonb)
    from public.members m
    join public.lesson_applicant_links l on l.member_id = m.id and l.status = 'linked'
    join hh69.bookings b on b.id = l.booking_id and b.cancelled_at is null and b.anonymized_at is null
    join hh69.cohorts c on c.id = b.cohort_id
   where m.user_id = (select auth.uid()) and m.archived_at is null and m.status = 'active';
$function$;

-- ---------- instructors ----------
create or replace function public.coach_open_project_class(
  target_cohort uuid,
  p_date date,
  p_start time,
  p_end time,
  p_seats integer,
  p_place text default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  proj record;
  coach record;
  rules record;
  place text := nullif(btrim(coalesce(p_place, '')), '');
  today date := (now() at time zone 'Asia/Bangkok')::date;
  starts timestamptz;
  ends timestamptz;
  made uuid;
begin
  if me is null then raise exception 'FORBIDDEN'; end if;
  select c.id, c.club_id, c.title, c.makeup_self_book_enabled into proj
    from hh69.cohorts c where c.id = target_cohort and c.is_published;
  if proj.id is null then raise exception 'NO_PROJECT'; end if;
  select lc.id, coalesce(nullif(btrim(lc.nickname), ''), lc.full_name) as label into coach
    from public.lesson_coaches lc
   where lc.club_id = proj.club_id and lc.user_id = me and lc.archived_at is null and lc.status = 'active'
   order by lc.created_at limit 1;
  if coach.id is null then raise exception 'NO_COACH'; end if;

  select coalesce(s.coach_self_open, false) as open, coalesce(s.coach_open_days_ahead, 60) as days_ahead,
         least(coalesce(s.coach_open_max_seats, 6), 20) as max_seats
    into rules
    from (select 1) one
    left join public.lesson_booking_settings s on s.club_id = proj.club_id;
  if not rules.open then raise exception 'COACH_OPEN_OFF'; end if;
  if not proj.makeup_self_book_enabled then raise exception 'MAKEUP_OFF'; end if;

  if p_date is null or p_start is null or p_end is null then raise exception 'INVALID_DATE'; end if;
  if p_end <= p_start or p_end - p_start < interval '30 minutes' or p_end - p_start > interval '4 hours' then
    raise exception 'INVALID_TIME';
  end if;
  starts := (p_date + p_start) at time zone 'Asia/Bangkok';
  ends := (p_date + p_end) at time zone 'Asia/Bangkok';
  if starts <= now() then raise exception 'SLOT_PAST'; end if;
  if p_date > today + rules.days_ahead then raise exception 'TOO_FAR' using detail = rules.days_ahead::text; end if;
  if p_seats is null or p_seats < 1 or p_seats > rules.max_seats then raise exception 'INVALID_SEATS' using detail = rules.max_seats::text; end if;
  if char_length(place) > 200 then raise exception 'TEXT_TOO_LONG'; end if;

  if exists (select 1 from public.lesson_closures x where x.club_id = proj.club_id and x.closure_date = p_date and x.venue_id is null) then
    raise exception 'DAY_CLOSED';
  end if;
  if public._coach_away_day(coach.id, p_date) then raise exception 'OWN_AWAY'; end if;

  -- Same lock as coach_open_lesson_slot: one instructor's opens wait for each other.
  perform pg_advisory_xact_lock(hashtextextended('coach_open:' || coach.id::text, 0));
  if exists (
    select 1 from public.lesson_slots l
     where l.coach_id = coach.id and l.lesson_date = p_date and l.archived_at is null and l.status <> 'cancelled'
       and l.start_time < p_end and p_start < l.end_time
  ) then
    raise exception 'OWN_SLOT_CLASH';
  end if;
  if exists (
    select 1 from hh69.sessions s
     where s.coach_id = coach.id and s.status = 'scheduled' and s.starts_at < ends and starts < s.ends_at
  ) then
    raise exception 'OWN_CLASS_CLASH';
  end if;

  insert into hh69.sessions (cohort_id, kind, is_extra, starts_at, ends_at, capacity, min_to_run, coach_id, coach_name, location, created_by, opened_by_coach)
  values (proj.id, 'makeup', false, starts, ends, p_seats, 1, coach.id, coach.label, place, me, true)
  returning id into made;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (proj.club_id, me, 'project_class.opened_by_coach', 'hh69.sessions', made,
    jsonb_build_object('cohort_id', proj.id, 'coach_id', coach.id, 'starts_at', starts, 'ends_at', ends, 'capacity', p_seats, 'location', place),
    jsonb_build_object('source', 'rpc.coach_open_project_class'));
  perform hh69._tell_staff(proj.id, 'ผู้สอนเปิดคาบสำรอง',
    coach.label || ' เปิดคาบสำรอง ' || hh69._when(starts) || ' ' || p_seats || ' ที่ ผู้เรียนที่มีสิทธิ์เหลือลงเองได้', 'hh69.coach_opened_class');
  return json_build_object('id', made);
end;
$$;

create or replace function public.coach_remove_project_class(target_session uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  sess record;
begin
  if me is null then raise exception 'FORBIDDEN'; end if;
  perform hh69._lock_places();
  select s.id, s.cohort_id, s.status, s.starts_at, s.opened_by_coach, lc.user_id as coach_user, c.club_id into sess
    from hh69.sessions s
    join hh69.cohorts c on c.id = s.cohort_id
    left join public.lesson_coaches lc on lc.id = s.coach_id
   where s.id = target_session
   for update of s;
  if sess.id is null or sess.status <> 'scheduled' then raise exception 'NO_SESSION'; end if;
  if not sess.opened_by_coach or sess.coach_user is distinct from me then raise exception 'FORBIDDEN'; end if;
  if sess.starts_at <= now() then raise exception 'STARTED'; end if;
  -- A late cancel keeps the credit used: taking the class away would lose it for nothing.
  if exists (select 1 from hh69.seats st where st.session_id = sess.id and (st.status <> 'cancelled' or st.credit_kept))
     or exists (select 1 from hh69.waits w where w.session_id = sess.id and w.status = 'waiting') then
    raise exception 'HAS_BOOKINGS';
  end if;
  update hh69.sessions set status = 'cancelled', cancel_reason = 'ผู้สอนลบคาบที่เปิดเอง', updated_at = now() where id = sess.id;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (sess.club_id, me, 'project_class.removed_by_coach', 'hh69.sessions', sess.id,
    jsonb_build_object('status', 'scheduled'), jsonb_build_object('status', 'cancelled'),
    jsonb_build_object('source', 'rpc.coach_remove_project_class'));
  return json_build_object('id', sess.id);
end;
$$;

-- The instructor's own opened make-up classes still to come, with how many are in each, and the
-- projects they may open one for (empty when the club switch is off).
create or replace function public.my_opened_project_classes()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select lc.id, lc.club_id from public.lesson_coaches lc
     where lc.user_id = (select auth.uid()) and lc.archived_at is null and lc.status = 'active'
     order by lc.created_at limit 1
  )
  select jsonb_build_object(
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title) order by c.created_at desc)
        from hh69.cohorts c join me on me.club_id = c.club_id
        join public.lesson_booking_settings bs on bs.club_id = c.club_id and bs.coach_self_open
       where c.is_published and c.makeup_self_book_enabled), '[]'::jsonb),
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'project', c.title, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'capacity', s.capacity, 'location', s.location,
               'taken', (select count(*) from hh69.seats st where st.session_id = s.id and st.status <> 'cancelled'),
               'kept', (select count(*) from hh69.seats st where st.session_id = s.id and st.status = 'cancelled' and st.credit_kept))
             order by s.starts_at)
        from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id join me on me.id = s.coach_id
       where s.opened_by_coach and s.status = 'scheduled' and s.ends_at > now()), '[]'::jsonb));
$$;

revoke all on function public.coach_open_project_class(uuid, date, time, time, integer, text) from public, anon;
grant execute on function public.coach_open_project_class(uuid, date, time, time, integer, text) to authenticated, service_role;
revoke all on function public.coach_remove_project_class(uuid) from public, anon;
grant execute on function public.coach_remove_project_class(uuid) to authenticated, service_role;
revoke all on function public.my_opened_project_classes() from public, anon;
grant execute on function public.my_opened_project_classes() to authenticated, service_role;
