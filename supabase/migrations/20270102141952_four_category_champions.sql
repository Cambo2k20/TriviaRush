-- Preserve all earlier turns and rewards. Catalogue entries appear only after
-- the corresponding private bank is installed by the database owner.
alter table trivia_private.variant_attempts
  drop constraint variant_attempts_bank_check,
  add constraint variant_attempts_bank_check check (bank in (
    'portrait_medusa_jade','portrait_pangaea',
    'portrait_folio','portrait_ronin_core','portrait_dr_flint','portrait_doctor_core'
  ));

create table trivia_private.champion_pairs (
  bank text primary key,
  variant text not null unique,
  category text not null unique,
  base_name text not null,
  variant_name text not null
);
alter table trivia_private.champion_pairs enable row level security;
revoke all on trivia_private.champion_pairs from public,anon,authenticated,service_role;
insert into trivia_private.champion_pairs values
  ('portrait_pangaea','portrait_pangaea_caldera','geography','Pangaea','Caldera'),
  ('portrait_medusa_jade','portrait_medusa_marble','mythology','Jade Viper','Marble Oracle'),
  ('portrait_folio','portrait_folio_midnight','art_literature','Folio','Midnight Edition'),
  ('portrait_ronin_core','portrait_ronin_overclock','technology','Cyber Ronin','Overclock'),
  ('portrait_dr_flint','portrait_flint_sun_vault','history','Dr Flint','Sun Vault'),
  ('portrait_doctor_core','portrait_doctor_elixir','science','Plague Doctor','Elixir');

create function trivia_private.activate_champion(p_bank text) returns void
language plpgsql set search_path='' as $$
declare
  pair trivia_private.champion_pairs;
begin
  select * into pair from trivia_private.champion_pairs where bank=p_bank;
  if not found or p_bank in ('portrait_pangaea','portrait_medusa_jade') then
    raise exception 'Unknown expansion bank';
  end if;
  if not exists (select from trivia_private.portrait_rules
    where id='portrait_pangaea' and rule @> '{"kind":"battle","category":"geography"}') then
    raise exception 'Activate champion catalogue first';
  end if;
  if not (select count(*)=84 and count(*) filter(where difficulty='easy')=24
    and count(*) filter(where difficulty='medium')=36 and count(*) filter(where difficulty='hard')=24
    and count(distinct lower(trim(choices[1])))=84
    from trivia_private.champion_cards where champion=p_bank) then
    raise exception 'Incomplete champion bank';
  end if;
  -- Never replace a rule an operator has disabled.
  insert into trivia_private.portrait_rules(id,name,rule) values
    (pair.bank,pair.base_name,jsonb_build_object('kind','battle','category',pair.category,'enabled',true)),
    (pair.variant,pair.variant_name,jsonb_build_object('kind','quiz','category',pair.category,'enabled',true))
    on conflict(id) do nothing;
end $$;
revoke all on function trivia_private.activate_champion(text) from public,anon,authenticated,service_role;

