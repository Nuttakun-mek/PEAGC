-- Round 3 (golf): playing conditions per competition, per-player tees and the club's handicap
-- rules.
--
--   competitions.pcc                  playing conditions calculation of the round (-1 .. +3,
--                                     default 0), entered by staff; lowers or raises every score
--                                     differential of that day: 113 / slope x (AGS - CR - PCC)
--   event_registrations.course_tee_id the player's own tee (e.g. ladies' red tee); null = the
--                                     event's default tee (events.course_tee_id). The tee must be
--                                     on the event's course; when the event moves to another
--                                     course the overrides that no longer fit are cleared.
--   club_handicap_settings            per club: exceptional score reduction on/off, soft/hard cap
--                                     on/off and their limits (WHS defaults 3.0 / 5.0)
--
-- The club handicap is still computed in the app (src/lib/scoring/handicap.ts): rounds are
-- replayed in date order, so the index history the caps need is derived, not stored.
--
-- Existing data keeps working: pcc defaults to 0 and no registration has its own tee.

-- ---------- competitions: PCC ----------
alter table public.competitions
  add column if not exists pcc smallint not null default 0;

alter table public.competitions drop constraint if exists competitions_pcc_range;
alter table public.competitions
  add constraint competitions_pcc_range check (pcc between -1 and 3);

-- ---------- registrations: the player's own tee ----------
alter table public.event_registrations
  add column if not exists course_tee_id uuid references public.golf_course_tees(id) on delete set null;

create index if not exists event_registrations_course_tee_idx
on public.event_registrations (course_tee_id) where course_tee_id is not null;

-- The tee belongs to the event's course (and so to the club). Members registering themselves
-- cannot pick one: only event staff set tees.
create or replace function public.event_registration_tee_consistency()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tee_course uuid;
  v_tee_club uuid;
  v_event_course uuid;
begin
  if new.course_tee_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.course_tee_id is not distinct from old.course_tee_id
     and new.event_id is not distinct from old.event_id then
    return new;
  end if;

  if auth.uid() is not null and not exists (
    select 1 from public.user_roles ur
    where ur.club_id = new.club_id
      and ur.user_id = auth.uid()
      and ur.role_key in ('platform_owner', 'club_admin', 'committee', 'tournament_director', 'finance_officer', 'scoring_officer')
  ) then
    raise exception 'NOT_ALLOWED' using errcode = 'P0001';
  end if;

  select t.course_id, t.club_id into v_tee_course, v_tee_club
  from public.golf_course_tees t where t.id = new.course_tee_id;
  select e.course_id into v_event_course
  from public.events e where e.id = new.event_id;

  if v_tee_course is null
     or v_tee_club is distinct from new.club_id
     or v_event_course is null
     or v_tee_course <> v_event_course then
    raise exception 'PLAYER_TEE_MISMATCH' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists event_registration_tee_consistency on public.event_registrations;
create trigger event_registration_tee_consistency
before insert or update of course_tee_id, event_id on public.event_registrations
for each row execute function public.event_registration_tee_consistency();

-- An event moved to another course (or to none) drops the player tees that no longer fit.
create or replace function public.event_course_clears_player_tees()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.course_id is distinct from old.course_id then
    update public.event_registrations r
    set course_tee_id = null
    where r.event_id = new.id
      and r.course_tee_id is not null
      and not exists (
        select 1 from public.golf_course_tees t
        where t.id = r.course_tee_id and t.course_id = new.course_id
      );
  end if;
  return null;
end;
$$;

drop trigger if exists event_course_clears_player_tees on public.events;
create trigger event_course_clears_player_tees
after update of course_id on public.events
for each row execute function public.event_course_clears_player_tees();

