-- Track plays per server and fact, never per player. Preserve old last-seen
-- times and let all existing facts begin at one completed appearance.
alter table trivia_private.estimate_seen add column rotation integer not null default 1;

CREATE OR REPLACE FUNCTION trivia_private.estimate_open(r trivia_private.party_rooms)
 RETURNS trivia_private.party_rooms
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  fact text;
  t timestamptz:=clock_timestamp();
begin
  update trivia_private.estimate_rounds set opened_at=t
    where room_id=r.id and number=r.qno and opened_at is null
    returning card->>'fact_key' into strict fact;
  -- Only opening a question consumes it. New additions join the current rotation.
  insert into trivia_private.estimate_seen(guild_id,fact_key,shown_at,rotation)
    values(r.guild_id,fact,t,coalesce((select max(h.rotation) from trivia_private.estimate_seen h
      where h.guild_id=r.guild_id),1))
    on conflict (guild_id,fact_key) do update set
      shown_at=greatest(estimate_seen.shown_at,excluded.shown_at),
      rotation=estimate_seen.rotation+1;
  insert into trivia_private.estimate_entries(room_id,number,seat)
    select r.id,r.qno,seat from trivia_private.party_seats
    where room_id=r.id and playing and seat=any(r.pick_order);
  update trivia_private.party_rooms set phase='estimate_question',step=gen_random_uuid(),
    expires_at=t+interval '20 seconds',touched=t,qno=r.qno,
    game_started_at=r.game_started_at,pick_order=r.pick_order,picker=null,
    candidates=null,cards=null,categories='{}',climb=null,rush_done=false,
    wallet_run_id=null,wallet_version=null,achievement_version=null
    where id=r.id returning * into strict r;
  return r;
end;
$function$;

CREATE OR REPLACE FUNCTION trivia_private.estimate_deal(r trivia_private.party_rooms)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  run uuid:=gen_random_uuid();
  next_card jsonb;
  facts text[]:=array[]::text[];
  categories text[]:=array[]::text[];
  -- Favour a gentle opener and vary the rest without making repeats mandatory.
  levels text[]:=array['easy','medium','hard','medium','easy'];
begin
  delete from trivia_private.estimate_rounds where room_id=r.id;
  for n in 1..5 loop
    -- The caller holds the guild reservation lock. Choose a fresh fact first.
    -- For repeats, shuffle within the ten oldest eligible facts on the least
    -- played pass. Keep the last five out of contention whenever possible.
    with pool as (
      select c.card,c.category_id,h.rotation,h.shown_at,
        row_number() over (order by h.shown_at desc nulls last,c.fact_key) as recent,
        row_number() over (partition by h.rotation order by h.shown_at,c.fact_key) as oldest
      from trivia_private.estimate_cards c
      left join trivia_private.estimate_seen h on h.guild_id=r.guild_id and h.fact_key=c.fact_key
      where c.card->>'status'='active' and not c.fact_key=any(facts)
        and not exists (
          select from trivia_private.estimate_rounds other
          join trivia_private.party_rooms owner on owner.id=other.room_id
          where owner.guild_id=r.guild_id and owner.id<>r.id
            and owner.phase in ('estimate_question','estimate_guesses','estimate_reveal')
            and owner.touched>clock_timestamp()-interval '2 minutes'
            and other.card->>'fact_key'=c.fact_key
        )
    )
    select p.card into next_card from pool p
      order by p.rotation nulls first,
        p.shown_at is not null and p.recent<=5,
        case when p.shown_at is not null then (p.oldest-1)/10 end,
        p.shown_at is not null and n=1 and p.oldest=1,
        p.category_id=any(categories), p.card->>'difficulty'<>levels[n], random()
      limit 1;
    if next_card is null then
      raise exception using errcode='PT409',message='Five distinct estimates are unavailable';
    end if;
    facts:=array_append(facts,next_card->>'fact_key');
    categories:=array_append(categories,next_card->>'category_id');
    insert into trivia_private.estimate_rounds(room_id,number,run_id,card,start_tick)
      values (r.id,n,run,next_card,trivia_private.estimate_start_tick(next_card));
  end loop;
