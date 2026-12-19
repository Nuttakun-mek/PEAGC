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
