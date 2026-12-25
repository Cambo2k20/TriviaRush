-- R3. Stable IDs are independent of the display name. A local reset installs
-- migrations before seed.sql, so resolve categories and thresholds at use time.
create table if not exists trivia_private.mastery_titles (
  id text primary key,
  category_id text not null,
  level smallint not null check (level in (2,3,5,7,10)),
  name text not null check (length(btrim(name)) between 1 and 32),
  unique (category_id, level),
  check (id = category_id || '_' || level::text)
);
create table if not exists trivia_private.mastery_unlocks (
  player_id uuid references public.profiles(id) on delete cascade,
  title_id text references trivia_private.mastery_titles(id),
  unlocked_at timestamptz not null default now(),
  primary key (player_id, title_id)
);
create table if not exists trivia_private.mastery_equipped (
  player_id uuid primary key,
  title_id text not null,
  foreign key (player_id, title_id)
    references trivia_private.mastery_unlocks(player_id, title_id) on delete cascade
);
alter table trivia_private.mastery_titles enable row level security;
alter table trivia_private.mastery_unlocks enable row level security;
alter table trivia_private.mastery_equipped enable row level security;
revoke all on trivia_private.mastery_titles, trivia_private.mastery_unlocks,
  trivia_private.mastery_equipped from public, anon, authenticated, service_role;

with catalogue(category_id, names) as (values
  ('science', array['Lab Assistant','Researcher','Professor','Mad Scientist','Nobel Laureate']),
  ('history', array['Time Tourist','Chronicler','Historian','Royal Archivist','Keeper of Time']),
  ('geography', array['Tourist','Explorer','Cartographer','Human Sat Nav','Corrects Google Maps']),
  ('entertainment', array['Extra','Supporting Actor','Leading Star','Director','Hollywood Royalty']),
  ('sport', array['Bench Warmer','First Teamer','Team Captain','Hall of Famer','Living Legend']),
  ('technology', array['Tech Support','Programmer','System Architect','Supercomputer','The Singularity']),
  ('gaming', array['Button Masher','Casual Gamer','Achievement Hunter','Final Boss','Developer’s Nightmare']),
  ('food_drink', array['Pot Washer','Kitchen Porter','Sous Chef','Head Chef','Culinary God']),
  ('nature_animals', array['Birdwatcher','Ranger','Naturalist','Wildlife Expert','Voice of Nature']),
  ('art_literature', array['Doodler','Apprentice','Storyteller','Renaissance Mind','Creative Genius']),
  ('game_of_thrones', array['Commoner','Squire','Knight','Hand of the King','Protector of the Realm']),
  ('mythology', array['Mere Mortal','Chosen One','Demigod','Olympian','God of Gods']),
  ('harry_potter', array['First Year','Prefect','Head Student','Auror','Master of Magic']),
  ('marvel_cinematic_universe', array['Civilian','S.H.I.E.L.D. Agent','Avenger','Earth’s Mightiest','Multiverse Guardian']),
  ('star_wars', array['Youngling','Padawan','Jedi Knight','Jedi Master','Grand Master']),
  ('family_guy', array['Quahog Tourist','Clam Regular','Griffin Neighbour','Cutaway King','Mayor of Quahog'])
)
insert into trivia_private.mastery_titles(id, category_id, level, name)
select c.category_id || '_' || tier.level::text, c.category_id, tier.level, c.names[tier.pos]
from catalogue c cross join unnest(array[2,3,5,7,10]) with ordinality as tier(level,pos)
on conflict (id) do nothing;

-- Private progress stays with a profile through guest conversion. Only a
-- permanent account may inspect, wear or share a title. Never auto-equip.
create or replace function trivia_private.grant_mastery_titles()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.level < 2 or (tg_op = 'UPDATE' and new.level <= old.level) then return null; end if;
  insert into trivia_private.mastery_unlocks(player_id, title_id)
    select new.player_id, t.id
    from trivia_private.mastery_titles t
    join public.category_level_thresholds threshold on threshold.level=t.level
    where t.category_id=new.category_id and t.level <= new.level
      and threshold.cumulative_xp <= new.xp
    on conflict do nothing;
  return null;
end;
$$;
create or replace trigger grant_mastery_titles
  after insert or update of level on public.player_category_progress
  for each row execute function trivia_private.grant_mastery_titles();

-- Credit all previously reached tiers, including tiers below the saved level.
-- A retry preserves the original unlock date and any subsequent selection.
insert into trivia_private.mastery_unlocks(player_id,title_id)
select p.player_id,t.id
from public.player_category_progress p
join trivia_private.mastery_titles t on t.category_id=p.category_id and t.level <= p.level
join public.category_level_thresholds threshold on threshold.level=t.level
where p.xp >= threshold.cumulative_xp
on conflict do nothing;

create or replace function trivia_private.mastery_player()
returns uuid language plpgsql stable set search_path = '' as $$
declare
  me uuid := trivia_private.require_permanent_player();
begin
  if not exists (select from auth.users where id=me and deleted_at is null
      and (banned_until is null or banned_until <= now())) then
    raise exception using errcode='PT403', message='Sign in to manage titles';
  end if;
  return me;
end;
$$;

