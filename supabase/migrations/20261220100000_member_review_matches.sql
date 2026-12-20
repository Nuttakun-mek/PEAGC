-- Member review: what an applicant's data matches, shown to staff BEFORE they approve.
--
-- Until now lesson applications (hh69.bookings) were compared with a member only after the
-- approval (match_lesson_applicants), so staff approved first and confirmed the match in a second
-- queue. review_lesson_applicants returns the same candidates, with the same checks, for members
-- still waiting. It reads only; links are still made by match_lesson_applicants and
-- decide_lesson_applicant_link when staff approve.

create or replace function public.review_lesson_applicants(target_club_id uuid, target_member_ids uuid[])
returns table (member_id uuid, booking_id uuid, applicant jsonb, checks jsonb, linked_member_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, b.id,
         snap.applicant || jsonb_build_object('group_starts_at', r.starts_at),
         snap.checks,
         (select l.member_id from public.lesson_applicant_links l where l.booking_id = b.id and l.status = 'linked' limit 1)
  from public.members m
  join hh69.cohorts c on c.club_id = m.club_id
  join hh69.bookings b on b.cohort_id = c.id
    and b.cancelled_at is null
    and b.anonymized_at is null
    and (
      (public.lesson_norm_code(b.emp_id) <> '' and public.lesson_norm_code(b.emp_id) = public.lesson_norm_code(m.employee_code))
      or (public.lesson_norm_phone(b.phone) <> '' and public.lesson_norm_phone(b.phone) = public.lesson_norm_phone(m.phone))
    )
  left join hh69.rounds r on r.id = b.round_id
  cross join lateral public.lesson_applicant_snapshot(b.id, m.id) snap
  where m.club_id = target_club_id
    and m.id = any (target_member_ids)
    and m.status = 'pending_verification'
    and m.archived_at is null
    -- "Not the same person" is remembered for the pair.
    and not exists (
      select 1 from public.lesson_applicant_links l
      where l.booking_id = b.id and l.member_id = m.id and l.status = 'rejected'
    )
  order by m.id, (snap.checks->>'employee_code')::boolean desc, b.created_at desc;
$$;

revoke all on function public.review_lesson_applicants(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.review_lesson_applicants(uuid, uuid[]) to service_role;

-- Staff approve every application: the app no longer approves on its own and the setting is gone
-- from the admin page. The column stays (off) so older code and backups still fit.
update public.club_membership_settings set auto_approve = false where auto_approve;
alter table public.club_membership_settings alter column auto_approve set default false;

-- Missing row = defaults. Keep in sync with src/lib/membership/settings.ts.
create or replace function public.membership_settings_for(p_club uuid)
returns public.club_membership_settings
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v public.club_membership_settings;
begin
  select * into v from public.club_membership_settings where club_id = p_club;
  if v.club_id is null then
    v.club_id := p_club;
    v.auto_approve := false;
    v.annual_fee := 0;
    v.term_months := 12;
    v.renewal_notice_days := 30;
    v.directory_grace_days := 30;
    v.privacy_policy_version := '2026-11';
    v.updated_at := now();
  end if;
  return v;
end;
$$;
