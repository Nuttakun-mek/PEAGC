-- One source of data: application → class sessions → member, without anyone copying it across.
--
-- The employee code is the key that never changes: it is unique among a club's members, staff
-- check it before they approve a member, and a member who edits it goes back to "waiting". So:
--   * a new application (any project, any year) links itself to the active member with the same
--     employee code and name. The phone number no longer has to match, since people change it.
--     Same code but another name (someone mistyped a code) still waits for staff;
--   * a new application takes its seats in the group's sessions at once; a cancelled one gives its
--     coming seats back;
--   * saving a group or the course length / no-class days moves the sessions that are still ahead
--     (sessions that started or have attendance are never touched).
-- A problem while linking or seating never refuses the application itself: it is logged, and
-- hh69.schedule_status shows staff what is missing.
-- Test projects (is_test) are never linked to members.

-- When the learner joined their present group by a move (null = since they applied).
alter table hh69.bookings add column if not exists group_since timestamptz;

create index if not exists members_club_norm_code_idx on public.members (club_id, public.lesson_norm_code(employee_code)) where archived_at is null;
create index if not exists members_club_norm_phone_idx on public.members (club_id, public.lesson_norm_phone(phone)) where archived_at is null;
create index if not exists bookings_norm_code_idx on hh69.bookings (public.lesson_norm_code(emp_id)) where cancelled_at is null and anonymized_at is null;
create index if not exists bookings_norm_phone_idx on hh69.bookings (public.lesson_norm_phone(phone)) where cancelled_at is null and anonymized_at is null;

