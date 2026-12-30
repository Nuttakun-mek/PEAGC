-- Telling learners about places they can take (ประกาศที่ว่าง), in the app and on their phone.
--
--   hh69.cohorts.announce_free_places   project switch, off by default: when a learner cancels (or is
--                                       moved out of) a class and the place is still free after the
--                                       waiting list has had its turn, the learners who could take it
--                                       themselves are told.
--   hh69.cohorts.announce_new_classes   project switch, off by default: a make-up class opened by an
--                                       instructor (or added by staff) is announced the same way.
--   hh69.place_alert_optouts            a learner who does not want these notices (one row per
--                                       application, set from their own board).
--   hh69.place_alerts                   what was announced, when and to how many (staff, history).
--
-- Who is told: active learners of the project linked to a member with a login, who could take the
-- class themselves right now: the class is in their own run (or is a make-up class open to the whole
-- project), they are not in it and have no class at the same time, and they have credit left or a
-- class they could still move out of. Never the learner who just left it. Test projects are never
-- announced. First come, first served: the notice gives nobody a place.
--
-- No flood: one notice per member while it is unread and under 30 minutes old; places freed or
-- opened meanwhile are added to it as lines (at most 5, then "and more"), so a phone rings once.
--
-- A notice that cannot be written never undoes the cancel or the new class.
--
-- claim_push_notification also hands out the notification's own page (metadata.link), so tapping
-- the phone notice opens the board with the free places instead of the inbox.
--
-- Safe with the code before it: new columns default off, new objects only, and the claim gains a
-- column the old code ignores. Apply before deploying the code that uses it.

alter table hh69.cohorts
  add column if not exists announce_free_places boolean not null default false,
  add column if not exists announce_new_classes boolean not null default false;

create table if not exists hh69.place_alert_optouts (
  booking_id uuid primary key references hh69.bookings(id) on delete cascade,
  created_at timestamptz not null default now()
);
comment on table hh69.place_alert_optouts is 'learners (by application) who turned off notices about free places';
alter table hh69.place_alert_optouts enable row level security;
revoke all on hh69.place_alert_optouts from public, anon, authenticated;
grant all on hh69.place_alert_optouts to service_role;

create table if not exists hh69.place_alerts (
  id uuid primary key default gen_random_uuid(),
  cohort_id uuid not null references hh69.cohorts(id) on delete cascade,
  session_id uuid references hh69.sessions(id) on delete set null,
  cause text not null check (cause in ('freed', 'new')),
  free_places integer not null,
  reached integer not null default 0,
  created_at timestamptz not null default clock_timestamp()
);
comment on table hh69.place_alerts is 'free places announced to learners: the class, why, and how many members were told';
create index if not exists place_alerts_cohort on hh69.place_alerts (cohort_id, created_at desc);
create index if not exists place_alerts_session on hh69.place_alerts (session_id);
alter table hh69.place_alerts enable row level security;
revoke all on hh69.place_alerts from public, anon, authenticated;
grant select on hh69.place_alerts to authenticated;
grant all on hh69.place_alerts to service_role;
drop policy if exists place_alerts_select on hh69.place_alerts;
create policy place_alerts_select on hh69.place_alerts for select to authenticated using ((select hh69.is_admin()));

