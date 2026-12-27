create table trivia_private.collection_progress (
 player uuid primary key references auth.users(id) on delete cascade,
 captain boolean not null default false, fifty boolean not null default false,
 late boolean not null default false, rematch boolean not null default false,
 next_run timestamptz, portrait text, tracked text, earned text[] not null default '{}'
);
alter table trivia_private.collection_progress enable row level security;
revoke all on trivia_private.collection_progress from public,anon,authenticated,service_role;

create function trivia_private.track_collection() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  card jsonb := old.cards->(case when old.phase='question' then (old.qno-1)%3 else old.qno-1 end);
  team boolean := coalesce(cardinality(new.pick_order)>1,false);
begin
  if old.phase='climb_turn' and new.phase='climb_reveal' and new.climb->>'result' in ('hit','summit')
     and old.expires_at>statement_timestamp() then
    select count(*)>1 into team from trivia_private.party_seats where room_id=new.id and playing;
    insert into trivia_private.collection_progress as p(player,captain,fifty,late)
    select player_id,team,not team and old.climb->'used' ? 'fifty'
      and jsonb_array_length(old.climb->'removed')>0 and not (old.climb ? 'missed'),
      coalesce(card->>'difficulty'='hard' and old.expires_at-statement_timestamp()<interval '1 second',false)
    from trivia_private.party_seats where room_id=new.id and playing and seat=old.picker
    on conflict(player) do update set captain=p.captain or excluded.captain,
      fifty=p.fifty or excluded.fifty,late=p.late or excluded.late;
  elsif old.phase='question' and new.phase='reveal' then
    if card->>'difficulty'='hard' then
      insert into trivia_private.collection_progress(player,late)
      select player_id,true from trivia_private.party_seats
        where room_id=new.id and playing and response_ms>14000 and response_ms<15000
          and card->'options'->>choice=card->>'answer'
      on conflict(player) do update set late=true;
    end if;
    if (new.rush_done or new.qno=15) and team then
      update trivia_private.collection_progress p set rematch=true,next_run=null
       from trivia_private.party_seats s where s.room_id=new.id and s.playing
       and s.player_id=p.player and p.next_run=new.game_started_at and not s.wallet_left;
    end if;
  elsif old.phase='final' and new.phase='pick' and team and new.game_started_at is distinct from old.game_started_at then
    insert into trivia_private.collection_progress(player,next_run)
     select s.player_id,new.game_started_at from trivia_private.party_games g
     join trivia_private.party_results r on r.game_id=g.id
     join trivia_private.party_seats s on s.room_id=g.room_id and s.player_id=r.player_id
     where g.room_id=new.id and g.started_at=old.game_started_at and g.mode='rush' and r.place>1 and s.playing
    on conflict(player) do update set next_run=excluded.next_run;
  end if;
  return null;
end $$;
revoke all on function trivia_private.track_collection() from public,anon,authenticated,service_role;
create trigger zz_rush_collection after update on trivia_private.party_rooms
 for each row when (old.phase is distinct from new.phase) execute function trivia_private.track_collection();


