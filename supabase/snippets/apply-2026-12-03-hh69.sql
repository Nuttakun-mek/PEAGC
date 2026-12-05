-- One-shot apply for the sign-up feature (schema hh69): migrations 20261203090000, 20261203100000,
-- 20261203110000, 20261203120000, 20261204090000, 20261204120000 and 20261205090000, in order, in ONE
-- transaction. Paste into Supabase Dashboard -> SQL Editor -> Run. If anything fails, nothing is applied.
-- It fits any state: 090000 runs only if hh69.cohorts does not exist yet, 110000 only if
-- hh69.cohorts.slug does not exist yet; 100000, 120000, 20261204090000, 20261204120000 and
-- 20261205090000 are safe to run again. Running the whole
-- file twice changes nothing. Each version is recorded in supabase_migrations.schema_migrations so a
-- later `supabase db push` does not run them again.
-- New project: afterwards add `hh69` to Settings -> API -> Exposed schemas -> Save.
-- Generated from supabase/migrations; do not edit.

begin;

-- ====================================================================
-- 20261203090000_hh69_lesson_signup
-- ====================================================================
do $apply$
begin
  if to_regclass('hh69.cohorts') is not null then
    raise notice '20261203090000 skipped: hh69.cohorts already exists';
    return;
  end if;
  execute $m20261203090000$
-- =====================================================================
-- half-half-69: public golf-lesson sign-up (no login), first come first served.
-- Everything lives in its own schema `hh69` so nothing overlaps the PEAGC tables
-- (public.members, lesson_*, events …). Admins are the existing PEAGC staff
-- (public.user_roles); the optional roster check reads the association directory
-- (public.employee_directory) instead of a second member list.
--
-- A seat is taken ONLY inside hh69.book_rounds() (row locks, all-or-nothing).
-- The schema must be added to the API's exposed schemas (Supabase → Settings → API →
-- Exposed schemas, or the Management API) so the app can call it with .schema('hh69').
-- =====================================================================

create schema if not exists hh69;

-- ---------- page settings (singleton) ----------
create table hh69.settings (
  id           boolean primary key default true check (id),
  page_title   text not null default 'สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค',
  contact_text text not null default 'สอบถามเพิ่มเติม ติดต่อเลขานุการชมรมกอล์ฟ',
  updated_at   timestamptz not null default now(),
  updated_by   uuid references auth.users(id)
);
insert into hh69.settings default values on conflict do nothing;

-- ---------- cohort (รุ่น) = one registration window ----------
create type hh69.reg_mode as enum ('auto', 'open', 'closed');

create table hh69.cohorts (
  id                  uuid primary key default gen_random_uuid(),
  club_id             uuid references public.clubs(id) on delete set null,
  title               text not null check (length(btrim(title)) > 0),
  mode                hh69.reg_mode not null default 'auto',
  open_at             timestamptz,
  close_at            timestamptz,
  max_per_person      smallint not null default 1 check (max_per_person between 1 and 5),
  terms_md            text not null default '',
  terms_version       int  not null default 1,
  must_scroll         boolean not null default true,
  member_lookup_url   text check (member_lookup_url is null or member_lookup_url ~ '^https://'),
  member_lookup_label text not null default 'ค้นหาหมายเลขสมาชิก',
  require_nickname    boolean not null default true,
  require_member_no   boolean not null default true,
  require_line_id     boolean not null default false,
  require_roster      boolean not null default false,  -- employee code + association member no. must match the directory
  is_published        boolean not null default false,
  created_at          timestamptz not null default now(),
  created_by          uuid references auth.users(id),
  updated_at          timestamptz not null default now(),
  check (open_at is null or close_at is null or close_at > open_at)
);

-- bump terms_version whenever the terms text changes (consent is tied to a version)
create function hh69.bump_terms_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.terms_md is distinct from old.terms_md then
    new.terms_version := old.terms_version + 1;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger cohorts_terms_version before update on hh69.cohorts
  for each row execute function hh69.bump_terms_version();

-- ---------- rounds (รอบเรียน) ----------
create table hh69.rounds (
  id         uuid primary key default gen_random_uuid(),
  cohort_id  uuid not null references hh69.cohorts(id) on delete cascade,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  coach      text not null,
  location   text not null default '',
  capacity   smallint not null check (capacity between 1 and 60),
  booked     smallint not null default 0,            -- maintained only by book_rounds / cancel_booking
  is_open    boolean not null default true,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (booked >= 0 and booked <= capacity)        -- last line of defence against overbooking
);
create index rounds_cohort_starts on hh69.rounds (cohort_id, starts_at);

-- ---------- bookings ----------
create sequence hh69.booking_ref_seq;

