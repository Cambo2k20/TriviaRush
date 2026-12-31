-- Explicit editorial links only. A shared answer alone is insufficient.
-- Each pair keeps its category, original ID, difficulty, history and recordings.
create or replace function trivia_private.question_fact(k text)
returns text language sql immutable strict parallel safe set search_path='' as $$
  select case
    when k in ('geography-044','history-001') then 'rome-river'
    when k in ('entertainment-045','entertainment-078') then 'les-miserables-author'
  end;
$$;
revoke all on function trivia_private.question_fact(text) from public,anon,authenticated,service_role;

-- Keep pass handling for Solo coverage. For spacing, count a pass because
-- the clue was displayed. Check each participant independently in both duels.
create or replace function trivia_private.draw_questions(players uuid[], category text, amount integer)
returns table (slot integer, question_id bigint, card jsonb)
language sql volatile set search_path = '' as $$
  with history as (
    select r.player_id, a.question_id, a.answered_at, a.selected_index is not null as answered
    from public.game_runs r join public.game_run_answers a on a.run_id=r.id
    where r.player_id=any(players)
    union all
    select a.player_id, a.question_id, a.answered_at, a.selected_index is not null
    from public.duel_answers a where a.player_id=any(players)
  ), last_seen as (
    select h.question_id, max(h.answered_at) as seen from history h
    where cardinality(players)>1 or h.answered group by h.question_id
  ), recent as (
    select distinct trivia_private.question_fact(q.question_key) as fact
    from (select question_id, row_number() over
      (partition by player_id order by answered_at desc,question_id desc) as age from history) h
    join public.trivia_questions q on q.id=h.question_id where h.age<=20
  ), pool as (
    select q.id, q.answers, q.correct_index, q.question_text, trivia_private.question_fact(q.question_key) as fact,
      case when s.seen is null then -1 else (row_number() over (order by s.seen,q.id)-1)/10 end as batch,
      random() as roll
    from public.trivia_questions q left join last_seen s on s.question_id=q.id
    where q.is_active and (category='mixed' or q.category_id=category)
  ), spaced as (
    select p.*, r.fact is not null as cooling,
      p.fact is not null and row_number() over (partition by p.fact order by p.batch,p.roll,p.id)>1 as sibling
    from pool p left join recent r on r.fact=p.fact
  ), dealt as (
    -- Defer second copies until even the cooled-down facts have been used.
    select (row_number() over (order by sibling,cooling,batch,roll,id))::integer as slot,
      id,answers,correct_index,question_text
    from spaced order by slot limit amount
  )
  select d.slot, d.id, jsonb_build_object(
    'prompt', d.question_text, 'answer', d.answers ->> d.correct_index,
    'options', (select jsonb_agg(item order by random()) from jsonb_array_elements(d.answers) o(item)))
  from dealt d;
$$;
revoke all on function trivia_private.draw_questions(uuid[],text,integer)
  from public,anon,authenticated,service_role;

create or replace function trivia_private.party_deck(room uuid, category text)
returns jsonb language plpgsql volatile set search_path='' as $$
declare
  server_id text;
