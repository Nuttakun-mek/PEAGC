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
