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
