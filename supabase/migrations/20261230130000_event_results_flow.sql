-- The end of a competition: announcing the draw, choosing the athletes, and removing the personal
-- data of entrants who never joined the club.
--
--   events.pairing_published_at     the start list is public from here on
--   events.selection_*              this event picks people (e.g. the club team): how many places,
--                                   and when the result was announced
--   event_selections                the result per entrant: selected, reserve or not_selected. Members
--                                   see their own only after it is announced.
--   erase_event_entries             90 days after the event (or by hand after 7) the details of
--                                   entrants without a member account are emptied; scores stay

-- "ส่งกลับให้แก้ไข" on a membership application writes this type; the list never had it, so that
-- notice was refused by the database.
alter table public.member_notifications drop constraint if exists member_notifications_notification_type_check;
alter table public.member_notifications add constraint member_notifications_notification_type_check check (notification_type in (
  'member_approved', 'member_rejected', 'member_returned', 'lesson_reminder', 'event_update', 'lesson_update', 'lesson_offer', 'lesson_closure',
  'lesson_credit', 'coach_note', 'membership_expiring', 'membership_renewed', 'payment_update', 'points_update', 'event_reminder'
));

-- A member keeps seeing the competitions they entered. Until now an event could be read only while
-- its sign-up was open, so its name, day and result disappeared for the players once staff closed it.
-- The list comes from a function because the rules on event_registrations read events themselves:
-- a plain sub-query here would send the two sets of rules round in a circle. The (select ...) makes
-- the database work it out once per query, not once per event.
create or replace function public._my_event_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct r.event_id), '{}'::uuid[])
  from public.event_registrations r
  join public.members m on m.id = r.member_id
  where m.user_id = (select auth.uid()) and m.archived_at is null
$$;
revoke all on function public._my_event_ids() from public, anon;
grant execute on function public._my_event_ids() to authenticated;

drop policy if exists "events_select_own_registration" on public.events;
create policy "events_select_own_registration" on public.events for select to authenticated using (
  status <> 'draft' and id = any ((select public._my_event_ids())::uuid[])
);

alter table public.events
  add column if not exists pairing_published_at timestamptz,
  add column if not exists selection_enabled boolean not null default false,
  -- {"ชาย": {"main": 6, "reserve": 2}}; the key is '' when the event has no divisions
  add column if not exists selection_slots jsonb not null default '{}'::jsonb,
  add column if not exists selection_published_at timestamptz,
  add column if not exists selection_published_by uuid references auth.users(id) on delete set null;
alter table public.events drop constraint if exists events_selection_slots_check;
alter table public.events add constraint events_selection_slots_check check (jsonb_typeof(selection_slots) = 'object');

