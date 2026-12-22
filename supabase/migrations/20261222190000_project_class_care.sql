-- Looking after project classes (hh69):
--   1. learners hear at once when a class is cancelled, and at 18:00 the day before each class;
--   2. an instructor asks for leave or a stand-in for one project class, with the requests the club's
--      own rounds already use (lesson_coach_requests, 20261126090000), and staff put someone else on it;
--   3. a note per learner and class, shown to the learner only when the instructor says so;
--   4. figures of the classes without names, for the overview and the reports.
-- Safe with the code before it: only adds columns and functions, or replaces a function with the same
-- arguments. Apply before deploying the code that uses it.

-- ---------- 1. cancelled classes and reminders ----------
alter table hh69.seats add column if not exists reminded_at timestamptz;
comment on column hh69.seats.reminded_at is 'the day-before reminder went out for this seat';

-- To an instructor, on their member page. Someone without a member record hears nothing.
create or replace function hh69._tell_coach(target_coach uuid, heading text, message text, link text, cause text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body, status, metadata, created_by)
  select lc.club_id, m.id, 'system', 'lesson_update', heading, message, 'queued',
         jsonb_build_object('coach_id', lc.id, 'link', link, 'trigger', cause), (select auth.uid())
    from public.lesson_coaches lc
    join public.members m on m.club_id = lc.club_id and m.archived_at is null and (m.id = lc.member_id or (lc.member_id is null and m.user_id = lc.user_id))
   where lc.id = target_coach and lc.archived_at is null
   limit 1;
exception when others then
  raise warning 'hh69 notice for instructor %: %', target_coach, sqlerrm;
end;
$$;

