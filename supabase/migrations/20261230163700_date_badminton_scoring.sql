-- Sport 064. Keep the deployed key, answer order and grade. Previously
-- dealt cards retain the prompt and choices captured in their snapshots.
do $sport$
declare
  q public.trivia_questions%rowtype;
  prompt constant text := 'Under standard BWF rules in 2026, how many points won a badminton game if the loser scored nine?';
  publisher constant text := 'Badminton Scotland – Adoption of the new 3×15 scoring system in Scotland';
  source constant text := 'https://badmintonscotland.org.uk/uncategorized/adoption-of-the-new-3-x-15-scoring-system-in-scotland/';
begin
  if not exists (select from public.trivia_questions) then return; end if;
  select * into strict q from public.trivia_questions where question_key='sport-064' for update;
  if q.category_id is distinct from 'sport' or q.difficulty is distinct from 'medium'
    or q.answers is distinct from '["Fifteen","Twenty-one","Eleven"]'::jsonb
    or q.correct_index is distinct from 1 or q.is_active is not true then
    raise exception 'Review sport-064 identity and grade before upgrading';
  end if;
  if (q.question_text,q.source_name,q.source_url,q.verified_at) is not distinct from
    (prompt,publisher,source,date '2026-12-30') then return; end if;
  if (q.question_text,q.source_name,q.source_url,q.verified_at) is distinct from
     ('How many points normally win a badminton game?'::text,'International Olympic Committee'::text,
      'https://olympics.com/ioc/olympic-symbol'::text,date '2026-07-17') then
    raise exception 'Unreviewed sport-064 revision';
  end if;
  update public.trivia_questions set question_text=prompt,source_name=publisher,
    source_url=source,verified_at=date '2026-12-30' where id=q.id;
end
$sport$;
