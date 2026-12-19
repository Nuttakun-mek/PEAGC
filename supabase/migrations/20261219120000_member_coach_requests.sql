-- Members who are teaching pros: one account, an instructor role on top of membership.
--
-- On the application form a member may tick "I am a teaching pro". That is only a request
-- (members.coach_request_status = 'requested'); nothing is granted until staff confirm it with
-- public.decide_coach_request, which then:
--   * creates (or reuses) the club's public.lesson_coaches row linked to the member and the login,
--   * grants the existing 'coach' role, so the person sees /coach (their sessions and check-in).
-- Staff may also confirm a member who did not ask. Rejecting records who decided and when.

alter table public.members
  add column if not exists coach_request_status text check (coach_request_status in ('requested', 'approved', 'rejected')),
  add column if not exists coach_requested_at timestamptz,
  add column if not exists coach_decided_at timestamptz,
  add column if not exists coach_decided_by uuid references auth.users(id) on delete set null;

create index if not exists members_coach_requests on public.members (club_id) where coach_request_status = 'requested';

create or replace function public.decide_coach_request(target_member uuid, decision text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  coach uuid;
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
  if m.user_id is null then return 'no-login'; end if;

  select id into coach from public.lesson_coaches
    where club_id = m.club_id and archived_at is null and (member_id = m.id or user_id = m.user_id)
    order by (member_id = m.id) desc
    limit 1;
  if coach is null then
    insert into public.lesson_coaches (club_id, full_name, nickname, phone, user_id, member_id, status, created_by, updated_by)
    values (m.club_id, m.full_name, nullif(m.nickname, ''), m.phone, m.user_id, m.id, 'active', (select auth.uid()), (select auth.uid()))
    returning id into coach;
  else
    update public.lesson_coaches
      set user_id = coalesce(user_id, m.user_id), member_id = coalesce(member_id, m.id), status = 'active',
          updated_by = (select auth.uid()), updated_at = now()
      where id = coach;
  end if;

  insert into public.user_roles (club_id, user_id, role_key, created_by)
  values (m.club_id, m.user_id, 'coach', (select auth.uid()))
  on conflict (club_id, user_id, role_key) do nothing;

  update public.members
    set coach_request_status = 'approved', coach_decided_at = now(), coach_decided_by = (select auth.uid()), updated_at = now()
    where id = m.id;
  return 'approved';
end;
$$;

revoke all on function public.decide_coach_request(uuid, text) from public, anon;
grant execute on function public.decide_coach_request(uuid, text) to authenticated, service_role;
