-- Classes outside a group's own schedule, make-up credit for an absence, and staff seeing the club
-- through a member's eyes.
--
--   * hh69.sessions.is_extra: a class given on top of the course. It takes no credit.
--   * hh69.seats.makeup_granted_at: staff gave this absence a make-up. That seat then no longer
--     counts against the learner's classes, so they can be put in another one. Once per absence.
--   * hh69.create_project_class: opens a class of a project and seats the chosen learners, all of
--     them or none (the answer names who does not fit and why).
--   * public.member_home_data: what a member's own functions return, for staff of their club.
--   * public.project_day: every project class of one day. Staff and instructors get every name; a
--     learner gets their own name, and of the other seats only that they are taken.
-- Nothing here changes existing rows.

alter table hh69.sessions add column if not exists is_extra boolean not null default false;
alter table hh69.sessions drop constraint if exists sessions_extra_is_makeup;
alter table hh69.sessions add constraint sessions_extra_is_makeup check (not is_extra or kind = 'makeup');

alter table hh69.seats
  add column if not exists makeup_granted_at timestamptz,
  add column if not exists makeup_granted_by uuid references auth.users(id) on delete set null;
alter table hh69.seats drop constraint if exists seats_makeup_only_absent;
alter table hh69.seats add constraint seats_makeup_only_absent check (makeup_granted_at is null or status = 'absent');

