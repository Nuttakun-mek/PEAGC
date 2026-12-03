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
