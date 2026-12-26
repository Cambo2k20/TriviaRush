-- R5b. Permanent titles have their own catalogue. R3 category IDs, level
-- thresholds and private unlock records remain unchanged.
create table trivia_private.achievement_titles (
  id text primary key check (id ~ '^ach_[a-z_]+$'),
  position smallint unique not null,
  group_name text not null,
  name text unique not null check (length(btrim(name)) between 1 and 32),
  description text not null,
  target integer not null check (target > 0)
);
insert into trivia_private.achievement_titles(id,position,group_name,name,description,target) values
  ('ach_rookie',1,'The Climb','Rookie Climber','Clear step 4.',4),
  ('ach_mountaineer',2,'The Climb','Mountaineer','Clear step 8.',8),
  ('ach_banker',3,'The Climb','The Banker','Bank a prize in 10 games.',10),
  ('ach_roller',4,'The Climb','High Roller','Play question 12 in 5 games. Banking first or leaving it blank does not count.',5),
  ('ach_king',5,'The Climb','King of the Mountain','Reach the 100,000 summit.',1),
  ('ach_clean',6,'The Climb','No Assistance Required','Summit without lifelines. Arming Second Chance counts as use.',1),
  ('ach_safe',7,'The Climb','Safe Hands','Bank 50,000 after step 11.',1),
  ('ach_near',8,'The Climb','One Step Away','Finish with a wrong answer on step 12.',1),
  ('ach_unstoppable',9,'The Climb','Unstoppable','Summit 3 times in a row. Solo and team streaks count separately.',3),
  ('ach_conqueror',10,'The Climb','Conqueror','Reach the summit 25 times.',25),
  ('ach_quick',11,'Party Rush','Quick off the Mark','Earn Quick Draw in 5 multiplayer matches.',5),
  ('ach_comeback',12,'Party Rush','Against All Odds','Finish round one alone in last place, then win the match outright.',1),
  ('ach_perfect',13,'Party Rush','Perfect Timing','Get all 3 answers right in a multiplayer round.',1),
  ('ach_roll',14,'Party Rush','On a Roll','Get 6 consecutive answers right in one multiplayer match.',6),
  ('ach_enemy',15,'Party Rush','Public Enemy No. 1','Win 5 multiplayer matches outright in a row. A tie ends the streak.',5),
  ('ach_boss',16,'Party Rush','Pub Quiz Final Boss','Win 100 multiplayer matches. Positive ties for first count.',100),
  ('ach_google',17,'Personal','The Human Google','Get 100 hard answers right in modes that award category XP.',100),
  ('ach_double',18,'Personal','Daily Double','Score 5/5 on your first eligible Daily on 2 consecutive UTC days.',2),
  ('ach_jack',19,'Personal','Jack of All Trades','Reach level 3 in each of the original 16 categories.',16),
  ('ach_wiki',20,'Personal','Walking Wikipedia','Reach level 5 in each of the original 16 categories.',16);

create table trivia_private.achievement_unlocks (
  player_id uuid references public.profiles(id) on delete cascade,
  title_id text references trivia_private.achievement_titles(id),
  unlocked_at timestamptz not null default clock_timestamp(),
  run_id uuid, -- NULL for the saved-level upgrade. No historical receipts.
  primary key (player_id,title_id)
);
create table trivia_private.achievement_counters (
  player_id uuid primary key references public.profiles(id) on delete cascade,
  best_step integer not null default 0,
  banks integer not null default 0,
  finals integer not null default 0,
  summits integer not null default 0,
  clean boolean not null default false,
  safe boolean not null default false,
  near boolean not null default false,
  team_streak integer not null default 0,
  solo_streak integer not null default 0,
  quick integer not null default 0,
  comeback boolean not null default false,
  perfect boolean not null default false,
  best_streak integer not null default 0,
  win_streak integer not null default 0,
  wins integer not null default 0,
  hard integer not null default 0,
  daily_day date,
  daily_streak integer not null default 0
);
alter table trivia_private.achievement_titles enable row level security;
alter table trivia_private.achievement_unlocks enable row level security;
alter table trivia_private.achievement_counters enable row level security;
revoke all on trivia_private.achievement_titles, trivia_private.achievement_unlocks,
  trivia_private.achievement_counters from public, anon, authenticated, service_role;