-- This projection is only for visible party aliases. Keep the ownership and
-- level data private, including when the other player has blocked the caller.
create or replace function trivia_private.equipped_title(p_player_id uuid)
returns text language sql stable set search_path = '' as $$
  select t.name
    from trivia_private.mastery_equipped e
    join trivia_private.mastery_titles t on t.id=e.title_id
    join auth.users u on u.id=e.player_id
    where e.player_id=p_player_id and auth.uid() is not null
      and not u.is_anonymous and u.deleted_at is null
      and not trivia_private.blocked(auth.uid(),p_player_id)
$$;

create or replace function public.get_my_mastery_titles()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := trivia_private.mastery_player();
begin
  return jsonb_build_object(
    'equippedId', (select title_id from trivia_private.mastery_equipped where player_id=me),
    'titles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'categoryId', t.category_id, 'categoryName', c.label,
        'level', t.level, 'requiredXp', threshold.cumulative_xp,
        'currentLevel', coalesce(p.level,1), 'currentXp', coalesce(p.xp,0),
        'unlocked', u.title_id is not null
      ) order by c.sort_order, c.id, t.level)
      from trivia_private.mastery_titles t
      join public.category_level_thresholds threshold on threshold.level=t.level
      join public.question_categories c on c.id=t.category_id
      left join public.player_category_progress p on p.player_id=me and p.category_id=t.category_id
      left join trivia_private.mastery_unlocks u on u.player_id=me and u.title_id=t.id
      where c.is_active or u.title_id is not null
    ),'[]'::jsonb)
  );
end;
$$;

create or replace function public.equip_mastery_title(p_title_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := trivia_private.mastery_player();
begin
  -- Serialise equip and removal even when the player starts with no title.
  perform 1 from public.profiles where id=me for no key update;
  if p_title_id is null then
    delete from trivia_private.mastery_equipped where player_id=me;
  else
    insert into trivia_private.mastery_equipped(player_id,title_id)
      select me,title_id from trivia_private.mastery_unlocks
      where player_id=me and title_id=p_title_id
      on conflict (player_id) do update set title_id=excluded.title_id;
    if not found then
      raise exception using errcode='PT403', message='Choose one of your unlocked titles';
    end if;
  end if;
  return public.get_my_mastery_titles();
end;
$$;

revoke all on function trivia_private.grant_mastery_titles(), trivia_private.mastery_player(),
  trivia_private.equipped_title(uuid), public.get_my_mastery_titles(), public.equip_mastery_title(text)
  from public, anon, authenticated, service_role;
grant execute on function public.get_my_mastery_titles(), public.equip_mastery_title(text) to authenticated;

-- Extend existing caller-only result rows for Solo, duels and party games.
CREATE OR REPLACE FUNCTION trivia_private.category_progress_summary(p_source_kind text, p_source_id uuid, p_player_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with grouped as (
    select
      awards.category_id,
      categories.label,
      categories.icon_key,
      categories.color,
      categories.sort_order,
      sum(awards.xp_awarded)::bigint as xp_awarded,
      count(*)::bigint as questions_answered,
      count(*) filter (where awards.is_correct)::bigint as correct_answers,
      min(awards.level_before)::smallint as level_before,
      max(awards.level_after)::smallint as level_after
    from public.category_xp_awards awards
    join public.question_categories categories
      on categories.id = awards.category_id
    where awards.source_kind = p_source_kind
      and awards.source_id = p_source_id
      and awards.player_id = p_player_id
      and p_player_id = auth.uid()
    group by
      awards.category_id,
      categories.label,
      categories.icon_key,
      categories.color,
      categories.sort_order
  )
  select jsonb_build_object(
    'status', case when count(*) = 0 then 'pending' else 'credited' end,
    'source_kind', p_source_kind,
    'source_id', p_source_id,
    'total_xp_awarded', coalesce(sum(grouped.xp_awarded), 0),
    'categories', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'category_id', grouped.category_id,
          'label', grouped.label,
          'icon_key', grouped.icon_key,
          'color', grouped.color,
          'xp_awarded', grouped.xp_awarded,
          'questions_answered', grouped.questions_answered,
          'correct_answers', grouped.correct_answers,
          'level_before', grouped.level_before,
          'level_after', grouped.level_after,
          'unlocked_titles', coalesce((
            select jsonb_agg(t.name order by t.level)
            from trivia_private.mastery_titles t
            join trivia_private.mastery_unlocks u on u.title_id=t.id and u.player_id=p_player_id
            join auth.users a on a.id=u.player_id and not a.is_anonymous and a.deleted_at is null
            where t.category_id=grouped.category_id
              and t.level > grouped.level_before and t.level <= grouped.level_after
          ), '[]'::jsonb),
          'current_xp', coalesce(progress.xp, 0),
          'current_level', coalesce(progress.level, 1)
        )
        order by grouped.sort_order
      ),
      '[]'::jsonb
    )
  )
  from grouped
  left join public.player_category_progress progress
    on progress.player_id = p_player_id
   and progress.category_id = grouped.category_id;
$function$;
revoke all on function trivia_private.category_progress_summary(text,uuid,uuid)
  from public, anon, authenticated, service_role;
