-- What the browser says the script policy (Content-Security-Policy, report-only) would have stopped.
-- One row per kind of report, counted; written by /api/csp-report with the service role only.
-- No names, ids, query strings or addresses of visitors.
--
-- Additive: one new table and one new function. Apply before deploying the code that uses it.

create table if not exists public.script_policy_reports (
  directive text not null,
  blocked text not null,
  page text not null,
  source text not null default '',
  seen integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (directive, blocked, page)
);
comment on table public.script_policy_reports is 'scripts the policy would have stopped, per page; empty for some weeks = ready to enforce';
alter table public.script_policy_reports enable row level security;
revoke all on public.script_policy_reports from public, anon, authenticated;
grant all on public.script_policy_reports to service_role;

-- The address is open to anyone, so the table stays small: at most 300 different lines, and lines
-- not seen for 90 days make room.
create or replace function public.add_script_policy_report(p_directive text, p_blocked text, p_page text, p_source text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.script_policy_reports r
     set seen = r.seen + 1, source = left(coalesce(p_source, ''), 200), last_seen = now()
   where r.directive = p_directive and r.blocked = p_blocked and r.page = p_page;
  if found then return; end if;
  delete from public.script_policy_reports r where r.last_seen < now() - interval '90 days';
  if (select count(*) from public.script_policy_reports) >= 300 then return; end if;
  insert into public.script_policy_reports (directive, blocked, page, source)
  values (left(p_directive, 40), left(p_blocked, 120), left(p_page, 120), left(coalesce(p_source, ''), 200))
  on conflict do nothing;
end;
$$;
revoke all on function public.add_script_policy_report(text, text, text, text) from public, anon, authenticated;
grant execute on function public.add_script_policy_report(text, text, text, text) to service_role;
