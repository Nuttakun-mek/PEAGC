-- An instructor's member number is their instructor code (PEAGC-TP/GI-01), so instructors no longer
-- use up numbers of the members' series and nobody has two numbers. lesson_coaches (type_id,
-- code_no) stays the one place the code is kept; members.member_code follows it by itself:
--   * a login that becomes an instructor gets the next code (when the club has one instructor type),
--     and the member's old number goes back to the series;
--   * a changed code, prefix or type changes the member number too;
--   * code taken away, or no longer an instructor: the member gets the next free ordinary number.
-- Apply before deploying the code that uses it.

alter table public.members drop constraint if exists members_member_code_format_check;
alter table public.members
  add constraint members_member_code_format_check
  check (member_code is null or member_code ~ '^(PEAGC-([0-9]{4}|[1-9][0-9]{4,})|[A-Z0-9]{2,10}-[A-Z]{1,5}(/[A-Z]{1,5})?-[0-9]{2,3})$') not valid;

create or replace function public.refresh_member_code(target_member uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  m record;
  code text;
begin
  select id, club_id, user_id, member_code, status into m from public.members where id = target_member and archived_at is null;
  if m.id is null or (m.member_code is null and m.status <> 'active') then return; end if;
  if m.user_id is not null then
    select c.code into code
      from public.lesson_coaches lc join public.lesson_coach_codes c on c.coach_id = lc.id
     where lc.club_id = m.club_id and lc.user_id = m.user_id and lc.archived_at is null
     order by lc.created_at limit 1;
  end if;
  if code is null then
    -- An ordinary number stays; only an instructor's code is handed back.
    if m.member_code ~ '^PEAGC-[0-9]+$' then return; end if;
    code := public.next_member_code(m.club_id);
  end if;
  update public.members set member_code = code where id = m.id and member_code is distinct from code;
end;
$$;
revoke all on function public.refresh_member_code(uuid) from public, anon, authenticated;
grant execute on function public.refresh_member_code(uuid) to service_role;

-- Becoming an instructor (a login on the row) gives the next code, unless staff must choose a type.
create or replace function public.lesson_coach_first_code()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  only_type uuid;
begin
  if new.user_id is null or new.type_id is not null or new.archived_at is not null then return new; end if;
  if tg_op = 'UPDATE' and old.user_id is not distinct from new.user_id then return new; end if;
  select case when count(*) = 1 then (array_agg(id))[1] end into only_type from public.lesson_coach_types where club_id = new.club_id;
  if only_type is null then return new; end if;
  perform 1 from public.lesson_coach_types where id = only_type for update;
  new.type_id := only_type;
  select coalesce(max(code_no), 0) + 1 into new.code_no from public.lesson_coaches where type_id = only_type;
  return new;
end;
$$;
drop trigger if exists lesson_coach_first_code on public.lesson_coaches;
create trigger lesson_coach_first_code before insert or update of user_id on public.lesson_coaches
  for each row execute function public.lesson_coach_first_code();

create or replace function public.lesson_coach_member_code()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- The login that left first, so its code is free before the next one takes it.
  if tg_op = 'UPDATE' and old.user_id is not null and old.user_id is distinct from new.user_id then
    perform public.refresh_member_code(m.id) from public.members m where m.club_id = old.club_id and m.user_id = old.user_id;
  end if;
  if new.user_id is not null then
    perform public.refresh_member_code(m.id) from public.members m where m.club_id = new.club_id and m.user_id = new.user_id;
  end if;
  return null;
end;
$$;
drop trigger if exists lesson_coach_member_code on public.lesson_coaches;
create trigger lesson_coach_member_code after insert or update of user_id, type_id, code_no, archived_at on public.lesson_coaches
  for each row execute function public.lesson_coach_member_code();

-- Another prefix or other letters change every code at once.
create or replace function public.lesson_coach_codes_changed()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.refresh_member_code(m.id)
    from public.members m
   where m.club_id = new.club_id
     and exists (select 1 from public.lesson_coaches lc where lc.club_id = m.club_id and lc.user_id = m.user_id and lc.archived_at is null and lc.type_id is not null);
  return null;
end;
$$;
drop trigger if exists lesson_coach_prefix_changed on public.lesson_coach_code_settings;
create trigger lesson_coach_prefix_changed after update of prefix on public.lesson_coach_code_settings
  for each row when (old.prefix is distinct from new.prefix) execute function public.lesson_coach_codes_changed();
drop trigger if exists lesson_coach_type_changed on public.lesson_coach_types;
create trigger lesson_coach_type_changed after update of code on public.lesson_coach_types
  for each row when (old.code is distinct from new.code) execute function public.lesson_coach_codes_changed();

-- A member approved, given a login or typed another number after becoming an instructor.
create or replace function public.member_code_follows_instructor()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.refresh_member_code(new.id);
  return null;
end;
$$;
drop trigger if exists member_code_follows_instructor on public.members;
create trigger member_code_follows_instructor after insert or update of status, user_id, member_code, archived_at on public.members
  for each row when (new.user_id is not null or new.member_code !~ '^PEAGC-[0-9]+$') execute function public.member_code_follows_instructor();

revoke all on function public.lesson_coach_first_code(), public.lesson_coach_member_code(), public.lesson_coach_codes_changed(), public.member_code_follows_instructor() from public, anon, authenticated;

-- Instructors who already have a code: their member number becomes it.
select public.refresh_member_code(m.id)
  from public.members m
 where exists (select 1 from public.lesson_coaches lc where lc.club_id = m.club_id and lc.user_id = m.user_id and lc.archived_at is null and lc.type_id is not null);
