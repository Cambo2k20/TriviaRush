-- R5d. Goals are private and free to try. Only the database owner can schedule
-- a paid trial. The separate R2 Daily pack, first win and prices never change.
create table trivia_private.goal_settings (
  singleton boolean primary key default true check (singleton),
  start_day date
);
insert into trivia_private.goal_settings default values;

-- Reserve a slot even during preview. A subsequent change of settings cannot
-- turn yesterday's goals into cash or discard a pending player's original claim.
create table trivia_private.goal_claims (
  player_id uuid not null,
  day date not null,
  slot text not null check (slot in ('play','knowledge','together')),
  run_id uuid not null,
  goal_version smallint not null default 1 check (goal_version = 1),
  rule_version integer not null references trivia_private.wallet_rules(version),
  coins smallint not null check (coins = 0 or coins = case when slot='play' then 5 else 10 end),
  receipt_id uuid,
  retry_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  last_error_code text,
  primary key (player_id, day, slot),
  unique (player_id, run_id, slot),
  foreign key (player_id, run_id) references trivia_private.wallet_completions(player_id, run_id) on delete cascade,
  foreign key (player_id, receipt_id) references trivia_private.wallet_entries(player_id, id) on delete cascade
);
create index goal_due on trivia_private.goal_claims(retry_at, player_id)
  where coins > 0 and receipt_id is null;
alter table trivia_private.goal_settings enable row level security;
alter table trivia_private.goal_claims enable row level security;
revoke all on trivia_private.goal_settings, trivia_private.goal_claims from public, anon, authenticated, service_role;

create function trivia_private.set_goal_payouts(enabled boolean)
returns date language sql strict set search_path = '' as $$
  update trivia_private.goal_settings
    set start_day = case when enabled then coalesce(start_day,(statement_timestamp() at time zone 'UTC')::date + 1) end
    where singleton returning start_day
$$;

create or replace function trivia_private.goal_payouts(p_day date)
returns boolean language sql stable set search_path = '' as $$
  select exists (select from trivia_private.goal_settings where singleton and start_day <= p_day)
$$;

-- Reuse the ordered, deduplicated R5a finishes. Limit a saved receipt to its
-- own point in the day, even after later games. In the settlement transaction
-- the current row may still be waiting for processed_at.
create function trivia_private.goal_progress(p_player uuid, p_day date, p_through bigint)
returns table(slot text, label text, target integer, progress integer, coins integer)
language sql stable set search_path = '' as $$
  with played as (
    select mode = 'party_rush' as rush, mode = 'climb' as climb,
      (facts->>'answered')::int as answers, (facts->>'hits')::int as hits,
      coalesce((facts->>'medium')::int,0) + coalesce((facts->>'hard')::int,0) as tough
    from trivia_private.achievement_events
    where player_id=p_player and day=p_day and (processed_at is not null or seq=p_through)
      and (p_through is null or seq <= p_through)
      and (facts->>'eligible')::boolean and not coalesce((facts->>'left')::boolean,false)
      and (mode in ('solo','solo_rush','solo_climb','party_rush','climb')
        or (mode='daily' and (facts->>'first_daily')::boolean))
  ), tally as (
    select count(*) games, sum(answers) answers, sum(hits) hits, max(hits) best, sum(tough) tough,
      count(*) filter (where rush or climb) team, sum(answers) filter (where rush or climb) team_answers,
      count(distinct rush) filter (where rush or climb) team_modes
    from played
  )
  select v.slot,v.label,v.target,least(v.target,coalesce(v.progress,0))::int,v.coins
  from tally cross join lateral (values
    (0,'play',     'Finish one game',                    1,games,        5),
    (0,'knowledge','Give six correct answers',           6,hits,        10),
    (0,'together', 'Finish two multiplayer lobby games', 2,team,        10),
    (1,'play',     'Answer five questions',              5,answers,      5),
    (1,'knowledge','Get three right in one game',        3,best,        10),
    (1,'together', 'Play a group race and a team Climb', 2,team_modes,  10),
    (2,'play',     'Finish two games',                   2,games,        5),
    (2,'knowledge','Get two medium or hard cards right', 2,tough,       10),
    (2,'together', 'Answer six in multiplayer lobby games',6,team_answers,10)
  ) as v(rotation,slot,label,target,progress,coins)
  where v.rotation = ((p_day - date '2026-12-26') % 3 + 3) % 3
$$;

-- Stable source ID plus the per-slot reason allows the ordinary receipt to
-- include these credits. A failed bonus never rolls back a match or base award.
create function trivia_private.pay_goal(p_player uuid, p_day date, p_slot text)
returns void language plpgsql set search_path = '' as $$
declare
  claim trivia_private.goal_claims%rowtype;
  receipt uuid;
begin
  select * into claim from trivia_private.goal_claims
    where player_id=p_player and day=p_day and slot=p_slot and coins>0 and receipt_id is null for update;
  if not found then return; end if;
  begin
    receipt := trivia_private.post_wallet_entry(p_player,'reward',claim.run_id,'goal_' || p_slot,
                                                claim.coins,claim.rule_version);
    update trivia_private.goal_claims set receipt_id=receipt, attempts=attempts+1, retry_at=null, last_error_code=null
      where player_id=p_player and day=p_day and slot=p_slot;
  exception when others then
    update trivia_private.goal_claims set attempts=attempts+1, last_error_code=sqlstate,
      retry_at=clock_timestamp() + interval '1 minute' * (1 << least(attempts,6))
      where player_id=p_player and day=p_day and slot=p_slot;
  end;
end;
$$;

