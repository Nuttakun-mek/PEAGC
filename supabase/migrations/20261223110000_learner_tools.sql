-- Learner tools:
--   8. a secret calendar link per member: a feed (.ics) of their project classes and booked club rounds,
--      read without a login through calendar_feed(token) only;
--   9. the member's own course figures (progress, and the summary once the course is over);
--  10. 1–5 stars and a short comment for a class the learner came to, within 7 days after it; staff
--      see averages and comments without names.
-- Safe with the code before it: only adds tables and functions. Apply before deploying the code that uses it.

-- ---------- 8. calendar link ----------
create table if not exists public.member_calendar_tokens (
  member_id uuid primary key references public.members(id) on delete cascade,
  -- 64 hex characters (two random UUIDs, 244 random bits); a new one replaces the old one
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
comment on table public.member_calendar_tokens is 'secret calendar link of a member (/api/calendar/feed/<token>); read only through calendar_feed()';
alter table public.member_calendar_tokens enable row level security;
revoke all on public.member_calendar_tokens from public, anon, authenticated;
grant all on public.member_calendar_tokens to service_role;

-- The signed-in member's link, or null when they have not made one.
create or replace function public.my_calendar_token()
returns text
language sql stable security definer set search_path = '' as $$
  select t.token
    from public.members m
    join public.member_calendar_tokens t on t.member_id = m.id
   where m.user_id = (select auth.uid()) and m.archived_at is null and m.status = 'active'
   order by m.created_at
   limit 1;
$$;

-- A new link for the signed-in member; the old one stops working at once. Null for someone who is not an active member.
create or replace function public.new_calendar_token()
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid;
  fresh text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  select m.id into me
    from public.members m
   where m.user_id = (select auth.uid()) and m.archived_at is null and m.status = 'active'
   order by m.created_at
   limit 1;
  if me is null then return null; end if;
  insert into public.member_calendar_tokens (member_id, token) values (me, fresh)
  on conflict (member_id) do update set token = excluded.token, created_at = now();
  return fresh;
end;
$$;

-- What the calendar link shows: the member's project classes and club rounds that start from 30 days ago
-- on. Null when the link is unknown (or replaced) or the member is no longer active. Called without a
-- login, so it takes nothing but the token and returns only that member's classes.
-- One entry per class: a live seat wins over seats given up for it; a seat given up (or a class
-- cancelled) stays in the feed as cancelled, so phones take it off.
create or replace function public.calendar_feed(feed_token text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  owner_id uuid;
  entries jsonb;
begin
  if feed_token is null or feed_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select m.id into owner_id
    from public.member_calendar_tokens t
    join public.members m on m.id = t.member_id
   where t.token = feed_token and m.archived_at is null and m.status = 'active';
  if owner_id is null then return null; end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.starts_at, x.uid), '[]'::jsonb) into entries
    from (
      (select distinct on (st.session_id)
              'project-seat-' || st.id as uid, 'project' as source, c.title, null::text as program,
              s.kind as class_kind, s.session_index::int as class_no, s.is_extra as extra,
              s.starts_at, s.ends_at, coalesce(s.coach_name, r.coach) as coach, coalesce(s.location, r.location) as place,
              case when st.status = 'cancelled' or s.status = 'cancelled' or b.cancelled_at is not null then 'cancelled'
                   else 'confirmed' end as state
         from public.lesson_applicant_links l
         join hh69.bookings b on b.id = l.booking_id and b.anonymized_at is null
         join hh69.cohorts c on c.id = b.cohort_id
         join hh69.rounds r on r.id = b.round_id
         join hh69.seats st on st.booking_id = b.id
         join hh69.sessions s on s.id = st.session_id
        where l.member_id = owner_id and l.status = 'linked'
          and s.starts_at >= now() - interval '30 days' and s.starts_at < now() + interval '400 days'
        order by st.session_id, (st.status <> 'cancelled' and s.status <> 'cancelled') desc, st.updated_at desc
        limit 400)
      union all
      (select distinct on (lb.slot_id)
              'club-lesson-' || lb.id, 'club', ls.title, p.name,
              null, null, false,
              (ls.lesson_date + ls.start_time) at time zone 'Asia/Bangkok', (ls.lesson_date + ls.end_time) at time zone 'Asia/Bangkok',
              coalesce(ls.coach_name, lc.full_name, p.coach_name), coalesce(v.name, ls.venue),
              case when lb.status in ('cancelled', 'late_cancelled', 'closed') or ls.status = 'cancelled' or ls.archived_at is not null then 'cancelled'
                   when lb.status in ('waitlist', 'offered') then 'tentative'
                   else 'confirmed' end
         from public.lesson_bookings lb
         join public.lesson_slots ls on ls.id = lb.slot_id
         left join public.lesson_programs p on p.id = ls.program_id
         left join public.lesson_coaches lc on lc.id = ls.coach_id
         left join public.lesson_venues v on v.id = ls.venue_id
        where lb.member_id = owner_id
          and ls.lesson_date >= (now() at time zone 'Asia/Bangkok')::date - 30
          and ls.lesson_date < (now() at time zone 'Asia/Bangkok')::date + 400
        order by lb.slot_id, (lb.status not in ('cancelled', 'late_cancelled', 'closed')) desc, lb.updated_at desc
        limit 400)
    ) x;
  return jsonb_build_object('items', entries);