create table trivia_private.portrait_rules(id text primary key,name text not null,rule jsonb not null);
alter table trivia_private.portrait_rules enable row level security;
revoke all on trivia_private.portrait_rules from public,anon,authenticated,service_role;
insert into trivia_private.portrait_rules values
 ('portrait_sir_waddles','Sir Waddles','{"kind":"milestone","key":"first_steps","target":1}'),
 ('portrait_professor_hoot','Professor Hoot','{"kind":"title","ids":["ach_perfect"]}'),
 ('portrait_captain_quackers','Captain Quackers','{"kind":"milestone","key":"aye_aye_captain","target":1}'),
 ('portrait_raccoon_bandit','Raccoon Bandit','{"kind":"milestone","key":"stash_the_loot","target":500}'),
 ('portrait_dj_capybara','DJ Capybara','{"kind":"title","ids":["ach_roll"]}'),
 ('portrait_sharky','Sharky','{"kind":"milestone","key":"feeding_frenzy","target":5}'),
 ('portrait_wee_nessie','Wee Nessie','{"kind":"title","ids":["geography_2"]}'),
 ('portrait_chip_thief','Chip Thief','{"kind":"milestone","key":"fast_food","target":1}'),
 ('portrait_the_wild_haggis','The Wild Haggis','{"kind":"title","ids":["food_drink_3"]}'),
 ('portrait_granite_guardian','Granite Guardian','{"kind":"title","ids":["ach_mountaineer"]}'),
 ('portrait_the_highlander','The Highlander','{"kind":"title","ids":["ach_king"]}'),
 ('portrait_tartan_terror','Tartan Terror','{"kind":"title","ids":["nature_animals_3"]}'),
 ('portrait_medusa','Medusa','{"kind":"title","ids":["mythology_5"]}'),
 ('portrait_anubis','Anubis','{"kind":"all_titles","ids":["history_3","mythology_3"]}'),
 ('portrait_poseidon','Poseidon','{"kind":"title","ids":["mythology_7"]}'),
 ('portrait_plague_doctor','Plague Doctor','{"kind":"title","ids":["science_5"]}'),
 ('portrait_the_lich','The Lich','{"kind":"title","ids":["gaming_7"]}'),
 ('portrait_fallen_angel','Fallen Angel','{"kind":"title","ids":["ach_comeback"]}'),
 ('portrait_last_brain_cell','Last Brain Cell','{"kind":"milestone","key":"last_second_genius","target":1,"difficulty":"hard","remaining_ms_exclusive":1000}'),
 ('portrait_buffering','Buffering','{"kind":"title","ids":["technology_2"]}'),
 ('portrait_pure_guess','Pure Guess','{"kind":"milestone","key":"calculated_risk","target":1}'),
 ('portrait_big_brain','Big Brain','{"kind":"title","ids":["ach_google"]}'),
 ('portrait_rage_quit','Rage Quit','{"kind":"milestone","key":"im_not_leaving","target":1,"mode":"party_rush","prior_result":"loss","immediate_rematch":true}'),
 ('portrait_couch_potato','Couch Potato','{"kind":"title","ids":["entertainment_3"]}'),
 ('portrait_the_void','The Void','{"kind":"title","ids":["ach_clean"]}'),
 ('portrait_golden_pharaoh','Golden Pharaoh','{"kind":"title","ids":["history_7"]}'),
 ('portrait_cyber_ronin','Cyber Ronin','{"kind":"all_titles","ids":["technology_5","gaming_5"]}'),
 ('portrait_the_mimic','The Mimic','{"kind":"title","ids":["ach_jack"]}'),
 ('portrait_solar_eclipse','Solar Eclipse','{"kind":"milestone","key":"total_eclipse","target":10,"score":5,"per_date":"first_eligible","consecutive":false}'),
 ('portrait_the_grandmaster','The Grandmaster','{"kind":"title","ids":["ach_wiki"]}');

alter table trivia_private.shop_items drop constraint shop_items_slot_check,
 add constraint shop_items_slot_check check(slot in ('colour','banner','plate','frame','entrance','answer_effect','victory')),
 add column requires_portrait text references trivia_private.portrait_rules(id);
