-- R1a. One private balance per permanent profile, unrelated to XP and match points.
-- No grants or purchases are enabled by this migration.
create function trivia_private.valid_coin_map(items jsonb)
returns boolean language sql immutable strict set search_path = '' as $$
  select case when jsonb_typeof(items) <> 'object' then false else
    not exists (
      select 1 from jsonb_each(items) e
      where e.key !~ '^[a-z][a-z0-9_]{0,47}$' or jsonb_typeof(e.value) <> 'number'
        or e.value::text !~ '^(0|[1-9][0-9]{0,6})$'
    ) end
$$;

create table trivia_private.wallet_rules (
  version integer primary key check (version > 0),
  rates jsonb not null check (trivia_private.valid_coin_map(rates)),
  created_at timestamptz not null default clock_timestamp()
);
-- Empty by design. Publish changes as a higher, immutable version.
insert into trivia_private.wallet_rules(version, rates) values (1, '{}');

create function trivia_private.current_wallet_version()
returns integer language sql stable set search_path = '' as $$
  select max(version) from trivia_private.wallet_rules
$$;

-- An untouched profile reads as zero. Create a balance row on first posting,
-- so neither historical profiles nor guest sessions need a write at sign-in.
create table trivia_private.wallets (
  player_id uuid primary key references public.profiles(id) on delete cascade,
  balance bigint not null default 0 check (balance between 0 and 9007199254740991)
);

create table trivia_private.wallet_entries (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references trivia_private.wallets(player_id) on delete cascade,
  kind text not null check (kind in ('reward', 'purchase', 'adjustment')),
  source_id uuid not null,
  reason text not null check (reason ~ '^[a-z][a-z0-9_]{0,47}$'),
  amount bigint not null check (amount <> 0 and amount between -9007199254740991 and 9007199254740991),
  rule_version integer not null references trivia_private.wallet_rules(version),
  adjusts uuid,
  created_at timestamptz not null default clock_timestamp(),
  check ((kind = 'reward' and amount > 0 and adjusts is null)
      or (kind = 'purchase' and amount < 0 and adjusts is null)
      or (kind = 'adjustment' and adjusts is not null and adjusts <> id)),
  unique (player_id, kind, source_id, reason),
  unique (player_id, id),
  foreign key (player_id, adjusts) references trivia_private.wallet_entries(player_id, id)
);
-- A purchase or correction request has only one outcome, even if retried with a different reason.
create unique index wallet_single_request on trivia_private.wallet_entries(player_id, kind, source_id)
  where kind <> 'reward';
create index wallet_recent on trivia_private.wallet_entries(player_id, created_at desc, id desc);
create index wallet_adjustments on trivia_private.wallet_entries(player_id, adjusts) where adjusts is not null;

alter table trivia_private.wallet_rules enable row level security;
alter table trivia_private.wallets enable row level security;
alter table trivia_private.wallet_entries enable row level security;
revoke all on trivia_private.wallet_rules, trivia_private.wallets, trivia_private.wallet_entries
  from public, anon, authenticated, service_role;

-- A profile deletion must still cascade. Routine corrections always append a linked entry.
create function trivia_private.protect_wallet_history()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and tg_table_name = 'wallet_entries' then
    if not exists (select from trivia_private.wallets where player_id = old.player_id) then
      return old;
    end if;
  end if;
  raise exception using errcode = 'PT409', message = 'Wallet history is append-only';
end;
$$;
create trigger immutable_wallet_rules before update or delete on trivia_private.wallet_rules
  for each row execute function trivia_private.protect_wallet_history();
create trigger immutable_wallet_entries before update or delete on trivia_private.wallet_entries
  for each row execute function trivia_private.protect_wallet_history();

-- Owner-only primitive. Callers supply a stable request ID, never a Discord identifier.
-- Serialize on the wallet before checking for a receipt or changing the balance.
create function trivia_private.post_wallet_entry(
  p_player uuid, p_kind text, p_source uuid, p_reason text, p_amount bigint,
  p_version integer, p_adjusts uuid default null
) returns uuid language plpgsql set search_path = '' as $$
declare
  prior trivia_private.wallet_entries%rowtype;
  receipt uuid;
begin
  if not exists (select from auth.users where id = p_player and not is_anonymous and deleted_at is null) then
    raise exception using errcode = 'PT403', message = 'A permanent player is required';
  end if;
  insert into trivia_private.wallets(player_id) values (p_player) on conflict do nothing;
  perform 1 from trivia_private.wallets where player_id = p_player for update;
  select * into prior from trivia_private.wallet_entries
    where player_id = p_player and kind = p_kind and source_id = p_source
      and (p_kind <> 'reward' or reason = p_reason);
  if found then
    if (prior.amount, prior.reason, prior.rule_version, prior.adjusts)
        is distinct from (p_amount, p_reason, p_version, p_adjusts) then
      raise exception using errcode = 'PT409', message = 'Wallet request already used';
    end if;
    return prior.id;
  end if;

  update trivia_private.wallets set balance = balance + p_amount
    where player_id = p_player and balance + p_amount >= 0;
  if not found then
    raise exception using errcode = 'PT409', message = 'Insufficient Rush Coins';
  end if;
  insert into trivia_private.wallet_entries(player_id, kind, source_id, reason, amount, rule_version, adjusts)
    values (p_player, p_kind, p_source, p_reason, p_amount, p_version, p_adjusts)
    returning id into receipt;
  return receipt;
end;
$$;

create function trivia_private.wallet_discrepancies()
returns table(player_id uuid, balance bigint, expected numeric)
language sql stable set search_path = '' as $$
  select w.player_id, w.balance, coalesce(sum(e.amount), 0)
    from trivia_private.wallets w left join trivia_private.wallet_entries e using (player_id)
    group by w.player_id having w.balance <> coalesce(sum(e.amount), 0)
$$;

revoke all on function trivia_private.valid_coin_map(jsonb),
  trivia_private.current_wallet_version(), trivia_private.protect_wallet_history(),
  trivia_private.post_wallet_entry(uuid,text,uuid,text,bigint,integer,uuid),
  trivia_private.wallet_discrepancies() from public, anon, authenticated, service_role;