create table hh69.bookings (
  id            uuid primary key default gen_random_uuid(),
  ref           text not null,                       -- GC-000123 (shared by rounds confirmed together)
  cohort_id     uuid not null references hh69.cohorts(id) on delete cascade,
  round_id      uuid not null references hh69.rounds(id)  on delete restrict,
  emp_id        text not null,
  first_name    text not null,
  last_name     text not null,
  nickname      text,
  member_no     text,
  phone         text not null,
  line_id       text,
  terms_version int  not null,
  consented_at  timestamptz not null,
  created_at    timestamptz not null default clock_timestamp(),
  cancelled_at  timestamptz,
  cancelled_by  uuid references auth.users(id),
  cancel_reason text,
  anonymized_at timestamptz
);
create unique index bookings_one_active_per_round
  on hh69.bookings (round_id, emp_id) where cancelled_at is null;
create index bookings_cohort_emp on hh69.bookings (cohort_id, emp_id) where cancelled_at is null;
create index bookings_round_time on hh69.bookings (round_id, created_at);
create index bookings_ref on hh69.bookings (ref);

-- ---------- admins = PEAGC lesson staff ----------
create function hh69.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = (select auth.uid())
      and ur.role_key in ('platform_owner', 'club_admin', 'committee')
  );
$$;

