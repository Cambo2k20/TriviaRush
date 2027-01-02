-- Champion content stays out of the regular question pool, seed and static build.
create table trivia_private.champion_cards (
  champion text not null,
  id text not null,
  difficulty text not null check (difficulty in ('easy','medium','hard')),
  prompt text not null check (length(trim(prompt)) between 1 and 160),
  choices text[] not null check (array_ndims(choices)=1 and cardinality(choices)=3 and array_position(choices,null) is null
    and choices[1]<>choices[2] and choices[1]<>choices[3] and choices[2]<>choices[3]),
  fact text not null check (length(trim(fact)) between 1 and 200),
  primary key (champion,id),
  unique (champion,prompt)
);

-- One bounded row per player and champion. Only the open turn and latest receipt survive.
create table trivia_private.champion_attempts (
  player uuid references auth.users(id) on delete cascade,
  champion text not null,
  seen text[] not null default '{}',
  recent text[] not null default '{}',
  hp int not null default 6,
  hearts int not null default 3,
  done int not null default 0,
  correct int not null default 0,
  hits boolean[] not null default '{}',
  charged boolean not null default false,
  card text,
  turn uuid,
  options text[],
  deadline timestamptz,
  receipt jsonb,
  primary key(player,champion),
  foreign key(champion,card) references trivia_private.champion_cards(champion,id)
);
alter table trivia_private.champion_cards enable row level security;
alter table trivia_private.champion_attempts enable row level security;
revoke all on trivia_private.champion_cards,trivia_private.champion_attempts from public,anon,authenticated,service_role;

-- Called only by the approved private content import, in the same transaction as the insert.
create function trivia_private.activate_pangaea() returns void
language plpgsql set search_path='' as $$
begin
  if not (select count(*)=84 and count(*) filter(where difficulty='easy')=24
    and count(*) filter(where difficulty='medium')=36 and count(*) filter(where difficulty='hard')=24
    and count(distinct lower(choices[1]))=84
    from trivia_private.champion_cards where champion='portrait_pangaea') then
    raise exception 'Incomplete Geography champion bank';
  end if;
  -- Rules without target or ids cannot unlock via the old stats/title evaluator.
  -- Keep the rows for existing owners, equipped portraits, receipts and matching sets.
  update trivia_private.portrait_rules set rule='{"kind":"retired"}' where rule->>'kind'<>'battle';
  update trivia_private.collection_progress p set tracked=null
    where exists(select from trivia_private.portrait_rules r where r.id=p.tracked and r.rule->>'kind'='retired');
  insert into trivia_private.portrait_rules(id,name,rule)
  values ('portrait_pangaea','Pangaea','{"kind":"battle","category":"geography","enabled":true}');
end $$;
revoke all on function trivia_private.activate_pangaea() from public,anon,authenticated,service_role;

