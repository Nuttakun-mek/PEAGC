-- Round 3 follow-ups (26 Nov 2026, track "lessons-extras"):
--
-- 1. lesson_coach_requests: a coach asks for leave from one of their rounds (with a reason) or to
--    hand the round to another named coach ("ขอลา / สลับรอบกับผู้สอนคนอื่น (แอดมินอนุมัติ)", audit
--    p.19). Lesson staff (platform_owner / club_admin / committee) approve or reject.
--      * approve a swap  -> lesson_slots.coach_id = the other coach (coach_name filled by trigger);
--      * approve a leave -> staff may name a replacement at once; without one the coach is taken
--        off the round (coach_id / coach_name null) and the round "needs a coach"
--        (approved leave with new_coach_id null) until staff pick a coach or cancel it.
--    One pending request per round. Coaches read their own requests, viewers (any role except
--    coach/member) read all. Writes only through the security-definer RPCs, each with an
--    audit_logs row.
-- 2. lesson_slot_coach_changed: when a round that has not ended gets a different coach, each member
--    holding a seat, an offer or a waitlist place gets ONE lesson_update notification. Taking the
--    coach off without a replacement does not notify (nothing to tell yet: the club either names
--    a coach, which notifies, or cancels the round, which sends the usual cancel notification).
-- 3. cancel_lesson_package_order: a member cancels a package order still waiting for payment with
--    no slip uploaded. The enrollment becomes 'cancelled' and its payment row 'rejected' with a
--    note (kept for the audit trail rather than deleted). Refused once a slip exists or the
--    payment is under review / settled.
-- 4. queue_event_reminders: one in-app 'event_reminder' the day before an event for each member
--    with a confirmed ('registered') or paid registration, once per registration (unique index).
--    Run by the daily /api/cron/lessons job (18:00 Bangkok).
-- Credit history needs no schema change: members already read their own lesson_credit_txns rows.