-- =====================================================================
-- book_rounds: the ONLY way a seat is taken
--   * server-side time gate (now()), never the client clock
--   * advisory lock per (cohort, emp_id) -> same person can't double-book in parallel
--   * rows of the requested rounds locked in id order -> no deadlocks, capacity check is exact
--   * all-or-nothing: any failure raises and rolls back the whole request
-- Errors: P0001 with message = code, detail = context
--   EMPTY | INVALID(field) | NOT_FOUND | CLOSED | TERMS_CHANGED | NOT_MEMBER
--   DUP(existing refs) | ROUND_NOT_FOUND | ROUND_CLOSED(round_id) | FULL(round_id)
-- =====================================================================
create function hh69.book_rounds(
  p_cohort_id     uuid,
  p_round_ids     uuid[],
  p_applicant     jsonb,
  p_terms_version int
) returns table (ref text, booking_id uuid, round_id uuid, queue_no int, capacity int, confirmed_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c        hh69.cohorts%rowtype;
  v_ids    uuid[];
  v_emp    text := upper(regexp_replace(coalesce(p_applicant->>'emp_id', ''), '\s', '', 'g'));
  v_first  text := btrim(coalesce(p_applicant->>'first_name', ''));
  v_last   text := btrim(coalesce(p_applicant->>'last_name', ''));
  v_nick   text := nullif(btrim(coalesce(p_applicant->>'nickname', '')), '');
  v_member text := nullif(btrim(coalesce(p_applicant->>'member_no', '')), '');
  v_phone  text := regexp_replace(coalesce(p_applicant->>'phone', ''), '\D', '', 'g');
  v_line   text := nullif(btrim(coalesce(p_applicant->>'line_id', '')), '');
  v_now    timestamptz := now();
  v_dups   text;
  v_count  int;
  r        record;
  v_ref    text;
  v_ts     timestamptz;
begin
  v_ids := array(select distinct x from unnest(p_round_ids) x where x is not null order by 1);
  if coalesce(array_length(v_ids, 1), 0) = 0 then
    raise exception 'EMPTY' using errcode = 'P0001';
  end if;

  select * into c from hh69.cohorts where id = p_cohort_id and is_published;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;

  -- field validation (mirrors the UI; the UI is never trusted)
  if v_first = ''                             then raise exception 'INVALID' using errcode = 'P0001', detail = 'first_name'; end if;
  if v_last  = ''                             then raise exception 'INVALID' using errcode = 'P0001', detail = 'last_name';  end if;
  if v_emp !~ '^[0-9A-Z-]{4,12}$'             then raise exception 'INVALID' using errcode = 'P0001', detail = 'emp_id';     end if;
  if v_phone !~ '^0[0-9]{8,9}$'               then raise exception 'INVALID' using errcode = 'P0001', detail = 'phone';      end if;
  if c.require_nickname  and v_nick   is null then raise exception 'INVALID' using errcode = 'P0001', detail = 'nickname';  end if;
  if c.require_member_no and v_member is null then raise exception 'INVALID' using errcode = 'P0001', detail = 'member_no'; end if;
  if c.require_line_id   and v_line   is null then raise exception 'INVALID' using errcode = 'P0001', detail = 'line_id';   end if;

  -- registration window, by database time
  if not (c.mode = 'open'
          or (c.mode = 'auto'
              and (c.open_at  is null or v_now >= c.open_at)
              and (c.close_at is null or v_now <  c.close_at))) then
    raise exception 'CLOSED' using errcode = 'P0001';
  end if;

  if p_terms_version is distinct from c.terms_version then
    raise exception 'TERMS_CHANGED' using errcode = 'P0001';
  end if;

  -- optional roster check against the association directory already imported in PEAGC
  if c.require_roster and not exists (
       select 1 from public.employee_directory d
        where (c.club_id is null or d.club_id = c.club_id)
          and upper(regexp_replace(d.employee_code, '\s', '', 'g')) = v_emp
          and btrim(coalesce(d.association_member_code, '')) = coalesce(v_member, '')
          and d.archived_at is null
          and coalesce(d.membership_status, 'active') = 'active') then
    raise exception 'NOT_MEMBER' using errcode = 'P0001';
  end if;

  -- one applicant at a time per cohort
  perform pg_advisory_xact_lock(hashtextextended(p_cohort_id::text || ':' || v_emp, 0));

  select count(*), string_agg(distinct b.ref, ', ')
    into v_count, v_dups
    from hh69.bookings b
   where b.cohort_id = p_cohort_id and b.emp_id = v_emp and b.cancelled_at is null;
  if v_count + array_length(v_ids, 1) > c.max_per_person
     or exists (select 1 from hh69.bookings b
                 where b.round_id = any (v_ids) and b.emp_id = v_emp and b.cancelled_at is null) then
    raise exception 'DUP' using errcode = 'P0001', detail = coalesce(v_dups, '');
  end if;

  -- lock requested rounds in a fixed order, then check seats
  v_count := 0;
  for r in
    select x.id, x.capacity, x.booked, x.is_open
      from hh69.rounds x
     where x.id = any (v_ids) and x.cohort_id = p_cohort_id
     order by x.id
       for update
  loop
    v_count := v_count + 1;
    if not r.is_open then
      raise exception 'ROUND_CLOSED' using errcode = 'P0001', detail = r.id::text;
    end if;
    if r.booked >= r.capacity then
      raise exception 'FULL' using errcode = 'P0001', detail = r.id::text;
    end if;
  end loop;
  if v_count <> array_length(v_ids, 1) then
    raise exception 'ROUND_NOT_FOUND' using errcode = 'P0001';
  end if;

  v_ref := 'GC-' || lpad(nextval('hh69.booking_ref_seq')::text, 6, '0');
  v_ts  := clock_timestamp();   -- after the locks: true first-come order

  return query
  with seat as (
    update hh69.rounds x set booked = x.booked + 1
     where x.id = any (v_ids)
    returning x.id, x.booked, x.capacity
  ), ins as (
    insert into hh69.bookings
      (ref, cohort_id, round_id, emp_id, first_name, last_name, nickname, member_no,
       phone, line_id, terms_version, consented_at, created_at)
    select v_ref, p_cohort_id, s.id, v_emp, v_first, v_last, v_nick, v_member,
           v_phone, v_line, c.terms_version, v_now, v_ts
      from seat s
    returning hh69.bookings.id, hh69.bookings.round_id
  )
  select v_ref, ins.id, ins.round_id, s.booked::int, s.capacity::int, v_ts
    from ins join seat s on s.id = ins.round_id;
end $$;

-- =====================================================================
-- cancel_booking: admin only, frees the seat (round row locked first)
-- =====================================================================
create function hh69.cancel_booking(p_booking_id uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_round uuid;
begin
  if not hh69.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select b.round_id into v_round from hh69.bookings b
   where b.id = p_booking_id and b.cancelled_at is null;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;

  perform 1 from hh69.rounds where id = v_round for update;
  update hh69.bookings
     set cancelled_at = now(), cancelled_by = (select auth.uid()), cancel_reason = p_reason
   where id = p_booking_id and cancelled_at is null;
  if found then
    update hh69.rounds set booked = booked - 1 where id = v_round;
  end if;
end $$;

-- =====================================================================
-- get_availability: public, counts only (no personal data), with server time
-- =====================================================================
create function hh69.get_availability(p_cohort_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'server_now', now(),
    'cohort', jsonb_build_object(
      'id', c.id, 'title', c.title, 'mode', c.mode,
      'open_at', c.open_at, 'close_at', c.close_at,
      'terms_version', c.terms_version, 'max_per_person', c.max_per_person,
      'is_open', (c.mode = 'open' or (c.mode = 'auto'
                  and (c.open_at is null or now() >= c.open_at)
                  and (c.close_at is null or now() < c.close_at)))),
    'rounds', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'starts_at', r.starts_at, 'ends_at', r.ends_at,
               'coach', r.coach, 'location', r.location,
               'capacity', r.capacity, 'booked', r.booked, 'is_open', r.is_open)
             order by r.starts_at)
        from hh69.rounds r where r.cohort_id = c.id), '[]'::jsonb))
  from hh69.cohorts c
  where c.id = p_cohort_id and c.is_published;
$$;

-- =====================================================================
-- PDPA: strip personal data after the cohort ends (keep counts / refs)
-- =====================================================================
create function hh69.anonymize_cohort(p_cohort_id uuid)
returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  -- inside SECURITY DEFINER current_user is the owner, so check the caller's role setting:
  -- API calls run under SET ROLE anon/authenticated/service_role; pg_cron jobs have role 'none'
  if not (hh69.is_admin() or current_setting('role', true) in ('none', 'service_role')) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update hh69.bookings
     set first_name = '-', last_name = '-', nickname = null, member_no = null,
         phone = '-', line_id = null, emp_id = 'ANON-' || left(md5(emp_id || id::text), 10),
         anonymized_at = now()
   where cohort_id = p_cohort_id and anonymized_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- =====================================================================
