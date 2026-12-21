-- Learners look after their own project classes, and instructor codes.
--
--   * hh69.cohorts gets the rules staff edit on the project's settings page. Every switch is off
--     until staff turn it on, so nothing changes for a running project when this is installed.
--   * hh69.waits: the queue for a full class (session_id) or a full group (round_id). First come,
--     first served. `give_up_seat` = the learner's own class they give up when their turn comes.
--   * hh69.moves: who moved from where to where, and whether they, the queue or staff did it.
--   * A place that becomes free is given to the first in line at the end of the same transaction
--     (deferred triggers), whichever way it became free. A group's queue goes before a class's.
--   * hh69.seats.credit_kept: a class cancelled too late. The place is free, the credit stays used.
--   * public.my_*: what a signed-in member may do with an application linked to them.
--   * public.lesson_coach_types / lesson_coach_code_settings / lesson_coach_codes: PEAGC-TP01.
-- Existing members, applications, sessions and seats are not changed.

-- ---------- rules, per project ----------
alter table hh69.cohorts
  add column if not exists self_move_enabled    boolean  not null default false,
  add column if not exists self_cancel_enabled  boolean  not null default false,
  add column if not exists waitlist_enabled     boolean  not null default false,
  add column if not exists move_scope           text     not null default 'same_period' check (move_scope in ('same_period', 'project', 'chosen')),
  add column if not exists move_cutoff_hours    smallint not null default 24 check (move_cutoff_hours between 0 and 336),
  add column if not exists waitlist_auto_hours  smallint not null default 2  check (waitlist_auto_hours between 0 and 168),
  add column if not exists max_waits            smallint not null default 2  check (max_waits between 1 and 20),
  add column if not exists checkin_open_minutes smallint not null default 30 check (checkin_open_minutes between 0 and 1440);

-- move_scope = 'chosen': groups with the same number may change places with each other.
alter table hh69.rounds add column if not exists move_set smallint check (move_set is null or move_set between 1 and 20);
grant insert (move_set), update (move_set) on hh69.rounds to authenticated;

alter table hh69.seats add column if not exists credit_kept boolean not null default false;
alter table hh69.seats drop constraint if exists seats_credit_kept_cancelled;
alter table hh69.seats add constraint seats_credit_kept_cancelled check (not credit_kept or status = 'cancelled');
alter table hh69.seats drop constraint if exists seats_source_check;
alter table hh69.seats add constraint seats_source_check check (source in ('schedule', 'refill', 'makeup', 'staff', 'self', 'waitlist'));

-- ---------- queue and history ----------
create table if not exists hh69.waits (
  id uuid primary key default gen_random_uuid(),
  cohort_id uuid not null references hh69.cohorts(id) on delete cascade,
  booking_id uuid not null references hh69.bookings(id) on delete cascade,
  session_id uuid references hh69.sessions(id) on delete cascade,
  round_id uuid references hh69.rounds(id) on delete cascade,
  give_up_seat uuid references hh69.seats(id) on delete set null,
  status text not null default 'waiting' check (status in ('waiting', 'seated', 'left', 'closed')),
  -- why the first in line was passed over the last time a place came free (same words as the answers below)
  last_problem text,
  -- staff were told there is a place for them that the system does not give out
  staff_told_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  closed_at timestamptz,
  closed_by uuid references auth.users(id) on delete set null,
  check (num_nonnulls(session_id, round_id) = 1),
  check (give_up_seat is null or session_id is not null),
  check ((status = 'waiting') = (closed_at is null))
);
create unique index if not exists waits_live_session on hh69.waits (session_id, booking_id) where status = 'waiting' and session_id is not null;
create unique index if not exists waits_live_round on hh69.waits (round_id, booking_id) where status = 'waiting' and round_id is not null;
create index if not exists waits_booking on hh69.waits (booking_id);
create index if not exists waits_cohort on hh69.waits (cohort_id, created_at);