create table if not exists public.event_selections (
  registration_id uuid primary key references public.event_registrations(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  result text not null check (result in ('selected', 'reserve', 'not_selected')),
  note text check (note is null or char_length(note) <= 500),  -- the entrant reads this
  position smallint check (position is null or position between 1 and 999),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz not null default now()
);
create index if not exists event_selections_event_idx on public.event_selections (event_id, result, position);

alter table public.event_selections enable row level security;
revoke all on public.event_selections from anon, authenticated;
grant select on public.event_selections to authenticated;
grant all on public.event_selections to service_role;
drop policy if exists "event_selections_select_staff" on public.event_selections;
create policy "event_selections_select_staff" on public.event_selections for select to authenticated
  using (public._is_event_staff(club_id) or public._is_scoring_staff(club_id));
drop policy if exists "event_selections_select_own" on public.event_selections;
create policy "event_selections_select_own" on public.event_selections for select to authenticated using (
  exists (
    select 1 from public.event_registrations r join public.members m on m.id = r.member_id
    where r.id = event_selections.registration_id and m.user_id = (select auth.uid()) and m.archived_at is null
  )
  and exists (select 1 from public.events e where e.id = event_selections.event_id and e.selection_published_at is not null)
);

-- One notice per registration and text: announcing again after a change tells only those affected.
-- It opens the member's own page of the competition, where their group and result stand first.
create or replace function public._notify_registration(p_registration uuid, p_trigger text, p_subject text, p_body text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_reg public.event_registrations;
begin
  select * into v_reg from public.event_registrations where id = p_registration;
  if v_reg.member_id is null then return false; end if;
  if (
    select n.body from public.member_notifications n
    where n.member_id = v_reg.member_id and n.notification_type = 'event_update'
      and n.metadata->>'trigger' = p_trigger and n.metadata->>'registration_id' = p_registration::text
    order by n.created_at desc limit 1
  ) is not distinct from p_body then return false; end if;
  insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body, status, metadata, created_by)
  values (v_reg.club_id, v_reg.member_id, 'system', 'event_update', p_subject, p_body, 'queued',
          jsonb_build_object('event_id', v_reg.event_id, 'registration_id', p_registration::text, 'trigger', p_trigger, 'link', '/member/events/' || p_registration::text),
          (select auth.uid()));
  return true;
end;
$$;
revoke all on function public._notify_registration(uuid, text, text, text) from public, anon, authenticated;

-- ---------- the draw ----------
-- Returns how many members were told, or -1 when not allowed.
create or replace function public.publish_event_pairing(p_event uuid, p_on boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_event public.events;
  v_row record;
  v_told integer := 0;
begin
  select * into v_event from public.events where id = p_event and archived_at is null for update;
  if v_event.id is null or not public._is_event_staff(v_event.club_id) then return -1; end if;
  update public.events set pairing_published_at = case when p_on then now() end, updated_by = (select auth.uid()) where id = p_event;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (v_event.club_id, (select auth.uid()), case when p_on then 'event_pairing.published' else 'event_pairing.unpublished' end, 'events', p_event,
          jsonb_build_object('pairing_published_at', v_event.pairing_published_at), jsonb_build_object('published', p_on),
          jsonb_build_object('event_id', p_event));
  if not p_on or v_event.event_date < (now() at time zone 'Asia/Bangkok')::date then return 0; end if;
  for v_row in
    select r.id, g.group_no, g.tee_time, g.start_hole
    from public.event_registrations r join public.event_pairing_groups g on g.id = r.pairing_group_id
    where r.event_id = p_event and r.member_id is not null and public._event_seat_status(r.status)
  loop
    if public._notify_registration(v_row.id, 'event.pairing_published', 'ประกาศก๊วน: ' || v_event.name,
      'ก๊วน ' || v_row.group_no::text
        || coalesce(' ออกตัว ' || to_char(v_row.tee_time, 'HH24:MI') || ' น.', '')
        || ' เริ่มหลุม ' || v_row.start_hole::text) then
      v_told := v_told + 1;
    end if;
  end loop;
  return v_told;
end;
$$;
revoke all on function public.publish_event_pairing(uuid, boolean) from public, anon;
grant execute on function public.publish_event_pairing(uuid, boolean) to authenticated, service_role;

-- ---------- choosing the athletes ----------
create or replace function public.set_event_selection(p_event uuid, p_enabled boolean, p_slots jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare v_event public.events;
begin
  select * into v_event from public.events where id = p_event and archived_at is null for update;
  if v_event.id is null or not public._is_event_staff(v_event.club_id) then return 'not-allowed'; end if;
  if jsonb_typeof(coalesce(p_slots, '{}'::jsonb)) <> 'object' or exists (
    select 1 from jsonb_each(coalesce(p_slots, '{}'::jsonb)) s
    where jsonb_typeof(s.value) <> 'object'
      or coalesce(s.value->>'main', '0') !~ '^[0-9]{1,3}$' or coalesce(s.value->>'reserve', '0') !~ '^[0-9]{1,3}$'
  ) then return 'invalid'; end if;
  update public.events set selection_enabled = p_enabled, selection_slots = coalesce(p_slots, '{}'::jsonb), updated_by = (select auth.uid()) where id = p_event;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (v_event.club_id, (select auth.uid()), 'event_selection.settings', 'events', p_event,
          jsonb_build_object('enabled', v_event.selection_enabled, 'slots', v_event.selection_slots),
          jsonb_build_object('enabled', p_enabled, 'slots', coalesce(p_slots, '{}'::jsonb)), jsonb_build_object('event_id', p_event));
  return 'saved';
end;
$$;
revoke all on function public.set_event_selection(uuid, boolean, jsonb) from public, anon;
grant execute on function public.set_event_selection(uuid, boolean, jsonb) to authenticated, service_role;

-- p_rows: [{"registration_id", "result": "selected"|"reserve"|"not_selected"|null, "note", "position"}].
-- A null result clears that person. Returns the number of rows written, or -1 when not allowed.
create or replace function public.save_event_selections(p_event uuid, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_event public.events;
  v_row jsonb;
  v_reg uuid;
  v_done integer := 0;
begin
  select * into v_event from public.events where id = p_event and archived_at is null for update;
  if v_event.id is null or not public._is_event_staff(v_event.club_id) then return -1; end if;
  for v_row in select value from jsonb_array_elements(p_rows) loop
    select r.id into v_reg from public.event_registrations r
    where r.id = (v_row->>'registration_id')::uuid and r.event_id = p_event;
    if v_reg is null then continue; end if;
    if nullif(v_row->>'result', '') is null then
      delete from public.event_selections where registration_id = v_reg;
    else
      insert into public.event_selections (registration_id, club_id, event_id, result, note, position, decided_by)
      values (v_reg, v_event.club_id, p_event, v_row->>'result', nullif(btrim(v_row->>'note'), ''), (v_row->>'position')::smallint, (select auth.uid()))
      on conflict (registration_id) do update set
        result = excluded.result, note = excluded.note, position = excluded.position, decided_by = excluded.decided_by, decided_at = now();
    end if;
    v_done := v_done + 1;
  end loop;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (v_event.club_id, (select auth.uid()), 'event_selection.saved', 'events', p_event, jsonb_build_object('rows', p_rows), jsonb_build_object('event_id', p_event));
  return v_done;
end;
$$;
revoke all on function public.save_event_selections(uuid, jsonb) from public, anon;
grant execute on function public.save_event_selections(uuid, jsonb) to authenticated, service_role;

-- Returns how many members were told, or -1 when not allowed, -2 when nobody has been chosen yet.
create or replace function public.publish_event_selection(p_event uuid, p_on boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_event public.events;
  v_row record;
  v_told integer := 0;
begin
  select * into v_event from public.events where id = p_event and archived_at is null for update;
  if v_event.id is null or not public._is_event_staff(v_event.club_id) then return -1; end if;
  if p_on and not exists (select 1 from public.event_selections s where s.event_id = p_event and s.result = 'selected') then return -2; end if;
  update public.events set
    selection_published_at = case when p_on then now() end,
    selection_published_by = case when p_on then (select auth.uid()) end,
    updated_by = (select auth.uid())
  where id = p_event;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (v_event.club_id, (select auth.uid()), case when p_on then 'event_selection.published' else 'event_selection.unpublished' end, 'events', p_event,
          jsonb_build_object('selection_published_at', v_event.selection_published_at), jsonb_build_object('published', p_on),
          jsonb_build_object('event_id', p_event));
  if not p_on then return 0; end if;
  for v_row in
    select s.registration_id, s.result, s.position, s.note from public.event_selections s
    join public.event_registrations r on r.id = s.registration_id and r.member_id is not null
    where s.event_id = p_event
  loop
    if public._notify_registration(v_row.registration_id, 'event.selection_published', 'ประกาศผลคัดเลือก: ' || v_event.name,
      case v_row.result
        when 'selected' then 'คุณผ่านการคัดเลือกเป็นตัวจริง'
        when 'reserve' then 'คุณอยู่ในรายชื่อสำรอง' || coalesce(' ลำดับที่ ' || v_row.position::text, '')
        else 'ครั้งนี้คุณยังไม่ผ่านการคัดเลือก ขอบคุณที่ร่วมแข่งขัน'
      end || coalesce('. ' || v_row.note, '')) then
      v_told := v_told + 1;
    end if;
  end loop;
  return v_told;
end;
$$;
revoke all on function public.publish_event_selection(uuid, boolean) from public, anon;
grant execute on function public.publish_event_selection(uuid, boolean) to authenticated, service_role;

-- ---------- personal data of entrants who never joined ----------
create or replace function public.event_entry_keep_days()
returns integer language sql immutable as $$ select 90 $$;
grant execute on function public.event_entry_keep_days() to authenticated, service_role;

-- New names in a published result. p_names: {"<registration id>": "<name>"}
create or replace function public._board_with_names(p_board jsonb, p_names jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select p_board
    || jsonb_build_object('overall', coalesce((
         select jsonb_agg(case when p_names ? (x->>'id') then x || jsonb_build_object('name', p_names->>(x->>'id')) else x end order by o)
         from jsonb_array_elements(p_board->'overall') with ordinality as t(x, o)), '[]'::jsonb))
    || jsonb_build_object('flights', coalesce((
         select jsonb_agg(f || jsonb_build_object('players', coalesce((
             select jsonb_agg(case when p_names ? (x->>'id') then x || jsonb_build_object('name', p_names->>(x->>'id')) else x end order by o)
             from jsonb_array_elements(f->'players') with ordinality as p(x, o)), '[]'::jsonb)) order by fo)
         from jsonb_array_elements(p_board->'flights') with ordinality as t(f, fo)), '[]'::jsonb));
$$;
revoke all on function public._board_with_names(jsonb, jsonb) from public, anon, authenticated;

-- p_event null: every event that is due (daily job, server only). With an event: club admins may do
-- it by hand once the event is more than 7 days ago. Returns the number of entrants erased, or -1.
create or replace function public.erase_event_entries(p_event uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_event record;
  v_row record;
  v_names jsonb;
  v_label text;
  v_total integer := 0;
begin
  if p_event is null then
    if (select auth.uid()) is not null then return -1; end if;
  elsif (select auth.uid()) is not null and not exists (
    select 1 from public.events e join public.user_roles ur on ur.club_id = e.club_id
    where e.id = p_event and ur.user_id = (select auth.uid()) and ur.role_key in ('platform_owner', 'club_admin')
  ) then return -1;
  end if;

  for v_event in
    select e.id, e.club_id from public.events e
    where (p_event is null and e.event_date < v_today - public.event_entry_keep_days())
       or (e.id = p_event and e.event_date < v_today - 7)
  loop
    v_names := '{}'::jsonb;
    for v_row in
      select n.registration_id, n.ref from public.event_entries n
      join public.event_registrations r on r.id = n.registration_id and r.member_id is null
      where n.event_id = v_event.id and n.erased_at is null
      for update of n
    loop
      v_label := 'ผู้สมัคร ' || v_row.ref;
      v_names := v_names || jsonb_build_object(v_row.registration_id::text, v_label);
      update public.event_entries set
        employee_code = '-', title_prefix = null, first_name = 'ผู้สมัคร', last_name = v_row.ref, phone = '-',
        association_code = null, department = null, review_reason = null, access_token = gen_random_uuid(), erased_at = now()
      where registration_id = v_row.registration_id;
      update public.event_registrations set guest_name = v_label, note = null where id = v_row.registration_id;
      update public.event_prizes set guest_name = v_label where event_registration_id = v_row.registration_id and member_id is null;
      update public.payment_records set payer_name = null where event_registration_id = v_row.registration_id;
      update public.bank_statement_lines set description = null, counterparty = null
      where matched_payment_id in (select p.id from public.payment_records p where p.event_registration_id = v_row.registration_id);
      update public.audit_logs set
        before_data = case when before_data is null then null else '{"personal_data": "erased"}'::jsonb end,
        after_data = case when after_data is null then null else '{"personal_data": "erased"}'::jsonb end
      where entity_type = 'event_registrations' and entity_id = v_row.registration_id and action like 'event\_entry.%';
      v_total := v_total + 1;
    end loop;
    if v_names <> '{}'::jsonb then
      update public.leaderboard_snapshots s set rows = public._board_with_names(s.rows, v_names)
      where s.competition_id in (select c.id from public.competitions c where c.event_id = v_event.id) and jsonb_typeof(s.rows->'overall') = 'array';
      insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
      values (v_event.club_id, (select auth.uid()), 'event_entry.personal_data_erased', 'events', v_event.id,
              jsonb_build_object('count', (select count(*) from jsonb_object_keys(v_names))), jsonb_build_object('event_id', v_event.id));
    end if;
  end loop;
  return v_total;
end;
$$;
revoke all on function public.erase_event_entries(uuid) from public, anon;
grant execute on function public.erase_event_entries(uuid) to authenticated, service_role;
