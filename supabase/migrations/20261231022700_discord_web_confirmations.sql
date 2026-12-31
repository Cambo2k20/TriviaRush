-- A verified Discord identity can be confirmed just once. The browser holds
-- the random proof, the server stores only a digest bound to the actor,
-- intended operation and exact identity. No OAuth credentials or player data.
create table public.discord_web_confirmations (
  digest text primary key check (digest ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null default (now() + interval '5 minutes')
);
alter table public.discord_web_confirmations enable row level security;
revoke all on table public.discord_web_confirmations from public, anon, authenticated, service_role;
grant select, insert, delete on table public.discord_web_confirmations to service_role;
create index discord_web_confirmations_expiry on public.discord_web_confirmations (expires_at);

-- No client policies. Service-role DELETE ... RETURNING is the atomic claim.
-- Each new proof also sweeps old digests. Expiry applies even without a sweep.