end;
$function$;

-- Refuse an unexpected card, answer order or citation. No active deal is rewritten.
do $sources$
declare
  item record;
  q public.trivia_questions%rowtype;
begin
  if not exists (select from public.trivia_questions) then return; end if;
  for item in select * from (values
      ('entertainment-045','art_literature','Who wrote Les Misérables?','medium','["Alexandre Dumas","Émile Zola","Victor Hugo"]','2','British Library','https://www.bl.uk/','2026-07-17','Penguin Books – Les Misérables','https://www.penguin.co.uk/books/291037/les-miserables-by-hugo-victor/9780241429631','2026-12-30'),
      ('entertainment-078','entertainment','Les Misérables the musical is based on a novel by whom?','medium','["Émile Zola","Victor Hugo","Gustave Flaubert"]','1','British Library','https://www.bl.uk/','2026-07-17','Music Theatre International – Les Misérables','https://www.mtishows.com/news/do-you-hear-people-sing-les-miserables-now-available-licensing','2026-12-30'),
      ('geography-044','geography','Which river flows through Rome?','medium','["Tiber","Po","Arno"]','0','United Nations Data','https://data.un.org/','2026-07-17','Roma Capitale – The river Tiber','https://www.turismoroma.it/en/node/45909','2026-12-30'),
      ('history-001','history','The ancient city of Rome was built beside which river?','easy','["Seine","Tiber","Rhine"]','1','British Museum Collection','https://www.britishmuseum.org/collection','2026-07-17','Roma Capitale – The river Tiber','https://www.turismoroma.it/en/node/45909','2026-12-30'),
      ('hp_083','harry_potter','What is the name of the map that shows everyone''s location within Hogwarts, made by Harry''s father and friends?','hard','["The Sorting Hat","The Marauder''s Map","The Goblet of Fire"]','1','Wizarding World','https://www.wizardingworld.com','2026-07-17','Harry Potter Encyclopedia – The Marauder’s Map','https://www.harrypotter.com/fact-file/objects/the-marauders-map','2026-12-30'),
      ('mcu_080','marvel_cinematic_universe','What mechanic do the Avengers use in Endgame to retrieve the Infinity Stones from the past?','medium','["The Time Stone","The Bifrost","The Quantum Realm"]','2','Marvel','https://www.marvel.com','2026-07-17','TIME – Time travel in Avengers Endgame','https://time.com/5576656/avengers-endgame-time-travel/','2026-12-30'),
      ('sport-068','sport','What score does a player normally begin with in professional darts legs?','medium','["301","701","501"]','2','International Olympic Committee','https://olympics.com/ioc/olympic-symbol','2026-07-17','PDC – Rules of Darts','https://www.pdc.tv/play-darts/rules-of-darts','2026-12-30')
  ) as patch(k,cat,prompt,level,choices,idx,old_name,old_url,old_date,new_name,new_url,new_date)
  loop
    select * into strict q from public.trivia_questions where question_key=item.k for update;
    if (q.category_id,q.question_text,q.difficulty,q.answers,q.correct_index,q.is_active)
      is distinct from (item.cat,item.prompt,item.level,item.choices::jsonb,item.idx::smallint,true)
    then raise exception 'Review identity and grade for %',item.k; end if;
    if (q.source_name,q.source_url,q.verified_at) is not distinct from
      (item.new_name,item.new_url,item.new_date::date) then continue; end if;
    if (q.source_name,q.source_url,q.verified_at) is distinct from
      (item.old_name,item.old_url,item.old_date::date)
    then raise exception 'Review citation for %',item.k; end if;
    update public.trivia_questions set source_name=item.new_name,source_url=item.new_url,
      verified_at=item.new_date::date where id=q.id;
  end loop;
end
$sources$;