-- ---------- credit ----------
-- The one place that says which seats use up a learner's classes.
create or replace function hh69.seats_used(target_booking uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from hh69.seats st join hh69.sessions s on s.id = st.session_id
   where st.booking_id = target_booking and st.status <> 'cancelled' and st.makeup_granted_at is null and not s.is_extra;
$$;

create or replace view hh69.booking_credits with (security_invoker = true) as
select
  b.id as booking_id,
  b.cohort_id,
  c.session_count as required,
  count(st.id) filter (where st.status in ('attended', 'late') and not s.is_extra) as attended,
  count(st.id) filter (where st.status = 'late' and not s.is_extra) as late,
  count(st.id) filter (where st.status = 'absent' and not s.is_extra) as absent,
  count(st.id) filter (where st.status = 'booked' and s.starts_at > now() and not s.is_extra) as upcoming,
  count(st.id) filter (where st.status = 'booked' and s.starts_at <= now() and not s.is_extra) as awaiting_check_in,
  c.session_count - count(st.id) filter (where st.status <> 'cancelled' and st.makeup_granted_at is null and not s.is_extra) as remaining,
  count(st.id) filter (where st.status <> 'cancelled' and s.is_extra) as extra,
  count(st.id) filter (where st.makeup_granted_at is not null) as makeup_granted
from hh69.bookings b
join hh69.cohorts c on c.id = b.cohort_id
left join hh69.seats st on st.booking_id = b.id
left join hh69.sessions s on s.id = st.session_id
where b.cancelled_at is null and b.anonymized_at is null
group by b.id, b.cohort_id, c.session_count;

create or replace function hh69.seat_booking(target_booking uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  b record;
  credit integer;
  balance integer;
  n integer;
begin
  select bk.id, bk.round_id, bk.created_at, bk.group_since, c.session_count, c.title
    into b
    from hh69.bookings bk join hh69.cohorts c on c.id = bk.cohort_id
   where bk.id = target_booking and bk.cancelled_at is null and bk.anonymized_at is null;
  if b.id is null then return 0; end if;

  credit := b.session_count - hh69.seats_used(b.id);
  if credit <= 0 then return 0; end if;

  insert into hh69.seats (session_id, booking_id, source, created_by)
  select s.id, b.id, 'schedule', (select auth.uid())
    from hh69.sessions s
   where s.round_id = b.round_id and s.kind = 'regular' and s.status = 'scheduled'
     and case when b.group_since is null then s.ends_at > b.created_at else s.starts_at > b.group_since end
     and not exists (
       select 1 from hh69.seats x
        where x.session_id = s.id and x.booking_id = b.id
          and (x.status <> 'cancelled' or b.group_since is null or x.created_at >= b.group_since))
     and (select count(*) from hh69.seats x where x.session_id = s.id and x.status <> 'cancelled') < s.capacity
   order by s.starts_at
   limit credit;
  get diagnostics n = row_count;
  if n = 0 then return 0; end if;

  if not exists (select 1 from public.lesson_entitlement_events e where e.applicant_booking_id = b.id and e.event_type = 'granted') then
    perform hh69.record_event(b.id, 'granted', b.session_count, 'สิทธิ์เรียน ' || b.session_count || ' คาบ จากการสมัคร ' || b.title, b.title);
  else
    -- The course was made longer after the credit was granted: the history says so before it is spent.
    select coalesce(sum(e.delta_sessions), 0) into balance from public.lesson_entitlement_events e where e.applicant_booking_id = b.id;
    if balance <> credit then
      perform hh69.record_event(b.id, 'staff_adjustment', credit - balance, 'ปรับจำนวนครั้งของโครงการเป็น ' || b.session_count || ' ครั้ง', b.title);
    end if;
  end if;
  perform hh69.record_event(b.id, 'booked', -n, 'จัดลงคาบเรียนตามกลุ่ม ' || n || ' คาบ', b.title);
  return n;
end;
$$;

create or replace function hh69.book_seat(target_session uuid, target_booking uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  sess record;
  learner record;
  taken integer;
  remaining integer;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  select s.*, c.title as cohort_title, c.session_count into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session for update of s;
  if sess.id is null then return 'not-found'; end if;
  if sess.status <> 'scheduled' then return 'not-active'; end if;
  if sess.starts_at <= now() then return 'started'; end if;
  -- Lock the learner too: two staff placing the same learner in two different sessions at once
  -- would otherwise both see the last credit and spend it twice.
  select * into learner from hh69.bookings where id = target_booking for update;
  if learner.id is null or learner.cohort_id <> sess.cohort_id then return 'other-cohort'; end if;
  if learner.cancelled_at is not null or learner.anonymized_at is not null then return 'not-active'; end if;
  if exists (select 1 from hh69.seats where session_id = target_session and booking_id = target_booking and status <> 'cancelled') then
    return 'already-in';
  end if;
  select count(*) into taken from hh69.seats where session_id = target_session and status <> 'cancelled';
  if taken >= sess.capacity then return 'full'; end if;
  if not sess.is_extra then
    remaining := sess.session_count - hh69.seats_used(target_booking);
    if remaining <= 0 then return 'no-credit'; end if;
  end if;
  if exists (
    select 1 from hh69.seats st join hh69.sessions s on s.id = st.session_id
    where st.booking_id = target_booking and st.status <> 'cancelled' and s.status = 'scheduled'
      and tstzrange(s.starts_at, s.ends_at) && tstzrange(sess.starts_at, sess.ends_at)
  ) then
    return 'overlap';
  end if;

  insert into hh69.seats (session_id, booking_id, source, created_by)
  values (target_session, target_booking, case when sess.kind = 'makeup' then 'makeup' else 'refill' end, (select auth.uid()));
  perform hh69.record_event(target_booking, 'booked', case when sess.is_extra then 0 else -1 end,
    case when sess.is_extra then 'เข้าคาบพิเศษ (ไม่ตัดสิทธิ์) ' when sess.kind = 'makeup' then 'จองคาบสำรอง ' else 'เข้าเรียนแทนที่นั่งว่าง ' end
      || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI'), sess.cohort_title);
  return 'booked';
end;
$$;

create or replace function hh69.cancel_seat(target_seat uuid, why text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  seat record;
  sess record;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  select * into seat from hh69.seats where id = target_seat for update;
  if seat.id is null then return 'not-found'; end if;
  if seat.status <> 'booked' then return 'not-booked'; end if;
  select s.*, c.title as cohort_title into sess from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = seat.session_id;
  update hh69.seats set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), note = left(why, 300), updated_at = now()
    where id = target_seat;
  perform hh69.record_event(seat.booking_id, 'cancel_credit_returned', case when sess.is_extra then 0 else 1 end,
    'ยกเลิกคาบ ' || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI') || coalesce(': ' || why, ''), sess.cohort_title);
  return 'cancelled';
end;
$$;

create or replace function hh69.cancel_session(target_session uuid, why text default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sess record;
  seat record;
  n integer := 0;
begin
  if not hh69.is_admin() then raise exception 'FORBIDDEN' using errcode = 'P0001'; end if;
  select s.*, c.title as cohort_title into sess from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session for update of s;
  if sess.id is null or sess.status <> 'scheduled' then return 0; end if;
  update hh69.sessions set status = 'cancelled', cancel_reason = left(why, 300), updated_at = now() where id = target_session;
  for seat in select * from hh69.seats where session_id = target_session and status = 'booked' loop
    update hh69.seats set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), note = 'คาบถูกยกเลิก', updated_at = now() where id = seat.id;
    perform hh69.record_event(seat.booking_id, 'session_cancelled_credit_returned', case when sess.is_extra then 0 else 1 end,
      'คาบ ' || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI') || ' ถูกยกเลิก' || coalesce(': ' || why, ''), sess.cohort_title);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------- attendance ----------
create or replace function hh69.mark_attendance(target_seat uuid, new_status text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  seat record;
  sess record;
  late_counts boolean;
begin
  if new_status not in ('attended', 'late', 'absent') then return 'invalid'; end if;
  -- The learner's application first, like the other functions that count credit.
  perform 1 from hh69.bookings where id = (select st.booking_id from hh69.seats st where st.id = target_seat) for update;
  select * into seat from hh69.seats where id = target_seat for update;
  if seat.id is null then return 'not-found'; end if;
  select s.*, c.late_counts_attended, c.title as cohort_title, c.session_count into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = seat.session_id;
  if not (hh69.is_admin() or hh69.is_session_coach(sess.id)) then return 'forbidden'; end if;
  if sess.status <> 'scheduled' or seat.status = 'cancelled' then return 'not-active'; end if;
  -- From 30 minutes before the start, not days ahead by mistake.
  if now() < sess.starts_at - interval '30 minutes' then return 'too-early'; end if;
  if seat.status = new_status then return 'unchanged'; end if;

  -- They came after all: the make-up credit given for this absence goes back, unless it is spent.
  if seat.makeup_granted_at is not null then
    if sess.session_count - hh69.seats_used(seat.booking_id) <= 0 then return 'makeup-used'; end if;
    update hh69.seats set makeup_granted_at = null, makeup_granted_by = null where id = target_seat;
    perform hh69.record_event(seat.booking_id, 'staff_adjustment', -1,
      'ถอนสิทธิ์ชดเชย (แก้การเช็กชื่อ) ' || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI'), sess.cohort_title);
  end if;

  update hh69.seats set status = new_status, checked_in_at = now(), checked_in_by = (select auth.uid()), updated_at = now() where id = target_seat;
  late_counts := coalesce(sess.late_counts_attended, true);
  perform hh69.record_event(
    seat.booking_id,
    case when new_status = 'attended' or (new_status = 'late' and late_counts) then 'attended' else 'absent' end,
    0,
    case new_status when 'attended' then 'มาเรียน' when 'late' then 'มาสาย' else 'ขาดเรียน' end
      || ' ' || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI')
      || case when seat.status <> 'booked' then ' (แก้ไขการเช็คชื่อ)' else '' end,
    sess.cohort_title);
  return 'marked';
end;
$$;

-- ---------- staff: make-up credit for an absence ----------
create or replace function hh69.grant_makeup(target_seat uuid, give boolean default true)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  seat record;
  sess record;
  label text;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  perform 1 from hh69.bookings where id = (select st.booking_id from hh69.seats st where st.id = target_seat) for update;
  select st.*, b.cancelled_at as left_at, b.anonymized_at into seat
    from hh69.seats st join hh69.bookings b on b.id = st.booking_id where st.id = target_seat for update of st;
  if seat.id is null then return 'not-found'; end if;
  if seat.left_at is not null or seat.anonymized_at is not null then return 'not-active'; end if;
  if seat.status <> 'absent' then return 'not-absent'; end if;
  select s.*, c.title as cohort_title, c.session_count into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = seat.session_id;
  if sess.is_extra then return 'extra-no-credit'; end if;
  if give = (seat.makeup_granted_at is not null) then return 'unchanged'; end if;
  -- Taking it back after it was used would leave the learner with more classes than the course has.
  if not give and sess.session_count - hh69.seats_used(seat.booking_id) <= 0 then return 'makeup-used'; end if;

  update hh69.seats
     set makeup_granted_at = case when give then now() end, makeup_granted_by = case when give then (select auth.uid()) end, updated_at = now()
   where id = target_seat;
  label := to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI');
  perform hh69.record_event(seat.booking_id, 'staff_adjustment', case when give then 1 else -1 end,
    case when give then 'ให้สิทธิ์ชดเชยที่ขาดเรียน ' else 'ถอนสิทธิ์ชดเชยที่ขาดเรียน ' end || label, sess.cohort_title);
  return case when give then 'makeup-granted' else 'makeup-withdrawn' end;
end;
$$;

-- ---------- staff: a class of a project with its learners, in one step ----------
create or replace function hh69.create_project_class(
  target_cohort uuid, starts timestamptz, ends timestamptz, learners uuid[], seats integer,
  extra boolean default false, coach uuid default null, coach_label text default null, place text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  club uuid;
  new_id uuid;
  learner uuid;
  answer text;
  problems jsonb := '[]'::jsonb;
  label text := nullif(btrim(coach_label), '');
begin
  if not hh69.is_admin() then return jsonb_build_object('result', 'forbidden'); end if;
  select c.club_id into club from hh69.cohorts c where c.id = target_cohort;
  if not found then return jsonb_build_object('result', 'not-found'); end if;
  if starts is null or ends is null or ends <= starts or seats is null or seats not between 1 and 20
     or coalesce(array_length(learners, 1), 0) > seats then
    return jsonb_build_object('result', 'invalid');
  end if;
  if starts <= now() then return jsonb_build_object('result', 'started'); end if;
  if coach is not null then
    select coalesce(nullif(lc.nickname, ''), lc.full_name) into label from public.lesson_coaches lc
     where lc.id = coach and lc.status = 'active' and (club is null or lc.club_id = club);
    if label is null then return jsonb_build_object('result', 'coach-not-found'); end if;
  end if;

  begin
    insert into hh69.sessions (cohort_id, kind, is_extra, starts_at, ends_at, capacity, min_to_run, coach_id, coach_name, location, created_by)
    values (target_cohort, 'makeup', coalesce(extra, false), starts, ends, seats, 1, coach, label, nullif(btrim(place), ''), (select auth.uid()))
    returning id into new_id;
    -- Always in the same order, so two staff doing this at once wait for each other instead of deadlocking.
    for learner in select distinct x from unnest(learners) x order by x loop
      answer := hh69.book_seat(new_id, learner);
      if answer <> 'booked' then
        problems := problems || jsonb_build_object('booking_id', learner, 'why', answer);
      end if;
    end loop;
    if jsonb_array_length(problems) > 0 then raise exception 'LEARNERS' using errcode = 'P0002'; end if;
  exception when sqlstate 'P0002' then
    return jsonb_build_object('result', 'learners', 'problems', problems);
  end;
  return jsonb_build_object('result', 'created', 'session_id', new_id, 'seated', coalesce(array_length(learners, 1), 0));
end;
$$;

-- ---------- the member's own classes ----------
drop function if exists public.my_project_lessons();
create or replace function public.my_project_lessons()
returns table (
  booking_id uuid, project text, session_count integer, group_starts_at timestamptz, seat_id uuid, seat_status text,
  session_status text, kind text, session_index integer, starts_at timestamptz, ends_at timestamptz, coach text, location text, is_extra boolean, makeup_granted boolean
)
language sql stable security definer set search_path = '' as $$
  select b.id, c.title, c.session_count::int, r.starts_at, st.id, st.status, s.status, s.kind, s.session_index::int, s.starts_at, s.ends_at,
         coalesce(s.coach_name, r.coach), coalesce(s.location, r.location),
         coalesce(s.is_extra, false), st.makeup_granted_at is not null
    from public.members m
    join public.lesson_applicant_links l on l.member_id = m.id and l.status = 'linked'
    join hh69.bookings b on b.id = l.booking_id and b.cancelled_at is null
    join hh69.cohorts c on c.id = b.cohort_id
    join hh69.rounds r on r.id = b.round_id
    left join hh69.seats st on st.booking_id = b.id and st.status <> 'cancelled'
    left join hh69.sessions s on s.id = st.session_id
   where m.user_id = (select auth.uid()) and m.archived_at is null and m.status = 'active'
   order by b.created_at desc, s.starts_at;
$$;
revoke all on function public.my_project_lessons() from public, anon;
grant execute on function public.my_project_lessons() to authenticated;

-- ---------- staff: a member's page as that member sees it ----------
-- Runs the member's own read functions as them and hands back only the answers. Same people who may
-- read the member's row already (managers and committee of the member's club); nothing is written.
create or replace function public.member_home_data(target_member uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m record;
  claims text := current_setting('request.jwt.claims', true);
  claim_sub text := current_setting('request.jwt.claim.sub', true);
  answer jsonb;
begin
  select mb.id, mb.user_id, mb.club_id into m from public.members mb where mb.id = target_member and mb.archived_at is null;
  if m.id is null or not exists (
    select 1 from public.user_roles ur
     where ur.user_id = (select auth.uid()) and ur.club_id = m.club_id and ur.role_key in ('platform_owner', 'club_admin', 'committee')) then
    return null;
  end if;
  if m.user_id is null then return jsonb_build_object('has_login', false); end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', m.user_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', m.user_id::text, true);
  select jsonb_build_object(
    'has_login', true,
    'projects', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.my_project_lessons() x),
    'queue', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.my_lesson_bookings() x),
    'overview', (select to_jsonb(x) from (select public.my_lesson_overview() as value) x) -> 'value',
    'score_cards', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.member_pending_score_cards() x)
  ) into answer;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(claim_sub, ''), true);
  return answer;
end;
$$;

-- ---------- the coach's classes: says which are extra ----------
drop function if exists hh69.coach_sessions(timestamptz, timestamptz, uuid);
create function hh69.coach_sessions(from_at timestamptz, to_at timestamptz, target_coach uuid default null)
returns table (
  session_id uuid, starts_at timestamptz, ends_at timestamptz, kind text, session_index smallint, location text,
  cohort_title text, capacity smallint, min_to_run smallint, seat_id uuid, seat_status text, learner text, is_extra boolean
)
language sql stable security definer set search_path = '' as $$
  select s.id, s.starts_at, s.ends_at, s.kind, s.session_index, s.location, c.title, s.capacity, s.min_to_run,
         st.id, st.status, b.first_name || ' ' || b.last_name || coalesce(' (' || nullif(b.nickname, '') || ')', ''), s.is_extra
  from hh69.sessions s
  join hh69.cohorts c on c.id = s.cohort_id
  left join hh69.seats st on st.session_id = s.id and st.status <> 'cancelled'
  left join hh69.bookings b on b.id = st.booking_id
  where s.status = 'scheduled' and s.starts_at >= from_at and s.starts_at < to_at
    and s.coach_id is not null
    and (
      (target_coach is null and exists (
        select 1 from public.lesson_coaches lc where lc.id = s.coach_id and lc.user_id = (select auth.uid()) and lc.status = 'active'))
      or (target_coach is not null and s.coach_id = target_coach and (hh69.is_admin() or exists (
        select 1 from public.lesson_coaches lc where lc.id = target_coach and lc.user_id = (select auth.uid()))))
    )
  order by s.starts_at, s.id, b.first_name;
$$;

-- ---------- one day, every class, by role ----------
-- `viewer` is the page asking (staff / coach / student); the caller must hold that role, so staff
-- who are learners too see the learner's version on the learner's page. Null = not theirs to see.
create or replace function public.project_day(target_day date, viewer text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  clubs uuid[];
  own_coach uuid[] := '{}';
  own_bookings uuid[] := '{}';
  own_cohorts uuid[] := '{}';
begin
  if me is null or target_day is null then return null; end if;
  if viewer = 'staff' then
    select array_agg(distinct ur.club_id) into clubs from public.user_roles ur
     where ur.user_id = me and ur.role_key in ('platform_owner', 'club_admin', 'committee');
  elsif viewer = 'coach' then
    select array_agg(distinct lc.club_id), array_agg(lc.id) into clubs, own_coach from public.lesson_coaches lc
     where lc.user_id = me and lc.status = 'active';
  elsif viewer = 'student' then
    select array_agg(distinct m.club_id), array_agg(b.id), array_agg(distinct b.cohort_id) into clubs, own_bookings, own_cohorts
      from public.members m
      join public.lesson_applicant_links l on l.member_id = m.id and l.status = 'linked'
      join hh69.bookings b on b.id = l.booking_id and b.cancelled_at is null and b.anonymized_at is null
     where m.user_id = me and m.archived_at is null and m.status = 'active';
  end if;
  if clubs is null then return null; end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', s.id, 'cohort_id', s.cohort_id, 'project', c.title, 'is_test', c.is_test,
             'starts_at', s.starts_at, 'ends_at', s.ends_at, 'kind', s.kind, 'is_extra', s.is_extra, 'session_index', s.session_index,
             'capacity', s.capacity, 'coach', coalesce(s.coach_name, r.coach), 'location', coalesce(s.location, r.location),
             'own', coalesce(s.coach_id = any (own_coach), false),
             'seats', seats.list) order by s.starts_at, c.title, s.id), '[]'::jsonb)
      from hh69.sessions s
      join hh69.cohorts c on c.id = s.cohort_id
      left join hh69.rounds r on r.id = s.round_id
      cross join lateral (
        select coalesce(jsonb_agg(
                 case when viewer <> 'student' then jsonb_build_object('id', st.id, 'booking_id', st.booking_id, 'status', st.status, 'learner', who.label)
                      when st.booking_id = any (own_bookings) then jsonb_build_object('mine', true, 'status', st.status, 'learner', who.label)
                      else '{}'::jsonb end
                 order by (st.booking_id = any (own_bookings)) desc, case when viewer <> 'student' then who.label end), '[]'::jsonb) as list
          from hh69.seats st
          join hh69.bookings b on b.id = st.booking_id
          cross join lateral (select b.first_name || ' ' || b.last_name || coalesce(' (' || nullif(b.nickname, '') || ')', '') as label) who
         where st.session_id = s.id and st.status <> 'cancelled'
      ) seats
     where s.status = 'scheduled'
       and s.starts_at >= (target_day::timestamp at time zone 'Asia/Bangkok')
       and s.starts_at < ((target_day + 1)::timestamp at time zone 'Asia/Bangkok')
       and c.club_id = any (clubs)
       and (viewer <> 'student' or s.cohort_id = any (own_cohorts))
       and (viewer = 'staff' or not c.is_test)
       and (c.is_published or jsonb_array_length(seats.list) > 0)
  );
end;
$$;

-- ---------- access ----------
revoke all on function hh69.coach_sessions(timestamptz, timestamptz, uuid) from public, anon;
grant execute on function hh69.coach_sessions(timestamptz, timestamptz, uuid) to authenticated;
revoke all on function hh69.seats_used(uuid) from public, anon, authenticated;
revoke all on function hh69.grant_makeup(uuid, boolean),
  hh69.create_project_class(uuid, timestamptz, timestamptz, uuid[], integer, boolean, uuid, text, text) from public, anon;
grant execute on function hh69.grant_makeup(uuid, boolean),
  hh69.create_project_class(uuid, timestamptz, timestamptz, uuid[], integer, boolean, uuid, text, text) to authenticated;
revoke all on function public.member_home_data(uuid) from public, anon;
grant execute on function public.member_home_data(uuid) to authenticated;
revoke all on function public.project_day(date, text) from public, anon;
grant execute on function public.project_day(date, text) to authenticated;