-- ---------- 1. coach leave / swap requests ----------
create table if not exists public.lesson_coach_requests (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  slot_id uuid not null references public.lesson_slots(id) on delete cascade,
  -- the coach asking (the round's coach when the request was made)
  coach_id uuid not null references public.lesson_coaches(id) on delete cascade,
  kind text not null check (kind in ('leave', 'swap')),
  -- swap: the coach who should take the round
  target_coach_id uuid references public.lesson_coaches(id) on delete set null,
  reason text check (reason is null or char_length(reason) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  -- approved: the coach put on the round (null = leave approved without a replacement)
  new_coach_id uuid references public.lesson_coaches(id) on delete set null,
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  check (status = 'pending' or decided_at is not null)
);

create unique index if not exists lesson_coach_requests_one_pending
on public.lesson_coach_requests (slot_id)
where status = 'pending';

create index if not exists lesson_coach_requests_club_status_idx
on public.lesson_coach_requests (club_id, status, created_at desc);

create index if not exists lesson_coach_requests_coach_idx
on public.lesson_coach_requests (coach_id, created_at desc);

create index if not exists lesson_coach_requests_slot_idx
on public.lesson_coach_requests (slot_id, created_at desc);

drop trigger if exists set_lesson_coach_requests_updated_at on public.lesson_coach_requests;
create trigger set_lesson_coach_requests_updated_at
before update on public.lesson_coach_requests
for each row execute function public.set_updated_at();

-- The caller is this coach (any status, not archived): coaches keep seeing their own requests.
create or replace function public._lesson_is_my_coach(p_coach_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.lesson_coaches c
    where c.id = p_coach_id
      and c.user_id = auth.uid()
      and c.archived_at is null
  );
$$;

alter table public.lesson_coach_requests enable row level security;

drop policy if exists "lesson_coach_requests_select" on public.lesson_coach_requests;
create policy "lesson_coach_requests_select"
on public.lesson_coach_requests
for select
to authenticated
using (
  public._lesson_can_view(club_id)
  or public._lesson_is_my_coach(coach_id)
);

revoke all on public.lesson_coach_requests from anon, authenticated;
grant select on public.lesson_coach_requests to authenticated;
grant all on public.lesson_coach_requests to service_role;

-- Coach of the round asks for leave (p_kind 'leave', reason required) or to hand the round to
-- another coach of the club (p_kind 'swap', p_target_coach_id required).
create or replace function public.request_lesson_coach_change(
  p_slot_id uuid,
  p_kind text,
  p_target_coach_id uuid default null,
  p_reason text default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slot public.lesson_slots;
  v_target public.lesson_coaches;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN';
  end if;
  select * into v_slot from public.lesson_slots where id = p_slot_id for update;
  if v_slot.id is null or v_slot.archived_at is not null then
    raise exception 'NO_SESSION';
  end if;
  if not public._lesson_is_slot_coach(v_slot.id) then
    raise exception 'FORBIDDEN';
  end if;
  if v_slot.status = 'cancelled' then
    raise exception 'SESSION_CLOSED';
  end if;
  if _lesson_slot_start(v_slot.lesson_date, v_slot.start_time) <= now() then
    raise exception 'STARTED';
  end if;
  if v_kind not in ('leave', 'swap') then
    raise exception 'INVALID_KIND';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'TEXT_TOO_LONG';
  end if;
  if v_kind = 'leave' and v_reason is null then
    raise exception 'NOTE_REQUIRED';
  end if;

  if v_kind = 'swap' then
    if p_target_coach_id is null then
      raise exception 'COACH_REQUIRED';
    end if;
    select * into v_target from public.lesson_coaches
    where id = p_target_coach_id and club_id = v_slot.club_id and archived_at is null and status = 'active';
    if v_target.id is null then
      raise exception 'NO_COACH';
    end if;
    if v_target.id = v_slot.coach_id then
      raise exception 'SAME_COACH';
    end if;
  end if;

  if exists (select 1 from public.lesson_coach_requests where slot_id = v_slot.id and status = 'pending') then
    raise exception 'REQUEST_PENDING';
  end if;

  insert into public.lesson_coach_requests (club_id, slot_id, coach_id, kind, target_coach_id, reason, created_by)
  values (v_slot.club_id, v_slot.id, v_slot.coach_id, v_kind, case when v_kind = 'swap' then v_target.id end, v_reason, auth.uid())
  returning id into v_id;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (
    v_slot.club_id, auth.uid(), 'lesson_coach_request.created', 'lesson_coach_requests', v_id,
    jsonb_build_object('kind', v_kind, 'slot_id', v_slot.id, 'coach_id', v_slot.coach_id,
                       'target_coach_id', case when v_kind = 'swap' then v_target.id end, 'reason', v_reason),
    jsonb_build_object('source', 'rpc.request_lesson_coach_change')
  );

  return json_build_object('request_id', v_id, 'status', 'pending', 'kind', v_kind, 'slot_id', v_slot.id);
end;
$$;

-- The coach takes back their own pending request.
create or replace function public.cancel_lesson_coach_request(p_request_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.lesson_coach_requests;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN';
  end if;
  select * into v_request from public.lesson_coach_requests where id = p_request_id for update;
  if v_request.id is null then
    raise exception 'NO_REQUEST';
  end if;
  if not public._lesson_is_my_coach(v_request.coach_id) then
    raise exception 'FORBIDDEN';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'NOT_PENDING';
  end if;

  update public.lesson_coach_requests
  set status = 'cancelled', decided_by = auth.uid(), decided_at = now()
  where id = v_request.id;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (
    v_request.club_id, auth.uid(), 'lesson_coach_request.cancelled', 'lesson_coach_requests', v_request.id,
    jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'cancelled'),
    jsonb_build_object('source', 'rpc.cancel_lesson_coach_request', 'slot_id', v_request.slot_id)
  );

  return json_build_object('request_id', v_request.id, 'status', 'cancelled');
end;
$$;

-- Lesson staff approve (p_approve true) or reject a pending request. p_coach_id: the coach to put on
-- the round (swap: defaults to the requested coach; leave: optional replacement).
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
      jsonb_build_object('source', 'rpc.decide_lesson_coach_request', 'slot_id', v_request.slot_id, 'kind', v_request.kind)
    );
    return json_build_object('request_id', v_request.id, 'status', 'rejected', 'slot_id', v_request.slot_id);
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

-- ---------- 2. learners hear about a new coach ----------
create or replace function public.lesson_slot_coach_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_coach text;
begin
  if new.coach_id is null or new.coach_id is not distinct from old.coach_id then
    return null;
  end if;
  if new.status = 'cancelled' or new.archived_at is not null
     or _lesson_slot_start(new.lesson_date, new.end_time) <= now() then
    return null;
  end if;
  v_coach := coalesce(nullif(trim(new.coach_name), ''), (select full_name from public.lesson_coaches where id = new.coach_id));
  for v_row in
    select id, member_id from public.lesson_bookings
    where slot_id = new.id and status in ('booked', 'offered', 'waitlist')
  loop
    perform public._lesson_notify(
      new.club_id, v_row.member_id, 'lesson_update',
      'เปลี่ยนผู้สอน: ' || new.title,
      'รอบเรียน ' || public._lesson_slot_label(new) || ' ผู้สอนเปลี่ยนเป็น ' || v_coach || ' การจองของคุณยังอยู่เหมือนเดิม',
      jsonb_build_object('booking_id', v_row.id, 'slot_id', new.id, 'coach_id', new.coach_id,
                         'previous_coach_id', old.coach_id, 'trigger', 'lesson.coach_changed')
    );
  end loop;
  return null;
end;
$$;

drop trigger if exists lesson_slot_coach_changed on public.lesson_slots;
create trigger lesson_slot_coach_changed
after update of coach_id on public.lesson_slots
for each row
when (new.coach_id is distinct from old.coach_id)
execute function public.lesson_slot_coach_changed();

-- ---------- 3. member cancels an unpaid package order ----------
create or replace function public.cancel_lesson_package_order(p_enrollment_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enrollment public.lesson_enrollments;
  v_member public.members;
  v_payment record;
  v_payments uuid[] := '{}';
begin
  if auth.uid() is null then
    raise exception 'NOT_MEMBER';
  end if;
  select * into v_enrollment from public.lesson_enrollments where id = p_enrollment_id for update;
  if v_enrollment.id is null then
    raise exception 'NO_ENROLLMENT';
  end if;
  select * into v_member from public.members
  where id = v_enrollment.member_id and user_id = auth.uid() and archived_at is null;
  if v_member.id is null then
    raise exception 'NO_ENROLLMENT';
  end if;
  if v_enrollment.status <> 'pending_payment' then
    raise exception 'NOT_PENDING';
  end if;

  for v_payment in
    select id, status, slip_file_id, slip_sha256 from public.payment_records
    where purpose = 'lesson_package'
      and (id = v_enrollment.payment_record_id or reference_id = v_enrollment.id)
    for update
  loop
    if v_payment.status in ('review', 'approved', 'refunded') then
      raise exception 'PAYMENT_IN_REVIEW';
    end if;
    if v_payment.slip_file_id is not null or v_payment.slip_sha256 is not null then
      raise exception 'SLIP_UPLOADED';
    end if;
    if v_payment.status = 'pending' then
      v_payments := v_payments || v_payment.id;
    end if;
  end loop;

  update public.payment_records
  set status = 'rejected',
      note = concat_ws(' · ', nullif(trim(note), ''), 'สมาชิกยกเลิกคำสั่งซื้อ'),
      updated_by = auth.uid()
  where id = any(v_payments);

  update public.lesson_enrollments
  set status = 'cancelled',
      note = concat_ws(' · ', nullif(trim(note), ''), 'สมาชิกยกเลิกคำสั่งซื้อ'),
      updated_by = auth.uid()
  where id = v_enrollment.id;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (
    v_enrollment.club_id, auth.uid(), 'lesson_package.order_cancelled', 'lesson_enrollments', v_enrollment.id,
    jsonb_build_object('status', 'pending_payment'),
    jsonb_build_object('status', 'cancelled', 'payment_status', case when cardinality(v_payments) > 0 then 'rejected' end),
    jsonb_build_object('source', 'rpc.cancel_lesson_package_order', 'package_name', v_enrollment.package_name,
                       'price', v_enrollment.price, 'payment_ids', to_jsonb(v_payments))
  );

  return json_build_object('enrollment_id', v_enrollment.id, 'status', 'cancelled',
                           'payment_id', case when cardinality(v_payments) > 0 then v_payments[1] end);
end;
$$;

-- ---------- 4. event reminders the day before ----------
-- One reminder per registration: the cron may run twice and members never get a second copy.
create unique index if not exists member_notifications_event_reminder_once
on public.member_notifications ((metadata->>'registration_id'))
where notification_type = 'event_reminder' and metadata ? 'registration_id';

create or replace function public.queue_event_reminders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_count integer := 0;
  v_inserted integer;
  v_tomorrow date := public._lesson_today() + 1;
  v_weekday text;
begin
  if auth.uid() is not null and not exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role_key = 'platform_owner'
  ) then
    raise exception 'FORBIDDEN';
  end if;
  v_weekday := (array['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'])[extract(dow from v_tomorrow)::integer + 1];

  for v_row in
    select
      r.id as registration_id, r.club_id, r.member_id, e.id as event_id, e.name, e.event_date,
      coalesce(g.tee_time, e.tee_off_time) as tee_time, g.group_no, g.start_hole,
      coalesce(nullif(trim(e.venue), ''), gc.name) as place
    from public.event_registrations r
    join public.events e on e.id = r.event_id
    join public.members m on m.id = r.member_id
    left join public.event_pairing_groups g on g.id = r.pairing_group_id
    left join public.golf_courses gc on gc.id = e.course_id
    where e.event_date = v_tomorrow
      and e.status in ('open', 'closed')
      and e.archived_at is null
      and r.status in ('registered', 'paid')
      and r.member_id is not null
      and m.archived_at is null
      and public.club_module_enabled(e.club_id, 'events')
      and not exists (
        select 1 from public.member_notifications n
        where n.notification_type = 'event_reminder'
          and n.metadata ? 'registration_id'
          and n.metadata->>'registration_id' = r.id::text
      )
  loop
    insert into public.member_notifications (
      club_id, member_id, channel, notification_type, recipient, subject, body, status, metadata, created_by
    ) values (
      v_row.club_id, v_row.member_id, 'system', 'event_reminder', null,
      'พรุ่งนี้มีกิจกรรม: ' || v_row.name,
      'วัน' || v_weekday || 'ที่ ' || public._lesson_th_date(v_row.event_date) ||
        coalesce(' ออกรอบ ' || to_char(v_row.tee_time, 'HH24:MI') || ' น.', '') ||
        coalesce(' ก๊วน ' || v_row.group_no::text ||
                 case when coalesce(v_row.start_hole, 1) <> 1 then ' เริ่มหลุม ' || v_row.start_hole::text else '' end, '') ||
        coalesce(' ที่ ' || v_row.place, '') ||
        ' ถ้ามาไม่ได้ แจ้งผู้ดูแลชมรม',
      'queued',
      jsonb_build_object('link', '/member#events', 'event_id', v_row.event_id, 'registration_id', v_row.registration_id::text,
                         'trigger', 'event.reminder'),
      null
    )
    on conflict do nothing;
    get diagnostics v_inserted = row_count;
    v_count := v_count + v_inserted;
  end loop;
  return v_count;
end;
$$;

-- ---------- grants ----------
revoke all on function public._lesson_is_my_coach(uuid) from public, anon;
grant execute on function public._lesson_is_my_coach(uuid) to authenticated, service_role;
revoke all on function public.lesson_slot_coach_changed() from public, anon, authenticated;

revoke all on function public.request_lesson_coach_change(uuid, text, uuid, text) from public, anon;
revoke all on function public.cancel_lesson_coach_request(uuid) from public, anon;
revoke all on function public.decide_lesson_coach_request(uuid, boolean, text, uuid) from public, anon;
revoke all on function public.cancel_lesson_package_order(uuid) from public, anon;
revoke all on function public.queue_event_reminders() from public, anon;
grant execute on function public.request_lesson_coach_change(uuid, text, uuid, text) to authenticated, service_role;
grant execute on function public.cancel_lesson_coach_request(uuid) to authenticated, service_role;
grant execute on function public.decide_lesson_coach_request(uuid, boolean, text, uuid) to authenticated, service_role;
grant execute on function public.cancel_lesson_package_order(uuid) to authenticated, service_role;
grant execute on function public.queue_event_reminders() to authenticated, service_role;