end;
$$;

revoke all on function public.my_calendar_token(), public.new_calendar_token(), public.calendar_feed(text) from public, anon, authenticated;
grant execute on function public.my_calendar_token(), public.new_calendar_token() to authenticated;
-- The calendar app asks without a login: this is the one function anon may call.
grant execute on function public.calendar_feed(text) to anon, authenticated, service_role;

-- ---------- 9. the member's course figures ----------
-- hh69.booking_credits for the signed-in member's own linked applications, with the dates of the first
-- and last class held and the member's name (for the certificate).
create or replace function public.my_course_progress()
returns table (
  booking_id uuid, required integer, attended integer, late integer, absent integer, upcoming integer, awaiting_check_in integer,
  remaining integer, makeup_granted integer, cancelled_late integer, first_at timestamptz, last_at timestamptz, learner_name text
)
language sql stable security definer set search_path = '' as $$
  select bc.booking_id, bc.required::int, bc.attended::int, bc.late::int, bc.absent::int, bc.upcoming::int, bc.awaiting_check_in::int,
         bc.remaining::int, bc.makeup_granted::int, bc.cancelled_late::int, d.first_at, d.last_at, m.full_name
    from public.members m
    join public.lesson_applicant_links l on l.member_id = m.id and l.status = 'linked'
    join hh69.booking_credits bc on bc.booking_id = l.booking_id
    cross join lateral (
      select min(s.starts_at) as first_at, max(s.ends_at) as last_at
        from hh69.seats st join hh69.sessions s on s.id = st.session_id
       where st.booking_id = l.booking_id and st.status in ('attended', 'late', 'absent')) d
   where m.user_id = (select auth.uid()) and m.archived_at is null and m.status = 'active';
$$;
revoke all on function public.my_course_progress() from public, anon, authenticated;
grant execute on function public.my_course_progress() to authenticated;

