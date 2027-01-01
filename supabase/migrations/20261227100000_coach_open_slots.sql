-- Instructors open their own teaching times (เปิดรอบสอนเอง).
--
--   lesson_booking_settings.coach_self_open        staff switch, off by default
--   lesson_booking_settings.coach_open_days_ahead  how far ahead an instructor may open (days)
--   lesson_booking_settings.coach_open_max_seats   most seats an instructor may give one round
--   lesson_slots.opened_by_coach                   the round was opened by its instructor
--
--   coach_open_lesson_slot(...)   the signed-in instructor opens a round of an active course for
--                                 themselves. It opens for booking at once, like a round staff
--                                 make. Refused when it clashes with their other rounds or project
--                                 classes, a day they said they are away, a day the club (or that
--                                 venue) is closed, or the same bay at the same time.
--   coach_remove_lesson_slot(id)  the instructor takes back a round they opened while nobody has
--                                 booked it and it has not started. Anything else goes to staff.
--
-- Staff keep every existing tool on these rounds (edit, move, cancel). Existing data keeps
-- working: the switch is off and no round is marked as opened by an instructor.

alter table public.lesson_booking_settings
  add column if not exists coach_self_open boolean not null default false,
  add column if not exists coach_open_days_ahead smallint not null default 60,
  add column if not exists coach_open_max_seats smallint not null default 6;

alter table public.lesson_booking_settings drop constraint if exists lesson_booking_settings_coach_open_days_check;
alter table public.lesson_booking_settings
  add constraint lesson_booking_settings_coach_open_days_check check (coach_open_days_ahead between 1 and 180);
alter table public.lesson_booking_settings drop constraint if exists lesson_booking_settings_coach_open_seats_check;
alter table public.lesson_booking_settings
  add constraint lesson_booking_settings_coach_open_seats_check check (coach_open_max_seats between 1 and 50);

alter table public.lesson_slots
  add column if not exists opened_by_coach boolean not null default false;

create or replace function public.coach_open_lesson_slot(
  p_program_id uuid,
  p_date date,
  p_start time,
  p_end time,
  p_capacity integer,
  p_venue_id uuid default null,
  p_bay_label text default null,
  p_note text default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  prog record;
  coach record;
  rules record;
  bay text := nullif(btrim(coalesce(p_bay_label, '')), '');
  note text := nullif(btrim(coalesce(p_note, '')), '');
  today date := (now() at time zone 'Asia/Bangkok')::date;
  starts timestamptz;
  made uuid;
  span text;
begin
  if me is null then raise exception 'FORBIDDEN'; end if;

  select p.id, p.club_id, p.name into prog
    from public.lesson_programs p
   where p.id = p_program_id and p.archived_at is null and p.status = 'active';
  if prog.id is null then raise exception 'NO_PROGRAM'; end if;

  select c.id, c.user_id, coalesce(nullif(btrim(c.nickname), ''), c.full_name) as label into coach
    from public.lesson_coaches c
   where c.club_id = prog.club_id and c.user_id = me and c.archived_at is null and c.status = 'active'
   order by c.created_at limit 1;
  if coach.id is null then raise exception 'NO_COACH'; end if;
  if not public.club_module_enabled(prog.club_id, 'lessons') then raise exception 'MODULE_DISABLED'; end if;

  select coalesce(s.coach_self_open, false) as open, coalesce(s.coach_open_days_ahead, 60) as days_ahead,
         coalesce(s.coach_open_max_seats, 6) as max_seats, coalesce(s.change_cutoff_hours, 12) as change_cutoff
    into rules
    from (select 1) one
    left join public.lesson_booking_settings s on s.club_id = prog.club_id;
  if not rules.open then raise exception 'COACH_OPEN_OFF'; end if;

  if p_date is null or p_start is null or p_end is null then raise exception 'INVALID_DATE'; end if;
  if p_end <= p_start or p_end - p_start < interval '30 minutes' or p_end - p_start > interval '4 hours' then
    raise exception 'INVALID_TIME';
  end if;
  starts := (p_date + p_start) at time zone 'Asia/Bangkok';
  if starts <= now() then raise exception 'SLOT_PAST'; end if;
  if p_date > today + rules.days_ahead then raise exception 'TOO_FAR' using detail = rules.days_ahead::text; end if;
  if p_capacity is null or p_capacity < 1 or p_capacity > rules.max_seats then
    raise exception 'INVALID_SEATS' using detail = rules.max_seats::text;
  end if;
  if char_length(note) > 500 or char_length(bay) > 50 then raise exception 'TEXT_TOO_LONG'; end if;

  if p_venue_id is not null and not exists (
    select 1 from public.lesson_venues v
     where v.id = p_venue_id and v.club_id = prog.club_id and v.archived_at is null and v.status = 'active'
  ) then
    raise exception 'NO_VENUE';
  end if;
  if p_venue_id is null then bay := null; end if;

  if exists (
    select 1 from public.lesson_closures x
     where x.club_id = prog.club_id and x.closure_date = p_date and (x.venue_id is null or x.venue_id = p_venue_id)
  ) then
    raise exception 'DAY_CLOSED';
  end if;
  if public._coach_away_day(coach.id, p_date) then raise exception 'OWN_AWAY'; end if;

  -- Serialise this instructor's opens so two taps cannot both pass the clash checks.
  perform pg_advisory_xact_lock(hashtextextended('coach_open:' || coach.id::text, 0));

  if exists (
    select 1 from public.lesson_slots l
     where l.coach_id = coach.id and l.lesson_date = p_date and l.archived_at is null and l.status <> 'cancelled'
       and l.start_time < p_end and p_start < l.end_time
  ) then
    raise exception 'OWN_SLOT_CLASH';
  end if;
  if exists (
    select 1 from hh69.sessions s
     where s.coach_id = coach.id and s.status = 'scheduled'
       and s.starts_at < (p_date + p_end) at time zone 'Asia/Bangkok'
       and starts < s.ends_at
  ) then
    raise exception 'OWN_CLASS_CLASH';
  end if;
  if p_venue_id is not null and exists (
    select 1 from public.lesson_slots l
     where l.venue_id = p_venue_id and l.lesson_date = p_date and l.archived_at is null and l.status <> 'cancelled'
       and coalesce(lower(btrim(l.bay_label)), '') = coalesce(lower(bay), '')
       and l.start_time < p_end and p_start < l.end_time
  ) then
    raise exception 'VENUE_BUSY';
  end if;

  insert into public.lesson_slots (
    club_id, program_id, title, coach_id, venue_id, bay_label, lesson_date, start_time, end_time, capacity,
    waitlist_capacity, status, note, allow_member_reschedule, reschedule_cutoff_hours, opened_by_coach, created_by, updated_by
  ) values (
    prog.club_id, prog.id, prog.name, coach.id, p_venue_id, bay, p_date, p_start, p_end, p_capacity,
    0, 'open', note, true, rules.change_cutoff, true, me, me
  )
  returning id into made;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (prog.club_id, me, 'lesson_slot.opened_by_coach', 'lesson_slots', made,
    jsonb_build_object('program_id', prog.id, 'coach_id', coach.id, 'lesson_date', p_date, 'start_time', p_start,
      'end_time', p_end, 'capacity', p_capacity, 'venue_id', p_venue_id, 'bay_label', bay, 'note', note),
    jsonb_build_object('source', 'rpc.coach_open_lesson_slot'));

  -- Lesson staff hear about it (in the app), so nothing opens without anyone knowing.
  span := to_char(p_date, 'DD/MM/YYYY') || ' ' || to_char(p_start, 'HH24:MI') || '–' || to_char(p_end, 'HH24:MI');
  begin
    insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body, status, metadata, created_by)
    select distinct on (m.id) prog.club_id, m.id, 'system', 'lesson_update', 'ผู้สอนเปิดรอบสอน: ' || coach.label,
           prog.name || ' วันที่ ' || span || ' น. ' || p_capacity || ' ที่นั่ง เปิดให้สมาชิกจองแล้ว', 'queued',
           jsonb_build_object('slot_id', made, 'link', '/admin/lessons?date=' || to_char(p_date, 'YYYY-MM-DD'), 'trigger', 'lesson.coach_opened'), me
      from public.user_roles ur
      join public.members m on m.user_id = ur.user_id and m.club_id = ur.club_id and m.archived_at is null
     where ur.club_id = prog.club_id and ur.role_key in ('platform_owner', 'club_admin', 'committee') and ur.user_id <> me;
  exception when others then
    raise warning 'coach opened slot notice %: %', made, sqlerrm;
  end;

  return json_build_object('id', made, 'lesson_date', p_date);