-- Privileges + RLS
-- =====================================================================
grant usage on schema hh69 to anon, authenticated, service_role;
grant all on all tables in schema hh69 to service_role;
grant all on all sequences in schema hh69 to service_role;

revoke all on function hh69.book_rounds(uuid, uuid[], jsonb, int) from public, anon, authenticated;
grant execute on function hh69.book_rounds(uuid, uuid[], jsonb, int) to service_role;  -- only the Next.js server, after the bot check
revoke all on function hh69.cancel_booking(uuid, text) from public, anon;
grant execute on function hh69.cancel_booking(uuid, text) to authenticated, service_role;
revoke all on function hh69.anonymize_cohort(uuid) from public, anon;
grant execute on function hh69.anonymize_cohort(uuid) to authenticated, service_role;
revoke all on function hh69.get_availability(uuid) from public;
grant execute on function hh69.get_availability(uuid) to anon, authenticated, service_role;
revoke all on function hh69.is_admin() from public, anon;
grant execute on function hh69.is_admin() to authenticated, service_role;

alter table hh69.settings enable row level security;
alter table hh69.cohorts  enable row level security;
alter table hh69.rounds   enable row level security;
alter table hh69.bookings enable row level security;

grant select on hh69.settings, hh69.cohorts, hh69.rounds to anon, authenticated;
grant update (page_title, contact_text, updated_at, updated_by) on hh69.settings to authenticated;
grant insert, update, delete on hh69.cohorts to authenticated;
grant select on hh69.bookings to authenticated;

create policy settings_read  on hh69.settings for select to anon, authenticated using (true);
create policy settings_admin on hh69.settings for update to authenticated using (hh69.is_admin()) with check (hh69.is_admin());

create policy cohorts_read   on hh69.cohorts for select to anon, authenticated using (is_published or hh69.is_admin());
create policy cohorts_admin  on hh69.cohorts for all    to authenticated using (hh69.is_admin()) with check (hh69.is_admin());

create policy rounds_read    on hh69.rounds for select to anon, authenticated
  using (exists (select 1 from hh69.cohorts c where c.id = rounds.cohort_id and (c.is_published or hh69.is_admin())));
create policy rounds_admin   on hh69.rounds for all to authenticated using (hh69.is_admin()) with check (hh69.is_admin());

create policy bookings_admin on hh69.bookings for select to authenticated using (hh69.is_admin());

-- admins may edit rounds but never the seat counter directly
revoke insert, update on hh69.rounds from anon, authenticated;
grant insert (cohort_id, starts_at, ends_at, coach, location, capacity, is_open) on hh69.rounds to authenticated;
grant update (starts_at, ends_at, coach, location, capacity, is_open)            on hh69.rounds to authenticated;
grant delete on hh69.rounds to authenticated;
-- bookings are written only through the functions above; anon never touches personal data
revoke insert, update, delete on hh69.bookings from anon, authenticated;
revoke all on hh69.bookings from anon;

$m20261203090000$;
end $apply$;

insert into supabase_migrations.schema_migrations (version, name) values ('20261203090000', 'hh69_lesson_signup') on conflict (version) do nothing;

-- ====================================================================
-- 20261203100000_hh69_fast_full
-- ====================================================================
-- half-half-69: book_rounds answers FULL / ROUND_CLOSED immediately when a requested round is
-- already full or closed, before taking any lock. Load test on UAT (120 requests for 5 seats)
-- showed the losing requests queueing on the round's row lock (p95 about 6 s); the winners'
-- path and every guarantee (row locks, all-or-nothing, DUP for repeat requests) are unchanged.

