-- Only issued unlocks need receipts. The existing account lock serialises collection reads and results.
create table trivia_private.collection_receipts (
  player uuid not null references auth.users(id) on delete cascade,
  run_id uuid not null,
  portraits text[] not null check (cardinality(portraits)>0),
  primary key (player,run_id)
);
alter table trivia_private.collection_receipts enable row level security;
revoke all on trivia_private.collection_receipts from public,anon,authenticated,service_role;

create or replace function trivia_private.rush_collection(p_args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=trivia_private.shop_player();
 op text:=coalesce(p_args->>'action','read');
 progress trivia_private.collection_progress;
 titles jsonb;
 shop jsonb;
 stats jsonb;
 xp jsonb;
 counts jsonb;
 owned text[];
 earned text[];
 fresh text[];
 result_run uuid;
 replay text[];
 tracked_id text;
 target jsonb;
 goal text;
 achievement jsonb;
 mastery trivia_private.mastery_titles;
 tracked jsonb;
 ids text[];
 amount int;
 n int;
 entry record;
begin
 if jsonb_typeof(p_args) is distinct from 'object' or op not in ('read','track','equip','buy','results') then
  raise exception using errcode='PT400',message='Invalid collection action';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(me::text,8462));
 select * into progress from trivia_private.collection_progress where player=me;
 titles:=public.get_my_titles();
 shop:=public.get_my_shop();
 select coalesce(jsonb_object_agg(category_id,p.xp),'{}') into xp from public.player_category_progress p where player_id=me;
 select coalesce(jsonb_object_agg(a->>'id',a->'current'),'{}') into counts from jsonb_array_elements(titles->'achievements') a;
 owned:=array(
  select title_id from trivia_private.mastery_unlocks where player_id=me
  union select unnest(progress.earned)
  union select item_id from trivia_private.shop_purchases where player_id=me
  union select a->>'id' from jsonb_array_elements(titles->'achievements') a where (a->>'unlocked')::boolean
 );
 stats:=jsonb_build_object(
   'first_steps',(exists(select from trivia_private.wallet_completions where player_id=me and units<>'{}'::jsonb)
     or exists(select from trivia_private.estimate_results where player_id=me and not left_early and submitted_count>=3))::int,
   'aye_aye_captain',progress.captain::int,
   'stash_the_loot',(select coalesce(sum(amounts.amount),0) from trivia_private.wallet_entries amounts where player_id=me and kind='reward'),
   'feeding_frenzy',(select count(*) from public.duel_matches where winner_id=me and result_reason='score'),
   'fast_food',(select quick from trivia_private.achievement_counters where player_id=me),
   'last_second_genius',progress.late::int,
   'calculated_risk',progress.fifty::int,
   'im_not_leaving',progress.rematch::int,
   -- The wallet's unique claim is the first eligible completion across all guilds on that UTC day.
   'total_eclipse',(select count(*) from trivia_private.wallet_completions
      where player_id=me and mode='daily' and claim_day is not null and units ? 'daily_perfect')
 );
 for entry in select * from trivia_private.portrait_rules order by id loop
  n:=coalesce((stats->>(entry.rule->>'key'))::int,0);
  counts:=counts||jsonb_build_object(entry.id,n);
  if n>=(entry.rule->>'target')::int or
     (entry.rule?'ids' and array(select jsonb_array_elements_text(entry.rule->'ids')) <@ owned)
  then owned:=array_append(owned,entry.id); end if;
 end loop;
 earned:=array(select id from trivia_private.portrait_rules where id=any(owned) order by id);
 fresh:=array(select unnest(earned) except select unnest(progress.earned));
 tracked_id:=case when op='track' then p_args->>'item' else progress.tracked end;
 if op='track' and tracked_id is not null and not exists(
  select from trivia_private.portrait_rules where id=tracked_id union all
  select from trivia_private.mastery_titles where id=tracked_id union all
  select from trivia_private.achievement_titles where id=tracked_id) then
  raise exception using errcode='PT400',message='Unknown goal';
 end if;
 if op='track' or (cardinality(fresh)>0 and
    (op<>'results' or not exists(select from trivia_private.collection_receipts
      where player=me and run_id=(p_args->>'run')::uuid))) then
  insert into trivia_private.collection_progress(player,earned,tracked) values(me,earned,tracked_id)
  on conflict(player) do update set earned=excluded.earned,tracked=excluded.tracked;
 end if;
 if op='results' then
  result_run:=(p_args->>'run')::uuid;
  -- Older clients can still ask for results. Only a completed, participating run can pin a replay.
  if result_run is not null then
   select portraits into replay from trivia_private.collection_receipts
     where player=me and run_id=result_run;
   if replay is not null then
    fresh:=replay;
   elsif cardinality(fresh)>0 then
    if not exists(select from trivia_private.estimate_results where player_id=me and run_id=result_run and not left_early)
       and not exists(select from trivia_private.party_rooms r join trivia_private.party_seats s on s.room_id=r.id
          where s.player_id=me and s.playing and r.phase='final' and r.step=result_run) then
     raise exception using errcode='PT409',message='Result no longer available';
    end if;
    insert into trivia_private.collection_receipts(player,run_id,portraits) values(me,result_run,fresh);
   end if;
  end if;
  if tracked_id is not null then
   select to_jsonb(p) into target from trivia_private.portrait_rules p where id=tracked_id;
   goal:=case when target#>>'{rule,kind}'='title' then target#>>'{rule,ids,0}' else tracked_id end;
   select a into achievement from jsonb_array_elements(titles->'achievements') a where a->>'id'=goal;
   select * into mastery from trivia_private.mastery_titles where id=goal;
   tracked:=jsonb_build_object('name',coalesce(target->>'name',achievement->>'name',mastery.name),
    'done',tracked_id=any(owned),'xp',mastery.id is not null,
    'current',case when mastery.id is not null then coalesce((xp->>mastery.category_id)::int,0)
     when target#>>'{rule,kind}'='all_titles' then (select count(*) from jsonb_array_elements_text(target#>'{rule,ids}') v where v=any(owned))
     else coalesce((counts->>goal)::int,0) end,
    'total',coalesce(case mastery.level when 2 then 100 when 3 then 300 when 5 then 1000 when 7 then 2100 when 10 then 4500 end,
     (achievement->>'target')::int,(target#>>'{rule,target}')::int,jsonb_array_length(target#>'{rule,ids}'),1));
  end if;
  return jsonb_build_object('tracked',tracked,'rewards',array(select name from trivia_private.portrait_rules where id=any(fresh)));
 end if;
 if op='buy' then
  if jsonb_typeof(p_args->'items') is distinct from 'array' then raise exception using errcode='PT400',message='Choose items'; end if;
  ids:=array(select jsonb_array_elements_text(p_args->'items'));
  -- Lock the quoted rows through settlement. Also reject changes that cancel out in the total.
  perform 1 from trivia_private.shop_items where id=any(ids) order by id for share;
  if p_args ? 'prices' and (select jsonb_object_agg(id,price) from trivia_private.shop_items
     where id=any(ids)) is distinct from p_args->'prices' then
    raise exception using errcode='PT409',message='Price changed';
  end if;
  select count(*),sum(price) into n,amount from trivia_private.shop_items
   where available and id=any(ids) and not id=any(owned) and (requires_portrait is null or requires_portrait=any(earned));
  if n not between 1 and 49 or n<>cardinality(ids) or to_jsonb(amount) is distinct from p_args->'total' then
   raise exception using errcode='PT409',message='Check your collection and prices';
  end if;
  -- One transaction. The existing wallet applies its spending pause and balance checks.
  for entry in select id,price from trivia_private.shop_items where id=any(ids) order by id loop
   perform public.buy_shop_item(entry.id,entry.price,gen_random_uuid());
  end loop;
  owned:=owned||ids;
 elsif op='equip' then
  if jsonb_typeof(p_args->'changes') is distinct from 'object' then raise exception using errcode='PT400',message='Choose a style'; end if;
  for entry in select * from jsonb_each_text(p_args->'changes') loop
   if entry.value is not null and not entry.value=any(owned) then raise exception using errcode='PT403',message='Item locked'; end if;
   if entry.key='portrait' then
    if entry.value is not null and not entry.value=any(earned) then raise exception using errcode='PT403',message='Portrait locked'; end if;
    update trivia_private.collection_progress set portrait=entry.value where player=me;
   elsif entry.key='title' then
    perform public.equip_title(entry.value);
    titles:=public.get_my_titles();
   else
    perform public.equip_shop_item(entry.key,entry.value);
   end if;
  end loop;
 end if;
 if op in ('equip','buy') then shop:=public.get_my_shop(); end if;
 return jsonb_build_object('owned',array(select distinct unnest(owned)),
  'worn',(shop->'equipped')||jsonb_strip_nulls(jsonb_build_object('title',titles->'equippedId')),
  'alias',(select display_name from public.profiles where id=me),
  'offers',(select coalesce(jsonb_object_agg(id,price),'{}'::jsonb) from trivia_private.shop_items
      where available and (requires_portrait is null or requires_portrait=any(earned))),
  'balance',shop->'balance','spending',shop->'spending','counts',counts,'xp',xp,'track',tracked_id,'discovered',fresh);
end $$;
