-- Security hardening (Supabase database advisor findings).
--
-- 1. Trigger functions are not callable through the API. Postgres checks EXECUTE on a trigger
--    function only when the trigger is created, never when it fires, so taking EXECUTE away from
--    the API roles changes nothing for the triggers themselves; it only removes the functions from
--    what anon/authenticated could reach (advisor: security definer functions executable by anon).
--    Functions that belong to an extension are left alone.
--
-- 2. Functions without a fixed search_path get one (advisor: function_search_path_mutable), so a
--    caller's search_path cannot redirect the names they use. `public, pg_temp` keeps their current
--    name resolution; pg_catalog is always searched first.

do $$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'hh69')
      and p.prorettype = 'trigger'::regtype
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
  end loop;
end
$$;

do $$
declare
  signature text;
begin
  foreach signature in array array[
    'public._event_seat_status(text)',
    'public._lesson_slot_label(public.lesson_slots)',
    'public._lesson_slot_start(date, time without time zone)',
    'public._lesson_target_match(text[], text)',
    'public.score_entry_confirmations_immutable()',
    'public.set_updated_at()'
  ]
  loop
    -- Skipped where a function is absent, so the migration also runs on a partial schema.
    if to_regprocedure(signature) is not null then
      execute format('alter function %s set search_path = public, pg_temp', signature);
    end if;
  end loop;
end
$$;