-- ---------- linking: employee code + name ----------
-- link_matches false = only suggest, for the review card where staff tick what belongs together.
-- only_booking = look at that application alone (the trigger on a new one: cheap in an opening rush).
drop function if exists public.match_lesson_applicants(uuid, uuid);
drop function if exists public.match_lesson_applicants(uuid, uuid, boolean);
create or replace function public.match_lesson_applicants(
  target_member_id uuid, actor uuid default null, link_matches boolean default true, only_booking uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_row record;
  candidate record;
  snap record;
  new_link_id uuid;
  linked_count integer := 0;
  suggested_count integer := 0;
begin
  select id, club_id, member_code, employee_code, phone, archived_at
  into member_row from public.members where id = target_member_id;
  if member_row.id is null or member_row.archived_at is not null then
    return jsonb_build_object('linked', 0, 'suggested', 0);
  end if;

  for candidate in
    select b.id as booking_id
    from hh69.bookings b
    join hh69.cohorts c on c.id = b.cohort_id
    where c.club_id = member_row.club_id
      and not c.is_test
      and (only_booking is null or b.id = only_booking)
      and b.cancelled_at is null
      and b.anonymized_at is null
      and (
        (public.lesson_norm_code(b.emp_id) <> '' and public.lesson_norm_code(b.emp_id) = public.lesson_norm_code(member_row.employee_code))
        or (public.lesson_norm_phone(b.phone) <> '' and public.lesson_norm_phone(b.phone) = public.lesson_norm_phone(member_row.phone))
      )
      and not exists (select 1 from public.lesson_applicant_links l where l.booking_id = b.id and l.status = 'linked')
      and not exists (
        select 1 from public.lesson_applicant_links l
        where l.booking_id = b.id and l.member_id = member_row.id and l.status in ('suggested', 'rejected')
      )
  loop
    select * into snap from public.lesson_applicant_snapshot(candidate.booking_id, member_row.id);
    if link_matches and (snap.checks->>'employee_code')::boolean and (snap.checks->>'name')::boolean then
      begin
        insert into public.lesson_applicant_links (club_id, booking_id, member_id, status, method, checks, applicant, decided_by, decided_at)
        values (member_row.club_id, candidate.booking_id, member_row.id, 'linked', 'auto', snap.checks, snap.applicant, actor, now())
        returning id into new_link_id;
        perform public.lesson_record_link_events(new_link_id, actor, 'จับคู่อัตโนมัติ: รหัสพนักงานและชื่อ-นามสกุลตรงกัน');
        linked_count := linked_count + 1;
      exception when unique_violation then
        null; -- linked by someone else at the same moment
      end;
    else
      begin
        insert into public.lesson_applicant_links (club_id, booking_id, member_id, status, method, checks, applicant)
        values (member_row.club_id, candidate.booking_id, member_row.id, 'suggested', 'staff_confirmed', snap.checks, snap.applicant);
        suggested_count := suggested_count + 1;
      exception when unique_violation then
        null;
      end;
    end if;
  end loop;

  return jsonb_build_object('linked', linked_count, 'suggested', suggested_count);
end;
$$;

revoke all on function public.match_lesson_applicants(uuid, uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.match_lesson_applicants(uuid, uuid, boolean, uuid) to service_role;

-- Same candidates on the review card: without test projects.
create or replace function public.review_lesson_applicants(target_club_id uuid, target_member_ids uuid[])
returns table (member_id uuid, booking_id uuid, applicant jsonb, checks jsonb, linked_member_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, b.id,
         snap.applicant || jsonb_build_object('group_starts_at', r.starts_at),
         snap.checks,
         (select l.member_id from public.lesson_applicant_links l where l.booking_id = b.id and l.status = 'linked' limit 1)
  from public.members m
  join hh69.cohorts c on c.club_id = m.club_id and not c.is_test
  join hh69.bookings b on b.cohort_id = c.id
    and b.cancelled_at is null
    and b.anonymized_at is null
    and (
      (public.lesson_norm_code(b.emp_id) <> '' and public.lesson_norm_code(b.emp_id) = public.lesson_norm_code(m.employee_code))
      or (public.lesson_norm_phone(b.phone) <> '' and public.lesson_norm_phone(b.phone) = public.lesson_norm_phone(m.phone))
    )
  left join hh69.rounds r on r.id = b.round_id
  cross join lateral public.lesson_applicant_snapshot(b.id, m.id) snap
  where m.club_id = target_club_id
    and m.id = any (target_member_ids)
    and m.status = 'pending_verification'
    and m.archived_at is null
    -- "Not the same person" is remembered for the pair.
    and not exists (
      select 1 from public.lesson_applicant_links l
      where l.booking_id = b.id and l.member_id = m.id and l.status = 'rejected'
    )
  order by m.id, (snap.checks->>'employee_code')::boolean desc, b.created_at desc;
$$;

-- A member's code, name or phone corrected later: look again.
create or replace function public.rematch_lesson_applicants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.match_lesson_applicants(new.id, (select auth.uid()));
  exception when others then
    raise warning 'rematch_lesson_applicants: member %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function public.rematch_lesson_applicants() from public, anon, authenticated;

drop trigger if exists rematch_lesson_applicants on public.members;
create trigger rematch_lesson_applicants
after update of employee_code, first_name, last_name, full_name, phone on public.members
for each row
when (
  new.status = 'active' and old.status = 'active' and new.archived_at is null
  and (old.employee_code, old.first_name, old.last_name, old.full_name, old.phone)
      is distinct from (new.employee_code, new.first_name, new.last_name, new.full_name, new.phone)
)
execute function public.rematch_lesson_applicants();

-- ---------- seats follow the application ----------
-- Seats a learner in the sessions of their group they do not have yet, earliest first, up to the
-- credit they have left. Sessions that were over before they joined are not theirs, and a seat
-- staff cancelled is not given back. Returns how many seats were added.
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

  select b.session_count - count(*) into credit from hh69.seats where booking_id = b.id and status <> 'cancelled';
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
    if balance < n then
      perform hh69.record_event(b.id, 'staff_adjustment', n - balance, 'ปรับจำนวนครั้งของโครงการเป็น ' || b.session_count || ' ครั้ง', b.title);
    end if;
  end if;
  perform hh69.record_event(b.id, 'booked', -n, 'จัดลงคาบเรียนตามกลุ่ม ' || n || ' คาบ', b.title);
  return n;
end;
$$;

-- A cancelled application gives back the seats that are still ahead.
create or replace function hh69.release_booking(target_booking uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  update hh69.seats st
     set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), note = 'ยกเลิกการสมัคร', updated_at = now()
    from hh69.sessions s
   where s.id = st.session_id and st.booking_id = target_booking and st.status = 'booked' and s.starts_at > now();
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function hh69.on_booking_change()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m record;
begin
  if tg_op = 'INSERT' then
    if new.cancelled_at is not null or new.anonymized_at is not null then return null; end if;
    begin
      for m in
        select mb.id from public.members mb
          join hh69.cohorts c on c.id = new.cohort_id and c.club_id = mb.club_id and not c.is_test
         where mb.archived_at is null and mb.status = 'active'
           and ((public.lesson_norm_code(mb.employee_code) <> '' and public.lesson_norm_code(mb.employee_code) = public.lesson_norm_code(new.emp_id))
             or (public.lesson_norm_phone(mb.phone) <> '' and public.lesson_norm_phone(mb.phone) = public.lesson_norm_phone(new.phone)))
         -- The owner of the code first; someone who only shares the phone then finds it taken.
         order by (public.lesson_norm_code(mb.employee_code) = public.lesson_norm_code(new.emp_id)) desc nulls last, mb.id
      loop
        perform public.match_lesson_applicants(m.id, null, true, new.id);
      end loop;
    exception when others then
      raise warning 'hh69 booking %: not linked: %', new.id, sqlerrm;
    end;
    begin
      perform hh69.seat_booking(new.id);
    exception when others then
      raise warning 'hh69 booking %: not seated: %', new.id, sqlerrm;
    end;
  elsif (new.cancelled_at is not null and old.cancelled_at is null) or (new.anonymized_at is not null and old.anonymized_at is null) then
    perform hh69.release_booking(new.id);
  end if;
  return null;
end;
$$;

drop trigger if exists bookings_follow on hh69.bookings;
create trigger bookings_follow
after insert or update of cancelled_at, anonymized_at on hh69.bookings
for each row execute function hh69.on_booking_change();

-- ---------- staff: bring a project's sessions in line with its groups ----------
-- `sessions` = [{round_id, index, starts_at, ends_at}] from hh69RoundSessions. Adds what is missing,
-- moves sessions that are still ahead and have no attendance when the group's day, time, coach,
-- place or seats changed, drops those beyond a shortened course, then seats every learner.
-- Locks the groups first, as hh69.book_rounds does: someone applying at this moment either waits
-- for the new sessions or is seen here, so nobody is left without a seat.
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

-- ---------- staff: move a learner to another group, or swap two learners ----------
-- What they already attended stays; only sessions still ahead follow the new group.
create or replace function hh69.move_booking(target_booking uuid, target_round uuid, swap_with uuid default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  a record;
  b record;
  goal record;
  one record;
  n integer;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  select * into a from hh69.bookings where id = target_booking;
  if a.id is null then return 'not-found'; end if;
  -- Groups first, by id, like hh69.book_rounds and hh69.schedule_cohort.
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
  if swap_with is null then
    update hh69.rounds set booked = booked - 1 where id = a.round_id;
    update hh69.rounds set booked = booked + 1 where id = target_round;
  else
    update hh69.bookings set round_id = a.round_id, group_since = now() where id = b.id;
    perform hh69.seat_booking(b.id);
  end if;
  perform hh69.seat_booking(a.id);
  return case when swap_with is null then 'moved' else 'swapped' end;
end;
$$;

-- ---------- staff: who among the learners is a member (by employee code) ----------
create or replace function hh69.applicant_members(target_cohort uuid)
returns table (booking_id uuid, member_id uuid, member_code text, member_status text, linked boolean)
language sql stable security definer set search_path = '' as $$
  select b.id, m.id, m.member_code, m.status, l.member_id is not null
    from hh69.bookings b
    join hh69.cohorts c on c.id = b.cohort_id
    left join public.lesson_applicant_links l on l.booking_id = b.id and l.status = 'linked'
    join public.members m on m.club_id = c.club_id and m.archived_at is null
     and (m.id = l.member_id
          or (l.member_id is null and public.lesson_norm_code(m.employee_code) <> '' and public.lesson_norm_code(m.employee_code) = public.lesson_norm_code(b.emp_id)
              -- staff already said this is someone else
              and not exists (select 1 from public.lesson_applicant_links x where x.booking_id = b.id and x.member_id = m.id and x.status = 'rejected')))
   where b.cohort_id = target_cohort and b.cancelled_at is null and b.anonymized_at is null and (select hh69.is_admin());
$$;

-- ---------- staff: projects that still need something ----------
create or replace function hh69.schedule_status(target_club uuid)
returns table (cohort_id uuid, title text, learners integer, unseated integer, without_member integer)
language sql stable security definer set search_path = '' as $$
  select c.id, c.title, count(b.id)::int,
         (count(b.id) filter (where not exists (select 1 from hh69.seats st where st.booking_id = b.id)))::int,
         (count(b.id) filter (where not exists (select 1 from public.lesson_applicant_links l where l.booking_id = b.id and l.status = 'linked')
            and not exists (select 1 from public.members m where m.club_id = c.club_id and m.archived_at is null
                              and public.lesson_norm_code(m.employee_code) <> '' and public.lesson_norm_code(m.employee_code) = public.lesson_norm_code(b.emp_id)
                              and not exists (select 1 from public.lesson_applicant_links x where x.booking_id = b.id and x.member_id = m.id and x.status = 'rejected'))))::int
    from hh69.cohorts c
    join hh69.bookings b on b.cohort_id = c.id and b.cancelled_at is null and b.anonymized_at is null
   where c.club_id = target_club and not c.is_test and (select hh69.is_admin())
     -- Projects that are running or coming up, not last year's.
     and (exists (select 1 from hh69.rounds r where r.cohort_id = c.id and r.starts_at > now() - interval '60 days')
          or exists (select 1 from hh69.sessions s where s.cohort_id = c.id and s.starts_at > now()))
   group by c.id, c.title, c.created_at
   order by c.created_at desc;
$$;

-- ---------- a member's own project classes ----------
-- The signed-in member's linked applications with every seat they hold (one row without a session
-- while the project has no sessions yet). Nobody else's names.
create or replace function public.my_project_lessons()
returns table (
  booking_id uuid, project text, session_count integer, group_starts_at timestamptz, seat_id uuid, seat_status text,
  session_status text, kind text, session_index integer, starts_at timestamptz, ends_at timestamptz, coach text, location text
)
language sql stable security definer set search_path = '' as $$
  select b.id, c.title, c.session_count::int, r.starts_at, st.id, st.status, s.status, s.kind, s.session_index::int, s.starts_at, s.ends_at,
         coalesce(s.coach_name, r.coach), coalesce(s.location, r.location)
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

-- ---------- next year's project from this one ----------
-- p_shift_days moves the groups (whole weeks, so the weekdays stay) and the registration window.
drop function if exists hh69.duplicate_cohort(uuid, text, text, boolean, boolean, boolean);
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
    require_roster, session_count, skip_dates, page_title, contact_text, is_published, is_test, created_by)
  select c.club_id, p_title, p_slug, c.mode, c.open_at + v_shift, c.close_at + v_shift, c.max_per_person, c.terms_md, c.must_scroll,
         c.member_lookup_url, c.member_lookup_label, c.require_nickname, c.require_member_no, c.require_line_id,
         c.require_roster, c.session_count, c.skip_dates, c.page_title, c.contact_text, p_publish, p_is_test,
         (select auth.uid())
    from hh69.cohorts c
   where c.id = p_cohort_id
  returning id into v_id;

  if v_id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  if p_copy_rounds then
    insert into hh69.rounds (cohort_id, starts_at, ends_at, weekdays, coach, coach_id, location, capacity, is_open)
    select v_id, r.starts_at + v_shift, r.ends_at + v_shift, r.weekdays, r.coach, r.coach_id, r.location, r.capacity, r.is_open
      from hh69.rounds r
     where r.cohort_id = p_cohort_id;
  end if;

  return v_id;
end $$;

-- The copy keeps each group's instructor; the row policy still lets only project staff insert.
grant insert (coach_id) on hh69.rounds to authenticated;

-- ---------- access ----------
revoke all on function hh69.seat_booking(uuid), hh69.release_booking(uuid), hh69.on_booking_change() from public, anon, authenticated;
revoke all on function hh69.move_booking(uuid, uuid, uuid), hh69.applicant_members(uuid), hh69.schedule_status(uuid),
  hh69.duplicate_cohort(uuid, text, text, boolean, boolean, boolean, integer) from public, anon;
grant execute on function hh69.move_booking(uuid, uuid, uuid), hh69.applicant_members(uuid), hh69.schedule_status(uuid),
  hh69.duplicate_cohort(uuid, text, text, boolean, boolean, boolean, integer) to authenticated;
revoke all on function public.my_project_lessons() from public, anon;
grant execute on function public.my_project_lessons() to authenticated;
