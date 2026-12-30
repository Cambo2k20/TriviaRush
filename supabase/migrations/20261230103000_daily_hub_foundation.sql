-- Private Daily Hub foundation. No content, deployment switch, legacy Daily
-- rewrite, rewards, or game-bank changes. Packs are pre-reviewed, five cards,
-- and shared across every account on their assigned UTC date.
create table trivia_private.daily_hub_packs (
  mode text not null check (mode in ('trivia','estimate')),
  pack_day date not null,
  cards jsonb not null check (jsonb_typeof(cards)='array' and jsonb_array_length(cards)=5),
  start_ticks integer[] not null default '{}',
  primary key (mode,pack_day)
);

-- Separate from both existing question banks. Unique fact keys, card IDs and
-- normalised prompts across ALL daily packs and both formats.
create table trivia_private.daily_hub_card_keys (
  card_id text primary key,
  fact_key text not null unique,
  prompt_key text not null unique,
  mode text not null,
  pack_day date not null,
  foreign key (mode,pack_day) references trivia_private.daily_hub_packs(mode,pack_day)
    on delete restrict
);

create function trivia_private.daily_hub_prompt_key(s text)
returns text language sql immutable strict set search_path='' as $$
  select regexp_replace(lower(s),'[^[:alnum:]]','','g')
$$;

create function trivia_private.daily_hub_validate_pack()
returns trigger language plpgsql set search_path='' as $$
declare
  c jsonb;
  a jsonb;
  k text;
  prompt_key text;
  category_ids text[] := '{}';
