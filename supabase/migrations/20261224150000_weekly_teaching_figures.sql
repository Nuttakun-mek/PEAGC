-- กราฟสำหรับกรรมการ: the last weeks of teaching, one row per Bangkok week (Monday first), for the
-- reports page. Read only; nothing is stored.
--   * classes / hours: project classes that were not cancelled and have ended, plus club rounds that
--     were not cancelled, drafts or archived and have ended (the same hours /coach counts);
--   * marked / came: project-class seats that were ticked (มา, สาย or ขาด) and those that came;
--   * ratings / avg_stars: the stars learners gave those classes.
-- Test projects are left out. Only staff who may see lessons (public._lesson_can_view) get rows.

create or replace function public.weekly_teaching_figures(target_club uuid, weeks integer default 12)
returns table (week_start date, classes integer, hours numeric, marked integer, came integer, ratings integer, avg_stars numeric)
language sql stable security definer set search_path = '' as $$
  with span as (
    select (date_trunc('week', (now() at time zone 'Asia/Bangkok')::date) - make_interval(weeks => least(greatest(coalesce(weeks, 12), 1), 52) - 1))::date as first_week,
           now() as now_at
  ),
  allowed as (select (select public._lesson_can_view(target_club)) as ok),
  classes as (
    select s.id, date_trunc('week', (s.starts_at at time zone 'Asia/Bangkok'))::date as week,
           extract(epoch from (s.ends_at - s.starts_at)) / 3600.0 as hours
      from hh69.sessions s
      join hh69.cohorts c on c.id = s.cohort_id, span
     where c.club_id = target_club and not c.is_test and s.status = 'scheduled'
       and s.ends_at <= span.now_at
       and (s.starts_at at time zone 'Asia/Bangkok')::date >= span.first_week
  ),
  rounds as (
    select date_trunc('week', l.lesson_date)::date as week,
           extract(epoch from (l.end_time - l.start_time)) / 3600.0 as hours
      from public.lesson_slots l, span
     where l.club_id = target_club and l.archived_at is null and l.status not in ('cancelled', 'draft', 'archived')
       and l.lesson_date >= span.first_week
       and ((l.lesson_date + l.end_time) at time zone 'Asia/Bangkok') <= span.now_at
  ),
  taught as (
    select week, count(*)::int as classes, sum(hours) as hours from (
      select week, hours from classes union all select week, hours from rounds
    ) t group by week
  ),
  seats as (
    select cl.week, count(*) filter (where st.status in ('attended', 'late', 'absent'))::int as marked,
           count(*) filter (where st.status in ('attended', 'late'))::int as came
      from classes cl join hh69.seats st on st.session_id = cl.id
     group by cl.week
  ),
  stars as (
    select cl.week, count(*)::int as ratings, avg(r.stars) as avg_stars
      from classes cl
      join hh69.class_ratings r on r.session_id = cl.id
      join hh69.seats st on st.id = r.seat_id and st.status in ('attended', 'late')
     group by cl.week
  )
  select w.week::date, coalesce(t.classes, 0), round(coalesce(t.hours, 0)::numeric, 2),
         coalesce(se.marked, 0), coalesce(se.came, 0), coalesce(sr.ratings, 0), round(sr.avg_stars::numeric, 2)
    from span, allowed,
         generate_series(span.first_week, (date_trunc('week', (now() at time zone 'Asia/Bangkok')::date))::date, interval '1 week') as w(week)
    left join taught t on t.week = w.week::date
    left join seats se on se.week = w.week::date
    left join stars sr on sr.week = w.week::date
   where allowed.ok
   order by 1;
$$;

revoke all on function public.weekly_teaching_figures(uuid, integer) from public, anon;
grant execute on function public.weekly_teaching_figures(uuid, integer) to authenticated, service_role;
