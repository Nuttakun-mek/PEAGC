-- Knowing that a transfer really arrived, without a paid slip service.
--
--   payment_records.payer_name       the account name the payer typed next to the slip
--   bank_statement_imports / _lines  money received, read from the statement file the bank gives the
--                                    club; the page pairs each line with a slip and staff confirm
--
-- Only incoming lines are kept. Finance roles only: these rows hold other people's names. A line
-- that belongs to no payment is deleted after 90 days (purge_unmatched_bank_lines).

alter table public.payment_records add column if not exists payer_name text;
alter table public.payment_records drop constraint if exists payment_records_payer_name_check;
alter table public.payment_records add constraint payment_records_payer_name_check check (payer_name is null or char_length(payer_name) <= 160);

create table if not exists public.bank_statement_imports (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  file_name text check (file_name is null or char_length(file_name) <= 200),
  date_from date,
  date_to date,
  line_count integer not null default 0,   -- incoming lines in the file
  new_count integer not null default 0,    -- of those, not seen in an earlier file
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
create index if not exists bank_statement_imports_club_idx on public.bank_statement_imports (club_id, created_at desc);

create table if not exists public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  import_id uuid not null references public.bank_statement_imports(id) on delete cascade,
  booked_at timestamptz not null,
  has_time boolean not null default true,  -- false: the file gives only the date
  amount numeric(12,2) not null check (amount > 0),
  description text check (description is null or char_length(description) <= 500),
  counterparty text check (counterparty is null or char_length(counterparty) <= 200),
  reference text check (reference is null or char_length(reference) <= 100),
  -- the same line in a second file (overlapping dates) is not stored twice
  line_hash text not null check (char_length(line_hash) between 16 and 128),
  matched_payment_id uuid references public.payment_records(id) on delete set null,
  matched_by uuid references auth.users(id) on delete set null,
  matched_at timestamptz,
  created_at timestamptz not null default now(),
  unique (club_id, line_hash)
);
create index if not exists bank_statement_lines_open_idx on public.bank_statement_lines (club_id, amount, booked_at) where matched_payment_id is null;
create index if not exists bank_statement_lines_import_idx on public.bank_statement_lines (import_id);
-- one transfer pays for one thing
create unique index if not exists bank_statement_lines_payment_key on public.bank_statement_lines (matched_payment_id) where matched_payment_id is not null;

create or replace function public._is_finance_staff(p_club uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.club_id = p_club and ur.user_id = (select auth.uid()) and ur.role_key in ('platform_owner', 'club_admin', 'finance_officer')
  );
$$;
revoke all on function public._is_finance_staff(uuid) from public, anon;
grant execute on function public._is_finance_staff(uuid) to authenticated, service_role;

alter table public.bank_statement_imports enable row level security;
alter table public.bank_statement_lines enable row level security;
revoke all on public.bank_statement_imports, public.bank_statement_lines from anon, authenticated;
grant select, insert, update, delete on public.bank_statement_imports, public.bank_statement_lines to authenticated;
grant all on public.bank_statement_imports, public.bank_statement_lines to service_role;

drop policy if exists "bank_statement_imports_finance" on public.bank_statement_imports;
create policy "bank_statement_imports_finance" on public.bank_statement_imports for all to authenticated
  using (public._is_finance_staff(club_id)) with check (public._is_finance_staff(club_id));
drop policy if exists "bank_statement_lines_finance" on public.bank_statement_lines;
create policy "bank_statement_lines_finance" on public.bank_statement_lines for all to authenticated
  using (public._is_finance_staff(club_id)) with check (public._is_finance_staff(club_id));

-- A file with lines already used as proof of a payment cannot be taken back.
create or replace function public.bank_statement_import_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.clubs c where c.id = old.club_id)
     and exists (select 1 from public.bank_statement_lines l where l.import_id = old.id and l.matched_payment_id is not null) then
    raise exception 'IMPORT_IN_USE' using errcode = 'P0001';
  end if;
  return old;
end;
$$;
revoke all on function public.bank_statement_import_guard() from public, anon, authenticated;
drop trigger if exists bank_statement_import_guard on public.bank_statement_imports;
create trigger bank_statement_import_guard before delete on public.bank_statement_imports
  for each row execute function public.bank_statement_import_guard();

-- The line and the payment must be of the same club.
create or replace function public.bank_statement_line_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.matched_payment_id is null then
    new.matched_by := null;
    new.matched_at := null;
  elsif not exists (select 1 from public.payment_records p where p.id = new.matched_payment_id and p.club_id = new.club_id) then
    raise exception 'PAYMENT_MISMATCH' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.bank_statement_line_guard() from public, anon, authenticated;
drop trigger if exists bank_statement_line_guard on public.bank_statement_lines;
create trigger bank_statement_line_guard before insert or update of matched_payment_id on public.bank_statement_lines
  for each row execute function public.bank_statement_line_guard();

create or replace function public.purge_unmatched_bank_lines(p_days integer default 90)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  delete from public.bank_statement_lines where matched_payment_id is null and created_at < now() - make_interval(days => greatest(coalesce(p_days, 90), 1));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.purge_unmatched_bank_lines(integer) from public, anon, authenticated;
grant execute on function public.purge_unmatched_bank_lines(integer) to service_role;
