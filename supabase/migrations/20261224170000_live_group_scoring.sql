-- Players keep score for their own group on a phone, hole by hole, and the public leaderboard
-- shows the round as it is played.
--
--   competitions.player_scoring      staff switch: group members may keep score (default off)
--   competitions.live_board_hidden   staff switch: hide the live standings until results are out
--   live_score_cards                 one working card per player, changed one hole at a time.
--                                    It never reaches a leaderboard as a result: "ส่งการ์ด" copies
--                                    it into score_entries (source 'live'), and from there the
--                                    usual player + marker confirmation makes it the verified score.
--
-- Who may write a player's working card: the player, anyone seated in the same pairing group, or
-- scoring staff. Only while the competition is in 'scoring', player scoring is on, the event is
-- today or yesterday (Bangkok), and the player has no verified score yet.

alter table public.competitions add column if not exists player_scoring boolean not null default false;
alter table public.competitions add column if not exists live_board_hidden boolean not null default false;

alter table public.score_entries drop constraint if exists score_entries_source_check;
alter table public.score_entries add constraint score_entries_source_check
  check (source in ('manual', 'ocr', 'import', 'live'));

create table if not exists public.live_score_cards (
  event_registration_id uuid primary key references public.event_registrations(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete cascade,
  competition_id uuid not null references public.competitions(id) on delete cascade,
  strokes smallint[] not null default array_fill(null::smallint, array[18]) check (cardinality(strokes) = 18),
  pickups boolean[] not null default array_fill(false, array[18]) check (cardinality(pickups) = 18),
  -- The card copied into score_entries by the last "ส่งการ์ด"; cleared when a hole changes after it.
  submitted_entry_id uuid references public.score_entries(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

create index if not exists live_score_cards_competition_idx on public.live_score_cards (competition_id);

alter table public.live_score_cards enable row level security;
revoke all on public.live_score_cards from anon, authenticated;
grant select on public.live_score_cards to authenticated;
grant all on public.live_score_cards to service_role;

drop policy if exists "live_score_cards_select_staff" on public.live_score_cards;
create policy "live_score_cards_select_staff" on public.live_score_cards for select to authenticated
using (public._is_scoring_staff(club_id));

-- ---------- who may keep this player's score ----------
-- Returns 'ok', or the reason it is refused: not-found, closed, not-allowed, locked.
create or replace function public._live_card_access(p_registration uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_reg public.event_registrations;
  v_event public.events;
  v_competition public.competitions;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  if auth.uid() is null then
    return 'not-allowed';
  end if;
  select * into v_reg from public.event_registrations where id = p_registration;
  if v_reg.id is null or not public._event_seat_status(v_reg.status) then
    return 'not-found';
  end if;
  select * into v_event from public.events where id = v_reg.event_id;
  select * into v_competition from public.competitions where event_id = v_reg.event_id;
  if v_competition.id is null or v_competition.status <> 'scoring' or not v_competition.player_scoring
     or v_event.archived_at is not null or v_event.event_date not between v_today - 1 and v_today then
    return 'closed';
  end if;

  if not public._is_scoring_staff(v_reg.club_id) and not exists (
    select 1
    from public.members m
    join public.event_registrations mine on mine.member_id = m.id and mine.event_id = v_reg.event_id
    where m.user_id = auth.uid()
      and m.club_id = v_reg.club_id
      and m.archived_at is null
      and public._event_seat_status(mine.status)
      and (mine.id = v_reg.id or (v_reg.pairing_group_id is not null and mine.pairing_group_id = v_reg.pairing_group_id))
  ) then
    return 'not-allowed';
  end if;

  if exists (
    select 1 from public.verified_scores v
    where v.competition_id = v_competition.id and v.event_registration_id = v_reg.id
  ) then
    return 'locked';
  end if;
  return 'ok';
end;
$$;

revoke all on function public._live_card_access(uuid) from public, anon;
grant execute on function public._live_card_access(uuid) to authenticated, service_role;

-- ---------- save one hole ----------
-- p_strokes null + p_pickup false clears the hole. Returns {status}: saved, invalid, or a refusal
-- from _live_card_access.
create or replace function public.save_live_hole(p_registration uuid, p_hole integer, p_strokes integer, p_pickup boolean)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_access text;
  v_reg public.event_registrations;
  v_competition uuid;
  v_card public.live_score_cards;
  v_pickup boolean := coalesce(p_pickup, false) and p_strokes is null;
begin
  if p_hole is null or p_hole not between 1 and 18 or (p_strokes is not null and p_strokes not between 1 and 20) then
    return json_build_object('status', 'invalid');
  end if;
  v_access := public._live_card_access(p_registration);
  if v_access <> 'ok' then
    return json_build_object('status', v_access);
  end if;

  select * into v_reg from public.event_registrations where id = p_registration;
  select id into v_competition from public.competitions where event_id = v_reg.event_id;

  -- A new working card starts from the player's latest card (staff-entered or handed in), so
  -- carrying on from it never drops the other holes.
  insert into public.live_score_cards (event_registration_id, club_id, competition_id, strokes, pickups, submitted_entry_id, updated_by)
  select v_reg.id, v_reg.club_id, v_competition,
         coalesce(e.strokes, array_fill(null::smallint, array[18])),
         coalesce(e.pickups, array_fill(false, array[18])),
         e.id, auth.uid()
  from (select 1) as one
  left join lateral (
    select x.id, x.strokes, x.pickups from public.score_entries x
    where x.event_registration_id = v_reg.id and x.competition_id = v_competition
    order by x.created_at desc, x.id desc
    limit 1
  ) e on true
  on conflict (event_registration_id) do nothing;

  select * into v_card from public.live_score_cards where event_registration_id = v_reg.id for update;
  if v_card.strokes[p_hole] is not distinct from p_strokes::smallint and v_card.pickups[p_hole] = v_pickup then
    return json_build_object('status', 'saved');
  end if;

  update public.live_score_cards
  set strokes[p_hole] = p_strokes::smallint,
      pickups[p_hole] = v_pickup,
      submitted_entry_id = null,
      updated_at = now(),
      updated_by = auth.uid()
  where event_registration_id = v_reg.id;

  return json_build_object('status', 'saved');
end;
$$;

revoke all on function public.save_live_hole(uuid, integer, integer, boolean) from public, anon;
grant execute on function public.save_live_hole(uuid, integer, integer, boolean) to authenticated, service_role;

-- ---------- hand in the card ----------
-- Copies the working card into score_entries once every hole has strokes or a pickup. Returns
-- {status, entry_id}: submitted, unchanged (already handed in as it is), incomplete, or a refusal.
create or replace function public.submit_live_card(p_registration uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_access text;
  v_card public.live_score_cards;
  v_latest uuid;
  v_entry uuid;
begin
  v_access := public._live_card_access(p_registration);
  if v_access <> 'ok' then
    return json_build_object('status', v_access);
  end if;

  select * into v_card from public.live_score_cards where event_registration_id = p_registration for update;
  if v_card.event_registration_id is null then
    return json_build_object('status', 'incomplete');
  end if;
  if exists (
    select 1 from generate_subscripts(v_card.strokes, 1) as i
    where v_card.strokes[i] is null and not v_card.pickups[i]
  ) then
    return json_build_object('status', 'incomplete');
  end if;

  select e.id into v_latest
  from public.score_entries e
  where e.event_registration_id = p_registration and e.competition_id = v_card.competition_id
  order by e.created_at desc, e.id desc
  limit 1;
  if v_card.submitted_entry_id is not null and v_card.submitted_entry_id = v_latest then
    return json_build_object('status', 'unchanged', 'entry_id', v_latest);
  end if;

  insert into public.score_entries (club_id, competition_id, event_registration_id, source, strokes, pickups, note, created_by)
  values (v_card.club_id, v_card.competition_id, p_registration, 'live', v_card.strokes, v_card.pickups, 'กรอกโดยก๊วน', auth.uid())
  returning id into v_entry;

  update public.live_score_cards set submitted_entry_id = v_entry where event_registration_id = p_registration;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (
    v_card.club_id, auth.uid(), 'score.live_submitted', 'score_entries', v_entry,
    jsonb_build_object('strokes', v_card.strokes, 'pickups', v_card.pickups),
    jsonb_build_object('registration_id', p_registration, 'competition_id', v_card.competition_id, 'source', 'db.submit_live_card')
  );

  return json_build_object('status', 'submitted', 'entry_id', v_entry);
end;
$$;

revoke all on function public.submit_live_card(uuid) from public, anon;
grant execute on function public.submit_live_card(uuid) to authenticated, service_role;

-- ---------- the caller's groups that keep score now ----------
-- One row per player the caller may keep score for (themself and their group-mates).
create or replace function public.my_live_scoring()
returns table (event_id uuid, event_registration_id uuid, is_me boolean)
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select r.id, r.event_id, r.pairing_group_id
    from public.members m
    join public.event_registrations r on r.member_id = m.id
    join public.events ev on ev.id = r.event_id
    join public.competitions c on c.event_id = r.event_id
    where m.user_id = auth.uid()
      and m.archived_at is null
      and public._event_seat_status(r.status)
      and c.status = 'scoring'
      and c.player_scoring
      and ev.archived_at is null
      and ev.event_date between (now() at time zone 'Asia/Bangkok')::date - 1 and (now() at time zone 'Asia/Bangkok')::date
  )
  select distinct r.event_id, r.id, r.id = mine.id
  from mine
  join public.event_registrations r
    on r.event_id = mine.event_id
   and (r.id = mine.id or (mine.pairing_group_id is not null and r.pairing_group_id = mine.pairing_group_id))
  where public._event_seat_status(r.status);
$$;

revoke all on function public.my_live_scoring() from public, anon;
grant execute on function public.my_live_scoring() to authenticated, service_role;
