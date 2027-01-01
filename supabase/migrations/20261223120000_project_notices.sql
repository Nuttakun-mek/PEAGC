-- Notices from staff to the learners of one project (hh69):
--   staff write a short notice and choose who gets it: the whole project, one group, or the learners of
--   one class. Learners linked to a member with a login get it in the app (public.member_notifications);
--   the others are kept on the notice so staff can call them. Only active learners (not cancelled, not
--   anonymised). A quick double tap (same request key, or the same notice to the same people within two
--   minutes) sends nothing twice.
-- Safe with the code before it: only adds a table and functions. Apply before deploying the code that uses it.

create table if not exists hh69.notices (
  id uuid primary key default gen_random_uuid(),
  cohort_id uuid not null references hh69.cohorts(id) on delete cascade,
  audience text not null check (audience in ('project', 'group', 'class')),
  round_id uuid references hh69.rounds(id) on delete set null,
  session_id uuid references hh69.sessions(id) on delete set null,
  -- who it went to, in words, as staff saw it when sending ("ทุกวันจันทร์ 17:00–18:00 น.")
  audience_label text not null default '' check (char_length(audience_label) <= 200),
  subject text not null check (char_length(subject) between 1 and 100),
  body text not null check (char_length(body) between 1 and 1000),
  in_app integer not null default 0,
  not_linked integer not null default 0,
  -- one booking per person staff still have to call; names and phones are read from the bookings
  not_linked_bookings uuid[] not null default '{}',
  request_key uuid not null,
  sent_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
comment on table hh69.notices is 'notices staff sent to the learners of a project; the people reached in the app are in public.member_notifications';
create unique index if not exists notices_request_key on hh69.notices (request_key);
create index if not exists notices_cohort on hh69.notices (cohort_id, created_at desc);

alter table hh69.notices enable row level security;
revoke all on hh69.notices from anon, authenticated;
grant select on hh69.notices to authenticated;
grant all on hh69.notices to service_role;
drop policy if exists notices_select on hh69.notices;
create policy notices_select on hh69.notices for select to authenticated using ((select hh69.is_admin()));

-- Every active learner of a project and the member who would get a notice in the app (null: staff must call).
create or replace function hh69.notice_targets(target_cohort uuid)
returns table (booking_id uuid, member_id uuid)
language sql stable security definer set search_path = '' as $$
  select b.id,
         (select m.id from public.lesson_applicant_links l
            join public.members m on m.id = l.member_id and m.club_id = c.club_id and m.archived_at is null and m.user_id is not null
           where l.booking_id = b.id and l.status = 'linked'
           order by m.id limit 1)
    from hh69.bookings b
    join hh69.cohorts c on c.id = b.cohort_id
   where b.cohort_id = target_cohort and b.cancelled_at is null and b.anonymized_at is null and (select hh69.is_admin());
$$;

-- The learners a notice goes to: booking, person (employee code) and the member reached in the app.
create or replace function hh69._notice_people(p_cohort uuid, p_audience text, p_round uuid, p_session uuid)
returns table (booking_id uuid, person text, member_id uuid)
language sql stable security definer set search_path = '' as $$
  select t.booking_id, lower(btrim(b.emp_id)), t.member_id
    from hh69.notice_targets(p_cohort) t
    join hh69.bookings b on b.id = t.booking_id
   where p_audience = 'project'
      or (p_audience = 'group' and b.round_id = p_round)
      or (p_audience = 'class' and exists (select 1 from hh69.seats st where st.session_id = p_session and st.booking_id = b.id and st.status <> 'cancelled'));
$$;

-- Sends one notice. Errors (P0001): FORBIDDEN | NOT_FOUND | SUBJECT_INVALID | BODY_INVALID | AUDIENCE_INVALID | NO_LEARNERS.
-- Returns {id, in_app, not_linked, duplicate}; duplicate = true when this notice had already gone out.
create or replace function hh69.send_notice(
  p_cohort uuid,
  p_audience text,
  p_round uuid,
  p_session uuid,
  p_subject text,
  p_body text,
  p_request_key uuid,
  p_label text default ''
)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  proj record;
  heading text := btrim(coalesce(p_subject, ''));
  message text := btrim(regexp_replace(coalesce(p_body, ''), E'\r\n?', E'\n', 'g'));
  earlier record;
  new_id uuid;
  reached integer := 0;
  missed uuid[] := '{}';
begin
  if not hh69.is_admin() then raise exception 'FORBIDDEN' using errcode = 'P0001'; end if;
  select c.id, c.club_id, c.title into proj from hh69.cohorts c where c.id = p_cohort;
  if proj.id is null then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  -- Staff of another club may not write to this project's learners.
  if proj.club_id is not null and not exists (
    select 1 from public.user_roles ur
     where ur.user_id = (select auth.uid()) and ur.role_key in ('platform_owner', 'club_admin', 'committee')
       and (ur.club_id = proj.club_id or ur.role_key = 'platform_owner')
  ) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_request_key is null then raise exception 'AUDIENCE_INVALID' using errcode = 'P0001'; end if;
  if char_length(heading) not between 1 and 100 then raise exception 'SUBJECT_INVALID' using errcode = 'P0001'; end if;
  if char_length(message) not between 1 and 1000 then raise exception 'BODY_INVALID' using errcode = 'P0001'; end if;
  if p_audience is null or p_audience not in ('project', 'group', 'class')
     or (p_audience = 'group' and not exists (select 1 from hh69.rounds r where r.id = p_round and r.cohort_id = p_cohort))
     or (p_audience = 'class' and not exists (select 1 from hh69.sessions s where s.id = p_session and s.cohort_id = p_cohort)) then
    raise exception 'AUDIENCE_INVALID' using errcode = 'P0001';
  end if;

  -- One sender at a time per project: a double tap waits for the first, then finds it below.
  perform pg_advisory_xact_lock(hashtextextended('hh69.notice:' || p_cohort::text, 0));
  select n.id, n.in_app, n.not_linked into earlier from hh69.notices n
   where n.request_key = p_request_key
      or (n.cohort_id = p_cohort and n.audience = p_audience and n.round_id is not distinct from (case when p_audience = 'group' then p_round end)
          and n.session_id is not distinct from (case when p_audience = 'class' then p_session end)
          and n.subject = heading and n.body = message and n.created_at > now() - interval '2 minutes')
   order by n.created_at desc limit 1;
  if earlier.id is not null then
    return jsonb_build_object('id', earlier.id, 'in_app', earlier.in_app, 'not_linked', earlier.not_linked, 'duplicate', true);
  end if;

  if not exists (select 1 from hh69._notice_people(p_cohort, p_audience, p_round, p_session)) then raise exception 'NO_LEARNERS' using errcode = 'P0001'; end if;

  -- People none of whose bookings here reach a member: one booking each, for the call list.
  select coalesce(array_agg(x.booking_id order by x.booking_id), '{}') into missed
    from (select distinct on (p.person) p.booking_id from hh69._notice_people(p_cohort, p_audience, p_round, p_session) p
           where not exists (select 1 from hh69._notice_people(p_cohort, p_audience, p_round, p_session) q where q.person = p.person and q.member_id is not null)
           order by p.person, p.booking_id) x;

  insert into hh69.notices (cohort_id, audience, round_id, session_id, audience_label, subject, body, not_linked, not_linked_bookings, request_key, sent_by)
  values (p_cohort, p_audience, case when p_audience = 'group' then p_round end, case when p_audience = 'class' then p_session end,
          left(btrim(coalesce(p_label, '')), 200), heading, message, cardinality(missed), missed, p_request_key, (select auth.uid()))
  returning id into new_id;

  -- One notice per member, even with two bookings in the project.
  if proj.club_id is not null then
    insert into public.member_notifications (club_id, member_id, channel, notification_type, subject, body, status, metadata, created_by)
    select distinct on (p.member_id) proj.club_id, p.member_id, 'system', 'lesson_update', heading || ': ' || proj.title, message, 'queued',
           jsonb_build_object('booking_id', p.booking_id, 'cohort_id', p_cohort, 'notice_id', new_id, 'link', '/member#project-lessons', 'trigger', 'hh69.staff_notice'),
           (select auth.uid())
      from hh69._notice_people(p_cohort, p_audience, p_round, p_session) p
     where p.member_id is not null
     order by p.member_id, p.booking_id;
    get diagnostics reached = row_count;
  end if;
  update hh69.notices set in_app = reached where id = new_id;

  insert into public.audit_logs (club_id, actor_user_id, action, entity_type, entity_id, after_data, metadata)
  values (proj.club_id, (select auth.uid()), 'hh69_notice.sent', 'hh69.notices', new_id,
    jsonb_build_object('cohort_id', p_cohort, 'audience', p_audience, 'round_id', case when p_audience = 'group' then p_round end,
      'session_id', case when p_audience = 'class' then p_session end, 'subject', heading, 'in_app', reached, 'not_linked', cardinality(missed)),
    jsonb_build_object('source', 'rpc.hh69.send_notice'));

  return jsonb_build_object('id', new_id, 'in_app', reached, 'not_linked', cardinality(missed), 'duplicate', false);
end;
$$;

revoke all on function hh69._notice_people(uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function hh69.notice_targets(uuid), hh69.send_notice(uuid, text, uuid, uuid, text, text, uuid, text) from public, anon;
grant execute on function hh69.notice_targets(uuid), hh69.send_notice(uuid, text, uuid, uuid, text, text, uuid, text) to authenticated, service_role;