end;
$$;

create or replace function public.coach_remove_lesson_slot(p_slot_id uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  slot record;
begin
  if me is null then raise exception 'FORBIDDEN'; end if;
  select l.id, l.club_id, l.coach_id, l.lesson_date, l.start_time, l.opened_by_coach, l.archived_at, l.status, c.user_id as coach_user
    into slot
    from public.lesson_slots l
    left join public.lesson_coaches c on c.id = l.coach_id
   where l.id = p_slot_id
   for update of l;
  if slot.id is null or slot.archived_at is not null or slot.status = 'cancelled' then raise exception 'NO_SESSION'; end if;
  if not slot.opened_by_coach or slot.coach_user is distinct from me then raise exception 'FORBIDDEN'; end if;
  if (slot.lesson_date + slot.start_time) at time zone 'Asia/Bangkok' <= now() then raise exception 'STARTED'; end if;
  if exists (select 1 from public.lesson_bookings b where b.slot_id = slot.id and b.status not in ('cancelled', 'late_cancelled', 'closed')) then
    raise exception 'HAS_BOOKINGS';
  end if;

  update public.lesson_slots set status = 'cancelled', archived_at = now(), updated_by = me where id = slot.id;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (slot.club_id, me, 'lesson_slot.removed_by_coach', 'lesson_slots', slot.id,
    jsonb_build_object('status', slot.status), jsonb_build_object('status', 'cancelled'),
    jsonb_build_object('source', 'rpc.coach_remove_lesson_slot'));
  return json_build_object('id', slot.id);
end;
$$;

revoke all on function public.coach_open_lesson_slot(uuid, date, time, time, integer, uuid, text, text) from public, anon;
grant execute on function public.coach_open_lesson_slot(uuid, date, time, time, integer, uuid, text, text) to authenticated, service_role;
revoke all on function public.coach_remove_lesson_slot(uuid) from public, anon;
grant execute on function public.coach_remove_lesson_slot(uuid) to authenticated, service_role;