begin
  select guild_id into server_id from trivia_private.party_rooms where id=room;
  -- Only deals take this per-server lock. Under READ COMMITTED the next
  -- statement sees the other room's saved deck after a simultaneous draw.
  perform pg_advisory_xact_lock(hashtextextended('party_deck:' || server_id,0));
  return (
    with reserved as (
      select distinct (card->>'id')::bigint as question_id
      from trivia_private.party_rooms r cross join lateral jsonb_array_elements(r.cards) card
      where r.guild_id=server_id and r.id<>room and r.touched>=clock_timestamp()-interval '2 minutes'
        and r.phase in ('ready','question','reveal','climb_turn','climb_reveal')
    ), server_recent as (
      -- Look across categories before applying the requested category filter.
      -- party_seen already retains only the latest display of each ID.
      select question_id from trivia_private.party_seen
      where guild_id=server_id order by seen_at desc,question_id desc limit 20
    ), linked as (
      select distinct trivia_private.question_fact(q.question_key) as fact
      from public.trivia_questions q
      join (select question_id from server_recent union all select question_id from reserved) h
        on h.question_id=q.id
    ), team as (
      select player_id from trivia_private.party_seats where room_id=room and playing
    ), history as (
      select a.question_id,a.answered_at from public.game_runs g join public.game_run_answers a on a.run_id=g.id
        where g.player_id in (select player_id from team)
      union all
      select a.question_id,a.answered_at from public.duel_answers a where a.player_id in (select player_id from team)
    ), personal as (
      select question_id,max(answered_at) as last_played from history group by question_id
    ), pool as materialized (
      select distinct on (lower(btrim(q.question_text)))
        q.id,q.category_id,q.question_text,q.answers,q.answers->>q.correct_index as correct,
        c.label,lower(q.difficulty) as difficulty,
        trivia_private.question_fact(q.question_key) as fact,
        array_position(array['easy','medium','hard'],lower(q.difficulty)) as tier,
        o.pos,s.seen_at,p.last_played,pending.question_id is not null as in_use,
        tsvector_to_array(to_tsvector('pg_catalog.english',q.question_text)) as terms
      from public.trivia_questions q join public.question_categories c on c.id=q.category_id
      join trivia_private.party_category_order(server_id,clock_timestamp()) o on o.category_id=c.id
      left join personal p on p.question_id=q.id
      left join trivia_private.party_seen s on s.question_id=q.id and s.guild_id=server_id
      left join reserved pending on pending.question_id=q.id
      where q.is_active and c.is_active and
        lower(q.difficulty) in ('easy','medium','hard') and (category is null or q.category_id=category)
      order by lower(btrim(q.question_text)),q.id
    ), recent as materialized (
      select * from (
        select category_id,correct,terms,row_number() over (partition by category_id order by seen_at desc,id) as age
        from pool where seen_at is not null
      ) h where age<=6
    ), candidates as (
      -- Defer lookalikes, never discard them. For example, asking for a
      -- different house's sigil still repeats most of the same question.
      select q.*,random() as roll,exists(
        select 1 from recent h where h.category_id=q.category_id and
          (lower(h.correct)=lower(q.correct) or
           (select count(*) from unnest(q.terms) term where term=any(h.terms))>=3)
      ) as related
      from pool q
    ), spaced as (
      -- One representative per linked fact, including Climb's spares.
      -- Give the most constrained tier first choice. Defer, never discard.
      select p.*,l.fact is not null as cooling,
        p.fact is not null and row_number() over (partition by p.fact
          order by in_use,tier_size,seen_at nulls first,last_played nulls first,related,roll,id)>1 as sibling
      from (select c.*,count(*) over (partition by tier) as tier_size from candidates c) p
      left join linked l on l.fact=p.fact
    ), choices as (
      select *,row_number() over (partition by tier,category_id order by
        in_use,sibling,cooling,seen_at nulls first,last_played nulls first,related,roll) as slot
      from spaced
    ), ranked as (
      -- Within each group prefer unseen, then oldest. Split a shuffled category list between
      -- the three Climb tiers. Take a first card per category before a second.
      -- A category's position modulo 3 assigns it to easy, medium or hard.
      select *,row_number() over (partition by tier order by
        in_use,sibling,cooling,seen_at nulls first,last_played nulls first,slot,
        pos%3<>tier-1,pos,roll) as num
      from choices
    )
    select jsonb_agg(jsonb_build_object('id',id,'category',label,'prompt',question_text,
      'options',(select jsonb_agg(item order by random()) from jsonb_array_elements(answers) e(item)),
      'answer',correct) || case when category is null then '{}'::jsonb
          else jsonb_build_object('difficulty',difficulty) end order by num=5,tier,num)
    from ranked where num<=case when category is null then 5 else 1 end
  );
end;
$$;
