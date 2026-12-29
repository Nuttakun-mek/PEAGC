-- A group keeps score from its own link (QR on the group's card), without signing in.
--
--   event_score_links   one secret link per pairing group. It opens only that group, only on the day
--                       of play (and the day after, like signed-in scoring), and only while the
--                       competition lets players keep score. Staff can switch it off or replace it.
--   sign_group_cards    after the round everybody in the group signs with the last four digits of
--                       their own phone: one signature confirms their own card as the player and the
--                       others' as the marker. A card with both is confirmed, as before.
--   competitions.scorer_mode   who types the scores, chosen per competition
--                            group  everybody in the group, for everybody in it (as it has worked so far)
--                            one    one person per group (event_pairing_groups.scorer_registration_id) for
--                                   the whole group; until staff name somebody the group works like "group"
--                            own    everybody only their own card
--                       Scoring staff can always type every card.
--   golf_course_tees.yards   optional distance per hole, shown while scoring
--
-- The three link functions are for the server only (service_role). save_live_hole and
-- submit_live_card do what they did; their body moved so links use the same code.

alter table public.golf_course_tees add column if not exists yards smallint[];
create or replace function public._valid_hole_yards(p smallint[])
returns boolean language sql immutable set search_path = '' as $$
  select p is null or (coalesce(cardinality(p) = 18 and array_ndims(p) = 1, false)
    and not exists (select 1 from unnest(p) v where v is null or v < 50 or v > 800));
$$;
alter table public.golf_course_tees drop constraint if exists golf_course_tees_yards_check;
alter table public.golf_course_tees add constraint golf_course_tees_yards_check check (public._valid_hole_yards(yards));

alter table public.competitions add column if not exists scorer_mode text not null default 'group';
alter table public.competitions drop constraint if exists competitions_scorer_mode_check;
alter table public.competitions add constraint competitions_scorer_mode_check check (scorer_mode in ('group', 'one', 'own'));
-- No foreign key on purpose. Registrations already point at their group; a second link between the
-- same two tables would make every query that reads a registration together with its group ambiguous
-- (the API answers with an error), the live site included. _group_scorer only accepts somebody who is
-- in the group, so the id of a deleted registration simply counts as "nobody named".
alter table public.event_pairing_groups add column if not exists scorer_registration_id uuid;

create table if not exists public.event_score_links (
  pairing_group_id uuid primary key references public.event_pairing_groups(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  enabled boolean not null default true,
  sign_failures integer not null default 0,
  sign_locked_until timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists event_score_links_event_idx on public.event_score_links (event_id);
drop trigger if exists set_event_score_links_updated_at on public.event_score_links;
create trigger set_event_score_links_updated_at before update on public.event_score_links
  for each row execute function public.set_updated_at();

alter table public.event_score_links enable row level security;
revoke all on public.event_score_links from anon, authenticated;
grant select, insert, update, delete on public.event_score_links to authenticated;
grant all on public.event_score_links to service_role;
drop policy if exists "event_score_links_staff" on public.event_score_links;
create policy "event_score_links_staff" on public.event_score_links for all to authenticated
  using (public._is_scoring_staff(club_id))
  with check (
    public._is_scoring_staff(club_id)
    and exists (
      select 1 from public.event_pairing_groups g
      where g.id = event_score_links.pairing_group_id and g.event_id = event_score_links.event_id and g.club_id = event_score_links.club_id
    )
  );

-- Who signed a card from the group link (cascade, not set null: confirmations are never updated).
alter table public.score_entry_confirmations
  add column if not exists confirmed_by_registration_id uuid references public.event_registrations(id) on delete cascade;

-- ---------- who may type whose card ----------
-- The person staff named for this group, as long as they are still in it.
create or replace function public._group_scorer(p_group uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select r.id from public.event_pairing_groups g
  join public.event_registrations r on r.id = g.scorer_registration_id and r.pairing_group_id = g.id
  where g.id = p_group and public._event_seat_status(r.status);
$$;
revoke all on function public._group_scorer(uuid) from public, anon, authenticated;

create or replace function public._may_keep_score(p_scorer uuid, p_player uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.event_registrations p
    join public.event_registrations s on s.id = p_scorer and s.event_id = p.event_id and public._event_seat_status(s.status)
    join public.competitions c on c.event_id = p.event_id
    where p.id = p_player
      and case
        when c.scorer_mode = 'own' then s.id = p.id
        when c.scorer_mode = 'one' and public._group_scorer(p.pairing_group_id) is not null then s.id = public._group_scorer(p.pairing_group_id)
        else s.id = p.id or (p.pairing_group_id is not null and s.pairing_group_id = p.pairing_group_id)
      end
  );
$$;
revoke all on function public._may_keep_score(uuid, uuid) from public, anon, authenticated;

-- Signed-in scoring: as before, with the rule above for members.
create or replace function public._live_card_access(p_registration uuid)
returns text language plpgsql stable security definer set search_path to 'public' as $$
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
      and public._may_keep_score(mine.id, v_reg.id)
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

-- saved, invalid (not in this group), not-allowed. p_registration null: nobody in particular.
create or replace function public.set_group_scorer(p_group uuid, p_registration uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_group public.event_pairing_groups;
begin
  select * into v_group from public.event_pairing_groups where id = p_group for update;
  if v_group.id is null or not public._is_scoring_staff(v_group.club_id) then return 'not-allowed'; end if;
  if p_registration is not null and not exists (
    select 1 from public.event_registrations r where r.id = p_registration and r.pairing_group_id = p_group and public._event_seat_status(r.status)
  ) then return 'invalid'; end if;
  if v_group.scorer_registration_id is not distinct from p_registration then return 'saved'; end if;
  update public.event_pairing_groups set scorer_registration_id = p_registration, updated_by = auth.uid() where id = p_group;
  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  values (v_group.club_id, auth.uid(), 'event_pairing.scorer_set', 'event_pairing_groups', p_group,
          jsonb_build_object('scorer_registration_id', v_group.scorer_registration_id), jsonb_build_object('scorer_registration_id', p_registration),
          jsonb_build_object('event_id', v_group.event_id, 'group_no', v_group.group_no));
  return 'saved';
end;
$$;
revoke all on function public.set_group_scorer(uuid, uuid) from public, anon;
grant execute on function public.set_group_scorer(uuid, uuid) to authenticated, service_role;

-- ---------- the working card (shared by signed-in scoring and links) ----------
create or replace function public._write_live_hole(p_registration uuid, p_hole integer, p_strokes integer, p_pickup boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  v_reg public.event_registrations;
  v_competition uuid;
  v_card public.live_score_cards;
  v_pickup boolean := coalesce(p_pickup, false) and p_strokes is null;
begin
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
    return;
  end if;

  update public.live_score_cards
  set strokes[p_hole] = p_strokes::smallint,
      pickups[p_hole] = v_pickup,
      submitted_entry_id = null,
      updated_at = now(),
      updated_by = auth.uid()
  where event_registration_id = v_reg.id;
end;
$$;
revoke all on function public._write_live_hole(uuid, integer, integer, boolean) from public, anon, authenticated;

create or replace function public._hand_in_live_card(p_registration uuid, p_source text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare
  v_card public.live_score_cards;
  v_latest uuid;
  v_entry uuid;
begin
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
    jsonb_build_object('registration_id', p_registration, 'competition_id', v_card.competition_id, 'source', p_source)
  );

  return json_build_object('status', 'submitted', 'entry_id', v_entry);
end;
$$;
revoke all on function public._hand_in_live_card(uuid, text) from public, anon, authenticated;

create or replace function public.save_live_hole(p_registration uuid, p_hole integer, p_strokes integer, p_pickup boolean)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v_access text;
begin
  if p_hole is null or p_hole not between 1 and 18 or (p_strokes is not null and p_strokes not between 1 and 20) then
    return json_build_object('status', 'invalid');
  end if;
  v_access := public._live_card_access(p_registration);
  if v_access <> 'ok' then
    return json_build_object('status', v_access);
  end if;
  perform public._write_live_hole(p_registration, p_hole, p_strokes, p_pickup);
  return json_build_object('status', 'saved');
end;
$$;

create or replace function public.submit_live_card(p_registration uuid)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v_access text;
begin
  v_access := public._live_card_access(p_registration);
  if v_access <> 'ok' then
    return json_build_object('status', v_access);
  end if;
  return public._hand_in_live_card(p_registration, 'db.submit_live_card');
end;
$$;

-- ---------- the link ----------
-- ok, not-found, off (switched off by staff), early (before the day), closed
-- scorer: the person named for the group, in mode "one"; null = everybody in the group may type
drop function if exists public.score_link_open(uuid);
create function public.score_link_open(p_token uuid)
returns table (state text, event_id uuid, pairing_group_id uuid, competition_id uuid, scorer_mode text, scorer uuid)
language sql stable security definer set search_path = '' as $$
  select case
           when not l.enabled then 'off'
           when e.archived_at is not null or e.status in ('draft', 'cancelled') then 'closed'
           when e.event_date > (now() at time zone 'Asia/Bangkok')::date then 'early'
           when e.event_date < (now() at time zone 'Asia/Bangkok')::date - 1
             or c.id is null or c.status <> 'scoring' or not c.player_scoring then 'closed'
           else 'ok'
         end,
         l.event_id, l.pairing_group_id, c.id, coalesce(c.scorer_mode, 'group'),
         case when c.scorer_mode = 'one' then public._group_scorer(l.pairing_group_id) end
  from public.event_score_links l
  join public.events e on e.id = l.event_id
  left join public.competitions c on c.event_id = l.event_id
  where l.token = p_token;
$$;
revoke all on function public.score_link_open(uuid) from public, anon, authenticated;
grant execute on function public.score_link_open(uuid) to service_role;

-- The last four digits of a player's own phone stand in for a signature or a sign-in.
-- ok, wrong-pin, pin-locked (10 wrong in the group: 15 minutes), no-phone, not-found.
-- A right one does not clear the count, or somebody could try a group-mate's digits without end.
create or replace function public._score_link_pin(p_token uuid, p_person uuid, p_pin text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_link public.event_score_links;
  v_person public.event_registrations;
  v_phones text[];
begin
  select * into v_link from public.event_score_links where token = p_token;
  if v_link.pairing_group_id is null then return 'not-found'; end if;
  if v_link.sign_locked_until > now() then return 'pin-locked'; end if;
  select * into v_person from public.event_registrations r
  where r.id = p_person and r.pairing_group_id = v_link.pairing_group_id and public._event_seat_status(r.status);
  if v_person.id is null then return 'not-found'; end if;
  select array_agg(right(x.phone, 4)) into v_phones from (
    select public.lesson_norm_phone(n.phone) as phone from public.event_entries n where n.registration_id = v_person.id
    union all
    select public.lesson_norm_phone(m.phone) from public.members m where m.id = v_person.member_id
  ) x where char_length(x.phone) >= 9;
  if v_phones is null then return 'no-phone'; end if;
  if coalesce(btrim(p_pin) = any (v_phones), false) then return 'ok'; end if;
  update public.event_score_links set
    sign_failures = case when sign_failures >= 9 then 0 else sign_failures + 1 end,
    sign_locked_until = case when sign_failures >= 9 then now() + interval '15 minutes' end
  where pairing_group_id = v_link.pairing_group_id;
  return 'wrong-pin';
end;
$$;
revoke all on function public._score_link_pin(uuid, uuid, text) from public, anon, authenticated;

-- The player must be in the link's group and the card not confirmed yet. Where not everybody may
-- type every card, the phone says who is typing: who (nobody given), wrong-pin, pin-locked,
-- no-phone, not-allowed.
drop function if exists public._score_link_card(uuid, uuid);
create or replace function public._score_link_card(p_token uuid, p_registration uuid, p_scorer uuid, p_pin text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_link record;
  v_pin text;
begin
  select * into v_link from public.score_link_open(p_token);
  if v_link.state is null then return 'not-found'; end if;
  if v_link.state <> 'ok' then return 'closed'; end if;
  if not exists (
    select 1 from public.event_registrations r
    where r.id = p_registration and r.pairing_group_id = v_link.pairing_group_id and public._event_seat_status(r.status)
  ) then return 'not-found'; end if;
  if v_link.scorer_mode = 'own' or v_link.scorer is not null then
    if p_scorer is null then return 'who'; end if;
    v_pin := public._score_link_pin(p_token, p_scorer, p_pin);
    if v_pin <> 'ok' then return v_pin; end if;
    if not public._may_keep_score(p_scorer, p_registration) then return 'not-allowed'; end if;
  end if;
  if exists (
    select 1 from public.verified_scores v where v.competition_id = v_link.competition_id and v.event_registration_id = p_registration
  ) then return 'locked'; end if;
  return 'ok';
end;
$$;
revoke all on function public._score_link_card(uuid, uuid, uuid, text) from public, anon, authenticated;

-- "It is me who types" on a phone: checked once, then sent along with every hole.
-- ok, wrong-pin, pin-locked, no-phone, not-allowed (somebody else was named), not-found, closed
create or replace function public.link_scorer_check(p_token uuid, p_scorer uuid, p_pin text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_link record;
  v_pin text;
begin
  select * into v_link from public.score_link_open(p_token);
  if v_link.state is null then return 'not-found'; end if;
  if v_link.state <> 'ok' then return 'closed'; end if;
  if v_link.scorer is not null and v_link.scorer <> p_scorer then return 'not-allowed'; end if;
  v_pin := public._score_link_pin(p_token, p_scorer, p_pin);
  return v_pin;
end;
$$;
revoke all on function public.link_scorer_check(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.link_scorer_check(uuid, uuid, text) to service_role;

drop function if exists public.link_save_hole(uuid, uuid, integer, integer, boolean);
create or replace function public.link_save_hole(
  p_token uuid, p_registration uuid, p_hole integer, p_strokes integer, p_pickup boolean, p_scorer uuid default null, p_pin text default null
)
returns json language plpgsql security definer set search_path = '' as $$
declare v_access text;
begin
  if p_hole is null or p_hole not between 1 and 18 or (p_strokes is not null and p_strokes not between 1 and 20) then
    return json_build_object('status', 'invalid');
  end if;
  v_access := public._score_link_card(p_token, p_registration, p_scorer, p_pin);
  if v_access <> 'ok' then return json_build_object('status', v_access); end if;
  perform public._write_live_hole(p_registration, p_hole, p_strokes, p_pickup);
  return json_build_object('status', 'saved');
end;
$$;
revoke all on function public.link_save_hole(uuid, uuid, integer, integer, boolean, uuid, text) from public, anon, authenticated;
grant execute on function public.link_save_hole(uuid, uuid, integer, integer, boolean, uuid, text) to service_role;

drop function if exists public.link_submit_card(uuid, uuid);
create or replace function public.link_submit_card(p_token uuid, p_registration uuid, p_scorer uuid default null, p_pin text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare v_access text;
begin
  v_access := public._score_link_card(p_token, p_registration, p_scorer, p_pin);
  if v_access <> 'ok' then return json_build_object('status', v_access); end if;
  return public._hand_in_live_card(p_registration, 'db.link_submit_card');
end;
$$;
revoke all on function public.link_submit_card(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.link_submit_card(uuid, uuid, uuid, text) to service_role;

-- One signature for the whole group. status: signed (with signed / verified / waiting counts),
-- wrong-pin, locked (10 wrong pins: 15 minutes), no-phone, nothing, closed, not-found.
create or replace function public.sign_group_cards(p_token uuid, p_signer uuid, p_pin text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_link public.event_score_links;
  v_open record;
  v_signer public.event_registrations;
  v_pin text;
  v_card record;
  v_role text;
  v_signed integer := 0;
  v_verified integer := 0;
  v_waiting integer := 0;
begin
  select * into v_link from public.event_score_links where token = p_token for update;
  if v_link.pairing_group_id is null then return json_build_object('status', 'not-found'); end if;
  select * into v_open from public.score_link_open(p_token);
  if v_open.state <> 'ok' then return json_build_object('status', 'closed'); end if;
  v_pin := public._score_link_pin(p_token, p_signer, p_pin);
  if v_pin <> 'ok' then return json_build_object('status', case v_pin when 'pin-locked' then 'locked' else v_pin end); end if;
  select * into v_signer from public.event_registrations where id = p_signer;

  -- serialise with confirm_score_entry
  perform 1 from public.competitions where id = v_open.competition_id for update;
  for v_card in
    select r.id as registration_id, e.id as entry_id, e.club_id,
           (e.id is null or w.changed or exists (
              select 1 from generate_subscripts(e.strokes, 1) i where e.strokes[i] is null and not e.pickups[i]
            )) as open
    from public.event_registrations r
    left join lateral (
      select s.id, s.club_id, s.strokes, s.pickups from public.score_entries s
      where s.event_registration_id = r.id and s.competition_id = v_open.competition_id
      order by s.created_at desc, s.id desc limit 1
    ) e on true
    -- holes typed after the card was handed in: hand it in again before anybody signs it
    left join lateral (
      select true as changed from public.live_score_cards c where c.event_registration_id = r.id and c.submitted_entry_id is null
    ) w on true
    where r.pairing_group_id = v_link.pairing_group_id and public._event_seat_status(r.status)
      and not exists (
        select 1 from public.verified_scores v where v.competition_id = v_open.competition_id and v.event_registration_id = r.id
      )
  loop
    if v_card.open then
      v_waiting := v_waiting + 1;
      continue;
    end if;
    v_role := case when v_card.registration_id = v_signer.id then 'player' else 'marker' end;
    insert into public.score_entry_confirmations (
      club_id, competition_id, score_entry_id, event_registration_id, role, confirmed_by_member_id, confirmed_by_registration_id, recorded_by_staff
    ) values (
      v_card.club_id, v_open.competition_id, v_card.entry_id, v_card.registration_id, v_role, v_signer.member_id, v_signer.id, false
    ) on conflict (score_entry_id, role) do nothing;
    if found then v_signed := v_signed + 1; end if;
    if (select count(*) from public.score_entry_confirmations x where x.score_entry_id = v_card.entry_id) = 2 then
      insert into public.verified_scores (club_id, competition_id, event_registration_id, score_entry_id, verified_at)
      values (v_card.club_id, v_open.competition_id, v_card.registration_id, v_card.entry_id, now())
      on conflict (competition_id, event_registration_id)
      do update set score_entry_id = excluded.score_entry_id, verified_at = excluded.verified_at, verified_by = null;
      v_verified := v_verified + 1;
    end if;
  end loop;
  if v_signed = 0 and v_verified = 0 then
    return json_build_object('status', 'nothing', 'waiting', v_waiting);
  end if;
  insert into public.audit_logs (club_id, action, entity_type, entity_id, after_data, metadata)
  values (v_link.club_id, 'score.signed_from_link', 'event_registrations', v_signer.id,
          jsonb_build_object('signed', v_signed, 'verified', v_verified),
          jsonb_build_object('event_id', v_link.event_id, 'pairing_group_id', v_link.pairing_group_id, 'competition_id', v_open.competition_id));
  return json_build_object('status', 'signed', 'signed', v_signed, 'verified', v_verified, 'waiting', v_waiting);
end;
$$;
revoke all on function public.sign_group_cards(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.sign_group_cards(uuid, uuid, text) to service_role;

-- Staff take the signed paper cards of a whole group at once: how many were confirmed now.
create or replace function public.confirm_group_cards(p_group uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_group public.event_pairing_groups;
  v_card record;
  v_done integer := 0;
begin
  select * into v_group from public.event_pairing_groups where id = p_group;
  if v_group.id is null or not public._is_scoring_staff(v_group.club_id) then raise exception 'NOT_ALLOWED' using errcode = 'P0001'; end if;
  for v_card in
    select e.id
    from public.event_registrations r
    join public.competitions c on c.event_id = r.event_id
    join lateral (
      select s.id, s.strokes, s.pickups from public.score_entries s
      where s.event_registration_id = r.id and s.competition_id = c.id
      order by s.created_at desc, s.id desc limit 1
    ) e on true
    where r.pairing_group_id = p_group and public._event_seat_status(r.status)
      and not exists (select 1 from generate_subscripts(e.strokes, 1) i where e.strokes[i] is null and not e.pickups[i])
      and not exists (select 1 from public.live_score_cards w where w.event_registration_id = r.id and w.submitted_entry_id is null)
      and not exists (select 1 from public.verified_scores v where v.competition_id = c.id and v.event_registration_id = r.id)
  loop
    perform public.confirm_score_entry(v_card.id, 'player');
    perform public.confirm_score_entry(v_card.id, 'marker');
    v_done := v_done + 1;
  end loop;
  return v_done;
end;
$$;
revoke all on function public.confirm_group_cards(uuid) from public, anon;
grant execute on function public.confirm_group_cards(uuid) to authenticated, service_role;
