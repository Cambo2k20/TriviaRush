-- Only deliberately selected fields enter another player's profile.
create table trivia_private.player_showcases (
  player_id uuid primary key references auth.users(id) on delete cascade,
  settings jsonb not null,
  revision bigint not null default 1
);
alter table trivia_private.player_showcases enable row level security;
revoke all on trivia_private.player_showcases from public, anon, authenticated, service_role;

-- Only worn slots, the game alias, public account number and global level.
create function trivia_private.showcase_identity(who uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'number',p.account_number,'n',p.display_name,'lv',coalesce(g.level,1),
    'title',coalesce(e.title_id,e.achievement_id,''),
    'look',coalesce((select jsonb_object_agg(s.slot,s.item_id)
      from trivia_private.shop_equipped s where s.player_id=p.id
        and s.slot in ('banner','frame','plate','colour')),'{}'::jsonb)
      || jsonb_strip_nulls(jsonb_build_object('portrait',c.portrait))
  )
  from public.profiles p join auth.users u on p.id=u.id
  left join public.player_global_progress g on g.player_id=p.id
  left join trivia_private.mastery_equipped e on e.player_id=p.id
  left join trivia_private.collection_progress c on c.player=p.id
  where p.id=who and p.display_name is not null and not u.is_anonymous
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
    and auth.uid() is not null and not trivia_private.blocked(auth.uid(),who)
$$;
revoke all on function trivia_private.showcase_identity(uuid) from public, anon, authenticated, service_role;

