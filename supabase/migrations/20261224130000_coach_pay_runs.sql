-- ค่าสอน: อนุมัติและบันทึกการจ่าย. "สรุปค่าสอนรายเดือน" (20261223100000) only adds up a month. Now:
--   * a committee member or club admin approves one instructor's month once the month is over: the
--     hours, rate and amount of that moment are kept, so later changes do not move an approved figure;
--   * finance (or a club admin) records the day it was paid. A paid month cannot be paid again or
--     re-approved, which is what stops paying twice;
--   * a club admin can take a mistake back (approval of an unpaid month, or the paid mark), audited.
-- The instructor sees the state of their own months on /coach. Nothing existing is changed.

create table if not exists public.lesson_coach_pay_runs (
  coach_id uuid not null references public.lesson_coaches(id) on delete cascade,
  month date not null check (month = date_trunc('month', month)::date),
  club_id uuid not null references public.clubs(id) on delete cascade,
  hours numeric(8, 2) not null check (hours >= 0),
  hourly_rate numeric(10, 2) not null check (hourly_rate >= 0),
  amount numeric(12, 2) not null check (amount >= 0),
  classes integer not null check (classes >= 0),
  approved_at timestamptz not null default now(),
  approved_by uuid references auth.users(id) on delete set null,
  paid_on date,
  paid_note text check (paid_note is null or char_length(paid_note) <= 200),
  paid_at timestamptz,
  paid_by uuid references auth.users(id) on delete set null,
  primary key (coach_id, month)
);
create index if not exists lesson_coach_pay_runs_club_month_idx on public.lesson_coach_pay_runs (club_id, month);

alter table public.lesson_coach_pay_runs enable row level security;
revoke all on table public.lesson_coach_pay_runs from public, anon, authenticated;
grant all on table public.lesson_coach_pay_runs to service_role;

create or replace function public._coach_pay_has_role(p_club uuid, p_roles text[])
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles ur
     where ur.club_id = p_club and ur.user_id = (select auth.uid()) and ur.role_key = any (p_roles));
$$;

-- Approve (or, before it is paid, approve again with new figures) one instructor's finished month.
-- Returns approved, reapproved, unchanged, paid, month-open, no-rate, forbidden or not-found.
create or replace function public.approve_coach_pay(p_coach_id uuid, p_month date, p_classes integer, p_hours numeric, p_rate numeric, p_amount numeric)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  who record;
  run public.lesson_coach_pay_runs;
  first_day date := date_trunc('month', p_month)::date;
begin
  select lc.id, lc.club_id into who from public.lesson_coaches lc where lc.id = p_coach_id;
  if who.id is null then return 'not-found'; end if;
  if not public._coach_pay_has_role(who.club_id, array['platform_owner', 'club_admin', 'committee']) then return 'forbidden'; end if;
  if first_day >= date_trunc('month', (now() at time zone 'Asia/Bangkok'))::date then return 'month-open'; end if;
  if p_rate is null then return 'no-rate'; end if;
  if p_classes is null or p_classes < 0 or p_hours is null or p_hours < 0 or p_rate < 0 or p_amount is null or p_amount < 0 then
    raise exception 'INVALID_PAY';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('coach-pay:' || who.id::text || first_day::text, 0));
  select * into run from public.lesson_coach_pay_runs r where r.coach_id = who.id and r.month = first_day;
  if run.coach_id is not null and run.paid_on is not null then return 'paid'; end if;
  if run.coach_id is not null and run.hours = round(p_hours, 2) and run.hourly_rate = round(p_rate, 2)
     and run.amount = round(p_amount, 2) and run.classes = p_classes then
    return 'unchanged';
  end if;

  insert into public.lesson_coach_pay_runs (coach_id, month, club_id, hours, hourly_rate, amount, classes, approved_by)
  values (who.id, first_day, who.club_id, round(p_hours, 2), round(p_rate, 2), round(p_amount, 2), p_classes, (select auth.uid()))
  on conflict (coach_id, month) do update
    set hours = excluded.hours, hourly_rate = excluded.hourly_rate, amount = excluded.amount, classes = excluded.classes,
        approved_at = now(), approved_by = excluded.approved_by;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (who.club_id, (select auth.uid()), 'coach_pay.approved', 'lesson_coaches', who.id,
    case when run.coach_id is null then null else jsonb_build_object('hours', run.hours, 'hourly_rate', run.hourly_rate, 'amount', run.amount, 'classes', run.classes) end,
    jsonb_build_object('hours', round(p_hours, 2), 'hourly_rate', round(p_rate, 2), 'amount', round(p_amount, 2), 'classes', p_classes),
    jsonb_build_object('source', 'rpc.approve_coach_pay', 'month', to_char(first_day, 'YYYY-MM')));
  return case when run.coach_id is null then 'approved' else 'reapproved' end;
end;
$$;

