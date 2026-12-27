-- Give or Take v1. Private storage and pure numeric rules. No question seed,
-- exposure, shared routing, wallet, achievement or public API changes.
create function trivia_private.estimate_valid(c jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
  k text;
  digits int;
  factor numeric;
  lo numeric;
  hi numeric;
  stride numeric;
  truth numeric;
  label jsonb := c->'count_label';
begin
  if jsonb_typeof(c) is distinct from 'object' or not c ?& array[
    'id','revision','fact_key','category_id','difficulty','prompt','unit','scale',
    'precision','min','max','step','answer','definition','source','verified_on',
    'explanation','status','score_version'
  ] then return false; end if;
  foreach k in array array['id','fact_key','category_id','difficulty','prompt','unit',
    'scale','definition','verified_on','explanation','status'] loop
    if jsonb_typeof(c->k)<>'string' or btrim(c->>k)='' then return false; end if;
  end loop;
  if c->>'id' !~ '^num-[0-9]{6,}$'
    or jsonb_typeof(c->'revision')<>'number' or c->>'revision' !~ '^[1-9][0-9]{0,8}$'
    or c->'score_version'<>'1'::jsonb
    or c->>'status' not in ('draft','reviewed','active','retired')
    or c->>'difficulty' not in ('easy','medium','hard')
    or c->>'scale' not in ('linear','log')
    or c->>'verified_on' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or jsonb_typeof(c->'source'->'title') is distinct from 'string'
    or btrim(c->'source'->>'title')=''
    or jsonb_typeof(c->'source'->'url') is distinct from 'string'
    or c->'source'->>'url' !~ '^https://[^/[:space:]]+[^[:space:]]*$'
    or jsonb_typeof(c->'precision')<>'number' or c->>'precision' !~ '^[0-3]$'
    or (c ? 'reference_year' and jsonb_typeof(c->'reference_year')<>'string')
    then return false; end if;
  -- Parse an ISO calendar date without depending on session DateStyle.
  begin
    perform make_date(left(c->>'verified_on',4)::int,substr(c->>'verified_on',6,2)::int,
      right(c->>'verified_on',2)::int);
  exception when datetime_field_overflow then return false;
  end;
  if label is not null then
    if c->>'unit'<>'count' or jsonb_typeof(label)<>'object' then return false; end if;
    if label<>'{"kind":"level"}'::jsonb and (
      label->>'kind' is distinct from 'quantity' or label-array['kind','one','other']<>'{}'::jsonb
      or jsonb_typeof(label->'one') is distinct from 'string'
      or jsonb_typeof(label->'other') is distinct from 'string'
      or btrim(label->>'one')='' or btrim(label->>'other')=''
    ) then return false; end if;
  end if;
  digits := (c->>'precision')::int;
  factor := power(10::numeric,digits);
  foreach k in array array['min','max','step','answer'] loop
    if jsonb_typeof(c->k)<>'string' or c->>k !~
      ('^-?(0|[1-9][0-9]{0,15})' || case when digits=0 then '' else '[.][0-9]{'||digits::text||'}' end || '$')
      then return false; end if;
    if left(c->>k,1)='-' and (c->>k)::numeric=0 then return false; end if;
  end loop;
  lo := (c->>'min')::numeric * factor;
  hi := (c->>'max')::numeric * factor;
  stride := (c->>'step')::numeric * factor;
  truth := (c->>'answer')::numeric * factor;
  if stride<=0 or hi<=lo then return false; end if;
  return greatest(abs(lo),abs(hi),hi-lo)<=9007199254740991
    and truth>lo and truth<hi
    and (c->>'scale'<>'log' or lo>0)
    and (c->>'unit' not in ('year','celsius') or c->>'scale'='linear')
    and (c->>'unit'<>'year' or lo>0)
    and (c->>'unit' not in ('year','count') or digits=0)
    and mod(hi-lo,stride)=0 and mod(truth-lo,stride)=0
    and (hi-lo)/stride<=2147483647;
end;
$$;

create table trivia_private.estimate_cards (
  card jsonb not null check (trivia_private.estimate_valid(card) is true),
  id text generated always as (card->>'id') stored,
  revision integer generated always as ((card->>'revision')::int) stored,
  fact_key text generated always as (card->>'fact_key') stored not null,
  category_id text generated always as (card->>'category_id') stored
    references public.question_categories(id),
  primary key(id,revision)
);
create index estimate_categories on trivia_private.estimate_cards(category_id);
create unique index estimate_active_id on trivia_private.estimate_cards(id) where card->>'status'='active';
create unique index estimate_active_fact on trivia_private.estimate_cards(fact_key) where card->>'status'='active';

-- Reserve a frozen deck for the lifetime of a room's current run. Only
-- opened rounds enter the per-server history, keyed across revisions.
create table trivia_private.estimate_seen (
  guild_id text not null,
  fact_key text not null,
  shown_at timestamptz not null,
  primary key (guild_id,fact_key)
);
create table trivia_private.estimate_rounds (
  room_id uuid references trivia_private.party_rooms on delete cascade,
  number smallint check (number between 1 and 5),
  run_id uuid not null,
  token uuid not null default gen_random_uuid(),
  card jsonb not null,
  start_tick int not null,
  opened_at timestamptz,
  released_at timestamptz,
  primary key (room_id,number)
);
create unique index estimate_dealt on trivia_private.estimate_rounds(room_id,(card->>'fact_key'));
create table trivia_private.estimate_entries (
  room_id uuid,
  number smallint,
  seat bigint references trivia_private.party_seats(seat) on delete cascade,
  tick int check (tick>=0),
  accepted_at timestamptz,
  left_early boolean not null default false,
  grade jsonb,
  primary key (room_id,number,seat),
  foreign key (room_id,number) references trivia_private.estimate_rounds on delete cascade,
  check ((tick is null)=(accepted_at is null))
);
create index estimate_entries_by_seat on trivia_private.estimate_entries(seat);

-- Store only the revision references and grade summaries, never the prompts,
-- answers, raw guesses or names. Discord unlink permanently detaches identity.
create table trivia_private.estimate_games (
  run_id uuid primary key,
  room_id uuid not null,
  guild_id text not null,
  completed_at timestamptz not null,
  player_count smallint not null check (player_count between 2 and 16),
  winner_count smallint not null check (winner_count between 0 and player_count),
  score_version smallint not null check (score_version=1),
  revisions jsonb not null check (jsonb_array_length(revisions)=5)
);
create index estimate_games_session on trivia_private.estimate_games(room_id,completed_at desc);
create table trivia_private.estimate_results (
  run_id uuid references trivia_private.estimate_games on delete cascade,
  position smallint check (position between 1 and 16),
  player_id uuid references public.discord_links(user_id) on delete set null,
  submitted_count smallint not null check (submitted_count between 0 and 5),
  exact_count smallint not null check (exact_count between 0 and submitted_count),
  bullseye_count smallint not null check (bullseye_count between exact_count and submitted_count),
  closest_count smallint not null check (closest_count between 0 and submitted_count),
  total_points int not null check (total_points between 0 and 5000),
  rank smallint not null check (rank between 1 and 16),
  won boolean not null,
  left_early boolean not null,
  grades jsonb not null check (jsonb_array_length(grades)=5),
  primary key(run_id,position),
  unique(run_id,player_id)
);
create index estimate_results_player on trivia_private.estimate_results(player_id);

alter table trivia_private.estimate_cards enable row level security;
alter table trivia_private.estimate_seen enable row level security;
alter table trivia_private.estimate_rounds enable row level security;
alter table trivia_private.estimate_entries enable row level security;
alter table trivia_private.estimate_games enable row level security;
alter table trivia_private.estimate_results enable row level security;
revoke all on trivia_private.estimate_cards,trivia_private.estimate_seen,
  trivia_private.estimate_rounds,trivia_private.estimate_entries,
  trivia_private.estimate_games,trivia_private.estimate_results
  from public,anon,authenticated,service_role;

create function trivia_private.estimate_ticks(c jsonb)
returns int language sql immutable strict set search_path='' as $$
  select (((c->>'max')::numeric-(c->>'min')::numeric)/(c->>'step')::numeric)::int
$$;

-- Draw once, independently of truth. Convert from the same linear or log
-- scale as the scorer, then snap to a legal tick relative to the minimum.
create function trivia_private.estimate_start_tick(c jsonb)
returns int language plpgsql volatile strict set search_path='' as $$
declare
  p numeric := 0.1+0.8*random();
  lo numeric := (c->>'min')::numeric(60,36);
  hi numeric := (c->>'max')::numeric(60,36);
  x numeric;
begin
  x := case when c->>'scale'='log' then lo*power(hi/lo,p) else lo+p*(hi-lo) end;
  return least(trivia_private.estimate_ticks(c),greatest(0,round((x-lo)/(c->>'step')::numeric)))::int;
end;
$$;

create function trivia_private.estimate_value(c jsonb, tick int)
returns text language sql immutable strict set search_path='' as $$
  select round((c->>'min')::numeric + tick*(c->>'step')::numeric,(c->>'precision')::int)::text
$$;

-- The ratio components are for exact comparisons inside the scorer only.
-- In particular a factor of two either side of a log answer is a true tie.
create function trivia_private.estimate_grade(c jsonb, tick int)
returns table(estimate text,delta text,distance numeric,points int,exact boolean,
              bullseye boolean,num numeric,den numeric)
language plpgsql immutable set search_path='' as $$
declare
  x numeric;
  a numeric := (c->>'answer')::numeric;
  lo numeric := (c->>'min')::numeric;
  hi numeric := (c->>'max')::numeric;
begin
  if tick is null then
    points:=0; exact:=false; bullseye:=false;
  else
    if tick<0 or tick>trivia_private.estimate_ticks(c) then
      raise exception using errcode='22023',message='Invalid estimate';
    end if;
    estimate:=trivia_private.estimate_value(c,tick);
    x:=estimate::numeric;
    delta:=round(x-a,(c->>'precision')::int)::text;
    exact:=x=a;
    if c->>'scale'='log' then
      num:=greatest(x,a); den:=least(x,a);
      distance:=ln(num::numeric(66,44)/den)/ln(hi::numeric(66,44)/lo);
      points:=round(round(1000*(1-distance)*(1-distance),22))::int;
    else
      num:=abs(x-a); den:=hi-lo;
      distance:=num::numeric(66,44)/den;
      -- Exact integer half-up rounding even on very wide decimal grids.
      points:=div(2000*(den-num)*(den-num)+den*den,2*den*den)::int;
    end if;
    bullseye:=points>=980;
  end if;
  return next;
end;
$$;

revoke all on function trivia_private.estimate_valid(jsonb),
  trivia_private.estimate_ticks(jsonb),trivia_private.estimate_start_tick(jsonb),
  trivia_private.estimate_value(jsonb,int),trivia_private.estimate_grade(jsonb,int)
  from public,anon,authenticated,service_role;
