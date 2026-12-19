-- Pair lessons on top of hh69 (phase 1: what staff need from the first class on 21/22 Dec 2026)
--
-- hh69 already has the course (cohorts: session_count, skip_dates), the class groups (rounds: two
-- learners, first session + weekdays) and the learners (bookings). Sessions were only computed on
-- the fly (src/lib/hh69/series.ts). This adds them as rows so each one can have attendance:
--
--   hh69.sessions  one class meeting: a group's regular session (round_id + session_index) or a
--                  make-up session staff open (round_id null, kind 'makeup'), 2 seats by default,
--                  runs only with min_to_run learners.
--   hh69.seats     a learner (booking) in a session: booked → attended / late / absent, or
--                  cancelled (credit back). A learner's credit = cohort.session_count minus the
--                  seats they hold (booked, attended, late, absent); see hh69.booking_credits.
--
-- Each learner's history goes to public.lesson_entitlement_events (append-only): granted, booked,
-- credit returned, attended, absent (member_id when the application is linked to a member).
--
-- Writes only through the functions below. Each checks the caller: staff (hh69.is_admin()) or,
-- for attendance, the session's own instructor (public.lesson_coaches.user_id). Sessions of a
-- group are generated from the same series the public page shows (computed in TypeScript and
-- passed in), so the two can never disagree.
--
-- Defaults the club has not confirmed yet, per cohort: cancel cutoff 12 hours before the session,
-- late counts as attended. Existing hh69 data is not migrated; staff generate sessions per cohort.

alter table hh69.cohorts
  add column if not exists cancel_cutoff_hours smallint not null default 12 check (cancel_cutoff_hours between 0 and 168),
  add column if not exists late_counts_attended boolean not null default true;

-- The instructor of a group as a real coach (item 3); `coach` text stays for the public page.
alter table hh69.rounds
  add column if not exists coach_id uuid references public.lesson_coaches(id) on delete set null;

create table if not exists hh69.sessions (
  id uuid primary key default gen_random_uuid(),
  cohort_id uuid not null references hh69.cohorts(id) on delete cascade,
  round_id uuid references hh69.rounds(id) on delete cascade,
  kind text not null default 'regular' check (kind in ('regular', 'makeup')),
  session_index smallint check (session_index is null or session_index between 1 and 52),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity smallint not null default 2 check (capacity between 1 and 20),
  min_to_run smallint not null default 2 check (min_to_run >= 1),
  coach_id uuid references public.lesson_coaches(id) on delete set null,
  coach_name text,
  location text,
  status text not null default 'scheduled' check (status in ('scheduled', 'cancelled')),
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 300),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (min_to_run <= capacity),
  check ((kind = 'regular') = (round_id is not null and session_index is not null))
);

create unique index if not exists sessions_round_index on hh69.sessions (round_id, session_index) where round_id is not null;
create index if not exists sessions_cohort_start on hh69.sessions (cohort_id, starts_at);
create index if not exists sessions_coach_start on hh69.sessions (coach_id, starts_at) where coach_id is not null;

