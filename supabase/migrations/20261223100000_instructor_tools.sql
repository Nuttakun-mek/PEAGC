-- Instructor tools:
--   5. วันที่ไม่ว่าง: an instructor (or staff for them) marks days they cannot teach. Staff can no
--      longer put them on a project class or a club round on those days; classes they already have on
--      those days are told to staff (in-app notice + the overview's to-do list).
--   6. ค่าสอนรายเดือน: an hourly rate per instructor, kept apart from lesson_coaches because every
--      member can read that table; staff see the month's pay, the instructor sees their own.
--   7. เช็กชื่อด้วย QR for project classes: the class's instructor (or staff) shows a QR around class
--      time; a learner linked to a member scans it and their seat becomes มา (or สาย 15 minutes after
--      the start).
-- Only adds tables, functions and two triggers; no existing function is replaced. Apply before
-- deploying the code that uses it. Undo: see the end of this file.

-- ---------- 5. days an instructor cannot teach ----------
create table if not exists public.lesson_coach_away (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  coach_id uuid not null references public.lesson_coaches(id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  reason text check (reason is null or char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  constraint lesson_coach_away_range check (ends_on >= starts_on and ends_on - starts_on <= 92)
);
comment on table public.lesson_coach_away is 'days (starts_on..ends_on, Bangkok) an instructor cannot teach';
create index if not exists lesson_coach_away_coach on public.lesson_coach_away (coach_id, ends_on);
create index if not exists lesson_coach_away_club on public.lesson_coach_away (club_id, ends_on);
alter table public.lesson_coach_away enable row level security;
revoke all on public.lesson_coach_away from public, anon, authenticated;
grant select on public.lesson_coach_away to authenticated;
grant all on public.lesson_coach_away to service_role;
drop policy if exists lesson_coach_away_select on public.lesson_coach_away;
create policy lesson_coach_away_select on public.lesson_coach_away for select to authenticated
  using (public._lesson_can_view(club_id) or public._lesson_is_my_coach(coach_id));

-- Is this instructor away on this Bangkok day?
create or replace function public._coach_away_day(target_coach uuid, target_day date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.lesson_coach_away a where a.coach_id = target_coach and target_day between a.starts_on and a.ends_on);
$$;

-- Putting an away instructor on a club round refuses with COACH_AWAY (detail: the day).
create or replace function public.lesson_slot_coach_away()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.coach_id is null or new.archived_at is not null or new.status = 'cancelled' then return new; end if;
  if tg_op = 'UPDATE' and new.coach_id is not distinct from old.coach_id and new.lesson_date is not distinct from old.lesson_date then return new; end if;
  if public._coach_away_day(new.coach_id, new.lesson_date) then
    raise exception 'COACH_AWAY' using detail = to_char(new.lesson_date, 'YYYY-MM-DD'), errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists lesson_slot_coach_away on public.lesson_slots;
create trigger lesson_slot_coach_away before insert or update of coach_id, lesson_date on public.lesson_slots
  for each row execute function public.lesson_slot_coach_away();

-- The same for a project class: another instructor for a class or a group (set_session_coach,
-- set_round_coach, an approved stand-in) and a class added by staff. The group's own schedule
-- (regular classes made by schedule_cohort) is not stopped: its clashes show on the overview.
create or replace function hh69.session_coach_away()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.coach_id is null or new.status <> 'scheduled' then return new; end if;
  if tg_op = 'UPDATE' and new.coach_id is not distinct from old.coach_id then return new; end if;
  if tg_op = 'INSERT' and new.kind = 'regular' then return new; end if;
  if public._coach_away_day(new.coach_id, (new.starts_at at time zone 'Asia/Bangkok')::date) then
    raise exception 'COACH_AWAY' using detail = to_char(new.starts_at at time zone 'Asia/Bangkok', 'YYYY-MM-DD'), errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists sessions_coach_away on hh69.sessions;
create trigger sessions_coach_away before insert or update of coach_id on hh69.sessions
  for each row execute function hh69.session_coach_away();

-- Classes and rounds still to come that fall on the given away days (no check of the caller).
create or replace function public._coach_away_items(away_ids uuid[])
returns table (away_id uuid, coach_id uuid, kind text, item_id uuid, title text, starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select distinct on (x.kind, x.item_id) a.id, a.coach_id, x.kind, x.item_id, x.title, x.starts_at, x.ends_at
    from public.lesson_coach_away a
    cross join lateral (
      select 'class'::text as kind, s.id as item_id, c.title, s.starts_at, s.ends_at
        from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id
       where s.coach_id = a.coach_id and s.status = 'scheduled' and s.ends_at > now()
         and (s.starts_at at time zone 'Asia/Bangkok')::date between a.starts_on and a.ends_on
      union all
      select 'round'::text, l.id, l.title, (l.lesson_date + l.start_time) at time zone 'Asia/Bangkok', (l.lesson_date + l.end_time) at time zone 'Asia/Bangkok'
        from public.lesson_slots l
       where l.coach_id = a.coach_id and l.archived_at is null and l.status <> 'cancelled'
         and l.lesson_date between a.starts_on and a.ends_on
         and (l.lesson_date + l.end_time) at time zone 'Asia/Bangkok' > now()
    ) x
   where a.id = any (away_ids)
   order by x.kind, x.item_id, a.starts_on;
$$;

-- What staff (or the instructor, for themselves) must sort out: classes and rounds on away days.
create or replace function public.coach_away_conflicts(target_club uuid, target_coach uuid default null)
returns table (away_id uuid, coach_id uuid, coach_label text, kind text, item_id uuid, title text, starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.away_id, i.coach_id, coalesce(nullif(btrim(lc.nickname), ''), lc.full_name), i.kind, i.item_id, i.title, i.starts_at, i.ends_at
    from public._coach_away_items(array(
           select a.id from public.lesson_coach_away a
            where a.club_id = target_club and a.ends_on >= (now() at time zone 'Asia/Bangkok')::date
              and (target_coach is null or a.coach_id = target_coach))) i
    join public.lesson_coaches lc on lc.id = i.coach_id
   where (select public._lesson_can_view(target_club)) or (target_coach is not null and (select public._lesson_is_my_coach(target_coach)))
   order by i.starts_at;
$$;

-- The instructor marks days for themselves (p_coach_id null), or staff for one of the club's
-- instructors. Answers {id, classes, first_at}: classes = how many they already have on those days.
create or replace function public.add_coach_away(p_from date, p_to date, p_reason text default null, p_coach_id uuid default null)
returns json
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  who record;
  by_staff boolean;
  why text := nullif(btrim(coalesce(p_reason, '')), '');
  this_day date := (now() at time zone 'Asia/Bangkok')::date;
  made uuid;
  hits integer := 0;
  first_at timestamptz;
  span text;
begin
  if me is null then raise exception 'FORBIDDEN'; end if;
  select lc.id, lc.club_id, coalesce(nullif(btrim(lc.nickname), ''), lc.full_name) as label into who
    from public.lesson_coaches lc
   where lc.archived_at is null and ((p_coach_id is null and lc.user_id = me) or lc.id = p_coach_id)
   order by lc.created_at limit 1;
  if who.id is null then raise exception 'NO_COACH'; end if;
  by_staff := public._lesson_is_staff(who.club_id);
  if not (by_staff or public._lesson_is_my_coach(who.id)) then raise exception 'FORBIDDEN'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'INVALID_DATE'; end if;
  if p_from < this_day then raise exception 'AWAY_PAST'; end if;
  if p_to - p_from > 92 then raise exception 'AWAY_TOO_LONG'; end if;
  if char_length(why) > 500 then raise exception 'TEXT_TOO_LONG'; end if;
  if exists (select 1 from public.lesson_coach_away a where a.coach_id = who.id and a.starts_on <= p_to and p_from <= a.ends_on) then
    raise exception 'AWAY_OVERLAP';
  end if;

  insert into public.lesson_coach_away (club_id, coach_id, starts_on, ends_on, reason, created_by)
  values (who.club_id, who.id, p_from, p_to, why, me)
  returning id into made;
  select count(*)::int, min(i.starts_at) into hits, first_at from public._coach_away_items(array[made]) i;
  span := to_char(p_from, 'DD/MM/YYYY') || case when p_to > p_from then ' ถึง ' || to_char(p_to, 'DD/MM/YYYY') else '' end;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (who.club_id, me, 'lesson_coach_away.added', 'lesson_coach_away', made,
    jsonb_build_object('coach_id', who.id, 'starts_on', p_from, 'ends_on', p_to, 'reason', why),
    jsonb_build_object('source', 'rpc.add_coach_away', 'by_staff', by_staff, 'classes', hits));

  -- Staff hear about classes that now need someone else (not the one who just did it).
  if hits > 0 then
    begin
      insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body, status, metadata, created_by)
      select distinct on (m.id) who.club_id, m.id, 'system', 'lesson_update', 'ผู้สอนไม่ว่างแต่มีคาบ: ' || who.label,
             'วันที่ ' || span || ' มีคาบสอนอยู่ ' || hits || ' คาบ ต้องหาผู้สอนแทน' || coalesce(' เหตุผล: ' || why, ''), 'queued',
             jsonb_build_object('away_id', made, 'link', '/admin#todo-title', 'trigger', 'lesson.coach_away'), me
        from public.user_roles ur
        join public.members m on m.user_id = ur.user_id and m.club_id = ur.club_id and m.archived_at is null
       where ur.club_id = who.club_id and ur.role_key in ('platform_owner', 'club_admin', 'committee') and ur.user_id <> me;
    exception when others then
      raise warning 'coach away notice %: %', made, sqlerrm;
    end;
  end if;
  -- Written by staff: the instructor sees it too.
  if by_staff and not public._lesson_is_my_coach(who.id) then
    perform hh69._tell_coach(who.id, 'บันทึกวันที่คุณไม่ว่างแล้ว', 'เจ้าหน้าที่บันทึกว่าคุณไม่ว่างวันที่ ' || span || coalesce(' เหตุผล: ' || why, ''), '/coach#away', 'lesson.coach_away');
  end if;
  return json_build_object('id', made, 'coach_id', who.id, 'classes', hits, 'first_at', first_at);
end;
$$;

-- Takes days back: the instructor while they are still to come (or under way), staff any time.
create or replace function public.remove_coach_away(p_id uuid)
returns json
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  gone record;
  by_staff boolean;
begin
  if me is null then raise exception 'FORBIDDEN'; end if;
  select * into gone from public.lesson_coach_away where id = p_id for update;
  if gone.id is null then raise exception 'NO_AWAY'; end if;
  by_staff := public._lesson_is_staff(gone.club_id);
  if not (by_staff or public._lesson_is_my_coach(gone.coach_id)) then raise exception 'FORBIDDEN'; end if;
  if not by_staff and gone.ends_on < (now() at time zone 'Asia/Bangkok')::date then raise exception 'AWAY_PAST'; end if;
  delete from public.lesson_coach_away where id = gone.id;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, metadata)
  values (gone.club_id, me, 'lesson_coach_away.removed', 'lesson_coach_away', gone.id,
    jsonb_build_object('coach_id', gone.coach_id, 'starts_on', gone.starts_on, 'ends_on', gone.ends_on, 'reason', gone.reason),
    jsonb_build_object('source', 'rpc.remove_coach_away', 'by_staff', by_staff));
  return json_build_object('id', gone.id, 'coach_id', gone.coach_id);
end;
$$;

revoke all on function public._coach_away_day(uuid, date), public._coach_away_items(uuid[]),
  public.lesson_slot_coach_away(), hh69.session_coach_away() from public, anon, authenticated;
revoke all on function public.coach_away_conflicts(uuid, uuid), public.add_coach_away(date, date, text, uuid), public.remove_coach_away(uuid) from public, anon;
grant execute on function public.coach_away_conflicts(uuid, uuid), public.add_coach_away(date, date, text, uuid), public.remove_coach_away(uuid) to authenticated, service_role;

-- ---------- 6. hourly rate and the month's pay ----------
create table if not exists public.lesson_coach_pay (
  coach_id uuid primary key references public.lesson_coaches(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete cascade,
  hourly_rate numeric(10, 2) not null check (hourly_rate >= 0 and hourly_rate <= 100000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
comment on table public.lesson_coach_pay is 'baht per teaching hour of an instructor; read through lesson_coach_rates / lesson_coach_rate only';
alter table public.lesson_coach_pay enable row level security;
revoke all on public.lesson_coach_pay from public, anon, authenticated;
grant all on public.lesson_coach_pay to service_role;

-- Who may see what instructors are paid: lesson staff and the money roles of the club.
create or replace function public._lesson_sees_pay(p_club uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles ur
     where ur.club_id = p_club and ur.user_id = (select auth.uid())
       and ur.role_key in ('platform_owner', 'club_admin', 'committee', 'finance_officer', 'auditor'));
$$;

-- Lesson staff set (or with null clear) an instructor's rate.
create or replace function public.set_lesson_coach_rate(p_coach_id uuid, p_rate numeric)
returns json
language plpgsql security definer set search_path = '' as $$
declare
  who record;
  before_rate numeric;
begin
  select lc.id, lc.club_id into who from public.lesson_coaches lc where lc.id = p_coach_id and lc.archived_at is null;
  if who.id is null then raise exception 'NO_COACH'; end if;
  if not public._lesson_is_staff(who.club_id) then raise exception 'FORBIDDEN'; end if;
  if p_rate is not null and (p_rate < 0 or p_rate > 100000) then raise exception 'INVALID_RATE'; end if;
  select hourly_rate into before_rate from public.lesson_coach_pay where coach_id = who.id;
  if p_rate is null then
    delete from public.lesson_coach_pay where coach_id = who.id;
  else
    insert into public.lesson_coach_pay (coach_id, club_id, hourly_rate, updated_by)
    values (who.id, who.club_id, round(p_rate, 2), (select auth.uid()))
    on conflict (coach_id) do update set hourly_rate = excluded.hourly_rate, updated_by = excluded.updated_by, updated_at = now();
  end if;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (who.club_id, (select auth.uid()), 'lesson_coach.rate_set', 'lesson_coaches', who.id,
    jsonb_build_object('hourly_rate', before_rate), jsonb_build_object('hourly_rate', round(p_rate, 2)), jsonb_build_object('source', 'rpc.set_lesson_coach_rate'));
  return json_build_object('coach_id', who.id, 'hourly_rate', round(p_rate, 2));
end;
$$;

create or replace function public.lesson_coach_rates(p_club uuid)
returns table (coach_id uuid, hourly_rate numeric)
language sql stable security definer set search_path = '' as $$
  select p.coach_id, p.hourly_rate from public.lesson_coach_pay p
   where p.club_id = p_club and (select public._lesson_sees_pay(p_club));
$$;

-- One instructor's rate: for themselves, or for staff who may see pay. Null otherwise.
create or replace function public.lesson_coach_rate(p_coach_id uuid)
returns numeric
language sql stable security definer set search_path = '' as $$
  select p.hourly_rate from public.lesson_coach_pay p
   where p.coach_id = p_coach_id and (public._lesson_is_my_coach(p_coach_id) or public._lesson_sees_pay(p.club_id));
$$;

-- Everything the club's instructors teach in one Bangkok month, as /coach counts ชั่วโมงสอน: club
-- rounds with their own status (the page leaves out cancelled, draft and archived) and the project
-- classes that are not cancelled.
create or replace function public.coach_pay_month(p_club uuid, p_month date)
returns table (coach_id uuid, kind text, item_id uuid, lesson_date date, start_time time, end_time time, status text)
language sql stable security definer set search_path = '' as $$
  with span as (select date_trunc('month', p_month)::date as first_day, (date_trunc('month', p_month) + interval '1 month')::date as next_day)
  select l.coach_id, 'round'::text, l.id, l.lesson_date, l.start_time, l.end_time, l.status
    from public.lesson_slots l, span
   where l.club_id = p_club and l.coach_id is not null and l.archived_at is null
     and l.lesson_date >= span.first_day and l.lesson_date < span.next_day
     and (select public._lesson_sees_pay(p_club))
  union all
  select s.coach_id, 'class'::text, s.id, (s.starts_at at time zone 'Asia/Bangkok')::date,
         (s.starts_at at time zone 'Asia/Bangkok')::time, (s.ends_at at time zone 'Asia/Bangkok')::time, 'open'::text
    from hh69.sessions s
    join public.lesson_coaches lc on lc.id = s.coach_id and lc.club_id = p_club, span
   where s.status = 'scheduled'
     and (s.starts_at at time zone 'Asia/Bangkok')::date >= span.first_day and (s.starts_at at time zone 'Asia/Bangkok')::date < span.next_day
     and (select public._lesson_sees_pay(p_club));
$$;

revoke all on function public._lesson_sees_pay(uuid) from public, anon, authenticated;
revoke all on function public.set_lesson_coach_rate(uuid, numeric), public.lesson_coach_rates(uuid), public.lesson_coach_rate(uuid), public.coach_pay_month(uuid, date) from public, anon;
grant execute on function public.set_lesson_coach_rate(uuid, numeric), public.lesson_coach_rates(uuid), public.lesson_coach_rate(uuid), public.coach_pay_month(uuid, date) to authenticated, service_role;

-- ---------- 7. QR check-in for a project class ----------
create table if not exists hh69.class_checkin_tokens (
  session_id uuid primary key references hh69.sessions(id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
alter table hh69.class_checkin_tokens enable row level security;
revoke all on hh69.class_checkin_tokens from public, anon, authenticated;
grant all on hh69.class_checkin_tokens to service_role;

-- The class's instructor or staff: the QR's token, only while check-in is open (from the project's
-- check-in minutes before the start until the end). `fresh` makes a new one; the old stops working.
create or replace function hh69.class_checkin_token(target_session uuid, fresh boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  sess record;
  found_token text;
begin
  select s.id, s.status, s.starts_at, s.ends_at, c.checkin_open_minutes into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session;
  if sess.id is null then raise exception 'NO_SESSION'; end if;
  if not (hh69.is_admin() or hh69.is_session_coach(sess.id)) then raise exception 'FORBIDDEN'; end if;
  if sess.status <> 'scheduled' then raise exception 'SESSION_CLOSED'; end if;
  if now() < sess.starts_at - make_interval(mins => sess.checkin_open_minutes) then
    raise exception 'TOO_EARLY' using detail = to_char(sess.starts_at at time zone 'Asia/Bangkok', 'YYYY-MM-DD"T"HH24:MI');
  end if;
  if now() > sess.ends_at then raise exception 'TOO_LATE'; end if;
  if coalesce(fresh, false) then delete from hh69.class_checkin_tokens where session_id = sess.id; end if;
  insert into hh69.class_checkin_tokens (session_id, created_by) values (sess.id, (select auth.uid())) on conflict (session_id) do nothing;
  select t.token into found_token from hh69.class_checkin_tokens t where t.session_id = sess.id;
  return found_token;
end;
$$;

-- A signed-in learner scans the class's QR. Answers {result, title, starts_at, ends_at, ...} with
-- result one of: invalid, cancelled, not-linked, other-class (other_starts_at), not-in-class,
-- already (status), too-early (opens_at), ended, attended, late. Late = 15 minutes after the start.
create or replace function hh69.check_in_class(scanned text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  sess record;
  seat record;
  other_at timestamptz;
  opens_at timestamptz;
  base jsonb;
  answer text;
  mine uuid[];
begin
  if me is null then return jsonb_build_object('result', 'not-linked'); end if;
  select s.id, s.cohort_id, s.status, s.starts_at, s.ends_at, c.title, c.checkin_open_minutes, c.late_counts_attended into sess
    from hh69.class_checkin_tokens t join hh69.sessions s on s.id = t.session_id join hh69.cohorts c on c.id = s.cohort_id
   where t.token = btrim(coalesce(scanned, ''));
  if sess.id is null then return jsonb_build_object('result', 'invalid'); end if;
  base := jsonb_build_object('title', sess.title, 'starts_at', sess.starts_at, 'ends_at', sess.ends_at);
  if sess.status <> 'scheduled' then return base || jsonb_build_object('result', 'cancelled'); end if;

  -- The caller's own applications in this project, through their member record.
  select coalesce(array_agg(b.id), '{}') into mine
    from public.members m
    join public.lesson_applicant_links l on l.member_id = m.id and l.status = 'linked'
    join hh69.bookings b on b.id = l.booking_id and b.cancelled_at is null and b.anonymized_at is null
   where m.user_id = me and m.archived_at is null and b.cohort_id = sess.cohort_id;
  if cardinality(mine) = 0 then return base || jsonb_build_object('result', 'not-linked'); end if;

  select st.id, st.booking_id, st.status into seat
    from hh69.seats st where st.session_id = sess.id and st.status <> 'cancelled' and st.booking_id = any (mine) limit 1;
  if seat.id is null then
    select s2.starts_at into other_at
      from hh69.seats st join hh69.sessions s2 on s2.id = st.session_id
     where st.booking_id = any (mine) and st.status <> 'cancelled' and s2.status = 'scheduled' and s2.id <> sess.id
       and (s2.starts_at at time zone 'Asia/Bangkok')::date = (sess.starts_at at time zone 'Asia/Bangkok')::date
     order by abs(extract(epoch from s2.starts_at - now())) limit 1;
    if other_at is not null then return base || jsonb_build_object('result', 'other-class', 'other_starts_at', other_at); end if;
    return base || jsonb_build_object('result', 'not-in-class');
  end if;
  if seat.status <> 'booked' then return base || jsonb_build_object('result', 'already', 'status', seat.status); end if;

  opens_at := sess.starts_at - make_interval(mins => sess.checkin_open_minutes);
  if now() < opens_at then return base || jsonb_build_object('result', 'too-early', 'opens_at', opens_at); end if;
  if now() > sess.ends_at then return base || jsonb_build_object('result', 'ended'); end if;

  -- The application first, like the other functions that count credit; then the seat, still booked.
  perform 1 from hh69.bookings where id = seat.booking_id for update;
  answer := case when now() > sess.starts_at + interval '15 minutes' then 'late' else 'attended' end;
  update hh69.seats set status = answer, checked_in_at = now(), checked_in_by = me, updated_at = now()
   where id = seat.id and status = 'booked';
  if not found then
    return base || jsonb_build_object('result', 'already', 'status', (select st.status from hh69.seats st where st.id = seat.id));
  end if;
  perform hh69.record_event(seat.booking_id,
    case when answer = 'attended' or coalesce(sess.late_counts_attended, true) then 'attended' else 'absent' end, 0,
    case answer when 'attended' then 'มาเรียน' else 'มาสาย' end || ' (สแกน QR) ' || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI'),
    sess.title);
  return base || jsonb_build_object('result', answer, 'checked_in_at', now());
end;
$$;

revoke all on function hh69.class_checkin_token(uuid, boolean), hh69.check_in_class(text) from public, anon;
grant execute on function hh69.class_checkin_token(uuid, boolean), hh69.check_in_class(text) to authenticated, service_role;

-- Undo (run by hand, in this order):
--   drop function if exists hh69.check_in_class(text), hh69.class_checkin_token(uuid, boolean);
--   drop table if exists hh69.class_checkin_tokens;
--   drop function if exists public.coach_pay_month(uuid, date), public.lesson_coach_rate(uuid), public.lesson_coach_rates(uuid),
--     public.set_lesson_coach_rate(uuid, numeric), public._lesson_sees_pay(uuid);
--   drop table if exists public.lesson_coach_pay;
--   drop trigger if exists sessions_coach_away on hh69.sessions; drop trigger if exists lesson_slot_coach_away on public.lesson_slots;
--   drop function if exists public.remove_coach_away(uuid), public.add_coach_away(date, date, text, uuid), public.coach_away_conflicts(uuid, uuid),
--     public._coach_away_items(uuid[]), hh69.session_coach_away(), public.lesson_slot_coach_away(), public._coach_away_day(uuid, date);
--   drop table if exists public.lesson_coach_away;
--   delete from supabase_migrations.schema_migrations where version = '20261223100000';