create or replace function hh69.book_rounds(
  p_cohort_id     uuid,
  p_round_ids     uuid[],
  p_applicant     jsonb,
  p_terms_version int
) returns table (ref text, booking_id uuid, round_id uuid, queue_no int, capacity int, confirmed_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c        hh69.cohorts%rowtype;
  v_ids    uuid[];
  v_emp    text := upper(regexp_replace(coalesce(p_applicant->>'emp_id', ''), '\s', '', 'g'));
  v_first  text := btrim(coalesce(p_applicant->>'first_name', ''));
  v_last   text := btrim(coalesce(p_applicant->>'last_name', ''));
  v_nick   text := nullif(btrim(coalesce(p_applicant->>'nickname', '')), '');
  v_member text := nullif(btrim(coalesce(p_applicant->>'member_no', '')), '');
  v_phone  text := regexp_replace(coalesce(p_applicant->>'phone', ''), '\D', '', 'g');
  v_line   text := nullif(btrim(coalesce(p_applicant->>'line_id', '')), '');
  v_now    timestamptz := now();
  v_dups   text;
  v_count  int;
  r        record;
  v_ref    text;
  v_ts     timestamptz;
begin
  v_ids := array(select distinct x from unnest(p_round_ids) x where x is not null order by 1);
  if coalesce(array_length(v_ids, 1), 0) = 0 then
    raise exception 'EMPTY' using errcode = 'P0001';
  end if;

  select * into c from hh69.cohorts where id = p_cohort_id and is_published;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;

  -- field validation (mirrors the UI; the UI is never trusted)
  if v_first = ''                             then raise exception 'INVALID' using errcode = 'P0001', detail = 'first_name'; end if;
  if v_last  = ''                             then raise exception 'INVALID' using errcode = 'P0001', detail = 'last_name';  end if;
  if v_emp !~ '^[0-9A-Z-]{4,12}$'             then raise exception 'INVALID' using errcode = 'P0001', detail = 'emp_id';     end if;
  if v_phone !~ '^0[0-9]{8,9}$'               then raise exception 'INVALID' using errcode = 'P0001', detail = 'phone';      end if;
  if c.require_nickname  and v_nick   is null then raise exception 'INVALID' using errcode = 'P0001', detail = 'nickname';  end if;
  if c.require_member_no and v_member is null then raise exception 'INVALID' using errcode = 'P0001', detail = 'member_no'; end if;
  if c.require_line_id   and v_line   is null then raise exception 'INVALID' using errcode = 'P0001', detail = 'line_id';   end if;

  -- registration window, by database time
  if not (c.mode = 'open'
          or (c.mode = 'auto'
              and (c.open_at  is null or v_now >= c.open_at)
              and (c.close_at is null or v_now <  c.close_at))) then
    raise exception 'CLOSED' using errcode = 'P0001';
  end if;

  if p_terms_version is distinct from c.terms_version then
    raise exception 'TERMS_CHANGED' using errcode = 'P0001';
  end if;

  -- optional roster check against the association directory already imported in PEAGC
  if c.require_roster and not exists (
       select 1 from public.employee_directory d
        where (c.club_id is null or d.club_id = c.club_id)
          and upper(regexp_replace(d.employee_code, '\s', '', 'g')) = v_emp
          and btrim(coalesce(d.association_member_code, '')) = coalesce(v_member, '')
          and d.archived_at is null
          and coalesce(d.membership_status, 'active') = 'active') then
    raise exception 'NOT_MEMBER' using errcode = 'P0001';
  end if;

  -- fast fail without waiting for row locks: once a requested round is full or closed, the
  -- hundreds of losing requests answer at once instead of queueing behind the winners.
  -- Skipped for someone who already holds a booking here, so a retry still answers DUP.
  -- The locked check below stays the real decision (seats only ever free up by cancellation).
  if not exists (select 1 from hh69.bookings b
                  where b.cohort_id = p_cohort_id and b.emp_id = v_emp and b.cancelled_at is null) then
    select x.id, x.is_open, x.booked >= x.capacity as is_full into r
      from hh69.rounds x
     where x.id = any (v_ids) and x.cohort_id = p_cohort_id and (not x.is_open or x.booked >= x.capacity)
     order by x.id
     limit 1;
    if found then
      if not r.is_open then
        raise exception 'ROUND_CLOSED' using errcode = 'P0001', detail = r.id::text;
      end if;
      raise exception 'FULL' using errcode = 'P0001', detail = r.id::text;
    end if;
  end if;

  -- one applicant at a time per cohort
  perform pg_advisory_xact_lock(hashtextextended(p_cohort_id::text || ':' || v_emp, 0));

  select count(*), string_agg(distinct b.ref, ', ')
    into v_count, v_dups
    from hh69.bookings b
   where b.cohort_id = p_cohort_id and b.emp_id = v_emp and b.cancelled_at is null;
  if v_count + array_length(v_ids, 1) > c.max_per_person
     or exists (select 1 from hh69.bookings b
                 where b.round_id = any (v_ids) and b.emp_id = v_emp and b.cancelled_at is null) then
    raise exception 'DUP' using errcode = 'P0001', detail = coalesce(v_dups, '');
  end if;

  -- lock requested rounds in a fixed order, then check seats
  v_count := 0;
  for r in
    select x.id, x.capacity, x.booked, x.is_open
      from hh69.rounds x
     where x.id = any (v_ids) and x.cohort_id = p_cohort_id
     order by x.id
       for update
  loop
    v_count := v_count + 1;
    if not r.is_open then
      raise exception 'ROUND_CLOSED' using errcode = 'P0001', detail = r.id::text;
    end if;
    if r.booked >= r.capacity then
      raise exception 'FULL' using errcode = 'P0001', detail = r.id::text;
    end if;
  end loop;
  if v_count <> array_length(v_ids, 1) then
    raise exception 'ROUND_NOT_FOUND' using errcode = 'P0001';
  end if;

  v_ref := 'GC-' || lpad(nextval('hh69.booking_ref_seq')::text, 6, '0');
  v_ts  := clock_timestamp();   -- after the locks: true first-come order

  return query
  with seat as (
    update hh69.rounds x set booked = x.booked + 1
     where x.id = any (v_ids)
    returning x.id, x.booked, x.capacity
  ), ins as (
    insert into hh69.bookings
      (ref, cohort_id, round_id, emp_id, first_name, last_name, nickname, member_no,
       phone, line_id, terms_version, consented_at, created_at)
    select v_ref, p_cohort_id, s.id, v_emp, v_first, v_last, v_nick, v_member,
           v_phone, v_line, c.terms_version, v_now, v_ts
      from seat s
    returning hh69.bookings.id, hh69.bookings.round_id
  )
  select v_ref, ins.id, ins.round_id, s.booked::int, s.capacity::int, v_ts
    from ins join seat s on s.id = ins.round_id;
end $$;

revoke all on function hh69.book_rounds(uuid, uuid[], jsonb, int) from public, anon, authenticated;
grant execute on function hh69.book_rounds(uuid, uuid[], jsonb, int) to service_role;

insert into supabase_migrations.schema_migrations (version, name) values ('20261203100000', 'hh69_fast_full') on conflict (version) do nothing;

-- ====================================================================
-- 20261203110000_hh69_weekly_series
-- ====================================================================
do $apply$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'hh69' and table_name = 'cohorts' and column_name = 'slug') then
    raise notice '20261203110000 skipped: hh69.cohorts.slug already exists';
    return;
  end if;
  execute $m20261203110000$
