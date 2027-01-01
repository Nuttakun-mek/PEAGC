-- Digital member card: /member/card shows the member's photo, name, number and a QR. The QR opens
-- /card/<token>, which tells whoever scans it whether the card is valid.
--
-- * The token is random (64 hex), one per member, made the first time the card is opened; the
--   member can replace it (the old QR stops working at once).
-- * Read only through member_card_check(): anyone with the token (a golf course desk, a staff
--   phone) sees the club, the number, the first name with the initial of the last name, the photo
--   and whether the membership is valid. Staff of the member's club also see the full name, the
--   type and the reason when it is not valid.

create table if not exists public.member_card_tokens (
  member_id uuid primary key references public.members(id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
comment on table public.member_card_tokens is 'secret of a member''s digital card QR (/card/<token>); read only through member_card_check()';
alter table public.member_card_tokens enable row level security;
revoke all on public.member_card_tokens from public, anon, authenticated;
grant all on public.member_card_tokens to service_role;

-- The signed-in member's card token, made on first use. Null for someone without a member number
-- (not approved yet) or whose record is archived.
create or replace function public.my_member_card_token()
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid;
  existing text;
  fresh text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  select m.id into me
    from public.members m
   where m.user_id = (select auth.uid()) and m.archived_at is null and m.member_code is not null
   order by m.created_at
   limit 1;
  if me is null then return null; end if;
  select token into existing from public.member_card_tokens where member_id = me;
  if existing is not null then return existing; end if;
  insert into public.member_card_tokens (member_id, token) values (me, fresh)
  on conflict (member_id) do nothing;
  select token into existing from public.member_card_tokens where member_id = me;
  return existing;
end;
$$;

-- A new token for the signed-in member's card; the old QR stops working at once.
create or replace function public.new_member_card_token()
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid;
  fresh text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  select m.id into me
    from public.members m
   where m.user_id = (select auth.uid()) and m.archived_at is null and m.member_code is not null
   order by m.created_at
   limit 1;
  if me is null then return null; end if;
  insert into public.member_card_tokens (member_id, token) values (me, fresh)
  on conflict (member_id) do update set token = excluded.token, created_at = now();
  return fresh;
end;
$$;

-- What a scanned card shows. Null when the token is unknown or replaced. "valid" = an active
-- member whose membership has not run out (an end date in the past makes it not valid even
-- before the daily job marks it expired).
create or replace function public.member_card_check(card_token text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m record;
  staff boolean;
  today date := (now() at time zone 'Asia/Bangkok')::date;
  valid boolean;
begin
  if card_token is null or card_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select mem.id, mem.club_id, mem.member_code, mem.first_name, mem.last_name, mem.full_name, mem.avatar_url,
         mem.status, mem.status_reason, mem.membership_expires_at, mem.archived_at, c.name as club_name, mt.name as type_name
    into m
    from public.member_card_tokens t
    join public.members mem on mem.id = t.member_id
    join public.clubs c on c.id = mem.club_id
    left join public.member_types mt on mt.id = mem.member_type_id
   where t.token = card_token;
  if m.id is null then return null; end if;

  staff := exists (
    select 1 from public.user_roles ur
     where ur.user_id = (select auth.uid()) and ur.club_id = m.club_id
       and ur.role_key in ('platform_owner', 'club_admin', 'committee', 'finance_officer', 'tournament_director', 'scoring_officer', 'auditor')
  );
  valid := m.archived_at is null and m.status = 'active' and (m.membership_expires_at is null or m.membership_expires_at >= today);

  return jsonb_build_object(
    'club_name', m.club_name,
    'member_code', m.member_code,
    'short_name', btrim(coalesce(nullif(btrim(m.first_name), ''), split_part(m.full_name, ' ', 1)) || ' ' || left(coalesce(nullif(btrim(m.last_name), ''), split_part(m.full_name, ' ', 2)), 1) || '.'),
    'avatar_url', m.avatar_url,
    'valid', valid,
    'state', case when m.archived_at is not null then 'archived'
                  when m.status = 'active' and m.membership_expires_at is not null and m.membership_expires_at < today then 'expired'
                  else m.status end,
    'expires_at', m.membership_expires_at,
    'checked_at', now(),
    'staff', staff,
    'full_name', case when staff then m.full_name end,
    'type_name', case when staff then m.type_name end,
    'status_reason', case when staff then m.status_reason end,
    'member_id', case when staff then m.id end
  );
end;
$$;

revoke all on function public.my_member_card_token() from public, anon;
revoke all on function public.new_member_card_token() from public, anon;
revoke all on function public.member_card_check(text) from public;
grant execute on function public.my_member_card_token() to authenticated, service_role;
grant execute on function public.new_member_card_token() to authenticated, service_role;
grant execute on function public.member_card_check(text) to anon, authenticated, service_role;