insert into trivia_private.shop_items(id,slot,name,price,sort_order,requires_portrait) values
 ('answer_effect_tartan_stamp','answer_effect','Tartan Stamp',25,100,'portrait_tartan_terror'),
 ('banner_highland_sunset','banner','Highland Sunset',75,101,'portrait_tartan_terror'),
 ('entrance_off_the_lead','entrance','Off the Lead',50,102,'portrait_tartan_terror'),
 ('frame_best_in_show','frame','Best in Show',125,103,'portrait_tartan_terror'),
 ('answer_effect_beat_drop','answer_effect','Beat Drop',25,104,'portrait_dj_capybara'),
 ('banner_midnight_frequency','banner','Midnight Frequency',75,105,'portrait_dj_capybara'),
 ('entrance_in_the_mix','entrance','In the Mix',50,106,'portrait_dj_capybara'),
 ('frame_on_air','frame','On Air',125,107,'portrait_dj_capybara'),
 ('victory_main_stage','victory','Main Stage',50,108,'portrait_dj_capybara'),
 ('answer_effect_bubble_bite','answer_effect','Bubble Bite',25,109,'portrait_sharky'),
 ('plate_reef_rider','plate','Reef Rider',50,110,'portrait_sharky'),
 ('banner_glass_bottom','banner','Glass Bottom',75,111,'portrait_sharky'),
 ('entrance_fin_first','entrance','Fin First',50,112,'portrait_sharky'),
 ('frame_jaws_of_fame','frame','Jaws of Fame',125,113,'portrait_sharky'),
 ('answer_effect_safe_cracker','answer_effect','Safe Cracker',25,114,'portrait_raccoon_bandit'),
 ('plate_wanted','plate','Wanted',50,115,'portrait_raccoon_bandit'),
 ('banner_the_getaway','banner','The Getaway',75,116,'portrait_raccoon_bandit'),
 ('frame_laser_grid','frame','Laser Grid',125,117,'portrait_raccoon_bandit'),
 ('victory_clean_getaway','victory','Clean Getaway',50,118,'portrait_raccoon_bandit'),
 ('answer_effect_stone_cold','answer_effect','Stone Cold',25,119,'portrait_medusa'),
 ('banner_temple_of_echoes','banner','Temple of Echoes',75,120,'portrait_medusa'),
 ('plate_gilded_laurel','plate','Gilded Laurel',50,121,'portrait_medusa'),
 ('frame_serpent_crown','frame','Serpent Crown',125,122,'portrait_medusa'),
 ('victory_a_winning_stare','victory','A Winning Stare',50,123,'portrait_medusa'),
 ('answer_effect_feather_of_truth','answer_effect','Feather of Truth',25,124,'portrait_anubis'),
 ('banner_across_the_duat','banner','Across the Duat',75,125,'portrait_anubis'),
 ('plate_royal_cartouche','plate','Royal Cartouche',50,126,'portrait_anubis'),
 ('entrance_guardian_of_the_gates','entrance','Guardian of the Gates',50,127,'portrait_anubis'),
 ('frame_scarab_seal','frame','Scarab Seal',125,128,'portrait_anubis'),
 ('answer_effect_trident_strike','answer_effect','Trident Strike',25,129,'portrait_poseidon'),
 ('banner_the_sunken_city','banner','The Sunken City',75,130,'portrait_poseidon'),
 ('entrance_part_the_waters','entrance','Part the Waters',50,131,'portrait_poseidon'),
 ('frame_crown_of_the_deep','frame','Crown of the Deep',125,132,'portrait_poseidon'),
 ('victory_king_tide','victory','King Tide',50,133,'portrait_poseidon'),
 ('answer_effect_soul_spark','answer_effect','Soul Spark',25,134,'portrait_the_lich'),
 ('plate_forbidden_tome','plate','Forbidden Tome',50,135,'portrait_the_lich'),
 ('banner_the_silent_keep','banner','The Silent Keep',75,136,'portrait_the_lich'),
 ('frame_phylactery','frame','Phylactery',125,137,'portrait_the_lich'),
 ('victory_encore_from_below','victory','Encore from Below',50,138,'portrait_the_lich'),
 ('answer_effect_perfect_cut','answer_effect','Perfect Cut',25,139,'portrait_cyber_ronin'),
 ('plate_swordsmith','plate','Swordsmith',50,140,'portrait_cyber_ronin'),
 ('banner_rain_over_kyoto','banner','Rain over Kyoto',75,141,'portrait_cyber_ronin'),
 ('entrance_afterimage','entrance','Afterimage',50,142,'portrait_cyber_ronin'),
 ('frame_shogun_circuit','frame','Shogun Circuit',125,143,'portrait_cyber_ronin'),
 ('answer_effect_event_horizon','answer_effect','Event Horizon',25,144,'portrait_the_void'),
 ('banner_bent_starlight','banner','Bent Starlight',75,145,'portrait_the_void'),
 ('entrance_out_of_nowhere','entrance','Out of Nowhere',50,146,'portrait_the_void'),
 ('frame_singularity','frame','Singularity',125,147,'portrait_the_void'),
 ('victory_big_bang','victory','Big Bang',50,148,'portrait_the_void');

