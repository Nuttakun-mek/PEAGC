-- Every instructor with a login has an instructor number (PEAGC-TP/GI-01), always. Until now a number
-- was given only at the moment the login was put on the instructor row, so someone who was already
-- there (set up before 20261222150000) stayed on an ordinary member number, and so did everyone in a
-- club with more than one instructor type.
--   * a row with a login and no number gets the next one of the club's first type, whatever changed;
--   * staff can still pick another type or number (set_lesson_coach_code); emptying it gives a new one.
-- The member's own number follows by itself (20261222150000). Apply before deploying the code that uses it.

create or replace function public.lesson_coach_first_code()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  first_type uuid;
begin
  if new.user_id is null or new.type_id is not null or new.archived_at is not null then return new; end if;
  select id into first_type from public.lesson_coach_types where club_id = new.club_id order by created_at, code limit 1 for update;
  if first_type is null then return new; end if;
  new.type_id := first_type;
  select coalesce(max(code_no), 0) + 1 into new.code_no from public.lesson_coaches where type_id = first_type and id <> new.id;
  return new;
end;
$$;
revoke all on function public.lesson_coach_first_code() from public, anon, authenticated;

drop trigger if exists lesson_coach_first_code on public.lesson_coaches;
create trigger lesson_coach_first_code before insert or update of user_id, type_id, code_no, archived_at on public.lesson_coaches
  for each row execute function public.lesson_coach_first_code();

-- lesson_coach_member_code listens to these columns, so naming one of them is enough for both.
update public.lesson_coaches set type_id = null, code_no = null
 where user_id is not null and archived_at is null and type_id is null;