-- รับสมัครเรียน (schema hh69): every cohort is a weekly course, and every cohort has its own link name.
--
-- A cohort (รุ่น) is a course of session_count weekly sessions (ครั้ง), e.g. 10. Each hh69.rounds row
-- is a class group (กลุ่มเรียน): its starts_at / ends_at are the FIRST session, and the group meets
-- on the same weekday and time every week until session_count sessions are done. Dates in
-- skip_dates (Bangkok dates, e.g. public holidays) have no class and push the group one week later.
-- Booking a group = a seat in every session of that group, so capacity / booked stay per group and
-- hh69.book_rounds needs no change; max_per_person = how many groups one person may join.
--
-- slug is the cohort's link name: the public sign-up page is /enroll/<slug> (e.g. half-half-70), so
-- next year's course gets its own link without a code change. Cohorts that exist before this
-- migration get a generated slug; staff can rename it on the รุ่น tab.

alter table hh69.cohorts
  add column if not exists session_count smallint not null default 10
    check (session_count between 1 and 52),
  add column if not exists skip_dates date[] not null default '{}'
    check (cardinality(skip_dates) <= 60),
  add column if not exists slug text;

update hh69.cohorts
   set slug = 'course-' || left(replace(id::text, '-', ''), 8)
 where slug is null;

alter table hh69.cohorts alter column slug set not null;
alter table hh69.cohorts add constraint cohorts_slug_format
  check (length(slug) between 3 and 60 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
create unique index cohorts_slug_key on hh69.cohorts (slug);

create or replace function hh69.get_availability(p_cohort_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'server_now', now(),
    'cohort', jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'title', c.title, 'mode', c.mode,
      'open_at', c.open_at, 'close_at', c.close_at,
      'terms_version', c.terms_version, 'max_per_person', c.max_per_person,
      'session_count', c.session_count, 'skip_dates', c.skip_dates,
      'is_open', (c.mode = 'open' or (c.mode = 'auto'
                  and (c.open_at is null or now() >= c.open_at)
                  and (c.close_at is null or now() < c.close_at)))),
    'rounds', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'starts_at', r.starts_at, 'ends_at', r.ends_at,
               'coach', r.coach, 'location', r.location,
               'capacity', r.capacity, 'booked', r.booked, 'is_open', r.is_open)
             order by r.starts_at)
        from hh69.rounds r where r.cohort_id = c.id), '[]'::jsonb))
  from hh69.cohorts c
  where c.id = p_cohort_id and c.is_published;
$$;

revoke all on function hh69.get_availability(uuid) from public;
grant execute on function hh69.get_availability(uuid) to anon, authenticated, service_role;

$m20261203110000$;
end $apply$;

insert into supabase_migrations.schema_migrations (version, name) values ('20261203110000', 'hh69_weekly_series') on conflict (version) do nothing;

-- ====================================================================
-- 20261203120000_hh69_anon_read
-- ====================================================================
-- =====================================================================
-- รับสมัครเรียน: let the public page read published cohorts and their groups
--
-- The public page reads hh69.cohorts and hh69.rounds with the anon key. Their read policies were
-- "is_published or hh69.is_admin()", and anon may not execute is_admin(); Postgres checks that
-- privilege even when is_published already decides the row, so every anon read failed with
-- 42501 "permission denied for function is_admin" and the page showed "โหลดข้อมูลไม่สำเร็จ".
-- Anon now has its own policies without the call; signed-in users keep "published or admin".
-- Safe to run more than once.
-- =====================================================================