-- As 20261222090000, and it tells the learners and the instructor (not about a class already past).
create or replace function hh69.cancel_session(target_session uuid, why text default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  sess record;
  seat record;
  n integer := 0;
begin
  if not hh69.is_admin() then raise exception 'FORBIDDEN' using errcode = 'P0001'; end if;
  perform hh69._lock_places();
  select s.*, c.title as cohort_title into sess from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session for update of s;
  if sess.id is null or sess.status <> 'scheduled' then return 0; end if;
  update hh69.sessions set status = 'cancelled', cancel_reason = left(why, 300), updated_at = now() where id = target_session;
  for seat in select * from hh69.seats where session_id = target_session and status = 'booked' loop
    update hh69.seats set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), note = 'คาบถูกยกเลิก', updated_at = now() where id = seat.id;
    perform hh69.record_event(seat.booking_id, 'session_cancelled_credit_returned', case when sess.is_extra then 0 else 1 end,
      'คาบ ' || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI') || ' ถูกยกเลิก' || coalesce(': ' || why, ''), sess.cohort_title);
    if sess.starts_at > now() then
      perform hh69._tell(seat.booking_id, 'ยกเลิกคาบเรียน', 'คาบ ' || hh69._when(sess.starts_at) || ' ถูกยกเลิก'
        || coalesce(': ' || nullif(btrim(why), ''), '') || case when sess.is_extra then '' else ' คุณได้สิทธิ์เรียนคืน 1 ครั้ง' end, 'hh69.class_cancelled');
    end if;
    n := n + 1;
  end loop;
  -- The class never ran: those who cancelled too late get their credit back as well.
  for seat in select * from hh69.seats where session_id = target_session and credit_kept loop
    update hh69.seats set credit_kept = false, updated_at = now() where id = seat.id;
    perform hh69.record_event(seat.booking_id, 'session_cancelled_credit_returned', 1,
      'คาบ ' || to_char(sess.starts_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI') || ' ถูกยกเลิก คืนสิทธิ์ที่ยกเลิกช้า', sess.cohort_title);
  end loop;
  -- The instructor hears it too; what they asked for this class is settled with it.
  if sess.starts_at > now() then
    perform hh69._tell_coach(sess.coach_id, 'ยกเลิกคาบสอน: ' || sess.cohort_title, 'คาบ ' || hh69._when(sess.starts_at) || ' ถูกยกเลิก' || coalesce(': ' || nullif(btrim(why), ''), ''), '/coach', 'hh69.class_cancelled');
  end if;
  update public.lesson_coach_requests set status = 'approved', decided_by = (select auth.uid()), decided_at = now() where session_id = target_session and status = 'pending';
  return n;
end;
$$;

-- Tomorrow's classes, once per seat. Run by /api/cron/lessons at 18:00 Bangkok.
create or replace function hh69.queue_class_reminders()
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  tomorrow date := (now() at time zone 'Asia/Bangkok')::date + 1;
  n integer;
begin
  with due as materialized (
    select st.id, c.club_id, c.title, m.id as member_id, b.id as booking_id, s.id as session_id, s.starts_at, s.ends_at,
           coalesce(s.coach_name, r.coach) as coach, coalesce(s.location, r.location) as place
      from hh69.sessions s
      join hh69.cohorts c on c.id = s.cohort_id and c.club_id is not null and not c.is_test
      left join hh69.rounds r on r.id = s.round_id
      join hh69.seats st on st.session_id = s.id and st.status = 'booked' and st.reminded_at is null
      join hh69.bookings b on b.id = st.booking_id and b.cancelled_at is null and b.anonymized_at is null
      join public.lesson_applicant_links l on l.booking_id = b.id and l.status = 'linked'
      join public.members m on m.id = l.member_id and m.archived_at is null and m.status = 'active' and m.user_id is not null
     where s.status = 'scheduled' and s.starts_at > now() and (s.starts_at at time zone 'Asia/Bangkok')::date = tomorrow
       for update of st skip locked
  ), told as (
    insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body, status, metadata)
    select d.club_id, d.member_id, 'system', 'lesson_reminder', 'พรุ่งนี้มีเรียน: ' || d.title,
           hh69._when(d.starts_at) || coalesce(' ที่ ' || nullif(btrim(d.place), ''), '') || coalesce(' ผู้สอน ' || nullif(btrim(d.coach), ''), ''),
           'queued', jsonb_build_object('booking_id', d.booking_id, 'session_id', d.session_id, 'link', '/member#project-lessons', 'trigger', 'hh69.reminder')
      from due d
  )
  update hh69.seats st set reminded_at = now() from due d where st.id = d.id;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function hh69._tell_coach(uuid, text, text, text, text), hh69.queue_class_reminders() from public, anon, authenticated;
grant execute on function hh69.queue_class_reminders() to service_role;

-- ---------- 2. leave and stand-ins for a project class ----------
-- An instructor chosen for this class alone: changes of the group or its schedule leave them in place.
alter table hh69.sessions add column if not exists has_stand_in boolean not null default false;
comment on column hh69.sessions.has_stand_in is 'the instructor was set for this class alone (stand-in, or nobody yet after a leave)';

alter table public.lesson_coach_requests alter column slot_id drop not null;
alter table public.lesson_coach_requests add column if not exists session_id uuid references hh69.sessions(id) on delete cascade;
alter table public.lesson_coach_requests drop constraint if exists lesson_coach_requests_one_target;
alter table public.lesson_coach_requests add constraint lesson_coach_requests_one_target check (num_nonnulls(slot_id, session_id) = 1);
create unique index if not exists lesson_coach_requests_one_pending_class on public.lesson_coach_requests (session_id) where status = 'pending';
create index if not exists lesson_coach_requests_session_idx on public.lesson_coach_requests (session_id, created_at desc) where session_id is not null;

-- What else this instructor teaches at that time, or null.
create or replace function hh69._coach_busy(target_coach uuid, from_at timestamptz, to_at timestamptz, except_session uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select x.what from (
    select c.title || ' ' || hh69._when(s.starts_at) as what, s.starts_at as at
      from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id
     where s.coach_id = target_coach and s.id <> except_session and s.status = 'scheduled' and s.starts_at < to_at and from_at < s.ends_at
    union all
    select l.title || ' ' || to_char(l.start_time, 'HH24:MI'), (l.lesson_date + l.start_time) at time zone 'Asia/Bangkok'
      from public.lesson_slots l
     where l.coach_id = target_coach and l.archived_at is null and l.status not in ('cancelled', 'draft')
       and (l.lesson_date + l.start_time) at time zone 'Asia/Bangkok' < to_at and from_at < (l.lesson_date + l.end_time) at time zone 'Asia/Bangkok'
  ) x order by x.at limit 1;
$$;

-- Puts an instructor on one class, or nobody (null), and tells the learners and the new instructor.
create or replace function hh69._put_coach(target_session uuid, target_coach uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  sess record;
  seat record;
  label text;
begin
  select coalesce(nullif(btrim(nickname), ''), full_name) into label from public.lesson_coaches where id = target_coach;
  update hh69.sessions set coach_id = target_coach, coach_name = coalesce(label, 'รอผู้สอนแทน'), updated_at = now(),
         -- back to the group's own instructor: the class follows its group again
         has_stand_in = target_coach is null or target_coach is distinct from (select r.coach_id from hh69.rounds r where r.id = round_id)
   where id = target_session returning * into sess;
  if target_coach is null then return; end if;
  for seat in select booking_id from hh69.seats where session_id = target_session and status = 'booked' loop
    perform hh69._tell(seat.booking_id, 'เปลี่ยนผู้สอน', 'คาบ ' || hh69._when(sess.starts_at) || ' ผู้สอนเปลี่ยนเป็น ' || label || ' วันเวลาและสถานที่เหมือนเดิม', 'hh69.coach_changed');
  end loop;
  perform hh69._tell_coach(target_coach, 'คุณได้รับคาบสอนแทน',
    (select c.title from hh69.cohorts c where c.id = sess.cohort_id) || ' ' || hh69._when(sess.starts_at)
      || coalesce(' ที่ ' || nullif(btrim(coalesce(sess.location, (select r.location from hh69.rounds r where r.id = sess.round_id))), ''), ''),
    '/coach', 'hh69.coach_added');
end;
$$;

-- The class's own instructor asks: 'leave' (reason needed) or 'swap' (who stands in). Same errors as
-- request_lesson_coach_change.
create or replace function public.request_class_coach_change(p_session_id uuid, p_kind text, p_target_coach_id uuid default null, p_reason text default null)
returns json
language plpgsql security definer set search_path = '' as $$
declare
  sess record;
  target record;
  asked_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  asked uuid;
  who text;
begin
  select s.id, s.coach_id, s.status, s.starts_at, s.cohort_id, c.club_id, c.title, c.is_test into sess
    from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = p_session_id for update of s;
  if sess.id is null then raise exception 'NO_SESSION'; end if;
  if not hh69.is_session_coach(sess.id) then raise exception 'FORBIDDEN'; end if;
  if sess.status <> 'scheduled' then raise exception 'SESSION_CLOSED'; end if;
  if sess.starts_at <= now() then raise exception 'STARTED'; end if;
  if p_kind is null or p_kind not in ('leave', 'swap') then raise exception 'INVALID_KIND'; end if;
  if char_length(asked_reason) > 500 then raise exception 'TEXT_TOO_LONG'; end if;
  if p_kind = 'leave' and asked_reason is null then raise exception 'NOTE_REQUIRED'; end if;
  select lc.club_id, coalesce(nullif(btrim(lc.nickname), ''), lc.full_name) as label into target from public.lesson_coaches lc where lc.id = sess.coach_id;
  sess.club_id := coalesce(sess.club_id, target.club_id);
  who := target.label;
  if p_kind = 'swap' then
    if p_target_coach_id is null then raise exception 'COACH_REQUIRED'; end if;
    if p_target_coach_id = sess.coach_id then raise exception 'SAME_COACH'; end if;
    if not exists (select 1 from public.lesson_coaches where id = p_target_coach_id and club_id = sess.club_id and archived_at is null and status = 'active') then
      raise exception 'NO_COACH';
    end if;
  end if;
  if exists (select 1 from public.lesson_coach_requests where session_id = sess.id and status = 'pending') then raise exception 'REQUEST_PENDING'; end if;

  insert into public.lesson_coach_requests (club_id, session_id, coach_id, kind, target_coach_id, reason, created_by)
  values (sess.club_id, sess.id, sess.coach_id, p_kind, case when p_kind = 'swap' then p_target_coach_id end, asked_reason, (select auth.uid()))
  returning id into asked;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (sess.club_id, (select auth.uid()), 'lesson_coach_request.created', 'lesson_coach_requests', asked,
    jsonb_build_object('kind', p_kind, 'session_id', sess.id, 'coach_id', sess.coach_id, 'target_coach_id', case when p_kind = 'swap' then p_target_coach_id end, 'reason', asked_reason),
    jsonb_build_object('source', 'rpc.request_class_coach_change'));
  -- Staff hear about it on their own member page as well as on the overview.
  begin
    if not sess.is_test then
      insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body, status, metadata, created_by)
      select distinct on (m.id) sess.club_id, m.id, 'system', 'lesson_update',
             case p_kind when 'leave' then 'ผู้สอนขอลา: ' else 'ผู้สอนขอให้คนอื่นสอนแทน: ' end || sess.title,
             who || ' คาบ ' || hh69._when(sess.starts_at) || coalesce(' เหตุผล: ' || asked_reason, ''), 'queued',
             jsonb_build_object('request_id', asked, 'link', '/admin/lessons#coach-requests', 'trigger', 'hh69.coach_request'), (select auth.uid())
        from public.user_roles ur
        join public.members m on m.user_id = ur.user_id and m.club_id = ur.club_id and m.archived_at is null
       where ur.club_id = sess.club_id and ur.role_key in ('platform_owner', 'club_admin', 'committee');
    end if;
  exception when others then
    raise warning 'hh69 staff notice for request %: %', asked, sqlerrm;
  end;
  return json_build_object('request_id', asked, 'status', 'pending', 'kind', p_kind, 'session_id', sess.id);
end;
$$;

-- Approving a request for a project class; called by decide_lesson_coach_request, which has checked the
-- caller and locked the request.
create or replace function hh69._approve_class_request(target_request uuid, answer_note text, chosen uuid)
returns json
language plpgsql security definer set search_path = '' as $$
declare
  req record;
  sess record;
  new_coach uuid;
  busy text;
  people integer := 0;
begin
  select * into req from public.lesson_coach_requests where id = target_request;
  select * into sess from hh69.sessions where id = req.session_id for update;
  if sess.id is null or sess.status <> 'scheduled' then raise exception 'SESSION_CLOSED'; end if;
  if sess.starts_at <= now() then raise exception 'STARTED'; end if;
  if sess.coach_id is distinct from req.coach_id then raise exception 'SLOT_CHANGED'; end if;
  new_coach := case when req.kind = 'swap' then coalesce(chosen, req.target_coach_id) else chosen end;
  if req.kind = 'swap' and new_coach is null then raise exception 'COACH_REQUIRED'; end if;
  if new_coach is not null then
    if new_coach = req.coach_id then raise exception 'SAME_COACH'; end if;
    if not exists (select 1 from public.lesson_coaches where id = new_coach and club_id = req.club_id and archived_at is null and status = 'active') then
      raise exception 'NO_COACH';
    end if;
    busy := hh69._coach_busy(new_coach, sess.starts_at, sess.ends_at, sess.id);
    if busy is not null then raise exception 'COACH_BUSY' using detail = busy; end if;
    select count(*) into people from hh69.seats where session_id = sess.id and status = 'booked';
  end if;
  perform hh69._put_coach(sess.id, new_coach);
  update public.lesson_coach_requests
     set status = 'approved', new_coach_id = new_coach, decided_by = (select auth.uid()), decided_at = now(), decision_note = answer_note
   where id = req.id;
  perform hh69._tell_coach(req.coach_id, 'อนุมัติคำขอแล้ว',
    'คาบ ' || hh69._when(sess.starts_at) || coalesce(' มีคนสอนแทนแล้ว: ' || (select coalesce(nullif(btrim(nickname), ''), full_name) from public.lesson_coaches where id = new_coach), ' คุณไม่ต้องสอนคาบนี้')
      || coalesce(' หมายเหตุ: ' || answer_note, ''), '/coach#requests', 'hh69.coach_request_decided');
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (req.club_id, (select auth.uid()), 'lesson_coach_request.approved', 'lesson_coach_requests', req.id,
    jsonb_build_object('status', 'pending', 'coach_id', sess.coach_id, 'coach_name', sess.coach_name),
    jsonb_build_object('status', 'approved', 'coach_id', new_coach, 'decision_note', answer_note),
    jsonb_build_object('source', 'rpc.decide_lesson_coach_request', 'session_id', sess.id, 'kind', req.kind, 'needs_coach', new_coach is null, 'members_notified', people));
  return json_build_object('request_id', req.id, 'status', 'approved', 'session_id', sess.id, 'coach_id', new_coach, 'needs_coach', new_coach is null, 'notified', people);
end;
$$;

-- As 20261126090000; a request for a project class goes its own way once approved.
create or replace function public.decide_lesson_coach_request(
  p_request_id uuid,
  p_approve boolean,
  p_note text default null,
  p_coach_id uuid default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.lesson_coach_requests;
  v_slot public.lesson_slots;
  v_coach public.lesson_coaches;
  v_busy public.lesson_slots;
  v_new uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_notified integer := 0;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN';
  end if;
  select * into v_request from public.lesson_coach_requests where id = p_request_id for update;
  if v_request.id is null then
    raise exception 'NO_REQUEST';
  end if;
  if not public._lesson_is_staff(v_request.club_id) then
    raise exception 'FORBIDDEN';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'NOT_PENDING';
  end if;
  if p_approve is null then
    raise exception 'INVALID_DECISION';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'TEXT_TOO_LONG';
  end if;

  if not p_approve then
    update public.lesson_coach_requests
    set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = v_note
    where id = v_request.id;
    insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
    values (
      v_request.club_id, auth.uid(), 'lesson_coach_request.rejected', 'lesson_coach_requests', v_request.id,
      jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'rejected', 'decision_note', v_note),
      jsonb_build_object('source', 'rpc.decide_lesson_coach_request', 'slot_id', v_request.slot_id, 'session_id', v_request.session_id, 'kind', v_request.kind)
    );
    if v_request.session_id is not null then
      perform hh69._tell_coach(v_request.coach_id, 'คำขอไม่ได้รับอนุมัติ',
        'คาบ ' || hh69._when((select s.starts_at from hh69.sessions s where s.id = v_request.session_id)) || ' ยังเป็นของคุณ' || coalesce(' หมายเหตุ: ' || v_note, ''),
        '/coach#requests', 'hh69.coach_request_decided');
    end if;
    return json_build_object('request_id', v_request.id, 'status', 'rejected', 'slot_id', v_request.slot_id, 'session_id', v_request.session_id);
  end if;

  if v_request.session_id is not null then
    return hh69._approve_class_request(v_request.id, v_note, p_coach_id);
  end if;

  select * into v_slot from public.lesson_slots where id = v_request.slot_id for update;
  if v_slot.id is null or v_slot.archived_at is not null or v_slot.status = 'cancelled' then
    raise exception 'SESSION_CLOSED';
  end if;
  if _lesson_slot_start(v_slot.lesson_date, v_slot.start_time) <= now() then
    raise exception 'STARTED';
  end if;
  -- Someone already put another coach on the round: decide again with fresh eyes.
  if v_slot.coach_id is distinct from v_request.coach_id then
    raise exception 'SLOT_CHANGED';
  end if;

  v_new := case when v_request.kind = 'swap' then coalesce(p_coach_id, v_request.target_coach_id) else p_coach_id end;
  if v_request.kind = 'swap' and v_new is null then
    raise exception 'COACH_REQUIRED';
  end if;

  if v_new is not null then
    select * into v_coach from public.lesson_coaches
    where id = v_new and club_id = v_slot.club_id and archived_at is null and status = 'active';
    if v_coach.id is null then
      raise exception 'NO_COACH';
    end if;
    if v_coach.id = v_request.coach_id then
      raise exception 'SAME_COACH';
    end if;
    select * into v_busy from public.lesson_slots s
    where s.coach_id = v_coach.id
      and s.id <> v_slot.id
      and s.archived_at is null
      and s.status <> 'cancelled'
      and s.lesson_date = v_slot.lesson_date
      and s.start_time < v_slot.end_time
      and v_slot.start_time < s.end_time
    order by s.start_time
    limit 1;
    if v_busy.id is not null then
      raise exception 'COACH_BUSY' using detail = v_busy.title || ' ' || to_char(v_busy.start_time, 'HH24:MI') || '-' || to_char(v_busy.end_time, 'HH24:MI');
    end if;
    select count(*)::integer into v_notified from public.lesson_bookings
    where slot_id = v_slot.id and status in ('booked', 'offered', 'waitlist');
  end if;

  -- A new coach fills coach_name (lesson_slot_fill_names) and notifies the learners
  -- (lesson_slot_coach_changed). Without a replacement the round shows no coach.
  update public.lesson_slots
  set coach_id = v_new,
      coach_name = case when v_new is null then null else coach_name end,
      updated_by = auth.uid()
  where id = v_slot.id;

  update public.lesson_coach_requests
  set status = 'approved', new_coach_id = v_new, decided_by = auth.uid(), decided_at = now(), decision_note = v_note
  where id = v_request.id;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (
    v_request.club_id, auth.uid(), 'lesson_coach_request.approved', 'lesson_coach_requests', v_request.id,
    jsonb_build_object('status', 'pending', 'coach_id', v_slot.coach_id, 'coach_name', v_slot.coach_name),
    jsonb_build_object('status', 'approved', 'coach_id', v_new,
                       'coach_name', (select coach_name from public.lesson_slots where id = v_slot.id), 'decision_note', v_note),
    jsonb_build_object('source', 'rpc.decide_lesson_coach_request', 'slot_id', v_slot.id, 'kind', v_request.kind,
                       'needs_coach', v_new is null, 'members_notified', v_notified)
  );

  return json_build_object('request_id', v_request.id, 'status', 'approved', 'slot_id', v_slot.id, 'coach_id', v_new,
                           'needs_coach', v_new is null, 'notified', v_notified);
end;
$$;

-- Staff put an instructor on one class: after a leave without a stand-in, or when someone phones in sick.
create or replace function hh69.set_session_coach(target_session uuid, target_coach uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  sess record;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  select s.*, c.club_id into sess from hh69.sessions s join hh69.cohorts c on c.id = s.cohort_id where s.id = target_session for update of s;
  if sess.id is null then return 'not-found'; end if;
  if sess.status <> 'scheduled' then return 'not-active'; end if;
  if sess.ends_at <= now() then return 'started'; end if;
  if not exists (select 1 from public.lesson_coaches where id = target_coach and archived_at is null and status = 'active' and (sess.club_id is null or club_id = sess.club_id)) then
    return 'coach-not-found';
  end if;
  if sess.coach_id = target_coach then return 'coach-same'; end if;
  if hh69._coach_busy(target_coach, sess.starts_at, sess.ends_at, sess.id) is not null then return 'coach-busy'; end if;
  perform hh69._put_coach(sess.id, target_coach);
  -- A request still open for this class is answered by this; a leave without a stand-in now has one.
  update public.lesson_coach_requests
     set status = 'approved', new_coach_id = target_coach, decided_by = (select auth.uid()), decided_at = now()
   where session_id = sess.id and (status = 'pending' or (status = 'approved' and new_coach_id is null));
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (sess.club_id, (select auth.uid()), 'project_class.coach_assigned', 'hh69.sessions', sess.id,
    jsonb_build_object('coach_id', sess.coach_id, 'coach_name', sess.coach_name), jsonb_build_object('coach_id', target_coach),
    jsonb_build_object('source', 'rpc.set_session_coach'));
  return 'coach-assigned';
end;
$$;

-- The classes behind requests the caller may see: an instructor keeps seeing the one they handed over.
create or replace function hh69.request_classes(request_ids uuid[])
returns table (request_id uuid, session_id uuid, title text, starts_at timestamptz, ends_at timestamptz, status text, coach_id uuid, coach_name text, location text, capacity integer, taken integer)
language sql stable security definer set search_path = '' as $$
  select q.id, s.id, c.title, s.starts_at, s.ends_at, s.status, s.coach_id, s.coach_name, coalesce(s.location, r.location), s.capacity::int,
         (select count(*)::int from hh69.seats st where st.session_id = s.id and st.status <> 'cancelled')
    from public.lesson_coach_requests q
    join hh69.sessions s on s.id = q.session_id
    join hh69.cohorts c on c.id = s.cohort_id
    left join hh69.rounds r on r.id = s.round_id
   where q.id = any (request_ids) and (public._lesson_can_view(q.club_id) or public._lesson_is_my_coach(q.coach_id));
$$;

-- As 20261219110000, leaving classes with an instructor of their own.
create or replace function hh69.set_round_coach(target_round uuid, target_coach uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  coach_label text;
begin
  if not hh69.is_admin() then return 'forbidden'; end if;
  if not exists (select 1 from hh69.rounds where id = target_round) then return 'not-found'; end if;
  if target_coach is not null then
    select coalesce(nullif(lc.nickname, ''), lc.full_name) into coach_label
      from public.lesson_coaches lc
      join hh69.rounds r on r.id = target_round
      join hh69.cohorts c on c.id = r.cohort_id
      where lc.id = target_coach and lc.status = 'active' and (c.club_id is null or lc.club_id = c.club_id);
    if coach_label is null then return 'not-found'; end if;
  end if;
  update hh69.rounds set coach_id = target_coach, coach = coalesce(coach_label, coach) where id = target_round;
  update hh69.sessions set coach_id = target_coach, coach_name = coalesce(coach_label, coach_name), updated_at = now()
    where round_id = target_round and starts_at > now() and status = 'scheduled' and not has_stand_in;
  return 'coach-set';
end;
$$;

-- As 20261222090000, leaving the instructor of a class that has its own.
create or replace function hh69.schedule_cohort(target_cohort uuid, sessions jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  cohort record;
  item record;
  added_sessions integer := 0;
  moved integer := 0;
  removed integer := 0;
  added_seats integer := 0;
  released integer := 0;
  learner record;
  n integer;
begin
  if not hh69.is_admin() then raise exception 'FORBIDDEN' using errcode = 'P0001'; end if;
  select * into cohort from hh69.cohorts where id = target_cohort;
  if cohort.id is null then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform hh69._lock_places();
  perform 1 from hh69.rounds where cohort_id = target_cohort order by id for update;
  perform pg_advisory_xact_lock(hashtextextended('hh69.schedule:' || target_cohort::text, 0));

  for item in
    select r.id as round_id, (x->>'index')::smallint as idx, (x->>'starts_at')::timestamptz as starts_at, (x->>'ends_at')::timestamptz as ends_at,
           greatest(r.capacity, 1) as capacity, r.coach_id, r.coach, r.location
      from jsonb_array_elements(coalesce(sessions, '[]'::jsonb)) x
      join hh69.rounds r on r.id = (x->>'round_id')::uuid and r.cohort_id = target_cohort
     order by 3
  loop
    insert into hh69.sessions (cohort_id, round_id, kind, session_index, starts_at, ends_at, capacity, min_to_run, coach_id, coach_name, location, created_by)
    values (target_cohort, item.round_id, 'regular', item.idx, item.starts_at, item.ends_at, item.capacity, least(2, item.capacity),
            item.coach_id, item.coach, item.location, (select auth.uid()))
    on conflict (round_id, session_index) where round_id is not null do nothing;
    get diagnostics n = row_count;
    added_sessions := added_sessions + n;
    if n = 0 then
      update hh69.sessions s
         set starts_at = item.starts_at, ends_at = item.ends_at, coach_id = case when s.has_stand_in then s.coach_id else item.coach_id end,
             coach_name = case when s.has_stand_in then s.coach_name else item.coach end, location = item.location,
             capacity = t.capacity, min_to_run = least(2, t.capacity), updated_at = now()
        from (select greatest(item.capacity, count(st.id))::smallint as capacity
                from hh69.sessions s2 left join hh69.seats st on st.session_id = s2.id and st.status <> 'cancelled'
               where s2.round_id = item.round_id and s2.session_index = item.idx) t
       where s.round_id = item.round_id and s.session_index = item.idx and s.status = 'scheduled'
         and s.starts_at > now() and item.starts_at > now()
         and not exists (select 1 from hh69.seats st where st.session_id = s.id and st.status in ('attended', 'late', 'absent'))
         and (s.starts_at, s.ends_at, s.coach_id, s.coach_name, s.location, s.capacity)
             is distinct from (item.starts_at, item.ends_at, case when s.has_stand_in then s.coach_id else item.coach_id end,
                                 case when s.has_stand_in then s.coach_name else item.coach end, item.location, t.capacity);
      get diagnostics n = row_count;
      moved := moved + n;
    end if;
  end loop;

  -- A shorter course: sessions past its new end that nobody has attended go.
  for item in
    select s.id from hh69.sessions s
     where s.cohort_id = target_cohort and s.kind = 'regular' and s.session_index > cohort.session_count and s.starts_at > now()
       and not exists (select 1 from hh69.seats st where st.session_id = s.id and st.status in ('attended', 'late', 'absent'))
  loop
    for learner in select st.booking_id from hh69.seats st where st.session_id = item.id and st.status = 'booked' loop
      perform hh69.record_event(learner.booking_id, 'staff_adjustment', 0, 'โครงการลดจำนวนครั้งเหลือ ' || cohort.session_count || ' ครั้ง', cohort.title);
    end loop;
    delete from hh69.sessions where id = item.id;
    removed := removed + 1;
  end loop;

  for learner in
    select b.id, (b.cancelled_at is null and b.anonymized_at is null) as active
      from hh69.bookings b where b.cohort_id = target_cohort order by b.created_at, b.id
  loop
    if not learner.active then released := released + hh69.release_booking(learner.id); end if;
  end loop;
  for learner in
    select b.id from hh69.bookings b
     where b.cohort_id = target_cohort and b.cancelled_at is null and b.anonymized_at is null order by b.created_at, b.id
  loop
    added_seats := added_seats + hh69.seat_booking(learner.id);
  end loop;

  return jsonb_build_object('sessions', added_sessions, 'moved', moved, 'removed', removed, 'seats', added_seats, 'released', released);
end;
$$;

revoke all on function hh69._coach_busy(uuid, timestamptz, timestamptz, uuid), hh69._put_coach(uuid, uuid), hh69._approve_class_request(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.request_class_coach_change(uuid, text, uuid, text), hh69.set_session_coach(uuid, uuid), hh69.request_classes(uuid[]) from public, anon;
grant execute on function public.request_class_coach_change(uuid, text, uuid, text), hh69.set_session_coach(uuid, uuid), hh69.request_classes(uuid[]) to authenticated, service_role;

-- ---------- 3. a note per learner and class ----------
create table if not exists hh69.class_notes (
  seat_id uuid primary key references hh69.seats(id) on delete cascade,
  booking_id uuid not null references hh69.bookings(id) on delete cascade,
  note text not null check (char_length(btrim(note)) between 1 and 1000),
  -- the learner reads it on their own page
  shown boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create index if not exists class_notes_booking on hh69.class_notes (booking_id);
alter table hh69.class_notes enable row level security;
revoke all on hh69.class_notes from public, anon, authenticated;
grant all on hh69.class_notes to service_role;

-- The class's instructor (or staff) writes it once check-in is open; an empty text removes it.
create or replace function hh69.save_class_note(target_seat uuid, body text, show_learner boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  seat record;
  words text := btrim(coalesce(body, ''));
begin
  select st.id, st.booking_id, st.status, s.id as session_id, s.status as class_status, s.starts_at, c.checkin_open_minutes, b.anonymized_at into seat
    from hh69.seats st join hh69.sessions s on s.id = st.session_id join hh69.cohorts c on c.id = s.cohort_id join hh69.bookings b on b.id = st.booking_id
   where st.id = target_seat for update of st;
  if seat.id is null then return 'not-found'; end if;
  if not (hh69.is_admin() or hh69.is_session_coach(seat.session_id)) then return 'forbidden'; end if;
  if seat.status = 'cancelled' or seat.class_status <> 'scheduled' or seat.anonymized_at is not null then return 'not-active'; end if;
  if char_length(words) > 1000 then return 'note-too-long'; end if;
  if words = '' then
    delete from hh69.class_notes where seat_id = seat.id;
    return 'note-removed';
  end if;
  if now() < seat.starts_at - make_interval(mins => seat.checkin_open_minutes) then return 'too-early'; end if;
  insert into hh69.class_notes (seat_id, booking_id, note, shown, updated_by)
  values (seat.id, seat.booking_id, words, coalesce(show_learner, false), (select auth.uid()))
  on conflict (seat_id) do update set note = excluded.note, shown = excluded.shown, updated_by = excluded.updated_by, updated_at = now();
  return 'note-saved';
end;
$$;

-- For staff and the class's instructor: this class's note, and the last one of an earlier class, so a
-- stand-in knows where the learner is.
create or replace function hh69.class_notes_for(session_ids uuid[])
returns table (seat_id uuid, note text, shown boolean, last_note text, last_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select st.id, n.note, n.shown, p.note, p.starts_at
    from hh69.sessions s
    join hh69.seats st on st.session_id = s.id and st.status <> 'cancelled'
    left join hh69.class_notes n on n.seat_id = st.id
    left join lateral (
      select pn.note, ps.starts_at
        from hh69.class_notes pn join hh69.seats pst on pst.id = pn.seat_id join hh69.sessions ps on ps.id = pst.session_id
       where pn.booking_id = st.booking_id and ps.starts_at < s.starts_at
       order by ps.starts_at desc limit 1) p on true
   where s.id = any (session_ids) and ((select hh69.is_admin()) or hh69.is_session_coach(s.id)) and (n.seat_id is not null or p.note is not null);
$$;

-- A learner whose application is anonymised leaves no notes behind.
create or replace function hh69.on_booking_anonymized()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from hh69.class_notes where booking_id = new.id;
  return null;
end;
$$;
drop trigger if exists bookings_drop_notes on hh69.bookings;
create trigger bookings_drop_notes after update of anonymized_at on hh69.bookings
  for each row when (new.anonymized_at is not null and old.anonymized_at is null) execute function hh69.on_booking_anonymized();

revoke all on function hh69.on_booking_anonymized() from public, anon, authenticated;
revoke all on function hh69.save_class_note(uuid, text, boolean), hh69.class_notes_for(uuid[]) from public, anon;
grant execute on function hh69.save_class_note(uuid, text, boolean), hh69.class_notes_for(uuid[]) to authenticated, service_role;

-- As 20261221100000, with the note the learner may read. member_home_data passes it on as it is.
drop function if exists public.my_project_lessons();
create or replace function public.my_project_lessons()
returns table (
  booking_id uuid, project text, session_count integer, group_starts_at timestamptz, seat_id uuid, seat_status text,
  session_status text, kind text, session_index integer, starts_at timestamptz, ends_at timestamptz, coach text, location text, is_extra boolean, makeup_granted boolean, note text
)
language sql stable security definer set search_path = '' as $$
  select b.id, c.title, c.session_count::int, r.starts_at, st.id, st.status, s.status, s.kind, s.session_index::int, s.starts_at, s.ends_at,
         coalesce(s.coach_name, r.coach), coalesce(s.location, r.location),
         coalesce(s.is_extra, false), st.makeup_granted_at is not null, n.note
    from public.members m
    join public.lesson_applicant_links l on l.member_id = m.id and l.status = 'linked'
    join hh69.bookings b on b.id = l.booking_id and b.cancelled_at is null
    join hh69.cohorts c on c.id = b.cohort_id
    join hh69.rounds r on r.id = b.round_id
    left join hh69.seats st on st.booking_id = b.id and st.status <> 'cancelled'
    left join hh69.sessions s on s.id = st.session_id
    left join hh69.class_notes n on n.seat_id = st.id and n.shown
   where m.user_id = (select auth.uid()) and m.archived_at is null and m.status = 'active'
   order by b.created_at desc, s.starts_at;
$$;
revoke all on function public.my_project_lessons() from public, anon;
grant execute on function public.my_project_lessons() to authenticated;

-- ---------- 4. figures without names ----------
-- Classes of the club's projects starting in [from_at, to_at), for anyone with a staff role in the club.
-- came = attended or late; open_absent = absent without a make-up (extra classes have none).
create or replace function public.project_classes(target_club uuid, from_at timestamptz, to_at timestamptz)
returns table (
  id uuid, cohort_id uuid, title text, starts_at timestamptz, ends_at timestamptz, status text, capacity integer,
  coach_id uuid, coach_name text, unmarked integer, came integer, absent integer, open_absent integer
)
language sql stable security definer set search_path = '' as $$
  select s.id, s.cohort_id, c.title, s.starts_at, s.ends_at, s.status, s.capacity::int, s.coach_id, coalesce(s.coach_name, r.coach),
         n.unmarked, n.came, n.absent, n.open_absent
    from hh69.sessions s
    join hh69.cohorts c on c.id = s.cohort_id
    left join hh69.rounds r on r.id = s.round_id
    cross join lateral (
      select count(*) filter (where st.status = 'booked')::int as unmarked,
             count(*) filter (where st.status in ('attended', 'late'))::int as came,
             count(*) filter (where st.status = 'absent')::int as absent,
             count(*) filter (where st.status = 'absent' and st.makeup_granted_at is null and not s.is_extra)::int as open_absent
        from hh69.seats st where st.session_id = s.id) n
   where c.club_id = target_club and not c.is_test and s.starts_at >= from_at and s.starts_at < to_at
     and (select public._lesson_can_view(target_club))
     and (c.is_published or n.unmarked + n.came + n.absent > 0)
   order by s.starts_at, s.id;
$$;
revoke all on function public.project_classes(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.project_classes(uuid, timestamptz, timestamptz) to authenticated, service_role;
