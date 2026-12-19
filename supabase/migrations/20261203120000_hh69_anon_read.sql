-- =====================================================================
-- รับสมัครเรียน: let the public page read published cohorts and their groups
--
-- The public page reads hh69.cohorts and hh69.rounds with the anon key. Their read policies were
-- "is_published or hh69.is_admin()", and anon may not execute is_admin(); Postgres checks that
-- privilege even when is_published already decides the row, so every anon read failed with
-- 42501 "permission denied for function is_admin" and the page showed "โหลดข้อมูลไม่สำเร็จ".
-- Anon now has its own policies without the call; signed-in users keep "published or admin".
-- Safe to run more than once.
-- =====================================================================

drop policy if exists cohorts_read        on hh69.cohorts;
drop policy if exists cohorts_read_public on hh69.cohorts;
create policy cohorts_read_public on hh69.cohorts for select to anon using (is_published);
create policy cohorts_read        on hh69.cohorts for select to authenticated using (is_published or hh69.is_admin());

drop policy if exists rounds_read        on hh69.rounds;
drop policy if exists rounds_read_public on hh69.rounds;
create policy rounds_read_public on hh69.rounds for select to anon
  using (exists (select 1 from hh69.cohorts c where c.id = rounds.cohort_id and c.is_published));
create policy rounds_read        on hh69.rounds for select to authenticated
  using (exists (select 1 from hh69.cohorts c where c.id = rounds.cohort_id and (c.is_published or hh69.is_admin())));
