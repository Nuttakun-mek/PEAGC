-- Pair lessons: correctness when two staff act at the same moment.
--
-- 1. hh69.book_seat locked only the session row. Two bookings of the same learner into two
--    different sessions could both read the last credit and both succeed (remaining -1). It now
--    also locks the learner's application row, so the second call waits and then sees the first.
--    Lock order is always session, then application; no function takes them the other way round.
--
-- 2. One 'granted' event per lesson application. Generating the schedule and linking the
--    application to a member both grant it when no grant exists; at the same instant both could
--    insert one. The unique index makes the second insert fail instead (that action is retried),
--    so the entitlement history never counts the sessions twice.

create or replace function hh69.book_seat(target_session uuid, target_booking uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  sess record;
  learner record;
  taken integer;
  remaining integer;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  select s.*, c.title as cohort_title, c.session_count into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session for update of s;
  if sess.id is null then return 'not-found'; end if;
  if sess.status <> 'scheduled' then return 'not-active'; end if;
  if sess.starts_at <= now() then return 'started'; end if;
  -- Lock the learner too: two staff placing the same learner in two different sessions at once
  -- would otherwise both see the last credit and spend it twice.
  select * into learner from hh69.bookings where id = target_booking for update;
  if learner.id is null or learner.cohort_id <> sess.cohort_id then return 'other-cohort'; end if;
  if learner.cancelled_at is not null or learner.anonymized_at is not null then return 'not-active'; end if;
  if exists (select 1 from hh69.seats where session_id = target_session and booking_id = target_booking and status <> 'cancelled') then
    return 'already-in';
  end if;
  select count(*) into taken from hh69.seats where session_id = target_session and status <> 'cancelled';
  if taken >= sess.capacity then return 'full'; end if;
  select sess.session_count - count(*) into remaining from hh69.seats where booking_id = target_booking and status <> 'cancelled';
  if remaining <= 0 then return 'no-credit'; end if;
  if exists (
    select 1 from hh69.seats st join hh69.sessions s on s.id = st.session_id
    where st.booking_id = target_booking and st.status <> 'cancelled' and s.status = 'scheduled'
      and tstzrange(s.starts_at, s.ends_at) && tstzrange(sess.starts_at, sess.ends_at)
  ) then
    return 'overlap';
  end if;

  insert into hh69.seats (session_id, booking_id, source, created_by)
  values (target_session, target_booking, case when sess.kind = 'makeup' then 'makeup' else 'refill' end, (select auth.uid()));
  perform hh69.record_event(target_booking, 'booked', -1,
    case when sess.kind = 'makeup' then 'จองคาบสำรอง ' else 'เข้าเรียนแทนที่นั่งว่าง ' end
      || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI'), sess.cohort_title);
  return 'booked';
end;
$$;

create unique index if not exists lesson_entitlement_events_one_grant_per_application
  on public.lesson_entitlement_events (applicant_booking_id)
  where event_type = 'granted' and applicant_booking_id is not null;
