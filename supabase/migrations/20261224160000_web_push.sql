-- แจ้งเตือนบนมือถือ (Web Push). A member turns it on for one phone or computer; from then on every new
-- notification in their inbox (public.member_notifications) also pops up on that device.
--
-- How it travels: an insert into member_notifications asks pg_net to POST the notification's id to
-- the site (/api/push/dispatch). The site claims it once (push_sent_at), only if it is under 10
-- minutes old, and sends it to that member's devices with the club's VAPID key. No secret is kept in
-- the database: the id alone can only make a fresh notification go out once, to its own member.
-- Until a row is put in public.push_dispatch_target (the site's address), nothing is sent.

create extension if not exists pg_net with schema extensions;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https?://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) between 40 and 200),
  auth text not null check (char_length(auth) between 10 and 100),
  device text check (device is null or char_length(device) <= 120),
  created_at timestamptz not null default now(),
  last_sent_at timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from public, anon, authenticated;
grant all on table public.push_subscriptions to service_role;

create table if not exists public.push_dispatch_target (
  id integer primary key default 1 check (id = 1),
  url text not null check (url ~ '^https?://[^ ]+/api/push/dispatch$'),
  updated_at timestamptz not null default now()
);
alter table public.push_dispatch_target enable row level security;
revoke all on table public.push_dispatch_target from public, anon, authenticated;
grant all on table public.push_dispatch_target to service_role;

alter table public.member_notifications add column if not exists push_sent_at timestamptz;

-- The signed-in user turns it on for this device (or refreshes its keys). Returns the number of
-- devices they now have.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'NOT_SIGNED_IN'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, device)
  values (me, p_endpoint, p_p256dh, p_auth, nullif(left(btrim(coalesce(p_device, '')), 120), ''))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device, created_at = now();
  -- At most 10 devices per person: the oldest go first.
  delete from public.push_subscriptions
   where user_id = me and id not in (select id from public.push_subscriptions where user_id = me order by created_at desc limit 10);
  return (select count(*)::int from public.push_subscriptions where user_id = me);
end;
$$;

-- Turn it off for this device (only one's own).
create or replace function public.remove_push_subscription(p_endpoint text)
returns boolean
language sql security definer set search_path = '' as $$
  with gone as (delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid()) returning 1)
  select exists (select 1 from gone);
$$;

-- Is this device on? (for the button's state)
create or replace function public.has_push_subscription(p_endpoint text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid()));
$$;

-- The site claims a notification to push: once, while fresh. Returns what to show and where to send
-- it; no rows when it was already claimed, is too old, or its member has no device.
create or replace function public.claim_push_notification(p_id uuid)
returns table (subject text, body text, notification_type text, endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = '' as $$
declare
  claimed record;
begin
  update public.member_notifications n set push_sent_at = now()
   where n.id = p_id and n.push_sent_at is null and n.created_at > now() - interval '10 minutes'
  returning n.member_id, n.subject, n.body, n.notification_type into claimed;
  if claimed.member_id is null then return; end if;
  return query
    select claimed.subject, claimed.body, claimed.notification_type, s.endpoint, s.p256dh, s.auth
      from public.members m join public.push_subscriptions s on s.user_id = m.user_id
     where m.id = claimed.member_id;
end;
$$;

-- After a send: a device the push service no longer knows is removed; the others are stamped.
create or replace function public.push_delivery_result(p_endpoint text, p_gone boolean)
returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and p_gone;
  update public.push_subscriptions set last_sent_at = now() where endpoint = p_endpoint and not p_gone;
$$;

create or replace function public.member_notification_push()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  target text;
begin
  select url into target from public.push_dispatch_target where id = 1;
  if target is null then return null; end if;
  if not exists (select 1 from public.members m join public.push_subscriptions s on s.user_id = m.user_id where m.id = new.member_id) then
    return null;
  end if;
  perform net.http_post(url := target, body := jsonb_build_object('id', new.id), headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 5000);
  return null;
exception when others then
  -- A notification is never lost because the push could not be queued.
  raise warning 'push not queued: %', sqlerrm;
  return null;
end;
$$;

drop trigger if exists member_notification_push on public.member_notifications;
create trigger member_notification_push after insert on public.member_notifications
  for each row execute function public.member_notification_push();

revoke all on function public.member_notification_push() from public, anon, authenticated;
revoke all on function public.claim_push_notification(uuid), public.push_delivery_result(text, boolean) from public, anon, authenticated;
grant execute on function public.claim_push_notification(uuid), public.push_delivery_result(text, boolean) to service_role;
revoke all on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text), public.has_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text), public.has_push_subscription(text) to authenticated, service_role;