create function trivia_private.player_showcase(args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := trivia_private.shop_player();
  target uuid;
  viewer jsonb := trivia_private.showcase_identity(me);
  identity_card jsonb;
  room jsonb := args->'party';
  preview text := coalesce(args->>'view','');
  own boolean;
  relationship text := 'none';
  pal boolean;
  career boolean;
  awards boolean;
  prefs jsonb;
  rev bigint;
  defaults constant jsonb := '{"featured":[],"badge":"","category":"","mode":"","motto":7,"signature":"","career":"private","awards":"private"}';
  pinned text[];
  medals jsonb;
  badges jsonb;
  solo jsonb;
  duels jsonb;
  party jsonb;
  rivals jsonb := '[]';
  selected text;
  headline jsonb;
begin
  if viewer is null or args->>'viewer' is distinct from viewer->>'number'
     or jsonb_typeof(args) is distinct from 'object' or octet_length(args::text)>4096 then
    raise exception using errcode='PT403',message='Sign in again to view profiles';
  end if;
  if room is not null then
    -- A Party seat is resolved only for a current member of this exact lobby.
    select s.player_id into target from trivia_private.party_rooms r
      join trivia_private.party_seats mine on mine.room_id=r.id and mine.player_id=me
      join trivia_private.party_seats s on s.room_id=r.id
      join trivia_private.party_access a on a.guild_id=r.guild_id and a.player_id=me
      join trivia_private.party_access b on b.guild_id=r.guild_id and b.player_id=s.player_id
    where r.phase='lobby' and r.guild_id=room->>'guild' and r.instance_id=room->>'instance'
      and r.step=(room->>'step')::uuid and mine.connection=(room->>'client')::uuid
      and s.seat=(room->>'seat')::bigint and least(s.seen,mine.seen)>statement_timestamp()-interval '16 seconds'
      and least(a.expires_at,b.expires_at)>statement_timestamp();
  else
    select id into target from public.profiles
      where account_number=coalesce(args->>'account',viewer->>'number')::bigint;
  end if;
  identity_card := trivia_private.showcase_identity(target);
  if identity_card is null or (preview<>'' and (target<>me or preview not in ('friend','visitor'))) then
    raise exception using errcode='PT404',message='Profile unavailable';
  end if;
  own := target=me and preview='';
  if args ? 'settings' then
    if not own then raise exception using errcode='PT403',message='Only edit your own profile'; end if;
    prefs := args->'settings';
    if jsonb_typeof(prefs) is distinct from 'object'
       or not (prefs ?& array['featured','badge','category','mode','motto','signature','career','awards'])
       or prefs-array['featured','badge','category','mode','motto','signature','career','awards']<>'{}'
       or jsonb_typeof(prefs->'featured') is distinct from 'array'
       or jsonb_typeof(prefs->'motto') is distinct from 'number'
       or prefs->>'motto' !~ '^[0-7]$'
       or exists(select from jsonb_each(prefs) v where key not in ('featured','motto') and jsonb_typeof(value)<>'string')
       or prefs->>'mode' not in ('','rush','duels','solo','climb','estimate','trivia')
       or prefs->>'signature' not in ('','solo','streak','wins','accuracy','party')
       or prefs->>'career' not in ('all','friends','private')
       or prefs->>'awards' not in ('all','friends','private')
       or (prefs->>'category'<>'' and not exists(select from public.question_categories
           where id=prefs->>'category' and is_active))
       or (prefs->>'badge'<>'' and not exists(select from trivia_private.mastery_unlocks
           where player_id=me and title_id=prefs->>'badge')) then
      raise exception using errcode='PT400',message='Choose valid profile options';
    end if;
    pinned := array(select jsonb_array_elements_text(prefs->'featured'));
    if cardinality(pinned)>3 or cardinality(pinned)<>(select count(distinct title_id)
      from trivia_private.achievement_unlocks where player_id=me and title_id=any(pinned)) then
      raise exception using errcode='PT400',message='Choose up to three earned achievements';
    end if;
    -- Compare revisions after serialising first saves as well as subsequent edits.
    perform 1 from public.profiles where id=me for update;
    select revision into rev from trivia_private.player_showcases where player_id=me;
    if to_jsonb(coalesce(rev,0)) is distinct from args->'revision' then
      raise exception using errcode='PT409',message='Your profile changed on another device';
    end if;
    insert into trivia_private.player_showcases as s(player_id,settings) values(me,prefs)
    on conflict(player_id) do update set settings=excluded.settings,revision=s.revision+1;
  end if;
  select settings,revision into prefs,rev from trivia_private.player_showcases where player_id=target;
  prefs := coalesce(prefs,defaults);
  if target<>me then
    select case when status='accepted' then 'friends' when requester_id=me then 'outgoing' else 'incoming' end
      into relationship from public.friendships
      where status in ('accepted','pending') and ((requester_id=me and addressee_id=target)
        or (requester_id=target and addressee_id=me));
  end if;
  pal := preview='friend' or coalesce(relationship='friends',false);
  career := own or prefs->>'career'='all' or (pal and prefs->>'career'='friends');
  awards := own or prefs->>'awards'='all' or (pal and prefs->>'awards'='friends');
  pinned := array(select k from jsonb_array_elements_text(prefs->'featured') k
    where exists(select from trivia_private.achievement_unlocks where player_id=target and title_id=k));
  -- Aggregate rarity uses permanent, active players only. No other account IDs leave this function.
  with eligible as (
    select p.id from public.profiles p join auth.users u on u.id=p.id
    where not u.is_anonymous and p.display_name is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
  ), rarity as (
    select a.title_id,round(100.0*count(*)/nullif((select count(*) from eligible),0),1) percent
    from trivia_private.achievement_unlocks a join eligible u on u.id=a.player_id group by a.title_id
  )
  select coalesce(jsonb_object_agg(t.title_id,jsonb_build_array(
    to_char(t.unlocked_at at time zone 'UTC','DD Mon YYYY'),r.percent)),'{}') into medals
    from trivia_private.achievement_unlocks t join rarity r on r.title_id=t.title_id
    where t.player_id=target and (awards or t.title_id=any(pinned));
  select coalesce(jsonb_agg(title_id order by unlocked_at desc,title_id),'[]') into badges
    from trivia_private.mastery_unlocks where player_id=target and (awards or title_id=prefs->>'badge');
  selected := prefs->>'signature';
  if career or selected in ('solo','streak','accuracy') then
    select jsonb_build_array(coalesce(max(s.score),0),
      coalesce(round(100.0*sum(s.correct_answers)/nullif(sum(s.questions_answered),0),1),0),
      coalesce(max(s.best_streak),0),count(*)) into solo
    from public.game_sessions s join public.game_modes g on g.mode=s.game_mode
    where s.player_id=target and g.mode_family='solo';
  end if;
  if career or selected='wins' then
    select jsonb_build_array(count(*) filter(where p.outcome='win'),
      count(*) filter(where p.outcome in ('loss','forfeit')),count(*) filter(where p.outcome='draw'),
      coalesce(sum(p.score),0)) into duels
    from public.duel_players p join public.duel_matches m on m.id=p.match_id
    where p.player_id=target and m.status='completed';
  end if;
  if career or selected='party' then
    select jsonb_build_array(count(*) filter(where p.place=1),count(*),coalesce(max(p.score),0),
      coalesce(max(p.best_streak),0)) into party
    from trivia_private.party_results p join trivia_private.party_games g on g.id=p.game_id
    where p.player_id=target and g.mode='rush';
  end if;
  headline := case selected when 'solo' then solo->0 when 'accuracy' then solo->1 when 'streak' then solo->2
    when 'wins' then duels->0 when 'party' then party->0 end;
  if preview='' then
    -- Always anchor to the caller. Even a friend cannot inspect a third party's history.
    with mine as (
      select b.player_id,a.outcome,m.match_format,a.score my_score,b.score their_score,m.completed_at,m.id
      from public.duel_players a join public.duel_matches m on m.id=a.match_id
        join public.duel_players b on b.match_id=m.id and b.player_id<>me
      where a.player_id=me and m.status='completed' and (own or b.player_id=target)
    ), ranked as (
      select *,row_number() over(partition by player_id order by completed_at desc,id) as pos from mine
    ), results as (
      select player_id,max(completed_at) as last_at,
        jsonb_build_array(count(*) filter(where outcome='win'),count(*) filter(where outcome in ('loss','forfeit')),
          count(*) filter(where outcome='draw')) as record,
        jsonb_agg(jsonb_build_array(match_format,my_score,their_score,outcome)
          order by pos) filter(where pos<=3) as recent
      from ranked group by player_id
    ), players as (
      select trivia_private.showcase_identity(player_id) as card,record,recent,last_at from results
      order by last_at desc,player_id limit 30
    )
    select coalesce(jsonb_agg(card||jsonb_build_object('record',record,'recent',recent)
      order by last_at desc) filter(where card is not null),'[]') into rivals from players;
  end if;
  return identity_card || jsonb_build_object(
    'self',target=me,'view',preview,'relationship',coalesce(relationship,'none'),
    'category',prefs->>'category','mode',prefs->>'mode','motto',prefs->'motto',
    'badge',case when badges ? (prefs->>'badge') then prefs->>'badge' else '' end,
    'featured',pinned,'medals',medals,'badges',badges,'allAwards',awards,
    'signature',selected,'value',headline,'rivals',rivals)
    || case when career then jsonb_build_object('solo',solo,'duels',duels,'party',party) else '{}' end
    || case when own then jsonb_build_object('privacy',jsonb_build_object(
        'career',prefs->>'career','awards',prefs->>'awards'),'revision',coalesce(rev,0)) else '{}' end
    || case when target<>me then jsonb_build_object('viewer',viewer) else '{}' end;
end;
$$;
revoke all on function trivia_private.player_showcase(jsonb) from public,anon,authenticated,service_role;
grant execute on function trivia_private.player_showcase(jsonb) to authenticated;
create function public.player_showcase(p_args jsonb)
returns jsonb language sql security invoker set search_path=''
return trivia_private.player_showcase(p_args);
revoke all on function public.player_showcase(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.player_showcase(jsonb) to authenticated;