begin
  if tg_op <> 'INSERT' then
    raise exception using errcode='22023',message='Published daily pack is immutable';
  end if;
  if jsonb_typeof(new.cards) is distinct from 'array' or jsonb_array_length(new.cards)<>5 then
    raise exception using errcode='22023',message='Daily packs require exactly five cards';
  end if;
  -- Shared starting ticks are independent of the answers.
  new.start_ticks := '{}';
  for c in select value from jsonb_array_elements(new.cards) loop
    if jsonb_typeof(c) is distinct from 'object' then
      raise exception using errcode='22023',message='Invalid daily card';
    end if;
    foreach k in array array['id','fact_key','category_id','prompt','difficulty','verified_on'] loop
      if jsonb_typeof(c->k) is distinct from 'string' or btrim(c->>k)='' then
        raise exception using errcode='22023',message='Missing daily card property';
      end if;
    end loop;
    if c->>'fact_key' !~ '^[a-z0-9][a-z0-9_.-]{2,127}$'
      or c->>'difficulty' not in ('easy','medium','hard')
      or c->>'verified_on' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or jsonb_typeof(c->'source'->'title') is distinct from 'string'
      or btrim(c->'source'->>'title')=''
      or jsonb_typeof(c->'source'->'url') is distinct from 'string'
      or c->'source'->>'url' !~ '^https://[^/[:space:]]+[^[:space:]]*$'
      or not exists(select 1 from public.question_categories q where q.id=c->>'category_id' and q.is_active)
      then raise exception using errcode='22023',message='Invalid daily metadata';
    end if;
    perform make_date(left(c->>'verified_on',4)::int,substr(c->>'verified_on',6,2)::int,right(c->>'verified_on',2)::int);
    if c->>'category_id'=any(category_ids) then
      raise exception using errcode='22023',message='Daily pack needs five distinct categories';
    end if;
    category_ids := array_append(category_ids,c->>'category_id');
    prompt_key := trivia_private.daily_hub_prompt_key(c->>'prompt');
    -- Existing normal banks remain untouched. Exact/normalised duplicates and
    -- numerical fact keys are also checked on publication; semantic paraphrases
    -- require the private editorial review.
    if exists(select 1 from public.trivia_questions q where q.question_key=c->>'id'
       or trivia_private.daily_hub_prompt_key(q.question_text)=prompt_key)
      or exists(select 1 from trivia_private.estimate_cards e where e.id=c->>'id'
       or e.fact_key=c->>'fact_key'
       or trivia_private.daily_hub_prompt_key(e.card->>'prompt')=prompt_key) then
      raise exception using errcode='22023',message='Daily card overlaps an ordinary question bank';
    end if;
    if new.mode='trivia' then
      if c->>'id' !~ '^daily-trivia-[0-9]{6,}$'
        or jsonb_typeof(c->'options') is distinct from 'array' or jsonb_array_length(c->'options')<>3
        or jsonb_typeof(c->'correct_index') is distinct from 'number' or c->>'correct_index' !~ '^[0-2]$'
        then raise exception using errcode='22023',message='Invalid Daily Trivia card';
      end if;
      for a in select value from jsonb_array_elements(c->'options') loop
        if jsonb_typeof(a) is distinct from 'string' or btrim(a#>>'{}')='' then
          raise exception using errcode='22023',message='Invalid Daily Trivia option';
        end if;
      end loop;
      if (select count(distinct trivia_private.daily_hub_prompt_key(v)) from jsonb_array_elements_text(c->'options') as opt(v))<>3 then
        raise exception using errcode='22023',message='Daily Trivia options must be unique';
      end if;
    elsif new.mode='estimate' then
      if trivia_private.estimate_valid(c) is distinct from true or c->>'status'<>'active'
        then raise exception using errcode='22023',message='Invalid Daily Give or Take card';
      end if;
      new.start_ticks := array_append(new.start_ticks,trivia_private.estimate_start_tick(c));
    end if;
  end loop;
  return new;
end;
$$;
create trigger daily_hub_validate_pack before insert or update or delete
  on trivia_private.daily_hub_packs for each row execute function trivia_private.daily_hub_validate_pack();

create function trivia_private.daily_hub_register_pack()
returns trigger language plpgsql set search_path='' as $$
begin
  insert into trivia_private.daily_hub_card_keys(card_id,fact_key,prompt_key,mode,pack_day)
    select c->>'id',c->>'fact_key',trivia_private.daily_hub_prompt_key(c->>'prompt'),new.mode,new.pack_day
    from jsonb_array_elements(new.cards) as cards(c);
  return new;
end;
$$;
create trigger daily_hub_register_pack after insert on trivia_private.daily_hub_packs
  for each row execute function trivia_private.daily_hub_register_pack();

create table trivia_private.daily_hub_attempts (
  mode text not null,
  pack_day date not null,
  player_id uuid not null references public.profiles(id) on delete cascade,
  opened_at timestamptz,
  finished_at timestamptz,
  answers jsonb not null default '[]' check (jsonb_typeof(answers)='array' and jsonb_array_length(answers)<=5),
  points integer not null default 0 check (points between 0 and 5000),
  correct_count smallint not null default 0 check (correct_count between 0 and 5),
  elapsed_ms integer not null default 0 check (elapsed_ms between 0 and 100000),
  primary key (mode,pack_day,player_id),
  foreign key (mode,pack_day) references trivia_private.daily_hub_packs(mode,pack_day),
  check ((finished_at is not null)=(jsonb_array_length(answers)=5)),
  check (finished_at is null or opened_at is null)
);

alter table trivia_private.daily_hub_packs enable row level security;
alter table trivia_private.daily_hub_card_keys enable row level security;
alter table trivia_private.daily_hub_attempts enable row level security;
revoke all on trivia_private.daily_hub_packs,trivia_private.daily_hub_card_keys,
  trivia_private.daily_hub_attempts from public,anon,authenticated,service_role;

-- Use explicit allowlists. A future card, private metadata or answer is never
-- delivered until the player's current question is answered or times out.
create function trivia_private.daily_hub_state(
  p_mode text,p_day date,p_player uuid,p_now timestamptz)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  pack trivia_private.daily_hub_packs%rowtype;
  a trivia_private.daily_hub_attempts%rowtype;
  c jsonb;
  n integer;
  base jsonb := jsonb_build_object('mode',p_mode,'day',p_day,'server_now',p_now,
    'resets_at',(p_day+1)::timestamp at time zone 'UTC','question_count',5);
begin
  select * into pack from trivia_private.daily_hub_packs where mode=p_mode and pack_day=p_day;
  if not found then return base||jsonb_build_object('status','unavailable'); end if;
  select * into a from trivia_private.daily_hub_attempts
    where mode=p_mode and pack_day=p_day and player_id=p_player;
  if not found then return base||jsonb_build_object('status','ready'); end if;
  n:=jsonb_array_length(a.answers);
  base:=base||jsonb_build_object('review',a.answers,'points',a.points,
    'correct_count',a.correct_count,'elapsed_ms',a.elapsed_ms);
  if a.finished_at is not null then return base||jsonb_build_object('status','complete'); end if;
  if a.opened_at is null then return base||jsonb_build_object('status','reveal','position',n); end if;
  c:=pack.cards->n;
  base:=base||jsonb_build_object('status','playing','position',n+1,
    'deadline',a.opened_at+make_interval(secs=>case when p_mode='trivia' then 15 else 20 end));
  if p_mode='trivia' then
    return base||jsonb_build_object('question',jsonb_build_object('prompt',c->'prompt',
      'category_id',c->'category_id','options',c->'options'));
  end if;
  return base||jsonb_build_object('question',jsonb_strip_nulls(jsonb_build_object(
    'prompt',c->'prompt','category_id',c->'category_id','unit',c->'unit','count_label',c->'count_label',
    'scale',c->'scale','precision',c->'precision','min',c->'min','max',c->'max',
    'step',c->'step','start_tick',pack.start_ticks[n+1])));
end;
$$;

-- Same attempt on web and Discord; the old guild-specific Daily RPC remains
-- as-is for backwards compatibility. No new memberships, wallet credits,
-- achievement events or writes to normal Solo / party records.
create function trivia_private.play_daily_hub(p_mode text,p_action text,
  p_day date,p_position integer,p_pick integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  player uuid := auth.uid();
  now_at timestamptz := statement_timestamp();
  today date := (now_at at time zone 'UTC')::date;
  pack trivia_private.daily_hub_packs%rowtype;
  a trivia_private.daily_hub_attempts%rowtype;
  c jsonb;
  n integer;
  duration_ms integer;
  seconds integer;
  pick integer;
  hit boolean;
  earned integer;
  grade record;
  review jsonb;
begin
  if player is null or not exists(select 1 from auth.users u
    join public.profiles p on p.id=u.id where u.id=player and not u.is_anonymous
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now_at)) then
    raise exception using errcode='PT403',message='Sign in to play a ranked daily challenge';
  end if;
  if p_mode is null or p_mode not in ('trivia','estimate') or p_action is null
    or p_action not in ('view','start','answer','next') then
    raise exception using errcode='22023',message='Invalid daily challenge request';
  end if;
  if p_action<>'view' and p_day is null then
    raise exception using errcode='22023',message='Challenge day required';
  end if;
  if p_action<>'view' and p_day<>today then
    return trivia_private.daily_hub_state(p_mode,today,player,now_at);
  end if;
  if p_action in ('answer','next') and (p_position is null or p_position not between 1 and 5) then
    raise exception using errcode='22023',message='Invalid daily position';
  end if;
  if p_action='answer' and (p_pick is null or p_pick<0 or (p_mode='trivia' and p_pick>2)) then
    raise exception using errcode='22023',message='Invalid daily answer';
  end if;
  select * into pack from trivia_private.daily_hub_packs where mode=p_mode and pack_day=today;
  if not found then return trivia_private.daily_hub_state(p_mode,today,player,now_at); end if;
  if p_action='start' then
    insert into trivia_private.daily_hub_attempts(mode,pack_day,player_id,opened_at)
      values(p_mode,today,player,now_at) on conflict do nothing;
  end if;
  select * into a from trivia_private.daily_hub_attempts
    where mode=p_mode and pack_day=today and player_id=player for update;
  if not found then
    if p_action<>'view' then raise exception using errcode='PT409',message='Start your daily challenge first'; end if;
    return trivia_private.daily_hub_state(p_mode,today,player,now_at);
  end if;
  n:=jsonb_array_length(a.answers);
  if n=5 then return trivia_private.daily_hub_state(p_mode,today,player,now_at); end if;
  if a.opened_at is null then
    if p_action='next' and p_position=n then
      update trivia_private.daily_hub_attempts set opened_at=greatest(now_at,clock_timestamp())
        where mode=p_mode and pack_day=today and player_id=player;
      now_at:=clock_timestamp();
    elsif p_action='answer' and p_position>n then
      raise exception using errcode='PT409',message='Open the next question first';
    end if;
    return trivia_private.daily_hub_state(p_mode,today,player,now_at);
  end if;
  seconds:=case when p_mode='trivia' then 15 else 20 end;
  c:=pack.cards->n;
  if now_at>=a.opened_at+make_interval(secs=>seconds) then
    pick:=null;
  elsif p_action='answer' and p_position=n+1 then
    pick:=p_pick;
  elsif p_action='answer' and p_position>n+1 then
    raise exception using errcode='PT409',message='Refresh your daily challenge';
  else
    return trivia_private.daily_hub_state(p_mode,today,player,now_at);
  end if;
  duration_ms:=least(seconds*1000,greatest(0,floor(extract(epoch from (now_at-a.opened_at))*1000)))::int;
  if p_mode='trivia' then
    hit:=coalesce(pick=(c->>'correct_index')::int,false);
    -- Same points and speed bonus as the existing timed server challenge.
    earned:=case when hit then 100+greatest(0,20-ceil(greatest(0,duration_ms-500)/725.0)::int) else 0 end;
    review:=jsonb_build_object('position',n+1,'prompt',c->'prompt',
      'question',jsonb_build_object('prompt',c->'prompt','category_id',c->'category_id','options',c->'options'),
      'choice',c->'options'->pick,'correct_answer',c->'options'->((c->>'correct_index')::int),
      'is_correct',hit,'points',earned,'explanation',c->'explanation');
  else
    -- Reuse existing Give or Take linear/log grid scorer and exact rules.
    select * into grade from trivia_private.estimate_grade(c,pick);
    hit:=grade.exact;
    earned:=grade.points;
    review:=jsonb_build_object('position',n+1,'prompt',c->'prompt',
      'question',jsonb_strip_nulls(jsonb_build_object(
        'prompt',c->'prompt','category_id',c->'category_id','unit',c->'unit','count_label',c->'count_label',
        'scale',c->'scale','precision',c->'precision','min',c->'min','max',c->'max',
        'step',c->'step','start_tick',pack.start_ticks[n+1])),
      'estimate',grade.estimate,'delta',grade.delta,'answer',c->'answer',
      'points',earned,'exact',grade.exact,'bullseye',grade.bullseye,
      'explanation',c->'explanation','source',trivia_private.estimate_source(c));
  end if;
  update trivia_private.daily_hub_attempts set
    answers=answers||jsonb_build_array(review), points=points+earned,
    correct_count=correct_count+hit::int,elapsed_ms=elapsed_ms+duration_ms,
    opened_at=null,finished_at=case when n=4 then now_at end
    where mode=p_mode and pack_day=today and player_id=player;
  return trivia_private.daily_hub_state(p_mode,today,player,now_at);
end;
$$;

revoke all on function trivia_private.daily_hub_prompt_key(text),
  trivia_private.daily_hub_validate_pack(),trivia_private.daily_hub_register_pack(),
  trivia_private.daily_hub_state(text,date,uuid,timestamptz)
  from public,anon,authenticated,service_role;
-- Match the existing estimate_history pattern: invoker-only public RPC and
-- an authenticated, caller-checked private definer with a fixed search path.
create function public.daily_hub_challenge(p_mode text,p_action text default 'view',
  p_day date default null,p_position integer default null,p_pick integer default null)
returns jsonb language sql security invoker set search_path=''
return trivia_private.play_daily_hub(p_mode,p_action,p_day,p_position,p_pick);
revoke all on function public.daily_hub_challenge(text,text,date,integer,integer),
  trivia_private.play_daily_hub(text,text,date,integer,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.daily_hub_challenge(text,text,date,integer,integer),
  trivia_private.play_daily_hub(text,text,date,integer,integer) to authenticated;
