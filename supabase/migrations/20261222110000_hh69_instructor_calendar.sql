-- The instructor's calendar and the class number next to each learner's name (read only: two
-- functions, no table changes). Needs 20261222090000 (hh69.moves).

-- Who is in these classes and, for each of them, which class of the course it is.
-- lesson_no counts the classes the learner has had or still has, by time: extra classes, cancelled
-- ones and absences with a make-up do not count, so two learners in one class may differ.
-- Staff and the class's own instructor also get the phone number, membership and classes left to
-- place; other instructors of the club only the name and the number, as in public.project_day.
create or replace function hh69.class_learners(session_ids uuid[])
returns table (
  session_id uuid, seat_id uuid, seat_status text, lesson_no integer, session_count integer,
  first_name text, last_name text, nickname text, phone text, is_member boolean, remaining integer
)
language sql stable security definer set search_path = '' as $$
  with caller as (
    select (select hh69.is_admin()) as staff,
           (select coalesce(array_agg(lc.club_id), '{}') from public.lesson_coaches lc where lc.user_id = (select auth.uid()) and lc.status = 'active') as clubs
  ), wanted as (
    select s.id, c.session_count, caller.staff or hh69.is_session_coach(s.id) as whole
      from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id cross join caller
     where s.id = any (session_ids) and (caller.staff or (c.club_id = any (caller.clubs) and (not c.is_test or hh69.is_session_coach(s.id))))
  ), here as (
    select st.id, st.session_id, st.booking_id, st.status, w.session_count, w.whole
      from wanted w join hh69.seats st on st.session_id = w.id and st.status <> 'cancelled'
  ), numbered as (
    select st.id, row_number() over (partition by st.booking_id order by s.starts_at, st.id)::int as no
      from hh69.seats st join hh69.sessions s on s.id = st.session_id
     where st.booking_id in (select h.booking_id from here h)
       and st.status <> 'cancelled' and st.makeup_granted_at is null and not s.is_extra
  )
  select h.session_id, h.id, h.status, n.no, h.session_count::int, b.first_name, b.last_name, b.nickname,
         case when h.whole then b.phone end,
         case when h.whole then exists (
           select 1 from public.lesson_applicant_links l join public.members m on m.id = l.member_id
            where l.booking_id = b.id and l.status = 'linked' and m.status = 'active' and m.archived_at is null) end,
         case when h.whole then greatest(h.session_count - hh69.seats_used(b.id), 0)::int end
    from here h
    join hh69.bookings b on b.id = h.booking_id
    left join numbered n on n.id = h.id
   order by b.first_name, b.last_name;
$$;

-- Learners who came into or left this instructor's classes (hh69.moves), newest first.
-- joined / left_from name only this instructor's own side of the move.
create or replace function hh69.coach_changes(target_coach uuid default null, since timestamptz default now() - interval '14 days')
returns table (id bigint, at timestamptz, kind text, learner text, left_from text, joined text)
language sql stable security definer set search_path = '' as $$
  with me as (
    select lc.id from public.lesson_coaches lc
     where (target_coach is null and lc.user_id = (select auth.uid()) and lc.status = 'active')
        or (lc.id = target_coach and ((select hh69.is_admin()) or lc.user_id = (select auth.uid())))
  ), told as (
    select m.id, m.created_at, m.kind, m.booking_id,
           case when m.kind = 'group'
                then case when exists (select 1 from hh69.sessions s join me on me.id = s.coach_id where s.round_id = m.from_round) then 'กลุ่ม ' || hh69._round_name(m.from_round) end
                else (select 'คาบ ' || hh69._when(s.starts_at) from hh69.sessions s join me on me.id = s.coach_id where s.id = m.from_session) end as left_from,
           case when m.kind = 'group'
                then case when exists (select 1 from hh69.sessions s join me on me.id = s.coach_id where s.round_id = m.to_round) then 'กลุ่ม ' || hh69._round_name(m.to_round) end
                else (select 'คาบ ' || hh69._when(s.starts_at) from hh69.sessions s join me on me.id = s.coach_id where s.id = m.to_session) end as joined
      from hh69.moves m
     where m.created_at >= since and exists (select 1 from me)
  )
  select t.id, t.created_at, t.kind, hh69._learner(t.booking_id), t.left_from, t.joined
    from told t join hh69.bookings b on b.id = t.booking_id
   where (t.left_from is not null or t.joined is not null) and b.anonymized_at is null
   order by t.created_at desc, t.id desc
   limit 30;
$$;

revoke all on function hh69.class_learners(uuid[]), hh69.coach_changes(uuid, timestamptz) from public, anon;
grant execute on function hh69.class_learners(uuid[]), hh69.coach_changes(uuid, timestamptz) to authenticated;