-- ---------- 10. rating a class ----------
create table if not exists hh69.class_ratings (
  seat_id uuid primary key references hh69.seats(id) on delete cascade,
  booking_id uuid not null references hh69.bookings(id) on delete cascade,
  session_id uuid not null references hh69.sessions(id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  comment text check (comment is null or char_length(comment) between 1 and 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table hh69.class_ratings is 'stars and a comment a learner gave a class they came to; staff read them without names (class_rating_figures, class_rating_comments)';
create index if not exists class_ratings_session on hh69.class_ratings (session_id);
create index if not exists class_ratings_booking on hh69.class_ratings (booking_id);
alter table hh69.class_ratings enable row level security;
revoke all on hh69.class_ratings from public, anon, authenticated;
grant all on hh69.class_ratings to service_role;

-- The learner rates their own seat once it ended, if they came (on time or late), up to 7 days after;
-- rating again in those days changes it. An empty comment leaves none.
create or replace function public.rate_class(target_seat uuid, given_stars integer, given_comment text default null)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  seat record;
  words text := nullif(btrim(coalesce(given_comment, '')), '');
begin
  if given_stars is null or given_stars < 1 or given_stars > 5 then return 'bad-stars'; end if;
  if char_length(coalesce(words, '')) > 300 then return 'comment-too-long'; end if;
  select st.id, st.booking_id, st.session_id, st.status as seat_status, s.status as class_status, s.ends_at, b.cancelled_at, b.anonymized_at into seat
    from hh69.seats st join hh69.sessions s on s.id = st.session_id join hh69.bookings b on b.id = st.booking_id
   where st.id = target_seat;
  if seat.id is null then return 'not-found'; end if;
  -- someone else's seat looks the same as no seat
  if not exists (
    select 1 from public.members m join public.lesson_applicant_links l on l.member_id = m.id and l.status = 'linked'
     where l.booking_id = seat.booking_id and m.user_id = (select auth.uid()) and m.archived_at is null and m.status = 'active'
  ) then return 'not-found'; end if;
  if seat.cancelled_at is not null or seat.anonymized_at is not null or seat.class_status <> 'scheduled'
     or seat.seat_status not in ('attended', 'late') then return 'not-rateable'; end if;
  if now() < seat.ends_at then return 'too-early'; end if;
  if now() > seat.ends_at + interval '7 days' then return 'too-late'; end if;
  insert into hh69.class_ratings (seat_id, booking_id, session_id, stars, comment)
  values (seat.id, seat.booking_id, seat.session_id, given_stars, words)
  on conflict (seat_id) do update set stars = excluded.stars, comment = excluded.comment, updated_at = now();
  return 'rated';
end;
$$;

-- The signed-in member's own ratings.
create or replace function public.my_class_ratings()
returns table (seat_id uuid, stars integer, comment text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.seat_id, r.stars::int, r.comment, r.updated_at
    from public.members m
    join public.lesson_applicant_links l on l.member_id = m.id and l.status = 'linked'
    join hh69.class_ratings r on r.booking_id = l.booking_id
   where m.user_id = (select auth.uid()) and m.archived_at is null and m.status = 'active';
$$;

-- For staff of the club (not instructors): average stars and how many, per instructor and per project,
-- of classes starting in [from_at, to_at) (either may be null). Only seats still marked as come count.
create or replace function public.class_rating_figures(target_club uuid, from_at timestamptz default null, to_at timestamptz default null)
returns table (scope text, label text, ratings integer, average numeric)
language sql stable security definer set search_path = '' as $$
  with rated as (
    select r.stars, c.title, coalesce(lc.full_name, s.coach_name, ro.coach, 'ไม่ระบุผู้สอน') as coach
      from hh69.class_ratings r
      join hh69.seats st on st.id = r.seat_id and st.status in ('attended', 'late')
      join hh69.sessions s on s.id = r.session_id
      join hh69.cohorts c on c.id = s.cohort_id
      left join hh69.rounds ro on ro.id = s.round_id
      left join public.lesson_coaches lc on lc.id = s.coach_id
     where c.club_id = target_club and not c.is_test
       and (from_at is null or s.starts_at >= from_at) and (to_at is null or s.starts_at < to_at)
       and (select public._lesson_can_view(target_club))
  )
  select 'coach', coach, count(*)::int, round(avg(stars), 2) from rated group by coach
  union all
  select 'project', title, count(*)::int, round(avg(stars), 2) from rated group by title
  order by 1, 2;
$$;

-- For staff of the club: the latest comments, without who wrote them.
create or replace function public.class_rating_comments(target_club uuid, from_at timestamptz default null, to_at timestamptz default null, max_rows integer default 20)
returns table (project text, coach text, class_day date, stars integer, comment text)
language sql stable security definer set search_path = '' as $$
  select c.title, coalesce(lc.full_name, s.coach_name, ro.coach, 'ไม่ระบุผู้สอน'), (s.starts_at at time zone 'Asia/Bangkok')::date, r.stars::int, r.comment
    from hh69.class_ratings r
    join hh69.seats st on st.id = r.seat_id and st.status in ('attended', 'late')
    join hh69.sessions s on s.id = r.session_id
    join hh69.cohorts c on c.id = s.cohort_id
    left join hh69.rounds ro on ro.id = s.round_id
    left join public.lesson_coaches lc on lc.id = s.coach_id
   where c.club_id = target_club and not c.is_test and r.comment is not null
     and (from_at is null or s.starts_at >= from_at) and (to_at is null or s.starts_at < to_at)
     and (select public._lesson_can_view(target_club))
   order by r.updated_at desc
   limit least(greatest(coalesce(max_rows, 20), 1), 100);
$$;

-- A learner whose application is anonymised leaves no words behind; the stars stay in the figures.
create or replace function hh69.on_booking_anonymized_ratings()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update hh69.class_ratings set comment = null, updated_at = now() where booking_id = new.id and comment is not null;
  return null;
end;
$$;
drop trigger if exists bookings_drop_rating_comments on hh69.bookings;
create trigger bookings_drop_rating_comments after update of anonymized_at on hh69.bookings
  for each row when (new.anonymized_at is not null and old.anonymized_at is null) execute function hh69.on_booking_anonymized_ratings();

revoke all on function hh69.on_booking_anonymized_ratings() from public, anon, authenticated;
revoke all on function public.rate_class(uuid, integer, text), public.my_class_ratings(),
  public.class_rating_figures(uuid, timestamptz, timestamptz), public.class_rating_comments(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.rate_class(uuid, integer, text), public.my_class_ratings(),
  public.class_rating_figures(uuid, timestamptz, timestamptz), public.class_rating_comments(uuid, timestamptz, timestamptz, integer) to authenticated;
grant execute on function public.class_rating_figures(uuid, timestamptz, timestamptz), public.class_rating_comments(uuid, timestamptz, timestamptz, integer) to service_role;
