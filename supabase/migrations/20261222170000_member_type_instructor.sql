-- The member type decides who teaches: สมาชิกทั่วไป or ผู้สอน. Sign-up asks for it, staff confirm it
-- with the approval, and public.set_member_type does everything that follows from it: the
-- instructor row, the role `coach` (opens /coach) and the member number (PEAGC-TP/GI-01, by the
-- triggers of 20261222150000). Nobody links an instructor by hand any more:
--   * rights never follow from members.member_type_id itself; a trigger lets only the function move
--     a member into or out of the instructor type;
--   * back to general: refused while the instructor still has classes ahead, unless another
--     instructor (or none) is named for them;
--   * the instructor's name and phone are the member's; only the teaching name (nickname) and the
--     short biography belong to the instructor row.
-- Apply before deploying the code that uses it.

-- ---------- the two types ----------

alter table public.member_types add column if not exists is_instructor boolean not null default false;
create unique index if not exists member_types_one_instructor on public.member_types (club_id) where is_instructor;

update public.member_types t set name = 'สมาชิกทั่วไป'
 where name = 'สมาชิก' and not exists (select 1 from public.member_types o where o.club_id = t.club_id and o.name = 'สมาชิกทั่วไป');
insert into public.member_types (club_id, name, is_instructor)
select c.id, 'ผู้สอน', true from public.clubs c
 where not exists (select 1 from public.member_types t where t.club_id = c.id and t.is_instructor)
on conflict (club_id, name) do update set is_instructor = true, status = 'active';
-- Never used: one choice of two is enough.
update public.member_types t set status = 'archived'
 where name = 'แขก' and status <> 'archived' and not exists (select 1 from public.members m where m.member_type_id = t.id);

-- ---------- only set_member_type moves a member into or out of the instructor type ----------

create or replace function public.member_type_guard()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  before_teaches boolean := false;
  after_teaches boolean;
begin
  if coalesce(current_setting('peagc.member_type', true), '') = 'on' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.member_type_id is not distinct from new.member_type_id then return new; end if;
    select coalesce(bool_or(is_instructor), false) into before_teaches from public.member_types where id = old.member_type_id;
  elsif new.user_id is not null then
    -- "insert … on conflict do update" (the member saving their own profile) comes here first.
    select coalesce(bool_or(t.is_instructor), false) into before_teaches
      from public.members m join public.member_types t on t.id = m.member_type_id
     where m.club_id = new.club_id and m.user_id = new.user_id;
  end if;
  select coalesce(bool_or(is_instructor), false) into after_teaches from public.member_types where id = new.member_type_id;
  if before_teaches <> after_teaches then
    raise exception 'member type "instructor" changes through set_member_type only' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists member_type_guard on public.members;
create trigger member_type_guard before insert or update of member_type_id on public.members
  for each row execute function public.member_type_guard();

-- ---------- the instructor's name and phone are the member's ----------

create or replace function public.lesson_coach_from_member()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m record;
begin
  if new.member_id is null then return new; end if;
  select full_name, phone into m from public.members where id = new.member_id;
  if nullif(btrim(m.full_name), '') is not null then new.full_name := m.full_name; end if;
  new.phone := m.phone;
  return new;
end;
$$;
drop trigger if exists lesson_coach_from_member on public.lesson_coaches;
create trigger lesson_coach_from_member before insert or update of member_id, full_name, phone on public.lesson_coaches
  for each row execute function public.lesson_coach_from_member();

create or replace function public.member_details_to_coach()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.lesson_coaches set full_name = new.full_name, phone = new.phone where member_id = new.id and archived_at is null;
  return null;
end;
$$;
drop trigger if exists member_details_to_coach on public.members;
create trigger member_details_to_coach after update of full_name, phone on public.members
  for each row when (old.full_name is distinct from new.full_name or old.phone is distinct from new.phone)
  execute function public.member_details_to_coach();

-- ---------- what an instructor still has ahead ----------

/* {groups, classes, slots, programs}: project groups and their coming classes, coming club rounds,
   courses with this instructor as default. */
