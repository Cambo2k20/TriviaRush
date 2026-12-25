-- R4. Browsing and changing an owned style remain available while spending
-- is paused. Reapplying the migration preserves the switch and live prices.
create table if not exists trivia_private.shop_settings (
  singleton boolean primary key default true check (singleton),
  spending boolean not null default false
);
insert into trivia_private.shop_settings default values on conflict do nothing;

-- The asset is a local style key, never a remote URL. Retire items by
-- changing availability so existing owners can still preview and equip them.
create table if not exists trivia_private.shop_items (
  id text primary key check (id ~ '^[a-z][a-z0-9_]{0,42}$'),
  slot text not null check (slot in ('colour','banner','plate','frame')),
  name text not null check (length(btrim(name)) between 1 and 32),
  price integer not null check (price between 1 and 9999999),
  asset text generated always as (id) stored,
  available boolean not null default true,
  sort_order smallint not null,
  unique (id,slot)
);
insert into trivia_private.shop_items(id,slot,name,price,sort_order) values
  ('mint',      'colour','Mint',       200, 1),
  ('coral',     'colour','Coral',      200, 2),
  ('violet',    'colour','Violet',     250, 3),
  ('gold',      'colour','Gold',       300, 4),
  ('midnight',  'banner','Midnight',   400, 5),
  ('aurora',    'banner','Aurora',     550, 6),
  ('galaxy',    'banner','Galaxy',     800, 7),
  ('neon_rush', 'plate', 'Neon Rush',  500, 8),
  ('arcade',    'plate', 'Arcade',     650, 9),
  ('bronze',    'frame', 'Bronze',     500,10),
  ('royal_gold','frame', 'Royal Gold', 750,11),
  ('starlight', 'frame', 'Starlight', 1000,12)
on conflict (id) do nothing;

-- Each permanent ownership record points to one immutable debit. The
-- original request, price and date live on that receipt, not the catalogue.
create table if not exists trivia_private.shop_purchases (
  player_id uuid not null,
  item_id text not null references trivia_private.shop_items(id),
  receipt_id uuid not null,
  primary key (player_id,item_id),
  unique (player_id,receipt_id),
  foreign key (player_id,receipt_id)
    references trivia_private.wallet_entries(player_id,id) on delete cascade
);
create table if not exists trivia_private.shop_equipped (
  player_id uuid not null,
  slot text not null,
  item_id text not null,
  primary key (player_id,slot),
  foreign key (player_id,item_id)
    references trivia_private.shop_purchases(player_id,item_id) on delete cascade,
  foreign key (item_id,slot) references trivia_private.shop_items(id,slot)
);
alter table trivia_private.shop_settings enable row level security;
alter table trivia_private.shop_items enable row level security;
alter table trivia_private.shop_purchases enable row level security;
alter table trivia_private.shop_equipped enable row level security;
revoke all on trivia_private.shop_settings, trivia_private.shop_items,
  trivia_private.shop_purchases, trivia_private.shop_equipped
  from public, anon, authenticated, service_role;

create or replace function trivia_private.shop_player()
returns uuid language plpgsql stable set search_path = '' as $$
declare
  me uuid := trivia_private.require_permanent_player();
begin
  if not exists (select from auth.users where id=me and deleted_at is null
      and (banned_until is null or banned_until <= statement_timestamp())) then
    raise exception using errcode='PT403', message='Sign in to use the shop';
  end if;
  return me;
end;
$$;

create or replace function trivia_private.shop_styles(player uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_object_agg(e.slot,i.asset)
  from trivia_private.shop_equipped e join trivia_private.shop_items i on i.id=e.item_id
  where e.player_id=player
$$;

create or replace function trivia_private.get_my_shop()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := trivia_private.shop_player();
begin
  return jsonb_build_object(
    'balance', coalesce((select balance from trivia_private.wallets where player_id=me),0),
    'spending', exists (select from trivia_private.shop_settings where spending),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',i.id,'slot',i.slot,'name',i.name,'price',i.price,'asset',i.asset,
        'available',i.available,'owned',p.item_id is not null
      ) order by i.sort_order,i.id)
      from trivia_private.shop_items i left join trivia_private.shop_purchases p
        on p.player_id=me and p.item_id=i.id
      where i.available or p.item_id is not null
    ),'[]'::jsonb),
    'equipped', coalesce(trivia_private.shop_styles(me),'{}'::jsonb)
  );
end;
$$;