create table if not exists hh69.seats (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references hh69.sessions(id) on delete cascade,
  booking_id uuid not null references hh69.bookings(id) on delete cascade,
  status text not null default 'booked' check (status in ('booked', 'attended', 'late', 'absent', 'cancelled')),
  source text not null default 'schedule' check (source in ('schedule', 'refill', 'makeup', 'staff')),
  checked_in_at timestamptz,
  checked_in_by uuid references auth.users(id) on delete set null,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete set null,
  note text check (note is null or char_length(note) <= 300),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One live seat per learner per session.
create unique index if not exists seats_live_per_session on hh69.seats (session_id, booking_id) where status <> 'cancelled';
create index if not exists seats_booking on hh69.seats (booking_id);

-- ---------- access ----------
create or replace function hh69.is_session_coach(target_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from hh69.sessions s
    join public.lesson_coaches lc on lc.id = s.coach_id
    where s.id = target_session and lc.user_id = (select auth.uid()) and lc.status = 'active'
  );
$$;

alter table hh69.sessions enable row level security;
alter table hh69.seats enable row level security;
revoke all on hh69.sessions, hh69.seats from anon, authenticated;
grant select on hh69.sessions, hh69.seats to authenticated;
grant all on hh69.sessions, hh69.seats to service_role;

drop policy if exists sessions_select on hh69.sessions;
create policy sessions_select on hh69.sessions for select to authenticated
  using (hh69.is_admin() or hh69.is_session_coach(id));

drop policy if exists seats_select on hh69.seats;
create policy seats_select on hh69.seats for select to authenticated
  using (hh69.is_admin() or hh69.is_session_coach(session_id));

-- Credit per learner, from the seats (the history table is the evidence, this is the balance).
create or replace view hh69.booking_credits with (security_invoker = true) as
select
  b.id as booking_id,
  b.cohort_id,
  c.session_count as required,
  count(st.id) filter (where st.status in ('attended', 'late')) as attended,
  count(st.id) filter (where st.status = 'late') as late,
  count(st.id) filter (where st.status = 'absent') as absent,
  count(st.id) filter (where st.status = 'booked' and s.starts_at > now()) as upcoming,
  count(st.id) filter (where st.status = 'booked' and s.starts_at <= now()) as awaiting_check_in,
  c.session_count - count(st.id) filter (where st.status <> 'cancelled') as remaining
from hh69.bookings b
join hh69.cohorts c on c.id = b.cohort_id
left join hh69.seats st on st.booking_id = b.id
left join hh69.sessions s on s.id = st.session_id
where b.cancelled_at is null and b.anonymized_at is null
group by b.id, b.cohort_id, c.session_count;

grant select on hh69.booking_credits to authenticated, service_role;

-- ---------- history ----------
-- Member linked to an application (lesson_applicant_links), if any.
create or replace function hh69.booking_member(target_booking uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select l.member_id from public.lesson_applicant_links l where l.booking_id = target_booking and l.status = 'linked' limit 1;
$$;

create or replace function hh69.record_event(target_booking uuid, kind text, delta integer, why text, ref text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  club uuid;
  member uuid := hh69.booking_member(target_booking);
begin
  select c.club_id into club from hh69.bookings b join hh69.cohorts c on c.id = b.cohort_id where b.id = target_booking;
  if club is null then return; end if; -- a cohort without a club has no member history
  insert into public.lesson_entitlement_events
    (club_id, member_id, member_code, applicant_booking_id, source, source_ref, event_type, delta_sessions, reason, actor_user_id)
  values
    (club, member, (select m.member_code from public.members m where m.id = member), target_booking, 'hh69', ref, kind, delta, why, (select auth.uid()));
end;
$$;

-- ---------- staff: generate a cohort's sessions ----------
-- `sessions` = [{round_id, index, starts_at, ends_at}] from hh69RoundSessions. Adds what is missing
-- (never changes a session that exists, so attendance is safe), seats every active learner of a
-- group in its regular sessions, and gives back the seats of learners whose application was
-- cancelled. Returns counts.
create or replace function hh69.schedule_cohort(target_cohort uuid, sessions jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  cohort record;
  item jsonb;
  added_sessions integer := 0;
  added_seats integer := 0;
  released integer := 0;
  learner record;
  n integer;
begin
  if not hh69.is_admin() then raise exception 'FORBIDDEN' using errcode = 'P0001'; end if;
  select * into cohort from hh69.cohorts where id = target_cohort;
  if cohort.id is null then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hh69.schedule:' || target_cohort::text, 0));

  for item in select * from jsonb_array_elements(coalesce(sessions, '[]'::jsonb)) loop
    insert into hh69.sessions (cohort_id, round_id, kind, session_index, starts_at, ends_at, capacity, min_to_run, coach_id, coach_name, location, created_by)
    select target_cohort, r.id, 'regular', (item->>'index')::smallint, (item->>'starts_at')::timestamptz, (item->>'ends_at')::timestamptz,
           greatest(r.capacity, 1), least(2, greatest(r.capacity, 1)), r.coach_id, r.coach, r.location, (select auth.uid())
    from hh69.rounds r
    where r.id = (item->>'round_id')::uuid and r.cohort_id = target_cohort
    on conflict (round_id, session_index) where round_id is not null do nothing;
    get diagnostics n = row_count;
    added_sessions := added_sessions + n;
  end loop;

  -- Every active learner of a group gets a seat in each of the group's regular sessions.
  for learner in
    select b.id, b.round_id from hh69.bookings b
    where b.cohort_id = target_cohort and b.cancelled_at is null and b.anonymized_at is null
  loop
    insert into hh69.seats (session_id, booking_id, source, created_by)
    select s.id, learner.id, 'schedule', (select auth.uid())
    from hh69.sessions s
    where s.round_id = learner.round_id and s.kind = 'regular' and s.status = 'scheduled'
      and not exists (select 1 from hh69.seats x where x.session_id = s.id and x.booking_id = learner.id);
    get diagnostics n = row_count;
    if n > 0 then
      if not exists (select 1 from public.lesson_entitlement_events e where e.applicant_booking_id = learner.id and e.event_type = 'granted') then
        perform hh69.record_event(learner.id, 'granted', cohort.session_count, 'สิทธิ์เรียน ' || cohort.session_count || ' คาบ จากการสมัคร ' || cohort.title, cohort.title);
      end if;
      perform hh69.record_event(learner.id, 'booked', -n, 'จัดลงคาบเรียนตามกลุ่ม ' || n || ' คาบ', cohort.title);
      added_seats := added_seats + n;
    end if;
  end loop;

  -- A cancelled application frees its future seats.
  for learner in
    select st.id as seat_id, st.booking_id from hh69.seats st
    join hh69.sessions s on s.id = st.session_id
    join hh69.bookings b on b.id = st.booking_id
    where s.cohort_id = target_cohort and st.status = 'booked' and s.starts_at > now()
      and (b.cancelled_at is not null or b.anonymized_at is not null)
  loop
    update hh69.seats set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), note = 'ยกเลิกการสมัคร', updated_at = now()
      where id = learner.seat_id;
    released := released + 1;
  end loop;

  return jsonb_build_object('sessions', added_sessions, 'seats', added_seats, 'released', released);
end;
$$;

-- ---------- attendance: staff or the session's instructor ----------
create or replace function hh69.mark_attendance(target_seat uuid, new_status text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  seat record;
  sess record;
  late_counts boolean;
begin
  if new_status not in ('attended', 'late', 'absent') then return 'invalid'; end if;
  select * into seat from hh69.seats where id = target_seat for update;
  if seat.id is null then return 'not-found'; end if;
  select s.*, c.late_counts_attended, c.title as cohort_title into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = seat.session_id;
  if not (hh69.is_admin() or hh69.is_session_coach(sess.id)) then return 'forbidden'; end if;
  if sess.status <> 'scheduled' or seat.status = 'cancelled' then return 'not-active'; end if;
  -- From 30 minutes before the start, not days ahead by mistake.
  if now() < sess.starts_at - interval '30 minutes' then return 'too-early'; end if;
  if seat.status = new_status then return 'unchanged'; end if;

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

-- ---------- staff: cancel a learner's seat (credit back) ----------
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
  perform hh69.record_event(seat.booking_id, 'cancel_credit_returned', 1,
    'ยกเลิกคาบ ' || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI') || coalesce(': ' || why, ''), sess.cohort_title);
  return 'cancelled';
end;
$$;

-- ---------- staff: put a learner in a session (refill an open seat or a make-up session) ----------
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
  select * into learner from hh69.bookings where id = target_booking;
  if learner.id is null or learner.cohort_id <> sess.cohort_id then return 'other-cohort'; end if;
  if learner.cancelled_at is not null or learner.anonymized_at is not null then return 'not-active'; end if;
  if exists (select 1 from hh69.seats where session_id = target_session and booking_id = target_booking and status <> 'cancelled') then
    return 'already-in';
  end if;
  select count(*) into taken from hh69.seats where session_id = target_session and status <> 'cancelled';
  if taken >= sess.capacity then return 'full'; end if;
  select sess.session_count - count(*) into remaining from hh69.seats where booking_id = target_booking and status <> 'cancelled';
  if remaining <= 0 then return 'no-credit'; end if;
  if exists (
    select 1 from hh69.seats st join hh69.sessions s on s.id = st.session_id
    where st.booking_id = target_booking and st.status <> 'cancelled' and s.status = 'scheduled'
      and tstzrange(s.starts_at, s.ends_at) && tstzrange(sess.starts_at, sess.ends_at)
  ) then
    return 'overlap';
  end if;

  insert into hh69.seats (session_id, booking_id, source, created_by)
  values (target_session, target_booking, case when sess.kind = 'makeup' then 'makeup' else 'refill' end, (select auth.uid()));
  perform hh69.record_event(target_booking, 'booked', -1,
    case when sess.kind = 'makeup' then 'จองคาบสำรอง ' else 'เข้าเรียนแทนที่นั่งว่าง ' end
      || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI'), sess.cohort_title);
  return 'booked';
end;
$$;

-- ---------- staff: cancel a whole session (everyone's credit back) ----------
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
    perform hh69.record_event(seat.booking_id, 'session_cancelled_credit_returned', 1,
      'คาบ ' || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI') || ' ถูกยกเลิก' || coalesce(': ' || why, ''), sess.cohort_title);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------- staff: open a make-up session (e.g. Saturday 10-11) ----------
create or replace function hh69.create_makeup_session(target_cohort uuid, starts timestamptz, ends timestamptz,
  coach uuid default null, place text default null, seats smallint default 2)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid;
begin
  if not hh69.is_admin() then raise exception 'FORBIDDEN' using errcode = 'P0001'; end if;
  if not exists (select 1 from hh69.cohorts where id = target_cohort) then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  insert into hh69.sessions (cohort_id, kind, starts_at, ends_at, capacity, min_to_run, coach_id, coach_name, location, created_by)
  values (target_cohort, 'makeup', starts, ends, greatest(seats, 1), least(2, greatest(seats, 1)), coach,
          (select coalesce(lc.nickname, lc.full_name) from public.lesson_coaches lc where lc.id = coach), place, (select auth.uid()))
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function hh69.is_session_coach(uuid), hh69.booking_member(uuid), hh69.record_event(uuid, text, integer, text, text) from public, anon, authenticated;
revoke all on function hh69.schedule_cohort(uuid, jsonb), hh69.mark_attendance(uuid, text), hh69.cancel_seat(uuid, text),
  hh69.book_seat(uuid, uuid), hh69.cancel_session(uuid, text), hh69.create_makeup_session(uuid, timestamptz, timestamptz, uuid, text, smallint)
  from public, anon;
grant execute on function hh69.is_session_coach(uuid) to authenticated;
grant execute on function hh69.schedule_cohort(uuid, jsonb), hh69.mark_attendance(uuid, text), hh69.cancel_seat(uuid, text),
  hh69.book_seat(uuid, uuid), hh69.cancel_session(uuid, text), hh69.create_makeup_session(uuid, timestamptz, timestamptz, uuid, text, smallint)
  to authenticated, service_role;

-- ---------- history across the link ----------
-- Scheduling may record a learner's "granted" before their application is linked to a member;
-- linking then must not grant again.
create or replace function public.lesson_record_link_events(target_link_id uuid, actor uuid, link_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  link record;
  member_row record;
begin
  select * into link from public.lesson_applicant_links where id = target_link_id;
  select id, member_code into member_row from public.members where id = link.member_id;

  if not exists (
    select 1 from public.lesson_entitlement_events e
    where e.applicant_booking_id = link.booking_id and e.event_type = 'granted'
  ) then
    insert into public.lesson_entitlement_events
      (club_id, member_id, member_code, applicant_booking_id, source, source_ref, event_type, delta_sessions, reason, actor_user_id, occurred_at)
    values
      (link.club_id, link.member_id, member_row.member_code, link.booking_id, 'hh69', link.applicant->>'cohort_title', 'granted',
       coalesce((link.applicant->>'session_count')::integer, 0),
       'สิทธิ์เรียนจากการสมัคร ' || coalesce(link.applicant->>'cohort_title', 'hh69'), actor,
       coalesce((link.applicant->>'booked_at')::timestamptz, now()));
  end if;

  insert into public.lesson_entitlement_events
    (club_id, member_id, member_code, applicant_booking_id, source, source_ref, event_type, delta_sessions, reason, actor_user_id)
  values
    (link.club_id, link.member_id, member_row.member_code, link.booking_id, 'hh69', link.applicant->>'cohort_title', 'linked_member', 0, link_reason, actor);
end;
$$;

-- A member also reads the events of applications linked to them (some were recorded before the link).
drop policy if exists "lesson_entitlement_events_select_own" on public.lesson_entitlement_events;
create policy "lesson_entitlement_events_select_own"
on public.lesson_entitlement_events for select to authenticated
using (
  member_id in (select m.id from public.members m where m.user_id = (select auth.uid()))
  or applicant_booking_id in (
    select l.booking_id from public.lesson_applicant_links l
    join public.members m on m.id = l.member_id
    where l.status = 'linked' and m.user_id = (select auth.uid())
  )
);

-- ---------- staff: a group's instructor ----------
-- Sets the group's coach (and its public coach text) and every future session of the group;
-- past sessions keep the coach who taught them.
create or replace function hh69.set_round_coach(target_round uuid, target_coach uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  coach_label text;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  if not exists (select 1 from hh69.rounds where id = target_round) then return 'not-found'; end if;
  if target_coach is not null then
    select coalesce(nullif(lc.nickname, ''), lc.full_name) into coach_label
      from public.lesson_coaches lc
      join hh69.rounds r on r.id = target_round
      join hh69.cohorts c on c.id = r.cohort_id
      where lc.id = target_coach and lc.status = 'active' and (c.club_id is null or lc.club_id = c.club_id);
    if coach_label is null then return 'not-found'; end if;
  end if;
  update hh69.rounds set coach_id = target_coach, coach = coalesce(coach_label, coach) where id = target_round;
  update hh69.sessions set coach_id = target_coach, coach_name = coalesce(coach_label, coach_name), updated_at = now()
    where round_id = target_round and starts_at > now() and status = 'scheduled';
  return 'coach-set';
end;
$$;

revoke all on function hh69.set_round_coach(uuid, uuid) from public, anon;
grant execute on function hh69.set_round_coach(uuid, uuid) to authenticated, service_role;

-- ---------- the coach portal: my sessions with learner names only ----------
-- Coaches cannot read hh69.bookings (phone, employee ID); this returns just what check-in needs.
-- target_coach null = the signed-in coach; staff may pass any coach of the club.
create or replace function hh69.coach_sessions(from_at timestamptz, to_at timestamptz, target_coach uuid default null)
returns table (
  session_id uuid, starts_at timestamptz, ends_at timestamptz, kind text, session_index smallint, location text,
  cohort_title text, capacity smallint, min_to_run smallint, seat_id uuid, seat_status text, learner text
)
language sql stable security definer set search_path = '' as $$
  select s.id, s.starts_at, s.ends_at, s.kind, s.session_index, s.location, c.title, s.capacity, s.min_to_run,
         st.id, st.status, b.first_name || ' ' || b.last_name || coalesce(' (' || nullif(b.nickname, '') || ')', '')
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

revoke all on function hh69.coach_sessions(timestamptz, timestamptz, uuid) from public, anon;
grant execute on function hh69.coach_sessions(timestamptz, timestamptz, uuid) to authenticated;

-- ---------- one member's lesson history (theirs, or staff of their club) ----------
-- Includes events of applications linked to the member that were recorded before the link.
create or replace function public.entitlement_events_for(target_member uuid)
returns setof public.lesson_entitlement_events
language sql stable security definer set search_path = '' as $$
  select e.* from public.lesson_entitlement_events e
  join public.members m on m.id = target_member
  where (
      m.user_id = (select auth.uid())
      or exists (
        select 1 from public.user_roles ur
        where ur.user_id = (select auth.uid()) and ur.club_id = m.club_id and ur.role_key <> all (array['coach', 'member'])
      )
    )
    and (
      e.member_id = target_member
      or e.applicant_booking_id in (select l.booking_id from public.lesson_applicant_links l where l.member_id = target_member and l.status = 'linked')
    )
  order by e.occurred_at, e.id;
$$;

revoke all on function public.entitlement_events_for(uuid) from public, anon;
grant execute on function public.entitlement_events_for(uuid) to authenticated;
