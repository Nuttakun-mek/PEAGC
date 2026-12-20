-- Forgotten passwords, handled by staff.
--
-- The club has no mail server yet, so the e-mailed reset link never arrives. A member who cannot
-- sign in leaves a request on /forgot-password instead (no login). Staff see the open requests
-- on the members page, set a temporary password there (the member must change it at the next
-- sign-in), and the request closes.
--
-- Rows are written only by the server (service role) from the public form, which also caps how
-- many requests one contact or the whole club can make in an hour. Staff read and close them.

create table if not exists public.password_reset_requests (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  -- The member whose e-mail or phone matched what was typed (null: no match, staff check by hand).
  member_id uuid references public.members(id) on delete set null,
  contact text not null check (char_length(contact) between 3 and 120),
  full_name text check (full_name is null or char_length(full_name) <= 120),
  status text not null default 'pending' check (status in ('pending', 'done', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null
);

create index if not exists password_reset_requests_pending
  on public.password_reset_requests (club_id, created_at desc)
  where status = 'pending';

create index if not exists password_reset_requests_member
  on public.password_reset_requests (member_id)
  where member_id is not null;

alter table public.password_reset_requests enable row level security;

revoke all on public.password_reset_requests from anon, authenticated;
grant select, update on public.password_reset_requests to authenticated;
grant all on public.password_reset_requests to service_role;

-- Same staff who manage members.
drop policy if exists "password_reset_requests_by_staff" on public.password_reset_requests;
create policy "password_reset_requests_by_staff"
on public.password_reset_requests
for all
to authenticated
using (
  exists (
    select 1
    from public.user_roles ur
    where ur.club_id = password_reset_requests.club_id
      and ur.user_id = (select auth.uid())
      and ur.role_key in ('platform_owner', 'club_admin', 'committee')
  )
)
with check (
  exists (
    select 1
    from public.user_roles ur
    where ur.club_id = password_reset_requests.club_id
      and ur.user_id = (select auth.uid())
      and ur.role_key in ('platform_owner', 'club_admin', 'committee')
  )
);