-- Tells the learners who could take a place in this class now. cause: 'freed' (someone left it) or
-- 'new' (a make-up class just opened). Returns how many members were told (new notice or a line
-- added to an unread one).
create or replace function hh69.announce_place(target_session uuid, cause text, skip_booking uuid default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  free integer;
  line text;
  person record;
  earlier record;
  shown integer;
  reached integer := 0;
begin
  if cause is null or cause not in ('freed', 'new') then return 0; end if;
  select x.id, x.cohort_id, x.round_id, x.kind, x.is_extra, x.status, x.starts_at, x.ends_at, x.capacity,
         coalesce(x.coach_name, r.coach) as coach, coalesce(x.location, r.location) as location,
         c.club_id, c.title, c.is_test, c.session_count, c.self_move_enabled, c.waitlist_enabled, c.makeup_self_book_enabled,
         c.waitlist_auto_hours, c.cancel_cutoff_hours, c.announce_free_places, c.announce_new_classes
    into s
    from hh69.sessions x
    join hh69.cohorts c on c.id = x.cohort_id
    left join hh69.rounds r on r.id = x.round_id
   where x.id = target_session;
  if s.id is null or s.club_id is null or s.is_test or s.status <> 'scheduled' or s.is_extra then return 0; end if;
  if (cause = 'freed' and not s.announce_free_places) or (cause = 'new' and not s.announce_new_classes) then return 0; end if;
  -- Only what learners can take themselves (the same doors as public.my_take_class).
  if s.round_id is null then
    if s.kind <> 'makeup' or not s.makeup_self_book_enabled then return 0; end if;
  elsif not (s.self_move_enabled or s.waitlist_enabled) then
    return 0;
  end if;
  if s.starts_at - make_interval(hours => s.waitlist_auto_hours) <= now() then return 0; end if;
  free := s.capacity - (select count(*)::int from hh69.seats st where st.session_id = s.id and st.status <> 'cancelled');
  if free <= 0 then return 0; end if;

  line := case when cause = 'new' then 'คาบสำรองเปิดใหม่ ' when s.round_id is null then 'คาบสำรองมีที่ว่าง ' else 'มีที่ว่างจากการยกเลิก ' end
       || hh69._when(s.starts_at) || coalesce(' · ' || nullif(btrim(s.coach), ''), '') || ' · ว่าง ' || free || ' ที่';

  for person in
    select distinct on (m.id) m.id as member_id, b.id as booking_id
      from hh69.bookings b
      join public.lesson_applicant_links l on l.booking_id = b.id and l.status = 'linked'
      join public.members m on m.id = l.member_id and m.club_id = s.club_id and m.archived_at is null and m.status = 'active' and m.user_id is not null
     where b.cohort_id = s.cohort_id and b.cancelled_at is null and b.anonymized_at is null
       and b.id is distinct from skip_booking
       and not exists (select 1 from hh69.place_alert_optouts o where o.booking_id = b.id)
       and (s.round_id is null or (b.round_id is not null and hh69._same_run(b.round_id, s.round_id)))
       -- not in it, and nothing at the same time
       and not exists (select 1 from hh69.seats st join hh69.sessions o on o.id = st.session_id
                        where st.booking_id = b.id and st.status <> 'cancelled' and o.status = 'scheduled'
                          and o.starts_at < s.ends_at and s.starts_at < o.ends_at)
       -- credit left, or a class they could still move out of
       and (s.session_count - hh69.seats_used(b.id) > 0
            or exists (select 1 from hh69.seats st join hh69.sessions o on o.id = st.session_id
                        where st.booking_id = b.id and st.status = 'booked' and not o.is_extra and o.status = 'scheduled'
                          and o.starts_at - make_interval(hours => s.cancel_cutoff_hours) > now()))
     order by m.id, b.created_at desc
  loop
    select n.id, n.metadata into earlier from public.member_notifications n
     where n.member_id = person.member_id and n.read_at is null and n.created_at > now() - interval '30 minutes'
       and n.metadata->>'trigger' = 'hh69.place_open' and n.metadata->>'cohort_id' = s.cohort_id::text
     order by n.created_at desc limit 1
     for update;
    if earlier.id is not null then
      if not coalesce(earlier.metadata->'sessions', '[]'::jsonb) ? s.id::text then
        shown := jsonb_array_length(coalesce(earlier.metadata->'sessions', '[]'::jsonb));
        update public.member_notifications n
           set body = case when shown < 5 then n.body || E'\n' || line
                           when shown = 5 then n.body || E'\nและคาบอื่นอีก ดูทั้งหมดในหน้าย้ายหรือยกเลิกคาบเรียน'
                           else n.body end,
               metadata = jsonb_set(n.metadata, '{sessions}', coalesce(n.metadata->'sessions', '[]'::jsonb) || to_jsonb(s.id::text)),
               updated_at = now()
         where n.id = earlier.id;
        reached := reached + 1;
      end if;
    else
      insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body, status, metadata)
      values (s.club_id, person.member_id, 'system', 'lesson_offer', 'มีที่ว่างให้ลงเรียน: ' || s.title, line, 'queued',
              jsonb_build_object('booking_id', person.booking_id, 'cohort_id', s.cohort_id, 'sessions', jsonb_build_array(s.id::text),
                'link', '/member/classes/move#open-' || person.booking_id, 'trigger', 'hh69.place_open'));
      reached := reached + 1;
    end if;
  end loop;

  insert into hh69.place_alerts (cohort_id, session_id, cause, free_places, reached) values (s.cohort_id, s.id, cause, free, reached);
  return reached;
exception when others then
  raise warning 'hh69 place notice for class %: %', target_session, sqlerrm;
  return 0;
end;
$$;
revoke all on function hh69.announce_place(uuid, text, uuid) from public, anon, authenticated;
grant execute on function hh69.announce_place(uuid, text, uuid) to service_role;

