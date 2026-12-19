-- Lesson applicants → member numbers, and the history of lesson entitlements
--
-- People applied for lessons in the hh69 registration app (hh69.bookings) before the club had a
-- membership system; there they gave their employee ID, name, phone and *association* member number
-- (hh69.bookings.member_no is the สมาคมสโมสรการไฟฟ้าส่วนภูมิภาค number, not a PEAGC number).
-- When they later become club members, their applications are linked to the member:
--   * automatic  — employee code, phone and first+last name all match (hh69 has no e-mail column);
--   * suggested  — employee code or phone matches: staff confirm or reject in a queue;
--   * manual     — staff search applicants and link / unlink by hand.
-- hh69 stays untouched: links live here, keyed by the booking id without a foreign key (a FK would
-- install triggers on the other app's table). All hh69 reads happen inside the functions below
-- (security definer, owned by postgres like hh69 itself).
--
-- lesson_entitlement_events is append-only: every change to someone's lesson entitlement is a new
-- row (granted, booked, credit returned, attended, absent, staff adjustment, linked / unlinked to a
-- member number). A trigger refuses UPDATE and DELETE for every role, the service role included.
-- member_id / actor ids carry no FK on purpose: the history outlives member rows and accounts.

create or replace function public.lesson_norm_phone(value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when d ~ '^66[0-9]{9}$' then '0' || substr(d, 3)
    else d
  end
  from (select regexp_replace(coalesce(value, ''), '[^0-9]', '', 'g') as d) s;
$$;

create or replace function public.lesson_norm_code(value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(coalesce(value, ''), '\s', '', 'g'));
$$;

create or replace function public.lesson_norm_name(first_name text, last_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(trim(regexp_replace(normalize(coalesce(first_name, '') || ' ' || coalesce(last_name, ''), NFC), '\s+', ' ', 'g')));
$$;

create table if not exists public.lesson_applicant_links (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  source text not null default 'hh69' check (source in ('hh69')),
  booking_id uuid not null,
  member_id uuid not null references public.members(id) on delete cascade,
  status text not null check (status in ('suggested', 'linked', 'rejected', 'unlinked')),
  method text not null check (method in ('auto', 'staff_confirmed', 'manual')),
  checks jsonb not null default '{}'::jsonb,
  applicant jsonb not null default '{}'::jsonb,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One member per application; one open row per (application, member) pair.
create unique index if not exists lesson_applicant_links_one_linked
  on public.lesson_applicant_links (booking_id) where status = 'linked';
create unique index if not exists lesson_applicant_links_open_pair
  on public.lesson_applicant_links (booking_id, member_id) where status in ('suggested', 'linked');
create index if not exists lesson_applicant_links_club_status_idx on public.lesson_applicant_links (club_id, status);
create index if not exists lesson_applicant_links_member_idx on public.lesson_applicant_links (member_id);

create table if not exists public.lesson_entitlement_events (
  id bigint generated always as identity primary key,
  club_id uuid not null references public.clubs(id),
  member_id uuid,
  member_code text,
  applicant_booking_id uuid,
  source text not null check (source in ('hh69', 'peagc')),
  source_ref text,
  event_type text not null check (event_type in (
    'granted', 'booked', 'cancel_credit_returned', 'session_cancelled_credit_returned',
    'attended', 'absent', 'staff_adjustment', 'linked_member', 'unlinked_member'
  )),
  delta_sessions integer not null default 0,
  reason text check (reason is null or char_length(reason) <= 500),
  actor_user_id uuid,
  occurred_at timestamptz not null default now(),
  recorded_at timestamptz not null default now(),
  check (member_id is not null or applicant_booking_id is not null)
);

create index if not exists lesson_entitlement_events_member_idx on public.lesson_entitlement_events (member_id, occurred_at);
create index if not exists lesson_entitlement_events_booking_idx on public.lesson_entitlement_events (applicant_booking_id);

create or replace function public.lesson_entitlement_events_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'lesson_entitlement_events is append-only (% refused)', tg_op using errcode = '42501';
end;
$$;

drop trigger if exists lesson_entitlement_events_append_only on public.lesson_entitlement_events;
create trigger lesson_entitlement_events_append_only
before update or delete on public.lesson_entitlement_events
for each row execute function public.lesson_entitlement_events_append_only();

drop trigger if exists lesson_entitlement_events_no_truncate on public.lesson_entitlement_events;
create trigger lesson_entitlement_events_no_truncate
before truncate on public.lesson_entitlement_events
for each statement execute function public.lesson_entitlement_events_append_only();

-- Access: staff read their club; a member reads their own history; writes only via the functions.
alter table public.lesson_applicant_links enable row level security;
alter table public.lesson_entitlement_events enable row level security;
revoke all on public.lesson_applicant_links from anon, authenticated;
revoke all on public.lesson_entitlement_events from anon, authenticated;
grant select on public.lesson_applicant_links to authenticated;
grant select on public.lesson_entitlement_events to authenticated;
grant select, insert, update on public.lesson_applicant_links to service_role;
grant select, insert on public.lesson_entitlement_events to service_role;
revoke update, delete, truncate on public.lesson_entitlement_events from service_role;

drop policy if exists "lesson_applicant_links_select_staff" on public.lesson_applicant_links;
create policy "lesson_applicant_links_select_staff"
on public.lesson_applicant_links for select to authenticated
using (exists (
  select 1 from public.user_roles ur
  where ur.club_id = lesson_applicant_links.club_id
    and ur.user_id = (select auth.uid())
    and ur.role_key <> all (array['coach', 'member'])
));

drop policy if exists "lesson_entitlement_events_select_staff" on public.lesson_entitlement_events;
create policy "lesson_entitlement_events_select_staff"
on public.lesson_entitlement_events for select to authenticated
using (exists (
  select 1 from public.user_roles ur
  where ur.club_id = lesson_entitlement_events.club_id
    and ur.user_id = (select auth.uid())
    and ur.role_key <> all (array['coach', 'member'])
));

drop policy if exists "lesson_entitlement_events_select_own" on public.lesson_entitlement_events;
create policy "lesson_entitlement_events_select_own"
on public.lesson_entitlement_events for select to authenticated
using (member_id in (select m.id from public.members m where m.user_id = (select auth.uid())));

-- Writes the "granted" (from the hh69 application) and "linked_member" events for a new link.
create or replace function public.lesson_record_link_events(target_link_id uuid, actor uuid, link_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  link record;
  member_row record;
begin
  select * into link from public.lesson_applicant_links where id = target_link_id;
  select id, member_code into member_row from public.members where id = link.member_id;

  if not exists (
    select 1 from public.lesson_entitlement_events e
    where e.applicant_booking_id = link.booking_id and e.member_id = link.member_id and e.event_type = 'granted'
  ) then
    insert into public.lesson_entitlement_events
      (club_id, member_id, member_code, applicant_booking_id, source, source_ref, event_type, delta_sessions, reason, actor_user_id, occurred_at)
    values
      (link.club_id, link.member_id, member_row.member_code, link.booking_id, 'hh69', link.applicant->>'cohort_title', 'granted',
       coalesce((link.applicant->>'session_count')::integer, 0),
       'สิทธิ์เรียนจากการสมัคร ' || coalesce(link.applicant->>'cohort_title', 'hh69'), actor,
       coalesce((link.applicant->>'booked_at')::timestamptz, now()));
  end if;

  insert into public.lesson_entitlement_events
    (club_id, member_id, member_code, applicant_booking_id, source, source_ref, event_type, delta_sessions, reason, actor_user_id)
  values
    (link.club_id, link.member_id, member_row.member_code, link.booking_id, 'hh69', link.applicant->>'cohort_title', 'linked_member', 0, link_reason, actor);
end;
$$;

-- Applicant snapshot + match checks of one hh69 booking against one member.
create or replace function public.lesson_applicant_snapshot(target_booking_id uuid, target_member_id uuid)
returns table (applicant jsonb, checks jsonb, club_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select
    jsonb_build_object(
      'booking_ref', b.ref,
      'emp_id', b.emp_id,
      'first_name', b.first_name,
      'last_name', b.last_name,
      'nickname', b.nickname,
      'phone', b.phone,
      'association_no', b.member_no,
      'cohort_id', c.id,
      'cohort_title', c.title,
      'session_count', c.session_count,
      'booked_at', b.created_at
    ),
    jsonb_build_object(
      'employee_code', public.lesson_norm_code(b.emp_id) <> '' and public.lesson_norm_code(b.emp_id) = public.lesson_norm_code(m.employee_code),
      'phone', public.lesson_norm_phone(b.phone) <> '' and public.lesson_norm_phone(b.phone) = public.lesson_norm_phone(m.phone),
      'name', public.lesson_norm_name(b.first_name, b.last_name) <> ''
              and public.lesson_norm_name(b.first_name, b.last_name) in (
                public.lesson_norm_name(m.first_name, m.last_name),
                lower(trim(regexp_replace(normalize(coalesce(m.full_name, ''), NFC), '\s+', ' ', 'g')))
              ),
      'association_no', coalesce(coalesce(b.member_no, '') <> '' and b.member_no = m.association_member_code, false)
    ),
    c.club_id
  from hh69.bookings b
  join hh69.cohorts c on c.id = b.cohort_id
  join public.members m on m.id = target_member_id and m.club_id = c.club_id
  where b.id = target_booking_id;
$$;

-- Runs after a member is approved: links full matches, queues partial ones. Returns the counts.
create or replace function public.match_lesson_applicants(target_member_id uuid, actor uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_row record;
  candidate record;
  snap record;
  new_link_id uuid;
  linked_count integer := 0;
  suggested_count integer := 0;
begin
  select id, club_id, member_code, employee_code, phone, first_name, last_name, full_name, association_member_code, archived_at
  into member_row from public.members where id = target_member_id;
  if member_row.id is null or member_row.archived_at is not null then
    return jsonb_build_object('linked', 0, 'suggested', 0);
  end if;

  for candidate in
    select b.id as booking_id
    from hh69.bookings b
    join hh69.cohorts c on c.id = b.cohort_id
    where c.club_id = member_row.club_id
      and b.cancelled_at is null
      and b.anonymized_at is null
      and (
        (public.lesson_norm_code(b.emp_id) <> '' and public.lesson_norm_code(b.emp_id) = public.lesson_norm_code(member_row.employee_code))
        or (public.lesson_norm_phone(b.phone) <> '' and public.lesson_norm_phone(b.phone) = public.lesson_norm_phone(member_row.phone))
      )
      and not exists (select 1 from public.lesson_applicant_links l where l.booking_id = b.id and l.status = 'linked')
      and not exists (
        select 1 from public.lesson_applicant_links l
        where l.booking_id = b.id and l.member_id = member_row.id and l.status in ('suggested', 'rejected')
      )
  loop
    select * into snap from public.lesson_applicant_snapshot(candidate.booking_id, member_row.id);
    if (snap.checks->>'employee_code')::boolean and (snap.checks->>'phone')::boolean and (snap.checks->>'name')::boolean then
      begin
        insert into public.lesson_applicant_links (club_id, booking_id, member_id, status, method, checks, applicant, decided_by, decided_at)
        values (member_row.club_id, candidate.booking_id, member_row.id, 'linked', 'auto', snap.checks, snap.applicant, actor, now())
        returning id into new_link_id;
        perform public.lesson_record_link_events(new_link_id, actor, 'จับคู่อัตโนมัติ: รหัสพนักงาน เบอร์โทร และชื่อ-นามสกุลตรงกัน');
        linked_count := linked_count + 1;
      exception when unique_violation then
        null; -- linked by someone else at the same moment
      end;
    else
      begin
        insert into public.lesson_applicant_links (club_id, booking_id, member_id, status, method, checks, applicant)
        values (member_row.club_id, candidate.booking_id, member_row.id, 'suggested', 'staff_confirmed', snap.checks, snap.applicant);
        suggested_count := suggested_count + 1;
      exception when unique_violation then
        null;
      end;
    end if;
  end loop;

  return jsonb_build_object('linked', linked_count, 'suggested', suggested_count);
end;
$$;

-- Staff decision on a suggestion: 'link' or 'reject'.
create or replace function public.decide_lesson_applicant_link(target_link_id uuid, decision text, actor uuid, decision_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  link record;
begin
  select * into link from public.lesson_applicant_links where id = target_link_id for update;
  if link.id is null or link.status <> 'suggested' then
    return 'not-open';
  end if;
  if decision = 'reject' then
    update public.lesson_applicant_links
      set status = 'rejected', decided_by = actor, decided_at = now(), note = decision_note, updated_at = now()
      where id = target_link_id;
    return 'rejected';
  end if;
  if decision <> 'link' then
    return 'invalid';
  end if;
  if exists (select 1 from public.lesson_applicant_links l where l.booking_id = link.booking_id and l.status = 'linked') then
    return 'already-linked';
  end if;
  update public.lesson_applicant_links
    set status = 'linked', method = 'staff_confirmed', decided_by = actor, decided_at = now(), note = decision_note, updated_at = now()
    where id = target_link_id;
  -- Other open suggestions for the same application are now moot.
  update public.lesson_applicant_links
    set status = 'rejected', decided_by = actor, decided_at = now(), note = 'จับคู่กับสมาชิกคนอื่นแล้ว', updated_at = now()
    where booking_id = link.booking_id and status = 'suggested' and id <> target_link_id;
  perform public.lesson_record_link_events(target_link_id, actor, 'เจ้าหน้าที่ยืนยันการจับคู่' || coalesce(': ' || decision_note, ''));
  return 'linked';
end;
$$;

-- Staff link an application to a member by hand.
create or replace function public.link_lesson_applicant(target_booking_id uuid, target_member_id uuid, actor uuid, link_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  snap record;
  new_link_id uuid;
begin
  select * into snap from public.lesson_applicant_snapshot(target_booking_id, target_member_id);
  if snap.applicant is null then
    return 'not-found';
  end if;
  if exists (select 1 from public.lesson_applicant_links l where l.booking_id = target_booking_id and l.status = 'linked') then
    return 'already-linked';
  end if;
  update public.lesson_applicant_links
    set status = 'rejected', decided_by = actor, decided_at = now(), note = 'จับคู่ด้วยตนเองโดยเจ้าหน้าที่', updated_at = now()
    where booking_id = target_booking_id and status = 'suggested';
  insert into public.lesson_applicant_links (club_id, booking_id, member_id, status, method, checks, applicant, decided_by, decided_at, note)
  values (snap.club_id, target_booking_id, target_member_id, 'linked', 'manual', snap.checks, snap.applicant, actor, now(), link_note)
  returning id into new_link_id;
  perform public.lesson_record_link_events(new_link_id, actor, 'เจ้าหน้าที่จับคู่ด้วยตนเอง' || coalesce(': ' || link_note, ''));
  return 'linked';
exception when unique_violation then
  return 'already-linked';
end;
$$;

-- Staff remove a link (the history keeps both the link and its removal).
create or replace function public.unlink_lesson_applicant(target_link_id uuid, actor uuid, unlink_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  link record;
  member_code_now text;
begin
  select * into link from public.lesson_applicant_links where id = target_link_id for update;
  if link.id is null or link.status <> 'linked' then
    return 'not-linked';
  end if;
  update public.lesson_applicant_links
    set status = 'unlinked', decided_by = actor, decided_at = now(), note = unlink_note, updated_at = now()
    where id = target_link_id;
  select member_code into member_code_now from public.members where id = link.member_id;
  insert into public.lesson_entitlement_events
    (club_id, member_id, member_code, applicant_booking_id, source, source_ref, event_type, delta_sessions, reason, actor_user_id)
  values
    (link.club_id, link.member_id, member_code_now, link.booking_id, 'hh69', link.applicant->>'cohort_title', 'unlinked_member', 0,
     'ยกเลิกการจับคู่' || coalesce(': ' || unlink_note, ''), actor);
  return 'unlinked';
end;
$$;

-- Staff search of applications (name, employee ID or phone) for manual linking.
create or replace function public.search_lesson_applicants(target_club_id uuid, search text)
returns table (
  booking_id uuid, booking_ref text, emp_id text, first_name text, last_name text, nickname text, phone text,
  association_no text, cohort_title text, booked_at timestamptz, linked_member_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.ref, b.emp_id, b.first_name, b.last_name, b.nickname, b.phone, b.member_no, c.title, b.created_at,
         (select l.member_id from public.lesson_applicant_links l where l.booking_id = b.id and l.status = 'linked' limit 1)
  from hh69.bookings b
  join hh69.cohorts c on c.id = b.cohort_id
  where c.club_id = target_club_id
    and b.cancelled_at is null
    and b.anonymized_at is null
    and char_length(trim(coalesce(search, ''))) >= 2
    and (
      public.lesson_norm_name(b.first_name, b.last_name) like '%' || lower(trim(search)) || '%'
      or lower(coalesce(b.nickname, '')) like '%' || lower(trim(search)) || '%'
      or public.lesson_norm_code(b.emp_id) = public.lesson_norm_code(search)
      or (public.lesson_norm_phone(search) <> '' and public.lesson_norm_phone(b.phone) like '%' || public.lesson_norm_phone(search) || '%')
    )
  order by b.created_at desc
  limit 30;
$$;

-- Server code calls these with the service role after its own staff check.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.lesson_record_link_events(uuid, uuid, text)',
    'public.lesson_applicant_snapshot(uuid, uuid)',
    'public.match_lesson_applicants(uuid, uuid)',
    'public.decide_lesson_applicant_link(uuid, text, uuid, text)',
    'public.link_lesson_applicant(uuid, uuid, uuid, text)',
    'public.unlink_lesson_applicant(uuid, uuid, text)',
    'public.search_lesson_applicants(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end;
$$;