create function trivia_private.check_portrait_purchase() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from trivia_private.shop_items i where i.id=new.item_id and i.requires_portrait is not null
   and not exists(select from trivia_private.collection_progress p where p.player=new.player_id and i.requires_portrait=any(p.earned))) then
   raise exception using errcode='PT403',message='Earn the character before buying this item';
 end if;
 return new;
end $$;
revoke all on function trivia_private.check_portrait_purchase() from public,anon,authenticated,service_role;
create trigger check_portrait_purchase before insert on trivia_private.shop_purchases for each row execute function trivia_private.check_portrait_purchase();

CREATE OR REPLACE FUNCTION trivia_private.equip_shop_item(p_slot text, p_item_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := trivia_private.shop_player();
begin
  if p_slot is null or p_slot not in ('colour','banner','plate','frame','entrance','answer_effect','victory') then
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
$function$
;


CREATE OR REPLACE FUNCTION trivia_private.shop_styles(player uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_object_agg(slot,asset) from (
   select e.slot,i.asset from trivia_private.shop_equipped e join trivia_private.shop_items i on i.id=e.item_id where e.player_id=$1
   union all select 'portrait',p.portrait from trivia_private.collection_progress p where p.player=$1 and p.portrait is not null
  ) styles
$function$
;


-- Only the account owner can see progress, balance or a tracked goal.
create function trivia_private.rush_collection(p_args jsonb)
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
   'total_eclipse',(select count(*) from (select distinct on(challenge_day) score from trivia_private.daily_server_attempts where player_id=me and finished_at is not null order by challenge_day,finished_at,guild_id) d where score=5)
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
 if op='results' then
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
 if op='track' and tracked_id is not null and not exists(
  select from trivia_private.portrait_rules where id=tracked_id union all
  select from trivia_private.mastery_titles where id=tracked_id union all
  select from trivia_private.achievement_titles where id=tracked_id) then
  raise exception using errcode='PT400',message='Unknown goal';
 end if;
 if op='track' or cardinality(fresh)>0 then
  insert into trivia_private.collection_progress(player,earned,tracked) values(me,earned,tracked_id)
  on conflict(player) do update set earned=excluded.earned,tracked=excluded.tracked;
 end if;
 if op='buy' then
  if jsonb_typeof(p_args->'items') is distinct from 'array' then raise exception using errcode='PT400',message='Choose items'; end if;
  ids:=array(select jsonb_array_elements_text(p_args->'items'));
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
  'balance',shop->'balance','spending',shop->'spending','counts',counts,'xp',xp,'track',tracked_id,'discovered',fresh);
end $$;

create function public.rush_collection(p_args jsonb)
 returns jsonb language sql security invoker set search_path='' return trivia_private.rush_collection(p_args);
revoke all on function public.rush_collection(jsonb),trivia_private.rush_collection(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.rush_collection(jsonb),trivia_private.rush_collection(jsonb) to authenticated;

-- Keep old clients on the original shop catalogue. R6 reads its set ownership directly.
CREATE OR REPLACE FUNCTION trivia_private.get_my_shop()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      where i.requires_portrait is null and (i.available or p.item_id is not null)
    ),'[]'::jsonb),
    'equipped', coalesce(trivia_private.shop_styles(me),'{}'::jsonb)
  );
end;
$function$
;