drop policy if exists cohorts_read        on hh69.cohorts;
drop policy if exists cohorts_read_public on hh69.cohorts;
create policy cohorts_read_public on hh69.cohorts for select to anon using (is_published);
create policy cohorts_read        on hh69.cohorts for select to authenticated using (is_published or hh69.is_admin());

drop policy if exists rounds_read        on hh69.rounds;
drop policy if exists rounds_read_public on hh69.rounds;
create policy rounds_read_public on hh69.rounds for select to anon
  using (exists (select 1 from hh69.cohorts c where c.id = rounds.cohort_id and c.is_published));
create policy rounds_read        on hh69.rounds for select to authenticated
  using (exists (select 1 from hh69.cohorts c where c.id = rounds.cohort_id and (c.is_published or hh69.is_admin())));

insert into supabase_migrations.schema_migrations (version, name) values ('20261203120000', 'hh69_anon_read') on conflict (version) do nothing;

-- ====================================================================
-- 20261204090000_hh69_project_page
-- ====================================================================
-- =====================================================================
-- รับสมัครเรียน: page title and contact text belong to each project (cohort)
--
-- Staff set everything of a project in one place. The title and contact line on the public page
-- were one shared setting (hh69.settings) and are now columns of each cohort, copied from that
-- setting for the projects that exist when the columns are added (only then, so running this again
-- never overwrites a project's own text). hh69.settings stays as the text of the pages that have no
-- project ("ยังไม่เปิดรับสมัคร", unknown link). Additive: older code keeps working.
-- =====================================================================

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'hh69' and table_name = 'cohorts' and column_name = 'page_title'
  ) then
    return;
  end if;

  alter table hh69.cohorts
    add column page_title text not null default 'สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค'
      check (length(btrim(page_title)) between 1 and 200),
    add column contact_text text not null default 'สอบถามเพิ่มเติม ติดต่อเลขานุการชมรมกอล์ฟ'
      check (length(contact_text) <= 1000);

  update hh69.cohorts c
     set page_title = s.page_title,
         contact_text = s.contact_text
    from hh69.settings s
   where s.id;
end $$;

insert into supabase_migrations.schema_migrations (version, name) values ('20261204090000', 'hh69_project_page') on conflict (version) do nothing;

-- ====================================================================
-- 20261204120000_hh69_test_projects
-- ====================================================================
-- รับสมัครเรียน (schema hh69): โครงการทดสอบ and ทำสำเนาโครงการ.
--
-- is_test marks a project made to try the sign-up for real, usually a copy of the live one. Its own
-- link (/enroll/<slug>) works like any published project and its bookings are ordinary rows, but
-- /enroll never sends people to it, its sign-up page says it is a test, and staff can delete it
-- together with its bookings when the test is over.
--
-- duplicate_cohort copies a project in one transaction: every setting (with the new name, link
-- name, test flag and published flag given) and, if asked, its class groups with every seat free.
-- Bookings are never copied. It runs as the caller, so the admin policies on cohorts and rounds
-- still decide who may (anyone else gets 42501).
--
-- delete_test_cohort deletes a project marked is_test with its class groups and bookings, for staff
-- only (hh69.is_admin()). A real project still cannot be deleted once anyone has signed up.

alter table hh69.cohorts add column if not exists is_test boolean not null default false;