create function trivia_private.champion_battle(p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  me uuid := trivia_private.shop_player();
  boss text := p_args->>'champion';
  op text := p_args->>'type';
  topic text;
  a trivia_private.champion_attempts;
  q trivia_private.champion_cards;
  tier text;
  slot int;
  solution int;
  hit boolean;
  damage int;
  applied int;
  outcome text := '';
  owned boolean;
  deal boolean := false;
  received timestamptz := clock_timestamp();
begin
  if me is null or op is null or op not in ('start','answer','next') then
    raise exception using errcode='PT400',message='Invalid battle action';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text,8462));
  select rule->>'category' into topic from trivia_private.portrait_rules
    where id=boss and rule @> '{"kind":"battle","enabled":true}';
  if topic is null or not exists(select from public.player_category_progress
    where player_id=me and category_id=topic and xp>=100) then
    raise exception using errcode='PT403',message='Battle unavailable';
  end if;
  select exists(select from trivia_private.collection_progress where player=me and boss=any(earned)) into owned;
  if op='start' then
    insert into trivia_private.champion_attempts(player,champion) values(me,boss) on conflict do nothing;
  end if;
  select * into a from trivia_private.champion_attempts where player=me and champion=boss for update;
  if not found or (op<>'start' and (a.turn is null or a.turn::text is distinct from (p_args->>'key'))) then
    raise exception using errcode='PT409',message='Turn has changed';
  end if;
  if op='start' then
    -- Reopening a live card cannot reroll it or restart its clock.
    if a.turn is null or a.receipt is not null or a.deadline<=received then
      a.hp:=6; a.hearts:=3; a.done:=0; a.correct:=0; a.charged:=false; a.hits:='{}';
      deal:=true;
    end if;
  elsif op='next' then
    if a.receipt is null or a.receipt->>'end'<>'' then
      raise exception using errcode='PT409',message='No next turn';
    end if;
    deal:=true;
  else
    if a.receipt is not null then return a.receipt; end if;
    if jsonb_typeof(p_args->'slot') is distinct from 'number' or p_args->>'slot' not in ('-1','0','1','2') then
      raise exception using errcode='PT400',message='Choose an answer';
    end if;
    slot:=case when received>=a.deadline then -1 else (p_args->>'slot')::int end;
    select * into strict q from trivia_private.champion_cards where champion=boss and id=a.card;
    solution:=array_position(a.options,q.choices[1])-1;
    hit:=slot=solution;
    damage:=case when not hit then 0 when a.charged then 2 else 1 end;
    applied:=least(a.hp,damage);
    a.hp:=a.hp-applied;
    a.hearts:=a.hearts-(not hit)::int;
    a.done:=a.done+1;
    a.correct:=a.correct+hit::int;
    a.charged:=hit and not a.charged;
    if a.hp=0 then
      outcome:='won';
      if not owned then
        insert into trivia_private.collection_progress as p(player,earned) values(me,array[boss])
          on conflict(player) do update set earned=array_append(p.earned,boss)
          where not boss=any(p.earned);
      end if;
    elsif a.hearts=0 or a.done=7 then outcome:='lost';
    end if;
    a.receipt:=jsonb_build_object('slot',slot,'solution',solution,'fact',q.fact,'hit',hit,
      'damage',damage,'lastDamage',applied,'hp',a.hp,'hearts',a.hearts,'charged',a.charged,
      'done',a.done,'correct',a.correct,'end',outcome);
    update trivia_private.champion_attempts set hp=a.hp,hearts=a.hearts,charged=a.charged,
      done=a.done,correct=a.correct,hits=array_append(a.hits,hit),receipt=a.receipt where player=me and champion=boss;
    return a.receipt;
  end if;
  if deal then
    if not exists(select from trivia_private.champion_cards where champion=boss and id<>all(a.seen)) then
      a.seen:='{}';
    end if;
    tier:=(array['easy','medium','medium','hard','easy','medium','hard'])[a.done+1];
    select * into strict q from trivia_private.champion_cards where champion=boss and id<>all(a.seen)
      order by (id=any(a.recent)), (difficulty<>tier), random() limit 1;
    a.seen:=array_append(a.seen,q.id);
    a.recent:=(array_prepend(q.id,a.recent))[1:14];
    a.turn:=gen_random_uuid();
    a.card:=q.id;
    a.options:=array(select val from unnest(q.choices) val order by random());
    a.deadline:=clock_timestamp()+interval '15 seconds';
    update trivia_private.champion_attempts set seen=a.seen,recent=a.recent,hp=a.hp,hearts=a.hearts,
      charged=a.charged,done=a.done,correct=a.correct,hits=a.hits,turn=a.turn,card=a.card,options=a.options,
      deadline=a.deadline,receipt=null where player=me and champion=boss;
  else
    select * into strict q from trivia_private.champion_cards where champion=boss and id=a.card;
  end if;
  return jsonb_build_object('key',a.turn,'prompt',q.prompt,'options',a.options,'owned',owned,
    'remaining',greatest(0,floor(extract(epoch from a.deadline-clock_timestamp())*1000)::int),
    'hp',a.hp,'hearts',a.hearts,'charged',a.charged,'done',a.done,'correct',a.correct,'hits',a.hits);
end $$;

create function public.champion_battle(p_args jsonb) returns jsonb language sql security invoker
  set search_path='' return trivia_private.champion_battle(p_args);
revoke all on function public.champion_battle(jsonb),trivia_private.champion_battle(jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.champion_battle(jsonb),trivia_private.champion_battle(jsonb) to authenticated;