create function trivia_private.advance_goals(p_player uuid,p_run uuid,p_mode text,p_day date,p_facts jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  through_seq bigint;
  version integer;
  paying boolean;
  earned text;
begin
  if p_mode not in ('solo','solo_rush','solo_climb','party_rush','climb','daily')
     or not coalesce((p_facts->>'eligible')::boolean,false) or coalesce((p_facts->>'left')::boolean,false)
     or (p_mode='daily' and not coalesce((p_facts->>'first_daily')::boolean,false)) then return; end if;

  select e.seq, c.rule_version,
    coalesce((e.facts->>'goal_payouts')::boolean,false) and r.rates <> '{}'
    into through_seq, version, paying
  from trivia_private.achievement_events e
  join trivia_private.wallet_completions c using(player_id,run_id)
  join trivia_private.wallet_rules r on r.version=c.rule_version
  where e.player_id=p_player and e.run_id=p_run and e.mode=p_mode and e.day=p_day;
  if not found then return; end if;

  for earned in
    insert into trivia_private.goal_claims(player_id,day,slot,run_id,rule_version,coins)
      select p_player,p_day,g.slot,p_run,version,case when paying then g.coins else 0 end
        from trivia_private.goal_progress(p_player,p_day,through_seq) g
        where g.progress=g.target
        order by g.slot
      on conflict (player_id,day,slot) do nothing returning slot
  loop
    if paying then perform trivia_private.pay_goal(p_player,p_day,earned); end if;
  end loop;
end;
$$;

-- Use the existing retry job. Take only due claims, oldest first, then lock
-- wallets in player order just as multiplayer settlement does.
alter function trivia_private.retry_wallet_completions() rename to retry_base_wallet_completions;
create function trivia_private.retry_wallet_completions()
returns void language plpgsql set search_path = '' as $$
declare
  job record;
begin
  perform trivia_private.retry_base_wallet_completions();
  for job in
    select * from (
      select player_id, day, slot from trivia_private.goal_claims
      where coins>0 and receipt_id is null and retry_at <= statement_timestamp()
      order by retry_at, player_id limit 50 for update skip locked
    ) due order by player_id, day, slot
  loop
    perform trivia_private.pay_goal(job.player_id,job.day,job.slot);
  end loop;
end;
$$;

create function trivia_private.pending_goals(p_player uuid,p_run uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (select from trivia_private.goal_claims where player_id=p_player
    and (p_run is null or run_id=p_run) and coins>0 and receipt_id is null)
$$;

alter function public.get_my_wallet() set schema trivia_private;
revoke all on function trivia_private.get_my_wallet() from public, anon, authenticated, service_role;
create function public.get_my_wallet()
returns jsonb language sql stable security definer set search_path = '' as $$
  select trivia_private.get_my_wallet() ||
    case when trivia_private.pending_goals(auth.uid(),null) then '{"pending":true}'::jsonb else '{}'::jsonb end
$$;
revoke all on function public.get_my_wallet() from public, anon, service_role;
grant execute on function public.get_my_wallet() to authenticated;

create function trivia_private.goal_summary(p_player uuid,p_day date,p_through bigint,p_run uuid,p_paying boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('day',to_char(p_day,'YYYY-MM-DD'),'payouts',p_paying,'goals',
    jsonb_agg(jsonb_build_object('id',g.slot,'label',g.label,'current',g.progress,'target',g.target,
      'coins',g.coins,'earnedHere',coalesce(c.run_id=p_run,false),
      'status',case when c.run_id is null then 'open' when c.coins=0 then 'complete'
                    when c.receipt_id is null then 'pending' else 'paid' end)
      order by array_position(array['play','knowledge','together'],g.slot)))
  from trivia_private.goal_progress(p_player,p_day,p_through) g
  left join trivia_private.goal_claims c on c.player_id=p_player and c.day=p_day and c.slot=g.slot
    and (p_through is null or exists (
      select from trivia_private.achievement_events e
      where e.player_id=c.player_id and e.run_id=c.run_id and e.seq<=p_through
    ))
$$;

create or replace function trivia_private.goal_board(me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select trivia_private.goal_summary(me,today,null,null,
    trivia_private.goal_payouts(today) and exists (
      select from trivia_private.wallet_rules
      where version=trivia_private.current_wallet_version() and rates <> '{}'
    ))
  from (select (statement_timestamp() at time zone 'UTC')::date as today) d where me=auth.uid()
$$;

create function trivia_private.run_goals(p_player uuid,p_run uuid)
returns jsonb language sql stable set search_path = '' as $$
  select trivia_private.goal_summary(p_player,e.day,e.seq,p_run,
    coalesce((e.facts->>'goal_payouts')::boolean,false) and r.rates <> '{}')
  from trivia_private.achievement_events e
  join trivia_private.wallet_completions c using(player_id,run_id)
  join trivia_private.wallet_rules r on r.version=c.rule_version
  where e.player_id=p_player and p_player=auth.uid() and e.run_id=p_run and e.processed_at is not null
    and e.mode in ('solo','solo_rush','solo_climb','party_rush','climb','daily')
    and (e.facts->>'eligible')::boolean and not coalesce((e.facts->>'left')::boolean,false)
    and (e.mode<>'daily' or (e.facts->>'first_daily')::boolean)
$$;

revoke all on function trivia_private.set_goal_payouts(boolean), trivia_private.goal_payouts(date),
  trivia_private.goal_progress(uuid,date,bigint), trivia_private.pay_goal(uuid,date,text),
  trivia_private.advance_goals(uuid,uuid,text,date,jsonb), trivia_private.retry_wallet_completions(),
  trivia_private.pending_goals(uuid,uuid), trivia_private.goal_summary(uuid,date,bigint,uuid,boolean),
  trivia_private.goal_board(uuid), trivia_private.run_goals(uuid,uuid)
  from public, anon, authenticated, service_role;
