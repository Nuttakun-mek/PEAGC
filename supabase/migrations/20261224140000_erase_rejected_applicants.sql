-- PDPA: an application that was turned down is kept 90 days (so staff can still take the decision
-- back and the applicant can read the reason), then its personal data is erased by the daily
-- membership job. Only rows archived with status_reason 'application_rejected' qualify, and only if
-- they never got a member number. Nothing is erased the day this is applied unless such a row is
-- already older than 90 days.
--
-- What "erased" means here: the row stays (so counts and the audit trail still add up) but every
-- personal field is emptied, the name becomes "ผู้สมัครที่ลบข้อมูลแล้ว", the login is unlinked (that
-- person can apply again from scratch), their profile's name, phone, LINE and photo are emptied,
-- their notifications and member QR/calendar links are deleted, and the audit rows about the row
-- keep only that something happened. The photo files themselves are removed by the job (storage
-- is outside SQL): this function returns their folders.

alter table public.members add column if not exists personal_data_erased_at timestamptz;
comment on column public.members.personal_data_erased_at is 'When the personal data of a turned-down application was erased (PDPA, 90 days after it was turned down).';

create or replace function public.rejected_applicant_keep_days()
returns integer
language sql immutable as $$ select 90 $$;

create or replace function public.erase_rejected_applicants(p_now timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  cutoff timestamptz := coalesce(p_now, now()) - make_interval(days => public.rejected_applicant_keep_days());
  target record;
  erased integer := 0;
  folders text[] := '{}';
begin
  for target in
    select m.id, m.club_id, m.user_id, m.archived_at
      from public.members m
     where m.status = 'archived' and m.status_reason = 'application_rejected'
       and m.archived_at is not null and m.archived_at < cutoff
       and m.personal_data_erased_at is null and m.member_code is null
     order by m.archived_at
     for update skip locked
  loop
    update public.members
       set full_name = 'ผู้สมัครที่ลบข้อมูลแล้ว', first_name = null, last_name = null, nickname = null, title_prefix = null,
           phone = null, line_id = null, email = null, organization = null, avatar_url = null, note = null,
           employee_code = null, department = null, affiliation = null, position = null, work_line = null,
           bureau = null, division = null, section = null, employee_directory_id = null,
           employee_match_status = 'not_checked', employee_match_checked_at = null, employee_match_detail = '{}'::jsonb,
           association_member_code = null, association_member_type = null, association_membership_status = null,
           verification_note = null, applicant_message = null, handicap = null, official_handicap_index = null,
           official_handicap_updated_at = null, skill_level = null, sponsor_member_id = null,
           photo_consent = false, photo_consent_at = null, user_id = null,
           personal_data_erased_at = coalesce(p_now, now())
     where id = target.id;

    delete from public.member_notifications where member_id = target.id;
    delete from public.member_calendar_tokens where member_id = target.id;
    delete from public.member_card_tokens where member_id = target.id;
    update public.member_data_requests set note = null, resolution_note = null where member_id = target.id;
    update public.audit_logs
       set before_data = case when before_data is null then null else '{"personal_data": "erased"}'::jsonb end,
           after_data = case when after_data is null then null else '{"personal_data": "erased"}'::jsonb end
     where entity_type = 'members' and entity_id = target.id;

    if target.user_id is not null then
      -- The login no longer has a member row here: it is no longer a member of this club. Staff
      -- roles, if any, are left alone.
      if not exists (select 1 from public.members m where m.user_id = target.user_id and m.club_id = target.club_id) then
        delete from public.user_roles where user_id = target.user_id and club_id = target.club_id and role_key = 'member';
      end if;
      update public.profiles set display_name = 'ผู้ใช้', phone = null, line_id = null, avatar_url = null, updated_at = now()
       where id = target.user_id
         and not exists (select 1 from public.members m where m.user_id = target.user_id);
      folders := folders || (target.club_id::text || '/' || target.user_id::text);
    end if;

    insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
    values (target.club_id, null, 'member.personal_data_erased', 'members', target.id, null, null,
      jsonb_build_object('source', 'cron.membership', 'rejected_at', target.archived_at, 'keep_days', public.rejected_applicant_keep_days()));
    erased := erased + 1;
  end loop;
  return jsonb_build_object('erased', erased, 'avatar_folders', to_jsonb(folders));
end;
$$;

-- An erased row stays archived and unlinked: "นำกลับมา" cannot bring back an empty application.
create or replace function public.members_erased_guard()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.personal_data_erased_at is not null and (new.archived_at is null or new.user_id is not null or new.personal_data_erased_at is null) then
    raise exception 'MEMBER_DATA_ERASED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists members_erased_guard on public.members;
create trigger members_erased_guard before update on public.members
  for each row when (old.personal_data_erased_at is not null) execute function public.members_erased_guard();
revoke all on function public.members_erased_guard() from public, anon, authenticated;

revoke all on function public.erase_rejected_applicants(timestamptz) from public, anon, authenticated;
grant execute on function public.erase_rejected_applicants(timestamptz) to service_role;
grant execute on function public.rejected_applicant_keep_days() to authenticated, service_role;
