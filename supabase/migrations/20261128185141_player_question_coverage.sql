-- Count active questions a player has answered, across Solo and Online.
create index duel_answers_player_question_answered_idx
  on public.duel_answers (player_id, question_id) where selected_index is not null;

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
      coalesce(progress.duel_questions, 0)::bigint as duel_questions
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
          'duel_questions', enriched.duel_questions
        )
        order by enriched.sort_order
      ),
      '[]'::jsonb
    )
  )
  from enriched;
$function$;
