-- Sign-up form for competitions: people can enter an event without a member account.
--
--   events.entry_mode      who may enter, chosen per event
--                            member        one press on the member page (how it has always worked)
--                            form_members  the entry form, signed-in club members only
--                            form_public   the entry form, anyone with the link
--   events.entry_slug      the link staff share: /apply/<slug>
--   events.require_association   staff check the association membership before the entry counts
--   events.require_club_member   entrants are asked to apply for club membership before the day
--   event_entries          what the entrant typed; exactly one per event_registrations row, so
--                          pairing, payments, check-in and scoring work on entrants as on members
--   event_registrations.division / declared_handicap   on the registration, so they also exist for
--                          members who entered with one press; the division can set the tee
--
-- An entry belongs to a member when employee code AND name are the same (the rule lesson
-- applications use). That happens on entry, and again when a member is approved or corrected.
--
-- New registration status 'pending_review': the entry holds a place while staff check it, and is not
-- in the draw yet.
--   events.slip_with_entry       the entrant pays first and attaches the slip on the form (the usual
--                                way); off = they pay after the check
--   events.entry_terms           the club's announcement, acknowledged before entering, like the course
--                                sign-up: a change makes a new version and has to be acknowledged again
--   events.association_lookup_*  where entrants look up their association member number
-- Somebody who paid and is then turned down is owed the money back: their payment stays 'review' or
-- 'approved' next to a cancelled registration until finance records the refund.
-- Every function for entrants is for the server only (service_role): the pages have no sign-in.

alter table public.events
  add column if not exists entry_mode text not null default 'member',
  add column if not exists entry_slug text,
  add column if not exists entry_open_at timestamptz,
  add column if not exists entry_close_at timestamptz,
  add column if not exists entry_divisions text[] not null default '{}',
  add column if not exists entry_terms text,
  add column if not exists entry_terms_version integer not null default 1,
  add column if not exists entry_terms_scroll boolean not null default true,
  add column if not exists slip_with_entry boolean not null default true,
  add column if not exists association_lookup_url text,
  add column if not exists association_lookup_label text,
  add column if not exists require_association boolean not null default false,
  add column if not exists require_club_member boolean not null default false,
  -- {"หญิง": "<golf_course_tees.id>"}: that division plays this tee
  add column if not exists division_tees jsonb not null default '{}'::jsonb;

alter table public.events drop constraint if exists events_entry_mode_check;
alter table public.events add constraint events_entry_mode_check check (entry_mode in ('member', 'form_members', 'form_public'));
alter table public.events drop constraint if exists events_entry_window_check;
alter table public.events add constraint events_entry_window_check
  check (entry_open_at is null or entry_close_at is null or entry_close_at > entry_open_at);