create or replace function public.coach_load(target_coach uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'groups', (select count(*) from hh69.rounds r where r.coach_id = target_coach and (
        exists (select 1 from hh69.sessions s where s.round_id = r.id and s.status = 'scheduled' and s.starts_at > now())
        or not exists (select 1 from hh69.sessions s where s.round_id = r.id))),
    'classes', (select count(*) from hh69.sessions s where s.coach_id = target_coach and s.status = 'scheduled' and s.starts_at > now()),
    'slots', (select count(*) from public.lesson_slots l where l.coach_id = target_coach and l.archived_at is null
        and l.status in ('draft', 'open', 'closed') and (l.lesson_date + l.end_time) at time zone 'Asia/Bangkok' > now()),
    'programs', (select count(*) from public.lesson_programs p where p.default_coach_id = target_coach and p.archived_at is null)
  );
$$;
revoke all on function public.coach_load(uuid) from public, anon, authenticated;
grant execute on function public.coach_load(uuid) to service_role;

/* The same, asked by staff of the instructor's club (null for anyone else). */
create or replace function public.member_teaching_load(target_member uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.coach_load(lc.id)
    from public.members m
    join public.lesson_coaches lc on lc.club_id = m.club_id and lc.archived_at is null and (lc.member_id = m.id or lc.user_id = m.user_id)
   where m.id = target_member
     and exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.club_id = m.club_id
                  and ur.role_key in ('platform_owner', 'club_admin', 'committee'))
   order by (lc.member_id = m.id) desc nulls last limit 1;
$$;
revoke all on function public.member_teaching_load(uuid) from public, anon;
grant execute on function public.member_teaching_load(uuid) to authenticated, service_role;

-- ---------- the one way to change a member's type ----------

/* Answers: changed, not-found, forbidden, type-not-found, no-login, not-active, has-classes,
   replacement-not-found. `replacement` takes over the classes ahead of an instructor who becomes a
   general member; `leave_empty` leaves them without an instructor instead. */
create or replace function public.set_member_type(target_member uuid, new_type uuid, replacement uuid default null, leave_empty boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  m record;
  t record;
  coach record;
  load jsonb;
  label text;
begin
  select * into m from public.members where id = target_member and archived_at is null for update;
  if m.id is null then return 'not-found'; end if;
  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = actor and ur.club_id = m.club_id and ur.role_key in ('platform_owner', 'club_admin', 'committee')
  ) then
    return 'forbidden';
  end if;
  select id, is_instructor into t from public.member_types where id = new_type and club_id = m.club_id and status = 'active';
  if t.id is null then return 'type-not-found'; end if;

  if t.is_instructor then
    if m.user_id is null then return 'no-login'; end if;
    if m.status <> 'active' then return 'not-active'; end if;
    -- Their own row, also one put away before: it keeps its number.
    select id, archived_at into coach from public.lesson_coaches
     where club_id = m.club_id and (member_id = m.id or user_id = m.user_id)
     order by (archived_at is null) desc, (user_id = m.user_id) desc nulls last, archived_at desc limit 1;
    if coach.id is null then
      insert into public.lesson_coaches (club_id, full_name, nickname, phone, user_id, member_id, status, created_by, updated_by)
      values (m.club_id, m.full_name, nullif(btrim(m.nickname), ''), m.phone, m.user_id, m.id, 'active', actor, actor);
    elsif coach.archived_at is not null then
      update public.lesson_coaches set archived_at = null, status = 'active', user_id = m.user_id, member_id = m.id, updated_by = actor where id = coach.id;
    else
      update public.lesson_coaches set status = 'active', user_id = coalesce(user_id, m.user_id), member_id = m.id, updated_by = actor where id = coach.id;
    end if;
    insert into public.user_roles (club_id, user_id, role_key, created_by) values (m.club_id, m.user_id, 'coach', actor)
      on conflict (club_id, user_id, role_key) do nothing;
  else
    if replacement is not null then
      select coalesce(nullif(btrim(nickname), ''), full_name) into label from public.lesson_coaches
       where id = replacement and club_id = m.club_id and status = 'active' and archived_at is null
         and member_id is distinct from m.id and (user_id is null or user_id is distinct from m.user_id);
      if label is null then return 'replacement-not-found'; end if;
    end if;
    for coach in
      select id from public.lesson_coaches where club_id = m.club_id and archived_at is null and (member_id = m.id or user_id = m.user_id) for update
    loop
      load := public.coach_load(coach.id);
      if (load->>'groups')::int + (load->>'classes')::int + (load->>'slots')::int + (load->>'programs')::int > 0 then
        if replacement is null and not coalesce(leave_empty, false) then return 'has-classes'; end if;
        update hh69.rounds r set coach_id = replacement, coach = coalesce(label, 'ยังไม่ระบุผู้สอน')
         where r.coach_id = coach.id and (
           exists (select 1 from hh69.sessions s where s.round_id = r.id and s.status = 'scheduled' and s.starts_at > now())
           or not exists (select 1 from hh69.sessions s where s.round_id = r.id));
        update hh69.sessions set coach_id = replacement, coach_name = label, updated_at = now()
         where coach_id = coach.id and status = 'scheduled' and starts_at > now();
        update public.lesson_slots set coach_id = replacement, coach_name = label, updated_by = actor
         where coach_id = coach.id and archived_at is null and status in ('draft', 'open', 'closed')
           and (lesson_date + end_time) at time zone 'Asia/Bangkok' > now();
        update public.lesson_programs set default_coach_id = replacement, coach_name = label, updated_by = actor
         where default_coach_id = coach.id and archived_at is null;
      end if;
      update public.lesson_coach_requests set status = 'cancelled', decided_at = now() where coach_id = coach.id and status = 'pending';
      -- The row keeps the past classes and the number; without a login it opens nothing.
      update public.lesson_coaches set archived_at = now(), status = 'inactive', user_id = null, member_id = m.id, updated_by = actor where id = coach.id;
    end loop;
    if m.user_id is not null then
      delete from public.user_roles where club_id = m.club_id and user_id = m.user_id and role_key = 'coach';
    end if;
  end if;

  perform set_config('peagc.member_type', 'on', true);
  update public.members
     set member_type_id = t.id,
         coach_request_status = case when t.is_instructor then 'approved' when m.coach_request_status = 'requested' then 'rejected' end,
         coach_decided_at = now(), coach_decided_by = actor, updated_by = actor
   where id = m.id;
  perform set_config('peagc.member_type', '', true);
  return 'changed';
