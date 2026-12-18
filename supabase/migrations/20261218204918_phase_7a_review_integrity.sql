-- Four July 17 Duel reviews predate the option reorder. Recover their dealt
-- order from supabase/sql/phase-4a-question-seed.sql only when the prompt,
-- option set, correct answer and every participant's grade corroborate it.
-- The same keys occur in later games with a different, valid order.
with archive(key, prompt, options, idx) as (values
  ('entertainment-090', 'Who directed the 1927 film Metropolis?',
   '["F. W. Murnau","G. W. Pabst","Fritz Lang"]'::jsonb, 2),
  ('entertainment-095', 'Which record label became especially associated with hard bop jazz?',
   '["Sun Records","Blue Note Records","Motown Records"]'::jsonb, 1),
  ('entertainment-097', 'In which US state is The Sopranos primarily set?',
   '["New Jersey","New York","Connecticut"]'::jsonb, 0),
  ('science-040', 'In plant cells, which structures carry out photosynthesis?',
   '["Chloroplasts","Ribosomes","Lysosomes"]'::jsonb, 0)
), recovered as (
  select a.match_id, a.position, q.id,
    jsonb_build_object('prompt', h.prompt, 'options', h.options, 'answer', h.options ->> h.idx) as card
  from archive h
  join public.trivia_questions q on q.question_key = h.key and q.question_text = h.prompt
    and q.answers @> h.options and h.options @> q.answers
    and q.answers ->> q.correct_index = h.options ->> h.idx
  join public.duel_answers a on a.question_id = q.id
  join public.duel_matches m on m.id = a.match_id and m.status = 'completed'
  group by a.match_id, a.position, q.id, h.prompt, h.options, h.idx
  having bool_and(a.answered_at >= timestamptz '2026-07-17 00:00Z'
              and a.answered_at < timestamptz '2026-07-17 05:00Z')
     and bool_and(coalesce(a.selected_index = h.idx, false) = a.is_correct)
     and bool_or(a.selected_index is not null and (a.selected_index = q.correct_index) <> a.is_correct)
)
update public.duel_match_questions d set card = r.card
from recovered r
where d.match_id = r.match_id and d.position = r.position and d.question_id = r.id and d.card is null;

-- Any remaining pre-shuffle decks still rely on the bank. Preserve that
-- version on edits, even if a future content update omits its own snapshot.
create function trivia_private.preserve_legacy_card()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  snapshot jsonb := jsonb_build_object('prompt', old.question_text,
    'options', old.answers, 'answer', old.answers ->> old.correct_index);
begin
  update public.game_run_questions set card = snapshot where question_id = old.id and card is null;
  update public.duel_match_questions set card = snapshot where question_id = old.id and card is null;
  return new;
end;
$$;
revoke all on function trivia_private.preserve_legacy_card() from public, anon, authenticated, service_role;
create trigger preserve_legacy_card before update of question_text, answers, correct_index
  on public.trivia_questions for each row
  when ((old.question_text, old.answers, old.correct_index) is distinct from
        (new.question_text, new.answers, new.correct_index))
  execute function trivia_private.preserve_legacy_card();

-- A later snapshot may itself postdate a reorder. Keep the recorded grade
-- and points. Never identify a contradictory slot as the player's choice.
create or replace function public.get_round_review(p_round_id uuid, p_format text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with mine as (
    select a.position, a.selected_index, a.is_correct, a.points_awarded, a.question_id, d.card
    from public.game_runs r
    join public.game_run_answers a on a.run_id = r.id
    join public.game_run_questions d on d.run_id = r.id and d.position = a.position
    where p_format = 'solo' and r.id = p_round_id and r.player_id = auth.uid()
      and r.status = 'completed'
    union all
    select a.position, a.selected_index, a.is_correct, a.points_awarded, a.question_id, d.card
    from public.duel_matches m
    join public.duel_players p on p.match_id = m.id and p.player_id = auth.uid()
    join public.duel_answers a on a.match_id = p.match_id and a.player_id = p.player_id
    join public.duel_match_questions d on d.match_id = m.id and d.position = a.position
    where p_format = 'duel' and m.id = p_round_id
      and (m.status = 'completed' or (m.match_format = 'turn_based' and p.round_status = 'completed'))
  ), decoded as (
    select a.position, a.selected_index, a.is_correct, a.points_awarded,
      coalesce(a.card ->> 'prompt', q.question_text) as prompt,
      coalesce(a.card -> 'options', q.answers) ->> a.selected_index as choice,
      coalesce(a.card ->> 'answer', q.answers ->> q.correct_index) as answer
    from mine a join public.trivia_questions q on q.id = a.question_id
  ), checked as (
    select *, selected_index is not null and ((choice = answer) is distinct from is_correct)
      as choice_unavailable
    from decoded
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'position', position, 'prompt', prompt, 'choice', case when not choice_unavailable then choice end,
    'choice_unavailable', choice_unavailable, 'correct_answer', answer,
    'is_correct', is_correct, 'points', points_awarded
  ) order by position), '[]'::jsonb)
  from checked;
$$;
