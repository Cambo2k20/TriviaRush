-- R3. A Discord answer has its own source and counter. Preserve the original
-- Solo and duel counts, per-answer uniqueness, level curve and global XP.
alter table public.player_category_progress
  add column if not exists party_questions bigint not null default 0,
  drop constraint player_category_progress_totals_valid,
  add constraint player_category_progress_totals_valid check (
    correct_answers >= 0 and incorrect_answers >= 0
    and questions_answered = correct_answers + incorrect_answers
    and solo_questions >= 0 and duel_questions >= 0 and party_questions >= 0
    and questions_answered = solo_questions + duel_questions + party_questions
  );
alter table public.category_xp_awards
  drop constraint category_xp_awards_source_kind_valid,
  add constraint category_xp_awards_source_kind_valid check (
    source_kind in ('solo','live_duel','turn_based','party_rush','solo_rush','climb','solo_climb')
  );

-- Keep the original call signature, response and access restrictions. The
-- ledger row arbitrates repeats, and the upsert serialises concurrent games
-- on the same player's category before calculating the level transition.
create or replace function trivia_private.record_category_answer_progress(
  p_player_id uuid, p_source_kind text, p_source_id uuid, p_answer_key text,
  p_category_id text, p_difficulty text, p_is_correct boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  award public.category_xp_awards%rowtype;
  earned integer := trivia_private.category_xp_for_answer(p_difficulty, p_is_correct);
  hit integer := coalesce(p_is_correct, false)::integer;
  total bigint;
  prior_level smallint;
  new_level smallint;
begin
  if p_player_id is null or p_source_id is null or nullif(btrim(p_answer_key),'') is null then
    raise exception 'Category progression requires a player, source and answer identity.';
  end if;
  if p_source_kind not in ('solo','live_duel','turn_based','party_rush','solo_rush','climb','solo_climb') then
    raise exception 'Unsupported category progression source: %', p_source_kind;
  end if;
  if not exists (select from public.question_categories where id=p_category_id) then
    raise exception 'Unknown category progression category: %', p_category_id;
  end if;
  if lower(p_difficulty) not in ('easy','medium','hard') then
    raise exception 'Unknown question difficulty: %', p_difficulty;
  end if;

  -- A mixed Solo run and a Discord game can finish in opposite category
  -- orders. Serialise these short batches per player before any award locks.
  -- Duels and party completions both visit players in ascending ID order.
  perform pg_advisory_xact_lock(hashtextextended('category_progress:' || p_player_id::text,0));

  insert into public.category_xp_awards
    (source_kind,source_id,player_id,answer_key,category_id,difficulty,is_correct,xp_awarded,level_before,level_after)
    values (p_source_kind,p_source_id,p_player_id,btrim(p_answer_key),p_category_id,
      lower(p_difficulty),coalesce(p_is_correct,false),earned,1,1)
    on conflict (source_kind,source_id,player_id,answer_key) do nothing
    returning * into award;
  if not found then
    select * into strict award from public.category_xp_awards
      where source_kind=p_source_kind and source_id=p_source_id
        and player_id=p_player_id and answer_key=btrim(p_answer_key);
    return jsonb_build_object('idempotent_replay',true,'category_id',award.category_id,
      'xp_awarded',award.xp_awarded,'level_before',award.level_before,'level_after',award.level_after);
  end if;

  insert into public.player_category_progress as p
    (player_id,category_id,xp,level,questions_answered,correct_answers,incorrect_answers,
      solo_questions,duel_questions,party_questions,last_activity_at,updated_at)
    values (p_player_id,p_category_id,earned,trivia_private.category_level_for_xp(earned),1,hit,1-hit,
      (p_source_kind='solo')::int,(p_source_kind in ('live_duel','turn_based'))::int,
      (p_source_kind in ('party_rush','solo_rush','climb','solo_climb'))::int,now(),now())
    on conflict (player_id,category_id) do update set
      xp=p.xp+excluded.xp, level=trivia_private.category_level_for_xp(p.xp+excluded.xp),
      questions_answered=p.questions_answered+1, correct_answers=p.correct_answers+excluded.correct_answers,
      incorrect_answers=p.incorrect_answers+excluded.incorrect_answers,
      solo_questions=p.solo_questions+excluded.solo_questions, duel_questions=p.duel_questions+excluded.duel_questions,
      party_questions=p.party_questions+excluded.party_questions,
      last_activity_at=excluded.last_activity_at, updated_at=excluded.updated_at
    returning xp,level into total,new_level;
  prior_level := trivia_private.category_level_for_xp(total-earned);
  update public.category_xp_awards set level_before=prior_level, level_after=new_level where id=award.id;
  return jsonb_build_object('idempotent_replay',false,'category_id',p_category_id,
    'xp_awarded',earned,'total_xp',total,'level_before',prior_level,'level_after',new_level,
    'level_up',new_level>prior_level);
end;
$$;

-- Freeze the actual category and difficulty of every Climb card, including
-- the three reserves. The private deck never enters the client envelope.
create or replace function trivia_private.climb_deck(room uuid)
returns jsonb language sql volatile set search_path = '' as $$
  select jsonb_agg(d.card || jsonb_build_object('category_id',q.category_id,
    'difficulty',lower(q.difficulty)) order by d.n)
  from jsonb_array_elements(trivia_private.party_deck(room,null)) with ordinality d(card,n)
  join public.trivia_questions q on q.id=(d.card->>'id')::bigint;
$$;

-- A null buffer means a spectator or a game already running at deployment.
-- Save only personal grades at the first decision, never the answer, options,
-- prompt or question ID. The step number is unique within each new run.
alter table trivia_private.party_seats add column if not exists mastery_grades jsonb;

create or replace function trivia_private.stage_party_grades(r trivia_private.party_rooms)
returns void language plpgsql set search_path = '' as $$
declare
  rush boolean := r.phase='question';
  card jsonb := r.cards->(case when rush then (r.qno-1)%3 else r.qno-1 end);
  category text := case when rush then r.categories[cardinality(r.categories)] else card->>'category_id' end;
begin
  update trivia_private.party_seats s
    -- A skipped decision still closes this step, including after a protected
    -- miss followed by Swap. It never increments an answer counter.
    set mastery_grades = s.mastery_grades || jsonb_build_object(r.qno::text,
      case when s.choice is not null then jsonb_build_object(
        'category',category,'difficulty',card->>'difficulty','hit',card->'options'->>s.choice=card->>'answer') end)
    where s.room_id=r.id and s.playing and s.seat=any(r.pick_order) and not s.wallet_left
      and s.mastery_grades is not null and not (s.mastery_grades ? r.qno::text);
end;
$$;

create or replace function trivia_private.prepare_party_mastery()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.phase='pick' then
    update trivia_private.party_seats set mastery_grades=case when playing then '{}'::jsonb end
      where room_id=new.id;
  else
    -- The Rush scorer has locked the choices. Stage the last question as
    -- well, before the terminal reveal writes any player completions.
    perform trivia_private.stage_party_grades(old);
  end if;
  return new;
end;
$$;
create or replace trigger prepare_party_mastery before update of phase on trivia_private.party_rooms
  for each row when ((new.phase='pick' and new.game_started_at is not null
    and new.game_started_at is distinct from old.game_started_at)
    or (old.phase='question' and new.phase='reveal'))
  execute function trivia_private.prepare_party_mastery();

-- A protected miss clears choices inside the existing resolver. Capture the
-- first lock or timeout under the same room lock, before that reset. A rejected
-- lock rolls back the grades with the request. The step key also prevents a
-- retry followed by Swap from replacing an already graded decision.
do $$
begin
  if to_regprocedure('trivia_private.resolve_climb_turn(trivia_private.party_rooms,bigint,bigint,text,integer,timestamptz)') is null then
    alter function trivia_private.climb_turn(trivia_private.party_rooms,bigint,bigint,text,integer,timestamptz)
      rename to resolve_climb_turn;
  end if;
end;
$$;
create or replace function trivia_private.climb_turn(r trivia_private.party_rooms,
  who bigint, leader bigint, action text, pick integer, t timestamptz)
returns trivia_private.party_rooms language plpgsql set search_path = '' as $$
begin
  if r.phase='climb_turn' and (action='lock' or t>=r.expires_at) and not (r.climb ? 'missed') then
    perform trivia_private.stage_party_grades(r);
  end if;
  return trivia_private.resolve_climb_turn(r,who,leader,action,pick,t);
end;
$$;

-- R1 creates one completion per permanent starting player at the terminal
-- reveal or bank, even if coins are paused or a credit needs retrying.
-- Disconnects retain the seat. An explicit early exit forfeits the run.
create or replace function trivia_private.settle_party_mastery()
returns trigger language plpgsql set search_path = '' as $$
declare
  grade record;
begin
  for grade in
    select g.key,g.value
    from trivia_private.party_seats s
    join trivia_private.party_rooms r on r.id=s.room_id
    cross join lateral jsonb_each(s.mastery_grades) g
    where s.player_id=new.player_id and r.wallet_run_id=new.run_id
      and s.playing and s.seat=any(r.pick_order) and not s.wallet_left
      and g.value <> 'null'::jsonb
    order by g.value->>'category',g.key::integer
  loop
    perform trivia_private.record_category_answer_progress(new.player_id,new.mode,new.run_id,
      grade.key,grade.value->>'category',grade.value->>'difficulty',(grade.value->>'hit')::boolean);
  end loop;
  return null;
end;
$$;
create or replace trigger settle_party_mastery after insert on trivia_private.wallet_completions
  for each row when (new.mode in ('party_rush','solo_rush','climb','solo_climb'))
  execute function trivia_private.settle_party_mastery();

-- Only the verified caller's current final step. A player who did not select
-- an answer gets an empty breakdown. Hide the internal opaque run reference.
create or replace function trivia_private.party_category_fields(guild text, instance text, result jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  summary jsonb;
begin
  if result->>'phase'='final' then
    select trivia_private.category_progress_summary(c.mode,c.run_id,c.player_id) - 'source_id'
      into summary
      from trivia_private.party_rooms r
      join trivia_private.party_seats s on s.room_id=r.id and s.player_id=auth.uid()
      join trivia_private.wallet_completions c on c.player_id=s.player_id and c.run_id=r.wallet_run_id
      where r.guild_id=guild and r.instance_id=instance and r.step=(result->>'step')::uuid
        and r.phase in ('final','climb_final') and s.playing and s.seat=any(r.pick_order)
        and not s.wallet_left and s.mastery_grades is not null;
    if found then
      return jsonb_build_object('category_xp',summary || '{"status":"credited"}'::jsonb);
    end if;
  end if;
  return '{}';
end;
$$;

revoke all on function trivia_private.stage_party_grades(trivia_private.party_rooms),
  trivia_private.prepare_party_mastery(), trivia_private.settle_party_mastery(),
  trivia_private.party_category_fields(text,text,jsonb),
  trivia_private.climb_turn(trivia_private.party_rooms,bigint,bigint,text,integer,timestamptz),
  trivia_private.resolve_climb_turn(trivia_private.party_rooms,bigint,bigint,text,integer,timestamptz)
  from public, anon, authenticated, service_role;

-- Include the new counter in Account. Distinct replay coverage still covers
-- the Solo and duel answer tables. Party grades contain no question IDs.
CREATE OR REPLACE FUNCTION public.get_my_category_progression()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with answered_ids as (
    select a.question_id
    from public.game_runs r
    join public.game_run_answers a on a.run_id = r.id
    where r.player_id = (select auth.uid()) and a.selected_index is not null
    union
    select d.question_id
    from public.duel_answers d
    where d.player_id = (select auth.uid()) and d.selected_index is not null
  ),
  coverage as (
    select q.category_id, count(*) as available, count(a.question_id) as answered
    from public.trivia_questions q
    left join answered_ids a on a.question_id = q.id
    where q.is_active
    group by q.category_id
  ),
  category_rows as (
    select
      categories.id as category_id,
      categories.label,
      categories.icon_key,
      categories.color,
      categories.sort_order,
      coalesce(coverage.available, 0) as available_questions,
      coalesce(coverage.answered, 0) as distinct_questions_answered,
      coalesce(progress.xp, 0)::bigint as xp,
      coalesce(progress.level, 1)::smallint as level,
      coalesce(progress.questions_answered, 0)::bigint as questions_answered,
      coalesce(progress.correct_answers, 0)::bigint as correct_answers,
      coalesce(progress.incorrect_answers, 0)::bigint as incorrect_answers,
      coalesce(progress.solo_questions, 0)::bigint as solo_questions,
      coalesce(progress.duel_questions, 0)::bigint as duel_questions,
      coalesce(progress.party_questions, 0)::bigint as party_questions
    from public.question_categories categories
    left join coverage on coverage.category_id = categories.id
    left join public.player_category_progress progress
      on progress.player_id = auth.uid()
     and progress.category_id = categories.id
    where categories.is_active
  ),
  enriched as (
    select
      category_rows.*,
      current_threshold.cumulative_xp as current_level_xp,
      next_threshold.level as next_level,
      next_threshold.cumulative_xp as next_level_xp
    from category_rows
    left join public.category_level_thresholds current_threshold
      on current_threshold.level = category_rows.level
    left join public.category_level_thresholds next_threshold
      on next_threshold.level = category_rows.level + 1
  )
  select jsonb_build_object(
    'total_xp', coalesce(sum(enriched.xp), 0),
    'categories', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'category_id', enriched.category_id,
          'label', enriched.label,
          'icon_key', enriched.icon_key,
          'color', enriched.color,
          'xp', enriched.xp,
          'level', enriched.level,
          'current_level_xp', enriched.current_level_xp,
          'next_level', enriched.next_level,
          'next_level_xp', enriched.next_level_xp,
          'xp_into_level', enriched.xp - enriched.current_level_xp,
          'xp_to_next_level', case
            when enriched.next_level_xp is null then null
            else greatest(enriched.next_level_xp - enriched.xp, 0)
          end,
          'progress_percent', case
            when enriched.next_level_xp is null then 100
            when enriched.next_level_xp = enriched.current_level_xp then 100
            else round(
              (
                (enriched.xp - enriched.current_level_xp)::numeric
                * 100
                / (enriched.next_level_xp - enriched.current_level_xp)
              ),
              1
            )
          end,
          'available_questions', enriched.available_questions,
          'distinct_questions_answered', enriched.distinct_questions_answered,
          'questions_answered', enriched.questions_answered,
          'correct_answers', enriched.correct_answers,
          'incorrect_answers', enriched.incorrect_answers,
          'accuracy_percent', case
            when enriched.questions_answered = 0 then 0
            else round(
              enriched.correct_answers::numeric * 100 / enriched.questions_answered,
              1
            )
          end,
          'solo_questions', enriched.solo_questions,
          'duel_questions', enriched.duel_questions,
          'party_questions', enriched.party_questions
        )
        order by enriched.sort_order
      ),
      '[]'::jsonb
    )
  )
  from enriched;
$function$;