-- R3 verified the XP thresholds for each unlocked tier. Freeze this list so
-- a future category cannot supply a substitute or move the finish line.
create function trivia_private.achievement_progress(p_player uuid, p_day date)
returns table(id text, amount integer) language sql stable set search_path = '' as $$
  with levels as (
    select count(*) filter (where t.level=3)::integer as level3,
           count(*) filter (where t.level=5)::integer as level5
      from trivia_private.mastery_unlocks u
      join trivia_private.mastery_titles t on t.id=u.title_id
     where u.player_id=p_player and t.category_id in (
       'science','history','geography','entertainment','sport','technology','gaming','food_drink',
       'nature_animals','art_literature','game_of_thrones','mythology','harry_potter',
       'marvel_cinematic_universe','star_wars','family_guy')
  )
  select v.key, coalesce(v.n,0)
    from levels l
    left join trivia_private.achievement_counters s on s.player_id=p_player
    cross join lateral (values
      ('ach_rookie',s.best_step), ('ach_mountaineer',s.best_step), ('ach_banker',s.banks),
      ('ach_roller',s.finals), ('ach_king',s.summits), ('ach_clean',s.clean::int),
      ('ach_safe',s.safe::int), ('ach_near',s.near::int),
      ('ach_unstoppable',greatest(s.solo_streak,s.team_streak)), ('ach_conqueror',s.summits),
      ('ach_quick',s.quick), ('ach_comeback',s.comeback::int), ('ach_perfect',s.perfect::int),
      ('ach_roll',s.best_streak), ('ach_enemy',s.win_streak), ('ach_boss',s.wins),
      ('ach_google',s.hard), ('ach_double',case when s.daily_day >= p_day-1 then s.daily_streak else 0 end),
      ('ach_jack',l.level3), ('ach_wiki',l.level5)
    ) v(key,n)
$$;

-- Only the two level-based achievements have verifiable pre-R5 evidence.
insert into trivia_private.achievement_unlocks(player_id,title_id)
select p.player_id,t.id
from (select distinct player_id from trivia_private.mastery_unlocks) p
join auth.users u on u.id=p.player_id and not u.is_anonymous and u.deleted_at is null
cross join lateral trivia_private.achievement_progress(p.player_id,current_date) v
join trivia_private.achievement_titles t on t.id=v.id
where t.id in ('ach_jack','ach_wiki') and v.amount>=t.target;

-- The two category titles follow verified R3 levels, independently of
-- eligibility for a match payout. This update already holds the per-player
-- category lock. Preserve the actual source if an older R5 event retries later.
create function trivia_private.achievement_level_up()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select from auth.users where id=new.player_id and not is_anonymous and deleted_at is null) then
    insert into trivia_private.achievement_unlocks(player_id,title_id,run_id)
    select new.player_id,t.id,new.source_id
      from trivia_private.achievement_progress(new.player_id,current_date) v
      join trivia_private.achievement_titles t on t.id=v.id
      where t.id in ('ach_jack','ach_wiki') and v.amount>=t.target
    on conflict do nothing;
  end if;
  return null;
end;
$$;
create trigger achievement_level_up after update of level_after on public.category_xp_awards
  for each row when ((new.level_before<3 and new.level_after>=3)
                  or (new.level_before<5 and new.level_after>=5))
  execute function trivia_private.achievement_level_up();

-- Called once per new server event under the R5a player lock, after R3 has
-- settled the final personal grades. Never advance progress from a result read.
create function trivia_private.advance_achievements(
  p_player uuid,p_run uuid,p_mode text,p_day date,p_facts jsonb
) returns void language plpgsql set search_path = '' as $$
declare
  cleared integer := coalesce((p_facts->>'cleared')::int,0);
  result text := coalesce(p_facts->>'outcome','');
  played boolean := coalesce((p_facts->>'played_final')::boolean,false);
  outright boolean := coalesce((p_facts->>'outright')::boolean,false);
