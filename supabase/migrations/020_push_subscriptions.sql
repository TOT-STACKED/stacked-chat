-- 020: phone notifications (web push). One row per device that said yes to notifications.
-- Only the server (service-role key) reads or writes this table: RLS is on with no policies,
-- and the public (anon) and signed-in roles have no grants, as migrations 002 and 019 do for tenant tables.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  email text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  last_sent_at timestamptz
);
create index if not exists push_subscriptions_org_email on public.push_subscriptions (org_id, lower(email));
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