end;
$$;
revoke all on function public.set_member_type(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.set_member_type(uuid, uuid, uuid, boolean) to authenticated, service_role;

-- A member who asks later (the queue on the members page): the same function decides.
create or replace function public.decide_coach_request(target_member uuid, decision text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  m record;
  answer text;
begin
  select * into m from public.members where id = target_member and archived_at is null;
  if m.id is null then return 'not-found'; end if;
  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = (select auth.uid()) and ur.club_id = m.club_id
      and ur.role_key in ('platform_owner', 'club_admin', 'committee')
  ) then
    return 'forbidden';
  end if;

  if decision = 'reject' then
    update public.members
      set coach_request_status = 'rejected', coach_decided_at = now(), coach_decided_by = (select auth.uid()), updated_at = now()
      where id = m.id;
    return 'rejected';
  end if;
  if decision <> 'approve' then return 'invalid'; end if;
  answer := public.set_member_type(m.id, (select id from public.member_types where club_id = m.club_id and is_instructor));
  return case answer when 'changed' then 'approved' else answer end;
end;
$$;
revoke all on function public.decide_coach_request(uuid, text) from public, anon;
grant execute on function public.decide_coach_request(uuid, text) to authenticated, service_role;

revoke all on function public.member_type_guard(), public.lesson_coach_from_member(), public.member_details_to_coach() from public, anon, authenticated;

-- ---------- members who teach today ----------

-- user_id is not touched, so nobody gets a number here who has none.
update public.lesson_coaches lc set member_id = m.id
  from public.members m
 where lc.archived_at is null and lc.user_id is not null and m.club_id = lc.club_id and m.user_id = lc.user_id and m.archived_at is null
   and lc.member_id is distinct from m.id;
select set_config('peagc.member_type', 'on', true);
update public.members m set member_type_id = t.id, coach_request_status = 'approved'
  from public.member_types t
 where t.club_id = m.club_id and t.is_instructor and m.archived_at is null and m.member_type_id is distinct from t.id
   and exists (select 1 from public.lesson_coaches lc where lc.member_id = m.id and lc.user_id = m.user_id and lc.archived_at is null);
select set_config('peagc.member_type', '', true);