begin
  if coalesce((p_facts->>'left')::boolean,false) then
    update trivia_private.achievement_counters set
      win_streak=case when p_mode='party_rush' then 0 else win_streak end,
      solo_streak=case when p_mode='solo_climb' then 0 else solo_streak end,
      team_streak=case when p_mode='climb' then 0 else team_streak end
    where player_id=p_player;
    return;
  end if;
  if not coalesce((p_facts->>'eligible')::boolean,false) then return; end if;

  insert into trivia_private.achievement_counters(player_id,hard)
    values (p_player,case when p_mode='daily' then 0 else coalesce((p_facts->>'hard')::int,0) end)
    on conflict (player_id) do update
      set hard=least(100,trivia_private.achievement_counters.hard+excluded.hard);

  if p_mode in ('climb','solo_climb') then
    update trivia_private.achievement_counters set
      best_step=greatest(best_step,cleared),
      banks=least(10,banks+(result='bank')::int),
      finals=least(5,finals+played::int),
      summits=least(25,summits+(result='summit')::int),
      clean=clean or (result='summit' and coalesce((p_facts->>'used')::int,-1)=0),
      safe=safe or (result='bank' and cleared=11),
      near=near or (result='miss' and cleared=11 and played),
      solo_streak=case when p_mode='climb' then solo_streak
                       when result='summit' then least(3,solo_streak+1) else 0 end,
      team_streak=case when p_mode='solo_climb' then team_streak
                       when result='summit' then least(3,team_streak+1) else 0 end
    where player_id=p_player;
  elsif p_mode='party_rush' then
    update trivia_private.achievement_counters set
      quick=least(5,quick+coalesce((p_facts->>'quick_draw')::boolean,false)::int),
      comeback=comeback or (outright and coalesce((p_facts->>'sole_last')::boolean,false)),
      perfect=perfect or coalesce((p_facts->>'perfect_round')::boolean,false),
      best_streak=greatest(best_streak,coalesce((p_facts->>'best_streak')::int,0)),
      win_streak=case when outright then least(5,win_streak+1) else 0 end,
      wins=least(100,wins+coalesce((p_facts->>'win')::boolean,false)::int)
    where player_id=p_player;
  elsif p_mode='daily' and (p_facts->>'first_daily')::boolean then
    update trivia_private.achievement_counters set
      daily_streak=case when coalesce((p_facts->>'hits')::int,0)<>5 then 0
                        when daily_day=p_day-1 then least(2,daily_streak+1) else 1 end,
      daily_day=p_day
    where player_id=p_player and (daily_day is null or daily_day<p_day);
  end if;

  insert into trivia_private.achievement_unlocks(player_id,title_id,run_id)
  select p_player,t.id,p_run from trivia_private.achievement_progress(p_player,p_day) v
    join trivia_private.achievement_titles t on t.id=v.id
    where v.amount>=t.target
  on conflict do nothing;
end;
$$;

create function trivia_private.run_titles(p_player uuid,p_run uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.name) order by t.position),'[]'::jsonb)
  from trivia_private.achievement_unlocks u join trivia_private.achievement_titles t on t.id=u.title_id
  where u.player_id=p_player and u.run_id=p_run and p_player=auth.uid()
$$;

-- Keep the existing selected title in place. Exactly one of two ownership
-- foreign keys must be satisfied. R3 reads still see a known title ID or NULL.
alter table trivia_private.mastery_equipped
  alter column title_id drop not null,
  add column achievement_id text,
  add constraint equipped_one_title check (num_nonnulls(title_id,achievement_id)=1),
  add constraint equipped_achievement_owner foreign key (player_id,achievement_id)
    references trivia_private.achievement_unlocks(player_id,title_id) on delete cascade;