create table if not exists hh69.moves (
  id bigint generated always as identity primary key,
  cohort_id uuid not null references hh69.cohorts(id) on delete cascade,
  booking_id uuid not null references hh69.bookings(id) on delete cascade,
  kind text not null check (kind in ('group', 'class', 'cancel')),
  via text not null check (via in ('self', 'waitlist', 'staff')),
  from_round uuid references hh69.rounds(id) on delete set null,
  to_round uuid references hh69.rounds(id) on delete set null,
  from_session uuid references hh69.sessions(id) on delete set null,
  to_session uuid references hh69.sessions(id) on delete set null,
  -- the seat that was cancelled (kind 'cancel')
  seat_id uuid references hh69.seats(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists moves_cohort on hh69.moves (cohort_id, created_at desc);
create index if not exists moves_booking on hh69.moves (booking_id, created_at desc);

alter table hh69.waits enable row level security;
alter table hh69.moves enable row level security;
revoke all on hh69.waits, hh69.moves from anon, authenticated;
grant select on hh69.waits, hh69.moves to authenticated;
grant all on hh69.waits, hh69.moves to service_role;
drop policy if exists waits_select on hh69.waits;
create policy waits_select on hh69.waits for select to authenticated using ((select hh69.is_admin()));
drop policy if exists moves_select on hh69.moves;
create policy moves_select on hh69.moves for select to authenticated using ((select hh69.is_admin()));

-- ---------- credit ----------
create or replace function hh69.seats_used(target_booking uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from hh69.seats st join hh69.sessions s on s.id = st.session_id
   where st.booking_id = target_booking and (st.status <> 'cancelled' or st.credit_kept) and st.makeup_granted_at is null and not s.is_extra;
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
  c.session_count - count(st.id) filter (where (st.status <> 'cancelled' or st.credit_kept) and st.makeup_granted_at is null and not s.is_extra) as remaining,
  count(st.id) filter (where st.status <> 'cancelled' and s.is_extra) as extra,
  count(st.id) filter (where st.makeup_granted_at is not null) as makeup_granted,
  count(st.id) filter (where st.credit_kept) as cancelled_late
from hh69.bookings b
join hh69.cohorts c on c.id = b.cohort_id
left join hh69.seats st on st.booking_id = b.id
left join hh69.sessions s on s.id = st.session_id
where b.cancelled_at is null and b.anonymized_at is null
group by b.id, b.cohort_id, c.session_count;

-- ---------- small helpers (internal) ----------
-- One change of places at a time: every function that frees a place, or gives one to a learner or
-- the queue, takes this before it locks any row, so two of them wait instead of deadlocking. One lock
-- for all projects, because a trigger on hh69.rounds cannot know the project before the row is locked.
-- Sign-up (hh69.book_rounds) does not take it: it frees nothing.
create or replace function hh69._lock_places()
returns void
language sql volatile security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('hh69.places', 0));
$$;

create or replace function hh69._when(at timestamptz)
returns text
language sql stable set search_path = '' as $$
  select (array['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'])[extract(dow from at at time zone 'Asia/Bangkok')::int + 1]
    || ' ' || to_char(at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI') || ' น.';
$$;

create or replace function hh69._round_days(target_round uuid)
returns smallint[]
language sql stable security definer set search_path = '' as $$
  select coalesce((select array_agg(d order by d) from unnest(nullif(r.weekdays, '{}')) d),
                  array[extract(dow from r.starts_at at time zone 'Asia/Bangkok')::smallint])
    from hh69.rounds r where r.id = target_round;
$$;

create or replace function hh69._round_name(target_round uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select (select string_agg((array['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'])[d + 1], ' ' order by d) from unnest(hh69._round_days(r.id)) d)
    || ' ' || to_char(r.starts_at at time zone 'Asia/Bangkok', 'HH24:MI') || '–' || to_char(r.ends_at at time zone 'Asia/Bangkok', 'HH24:MI') || ' น.'
    from hh69.rounds r where r.id = target_round;
$$;

-- May a learner of one group use the other one, by the project's rule? Their own group: always.
create or replace function hh69._same_run(round_a uuid, round_b uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select a.id = b.id or case c.move_scope
             when 'project' then true
             when 'chosen' then a.move_set = b.move_set
             else (a.starts_at at time zone 'Asia/Bangkok')::date = (b.starts_at at time zone 'Asia/Bangkok')::date
                  and hh69._round_days(a.id) = hh69._round_days(b.id)
           end
      from hh69.rounds a join hh69.rounds b on b.cohort_id = a.cohort_id join hh69.cohorts c on c.id = a.cohort_id
     where a.id = round_a and b.id = round_b), false);
$$;

-- The application is live and linked to an active member (whoever is asking).
create or replace function hh69._linked(target_booking uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from hh69.bookings b
      join public.lesson_applicant_links l on l.booking_id = b.id and l.status = 'linked'
      join public.members m on m.id = l.member_id and m.archived_at is null and m.status = 'active'
     where b.id = target_booking and b.cancelled_at is null and b.anonymized_at is null);
$$;

create or replace function hh69._is_mine(target_booking uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from hh69.bookings b
      join public.lesson_applicant_links l on l.booking_id = b.id and l.status = 'linked'
      join public.members m on m.id = l.member_id and m.archived_at is null and m.status = 'active'
     where b.id = target_booking and b.cancelled_at is null and b.anonymized_at is null and m.user_id = (select auth.uid()));
$$;

create or replace function hh69._live_waits(target_booking uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from hh69.waits w left join hh69.sessions s on s.id = w.session_id
   where w.booking_id = target_booking and w.status = 'waiting' and (w.session_id is null or (s.status = 'scheduled' and s.starts_at > now()));
$$;

-- In-app notices. A notice that cannot be written never undoes the change it is about.
create or replace function hh69._tell(target_booking uuid, heading text, message text, cause text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body, status, metadata, created_by)
  select c.club_id, m.id, 'system', 'lesson_update', heading || ': ' || c.title, message, 'queued',
         jsonb_build_object('booking_id', b.id, 'link', '/member#project-lessons', 'trigger', cause), (select auth.uid())
    from hh69.bookings b
    join hh69.cohorts c on c.id = b.cohort_id and c.club_id is not null and not c.is_test
    join public.lesson_applicant_links l on l.booking_id = b.id and l.status = 'linked'
    join public.members m on m.id = l.member_id and m.archived_at is null and m.user_id is not null
   where b.id = target_booking;
exception when others then
  raise warning 'hh69 notice for booking %: %', target_booking, sqlerrm;
end;
$$;

create or replace function hh69._tell_staff(target_cohort uuid, heading text, message text, cause text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body, status, metadata, created_by)
  select distinct on (m.id) c.club_id, m.id, 'system', 'lesson_update', heading || ': ' || c.title, message, 'queued',
         jsonb_build_object('cohort_id', c.id, 'link', '/admin/enroll/' || c.id || '?tab=waits', 'trigger', cause), (select auth.uid())
    from hh69.cohorts c
    join public.user_roles ur on ur.club_id = c.club_id and ur.role_key in ('platform_owner', 'club_admin', 'committee')
    join public.members m on m.user_id = ur.user_id and m.club_id = c.club_id and m.archived_at is null
   where c.id = target_cohort and not c.is_test;
exception when others then
  raise warning 'hh69 staff notice for project %: %', target_cohort, sqlerrm;
end;
$$;

create or replace function hh69._learner(target_booking uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select b.first_name || ' ' || b.last_name || coalesce(' (' || nullif(b.nickname, '') || ')', '') from hh69.bookings b where b.id = target_booking;
$$;

-- ---------- one class: may this learner have it, and give it to them ----------
-- Null = yes, apart from the number of places, which the callers check. The credit is what is left,
-- plus the class they give up, when that is early enough to get its credit back.
create or replace function hh69._class_problem(target_booking uuid, target_session uuid, give_up uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  b record;
  sess record;
  mine record;
  credit integer;
  person uuid[]; -- every application of the same person in the project
begin
  select bk.id, bk.cohort_id, bk.round_id, bk.emp_id, c.session_count, c.cancel_cutoff_hours into b
    from hh69.bookings bk join hh69.cohorts c on c.id = bk.cohort_id
   where bk.id = target_booking and bk.cancelled_at is null and bk.anonymized_at is null;
  if b.id is null then return 'not-active'; end if;
  select * into sess from hh69.sessions where id = target_session;
  if sess.id is null or sess.cohort_id <> b.cohort_id then return 'not-found'; end if;
  if sess.status <> 'scheduled' then return 'not-active'; end if;
  if sess.starts_at <= now() then return 'started'; end if;
  select array_agg(x.id) into person from hh69.bookings x where x.cohort_id = b.cohort_id and x.emp_id = b.emp_id and x.cancelled_at is null and x.anonymized_at is null;
  if exists (select 1 from hh69.seats st where st.session_id = target_session and st.booking_id = any (person) and st.status <> 'cancelled') then
    return 'already-in';
  end if;
  credit := b.session_count - hh69.seats_used(target_booking);
  -- Already given back another way (cancelled, moved): its credit, if any, is in the balance.
  if exists (select 1 from hh69.seats st where st.id = give_up and st.booking_id = target_booking and st.status = 'cancelled') then give_up := null; end if;
  if give_up is not null then
    select st.booking_id, st.status, s.starts_at, s.is_extra into mine
      from hh69.seats st join hh69.sessions s on s.id = st.session_id where st.id = give_up;
    if mine.booking_id is distinct from target_booking then return 'not-found'; end if;
    if mine.status <> 'booked' or mine.is_extra or mine.starts_at - make_interval(hours => b.cancel_cutoff_hours) < now() then
      return 'give-up-late';
    end if;
    credit := credit + 1;
  end if;
  -- Back into the class they cancelled too late: it is paid for already.
  if exists (select 1 from hh69.seats st where st.session_id = target_session and st.booking_id = target_booking and st.credit_kept) then credit := credit + 1; end if;
  if not sess.is_extra and credit <= 0 then return 'no-credit'; end if;
  if exists (
    select 1 from hh69.seats st join hh69.sessions s on s.id = st.session_id
     where st.booking_id = any (person) and st.status <> 'cancelled' and st.id is distinct from give_up and s.status = 'scheduled'
       and tstzrange(s.starts_at, s.ends_at) && tstzrange(sess.starts_at, sess.ends_at)) then
    return 'overlap';
  end if;
  return null;
end;
$$;

-- The session is locked by the caller. Answers 'booked', 'moved' or a problem.
create or replace function hh69._take_class(target_booking uuid, target_session uuid, give_up uuid, how text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  sess record;
  old_session uuid;
  old_round uuid;
  old_start timestamptz;
  paid integer;
  problem text;
begin
  perform 1 from hh69.bookings where id = target_booking for update;
  if give_up is not null then
    perform 1 from hh69.seats where id = give_up for update;
    if exists (select 1 from hh69.seats st where st.id = give_up and st.booking_id = target_booking and st.status = 'cancelled') then give_up := null; end if;
  end if;
  problem := hh69._class_problem(target_booking, target_session, give_up);
  if problem is not null then return problem; end if;
  select s.*, c.title as cohort_title into sess from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session;
  if (select count(*) from hh69.seats st where st.session_id = target_session and st.status <> 'cancelled') >= sess.capacity then return 'full'; end if;

  update hh69.seats set credit_kept = false, updated_at = now() where session_id = target_session and booking_id = target_booking and credit_kept;
  get diagnostics paid = row_count;
  -- The new place first: giving the old one back may wake this learner's own queues.
  insert into hh69.seats (session_id, booking_id, source, created_by) values (target_session, target_booking, how, (select auth.uid()));
  if give_up is not null then
    select s.id, s.round_id, s.starts_at into old_session, old_round, old_start from hh69.seats st join hh69.sessions s on s.id = st.session_id where st.id = give_up;
    update hh69.seats set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), note = 'ย้ายไปคาบอื่น', updated_at = now() where id = give_up;
    perform hh69.record_event(target_booking, 'cancel_credit_returned', 1, 'ย้ายคาบ ' || hh69._when(old_start) || ' ไป ' || hh69._when(sess.starts_at), sess.cohort_title);
  end if;
  perform hh69.record_event(target_booking, 'booked', case when sess.is_extra or paid > 0 then 0 else -1 end,
    case how when 'waitlist' then 'ได้ที่จากคิวรอ ' when 'self' then 'ผู้เรียนจองเอง ' else 'เจ้าหน้าที่จัดจากคิวรอ ' end || hh69._when(sess.starts_at), sess.cohort_title);
  insert into hh69.moves (cohort_id, booking_id, kind, via, from_session, to_session, from_round, to_round, actor_user_id)
  values (sess.cohort_id, target_booking, 'class', how, old_session, sess.id, old_round, sess.round_id, (select auth.uid()));
  return case when give_up is null then 'booked' else 'moved' end;
end;
$$;

-- As before, but a class at the same time as one they already have is skipped, not double-booked.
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
     -- a class they took elsewhere at the same time stays, and this one is left free
     and not exists (
       select 1 from hh69.seats x join hh69.sessions o on o.id = x.session_id
        where x.booking_id = b.id and x.status <> 'cancelled' and o.id <> s.id and o.status = 'scheduled'
          and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.starts_at, s.ends_at))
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

-- ---------- a group: move or swap (one body for staff, the learner and the queue) ----------
create or replace function hh69._move_group(target_booking uuid, target_round uuid, swap_with uuid, how text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  a record;
  b record;
  goal record;
  one record;
  n integer;
begin
  select * into a from hh69.bookings where id = target_booking;
  if a.id is null then return 'not-found'; end if;
  perform hh69._lock_places();
  -- Groups first, by id, like hh69.book_rounds and hh69.schedule_cohort.
  select * into a from hh69.bookings where id = target_booking;
  perform 1 from hh69.rounds where id in (a.round_id, target_round) order by id for update;
  select * into a from hh69.bookings where id = target_booking for update;
  select * into goal from hh69.rounds where id = target_round;
  if goal.id is null or goal.cohort_id <> a.cohort_id then return 'not-found'; end if;
  if a.cancelled_at is not null or a.anonymized_at is not null then return 'not-active'; end if;
  if a.round_id = target_round then return 'same-group'; end if;
  if swap_with is not null then
    select * into b from hh69.bookings where id = swap_with for update;
    if b.id is null or b.round_id <> target_round or b.cancelled_at is not null or b.anonymized_at is not null then return 'swap-gone'; end if;
  elsif goal.booked >= goal.capacity then
    return 'group-full';
  end if;
  -- One person may hold places in several groups of a project: never two in the same one.
  if exists (select 1 from hh69.bookings x where x.round_id = target_round and x.emp_id = a.emp_id and x.cancelled_at is null and x.id <> a.id and x.id is distinct from swap_with) then
    return 'already-in-group';
  end if;
  -- Apart from the check above: "b" has no value in a plain move, and plpgsql refuses to read it then.
  if swap_with is not null then
    if exists (select 1 from hh69.bookings x where x.round_id = a.round_id and x.emp_id = b.emp_id and x.cancelled_at is null and x.id not in (a.id, b.id)) then
      return 'already-in-group';
    end if;
  end if;

  for one in select x.id, x.round_id, c.title from hh69.bookings x join hh69.cohorts c on c.id = x.cohort_id where x.id = a.id or x.id = swap_with loop
    update hh69.seats st
       set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), note = 'ย้ายกลุ่มเรียน', updated_at = now()
      from hh69.sessions s
     where s.id = st.session_id and s.round_id = one.round_id and s.kind = 'regular' and st.booking_id = one.id and st.status = 'booked' and s.starts_at > now();
    get diagnostics n = row_count;
    if n > 0 then perform hh69.record_event(one.id, 'cancel_credit_returned', n, 'ย้ายกลุ่มเรียน คืนคาบที่ยังไม่ถึง ' || n || ' คาบ', one.title); end if;
  end loop;

  update hh69.bookings set round_id = target_round, group_since = now() where id = a.id;
  insert into hh69.moves (cohort_id, booking_id, kind, via, from_round, to_round, actor_user_id)
  values (a.cohort_id, a.id, 'group', how, a.round_id, target_round, (select auth.uid()));
  if swap_with is null then
    update hh69.rounds set booked = booked - 1 where id = a.round_id;
    update hh69.rounds set booked = booked + 1 where id = target_round;
  else
    update hh69.bookings set round_id = a.round_id, group_since = now() where id = b.id;
    insert into hh69.moves (cohort_id, booking_id, kind, via, from_round, to_round, actor_user_id)
    values (a.cohort_id, b.id, 'group', how, target_round, a.round_id, (select auth.uid()));
    perform hh69.seat_booking(b.id);
  end if;
  perform hh69.seat_booking(a.id);
  -- They are in the group they queued for.
  update hh69.waits w set status = 'seated', closed_at = now(), closed_by = (select auth.uid())
    from hh69.bookings x where x.id = w.booking_id and w.booking_id in (a.id, swap_with) and w.round_id = x.round_id and w.status = 'waiting';
  -- Queues the new group may not use.
  for one in
    update hh69.waits w set status = 'closed', closed_at = now(), closed_by = (select auth.uid()), last_problem = 'other-run'
      from hh69.bookings x
     where x.id = w.booking_id and w.booking_id in (a.id, swap_with) and w.status = 'waiting'
       and not hh69._same_run(x.round_id, coalesce(w.round_id, (select s.round_id from hh69.sessions s where s.id = w.session_id)))
    returning w.booking_id
  loop
    perform hh69._tell(one.booking_id, 'คิวรอปิดแล้ว', 'คุณย้ายกลุ่มแล้ว คิวเดิมอยู่คนละช่วงเวลากับกลุ่มใหม่ ระบบจึงปิดให้', 'hh69.wait_closed');
  end loop;
  return case when swap_with is null then 'moved' else 'swapped' end;
end;
$$;

create or replace function hh69.move_booking(target_booking uuid, target_round uuid, swap_with uuid default null)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  return hh69._move_group(target_booking, target_round, swap_with, 'staff');
end;
$$;

-- Null = this learner may move to that group now, apart from whether it has a place.
create or replace function hh69._group_problem(target_booking uuid, target_round uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  b record;
  goal record;
  next_own timestamptz;
  next_goal timestamptz;
  ahead integer;
begin
  select bk.id, bk.cohort_id, bk.round_id, bk.emp_id, c.session_count, c.self_move_enabled,
         -- moving gives the credit of the next class back, so it is never later than cancelling would
         greatest(c.move_cutoff_hours, c.cancel_cutoff_hours) as cutoff into b
    from hh69.bookings bk join hh69.cohorts c on c.id = bk.cohort_id
   where bk.id = target_booking and bk.cancelled_at is null and bk.anonymized_at is null;
  if b.id is null then return 'not-active'; end if;
  select * into goal from hh69.rounds where id = target_round;
  if goal.id is null or goal.cohort_id <> b.cohort_id then return 'not-found'; end if;
  if not b.self_move_enabled then return 'disabled'; end if;
  if b.round_id = target_round then return 'same-group'; end if;
  if not hh69._same_run(b.round_id, target_round) then return 'other-run'; end if;
  if not goal.is_open then return 'group-closed'; end if;
  if exists (select 1 from hh69.bookings x where x.round_id = target_round and x.emp_id = b.emp_id and x.cancelled_at is null and x.id <> b.id) then
    return 'already-in-group';
  end if;
  select min(s.starts_at) into next_own from hh69.sessions s where s.round_id = b.round_id and s.status = 'scheduled' and s.starts_at > now();
  select min(s.starts_at) into next_goal from hh69.sessions s where s.round_id = target_round and s.status = 'scheduled' and s.starts_at > now();
  if next_goal is null then return 'group-over'; end if;
  if least(next_own, next_goal) - make_interval(hours => b.cutoff) < now() then return 'too-late'; end if;
  select count(*) into ahead from hh69.seats st join hh69.sessions s on s.id = st.session_id
   where st.booking_id = b.id and st.status = 'booked' and s.round_id = b.round_id and s.kind = 'regular' and s.starts_at > now();
  if b.session_count - hh69.seats_used(b.id) + ahead <= 0 then return 'no-credit'; end if;
  return null;
end;
$$;

-- After a move the learner made or the queue made for them (staff moves are told by the staff page).
create or replace function hh69._tell_group_move(target_booking uuid, old_round uuid, new_round uuid, cause text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  goal record;
  next_at timestamptz;
  unplaced integer;
  mate record;
begin
  select c.session_count - hh69.seats_used(b.id) into unplaced from hh69.bookings b join hh69.cohorts c on c.id = b.cohort_id where b.id = target_booking;
  select * into goal from hh69.rounds where id = new_round;
  select min(s.starts_at) into next_at from hh69.seats st join hh69.sessions s on s.id = st.session_id
   where st.booking_id = target_booking and st.status = 'booked' and s.starts_at > now() and s.round_id = new_round;
  perform hh69._tell(target_booking, 'เปลี่ยนกลุ่มเรียน',
    case when cause = 'hh69.wait_seated' then 'ถึงคิวของคุณแล้ว ' else '' end || 'คุณย้ายมาเรียน ' || hh69._round_name(new_round)
      || coalesce(' ที่ ' || nullif(btrim(goal.location), ''), '') || coalesce(' ผู้สอน ' || nullif(btrim(goal.coach), ''), '')
      || coalesce(' ครั้งถัดไป ' || hh69._when(next_at), '') || ' คาบที่เรียนไปแล้วยังอยู่ครบ'
      || case when unplaced > 0 then ' ยังไม่ได้ลงคาบ ' || unplaced || ' ครั้ง เลือกคาบเองหรือติดต่อเจ้าหน้าที่' else '' end, cause);
  for mate in
    select distinct on (coalesce(l.member_id, b.id)) b.id from hh69.bookings b
      left join public.lesson_applicant_links l on l.booking_id = b.id and l.status = 'linked'
     where b.round_id in (old_round, new_round) and b.id <> target_booking and b.cancelled_at is null and b.anonymized_at is null
       and l.member_id is distinct from hh69.booking_member(target_booking)
  loop
    perform hh69._tell(mate.id, 'คู่เรียนเปลี่ยน', 'ผู้เรียนในกลุ่มของคุณมีการเปลี่ยนแปลง วัน เวลา และผู้สอนของคุณเหมือนเดิม', 'hh69.groupmates_changed');
  end loop;
end;
$$;

-- ---------- the queue ----------
-- Places of a group kept for people ahead who only wait for a class of theirs to be over
-- ('too-late' now, moved by the next sweep). Nobody behind them, or not in line, gets those.
create or replace function hh69._held_places(target_round uuid, target_booking uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from hh69.waits w
   where w.round_id = target_round and w.status = 'waiting' and w.booking_id <> target_booking
     and hh69._linked(w.booking_id) and hh69._group_problem(w.booking_id, target_round) = 'too-late'
     and not exists (select 1 from hh69.waits o where o.round_id = target_round and o.booking_id = target_booking and o.status = 'waiting' and (o.created_at, o.id) < (w.created_at, w.id))
     and (select c.waitlist_enabled from hh69.cohorts c where c.id = w.cohort_id);
$$;

create or replace function hh69.fill_round(target_round uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  w record;
  old_round uuid;
  answer text;
  passed uuid[] := '{}';
  held integer := 0;
  n integer := 0;
begin
  select rd.id, rd.cohort_id, c.waitlist_enabled into r from hh69.rounds rd join hh69.cohorts c on c.id = rd.cohort_id where rd.id = target_round;
  if r.id is null or not r.waitlist_enabled then return 0; end if;
  perform hh69._lock_places();
  loop
    if (select rd.booked + held >= rd.capacity from hh69.rounds rd where rd.id = target_round) then exit; end if;
    select * into w from hh69.waits where round_id = target_round and status = 'waiting' and id <> all (passed) order by created_at, id limit 1;
    if w.id is null then exit; end if;
    select b.round_id into old_round from hh69.bookings b where b.id = w.booking_id;
    answer := case when not hh69._linked(w.booking_id) then 'not-linked' else hh69._group_problem(w.booking_id, target_round) end;
    if answer is null then answer := hh69._move_group(w.booking_id, target_round, null, 'waitlist'); end if;
    if answer = 'moved' then
      n := n + 1;
      perform hh69._tell_group_move(w.booking_id, old_round, target_round, 'hh69.wait_seated');
      perform hh69._tell_staff(r.cohort_id, 'คิวรอได้ที่แล้ว', hh69._learner(w.booking_id) || ' ย้ายไปกลุ่ม ' || hh69._round_name(target_round), 'hh69.wait_seated_staff');
    else
      if answer = 'too-late' then held := held + 1; end if;
      update hh69.waits set last_problem = answer where id = w.id;
    end if;
    passed := passed || w.id;
  end loop;
  return n;
end;
$$;

create or replace function hh69.fill_session(target_session uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sess record;
  w record;
  answer text;
  passed uuid[] := '{}';
  n integer := 0;
begin
  select s.id, s.cohort_id, s.round_id, c.waitlist_enabled, c.waitlist_auto_hours into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session;
  if sess.id is null then return 0; end if;
  perform hh69._lock_places();
  if not exists (select 1 from hh69.waits where session_id = target_session and status = 'waiting')
     and (sess.round_id is null or not exists (select 1 from hh69.waits where round_id = sess.round_id and status = 'waiting')) then
    return 0;
  end if;
  -- Someone who wants the whole group goes before someone who wants one class of it.
  if sess.round_id is not null then perform hh69.fill_round(sess.round_id); end if;

  select s.id, s.cohort_id, s.round_id, s.status, s.starts_at, s.capacity, c.waitlist_enabled, c.waitlist_auto_hours into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session for update of s;
  if sess.status <> 'scheduled' then
    for w in update hh69.waits set status = 'closed', closed_at = now(), last_problem = 'class-cancelled'
              where session_id = target_session and status = 'waiting' returning booking_id loop
      perform hh69._tell(w.booking_id, 'คิวรอปิดแล้ว', 'คาบ ' || hh69._when(sess.starts_at) || ' ถูกยกเลิก คุณจึงไม่ต้องรอคิวนี้แล้ว', 'hh69.wait_closed');
    end loop;
    return 0;
  end if;
  if not sess.waitlist_enabled or sess.starts_at <= now() then return 0; end if;

  loop
    if (select count(*) from hh69.seats where session_id = target_session and status <> 'cancelled') >= sess.capacity then exit; end if;
    select * into w from hh69.waits where session_id = target_session and status = 'waiting' and id <> all (passed) order by created_at, id limit 1;
    if w.id is null then exit; end if;
    if sess.starts_at - make_interval(hours => sess.waitlist_auto_hours) < now() then
      if w.staff_told_at is null then
        perform hh69._tell_staff(sess.cohort_id, 'มีที่ว่าง รอเจ้าหน้าที่จัด',
          'คาบ ' || hh69._when(sess.starts_at) || ' มีที่ว่างและมีคนรอคิว เหลือเวลาน้อยกว่า ' || sess.waitlist_auto_hours || ' ชม. ระบบจึงไม่จัดให้เอง', 'hh69.wait_needs_staff');
        update hh69.waits set staff_told_at = now() where session_id = target_session and status = 'waiting';
      end if;
      exit;
    end if;
    answer := case when not hh69._linked(w.booking_id) then 'not-linked'
                   when sess.round_id is null or not hh69._same_run((select b.round_id from hh69.bookings b where b.id = w.booking_id), sess.round_id) then 'other-run' end;
    if answer is null then answer := hh69._take_class(w.booking_id, target_session, w.give_up_seat, 'waitlist'); end if;
    if answer in ('booked', 'moved') then
      n := n + 1;
      update hh69.waits set status = 'seated', closed_at = now(), last_problem = null where id = w.id;
      perform hh69._tell(w.booking_id, 'ถึงคิวของคุณแล้ว', 'คุณได้ที่ในคาบ ' || hh69._when(sess.starts_at)
        || case when answer = 'moved' then ' แทนคาบเดิมที่เลือกไว้' else ' ใช้สิทธิ์ 1 ครั้ง' end, 'hh69.wait_seated');
      perform hh69._tell_staff(sess.cohort_id, 'คิวรอได้ที่แล้ว', hh69._learner(w.booking_id) || ' ได้ที่ในคาบ ' || hh69._when(sess.starts_at), 'hh69.wait_seated_staff');
    else
      update hh69.waits set last_problem = answer where id = w.id;
    end if;
    passed := passed || w.id;
  end loop;
  return n;
end;
$$;

-- Runs at commit, when a swap or a move has already put its own learners in place.
create or replace function hh69.on_place_free()
returns trigger
language plpgsql security definer set search_path = '' as $$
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
  return null;
end;
$$;

-- Staff edit groups directly: the lock has to come before the row is locked.
create or replace function hh69.on_round_edit()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform hh69._lock_places();
  return null;
end;
$$;
drop trigger if exists rounds_lock_places on hh69.rounds;
create trigger rounds_lock_places before update of capacity, is_open on hh69.rounds for each statement execute function hh69.on_round_edit();

drop trigger if exists seats_place_free on hh69.seats;
create constraint trigger seats_place_free after update of status on hh69.seats deferrable initially deferred
  for each row when (new.status = 'cancelled' and old.status <> 'cancelled') execute function hh69.on_place_free();
drop trigger if exists sessions_place_free on hh69.sessions;
create constraint trigger sessions_place_free after update of status, capacity on hh69.sessions deferrable initially deferred
  for each row when (new.capacity > old.capacity or new.status is distinct from old.status) execute function hh69.on_place_free();
drop trigger if exists rounds_place_free on hh69.rounds;
create constraint trigger rounds_place_free after update of booked, capacity, is_open on hh69.rounds deferrable initially deferred
  for each row when (new.capacity - new.booked > old.capacity - old.booked or (new.is_open and not old.is_open)) execute function hh69.on_place_free();

drop trigger if exists cohorts_queue_opened on hh69.cohorts;
create constraint trigger cohorts_queue_opened after update of waitlist_enabled, self_move_enabled, move_scope, waitlist_auto_hours, move_cutoff_hours, cancel_cutoff_hours on hh69.cohorts deferrable initially deferred
  for each row when (new.waitlist_enabled and (new.waitlist_enabled, new.self_move_enabled, new.move_scope, new.waitlist_auto_hours, new.move_cutoff_hours, new.cancel_cutoff_hours)
    is distinct from (old.waitlist_enabled, old.self_move_enabled, old.move_scope, old.waitlist_auto_hours, old.move_cutoff_hours, old.cancel_cutoff_hours)) execute function hh69.on_place_free();

-- The queue follows what staff do: seated by hand, or the application is gone.
create or replace function hh69.on_wait_over()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'seats' then
    update hh69.waits set status = 'seated', closed_at = now(), closed_by = (select auth.uid())
     where session_id = new.session_id and booking_id = new.booking_id and status = 'waiting';
  else
    update hh69.waits set status = 'closed', closed_at = now(), closed_by = (select auth.uid()), last_problem = 'not-active'
     where booking_id = new.id and status = 'waiting';
  end if;
  return null;
end;
$$;
drop trigger if exists seats_wait_over on hh69.seats;
create trigger seats_wait_over after insert on hh69.seats for each row when (new.status <> 'cancelled') execute function hh69.on_wait_over();
drop trigger if exists bookings_wait_over on hh69.bookings;
create trigger bookings_wait_over after update of cancelled_at, anonymized_at on hh69.bookings
  for each row when (new.cancelled_at is not null or new.anonymized_at is not null) execute function hh69.on_wait_over();

-- Free places with people waiting, tried again: once a day (/api/cron/lessons) for all projects, e.g.
-- for those who only waited for a class to be over, and for one project when its rules change.
create or replace function hh69.sweep_waits(target_cohort uuid default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  one record;
  n integer := 0;
begin
  perform hh69._lock_places();
  for one in
    select w.round_id, min(w.created_at) as since from hh69.waits w join hh69.rounds r on r.id = w.round_id
     where w.status = 'waiting' and r.booked < r.capacity and (target_cohort is null or w.cohort_id = target_cohort)
     group by w.round_id order by since
  loop
    n := n + hh69.fill_round(one.round_id);
  end loop;
  for one in
    select w.session_id, min(s.starts_at) as at from hh69.waits w join hh69.sessions s on s.id = w.session_id
     where w.status = 'waiting' and s.status = 'scheduled' and s.starts_at > now() and (target_cohort is null or w.cohort_id = target_cohort)
       and (select count(*) from hh69.seats x where x.session_id = s.id and x.status <> 'cancelled') < s.capacity
     group by w.session_id order by at
  loop
    n := n + hh69.fill_session(one.session_id);
  end loop;
  return n;
end;
$$;

-- ---------- staff ----------
-- The functions that free or give places, as before but taking the lock of the queue first; a class
-- that was cancelled too late is not charged twice, and its credit comes back when the club cancels.
create or replace function hh69.cancel_booking(p_booking_id uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_round uuid;
begin
  if not hh69.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform hh69._lock_places();
  select b.round_id into v_round from hh69.bookings b
   where b.id = p_booking_id and b.cancelled_at is null;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;

  perform 1 from hh69.rounds where id = v_round for update;
  update hh69.bookings
     set cancelled_at = now(), cancelled_by = (select auth.uid()), cancel_reason = p_reason
   where id = p_booking_id and cancelled_at is null;
  if found then
    update hh69.rounds set booked = booked - 1 where id = v_round;
  end if;
end $$;

create or replace function hh69.schedule_cohort(target_cohort uuid, sessions jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  cohort record;
  item record;
  added_sessions integer := 0;
  moved integer := 0;
  removed integer := 0;
  added_seats integer := 0;
  released integer := 0;
  learner record;
  n integer;
begin
  if not hh69.is_admin() then raise exception 'FORBIDDEN' using errcode = 'P0001'; end if;
  select * into cohort from hh69.cohorts where id = target_cohort;
  if cohort.id is null then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform hh69._lock_places();
  perform 1 from hh69.rounds where cohort_id = target_cohort order by id for update;
  perform pg_advisory_xact_lock(hashtextextended('hh69.schedule:' || target_cohort::text, 0));

  for item in
    select r.id as round_id, (x->>'index')::smallint as idx, (x->>'starts_at')::timestamptz as starts_at, (x->>'ends_at')::timestamptz as ends_at,
           greatest(r.capacity, 1) as capacity, r.coach_id, r.coach, r.location
      from jsonb_array_elements(coalesce(sessions, '[]'::jsonb)) x
      join hh69.rounds r on r.id = (x->>'round_id')::uuid and r.cohort_id = target_cohort
     order by 3
  loop
    insert into hh69.sessions (cohort_id, round_id, kind, session_index, starts_at, ends_at, capacity, min_to_run, coach_id, coach_name, location, created_by)
    values (target_cohort, item.round_id, 'regular', item.idx, item.starts_at, item.ends_at, item.capacity, least(2, item.capacity),
            item.coach_id, item.coach, item.location, (select auth.uid()))
    on conflict (round_id, session_index) where round_id is not null do nothing;
    get diagnostics n = row_count;
    added_sessions := added_sessions + n;
    if n = 0 then
      update hh69.sessions s
         set starts_at = item.starts_at, ends_at = item.ends_at, coach_id = item.coach_id, coach_name = item.coach, location = item.location,
             capacity = t.capacity, min_to_run = least(2, t.capacity), updated_at = now()
        from (select greatest(item.capacity, count(st.id))::smallint as capacity
                from hh69.sessions s2 left join hh69.seats st on st.session_id = s2.id and st.status <> 'cancelled'
               where s2.round_id = item.round_id and s2.session_index = item.idx) t
       where s.round_id = item.round_id and s.session_index = item.idx and s.status = 'scheduled'
         and s.starts_at > now() and item.starts_at > now()
         and not exists (select 1 from hh69.seats st where st.session_id = s.id and st.status in ('attended', 'late', 'absent'))
         and (s.starts_at, s.ends_at, s.coach_id, s.coach_name, s.location, s.capacity)
             is distinct from (item.starts_at, item.ends_at, item.coach_id, item.coach, item.location, t.capacity);
      get diagnostics n = row_count;
      moved := moved + n;
    end if;
  end loop;

  -- A shorter course: sessions past its new end that nobody has attended go.
  for item in
    select s.id from hh69.sessions s
     where s.cohort_id = target_cohort and s.kind = 'regular' and s.session_index > cohort.session_count and s.starts_at > now()
       and not exists (select 1 from hh69.seats st where st.session_id = s.id and st.status in ('attended', 'late', 'absent'))
  loop
    for learner in select st.booking_id from hh69.seats st where st.session_id = item.id and st.status = 'booked' loop
      perform hh69.record_event(learner.booking_id, 'staff_adjustment', 0, 'โครงการลดจำนวนครั้งเหลือ ' || cohort.session_count || ' ครั้ง', cohort.title);
    end loop;
    delete from hh69.sessions where id = item.id;
    removed := removed + 1;
  end loop;

  for learner in
    select b.id, (b.cancelled_at is null and b.anonymized_at is null) as active
      from hh69.bookings b where b.cohort_id = target_cohort order by b.created_at, b.id
  loop
    if not learner.active then released := released + hh69.release_booking(learner.id); end if;
  end loop;
  for learner in
    select b.id from hh69.bookings b
     where b.cohort_id = target_cohort and b.cancelled_at is null and b.anonymized_at is null order by b.created_at, b.id
  loop
    added_seats := added_seats + hh69.seat_booking(learner.id);
  end loop;

  return jsonb_build_object('sessions', added_sessions, 'moved', moved, 'removed', removed, 'seats', added_seats, 'released', released);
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
  paid boolean;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  perform hh69._lock_places();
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
  -- Back into the class they cancelled too late: it is paid for already.
  paid := exists (select 1 from hh69.seats where session_id = target_session and booking_id = target_booking and credit_kept);
  if not sess.is_extra and not paid then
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

  update hh69.seats set credit_kept = false, updated_at = now() where session_id = target_session and booking_id = target_booking and credit_kept;
  insert into hh69.seats (session_id, booking_id, source, created_by)
  values (target_session, target_booking, case when sess.kind = 'makeup' then 'makeup' else 'refill' end, (select auth.uid()));
  perform hh69.record_event(target_booking, 'booked', case when sess.is_extra or paid then 0 else -1 end,
    case when sess.is_extra then 'เข้าคาบพิเศษ (ไม่ตัดสิทธิ์) ' when sess.kind = 'makeup' then 'จองคาบสำรอง ' else 'เข้าเรียนแทนที่นั่งว่าง ' end
      || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI'), sess.cohort_title);
  return 'booked';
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
  perform hh69._lock_places();
  select s.*, c.title as cohort_title into sess from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session for update of s;
  if sess.id is null or sess.status <> 'scheduled' then return 0; end if;
  update hh69.sessions set status = 'cancelled', cancel_reason = left(why, 300), updated_at = now() where id = target_session;
  for seat in select * from hh69.seats where session_id = target_session and status = 'booked' loop
    update hh69.seats set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), note = 'คาบถูกยกเลิก', updated_at = now() where id = seat.id;
    perform hh69.record_event(seat.booking_id, 'session_cancelled_credit_returned', case when sess.is_extra then 0 else 1 end,
      'คาบ ' || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI') || ' ถูกยกเลิก' || coalesce(': ' || why, ''), sess.cohort_title);
    n := n + 1;
  end loop;
  -- The class never ran: those who cancelled too late get their credit back as well.
  for seat in select * from hh69.seats where session_id = target_session and credit_kept loop
    update hh69.seats set credit_kept = false, updated_at = now() where id = seat.id;
    perform hh69.record_event(seat.booking_id, 'session_cancelled_credit_returned', 1,
      'คาบ ' || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI') || ' ถูกยกเลิก คืนสิทธิ์ที่ยกเลิกช้า', sess.cohort_title);
  end loop;
  return n;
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
  perform hh69._lock_places();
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

-- Staff give a waiting learner the place themselves (any time before the class starts, any order).
create or replace function hh69.seat_wait(target_wait uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  w record;
  old_round uuid;
  answer text;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  select * into w from hh69.waits where id = target_wait;
  if w.id is null then return 'not-found'; end if;
  perform hh69._lock_places();
  select * into w from hh69.waits where id = target_wait for update;
  if w.status <> 'waiting' then return 'not-waiting'; end if;
  if w.round_id is not null then
    select b.round_id into old_round from hh69.bookings b where b.id = w.booking_id;
    answer := hh69._move_group(w.booking_id, w.round_id, null, 'staff');
    if answer = 'moved' then perform hh69._tell_group_move(w.booking_id, old_round, w.round_id, 'hh69.wait_seated'); end if;
  else
    perform 1 from hh69.sessions where id = w.session_id for update;
    answer := hh69._take_class(w.booking_id, w.session_id, w.give_up_seat, 'staff');
    -- The class they offered can no longer be given back: they may still have a credit of their own.
    if answer = 'give-up-late' then answer := hh69._take_class(w.booking_id, w.session_id, null, 'staff'); end if;
    if answer in ('booked', 'moved') then
      update hh69.waits set status = 'seated', closed_at = now(), closed_by = (select auth.uid()), last_problem = null where id = w.id;
      perform hh69._tell(w.booking_id, 'ถึงคิวของคุณแล้ว', 'เจ้าหน้าที่จัดให้คุณเรียนในคาบ ' || hh69._when((select s.starts_at from hh69.sessions s where s.id = w.session_id)), 'hh69.wait_seated');
    end if;
  end if;
  return answer;
end;
$$;

-- Staff give back the credit of a class cancelled too late.
create or replace function hh69.return_late_credit(target_seat uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  seat record;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  perform hh69._lock_places();
  perform 1 from hh69.bookings where id = (select st.booking_id from hh69.seats st where st.id = target_seat) for update;
  select st.booking_id, s.starts_at, c.title into seat
    from hh69.seats st join hh69.sessions s on s.id = st.session_id join hh69.cohorts c on c.id = s.cohort_id where st.id = target_seat;
  update hh69.seats set credit_kept = false, updated_at = now() where id = target_seat and credit_kept;
  if not found then return 'no-late-credit'; end if;
  perform hh69.record_event(seat.booking_id, 'staff_adjustment', 1, 'เจ้าหน้าที่คืนสิทธิ์คาบที่ยกเลิกช้า ' || hh69._when(seat.starts_at), seat.title);
  perform hh69._tell(seat.booking_id, 'ได้สิทธิ์เรียนคืน', 'เจ้าหน้าที่คืนสิทธิ์ 1 ครั้ง ของคาบ ' || hh69._when(seat.starts_at) || ' ที่ยกเลิกช้า', 'hh69.credit_returned');
  return 'credit-returned';
end;
$$;

create or replace function hh69.drop_wait(target_wait uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  w record;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  update hh69.waits set status = 'closed', closed_at = now(), closed_by = (select auth.uid()) where id = target_wait and status = 'waiting' returning * into w;
  if w.id is null then return 'not-waiting'; end if;
  perform hh69._tell(w.booking_id, 'คิวรอปิดแล้ว', 'เจ้าหน้าที่นำคุณออกจากคิวรอ' || coalesce('คาบ ' || hh69._when((select s.starts_at from hh69.sessions s where s.id = w.session_id)), 'กลุ่ม ' || hh69._round_name(w.round_id)), 'hh69.wait_closed');
  return 'dropped';
end;
$$;

-- ---------- the learner ----------
create or replace function public.my_cancel_class(target_seat uuid, only_free boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  seat record;
  sess record;
  back boolean;
begin
  select st.id, st.booking_id, s.cohort_id into seat from hh69.seats st join hh69.sessions s on s.id = st.session_id where st.id = target_seat;
  if seat.id is null or not hh69._is_mine(seat.booking_id) then return 'forbidden'; end if;
  perform hh69._lock_places();
  perform 1 from hh69.bookings where id = seat.booking_id for update;
  select * into seat from hh69.seats where id = target_seat for update;
  select s.*, c.title as cohort_title, c.self_cancel_enabled, c.cancel_cutoff_hours into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = seat.session_id;
  if not sess.self_cancel_enabled then return 'disabled'; end if;
  if seat.status <> 'booked' or sess.status <> 'scheduled' then return 'not-booked'; end if;
  if sess.starts_at <= now() then return 'started'; end if;
  back := sess.is_extra or sess.starts_at - make_interval(hours => sess.cancel_cutoff_hours) >= now();
  -- They were told it gives the class back: ask again rather than use it up.
  if only_free and not back then return 'cancel-now-late'; end if;
  update hh69.seats set status = 'cancelled', credit_kept = not back, cancelled_at = now(), cancelled_by = (select auth.uid()), note = 'ผู้เรียนยกเลิกเอง', updated_at = now()
   where id = target_seat;
  if back then
    perform hh69.record_event(seat.booking_id, 'cancel_credit_returned', case when sess.is_extra then 0 else 1 end, 'ผู้เรียนยกเลิกคาบ ' || hh69._when(sess.starts_at), sess.cohort_title);
  else
    perform hh69.record_event(seat.booking_id, 'staff_adjustment', 0,
      'ผู้เรียนยกเลิกคาบ ' || hh69._when(sess.starts_at) || ' ช้ากว่า ' || sess.cancel_cutoff_hours || ' ชม. ก่อนเรียน ไม่คืนสิทธิ์', sess.cohort_title);
  end if;
  insert into hh69.moves (cohort_id, booking_id, kind, via, from_session, from_round, seat_id, actor_user_id)
  values (sess.cohort_id, seat.booking_id, 'cancel', 'self', sess.id, sess.round_id, target_seat, (select auth.uid()));
  return case when back then 'cancelled' else 'cancelled-late' end;
end;
$$;

-- Take a free class, or move one of their own to it (give_up); `queue` = wait in line when it is full.
create or replace function public.my_take_class(target_booking uuid, target_session uuid, give_up uuid default null, queue boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  b record;
  sess record;
  problem text;
begin
  if not hh69._is_mine(target_booking) then return 'forbidden'; end if;
  select bk.id, bk.cohort_id into b from hh69.bookings bk where bk.id = target_booking;
  perform hh69._lock_places();
  select s.id, s.cohort_id, s.round_id, s.starts_at, s.capacity, c.self_move_enabled, c.waitlist_enabled, c.waitlist_auto_hours, c.max_waits into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session for update of s;
  if sess.id is null or sess.cohort_id <> b.cohort_id then return 'not-found'; end if;
  if not (sess.self_move_enabled or sess.waitlist_enabled) then return 'disabled'; end if;
  if sess.round_id is null or not hh69._same_run((select bk.round_id from hh69.bookings bk where bk.id = target_booking), sess.round_id) then return 'other-run'; end if;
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
$$;

create or replace function public.my_move_group(target_booking uuid, target_round uuid, queue boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  b record;
  rules record;
  has_place boolean;
  problem text;
  answer text;
begin
  if not hh69._is_mine(target_booking) then return 'forbidden'; end if;
  select bk.id, bk.cohort_id into b from hh69.bookings bk where bk.id = target_booking;
  perform hh69._lock_places();
  -- Whoever is ahead in line and can move goes first.
  perform hh69.fill_round(target_round);
  select bk.id, bk.cohort_id, bk.round_id into b from hh69.bookings bk where bk.id = target_booking;
  select c.waitlist_enabled, c.max_waits into rules from hh69.cohorts c where c.id = b.cohort_id;
  problem := hh69._group_problem(target_booking, target_round);
  has_place := (select r.booked + hh69._held_places(r.id, target_booking) < r.capacity from hh69.rounds r where r.id = target_round);
  -- Too close to a class to move now, but in time to queue for a group that is full anyway.
  if problem = 'too-late' and queue and rules.waitlist_enabled and not has_place then problem := null; end if;
  if problem is not null then return problem; end if;
  if has_place then
    answer := hh69._move_group(target_booking, target_round, null, 'self');
    if answer = 'moved' then
      perform hh69._tell_group_move(target_booking, b.round_id, target_round, 'hh69.group_moved');
      perform hh69._tell_staff(b.cohort_id, 'ผู้เรียนย้ายกลุ่มเอง', hh69._learner(target_booking) || ' ย้ายจาก ' || hh69._round_name(b.round_id) || ' ไป ' || hh69._round_name(target_round), 'hh69.self_moved_staff');
    end if;
    return answer;
  end if;
  if not queue or not rules.waitlist_enabled then return 'group-full'; end if;
  if exists (select 1 from hh69.waits w where w.round_id = target_round and w.booking_id = target_booking and w.status = 'waiting') then return 'already-waiting'; end if;
  if hh69._live_waits(target_booking) >= rules.max_waits then return 'max-waits'; end if;
  insert into hh69.waits (cohort_id, booking_id, round_id) values (b.cohort_id, target_booking, target_round);
  return 'waiting';
end;
$$;

create or replace function public.my_leave_wait(target_wait uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  w record;
begin
  select * into w from hh69.waits where id = target_wait;
  if w.id is null or not hh69._is_mine(w.booking_id) then return 'forbidden'; end if;
  perform hh69._lock_places();
  update hh69.waits set status = 'left', closed_at = now(), closed_by = (select auth.uid()) where id = target_wait and status = 'waiting';
  return case when found then 'left' else 'not-waiting' end;
end;
$$;

-- Everything the member's board shows. Counts of other people, never their names.
create or replace function public.my_class_boards()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'booking_id', b.id, 'project', c.title, 'round_id', b.round_id, 'session_count', c.session_count,
    'credit', c.session_count - hh69.seats_used(b.id),
    'waits', hh69._live_waits(b.id),
    'rules', jsonb_build_object('self_move', c.self_move_enabled, 'self_cancel', c.self_cancel_enabled, 'waitlist', c.waitlist_enabled,
      'move_scope', c.move_scope, 'move_cutoff_hours', c.move_cutoff_hours, 'waitlist_auto_hours', c.waitlist_auto_hours,
      'max_waits', c.max_waits, 'cancel_cutoff_hours', c.cancel_cutoff_hours),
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
             or exists (select 1 from hh69.waits w where w.session_id = s.id and w.booking_id = b.id and w.status = 'waiting')))
  ) order by b.created_at desc), '[]'::jsonb)
    from public.members m
    join public.lesson_applicant_links l on l.member_id = m.id and l.status = 'linked'
    join hh69.bookings b on b.id = l.booking_id and b.cancelled_at is null and b.anonymized_at is null
    join hh69.cohorts c on c.id = b.cohort_id
   where m.user_id = (select auth.uid()) and m.archived_at is null and m.status = 'active';
$$;

-- ---------- check-in opens as the project says ----------
-- For the buttons on the instructor's pages too: instructors cannot read an unpublished project.
create or replace function hh69.checkin_minutes(cohort_ids uuid[])
returns table (id uuid, checkin_open_minutes smallint)
language sql stable security definer set search_path = '' as $$
  select c.id, c.checkin_open_minutes from hh69.cohorts c
   where c.id = any (cohort_ids) and (c.is_published or hh69.is_admin()
      or exists (select 1 from public.lesson_coaches lc where lc.club_id = c.club_id and lc.user_id = (select auth.uid()) and lc.status = 'active'));
$$;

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
  select s.*, c.late_counts_attended, c.title as cohort_title, c.session_count, c.checkin_open_minutes into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = seat.session_id;
  if not (hh69.is_admin() or hh69.is_session_coach(sess.id)) then return 'forbidden'; end if;
  if sess.status <> 'scheduled' or seat.status = 'cancelled' then return 'not-active'; end if;
  -- Shortly before the start, not days ahead by mistake.
  if now() < sess.starts_at - make_interval(mins => sess.checkin_open_minutes) then return 'too-early'; end if;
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

-- ---------- staff: the member's page also shows their board ----------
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
    'boards', public.my_class_boards(),
    'queue', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.my_lesson_bookings() x),
    'overview', (select to_jsonb(x) from (select public.my_lesson_overview() as value) x) -> 'value',
    'score_cards', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.member_pending_score_cards() x)
  ) into answer;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(claim_sub, ''), true);
  return answer;
end;
$$;

-- ---------- a copied project keeps its rules ----------
create or replace function hh69.duplicate_cohort(
  p_cohort_id   uuid,
  p_title       text,
  p_slug        text,
  p_is_test     boolean,
  p_publish     boolean,
  p_copy_rounds boolean,
  p_shift_days  integer default 0
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_shift interval := make_interval(days => coalesce(p_shift_days, 0));
begin
  if coalesce(p_shift_days, 0) % 7 <> 0 then
    raise exception 'INVALID' using errcode = 'P0001', detail = 'p_shift_days';
  end if;
  insert into hh69.cohorts (
    club_id, title, slug, mode, open_at, close_at, max_per_person, terms_md, must_scroll,
    member_lookup_url, member_lookup_label, require_nickname, require_member_no, require_line_id,
    require_roster, session_count, skip_dates, page_title, contact_text,
    self_move_enabled, self_cancel_enabled, waitlist_enabled, move_scope, move_cutoff_hours, waitlist_auto_hours, max_waits, checkin_open_minutes, cancel_cutoff_hours, late_counts_attended,
    is_published, is_test, created_by)
  select c.club_id, p_title, p_slug, c.mode, c.open_at + v_shift, c.close_at + v_shift, c.max_per_person, c.terms_md, c.must_scroll,
         c.member_lookup_url, c.member_lookup_label, c.require_nickname, c.require_member_no, c.require_line_id,
         c.require_roster, c.session_count, c.skip_dates, c.page_title, c.contact_text,
         c.self_move_enabled, c.self_cancel_enabled, c.waitlist_enabled, c.move_scope, c.move_cutoff_hours, c.waitlist_auto_hours, c.max_waits, c.checkin_open_minutes, c.cancel_cutoff_hours, c.late_counts_attended,
         p_publish, p_is_test,
         (select auth.uid())
    from hh69.cohorts c
   where c.id = p_cohort_id
  returning id into v_id;

  if v_id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  if p_copy_rounds then
    insert into hh69.rounds (cohort_id, starts_at, ends_at, weekdays, coach, coach_id, location, capacity, is_open, move_set)
    select v_id, r.starts_at + v_shift, r.ends_at + v_shift, r.weekdays, r.coach, r.coach_id, r.location, r.capacity, r.is_open, r.move_set
      from hh69.rounds r
     where r.cohort_id = p_cohort_id;
  end if;

  return v_id;
end $$;

-- ---------- instructor codes ----------
create table if not exists public.lesson_coach_code_settings (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  prefix text not null default 'PEAGC' check (prefix ~ '^[A-Z0-9]{2,10}$'),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create table if not exists public.lesson_coach_types (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  code text not null check (code ~ '^[A-Z]{1,5}$'),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (club_id, code),
  unique (club_id, id)
);

alter table public.lesson_coaches
  add column if not exists type_id uuid,
  add column if not exists code_no smallint check (code_no is null or code_no between 1 and 999);
alter table public.lesson_coaches drop constraint if exists lesson_coaches_type_fkey;
alter table public.lesson_coaches add constraint lesson_coaches_type_fkey foreign key (club_id, type_id) references public.lesson_coach_types (club_id, id);
alter table public.lesson_coaches drop constraint if exists lesson_coaches_code_whole;
alter table public.lesson_coaches add constraint lesson_coaches_code_whole check ((type_id is null) = (code_no is null));
-- Archived instructors keep their number, so a code never means two people.
create unique index if not exists lesson_coaches_code_key on public.lesson_coaches (type_id, code_no) where type_id is not null;

create or replace function public.lesson_coach_code_defaults()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.lesson_coach_code_settings (club_id) values (new.id) on conflict do nothing;
  insert into public.lesson_coach_types (club_id, code, name) values (new.id, 'TP', 'Teaching Pro'), (new.id, 'GI', 'Golf Instructor') on conflict do nothing;
  return null;
end;
$$;
drop trigger if exists clubs_coach_code_defaults on public.clubs;
create trigger clubs_coach_code_defaults after insert on public.clubs for each row execute function public.lesson_coach_code_defaults();
insert into public.lesson_coach_code_settings (club_id) select c.id from public.clubs c on conflict do nothing;
insert into public.lesson_coach_types (club_id, code, name)
  select c.id, t.code, t.name from public.clubs c cross join (values ('TP', 'Teaching Pro'), ('GI', 'Golf Instructor')) t(code, name) on conflict do nothing;

alter table public.lesson_coach_code_settings enable row level security;
alter table public.lesson_coach_types enable row level security;
revoke all on public.lesson_coach_code_settings, public.lesson_coach_types from anon, authenticated;
grant select, insert, update on public.lesson_coach_code_settings to authenticated;
grant select, insert, update, delete on public.lesson_coach_types to authenticated;
grant all on public.lesson_coach_code_settings, public.lesson_coach_types to service_role;
drop policy if exists lesson_coach_code_settings_select on public.lesson_coach_code_settings;
create policy lesson_coach_code_settings_select on public.lesson_coach_code_settings for select to authenticated
  using (public._lesson_can_view(club_id) or public._lesson_is_coach_user(club_id) or public._lesson_is_member_of(club_id));
drop policy if exists lesson_coach_code_settings_write on public.lesson_coach_code_settings;
create policy lesson_coach_code_settings_write on public.lesson_coach_code_settings for all to authenticated
  using (public._lesson_is_staff(club_id)) with check (public._lesson_is_staff(club_id));
drop policy if exists lesson_coach_types_select on public.lesson_coach_types;
create policy lesson_coach_types_select on public.lesson_coach_types for select to authenticated
  using (public._lesson_can_view(club_id) or public._lesson_is_coach_user(club_id) or public._lesson_is_member_of(club_id));
drop policy if exists lesson_coach_types_write on public.lesson_coach_types;
create policy lesson_coach_types_write on public.lesson_coach_types for all to authenticated
  using (public._lesson_is_staff(club_id)) with check (public._lesson_is_staff(club_id));

-- The code as people read it. Changing the prefix or a type's letters changes every code at once.
create or replace view public.lesson_coach_codes with (security_invoker = true) as
select lc.id as coach_id, lc.club_id, lc.type_id, t.code as type_code, t.name as type_name, lc.code_no,
       s.prefix || '-' || t.code || lpad(lc.code_no::text, greatest(2, length(lc.code_no::text)), '0') as code
  from public.lesson_coaches lc
  join public.lesson_coach_types t on t.id = lc.type_id
  join public.lesson_coach_code_settings s on s.club_id = lc.club_id;
revoke all on public.lesson_coach_codes from anon;
grant select on public.lesson_coach_codes to authenticated, service_role;

-- Gives an instructor a type and a number: the next free one, or the one staff typed.
-- `new_type` null takes the code away.
create or replace function public.set_lesson_coach_code(target_coach uuid, new_type uuid, new_no integer default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  lc record;
  goal integer := new_no;
begin
  select * into lc from public.lesson_coaches where id = target_coach;
  if lc.id is null then return 'not-found'; end if;
  if not public._lesson_is_staff(lc.club_id) then return 'forbidden'; end if;
  if new_type is null then
    update public.lesson_coaches set type_id = null, code_no = null, updated_by = (select auth.uid()) where id = target_coach;
    return 'code-cleared';
  end if;
  perform 1 from public.lesson_coach_types where id = new_type and club_id = lc.club_id for update;
  if not found then return 'type-not-found'; end if;
  if goal is null then
    if lc.type_id = new_type then return 'code-set'; end if;
    select coalesce(max(code_no), 0) + 1 into goal from public.lesson_coaches where type_id = new_type;
  end if;
  if goal not between 1 and 999 then return 'invalid'; end if;
  if exists (select 1 from public.lesson_coaches where type_id = new_type and code_no = goal and id <> target_coach) then return 'code-taken'; end if;
  update public.lesson_coaches set type_id = new_type, code_no = goal, updated_by = (select auth.uid()) where id = target_coach;
  return 'code-set';
end;
$$;

-- ---------- access ----------
revoke all on function hh69._lock_places(), hh69._when(timestamptz), hh69._round_days(uuid), hh69._round_name(uuid), hh69._same_run(uuid, uuid),
  hh69._linked(uuid), hh69._is_mine(uuid), hh69._live_waits(uuid), hh69._tell(uuid, text, text, text), hh69._tell_staff(uuid, text, text, text),
  hh69._learner(uuid), hh69._class_problem(uuid, uuid, uuid), hh69._take_class(uuid, uuid, uuid, text), hh69._move_group(uuid, uuid, uuid, text),
  hh69._group_problem(uuid, uuid), hh69._tell_group_move(uuid, uuid, uuid, text), hh69.fill_round(uuid), hh69.fill_session(uuid),
  hh69.on_place_free(), hh69.on_round_edit(), hh69._held_places(uuid, uuid), hh69.on_wait_over(), hh69.sweep_waits(uuid), public.lesson_coach_code_defaults() from public, anon, authenticated;
grant execute on function hh69.sweep_waits(uuid) to service_role;
revoke all on function hh69.seat_wait(uuid), hh69.drop_wait(uuid), hh69.return_late_credit(uuid), hh69.checkin_minutes(uuid[]) from public, anon;
grant execute on function hh69.seat_wait(uuid), hh69.drop_wait(uuid), hh69.return_late_credit(uuid), hh69.checkin_minutes(uuid[]) to authenticated;
revoke all on function public.my_cancel_class(uuid, boolean), public.my_take_class(uuid, uuid, uuid, boolean), public.my_move_group(uuid, uuid, boolean),
  public.my_leave_wait(uuid), public.my_class_boards(), public.set_lesson_coach_code(uuid, uuid, integer) from public, anon;
grant execute on function public.my_cancel_class(uuid, boolean), public.my_take_class(uuid, uuid, uuid, boolean), public.my_move_group(uuid, uuid, boolean),
  public.my_leave_wait(uuid), public.my_class_boards(), public.set_lesson_coach_code(uuid, uuid, integer) to authenticated;