create or replace function trivia_private.buy_shop_item(p_item_id text,p_price integer,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := trivia_private.shop_player();
  prior record;
  cost integer;
  receipt uuid;
begin
  if p_item_id is null or p_price is null or p_price<=0 or p_request_id is null then
    raise exception using errcode='PT400', message='Invalid purchase';
  end if;

  -- Use the same lock as every reward and adjustment. Check the original
  -- receipt first, even after a price change, retirement or spending pause.
  insert into trivia_private.wallets(player_id) values (me) on conflict do nothing;
  perform 1 from trivia_private.wallets where player_id=me for update;
  select e.id, p.item_id, -e.amount as price into prior
    from trivia_private.wallet_entries e left join trivia_private.shop_purchases p
      on p.player_id=e.player_id and p.receipt_id=e.id
    where e.player_id=me and e.kind='purchase' and e.source_id=p_request_id;
  if found then
    if (prior.item_id,prior.price) is distinct from (p_item_id,p_price) then
      raise exception using errcode='PT409', message='Wallet request already used';
    end if;
    return jsonb_build_object('receipt_id',prior.id,'item_id',prior.item_id,'price',prior.price);
  end if;

  -- Hold the quote and switch through commit. A stale confirmation must
  -- never silently accept a replacement price, even when it is lower.
  perform 1 from trivia_private.shop_settings where spending for share;
  if not found then
    raise exception using errcode='PT409', message='Spending paused';
  end if;
  select price into cost from trivia_private.shop_items where id=p_item_id and available for share;
  if not found then
    raise exception using errcode='PT409', message='Item unavailable';
  end if;
  if cost<>p_price then
    raise exception using errcode='PT409', message='Price changed';
  end if;
  if exists (select from trivia_private.shop_purchases where player_id=me and item_id=p_item_id) then
    raise exception using errcode='PT409', message='Already owned';
  end if;
  receipt := trivia_private.post_wallet_entry(me,'purchase',p_request_id,
    'shop_' || p_item_id,-cost,trivia_private.current_wallet_version());
  insert into trivia_private.shop_purchases(player_id,item_id,receipt_id)
    values (me,p_item_id,receipt);
  return jsonb_build_object('receipt_id',receipt,'item_id',p_item_id,'price',cost);
end;
$$;

create or replace function trivia_private.equip_shop_item(p_slot text,p_item_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := trivia_private.shop_player();
begin
  if p_slot is null or p_slot not in ('colour','banner','plate','frame') then
    raise exception using errcode='PT400', message='Invalid slot';
  end if;
  -- Serialise a reset against the first equip, even with no selection yet.
  perform 1 from public.profiles where id=me for no key update;
  if p_item_id is null then
    delete from trivia_private.shop_equipped where player_id=me and slot=p_slot;
  else
    insert into trivia_private.shop_equipped(player_id,slot,item_id)
      select me,i.slot,i.id
      from trivia_private.shop_purchases p join trivia_private.shop_items i on i.id=p.item_id
      where p.player_id=me and i.id=p_item_id and i.slot=p_slot
      on conflict (player_id,slot) do update set item_id=excluded.item_id;
    if not found then
      raise exception using errcode='PT403', message='Choose an owned item for this slot';
    end if;
  end if;
  return trivia_private.get_my_shop();
end;
$$;

create or replace function public.get_my_shop()
returns jsonb language sql stable security invoker set search_path = ''
return trivia_private.get_my_shop();
create or replace function public.buy_shop_item(p_item_id text,p_price integer,p_request_id uuid)
returns jsonb language sql security invoker set search_path = ''
return trivia_private.buy_shop_item(p_item_id,p_price,p_request_id);
create or replace function public.equip_shop_item(p_slot text,p_item_id text)
returns jsonb language sql security invoker set search_path = ''
return trivia_private.equip_shop_item(p_slot,p_item_id);

revoke all on function trivia_private.shop_player(), trivia_private.shop_styles(uuid),
  trivia_private.get_my_shop(), trivia_private.buy_shop_item(text,integer,uuid),
  trivia_private.equip_shop_item(text,text), public.get_my_shop(),
  public.buy_shop_item(text,integer,uuid), public.equip_shop_item(text,text)
  from public, anon, authenticated, service_role;
grant execute on function trivia_private.get_my_shop(), trivia_private.buy_shop_item(text,integer,uuid),
  trivia_private.equip_shop_item(text,text), public.get_my_shop(),
  public.buy_shop_item(text,integer,uuid), public.equip_shop_item(text,text) to authenticated;

-- Keep the R3 title projection separate. Only verified room members may
-- see styles, and only beside a visible alias in the lobby roster.
create or replace function trivia_private.party_cosmetics(player uuid)
returns jsonb language sql stable set search_path = '' as $$
  select case when auth.uid() is not null and exists (
    select from public.profiles p join public.discord_links d on d.user_id=p.id
      join auth.users u on u.id=p.id
    where p.id=player and p.display_name is not null and not u.is_anonymous
      and u.deleted_at is null and (u.banned_until is null or u.banned_until <= statement_timestamp())
      and not trivia_private.blocked(auth.uid(),player)
  ) then jsonb_strip_nulls(jsonb_build_object('cosmetics',trivia_private.shop_styles(player)))
    else '{}'::jsonb end
$$;
revoke all on function trivia_private.party_cosmetics(uuid) from public, anon, authenticated, service_role;

create or replace function trivia_private.party_with_mastery(
  guild text, instance text, client uuid, action text, expected uuid, pick integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb := trivia_private.party_with_rewards(guild,instance,client,action,expected,pick);
  roster jsonb;
begin
  if result->>'phase' = 'final' then
    result := result || trivia_private.party_category_fields(guild,instance,result);
  end if;
  if result->>'phase' in ('lobby','standings','final')
      and (result->>'membership_expires_at')::timestamptz > clock_timestamp() then
    select jsonb_agg(item || trivia_private.party_title(s.player_id)
      || case when result->>'phase' = 'lobby' then trivia_private.party_cosmetics(s.player_id)
              else '{}'::jsonb end order by ord)
      into roster
      from jsonb_array_elements(result->'players') with ordinality members(item,ord)
      join trivia_private.party_rooms r on r.guild_id=guild and r.instance_id=instance
        and r.step=(result->>'step')::uuid
      left join trivia_private.party_seats s on s.room_id=r.id and s.seat=(item->>'seat')::bigint;
    if roster is not null then
      result := jsonb_set(result,'{players}',roster);
    end if;
  end if;
  return result;
end;
$$;