alter table public.events drop constraint if exists events_entry_slug_check;
alter table public.events add constraint events_entry_slug_check
  check (entry_slug is null or (char_length(entry_slug) between 3 and 60 and entry_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'));
create unique index if not exists events_entry_slug_key on public.events (entry_slug) where entry_slug is not null;
alter table public.events drop constraint if exists events_division_tees_check;
alter table public.events add constraint events_division_tees_check check (jsonb_typeof(division_tees) = 'object');
alter table public.events drop constraint if exists events_association_lookup_check;
alter table public.events add constraint events_association_lookup_check check (
  (association_lookup_url is null or (association_lookup_url ~ '^https://' and char_length(association_lookup_url) <= 1000))
  and (association_lookup_label is null or char_length(association_lookup_label) <= 80));

create or replace function public.bump_event_terms_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  if btrim(coalesce(new.entry_terms, '')) is distinct from btrim(coalesce(old.entry_terms, '')) then
    new.entry_terms_version := old.entry_terms_version + 1;
  end if;
  return new;
end;
$$;
revoke all on function public.bump_event_terms_version() from public, anon, authenticated;
drop trigger if exists bump_event_terms_version on public.events;
create trigger bump_event_terms_version before update of entry_terms on public.events
  for each row execute function public.bump_event_terms_version();

alter table public.event_registrations
  add column if not exists division text,
  add column if not exists declared_handicap numeric(4,1);
alter table public.event_registrations drop constraint if exists event_registrations_division_check;
alter table public.event_registrations add constraint event_registrations_division_check check (division is null or char_length(division) between 1 and 60);
alter table public.event_registrations drop constraint if exists event_registrations_declared_handicap_check;
alter table public.event_registrations add constraint event_registrations_declared_handicap_check
  check (declared_handicap is null or declared_handicap between -10 and 54);

alter table public.event_registrations drop constraint if exists event_registrations_status_check;
alter table public.event_registrations add constraint event_registrations_status_check check (status in (
  'draft', 'registered', 'pending_review', 'pending_payment', 'payment_review', 'paid', 'cancelled', 'waitlist', 'checked_in', 'no_show'
));

create table if not exists public.event_entries (
  registration_id uuid primary key references public.event_registrations(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  ref text not null unique,
  access_token uuid not null unique default gen_random_uuid(),
  employee_code text not null check (char_length(employee_code) between 1 and 20),
  title_prefix text check (title_prefix is null or char_length(title_prefix) <= 30),
  first_name text not null check (char_length(first_name) between 1 and 80),
  last_name text not null check (char_length(last_name) between 1 and 80),
  phone text not null check (char_length(phone) <= 20),
  association_code text check (association_code is null or char_length(association_code) <= 30),
  department text check (department is null or char_length(department) <= 160),
  -- null for somebody staff added by hand
  terms_accepted_at timestamptz,
  terms_version integer,
  review_status text not null default 'waiting' check (review_status in ('waiting', 'approved', 'returned', 'rejected')),
  review_reason text check (review_reason is null or char_length(review_reason) <= 500),
  -- what the association directory said when staff decided
  review_check text,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  link_method text check (link_method in ('signed_in', 'auto', 'manual')),
  linked_at timestamptz,
  lookup_failures integer not null default 0,
  lookup_locked_until timestamptz,
  -- personal data removed after the event (entrants who never became members)
  erased_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now()
);
alter table public.event_entries add column if not exists terms_version integer;
alter table public.event_entries alter column terms_accepted_at drop not null, alter column terms_accepted_at drop default;
create index if not exists event_entries_event_idx on public.event_entries (event_id, created_at);
create index if not exists event_entries_code_idx on public.event_entries (club_id, employee_code);

drop trigger if exists set_event_entries_updated_at on public.event_entries;
create trigger set_event_entries_updated_at before update on public.event_entries
  for each row execute function public.set_updated_at();

alter table public.event_entries enable row level security;
revoke all on public.event_entries from anon, authenticated;
-- access_token opens the entrant's own page, so nobody reads it through the API.
grant select (registration_id, club_id, event_id, ref, employee_code, title_prefix, first_name, last_name, phone, association_code,
  department, terms_accepted_at, terms_version, review_status, review_reason, review_check, reviewed_at, reviewed_by,
  link_method, linked_at, erased_at, created_at, updated_at) on public.event_entries to authenticated;
grant all on public.event_entries to service_role;
-- The form shows the club's account to people who are not signed in, so the server reads it for them.
grant select on public.club_payment_settings to service_role;

drop policy if exists "event_entries_select_staff" on public.event_entries;
create policy "event_entries_select_staff" on public.event_entries for select to authenticated using (
  exists (
    select 1 from public.user_roles ur
    where ur.club_id = event_entries.club_id and ur.user_id = (select auth.uid())
      and ur.role_key in ('platform_owner', 'club_admin', 'committee', 'tournament_director', 'finance_officer', 'auditor')
  )
);
drop policy if exists "event_entries_select_own" on public.event_entries;
create policy "event_entries_select_own" on public.event_entries for select to authenticated using (
  exists (
    select 1 from public.event_registrations r join public.members m on m.id = r.member_id
    where r.id = event_entries.registration_id and m.user_id = (select auth.uid()) and m.archived_at is null
  )
);

-- A member may not skip the form by writing the registration row themselves.
drop policy if exists "registrations_insert_own_for_open_event" on public.event_registrations;
create policy "registrations_insert_own_for_open_event" on public.event_registrations for insert to authenticated
with check (
  created_by = (select auth.uid()) and updated_by = (select auth.uid())
  and registration_type = 'single' and status in ('registered', 'pending_payment', 'waitlist')
  and division is null and declared_handicap is null
  and exists (
    select 1 from public.members m
    where m.id = event_registrations.member_id and m.club_id = event_registrations.club_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.archived_at is null
  )
  and exists (
    select 1 from public.events e
    where e.id = event_registrations.event_id and e.club_id = event_registrations.club_id
      and e.status = 'open' and e.archived_at is null and e.entry_mode = 'member'
  )
);

create or replace function public._is_event_staff(p_club uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.club_id = p_club and ur.user_id = (select auth.uid())
      and ur.role_key in ('platform_owner', 'club_admin', 'committee', 'tournament_director')
  );
$$;
revoke all on function public._is_event_staff(uuid) from public, anon;
grant execute on function public._is_event_staff(uuid) to authenticated, service_role;

-- ---------- the tee of a division ----------
create or replace function public._division_tee(p_event public.events, p_division text)
returns uuid language sql stable security definer set search_path = '' as $$
  select t.id from public.golf_course_tees t
  where t.id::text = p_event.division_tees->>p_division and t.course_id = p_event.course_id and t.archived_at is null;
$$;
revoke all on function public._division_tee(public.events, text) from public, anon, authenticated;

-- Fires before event_registration_tee_consistency (triggers run in name order), which checks the result.
create or replace function public.event_registration_division_tee()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_event public.events; v_tee uuid;
begin
  if tg_op = 'UPDATE' and new.division is not distinct from old.division then return new; end if;
  select * into v_event from public.events where id = new.event_id;
  if v_event.id is null or v_event.division_tees = '{}'::jsonb then return new; end if;
  v_tee := public._division_tee(v_event, new.division);
  if tg_op = 'INSERT' then
    new.course_tee_id := coalesce(new.course_tee_id, v_tee);
  elsif new.course_tee_id is null or new.course_tee_id is not distinct from public._division_tee(v_event, old.division) then
    new.course_tee_id := v_tee;  -- a tee staff picked for one player stays
  end if;
  return new;
end;
$$;
revoke all on function public.event_registration_division_tee() from public, anon, authenticated;
drop trigger if exists event_registration_division_tee on public.event_registrations;
create trigger event_registration_division_tee before insert or update of division on public.event_registrations
  for each row execute function public.event_registration_division_tee();

create or replace function public.event_division_tees_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.event_registrations r
  set course_tee_id = public._division_tee(new, r.division)
  where r.event_id = new.id and r.division is not null
    and (r.course_tee_id is null or r.course_tee_id is not distinct from public._division_tee(old, r.division))
    and r.course_tee_id is distinct from public._division_tee(new, r.division);
  return null;
end;
$$;
revoke all on function public.event_division_tees_changed() from public, anon, authenticated;
drop trigger if exists event_division_tees_changed on public.events;
create trigger event_division_tees_changed after update of division_tees on public.events
  for each row when (new.division_tees is distinct from old.division_tees) execute function public.event_division_tees_changed();

-- As it was, plus: an entry that still waits for the check has no group either.
create or replace function public.enforce_pairing_group_capacity()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  v_group public.event_pairing_groups;
  v_count integer;
begin
  if new.pairing_group_id is null then
    return new;
  end if;
  if new.status in ('cancelled', 'waitlist', 'pending_review') then
    -- a registration without a confirmed seat never sits in a group
    new.pairing_group_id := null;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.pairing_group_id is not distinct from old.pairing_group_id then
    return new;
  end if;

  select * into v_group from public.event_pairing_groups where id = new.pairing_group_id for update;
  if v_group.id is null or v_group.event_id <> new.event_id then
    raise exception 'PAIRING_GROUP_MISMATCH' using errcode = 'P0001';
  end if;

  select count(*)::integer into v_count
  from public.event_registrations
  where pairing_group_id = new.pairing_group_id
    and id <> new.id
    and status not in ('cancelled', 'waitlist', 'pending_review');

  if v_count >= v_group.capacity then
    raise exception 'PAIRING_GROUP_FULL' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------- the association directory ----------
create index if not exists employee_directory_norm_code_idx
  on public.employee_directory (club_id, public.lesson_norm_code(employee_code)) where archived_at is null;

-- ok, name_differs, code_differs, inactive, not_found, no_directory
create or replace function public._association_check(p_club uuid, p_code text, p_first text, p_last text, p_association_code text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_row public.employee_directory;
  v_full text;
begin
  if not exists (
    select 1 from public.employee_directory d
    where d.club_id = p_club and d.archived_at is null and d.membership_status = 'active'
  ) then
    return 'no_directory';
  end if;
  select * into v_row from public.employee_directory d
  where d.club_id = p_club and d.archived_at is null
    and public.lesson_norm_code(d.employee_code) = public.lesson_norm_code(p_code)
  limit 1;
  if v_row.id is null then return 'not_found'; end if;
  if v_row.membership_status <> 'active' then return 'inactive'; end if;
  v_full := case
    when nullif(btrim(v_row.first_name), '') is not null and nullif(btrim(v_row.last_name), '') is not null
      then public.lesson_norm_name(v_row.first_name, v_row.last_name)
    else public.lesson_norm_name(regexp_replace(btrim(v_row.full_name), '^(นางสาว|นาง|นาย|น\.ส\.|ดร\.)\s*', ''), '')
  end;
  if v_full <> public.lesson_norm_name(p_first, p_last) then return 'name_differs'; end if;
  if nullif(btrim(p_association_code), '') is not null and nullif(btrim(v_row.association_member_code), '') is not null
     and public.lesson_norm_code(p_association_code) <> public.lesson_norm_code(v_row.association_member_code) then
    return 'code_differs';
  end if;
  return 'ok';
end;
$$;
revoke all on function public._association_check(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public._association_check(uuid, text, text, text, text) to service_role;

-- Staff list: always compared with the newest directory, plus a member with the same code but
-- another name (staff decide whether that is the same person).
-- member_state: member (linked), applied (their membership application waits for staff), none
-- payment: approved, review, rejected, refunded, none. The state only: people who check entries but
--          do not handle money have to know that somebody already paid before they turn them down.
drop function if exists public.event_entry_checks(uuid);
create function public.event_entry_checks(p_event uuid)
returns table (registration_id uuid, association text, member_state text, suggested_member uuid, suggested_name text, payment text)
language sql stable security definer set search_path = '' as $$
  select n.registration_id,
         public._association_check(n.club_id, n.employee_code, n.first_name, n.last_name, n.association_code),
         case
           when r.member_id is not null then 'member'
           when exists (
             select 1 from public.members a
             where a.club_id = n.club_id and a.archived_at is null and a.status = 'pending_verification'
               and public.lesson_norm_code(a.employee_code) = public.lesson_norm_code(n.employee_code)
           ) then 'applied'
           else 'none'
         end,
         s.id, s.full_name,
         coalesce((
           select p.status from public.payment_records p
           where p.event_registration_id = n.registration_id and p.status in ('approved', 'review', 'rejected', 'refunded')
           order by array_position(array['approved', 'review', 'rejected', 'refunded'], p.status) limit 1
         ), 'none')
  from public.event_entries n
  join public.event_registrations r on r.id = n.registration_id
  left join lateral (
    select m.id, m.full_name from public.members m
    where r.member_id is null and m.club_id = n.club_id and m.archived_at is null and m.status = 'active'
      and public.lesson_norm_code(m.employee_code) = public.lesson_norm_code(n.employee_code)
    limit 1
  ) s on true
  where n.event_id = p_event and n.erased_at is null and public._is_event_staff(n.club_id);
$$;
revoke all on function public.event_entry_checks(uuid) from public, anon;
grant execute on function public.event_entry_checks(uuid) to authenticated, service_role;

-- ---------- entry -> member ----------
create or replace function public._attach_event_entry(p_registration uuid, p_member uuid, p_method text, p_actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_reg public.event_registrations;
  v_card timestamptz;
begin
  select * into v_reg from public.event_registrations where id = p_registration for update;
  if v_reg.id is null or v_reg.member_id is not null then return false; end if;
  -- The member already has their own place in this event: staff sort out which one stays.
  if v_reg.status not in ('cancelled', 'no_show') and exists (
    select 1 from public.event_registrations o
    where o.event_id = v_reg.event_id and o.member_id = p_member and o.status not in ('cancelled', 'no_show')
  ) then return false; end if;
  update public.event_registrations set member_id = p_member where id = v_reg.id;
  update public.payment_records set member_id = p_member where event_registration_id = v_reg.id and member_id is null;
  update public.event_entries set link_method = p_method, linked_at = now() where registration_id = v_reg.id;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (v_reg.club_id, p_actor, 'event_entry.linked', 'event_registrations', v_reg.id,
          jsonb_build_object('member_id', p_member), jsonb_build_object('event_id', v_reg.event_id, 'method', p_method));
  -- points for what they did before joining (each is given once)
  if v_reg.checked_in_at is not null then
    perform public._award_points(v_reg.club_id, p_member, 'event_checkin', 'event_registration', v_reg.id, null, null);
  end if;
  select min(created_at) into v_card from public.score_entries where event_registration_id = v_reg.id;
  if v_card is not null then
    perform public._award_scorecard_on_time(v_reg.id, v_card);
  end if;
  return true;
end;
$$;
revoke all on function public._attach_event_entry(uuid, uuid, text, uuid) from public, anon, authenticated;

create or replace function public.link_event_entries_to_member()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_row record;
begin
  for v_row in
    select n.registration_id from public.event_entries n
    join public.event_registrations r on r.id = n.registration_id and r.member_id is null
    where n.club_id = new.club_id and n.erased_at is null
      and public.lesson_norm_code(n.employee_code) = public.lesson_norm_code(new.employee_code)
      and public.lesson_norm_name(n.first_name, n.last_name) = public.lesson_norm_name(new.first_name, new.last_name)
    order by n.created_at
  loop
    begin
      perform public._attach_event_entry(v_row.registration_id, new.id, 'auto', (select auth.uid()));
    exception when others then
      -- approving a member never fails because of an old entry
      raise warning 'link_event_entries_to_member: %: %', v_row.registration_id, sqlerrm;
    end;
  end loop;
  return null;
end;
$$;
revoke all on function public.link_event_entries_to_member() from public, anon, authenticated;

drop trigger if exists link_event_entries_to_member on public.members;
create trigger link_event_entries_to_member
after insert or update of status, employee_code, first_name, last_name, archived_at on public.members
for each row when (new.status = 'active' and new.archived_at is null and coalesce(btrim(new.employee_code), '') <> '')
execute function public.link_event_entries_to_member();

create or replace function public.link_event_entry(p_registration uuid, p_member uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_entry public.event_entries;
begin
  select * into v_entry from public.event_entries where registration_id = p_registration;
  if v_entry.registration_id is null or v_entry.erased_at is not null or not public._is_event_staff(v_entry.club_id) then return 'not-allowed'; end if;
  if not exists (select 1 from public.members m where m.id = p_member and m.club_id = v_entry.club_id and m.status = 'active' and m.archived_at is null) then
    return 'not-found';
  end if;
  return case when public._attach_event_entry(p_registration, p_member, 'manual', (select auth.uid())) then 'linked' else 'already' end;
end;
$$;
revoke all on function public.link_event_entry(uuid, uuid) from public, anon;
grant execute on function public.link_event_entry(uuid, uuid) to authenticated, service_role;

-- ---------- entering ----------
create or replace function public._event_entry_values(p_event public.events, p_entry jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v_code text := public.lesson_norm_code(p_entry->>'employee_code');
  v_first text := btrim(regexp_replace(coalesce(p_entry->>'first_name', ''), '\s+', ' ', 'g'));
  v_last text := btrim(regexp_replace(coalesce(p_entry->>'last_name', ''), '\s+', ' ', 'g'));
  v_phone text := public.lesson_norm_phone(p_entry->>'phone');
  v_division text := nullif(btrim(p_entry->>'division'), '');
  v_handicap text := nullif(btrim(p_entry->>'handicap'), '');
begin
  if v_code !~ '^[A-Z0-9-]{3,20}$' then raise exception 'INVALID' using detail = 'employee_code'; end if;
  if v_first = '' or char_length(v_first) > 80 then raise exception 'INVALID' using detail = 'first_name'; end if;
  if v_last = '' or char_length(v_last) > 80 then raise exception 'INVALID' using detail = 'last_name'; end if;
  if v_phone !~ '^0[0-9]{8,9}$' then raise exception 'INVALID' using detail = 'phone'; end if;
  if cardinality(p_event.entry_divisions) > 0 and (v_division is null or not v_division = any (p_event.entry_divisions)) then
    raise exception 'INVALID' using detail = 'division';
  end if;
  if char_length(coalesce(btrim(p_entry->>'association_code'), '')) > 30
     or (p_event.require_association and nullif(btrim(p_entry->>'association_code'), '') is null) then
    raise exception 'INVALID' using detail = 'association_code';
  end if;
  if v_handicap is not null and (v_handicap !~ '^-?[0-9]{1,2}(\.[0-9])?$' or v_handicap::numeric not between -10 and 54) then
    raise exception 'INVALID' using detail = 'handicap';
  end if;
  if char_length(coalesce(btrim(p_entry->>'title_prefix'), '')) > 30 then raise exception 'INVALID' using detail = 'title_prefix'; end if;
  if char_length(coalesce(btrim(p_entry->>'department'), '')) > 160 then raise exception 'INVALID' using detail = 'department'; end if;
  return jsonb_build_object(
    'employee_code', v_code, 'first_name', v_first, 'last_name', v_last, 'phone', v_phone,
    'title_prefix', nullif(btrim(p_entry->>'title_prefix'), ''),
    'association_code', nullif(btrim(p_entry->>'association_code'), ''),
    'department', nullif(btrim(p_entry->>'department'), ''),
    'division', case when cardinality(p_event.entry_divisions) > 0 then v_division end,
    'handicap', v_handicap);
end;
$$;
revoke all on function public._event_entry_values(public.events, jsonb) from public, anon, authenticated;

create or replace function public._new_event_entry_ref()
returns text language plpgsql volatile set search_path = '' as $$
declare
  v_letters constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_ref text;
  v_bytes bytea;
begin
  loop
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_ref := '';
    -- bytes 6 and 8 of a uuid carry fixed bits, so take the last six
    for i in 10..15 loop
      v_ref := v_ref || substr(v_letters, get_byte(v_bytes, i) % 31 + 1, 1);
    end loop;
    exit when not exists (select 1 from public.event_entries n where n.ref = v_ref);
  end loop;
  return v_ref;
end;
$$;
revoke all on function public._new_event_entry_ref() from public, anon, authenticated;

create or replace function public._entry_next_status(p_event public.events, p_registration uuid, p_approved boolean)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_event.require_association and not p_approved then 'pending_review'
    when exists (select 1 from public.payment_records p where p.event_registration_id = p_registration and p.status = 'approved') then 'paid'
    when exists (select 1 from public.payment_records p where p.event_registration_id = p_registration and p.status = 'review') then 'payment_review'
    when p_event.member_price > 0 then 'pending_payment'
    else 'registered'
  end;
$$;
revoke all on function public._entry_next_status(public.events, uuid, boolean) from public, anon, authenticated;

-- p_user:  the signed-in person entering as themselves, as checked by the server; else null.
-- p_staff: a staff member adding somebody by hand (also after closing, or at the desk on the day);
--          the server has checked the role, and staff vouch for the entry so it needs no review.
create or replace function public.submit_event_entry(p_event uuid, p_entry jsonb, p_user uuid default null, p_staff uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_event public.events;
  v_member public.members;
  v_values jsonb;
  v_status text;
  v_registration uuid;
  v_ref text;
  v_token uuid;
begin
  select * into v_event from public.events where id = p_event and archived_at is null for update;
  if v_event.id is null or v_event.entry_mode = 'member' then raise exception 'EVENT_NOT_FOUND'; end if;
  -- the server writes this row, so the module switch is checked here instead of by the insert trigger
  if p_staff is null and not public.club_module_enabled(v_event.club_id, 'events') then raise exception 'MODULE_DISABLED'; end if;
  if p_staff is not null then
    if v_event.status not in ('draft', 'open', 'closed') or v_event.event_date < (now() at time zone 'Asia/Bangkok')::date then
      raise exception 'EVENT_CLOSED';
    end if;
    p_user := null;
  else
    if v_event.status <> 'open' or v_event.event_date < (now() at time zone 'Asia/Bangkok')::date
       or (v_event.entry_close_at is not null and now() >= v_event.entry_close_at) then
      raise exception 'EVENT_CLOSED';
    end if;
    if v_event.entry_open_at is not null and now() < v_event.entry_open_at then raise exception 'NOT_OPEN_YET'; end if;
  end if;

  if p_user is not null then
    select * into v_member from public.members m
    where m.user_id = p_user and m.club_id = v_event.club_id and m.archived_at is null and m.status = 'active' limit 1;
  end if;
  if v_event.entry_mode = 'form_members' and v_member.id is null and p_staff is null then raise exception 'MEMBER_NOT_APPROVED'; end if;

  -- A signed-in member enters as themselves, whatever the browser sent.
  if v_member.id is not null then
    p_entry := p_entry || jsonb_strip_nulls(jsonb_build_object(
      'employee_code', nullif(btrim(v_member.employee_code), ''),
      'first_name', nullif(btrim(v_member.first_name), ''),
      'last_name', nullif(btrim(v_member.last_name), '')));
  end if;
  v_values := public._event_entry_values(v_event, p_entry);
  -- the announcement they acknowledged must be the one that stands now
  if p_staff is null and btrim(coalesce(v_event.entry_terms, '')) <> ''
     and coalesce(p_entry->>'terms_version', '') <> v_event.entry_terms_version::text then
    raise exception 'TERMS_CHANGED';
  end if;

  if v_member.id is null then
    select * into v_member from public.members m
    where m.club_id = v_event.club_id and m.archived_at is null and m.status = 'active'
      and public.lesson_norm_code(m.employee_code) = v_values->>'employee_code'
      and public.lesson_norm_name(m.first_name, m.last_name) = public.lesson_norm_name(v_values->>'first_name', v_values->>'last_name')
    limit 1;
  end if;

  if exists (
    select 1 from public.event_registrations r left join public.event_entries n on n.registration_id = r.id
    where r.event_id = v_event.id and r.status not in ('cancelled', 'no_show')
      and (n.employee_code = v_values->>'employee_code' or (v_member.id is not null and r.member_id = v_member.id))
  ) then raise exception 'ALREADY_REGISTERED'; end if;
  if p_staff is null and (
    select count(*) from public.event_entries n join public.event_registrations r on r.id = n.registration_id
    where n.event_id = v_event.id and n.phone = v_values->>'phone' and r.status not in ('cancelled', 'no_show')
  ) >= 5 then raise exception 'TOO_MANY'; end if;

  v_status := case
    when v_event.capacity > 0 and public._event_seats_taken(v_event.id) >= v_event.capacity then 'waitlist'
    else public._entry_next_status(v_event, null, p_staff is not null)
  end;
  insert into public.event_registrations (
    club_id, event_id, member_id, guest_name, registration_type, status, division, declared_handicap, created_by, updated_by
  ) values (
    v_event.club_id, v_event.id, v_member.id, (v_values->>'first_name') || ' ' || (v_values->>'last_name'), 'single', v_status,
    v_values->>'division', (v_values->>'handicap')::numeric, coalesce(p_staff, p_user), coalesce(p_staff, p_user)
  ) returning id into v_registration;

  v_ref := public._new_event_entry_ref();
  insert into public.event_entries (
    registration_id, club_id, event_id, ref, employee_code, title_prefix, first_name, last_name, phone,
    association_code, department, terms_accepted_at, terms_version, review_status, review_check, reviewed_at, reviewed_by, link_method, linked_at
  ) values (
    v_registration, v_event.club_id, v_event.id, v_ref, v_values->>'employee_code', v_values->>'title_prefix',
    v_values->>'first_name', v_values->>'last_name', v_values->>'phone', v_values->>'association_code',
    v_values->>'department', case when p_staff is null then now() end,
    case when p_staff is null and btrim(coalesce(v_event.entry_terms, '')) <> '' then v_event.entry_terms_version end,
    case when v_event.require_association and p_staff is null then 'waiting' else 'approved' end,
    case when p_staff is not null then public._association_check(v_event.club_id, v_values->>'employee_code',
      v_values->>'first_name', v_values->>'last_name', v_values->>'association_code') end,
    case when p_staff is not null then now() end, p_staff,
    case when v_member.id is null then null when p_user is not null and v_member.user_id = p_user then 'signed_in' else 'auto' end,
    case when v_member.id is not null then now() end
  ) returning access_token into v_token;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (v_event.club_id, coalesce(p_staff, p_user), 'event_entry.created', 'event_registrations', v_registration,
          jsonb_build_object('ref', v_ref, 'status', v_status),
          jsonb_build_object('event_id', v_event.id, 'source', case when p_staff is null then 'entry.form' else 'admin.entries' end));
  return jsonb_build_object('registration_id', v_registration, 'ref', v_ref, 'token', v_token, 'status', v_status);
end;
$$;
revoke all on function public.submit_event_entry(uuid, jsonb, uuid, uuid) from public, anon, authenticated;
grant execute on function public.submit_event_entry(uuid, jsonb, uuid, uuid) to service_role;

-- The answer to "ส่งใบสมัคร" can get lost on a weak signal. Whoever sends the same details again within
-- half an hour gets the entry that was made, not a refusal without its number.
create or replace function public.find_sent_entry(p_event uuid, p_entry jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ref', n.ref, 'token', n.access_token)
  from public.event_entries n join public.event_registrations r on r.id = n.registration_id
  where n.event_id = p_event and r.status not in ('cancelled', 'no_show')
    and n.terms_accepted_at > now() - interval '30 minutes' -- null for somebody staff added
    and n.employee_code = public.lesson_norm_code(p_entry->>'employee_code')
    and n.phone = public.lesson_norm_phone(p_entry->>'phone')
    and n.association_code is not distinct from nullif(btrim(p_entry->>'association_code'), '')
    and public.lesson_norm_name(n.first_name, n.last_name) = public.lesson_norm_name(p_entry->>'first_name', p_entry->>'last_name')
  limit 1;
$$;
revoke all on function public.find_sent_entry(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.find_sent_entry(uuid, jsonb) to service_role;

-- The entrant corrects an entry staff sent back.
create or replace function public.resubmit_event_entry(p_token uuid, p_entry jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_entry public.event_entries;
  v_event public.events;
  v_values jsonb;
begin
  select * into v_entry from public.event_entries where access_token = p_token;
  if v_entry.registration_id is null then return 'not-found'; end if;
  select * into v_event from public.events where id = v_entry.event_id for update;
  select * into v_entry from public.event_entries where access_token = p_token for update;
  if v_entry.review_status <> 'returned' or v_event.event_date < (now() at time zone 'Asia/Bangkok')::date
     or exists (select 1 from public.event_registrations r where r.id = v_entry.registration_id and r.status not in ('pending_review', 'waitlist')) then
    return 'closed';
  end if;
  -- an entry that already belongs to a member keeps that person's code and name
  if exists (select 1 from public.event_registrations r where r.id = v_entry.registration_id and r.member_id is not null) then
    p_entry := p_entry || jsonb_build_object('employee_code', v_entry.employee_code, 'first_name', v_entry.first_name, 'last_name', v_entry.last_name);
  end if;
  v_values := public._event_entry_values(v_event, p_entry);
  if exists (
    select 1 from public.event_entries n join public.event_registrations r on r.id = n.registration_id
    where n.event_id = v_event.id and n.registration_id <> v_entry.registration_id
      and n.employee_code = v_values->>'employee_code' and r.status not in ('cancelled', 'no_show')
  ) then raise exception 'ALREADY_REGISTERED'; end if;
  update public.event_entries set
    employee_code = v_values->>'employee_code', title_prefix = v_values->>'title_prefix', first_name = v_values->>'first_name',
    last_name = v_values->>'last_name', phone = v_values->>'phone', association_code = v_values->>'association_code',
    department = v_values->>'department', review_status = 'waiting', review_reason = null
  where registration_id = v_entry.registration_id;
  update public.event_registrations set
    guest_name = (v_values->>'first_name') || ' ' || (v_values->>'last_name'),
    division = v_values->>'division', declared_handicap = (v_values->>'handicap')::numeric
  where id = v_entry.registration_id;
  insert into public.audit_logs (club_id, action, entity_type, entity_id, after_data, metadata)
  values (v_entry.club_id, 'event_entry.resubmitted', 'event_registrations', v_entry.registration_id, '{}'::jsonb,
          jsonb_build_object('event_id', v_event.id, 'source', 'entry.form'));
  return 'saved';
end;
$$;
revoke all on function public.resubmit_event_entry(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.resubmit_event_entry(uuid, jsonb) to service_role;

-- Staff correct an entry at any time (p_entry holds only the fields to change). A corrected code or
-- name can turn out to be a member's: then the entry is linked right away.
create or replace function public.update_event_entry(p_registration uuid, p_entry jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_entry public.event_entries;
  v_event public.events;
  v_reg public.event_registrations;
  v_values jsonb;
  v_member uuid;
begin
  select * into v_entry from public.event_entries where registration_id = p_registration;
  if v_entry.registration_id is null or v_entry.erased_at is not null or not public._is_event_staff(v_entry.club_id) then return 'not-allowed'; end if;
  select * into v_event from public.events where id = v_entry.event_id for update;
  select * into v_reg from public.event_registrations where id = p_registration for update;
  select * into v_entry from public.event_entries where registration_id = p_registration for update;
  p_entry := jsonb_build_object(
    'employee_code', v_entry.employee_code, 'title_prefix', v_entry.title_prefix, 'first_name', v_entry.first_name,
    'last_name', v_entry.last_name, 'phone', v_entry.phone, 'association_code', v_entry.association_code,
    'department', v_entry.department, 'division', v_reg.division, 'handicap', v_reg.declared_handicap::text) || p_entry;
  -- an entry that belongs to a member keeps that person's code and name
  if v_reg.member_id is not null then
    p_entry := p_entry || jsonb_build_object('employee_code', v_entry.employee_code, 'first_name', v_entry.first_name, 'last_name', v_entry.last_name);
  end if;
  -- staff may save an entry whose association number is still missing
  v_event.require_association := false;
  v_values := public._event_entry_values(v_event, p_entry);
  if exists (
    select 1 from public.event_entries n join public.event_registrations r on r.id = n.registration_id
    where n.event_id = v_event.id and n.registration_id <> p_registration
      and n.employee_code = v_values->>'employee_code' and r.status not in ('cancelled', 'no_show')
  ) then raise exception 'ALREADY_REGISTERED'; end if;
  update public.event_entries set
    employee_code = v_values->>'employee_code', title_prefix = v_values->>'title_prefix', first_name = v_values->>'first_name',
    last_name = v_values->>'last_name', phone = v_values->>'phone', association_code = v_values->>'association_code',
    department = v_values->>'department'
  where registration_id = p_registration;
  update public.event_registrations set
    guest_name = (v_values->>'first_name') || ' ' || (v_values->>'last_name'), division = v_values->>'division',
    declared_handicap = (v_values->>'handicap')::numeric, updated_by = (select auth.uid())
  where id = p_registration;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (v_entry.club_id, (select auth.uid()), 'event_entry.updated', 'event_registrations', p_registration,
          jsonb_build_object('division', v_reg.division, 'declared_handicap', v_reg.declared_handicap),
          jsonb_build_object('division', v_values->>'division', 'declared_handicap', v_values->>'handicap'),
          jsonb_build_object('event_id', v_event.id, 'source', 'admin.entries'));
  if v_reg.member_id is null then
    select m.id into v_member from public.members m
    where m.club_id = v_entry.club_id and m.archived_at is null and m.status = 'active'
      and public.lesson_norm_code(m.employee_code) = v_values->>'employee_code'
      and public.lesson_norm_name(m.first_name, m.last_name) = public.lesson_norm_name(v_values->>'first_name', v_values->>'last_name')
    limit 1;
    if v_member is not null then
      perform public._attach_event_entry(p_registration, v_member, 'auto', (select auth.uid()));
    end if;
  end if;
  return 'saved';
end;
$$;
revoke all on function public.update_event_entry(uuid, jsonb) from public, anon;
grant execute on function public.update_event_entry(uuid, jsonb) to authenticated, service_role;

-- Ref + phone opens the entry again. Ten wrong phones lock that ref for an hour.
create or replace function public.find_event_entry(p_ref text, p_phone text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_entry public.event_entries;
begin
  select * into v_entry from public.event_entries where ref = upper(btrim(p_ref)) for update;
  if v_entry.registration_id is null or v_entry.lookup_locked_until > now() then return null; end if;
  if v_entry.phone = public.lesson_norm_phone(p_phone) then
    update public.event_entries set lookup_failures = 0, lookup_locked_until = null where registration_id = v_entry.registration_id;
    return v_entry.access_token;
  end if;
  update public.event_entries set
    lookup_failures = case when lookup_failures >= 9 then 0 else lookup_failures + 1 end,
    lookup_locked_until = case when lookup_failures >= 9 then now() + interval '1 hour' end
  where registration_id = v_entry.registration_id;
  return null;
end;
$$;
revoke all on function public.find_event_entry(text, text) from public, anon, authenticated;
grant execute on function public.find_event_entry(text, text) to service_role;

-- The entrant withdraws, as long as no money has been handed over.
create or replace function public.withdraw_event_entry(p_token uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_club uuid; v_before text;
begin
  select r.id, r.club_id, r.status into v_id, v_club, v_before
  from public.event_entries n join public.event_registrations r on r.id = n.registration_id
  where n.access_token = p_token for update of r;
  if v_id is null then return 'not-found'; end if;
  if v_before not in ('pending_review', 'pending_payment', 'registered', 'waitlist') or exists (
    select 1 from public.payment_records p where p.event_registration_id = v_id and p.status in ('review', 'approved')
  ) then return 'closed'; end if;
  update public.event_registrations set status = 'cancelled' where id = v_id;
  insert into public.audit_logs (club_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (v_club, 'event_entry.withdrawn', 'event_registrations', v_id, jsonb_build_object('status', v_before),
          jsonb_build_object('status', 'cancelled'), jsonb_build_object('source', 'entry.form'));
  return 'withdrawn';
end;
$$;
revoke all on function public.withdraw_event_entry(uuid) from public, anon, authenticated;
grant execute on function public.withdraw_event_entry(uuid) to service_role;

-- ---------- staff decision ----------
-- approve, return (the entrant corrects it), reject; reopen takes a rejection back.
create or replace function public.review_event_entry(p_registration uuid, p_decision text, p_reason text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_entry public.event_entries;
  v_event public.events;
  v_reg public.event_registrations;
  v_reason text := nullif(btrim(p_reason), '');
  v_next text;
  v_check text;
begin
  select * into v_entry from public.event_entries where registration_id = p_registration;
  if v_entry.registration_id is null or not public._is_event_staff(v_entry.club_id) then return 'not-allowed'; end if;
  if p_decision not in ('approve', 'return', 'reject', 'reopen') then return 'invalid'; end if;
  if p_decision in ('return', 'reject') and v_reason is null then return 'needs-reason'; end if;
  select * into v_event from public.events where id = v_entry.event_id for update;
  select * into v_reg from public.event_registrations where id = p_registration for update;
  select * into v_entry from public.event_entries where registration_id = p_registration for update;
  if v_entry.erased_at is not null then return 'already'; end if;
  if p_decision = 'reopen' then
    if v_reg.status <> 'cancelled' or v_entry.review_status <> 'rejected' then return 'already'; end if;
    if exists (
      select 1 from public.event_registrations r left join public.event_entries n on n.registration_id = r.id
      where r.event_id = v_event.id and r.id <> v_reg.id and r.status not in ('cancelled', 'no_show')
        and (n.employee_code = v_entry.employee_code or r.member_id = v_reg.member_id)
    ) then return 'duplicate'; end if;
    v_next := case when v_event.capacity > 0 and public._event_seats_taken(v_event.id) >= v_event.capacity then 'waitlist'
      else public._entry_next_status(v_event, v_reg.id, false) end;
    update public.event_entries set review_status = 'waiting', review_reason = null, reviewed_at = null, reviewed_by = null where registration_id = p_registration;
    update public.event_registrations set status = v_next, updated_by = (select auth.uid()) where id = v_reg.id;
    insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
    values (v_reg.club_id, (select auth.uid()), 'event_entry.reviewed', 'event_registrations', v_reg.id,
            jsonb_build_object('status', v_reg.status), jsonb_build_object('status', v_next, 'decision', p_decision),
            jsonb_build_object('event_id', v_event.id));
    return p_decision;
  end if;
  if v_reg.status not in ('pending_review', 'waitlist') or v_entry.review_status not in ('waiting', 'returned') then return 'already'; end if;

  v_check := public._association_check(v_entry.club_id, v_entry.employee_code, v_entry.first_name, v_entry.last_name, v_entry.association_code);
  update public.event_entries set
    review_status = case p_decision when 'approve' then 'approved' when 'return' then 'returned' else 'rejected' end,
    review_reason = v_reason, review_check = v_check, reviewed_at = now(), reviewed_by = (select auth.uid())
  where registration_id = p_registration;

  v_next := case
    when p_decision = 'reject' then 'cancelled'
    when p_decision = 'approve' and v_reg.status = 'pending_review' then public._entry_next_status(v_event, v_reg.id, true)
    else v_reg.status
  end;
  if v_next <> v_reg.status then
    update public.event_registrations set status = v_next, updated_by = (select auth.uid()) where id = v_reg.id;
  end if;

  if v_reg.member_id is not null then
    insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body, status, metadata)
    values (v_reg.club_id, v_reg.member_id, 'system', 'event_update',
      case p_decision when 'approve' then 'ผ่านการตรวจสิทธิ์: ' when 'return' then 'ขอให้แก้ไขใบสมัคร: ' else 'ไม่ผ่านการตรวจสิทธิ์: ' end || v_event.name,
      coalesce(v_reason, case when v_next = 'pending_payment' then 'ชำระค่าสมัครและแนบสลิปได้แล้ว' else 'ใบสมัครของคุณผ่านการตรวจแล้ว' end),
      'queued', jsonb_build_object('event_id', v_event.id, 'registration_id', v_reg.id, 'trigger', 'event_entry.' || p_decision, 'link', '/member/events/' || v_reg.id::text));
  end if;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (v_reg.club_id, (select auth.uid()), 'event_entry.reviewed', 'event_registrations', v_reg.id,
          jsonb_build_object('status', v_reg.status), jsonb_build_object('status', v_next, 'decision', p_decision, 'reason', v_reason),
          jsonb_build_object('event_id', v_event.id, 'association', v_check));
  return p_decision;
end;
$$;
revoke all on function public.review_event_entry(uuid, text, text) from public, anon;
grant execute on function public.review_event_entry(uuid, text, text) to authenticated, service_role;

-- "อนุมัติทั้งหมดที่ผ่าน": how many of them were approved now.
create or replace function public.approve_event_entries(p_registrations uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_done integer := 0;
begin
  if cardinality(p_registrations) > 500 then raise exception 'TOO_MANY'; end if;
  foreach v_id in array p_registrations loop
    if public.review_event_entry(v_id, 'approve', null) = 'approve' then v_done := v_done + 1; end if;
  end loop;
  return v_done;
end;
$$;
revoke all on function public.approve_event_entries(uuid[]) from public, anon;
grant execute on function public.approve_event_entries(uuid[]) to authenticated, service_role;

-- ---------- the two functions this changes ----------
-- (as they were, plus: entries keep their check when promoted; form events refuse the one-press sign-up)
CREATE OR REPLACE FUNCTION public._promote_event_waitlist(p_event_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_event public.events;
  v_free integer;
  v_promoted integer := 0;
  v_row record;
  v_next text;
begin
  select * into v_event from public.events where id = p_event_id;
  if v_event.id is null or v_event.status not in ('open', 'closed') then
    return 0;
  end if;

  if v_event.capacity is null or v_event.capacity <= 0 then
    v_free := 2147483647;
  else
    v_free := v_event.capacity - public._event_seats_taken(p_event_id);
  end if;

  for v_row in
    select r.id, r.member_id, m.full_name, m.email, n.registration_id as entry_id, n.review_status
    from public.event_registrations r
    left join public.event_entries n on n.registration_id = r.id
    left join public.members m on m.id = r.member_id
    where r.event_id = p_event_id
      and r.status = 'waitlist'
    order by r.created_at, r.id
    limit greatest(v_free, 0)
  loop
    -- an entry staff have not checked yet gets the place, but still has to be checked
    v_next := case
      when v_row.entry_id is not null then public._entry_next_status(v_event, v_row.id, v_row.review_status = 'approved')
      when v_event.member_price > 0 then 'pending_payment'
      else 'registered'
    end;
    update public.event_registrations
    set status = v_next,
        promoted_at = now(),
        updated_by = coalesce(auth.uid(), updated_by)
    where id = v_row.id;

    if v_row.member_id is not null then
      insert into public.member_notifications (
        club_id, member_id, channel, notification_type, recipient, subject, body, status, metadata
      ) values (
        v_event.club_id,
        v_row.member_id,
        case when v_row.email is null then 'system' else 'email' end,
        'event_update',
        v_row.email,
        'ได้รับสิทธิ์เข้าร่วม ' || v_event.name,
        'เรียน ' || coalesce(v_row.full_name, 'สมาชิก') || ' มีที่ว่างในกิจกรรม ' || v_event.name ||
          ' วันที่ ' || to_char(v_event.event_date, 'DD/MM/YYYY') || ' แล้ว คุณได้เลื่อนจากคิวสำรอง' ||
          case when v_next = 'pending_payment' then ' กรุณาชำระเงินและแนบสลิปในหน้าสมาชิก' else '' end,
        'queued',
        jsonb_build_object('event_id', v_event.id, 'registration_id', v_row.id, 'trigger', 'event.waitlist_promoted')
          || case when v_row.entry_id is null then '{}'::jsonb else jsonb_build_object('link', '/member/events/' || v_row.id::text) end
      );
    end if;

    insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
    values (
      v_event.club_id, auth.uid(), 'event_registration.waitlist_promoted', 'event_registrations', v_row.id,
      jsonb_build_object('status', 'waitlist'),
      jsonb_build_object('status', v_next),
      jsonb_build_object('event_id', v_event.id, 'source', 'db.waitlist')
    );

    v_promoted := v_promoted + 1;
  end loop;

  return v_promoted;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.register_for_event(p_event_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_event public.events;
  v_member public.members;
  v_status text;
  v_registration_id uuid;
  v_waitlist_position integer := null;
begin
  select * into v_event from public.events where id = p_event_id and archived_at is null for update;
  if v_event.id is null then
    raise exception 'EVENT_NOT_FOUND';
  end if;
  if v_event.entry_mode <> 'member' then
    raise exception 'USE_ENTRY_FORM';
  end if;

  select * into v_member
  from public.members
  where user_id = auth.uid() and club_id = v_event.club_id and archived_at is null
  limit 1;
  if v_member.id is null or v_member.status <> 'active' then
    raise exception 'MEMBER_NOT_APPROVED';
  end if;

  if v_event.status <> 'open'
     or v_event.event_date < (now() at time zone 'Asia/Bangkok')::date
     or not public._lesson_target_match(v_event.target_work_lines, v_member.work_line)
     or not public._lesson_target_match(v_event.target_bureaus, v_member.bureau)
     or not public._lesson_target_match(v_event.target_divisions, v_member.division)
     or not public._lesson_target_match(v_event.target_departments, v_member.department)
     or not public._lesson_target_match(v_event.target_sections, v_member.section) then
    raise exception 'EVENT_CLOSED';
  end if;

  if exists (
    select 1 from public.event_registrations
    where event_id = v_event.id and member_id = v_member.id
      and status not in ('cancelled', 'no_show')
  ) then
    raise exception 'ALREADY_REGISTERED';
  end if;

  if v_event.capacity is not null and v_event.capacity > 0
     and public._event_seats_taken(v_event.id) >= v_event.capacity then
    v_status := 'waitlist';
  elsif v_event.member_price > 0 then
    v_status := 'pending_payment';
  else
    v_status := 'registered';
  end if;

  insert into public.event_registrations (
    club_id, event_id, member_id, registration_type, status, created_by, updated_by
  ) values (
    v_event.club_id, v_event.id, v_member.id, 'single', v_status, auth.uid(), auth.uid()
  )
  returning id into v_registration_id;

  if v_status = 'waitlist' then
    select count(*)::integer into v_waitlist_position
    from public.event_registrations
    where event_id = v_event.id and status = 'waitlist'
      and (created_at, id) <= (select created_at, id from public.event_registrations where id = v_registration_id);
  end if;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (
    v_event.club_id, auth.uid(), 'event_registration.created_by_member', 'event_registrations', v_registration_id,
    jsonb_build_object('status', v_status),
    jsonb_build_object('event_id', v_event.id, 'source', 'member.portal')
  );

  return json_build_object(
    'registration_id', v_registration_id,
    'status', v_status,
    'waitlist_position', v_waitlist_position
  );
end;
$function$
;
