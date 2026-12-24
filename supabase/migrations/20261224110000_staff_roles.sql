-- Staff roles from a page instead of the database: a club manager (club_admin or platform_owner)
-- gives or takes a staff role of a member who has a login. Every change is an audit row.
--
-- * Roles given here: club_admin, committee, finance_officer, tournament_director,
--   scoring_officer, auditor. platform_owner is never given or taken here; coach follows the
--   member type (set_member_type) and member is not a staff role.
-- * A role is given only to an active member with a login in the same club.
-- * The last manager of a club cannot be taken away, so the club always has someone who can
--   manage it (a platform_owner counts as a manager).

create or replace function public.set_staff_role(p_member_id uuid, p_role text, p_grant boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  m record;
  managers int;
  changed int;
begin
  if p_role is null or p_role not in ('club_admin', 'committee', 'finance_officer', 'tournament_director', 'scoring_officer', 'auditor') then
    return 'role-not-allowed';
  end if;

  select id, club_id, user_id, status, archived_at, full_name, member_code into m from public.members where id = p_member_id;
  if m.id is null then return 'not-found'; end if;
  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = actor and ur.club_id = m.club_id and ur.role_key in ('platform_owner', 'club_admin')
  ) then
    return 'forbidden';
  end if;
  if m.user_id is null then return 'no-login'; end if;

  -- One change at a time per club, so two managers cannot both remove "the other last one".
  perform pg_advisory_xact_lock(hashtext('staff_roles:' || m.club_id::text));

  if p_grant then
    if m.archived_at is not null or m.status <> 'active' then return 'not-active'; end if;
    insert into public.user_roles (club_id, user_id, role_key, created_by)
    values (m.club_id, m.user_id, p_role, actor)
    on conflict (club_id, user_id, role_key) do nothing;
    get diagnostics changed = row_count;
  else
    if p_role = 'club_admin' then
      select count(distinct ur.user_id) into managers
      from public.user_roles ur
      where ur.club_id = m.club_id and ur.role_key in ('club_admin', 'platform_owner') and ur.user_id <> m.user_id;
      if managers = 0 then return 'last-manager'; end if;
    end if;
    delete from public.user_roles where club_id = m.club_id and user_id = m.user_id and role_key = p_role;
    get diagnostics changed = row_count;
  end if;

  if changed = 0 then return 'unchanged'; end if;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (
    m.club_id, actor,
    case when p_grant then 'staff_role.granted' else 'staff_role.revoked' end,
    'members', m.id,
    jsonb_build_object('role_key', p_role, 'member_code', m.member_code, 'full_name', m.full_name),
    jsonb_build_object('source', 'admin.settings.staff')
  );
  return case when p_grant then 'granted' else 'revoked' end;
end;
$$;

-- Who holds which staff role in the caller's club: managers only. Roles of people who are not a
-- member of the club (e.g. the account that set the club up) are listed too, without member data.
create or replace function public.club_staff_roles()
returns table (
  user_id uuid,
  member_id uuid,
  full_name text,
  member_code text,
  email text,
  role_key text,
  granted_at timestamptz,
  granted_by_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  club uuid;
begin
  select ur.club_id into club
  from public.user_roles ur
  where ur.user_id = actor and ur.role_key in ('platform_owner', 'club_admin')
  order by ur.created_at
  limit 1;
  if club is null then return; end if;

  return query
  select
    ur.user_id,
    m.id,
    coalesce(m.full_name, p.display_name, u.email::text),
    m.member_code,
    u.email::text,
    ur.role_key,
    ur.created_at,
    coalesce(gm.full_name, gp.display_name)
  from public.user_roles ur
  join auth.users u on u.id = ur.user_id
  left join public.members m on m.club_id = ur.club_id and m.user_id = ur.user_id and m.archived_at is null
  left join public.profiles p on p.id = ur.user_id
  left join public.members gm on gm.club_id = ur.club_id and gm.user_id = ur.created_by and gm.archived_at is null
  left join public.profiles gp on gp.id = ur.created_by
  where ur.club_id = club
    and ur.role_key in ('platform_owner', 'club_admin', 'committee', 'finance_officer', 'tournament_director', 'scoring_officer', 'auditor')
  order by coalesce(m.full_name, p.display_name, u.email::text), ur.role_key;
end;
$$;

revoke all on function public.set_staff_role(uuid, text, boolean) from public, anon;
revoke all on function public.club_staff_roles() from public, anon;
grant execute on function public.set_staff_role(uuid, text, boolean) to authenticated, service_role;
grant execute on function public.club_staff_roles() to authenticated, service_role;
