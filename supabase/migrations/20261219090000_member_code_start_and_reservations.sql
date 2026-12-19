-- Member numbers
--
-- 1. Automatic numbers start at PEAGC-0100. 0001–0099 stay free for staff to hand out by hand.
--    The next number is the lowest free one from 100 up, skipping numbers already used by any member
--    (archived included) and reserved numbers, so a hand-picked high number never pushes the
--    sequence forward.
-- 2. Staff can reserve numbers for special members (member_code_reservations). Giving a member a
--    reserved number uses up the reservation; a number a member already has cannot be reserved.
-- 3. One spelling per number: "PEAGC-" + 4 digits, or the plain number from 10000 up. The old
--    function used lpad(), which truncates (10000 became "PEAGC-1000", a duplicate of 1000).
--
-- Uniqueness stays in the database: members(club_id, member_code) is unique (foundation schema),
-- reservations are unique per club, and the triggers below keep the two sets apart. Every writer
-- (next_member_code, the guard and the consume trigger) takes the same per-club advisory lock.

create or replace function public.format_member_code(member_number integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'PEAGC-' || case when member_number < 10000 then lpad(member_number::text, 4, '0') else member_number::text end;
$$;

-- New writes must use the canonical spelling. NOT VALID: existing rows are not re-checked here
-- (UAT has none that break it; run "validate constraint" once production data is confirmed clean).
alter table public.members drop constraint if exists members_member_code_format_check;
alter table public.members
  add constraint members_member_code_format_check
  check (member_code is null or member_code ~ '^PEAGC-([0-9]{4}|[1-9][0-9]{4,})$') not valid;

create table if not exists public.member_code_reservations (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  member_code text not null check (member_code ~ '^PEAGC-([0-9]{4}|[1-9][0-9]{4,})$'),
  note text check (note is null or char_length(note) <= 200),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (club_id, member_code)
);

alter table public.member_code_reservations enable row level security;

revoke all on public.member_code_reservations from anon;
grant select, insert, delete on public.member_code_reservations to authenticated;
grant all on public.member_code_reservations to service_role;

-- Same roles that may write members (members_write_by_admin).
drop policy if exists "member_code_reservations_by_admin" on public.member_code_reservations;
create policy "member_code_reservations_by_admin"
on public.member_code_reservations
for all
to authenticated
using (
  exists (
    select 1
    from public.user_roles ur
    where ur.club_id = member_code_reservations.club_id
      and ur.user_id = (select auth.uid())
      and ur.role_key in ('platform_owner', 'club_admin', 'committee')
  )
)
with check (
  exists (
    select 1
    from public.user_roles ur
    where ur.club_id = member_code_reservations.club_id
      and ur.user_id = (select auth.uid())
      and ur.role_key in ('platform_owner', 'club_admin', 'committee')
  )
);

-- A number a member already has cannot be reserved.
create or replace function public.member_code_reservation_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.club_id::text, 0));
  if exists (
    select 1 from public.members m where m.club_id = new.club_id and m.member_code = new.member_code
  ) then
    raise exception 'member code % is already used by a member', new.member_code
      using errcode = '23505', constraint = 'member_code_reservations_member_code_in_use';
  end if;
  return new;
end;
$$;

drop trigger if exists member_code_reservation_guard on public.member_code_reservations;
create trigger member_code_reservation_guard
before insert or update of member_code on public.member_code_reservations
for each row
execute function public.member_code_reservation_guard();

-- Giving a member a reserved number uses up the reservation.
create or replace function public.consume_member_code_reservation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.member_code is not null and (tg_op = 'INSERT' or new.member_code is distinct from old.member_code) then
    perform pg_advisory_xact_lock(hashtextextended(new.club_id::text, 0));
    delete from public.member_code_reservations r
    where r.club_id = new.club_id and r.member_code = new.member_code;
  end if;
  return new;
end;
$$;

drop trigger if exists consume_member_code_reservation on public.members;
create trigger consume_member_code_reservation
before insert or update of member_code on public.members
for each row
execute function public.consume_member_code_reservation();

-- Lowest free number from 100 up (see the header).
create or replace function public.next_member_code(target_club_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  start_number constant integer := 100;
  taken integer;
  next_number integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(target_club_id::text, 0));

  -- One free number always exists within start .. start + (used + reserved).
  select count(*) into taken from (
    select member_code from public.members where club_id = target_club_id and member_code is not null
    union all
    select member_code from public.member_code_reservations where club_id = target_club_id
  ) codes;

  select min(candidate) into next_number
  from generate_series(start_number, start_number + taken) as candidate
  where not exists (
      select 1 from public.members m
      where m.club_id = target_club_id and m.member_code = public.format_member_code(candidate)
    )
    and not exists (
      select 1 from public.member_code_reservations r
      where r.club_id = target_club_id and r.member_code = public.format_member_code(candidate)
    );

  return public.format_member_code(next_number);
end;
$$;

revoke all on function public.next_member_code(uuid) from public;
grant execute on function public.next_member_code(uuid) to authenticated;
grant execute on function public.next_member_code(uuid) to service_role;
revoke all on function public.format_member_code(integer) from public;
grant execute on function public.format_member_code(integer) to authenticated, service_role;