-- Record that an approved month was paid. Returns paid, already-paid, not-approved, bad-date or forbidden.
create or replace function public.mark_coach_pay_paid(p_coach_id uuid, p_month date, p_paid_on date, p_note text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  run public.lesson_coach_pay_runs;
  first_day date := date_trunc('month', p_month)::date;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into run from public.lesson_coach_pay_runs r where r.coach_id = p_coach_id and r.month = first_day for update;
  if run.coach_id is null then
    if exists (select 1 from public.lesson_coaches lc where lc.id = p_coach_id
                and public._coach_pay_has_role(lc.club_id, array['platform_owner', 'club_admin', 'finance_officer'])) then
      return 'not-approved';
    end if;
    return 'forbidden';
  end if;
  if not public._coach_pay_has_role(run.club_id, array['platform_owner', 'club_admin', 'finance_officer']) then return 'forbidden'; end if;
  if run.paid_on is not null then return 'already-paid'; end if;
  if p_paid_on is null or p_paid_on < first_day or p_paid_on > (now() at time zone 'Asia/Bangkok')::date then return 'bad-date'; end if;
  if note is not null and char_length(note) > 200 then note := left(note, 200); end if;

  update public.lesson_coach_pay_runs
     set paid_on = p_paid_on, paid_note = note, paid_at = now(), paid_by = (select auth.uid())
   where coach_id = run.coach_id and month = first_day;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (run.club_id, (select auth.uid()), 'coach_pay.paid', 'lesson_coaches', run.coach_id, null,
    jsonb_build_object('paid_on', p_paid_on, 'paid_note', note, 'amount', run.amount),
    jsonb_build_object('source', 'rpc.mark_coach_pay_paid', 'month', to_char(first_day, 'YYYY-MM')));
  return 'paid';
end;
$$;

-- A club admin takes back a mistake: p_what 'paid' clears the paid mark, 'approval' removes the approval
-- of a month that is not paid. Returns cleared, nothing, still-paid or forbidden.
create or replace function public.undo_coach_pay(p_coach_id uuid, p_month date, p_what text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  run public.lesson_coach_pay_runs;
  first_day date := date_trunc('month', p_month)::date;
begin
  if p_what not in ('paid', 'approval') then raise exception 'INVALID_UNDO'; end if;
  select * into run from public.lesson_coach_pay_runs r where r.coach_id = p_coach_id and r.month = first_day for update;
  if run.coach_id is null then
    return case when exists (select 1 from public.lesson_coaches lc where lc.id = p_coach_id
                              and public._coach_pay_has_role(lc.club_id, array['platform_owner', 'club_admin'])) then 'nothing' else 'forbidden' end;
  end if;
  if not public._coach_pay_has_role(run.club_id, array['platform_owner', 'club_admin']) then return 'forbidden'; end if;
  if p_what = 'paid' then
    if run.paid_on is null then return 'nothing'; end if;
    update public.lesson_coach_pay_runs set paid_on = null, paid_note = null, paid_at = null, paid_by = null
     where coach_id = run.coach_id and month = first_day;
  else
    if run.paid_on is not null then return 'still-paid'; end if;
    delete from public.lesson_coach_pay_runs where coach_id = run.coach_id and month = first_day;
  end if;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (run.club_id, (select auth.uid()), case when p_what = 'paid' then 'coach_pay.unpaid' else 'coach_pay.unapproved' end,
    'lesson_coaches', run.coach_id,
    jsonb_build_object('hours', run.hours, 'hourly_rate', run.hourly_rate, 'amount', run.amount, 'paid_on', run.paid_on, 'paid_note', run.paid_note),
    null, jsonb_build_object('source', 'rpc.undo_coach_pay', 'month', to_char(first_day, 'YYYY-MM')));
  return 'cleared';
end;
$$;

-- The month's approvals and payments, for whoever may see pay.
create or replace function public.coach_pay_runs(p_club uuid, p_month date)
returns table (coach_id uuid, hours numeric, hourly_rate numeric, amount numeric, classes integer,
               approved_at timestamptz, approved_by_name text, paid_on date, paid_note text, paid_by_name text)
language sql stable security definer set search_path = '' as $$
  select r.coach_id, r.hours, r.hourly_rate, r.amount, r.classes, r.approved_at,
         (select m.full_name from public.members m where m.user_id = r.approved_by and m.club_id = r.club_id limit 1),
         r.paid_on, r.paid_note,
         (select m.full_name from public.members m where m.user_id = r.paid_by and m.club_id = r.club_id limit 1)
    from public.lesson_coach_pay_runs r
   where r.club_id = p_club and r.month = date_trunc('month', p_month)::date
     and (select public._lesson_sees_pay(p_club));
$$;

-- An instructor's own approved and paid months (the last 12), for /coach.
create or replace function public.my_coach_pay_runs(p_coach_id uuid)
returns table (month date, amount numeric, hours numeric, approved_at timestamptz, paid_on date)
language sql stable security definer set search_path = '' as $$
  select r.month, r.amount, r.hours, r.approved_at, r.paid_on
    from public.lesson_coach_pay_runs r
   where r.coach_id = p_coach_id and public._lesson_is_my_coach(p_coach_id)
   order by r.month desc
   limit 12;
$$;

revoke all on function public._coach_pay_has_role(uuid, text[]) from public, anon, authenticated;
revoke all on function public.approve_coach_pay(uuid, date, integer, numeric, numeric, numeric), public.mark_coach_pay_paid(uuid, date, date, text),
  public.undo_coach_pay(uuid, date, text), public.coach_pay_runs(uuid, date), public.my_coach_pay_runs(uuid) from public, anon;
grant execute on function public.approve_coach_pay(uuid, date, integer, numeric, numeric, numeric), public.mark_coach_pay_paid(uuid, date, date, text),
  public.undo_coach_pay(uuid, date, text), public.coach_pay_runs(uuid, date), public.my_coach_pay_runs(uuid) to authenticated, service_role;
