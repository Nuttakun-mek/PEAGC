-- Order of Merit (อันดับสะสมประจำปี).
--
--   club_merit_settings      per club: points by finishing position, points for playing, best-N
--                            events counted, rank by overall or by flight, members may see it
--   competitions.merit_weight how much one event counts: 0 = not counted, 1 = normal, 2 = double
--
-- The standings are computed in the app (src/lib/scoring/merit.ts) from each competition's latest
-- published leaderboard snapshot, so nothing else is stored. Existing data keeps working: every
-- competition counts normally and the standings stay hidden from members until staff open them.

create table if not exists public.club_merit_settings (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  points smallint[] not null default array[25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]::smallint[]
    check (cardinality(points) between 1 and 50),
  participation_points smallint not null default 1 check (participation_points between 0 and 100),
  best_of smallint not null default 0 check (best_of between 0 and 60),
  basis text not null default 'overall' check (basis in ('overall', 'flight')),
  members_visible boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

drop trigger if exists set_club_merit_settings_updated_at on public.club_merit_settings;
create trigger set_club_merit_settings_updated_at
before update on public.club_merit_settings
for each row execute function public.set_updated_at();

alter table public.club_merit_settings enable row level security;
grant select, insert, update on public.club_merit_settings to authenticated;
grant all on public.club_merit_settings to service_role;

drop policy if exists "club_merit_settings_select_club" on public.club_merit_settings;
create policy "club_merit_settings_select_club" on public.club_merit_settings for select to authenticated
using (
  exists (select 1 from public.user_roles ur where ur.club_id = club_merit_settings.club_id and ur.user_id = (select auth.uid()))
  or exists (
    select 1 from public.members m
    where m.club_id = club_merit_settings.club_id and m.user_id = (select auth.uid()) and m.archived_at is null
  )
);

drop policy if exists "club_merit_settings_insert_staff" on public.club_merit_settings;
create policy "club_merit_settings_insert_staff" on public.club_merit_settings for insert to authenticated
with check (public._is_scoring_staff(club_id));

drop policy if exists "club_merit_settings_update_staff" on public.club_merit_settings;
create policy "club_merit_settings_update_staff" on public.club_merit_settings for update to authenticated
using (public._is_scoring_staff(club_id)) with check (public._is_scoring_staff(club_id));

alter table public.competitions
  add column if not exists merit_weight numeric(2,1) not null default 1;

alter table public.competitions drop constraint if exists competitions_merit_weight_check;
alter table public.competitions
  add constraint competitions_merit_weight_check check (merit_weight in (0, 1, 1.5, 2, 3));