create or replace function hh69.duplicate_cohort(
  p_cohort_id   uuid,
  p_title       text,
  p_slug        text,
  p_is_test     boolean,
  p_publish     boolean,
  p_copy_rounds boolean
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into hh69.cohorts (
    club_id, title, slug, mode, open_at, close_at, max_per_person, terms_md, must_scroll,
    member_lookup_url, member_lookup_label, require_nickname, require_member_no, require_line_id,
    require_roster, session_count, skip_dates, page_title, contact_text, is_published, is_test, created_by)
  select c.club_id, p_title, p_slug, c.mode, c.open_at, c.close_at, c.max_per_person, c.terms_md, c.must_scroll,
         c.member_lookup_url, c.member_lookup_label, c.require_nickname, c.require_member_no, c.require_line_id,
         c.require_roster, c.session_count, c.skip_dates, c.page_title, c.contact_text, p_publish, p_is_test,
         (select auth.uid())
    from hh69.cohorts c
   where c.id = p_cohort_id
  returning id into v_id;

  if v_id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  if p_copy_rounds then
    insert into hh69.rounds (cohort_id, starts_at, ends_at, coach, location, capacity, is_open)
    select v_id, r.starts_at, r.ends_at, r.coach, r.location, r.capacity, r.is_open
      from hh69.rounds r
     where r.cohort_id = p_cohort_id;
  end if;

  return v_id;
end $$;

create or replace function hh69.delete_test_cohort(p_cohort_id uuid)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  if not hh69.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform 1 from hh69.cohorts where id = p_cohort_id and is_test for update;
  if not found then
    raise exception 'NOT_TEST' using errcode = 'P0001';
  end if;
  -- hh69.book_rounds locks the same class-group rows, so a booking in progress finishes first
  -- (and is deleted below) and one that starts now waits, then finds its group gone.
  perform 1 from hh69.rounds where cohort_id = p_cohort_id for update;
  delete from hh69.bookings where cohort_id = p_cohort_id;
  get diagnostics v_count = row_count;
  delete from hh69.cohorts where id = p_cohort_id;
  return v_count;
end $$;

revoke all on function hh69.duplicate_cohort(uuid, text, text, boolean, boolean, boolean) from public, anon;
grant execute on function hh69.duplicate_cohort(uuid, text, text, boolean, boolean, boolean) to authenticated;
revoke all on function hh69.delete_test_cohort(uuid) from public, anon;
grant execute on function hh69.delete_test_cohort(uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name) values ('20261204120000', 'hh69_test_projects') on conflict (version) do nothing;

-- ====================================================================
-- 20261205090000_hh69_group_weekdays
-- ====================================================================
-- รับสมัครเรียน (schema hh69): a class group can meet on more than one day a week.
--
-- weekdays = every weekday the group meets (0 = Sunday … 6 = Saturday, Bangkok), e.g. {1,4} =
-- Monday and Thursday, at the same time each day: 10 sessions twice a week take 5 weeks. starts_at
-- is still the first session and its own weekday always counts, so empty (every group made before
-- this migration) = only that day, and existing groups do not change. The app works out the session
-- dates (src/lib/hh69/series.ts); booking is still one seat per group, so hh69.book_rounds needs no
-- change.
--
-- get_availability returns weekdays to the sign-up page, and duplicate_cohort copies them.

alter table hh69.rounds
  add column if not exists weekdays smallint[] not null default '{}'
    constraint rounds_weekdays_valid
    check (cardinality(weekdays) <= 7 and weekdays <@ '{0,1,2,3,4,5,6}'::smallint[]);

-- Staff write rounds through column grants (20261203090000), so the new column needs its own.
grant insert (weekdays), update (weekdays) on hh69.rounds to authenticated;

create or replace function hh69.get_availability(p_cohort_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'server_now', now(),
    'cohort', jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'title', c.title, 'mode', c.mode,
      'open_at', c.open_at, 'close_at', c.close_at,
      'terms_version', c.terms_version, 'max_per_person', c.max_per_person,
      'session_count', c.session_count, 'skip_dates', c.skip_dates,
      'is_open', (c.mode = 'open' or (c.mode = 'auto'
                  and (c.open_at is null or now() >= c.open_at)
                  and (c.close_at is null or now() < c.close_at)))),
    'rounds', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'starts_at', r.starts_at, 'ends_at', r.ends_at, 'weekdays', r.weekdays,
               'coach', r.coach, 'location', r.location,
               'capacity', r.capacity, 'booked', r.booked, 'is_open', r.is_open)
             order by r.starts_at)
        from hh69.rounds r where r.cohort_id = c.id), '[]'::jsonb))
  from hh69.cohorts c
  where c.id = p_cohort_id and c.is_published;
$$;

revoke all on function hh69.get_availability(uuid) from public;
grant execute on function hh69.get_availability(uuid) to anon, authenticated, service_role;

create or replace function hh69.duplicate_cohort(
  p_cohort_id   uuid,
  p_title       text,
  p_slug        text,
  p_is_test     boolean,
  p_publish     boolean,
  p_copy_rounds boolean
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into hh69.cohorts (
    club_id, title, slug, mode, open_at, close_at, max_per_person, terms_md, must_scroll,
    member_lookup_url, member_lookup_label, require_nickname, require_member_no, require_line_id,
    require_roster, session_count, skip_dates, page_title, contact_text, is_published, is_test, created_by)
  select c.club_id, p_title, p_slug, c.mode, c.open_at, c.close_at, c.max_per_person, c.terms_md, c.must_scroll,
         c.member_lookup_url, c.member_lookup_label, c.require_nickname, c.require_member_no, c.require_line_id,
         c.require_roster, c.session_count, c.skip_dates, c.page_title, c.contact_text, p_publish, p_is_test,
         (select auth.uid())
    from hh69.cohorts c
   where c.id = p_cohort_id
  returning id into v_id;

  if v_id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  if p_copy_rounds then
    insert into hh69.rounds (cohort_id, starts_at, ends_at, weekdays, coach, location, capacity, is_open)
    select v_id, r.starts_at, r.ends_at, r.weekdays, r.coach, r.location, r.capacity, r.is_open
      from hh69.rounds r
     where r.cohort_id = p_cohort_id;
  end if;

  return v_id;
end $$;

revoke all on function hh69.duplicate_cohort(uuid, text, text, boolean, boolean, boolean) from public, anon;
grant execute on function hh69.duplicate_cohort(uuid, text, text, boolean, boolean, boolean) to authenticated;

insert into supabase_migrations.schema_migrations (version, name) values ('20261205090000', 'hh69_group_weekdays') on conflict (version) do nothing;

commit;
