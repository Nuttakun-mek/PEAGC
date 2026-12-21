-- Instructor codes read PEAGC-TP/GI-01: one type "TP/GI" for every instructor, and a dash before the
-- number. Staff can still add other types; a type is now one or two groups of letters with "/".
-- Apply before deploying the code that uses it (until then the old code only shows a hint without the dash).

alter table public.lesson_coach_types drop constraint if exists lesson_coach_types_code_check;
alter table public.lesson_coach_types add constraint lesson_coach_types_code_check check (code ~ '^[A-Z]{1,5}(/[A-Z]{1,5})?$');

create or replace function public.lesson_coach_code_defaults()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.lesson_coach_code_settings (club_id) values (new.id) on conflict do nothing;
  insert into public.lesson_coach_types (club_id, code, name) values (new.id, 'TP/GI', 'Teaching Pro / Golf Instructor') on conflict do nothing;
  return null;
end;
$$;

insert into public.lesson_coach_types (club_id, code, name)
  select c.id, 'TP/GI', 'Teaching Pro / Golf Instructor' from public.clubs c on conflict do nothing;

-- The two types of 20261222090000, only where nobody has used or changed them.
delete from public.lesson_coach_types t
 where (t.code, t.name) in (('TP', 'Teaching Pro'), ('GI', 'Golf Instructor'))
   and t.updated_at = t.created_at
   and not exists (select 1 from public.lesson_coaches lc where lc.type_id = t.id);

create or replace view public.lesson_coach_codes with (security_invoker = true) as
select lc.id as coach_id, lc.club_id, lc.type_id, t.code as type_code, t.name as type_name, lc.code_no,
       s.prefix || '-' || t.code || '-' || lpad(lc.code_no::text, greatest(2, length(lc.code_no::text)), '0') as code
  from public.lesson_coaches lc
  join public.lesson_coach_types t on t.id = lc.type_id
  join public.lesson_coach_code_settings s on s.club_id = lc.club_id;
