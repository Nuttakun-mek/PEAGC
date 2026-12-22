-- "งดเรียนทั้งวัน" also closes the project classes of that day (UX plan item 4).
-- Same function as in 20261123093000_lessons_v2.sql, plus the hh69 loop; nothing else changes.
-- Undo: run the close_lesson_day definition from 20261123093000_lessons_v2.sql again.

create or replace function public.close_lesson_day(
  p_date date,
  p_reason text,
  p_venue_id uuid default null,
  p_club_id uuid default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_club uuid := p_club_id;
  v_closure uuid;
  v_slots integer;
  v_bookings integer := 0;
  v_members integer := 0;
  v_refunded integer := 0;
  v_venue_name text;
  v_row record;
  v_class record;
  v_classes integer := 0;
  v_class_seats integer := 0;
begin
  if v_club is null and auth.uid() is not null then
    select ur.club_id into v_club
    from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role_key in ('platform_owner', 'club_admin', 'committee')
    order by ur.created_at
    limit 1;
  end if;
  if v_club is null then
    raise exception 'FORBIDDEN';
  end if;
  if auth.uid() is not null and not public._lesson_is_staff(v_club) then
    raise exception 'FORBIDDEN';
  end if;
  if p_date is null then
    raise exception 'INVALID_DATE';
  end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'REASON_REQUIRED';
  end if;
  if p_venue_id is not null then
    select name into v_venue_name from public.lesson_venues where id = p_venue_id and club_id = v_club;
    if v_venue_name is null then
      raise exception 'NO_VENUE';
    end if;
  end if;

  insert into public.lesson_closures (club_id, closure_date, venue_id, reason, created_by)
  values (v_club, p_date, p_venue_id, trim(p_reason), auth.uid())
  returning id into v_closure;

  -- lessons of that day that have not finished yet; the slot trigger closes their bookings
  update public.lesson_slots s
  set status = 'cancelled',
      closure_id = v_closure,
      updated_by = coalesce(auth.uid(), s.updated_by)
  where s.club_id = v_club
    and s.lesson_date = p_date
    and (p_venue_id is null or s.venue_id = p_venue_id)
    and s.archived_at is null
    and s.status in ('draft', 'open', 'closed')
    and _lesson_slot_start(s.lesson_date, s.end_time) > now();
  get diagnostics v_slots = row_count;

  for v_row in
    select b.member_id, count(distinct b.id)::integer as bookings, coalesce(sum(t.delta), 0)::integer as refunded
    from public.lesson_bookings b
    join public.lesson_slots s on s.id = b.slot_id
    left join public.lesson_credit_txns t on t.booking_id = b.id and t.reason = 'closure'
    where s.closure_id = v_closure and b.status = 'closed'
    group by b.member_id
  loop
    perform public._lesson_notify(
      v_club, v_row.member_id, 'lesson_closure',
      'งดเรียนวันที่ ' || public._lesson_th_date(p_date),
      'ชมรมงดเรียนวันที่ ' || public._lesson_th_date(p_date) ||
        coalesce(' ที่ ' || v_venue_name, '') || ' เพราะ' || trim(p_reason) ||
        ' รอบที่คุณจองไว้ ' || v_row.bookings || ' รอบถูกยกเลิก' ||
        case when v_row.refunded > 0 then ' คืนเครดิต ' || v_row.refunded || ' ครั้งแล้ว' else '' end,
      jsonb_build_object('closure_id', v_closure, 'closure_date', p_date, 'trigger', 'lesson.closure')
    );
    v_members := v_members + 1;
    v_bookings := v_bookings + v_row.bookings;
    v_refunded := v_refunded + v_row.refunded;
  end loop;

  -- Project classes that day that have not started yet close too (hh69.cancel_session gives the
  -- class back to each learner and tells them and the instructor). A closure of one venue takes
  -- only the classes whose place is written as that venue's name.
  if hh69.is_admin() then
    for v_class in
      select s.id
      from hh69.sessions s
      join hh69.cohorts c on c.id = s.cohort_id
      where c.club_id = v_club
        and s.status = 'scheduled'
        and (s.starts_at at time zone 'Asia/Bangkok')::date = p_date
        and s.starts_at > now()
        and (p_venue_id is null or lower(btrim(coalesce(s.location, ''))) = lower(btrim(v_venue_name)))
      order by s.starts_at
    loop
      v_class_seats := v_class_seats + hh69.cancel_session(v_class.id, trim(p_reason));
      v_classes := v_classes + 1;
    end loop;
  end if;

  update public.lesson_closures
  set slots_cancelled = v_slots,
      bookings_closed = v_bookings,
      members_notified = v_members,
      credits_refunded = v_refunded
  where id = v_closure;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (
    v_club, auth.uid(), 'lesson_day.closed', 'lesson_closures', v_closure,
    jsonb_build_object('closure_date', p_date, 'venue_id', p_venue_id, 'reason', trim(p_reason)),
    jsonb_build_object('slots', v_slots, 'bookings', v_bookings, 'members', v_members, 'credits_refunded', v_refunded,
                       'classes', v_classes, 'class_learners', v_class_seats, 'source', 'rpc.close_lesson_day')
  );

  return json_build_object('closure_id', v_closure, 'slots', v_slots, 'bookings', v_bookings,
                           'members', v_members, 'credits_refunded', v_refunded,
                           'classes', v_classes, 'class_learners', v_class_seats);
end;
$$;

revoke all on function public.close_lesson_day(date, text, uuid, uuid) from public, anon;
grant execute on function public.close_lesson_day(date, text, uuid, uuid) to authenticated, service_role;
