-- Staff can send an application back for changes, or turn it down, with a reason the applicant reads.
--
-- * Sent back: the member stays "pending_verification"; review_returned_at marks it and
--   applicant_message holds what to change. When the applicant saves their form again the mark
--   is cleared and resubmitted_at shows staff it came back.
-- * Turned down: the row is archived with status_reason 'application_rejected' and the reason in
--   applicant_message. Staff can undo it (back to waiting) from the archived list.
--
-- A member may update their own row while it waits (policy members_update_own_profile). That
-- policy alone would let a turned-down applicant clear archived_at themselves, so a trigger
-- refuses any change by the row's own user once it is archived; staff and the server are not
-- affected.

alter table public.members
  add column if not exists applicant_message text,
  add column if not exists review_returned_at timestamptz,
  add column if not exists resubmitted_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'members_applicant_message_length' and conrelid = 'public.members'::regclass) then
    alter table public.members
      add constraint members_applicant_message_length check (applicant_message is null or char_length(applicant_message) <= 300);
  end if;
end $$;

comment on column public.members.applicant_message is 'Reason staff give the applicant when they send the application back or turn it down; shown to the applicant.';
comment on column public.members.review_returned_at is 'When staff sent the application back for changes; cleared when the applicant saves it again.';
comment on column public.members.resubmitted_at is 'When the applicant saved the application again after it was sent back.';

create or replace function public.members_own_archived_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.archived_at is not null
     and (select auth.uid()) is not null
     and (select auth.uid()) = old.user_id
     and not exists (
       select 1
       from public.user_roles ur
       where ur.club_id = old.club_id
         and ur.user_id = (select auth.uid())
         and ur.role_key in ('platform_owner', 'club_admin', 'committee')
     ) then
    raise exception 'APPLICATION_CLOSED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.members_own_archived_guard() from public, anon, authenticated;

drop trigger if exists members_own_archived_guard on public.members;
create trigger members_own_archived_guard
  before update on public.members
  for each row
  execute function public.members_own_archived_guard();
