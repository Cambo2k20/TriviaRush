-- A private scope is never a numeric Discord snowflake. Its sole instance
-- shares the existing room lock, host election, turn and settlement code.
create table trivia_private.private_rooms (
  room_id uuid primary key references trivia_private.party_rooms on delete cascade,
  creator uuid references auth.users on delete set null,
  request_id uuid not null,
  code text unique not null default upper(left(replace(gen_random_uuid()::text,'-',''),12)),
  unique(creator,request_id)
);
create table trivia_private.private_players (
  room_id uuid references trivia_private.private_rooms on delete cascade,
  player_id uuid references auth.users on delete cascade,
  primary key(room_id,player_id)
);
create table trivia_private.private_attempts (
  player_id uuid primary key references auth.users on delete cascade,
  since timestamptz not null,
  attempts int not null
);
revoke all on trivia_private.private_rooms,trivia_private.private_players,trivia_private.private_attempts
  from public,anon,authenticated,service_role;

-- Room codes are bearer invitations. Never log or publish them in the roster.
create function trivia_private.admit_private_party(request_id uuid, code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid:=trivia_private.require_permanent_player();
  party trivia_private.private_rooms;
  scope text;
  rid uuid;
  t timestamptz:=clock_timestamp();
  tries int;
begin
  if $1 is null or not exists (
    select from auth.users u join public.profiles p on p.id=u.id
    where u.id=who and u.deleted_at is null and (u.banned_until is null or u.banned_until<=t)
      and nullif(trim(p.display_name),'') is not null
  ) then raise exception using errcode='PT403', message='Sign in and choose a nickname'; end if;

  -- Serialize retries per player. Return failed lookups normally so the
  -- caller cannot roll back the attempt counter with an invalid guess.
  insert into trivia_private.private_attempts as a values(who,t,1)
    on conflict(player_id) do update set
    attempts=case when a.since<t-interval '1 minute' then 1 else least(a.attempts+1,13) end,
    since=case when a.since<t-interval '1 minute' then t else a.since end
    returning attempts into tries;
  if tries>12 then return '{"status":"slow"}'::jsonb; end if;

  if $2 is null then
    select pr.* into party from trivia_private.private_rooms pr
      where pr.creator=who and pr.request_id=$1;
    if not found then
      insert into trivia_private.party_rooms(guild_id,instance_id)
        values('private:'||gen_random_uuid(),'private') returning id into rid;
      insert into trivia_private.private_rooms(room_id,creator,request_id)
        values(rid,who,$1) returning * into party;
    end if;
  else
    select pr.* into party from trivia_private.private_rooms pr where pr.code=upper(trim($2));
  end if;
  select r.guild_id into scope from trivia_private.party_rooms r
    where r.id=party.room_id and r.touched>clock_timestamp()-interval '1 hour' for update;
  if scope is null or exists(select from trivia_private.party_seats s
     where s.room_id=party.room_id and s.player_id<>who and (s.playing or s.seen>clock_timestamp()-interval '16 seconds')
       and trivia_private.blocked(who,s.player_id)) then
    return '{"status":"unavailable"}'::jsonb;
  end if;
  insert into trivia_private.private_players values(party.room_id,who) on conflict do nothing;
  return jsonb_build_object('scope',scope,'code',party.code);
end $$;
revoke all on function trivia_private.admit_private_party(uuid,text) from public,anon,authenticated,service_role;
grant execute on function trivia_private.admit_private_party(uuid,text) to authenticated;
create function public.private_party(p_request uuid,p_code text)
returns jsonb language sql security invoker set search_path=''
return trivia_private.admit_private_party(p_request,p_code);
revoke all on function public.private_party(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.private_party(uuid,text) to authenticated;

-- Keep Discord and private authorisation separate. No writes to daily membership.
create view trivia_private.party_access as
  select m.guild_id,m.player_id,m.expires_at from trivia_private.daily_server_members m
    join public.discord_links d on d.user_id=m.player_id
  union all
  select r.guild_id,p.player_id,r.touched+interval '1 hour'
    from trivia_private.private_players p join trivia_private.party_rooms r on r.id=p.room_id
    join auth.users u on u.id=p.player_id join public.profiles f on f.id=p.player_id
    where r.guild_id like 'private:%' and r.instance_id='private'
      and r.touched>statement_timestamp()-interval '1 hour'
      and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp());
revoke all on trivia_private.party_access from public,anon,authenticated,service_role;

-- Web players have an auth identity without a Discord link. Retain Discord
-- unlink semantics for server games and account deletion semantics for all.
alter table trivia_private.party_seats drop constraint party_seats_player_id_fkey,
  add foreign key(player_id) references auth.users on delete cascade;
alter table trivia_private.party_solo_stats drop constraint party_solo_stats_player_id_fkey,
  add foreign key(player_id) references auth.users on delete cascade;
alter table trivia_private.party_results drop constraint party_results_player_id_fkey,
  add foreign key(player_id) references auth.users on delete set null;
alter table trivia_private.estimate_results drop constraint estimate_results_player_id_fkey,
  add foreign key(player_id) references auth.users on delete set null;

create function trivia_private.unlink_party_identity() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from trivia_private.party_seats s using trivia_private.party_rooms r
    where s.player_id=old.user_id and s.room_id=r.id and r.guild_id not like 'private:%';
  delete from trivia_private.party_solo_stats where player_id=old.user_id and guild_id not like 'private:%';
  update trivia_private.party_results s set player_id=null from trivia_private.party_games g
    where s.player_id=old.user_id and g.id=s.game_id and g.guild_id not like 'private:%';
  update trivia_private.estimate_results s set player_id=null from trivia_private.estimate_games g
    where s.player_id=old.user_id and g.run_id=s.run_id and g.guild_id not like 'private:%';
  return old;
end $$;
revoke all on function trivia_private.unlink_party_identity() from public,anon,authenticated,service_role;
create trigger unlink_party_identity after delete on public.discord_links
  for each row execute function trivia_private.unlink_party_identity();

-- Rebind only the shared game engine. Server history, Daily and competition
-- keep their original Discord-only checks. Fail closed on unexpected R6 definitions.
do $patch$
declare
  fn text;
  src text;
begin
  foreach fn in array array['party_lobby_seats','party_request','party_route','party_view','party_social',
    'estimate_final_fields','estimate_personal','estimate_rematch','estimate_start','estimate_turn']
  loop
    select pg_get_functiondef(p.oid) into strict src from pg_proc p
      where p.pronamespace='trivia_private'::regnamespace and p.proname=fn;
    if strpos(src,'trivia_private.daily_server_members')=0 then raise exception 'Review access for %',fn; end if;
    src:=replace(src,'trivia_private.daily_server_members','trivia_private.party_access');
    if fn='party_request' then
      src:=replace(src,'join public.discord_links d on m.player_id=d.user_id','');
      src:=replace(src,'if alone then action:=''start''; end if;',
        $guard$if guild like 'private:%' and instance is distinct from 'private' then
          raise exception using errcode='PT403',message='Invalid private room';
        end if;
        if alone then action:='start'; end if;$guard$);
      if strpos(src,'Invalid private room')=0 or strpos(src,'public.discord_links')>0 then raise exception 'Review party_request'; end if;
    elsif fn='party_view' then
      src:=replace(src,'join public.discord_links l on l.user_id=s.player_id',
        'left join public.discord_links l on l.user_id=s.player_id and r.guild_id not like ''private:%''');
      if strpos(src,'private:%')=0 then raise exception 'Review party_view'; end if;
    end if;
    execute src;
  end loop;
end $patch$;

-- Only seat projections use these helpers. Web accounts can wear a title or
-- style without sharing Discord identity. Keep the original visibility checks
-- for every server projection and leave the helper grants unchanged.
create function trivia_private.private_appearance(player uuid)
returns jsonb language sql stable set search_path='' as $$
  select case when exists (
    select from public.profiles p join auth.users u on u.id=p.id
    where p.id=player and p.display_name is not null and not u.is_anonymous
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and not trivia_private.blocked(auth.uid(),player)
  ) then jsonb_strip_nulls(jsonb_build_object('title',trivia_private.equipped_title(player),
      'cosmetics',trivia_private.shop_styles(player)))
    else '{}'::jsonb end
$$;
revoke all on function trivia_private.private_appearance(uuid) from public,anon,authenticated,service_role;
do $patch$
declare
  src text:=pg_get_functiondef('trivia_private.party_with_mastery(text,text,uuid,text,uuid,integer)'::regprocedure);
begin
  src:=replace(src,'trivia_private.party_title(s.player_id)',
    $title$(case when guild like 'private:%' then trivia_private.private_appearance(s.player_id)-'cosmetics'
      else trivia_private.party_title(s.player_id) end)$title$);
  src:=replace(src,'trivia_private.party_cosmetics(s.player_id)',
    $style$(case when guild like 'private:%' then trivia_private.private_appearance(s.player_id)-'title'
      else trivia_private.party_cosmetics(s.player_id) end)$style$);
  if strpos(src,'private_appearance')=0 then raise exception 'Review party_with_mastery'; end if;
  execute src;
end $patch$;