-- A place freed by a cancel: the queue first (as before), then whoever wants it.
CREATE OR REPLACE FUNCTION hh69.on_place_free()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  other record;
begin
  begin
    if tg_table_name = 'seats' then
      perform hh69.fill_session(new.session_id);
      -- This learner has a credit or an evening more: places they were passed over for may suit them now.
      for other in select w.session_id from hh69.waits w where w.booking_id = new.booking_id and w.status = 'waiting' and w.session_id <> new.session_id order by w.created_at loop
        perform hh69.fill_session(other.session_id);
      end loop;
    elsif tg_table_name = 'sessions' then perform hh69.fill_session(new.id);
    elsif tg_table_name = 'cohorts' then perform hh69.sweep_waits(new.id);
    else
      perform hh69._lock_places();
      -- A bigger group: its classes first, or the queue would move into full ones.
      if new.capacity > old.capacity then
        update hh69.sessions set capacity = new.capacity, updated_at = now()
         where round_id = new.id and kind = 'regular' and status = 'scheduled' and starts_at > now() and capacity < new.capacity;
      end if;
      perform hh69.fill_round(new.id);
    end if;
  exception when others then
    -- The change itself stands; the daily sweep tries the queue again.
    raise warning 'hh69 queue after % %: %', tg_table_name, new.id, sqlerrm;
  end;
  -- Still free after the queue: tell the others (never the one who left).
  if tg_table_name = 'seats' then
    perform hh69.announce_place(new.session_id, 'freed', new.booking_id);
  end if;
  return null;
end;
$function$;

-- Staff add a make-up class: announced like one an instructor opens.
CREATE OR REPLACE FUNCTION hh69.create_makeup_session(target_cohort uuid, starts timestamp with time zone, ends timestamp with time zone, coach uuid DEFAULT NULL::uuid, place text DEFAULT NULL::text, seats smallint DEFAULT 2)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  new_id uuid;
begin
  if not hh69.is_admin() then raise exception 'FORBIDDEN' using errcode = 'P0001'; end if;
  if not exists (select 1 from hh69.cohorts where id = target_cohort) then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  insert into hh69.sessions (cohort_id, kind, starts_at, ends_at, capacity, min_to_run, coach_id, coach_name, location, created_by)
  values (target_cohort, 'makeup', starts, ends, greatest(seats, 1), least(2, greatest(seats, 1)), coach,
          (select coalesce(lc.nickname, lc.full_name) from public.lesson_coaches lc where lc.id = coach), place, (select auth.uid()))
  returning id into new_id;
  perform hh69.announce_place(new_id, 'new');
  return new_id;
end;
$function$;

-- The learner turns the notices about free places on or off (for this application).
create or replace function public.my_place_alerts(target_booking uuid, wanted boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if wanted is null or not hh69._is_mine(target_booking) then raise exception 'FORBIDDEN'; end if;
  if wanted then
    delete from hh69.place_alert_optouts where booking_id = target_booking;
  else
    insert into hh69.place_alert_optouts (booking_id) values (target_booking) on conflict (booking_id) do nothing;
  end if;
  return wanted;
end;
$$;
revoke all on function public.my_place_alerts(uuid, boolean) from public, anon;
grant execute on function public.my_place_alerts(uuid, boolean) to authenticated, service_role;

-- The tap on a phone notice opens the notification's own page.
drop function if exists public.claim_push_notification(uuid);
create or replace function public.claim_push_notification(p_id uuid)
returns table (subject text, body text, notification_type text, endpoint text, p256dh text, auth text, link text)
language plpgsql security definer set search_path = '' as $$
declare
  claimed record;
begin
  update public.member_notifications n set push_sent_at = now()
   where n.id = p_id and n.push_sent_at is null and n.created_at > now() - interval '10 minutes'
  returning n.member_id, n.subject, n.body, n.notification_type, n.metadata->>'link' as link into claimed;
  if claimed.member_id is null then return; end if;
  return query
    select claimed.subject, claimed.body, claimed.notification_type, s.endpoint, s.p256dh, s.auth, claimed.link
      from public.members m join public.push_subscriptions s on s.user_id = m.user_id
     where m.id = claimed.member_id;
end;
$$;
revoke all on function public.claim_push_notification(uuid) from public, anon, authenticated;
grant execute on function public.claim_push_notification(uuid) to service_role;

-- The instructor opens a make-up class: as before, and the learners hear about it.
CREATE OR REPLACE FUNCTION public.coach_open_project_class(target_cohort uuid, p_date date, p_start time without time zone, p_end time without time zone, p_seats integer, p_place text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  told integer;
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
  -- Learners who could take it hear about it (when the project announces new classes).
  told := hh69.announce_place(made, 'new');
  return json_build_object('id', made, 'told', told);
end;
$function$;

-- The learner's board: as before, plus the notices about free places.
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
    -- notices about free places: what the project sends, and whether this learner turned them off
    'alerts', jsonb_build_object('free', c.announce_free_places, 'new', c.announce_new_classes,
      'off', exists (select 1 from hh69.place_alert_optouts o where o.booking_id = b.id)),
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