create or replace function trivia_private.equipped_title(p_player_id uuid)
returns text language sql stable set search_path = '' as $$
  select coalesce(m.name,a.name)
    from trivia_private.mastery_equipped e
    left join trivia_private.mastery_titles m on m.id=e.title_id
    left join trivia_private.achievement_titles a on a.id=e.achievement_id
    join auth.users u on u.id=e.player_id
    where e.player_id=p_player_id and auth.uid() is not null
      and not u.is_anonymous and u.deleted_at is null
      and not trivia_private.blocked(auth.uid(),p_player_id)
$$;

-- Backward-compatible placeholder until R5d is installed.
create function trivia_private.goal_board(me uuid)
returns jsonb language sql stable set search_path = '' as $$ select null::jsonb $$;

create function trivia_private.get_my_titles()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := trivia_private.mastery_player();
begin
  return public.get_my_mastery_titles() || jsonb_build_object(
    'equippedId',(select coalesce(title_id,achievement_id)
                   from trivia_private.mastery_equipped where player_id=me),
    'achievements',(
      select jsonb_agg(jsonb_build_object(
        'id',t.id,'name',t.name,'group',t.group_name,'description',t.description,
        'current',case when u.title_id is null then least(t.target,v.amount) else t.target end,
        'target',t.target,'unlocked',u.title_id is not null
      ) order by t.position)
      from trivia_private.achievement_progress(me,(statement_timestamp() at time zone 'UTC')::date) v
      join trivia_private.achievement_titles t on t.id=v.id
      left join trivia_private.achievement_unlocks u on u.player_id=me and u.title_id=t.id
    ),
    'goals',trivia_private.goal_board(me)
  );
end;
$$;

-- Old and new devices serialise on this same lock even before a first equip.
-- The legacy endpoint accepts mastery IDs only and returns the R3 envelope.
create function trivia_private.select_title(p_title_id text,legacy boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := trivia_private.mastery_player();
begin
  perform 1 from public.profiles where id=me for no key update;
  if p_title_id is null then
    delete from trivia_private.mastery_equipped where player_id=me;
  else
    insert into trivia_private.mastery_equipped(player_id,title_id,achievement_id)
      select me,title_id,null::text from trivia_private.mastery_unlocks
       where player_id=me and title_id=p_title_id
      union all
      select me,null::text,title_id from trivia_private.achievement_unlocks
       where not legacy and player_id=me and title_id=p_title_id
      on conflict (player_id) do update
        set title_id=excluded.title_id, achievement_id=excluded.achievement_id;
    if not found then
      raise exception using errcode='PT403', message='Choose one of your unlocked titles';
    end if;
  end if;
  if legacy then return public.get_my_mastery_titles(); end if;
  return trivia_private.get_my_titles();
end;
$$;
create or replace function public.equip_mastery_title(p_title_id text)
returns jsonb language sql security invoker set search_path = ''
  return trivia_private.select_title(p_title_id,true);
create function public.get_my_titles()
returns jsonb language sql stable security invoker set search_path = ''
  return trivia_private.get_my_titles();
create function public.equip_title(p_title_id text)
returns jsonb language sql security invoker set search_path = ''
  return trivia_private.select_title(p_title_id,false);

revoke all on function trivia_private.achievement_progress(uuid,date), trivia_private.achievement_level_up(),
  trivia_private.advance_achievements(uuid,uuid,text,date,jsonb), trivia_private.run_titles(uuid,uuid),
  trivia_private.equipped_title(uuid), trivia_private.goal_board(uuid), trivia_private.get_my_titles(),
  trivia_private.select_title(text,boolean), public.equip_mastery_title(text),
  public.get_my_titles(), public.equip_title(text) from public, anon, authenticated, service_role;
grant execute on function trivia_private.get_my_titles(), trivia_private.select_title(text,boolean),
  public.equip_mastery_title(text), public.get_my_titles(), public.equip_title(text) to authenticated;