create or replace function trivia_private.champion_quiz(p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  received timestamptz := clock_timestamp();
  me uuid := trivia_private.shop_player();
  reward text := p_args->>'champion';
  source_bank text;
  topic text;
  op text := p_args->>'type';
  a trivia_private.variant_attempts;
  q trivia_private.champion_cards;
  tier text;
  slot int;
  solution int;
  hit boolean;
  correct int;
  done int;
  outcome text := '';
  owned boolean;
  deal boolean := false;
begin
  -- The request chooses only a reward. Eligibility and cards come from its fixed category.
  select bank,category into source_bank,topic
    from trivia_private.champion_pairs where variant=reward;
  if not found then
    raise exception using errcode='PT400',message='Invalid quiz portrait';
  end if;
  if me is null or op is null or op not in ('start','answer','next') then
    raise exception using errcode='PT400',message='Invalid quiz action';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text,8462));
  if not exists(select from trivia_private.portrait_rules
      where id=reward and rule->>'category'=topic and rule @> '{"kind":"quiz","enabled":true}')
    or not exists(select from public.player_category_progress
      where player_id=me and category_id=topic and xp>=1000) then
    raise exception using errcode='PT403',message='Reach '||case when topic='art_literature' then 'Art & Literature' else initcap(topic) end||' Level 5 to play';
  end if;
  select exists(select from trivia_private.collection_progress where player=me and reward=any(earned)) into owned;
  if op='start' then
    insert into trivia_private.variant_attempts(player,bank) values(me,source_bank) on conflict do nothing;
  end if;
  select * into a from trivia_private.variant_attempts where player=me and bank=source_bank for update;
  if not found or (op<>'start' and (a.turn is null or a.turn::text is distinct from (p_args->>'key'))) then
    raise exception using errcode='PT409', message='Quiz turn has changed';
  end if;
  if op='start' then
    if a.turn is null or a.receipt is not null or a.deadline<=received then
      a.hits:='{}';
      deal:=true;
    end if;
  elsif op='next' then
    if a.receipt is null or cardinality(a.hits)>=7 then
      raise exception using errcode='PT409',message='No next question';
    end if;
    deal:=true;
  else
    if a.receipt is not null then return a.receipt; end if;
    if jsonb_typeof(p_args->'slot') is distinct from 'number' or p_args->>'slot' not in ('-1','0','1','2') then
      raise exception using errcode='PT400',message='Choose an answer';
    end if;
    slot:=case when received>=a.deadline then -1 else (p_args->>'slot')::int end;
    select * into strict q from trivia_private.champion_cards where champion=a.bank and id=a.card;
    solution:=array_position(a.options,q.choices[1])-1;
    hit:=slot=solution;
    a.hits:=array_append(a.hits,hit);
    done:=cardinality(a.hits);
    correct:=cardinality(array_positions(a.hits,true));
    if done=7 then
      outcome:=case when correct>=6 then 'won' else 'lost' end;
      if correct>=6 and not owned then
        insert into trivia_private.collection_progress as p(player,earned) values(me,array[reward])
          on conflict(player) do update set earned=array_append(p.earned,reward)
          where not reward=any(p.earned);
      end if;
    end if;
    a.receipt:=jsonb_build_object('slot',slot,'solution',solution,'fact',q.fact,'hit',hit,
      'done',done,'correct',correct,'end',outcome);
    update trivia_private.variant_attempts set hits=a.hits,receipt=a.receipt where player=me and bank=source_bank;
    return a.receipt;
  end if;
  if deal then
    tier:=(array['medium','hard','medium','hard','medium','hard','hard'])[cardinality(a.hits)+1];
    -- Exhaust each tier independently. With 24 hard cards and 36 medium, this
    -- keeps the pass difficulty constant even across aborted attempts.
    if not exists(select from trivia_private.champion_cards
      where champion=a.bank and difficulty=tier and id<>all(a.seen)) then
      a.seen:=array(select id from trivia_private.champion_cards
        where champion=a.bank and difficulty<>tier and id=any(a.seen));
    end if;
    select * into strict q from trivia_private.champion_cards
      where champion=a.bank and difficulty=tier and id<>all(a.seen)
      order by (id=any(a.recent)),random() limit 1;
    a.seen:=array_append(a.seen,q.id);
    a.recent:=(array_prepend(q.id,a.recent))[1:14];
    a.turn:=gen_random_uuid();
    a.options:=array(select val from unnest(q.choices) val order by random());
    a.deadline:=clock_timestamp()+interval '15 seconds';
    update trivia_private.variant_attempts set seen=a.seen,recent=a.recent,hits=a.hits,
      turn=a.turn,card=q.id,options=a.options,deadline=a.deadline,receipt=null where player=me and bank=source_bank;
  else
    select * into strict q from trivia_private.champion_cards where champion=a.bank and id=a.card;
  end if;
  return jsonb_build_object('key',a.turn,'prompt',q.prompt,'options',a.options,'owned',owned,
    'remaining',greatest(0,floor(extract(epoch from a.deadline-clock_timestamp())*1000)::int),
    'hits',a.hits,'done',cardinality(a.hits),'correct',cardinality(array_positions(a.hits,true)));
end $$;
revoke all on function trivia_private.champion_quiz(jsonb) from public,anon,authenticated,service_role;
grant execute on function trivia_private.champion_quiz(jsonb) to authenticated;

create or replace function public.champion_battle(p_args jsonb) returns jsonb
language sql security invoker set search_path='' return
  case when p_args->>'champion' in (
    'portrait_medusa_marble','portrait_pangaea_caldera',
    'portrait_folio_midnight','portrait_ronin_overclock','portrait_flint_sun_vault','portrait_doctor_elixir')
    then trivia_private.champion_quiz(p_args)
    else trivia_private.champion_battle(p_args) end;
