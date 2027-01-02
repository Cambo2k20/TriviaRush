-- A quiz has a separate clock, receipt and rotation. Its cards belong to Medusa's
-- single private bank. Keep the established battle path and its saved games intact.
create table trivia_private.oracle_attempts (
  player uuid primary key references auth.users(id) on delete cascade,
  bank text not null default 'portrait_medusa_jade' check (bank='portrait_medusa_jade'),
  seen text[] not null default '{}',
  recent text[] not null default '{}',
  hits boolean[] not null default '{}',
  card text,
  turn uuid,
  options text[],
  deadline timestamptz,
  receipt jsonb,
  foreign key(bank,card) references trivia_private.champion_cards(champion,id)
);
alter table trivia_private.oracle_attempts enable row level security;
revoke all on trivia_private.oracle_attempts from public,anon,authenticated,service_role;

-- Remove the old automatic grant without revoking any recorded ownership.
update trivia_private.portrait_rules
set rule='{"kind":"quiz","category":"mythology","enabled":true}'
where id='portrait_medusa_marble' and rule->>'kind'='variant';

create or replace function trivia_private.activate_medusa() returns void
language plpgsql set search_path='' as $$
begin
  if not exists (select from trivia_private.portrait_rules
    where id='portrait_pangaea' and rule->>'kind'='battle') then
    raise exception 'Activate the champion catalogue first';
  end if;
  if not (select count(*)=84 and count(*) filter(where difficulty='easy')=24
    and count(*) filter(where difficulty='medium')=36 and count(*) filter(where difficulty='hard')=24
    and count(distinct lower(choices[1]))=84
    from trivia_private.champion_cards where champion='portrait_medusa_jade') then
    raise exception 'Incomplete Mythology champion bank';
  end if;
  insert into trivia_private.portrait_rules(id,name,rule) values
    ('portrait_medusa_jade','Jade Viper','{"kind":"battle","category":"mythology","enabled":true}'),
    ('portrait_medusa_marble','Marble Oracle','{"kind":"quiz","category":"mythology","enabled":true}');
end $$;

create function trivia_private.oracle_quiz(p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  received timestamptz := clock_timestamp();
  me uuid := trivia_private.shop_player();
  reward constant text := 'portrait_medusa_marble';
  op text := p_args->>'type';
  a trivia_private.oracle_attempts;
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
  if me is null or p_args->>'champion' is distinct from reward or op is null
    or op not in ('start','answer','next') then
    raise exception using errcode='PT400',message='Invalid quiz action';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text,8462));
  if not exists(select from trivia_private.portrait_rules
      where id=reward and rule @> '{"kind":"quiz","enabled":true}')
    or not exists(select from public.player_category_progress
      where player_id=me and category_id='mythology' and xp>=1000) then
    raise exception using errcode='PT403',message='Reach Mythology Level 5 to play';
  end if;
  select exists(select from trivia_private.collection_progress where player=me and reward=any(earned)) into owned;
  if op='start' then
    insert into trivia_private.oracle_attempts(player) values(me) on conflict do nothing;
  end if;
  select * into a from trivia_private.oracle_attempts where player=me for update;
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
    update trivia_private.oracle_attempts set hits=a.hits,receipt=a.receipt where player=me;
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
    update trivia_private.oracle_attempts set seen=a.seen,recent=a.recent,hits=a.hits,
      turn=a.turn,card=q.id,options=a.options,deadline=a.deadline,receipt=null where player=me;
  else
    select * into strict q from trivia_private.champion_cards where champion=a.bank and id=a.card;
  end if;
  return jsonb_build_object('key',a.turn,'prompt',q.prompt,'options',a.options,'owned',owned,
    'remaining',greatest(0,floor(extract(epoch from a.deadline-clock_timestamp())*1000)::int),
    'hits',a.hits,'done',cardinality(a.hits),'correct',cardinality(array_positions(a.hits,true)));
end $$;
revoke all on function trivia_private.oracle_quiz(jsonb) from public,anon,authenticated,service_role;
grant execute on function trivia_private.oracle_quiz(jsonb) to authenticated;

create or replace function public.champion_battle(p_args jsonb) returns jsonb
language sql security invoker set search_path='' return
  case when p_args->>'champion'='portrait_medusa_marble' then trivia_private.oracle_quiz(p_args)
    else trivia_private.champion_battle(p_args) end;