-- Events follow the tee their competition rules were saved with (the scoring page picks the
-- competition's tee; the app keeps both in step from now on).
update public.events e
set course_tee_id = t.id
from public.competitions c
join public.golf_course_tees t on t.id::text = c.rules ->> 'courseTeeId'
where c.event_id = e.id
  and t.club_id = e.club_id
  and e.course_tee_id is distinct from t.id;

-- ---------- club handicap settings ----------
create table if not exists public.club_handicap_settings (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  esr_enabled boolean not null default true,
  caps_enabled boolean not null default true,
  soft_cap numeric(3,1) not null default 3.0 check (soft_cap between 1 and 10),
  hard_cap numeric(3,1) not null default 5.0 check (hard_cap between 1 and 15),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  constraint club_handicap_settings_caps_order check (hard_cap >= soft_cap)
);

drop trigger if exists set_club_handicap_settings_updated_at on public.club_handicap_settings;
create trigger set_club_handicap_settings_updated_at
before update on public.club_handicap_settings
for each row execute function public.set_updated_at();

alter table public.club_handicap_settings enable row level security;
grant select, insert, update on public.club_handicap_settings to authenticated;
grant all on public.club_handicap_settings to service_role;

drop policy if exists "club_handicap_settings_select_club" on public.club_handicap_settings;
create policy "club_handicap_settings_select_club" on public.club_handicap_settings for select to authenticated
using (
  exists (select 1 from public.user_roles ur where ur.club_id = club_handicap_settings.club_id and ur.user_id = (select auth.uid()))
  or exists (
    select 1 from public.members m
    where m.club_id = club_handicap_settings.club_id and m.user_id = (select auth.uid()) and m.archived_at is null
  )
);

drop policy if exists "club_handicap_settings_insert_staff" on public.club_handicap_settings;
create policy "club_handicap_settings_insert_staff" on public.club_handicap_settings for insert to authenticated
with check (public._is_scoring_staff(club_id));

drop policy if exists "club_handicap_settings_update_staff" on public.club_handicap_settings;
create policy "club_handicap_settings_update_staff" on public.club_handicap_settings for update to authenticated
using (public._is_scoring_staff(club_id)) with check (public._is_scoring_staff(club_id));

-- ---------- member score cards: pars of the player's own tee ----------
-- Same function as 20261123097000; only `pars` changes: a player on their own tee of the
-- competition's course sees that tee's pars.
create or replace function public.member_pending_score_cards()
returns table (
  score_entry_id uuid,
  event_registration_id uuid,
  event_id uuid,
  event_name text,
  event_date date,
  player_name text,
  is_own boolean,
  strokes smallint[],
  pickups boolean[],
  pars jsonb,
  player_confirmed boolean,
  marker_confirmed boolean,
  entered_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select m.id, m.club_id from public.members m
    where m.user_id = auth.uid() and m.archived_at is null
  ),
  mine as (
    select r.id, r.pairing_group_id from public.event_registrations r join me on me.id = r.member_id
    where public._event_seat_status(r.status)
  ),
  candidates as (
    select r.id as registration_id, (r.member_id = (select id from me limit 1)) as is_own
    from public.event_registrations r
    where r.id in (select id from mine)
       or (r.pairing_group_id is not null
           and r.pairing_group_id in (select pairing_group_id from mine where pairing_group_id is not null)
           and public._event_seat_status(r.status))
  ),
  latest as (
    select distinct on (e.event_registration_id) e.*
    from public.score_entries e
    where e.event_registration_id in (select registration_id from candidates)
    order by e.event_registration_id, e.created_at desc, e.id desc
  )
  select
    l.id, l.event_registration_id, ev.id, ev.name, ev.event_date,
    coalesce(case when mb.nickname is not null and mb.nickname <> '' then mb.full_name || ' (' || mb.nickname || ')' else mb.full_name end, r.guest_name, 'ผู้เล่น'),
    c.is_own, l.strokes, l.pickups,
    case
      when t.id is not null
       and t.id::text is distinct from comp.rules ->> 'courseTeeId'
       and t.course_id::text = coalesce(comp.rules ->> 'courseId', ev.course_id::text)
        then to_jsonb(t.par)
      else coalesce(comp.rules -> 'pars', '[]'::jsonb)
    end,
    exists (select 1 from public.score_entry_confirmations x where x.score_entry_id = l.id and x.role = 'player'),
    exists (select 1 from public.score_entry_confirmations x where x.score_entry_id = l.id and x.role = 'marker'),
    l.created_at
  from latest l
  join candidates c on c.registration_id = l.event_registration_id
  join public.event_registrations r on r.id = l.event_registration_id
  join public.events ev on ev.id = r.event_id
  join public.competitions comp on comp.id = l.competition_id
  left join public.golf_course_tees t on t.id = r.course_tee_id
  left join public.members mb on mb.id = r.member_id
  where comp.status in ('setup', 'scoring', 'published')
    and ev.event_date >= (now() at time zone 'Asia/Bangkok')::date - 14
    and not exists (
      select 1 from public.verified_scores v
      where v.competition_id = l.competition_id and v.event_registration_id = l.event_registration_id and v.score_entry_id = l.id
    )
  order by ev.event_date desc, c.is_own desc, l.created_at;
$$;

revoke all on function public.member_pending_score_cards() from public, anon;
grant execute on function public.member_pending_score_cards() to authenticated, service_role;
