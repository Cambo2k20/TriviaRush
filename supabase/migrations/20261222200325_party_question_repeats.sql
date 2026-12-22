-- Reuse the existing server history. No new per-player record and no history
-- from other servers. A room's current picks already live in r.categories.
create function trivia_private.party_category_order(guild text, before_game timestamptz)
returns table(category_id text, pos bigint) language sql volatile set search_path='' as $$
  with recent as (
    select q.category_id
    from trivia_private.party_seen s join public.trivia_questions q on q.id=s.question_id
    where s.guild_id=guild and s.seen_at<before_game
    group by q.category_id order by max(s.seen_at) desc,q.category_id limit 3
  )
  select c.id,row_number() over (order by recent.category_id is not null,random())-1
  from public.question_categories c left join recent on recent.category_id=c.id
  where c.is_active;
$$;

revoke all on function trivia_private.party_category_order(text,timestamptz)
  from public,anon,authenticated,service_role;

create or replace function trivia_private.party_pick(r trivia_private.party_rooms, t timestamptz)
returns trivia_private.party_rooms language plpgsql set search_path='' as $$
begin
  select s.seat into r.picker from trivia_private.party_seats s
    where s.room_id=r.id and s.playing and s.seen>t-interval '16 seconds'
    order by case when r.pick_order is null then s.seat>coalesce(r.picker,0)
      else array_position(r.pick_order,s.seat)>coalesce(array_position(r.pick_order,r.picker),0) end desc,
      array_position(r.pick_order,s.seat),s.seat limit 1;
  select jsonb_agg(jsonb_build_object('id',x.id,'label',x.label)) into r.candidates
  from (
    select c.id,c.label from public.question_categories c
    join trivia_private.party_category_order(r.guild_id,r.game_started_at) o on o.category_id=c.id
    where c.is_active and not (c.id=any(r.categories))
      and (select count(distinct lower(q.difficulty)) from public.trivia_questions q
        where q.category_id=c.id and q.is_active and lower(q.difficulty) in ('easy','medium','hard'))=3
    order by o.pos limit 3
  ) x;
  if coalesce(jsonb_array_length(r.candidates),0)=0 then
    raise exception using errcode='PT409',message='No category is available';
  end if;
  r.cards:=null;
  r.phase:='pick';
  r.expires_at:=t+interval '12 seconds';
  return r;
end;
$$;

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
    ), choices as (
      select *,row_number() over (partition by tier,category_id order by
        in_use,seen_at nulls first,last_played nulls first,related,roll) as slot
      from candidates
    ), ranked as (
      -- Unseen first, then oldest. Split a shuffled category list between
      -- the three Climb tiers. Take a first card per category before a second.
      -- A category's position modulo 3 assigns it to easy, medium or hard.
      select *,row_number() over (partition by tier order by
        in_use,seen_at nulls first,last_played nulls first,slot,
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
