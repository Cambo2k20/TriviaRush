-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'history' and label = 'History' and sort_order = 20
      and icon_key = 'landmark' and color = '#FFD54A' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'history-141',
    'history',
    'easy',
    'Which landmark in Rome is also known as the Flavian Amphitheatre?',
    '["The Pantheon","The Roman Forum","The Colosseum"]'::jsonb,
    2,
    'Roma Capitale · The Flavian Amphitheatre (The Colosseum)',
    'https://turismoroma.it/en/places/flavian-amphitheatre-colosseum',
    '2026-12-30'::date,
    true
  ),
  (
    'history-142',
    'history',
    'easy',
    'What did the Titanic strike on its first Atlantic crossing?',
    '["An iceberg","A sandbank","A cargo ship"]'::jsonb,
    0,
    'Royal Museums Greenwich • Titanic facts',
    'https://www.rmg.co.uk/stories/maritime-history/rms-titanic-facts',
    '2026-12-30'::date,
    true
  ),
  (
    'history-143',
    'history',
    'medium',
    'From which English port did Titanic begin its maiden voyage?',
    '["Plymouth","Southampton","Liverpool"]'::jsonb,
    1,
    'Royal Museums Greenwich • Titanic facts',
    'https://www.rmg.co.uk/stories/maritime-history/rms-titanic-facts',
    '2026-12-30'::date,
    true
  ),
  (
    'history-144',
    'history',
    'medium',
    'What was the name of Apollo 11’s lunar module?',
    '["Falcon","Antares","Eagle"]'::jsonb,
    2,
    'NASA • Apollo 11 mission overview',
    'https://www.nasa.gov/missions/apollo/apollo-11/apollo-11-mission-overview/',
    '2026-12-30'::date,
    true
  ),
  (
    'history-145',
    'history',
    'hard',
    'Which Apollo 11 astronaut piloted the command module?',
    '["Michael Collins","Buzz Aldrin","Neil Armstrong"]'::jsonb,
    0,
    'NASA • Apollo 11 mission overview',
    'https://www.nasa.gov/missions/apollo/apollo-11/apollo-11-mission-overview/',
    '2026-12-30'::date,
    true
  ),
  (
    'history-146',
    'history',
    'hard',
    'Which ship rescued survivors from Titanic’s lifeboats?',
    '["Olympic","Carpathia","Lusitania"]'::jsonb,
    1,
    'Royal Museums Greenwich • Titanic facts',
    'https://www.rmg.co.uk/stories/maritime-history/rms-titanic-facts',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'geography' and label = 'Geography' and sort_order = 30
      and icon_key = 'globe' and color = '#3EE7DB' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'geography-141',
    'geography',
    'easy',
    'Where in the UK would you find the Giant’s Causeway?',
    '["North Wales","The Highlands","Northern Ireland"]'::jsonb,
    2,
    'UNESCO • Giant’s Causeway and Causeway Coast',
    'https://whc.unesco.org/en/list/369/',
    '2026-12-30'::date,
    true
  ),
  (
    'geography-142',
    'geography',
    'easy',
    'The Galápagos Islands lie off which continent?',
    '["South America","North America","Africa"]'::jsonb,
    0,
    'UNESCO • Galápagos Islands',
    'https://whc.unesco.org/en/list/1',
    '2026-12-30'::date,
    true
  ),
  (
    'geography-143',
    'geography',
    'medium',
    'Which US state contains most of Yellowstone National Park?',
    '["Idaho","Wyoming","Montana"]'::jsonb,
    1,
    'US National Park Service • Yellowstone park facts',
    'https://www.nps.gov/yell/planyourvisit/parkfacts.htm',
    '2026-12-30'::date,
    true
  ),
  (
    'geography-144',
    'geography',
    'medium',
    'Which rock forms the columns of the Giant’s Causeway?',
    '["Granite","Limestone","Basalt"]'::jsonb,
    2,
    'UNESCO • Giant’s Causeway and Causeway Coast',
    'https://whc.unesco.org/en/list/369/',
    '2026-12-30'::date,
    true
  ),
  (
    'geography-145',
    'geography',
    'hard',
    'What is the highest point in Yellowstone National Park?',
    '["Eagle Peak","Mount Washburn","Mount Sheridan"]'::jsonb,
    0,
    'US National Park Service • Yellowstone park facts',
    'https://www.nps.gov/yell/planyourvisit/parkfacts.htm',
    '2026-12-30'::date,
    true
  ),
  (
    'geography-146',
    'geography',
    'hard',
    'The Giant’s Causeway lies at the edge of which plateau?',
    '["Dartmoor","Antrim","Bodmin Moor"]'::jsonb,
    1,
    'UNESCO • Giant’s Causeway and Causeway Coast',
    'https://whc.unesco.org/en/list/369/',
    '2026-12-30'::date,
    true
  ),
  (
    'geography-147',
    'geography',
    'medium',
    'Which Scottish city has an Old Town that runs down a ridge from its castle?',
    '["Glasgow","Aberdeen","Edinburgh"]'::jsonb,
    2,
    'UNESCO • Old and New Towns of Edinburgh',
    'https://whc.unesco.org/en/list/728/',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'entertainment' and label = 'Entertainment' and sort_order = 40
      and icon_key = 'film' and color = '#FF4F9B' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'entertainment-150',
    'entertainment',
    'easy',
    'Which Pixar film about a missing fish won Best Animated Feature at the 2004 Oscars?',
    '["Finding Nemo","Ratatouille","Monsters, Inc."]'::jsonb,
    0,
    'Academy of Motion Picture Arts and Sciences • 2004',
    'https://www.oscars.org/oscars/ceremonies/2004',
    '2026-12-30'::date,
    true
  ),
  (
    'entertainment-151',
    'entertainment',
    'easy',
    'Which film earned Joaquin Phoenix the Best Actor Oscar in 2020?',
    '["Gladiator","Joker","Walk the Line"]'::jsonb,
    1,
    'Academy of Motion Picture Arts and Sciences • 2020',
    'https://www.oscars.org/oscars/ceremonies/2020',
    '2026-12-30'::date,
    true
  ),
  (
    'entertainment-152',
    'entertainment',
    'medium',
    'In the musical Les Misérables, which inspector pursues Jean Valjean?',
    '["Marius","Enjolras","Javert"]'::jsonb,
    2,
    'Music Theatre International • Les Misérables',
    'https://www.mtishows.com/les-miserables',
    '2026-12-30'::date,
    true
  ),
  (
    'entertainment-153',
    'entertainment',
    'medium',
    'Which film won the animated feature Oscar in 2020?',
    '["Toy Story 4","Klaus","Missing Link"]'::jsonb,
    0,
    'Academy of Motion Picture Arts and Sciences • 2020',
    'https://www.oscars.org/oscars/ceremonies/2020',
    '2026-12-30'::date,
    true
  ),
  (
    'entertainment-154',
    'entertainment',
    'hard',
    'How many years has Jean Valjean spent in prison at the start of Les Misérables?',
    '["Fifteen","Nineteen","Twenty-one"]'::jsonb,
    1,
    'Music Theatre International • Les Misérables',
    'https://www.mtishows.com/les-miserables',
    '2026-12-30'::date,
    true
  ),
  (
    'entertainment-155',
    'entertainment',
    'hard',
    'Which song from The Return of the King won the original song Oscar?',
    '["May It Be","Gollum’s Song","Into the West"]'::jsonb,
    2,
    'Academy of Motion Picture Arts and Sciences • 2004',
    'https://www.oscars.org/oscars/ceremonies/2004',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'art_literature' and label = 'Art & Literature' and sort_order = 100
      and icon_key = 'palette_book' and color = '#F47CD4' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'art_literature-121',
    'art_literature',
    'easy',
    'Which Shakespeare play follows a Scottish general who hears a prophecy from three witches?',
    '["Macbeth","Hamlet","Othello"]'::jsonb,
    0,
    'Shakespeare Birthplace Trust • Macbeth',
    'https://www.shakespeare.org.uk/explore-shakespeare/shakespedia/shakespeares-plays/macbeth/',
    '2026-12-30'::date,
    true
  ),
  (
    'art_literature-122',
    'art_literature',
    'easy',
    'What is the relationship between Viola and Sebastian in Twelfth Night?',
    '["They are cousins","They are twins","They are rivals"]'::jsonb,
    1,
    'Shakespeare Birthplace Trust • Twelfth Night',
    'https://www.shakespeare.org.uk/explore-shakespeare/shakespedia/shakespeares-plays/twelfth-night/',
    '2026-12-30'::date,
    true
  ),
  (
    'art_literature-123',
    'art_literature',
    'medium',
    'Which Scottish king is murdered while staying at Macbeth’s castle?',
    '["Malcolm","Macduff","Duncan"]'::jsonb,
    2,
    'Shakespeare Birthplace Trust • Macbeth',
    'https://www.shakespeare.org.uk/explore-shakespeare/shakespedia/shakespeares-plays/macbeth/',
    '2026-12-30'::date,
    true
  ),
  (
    'art_literature-124',
    'art_literature',
    'medium',
    'In which French town did Van Gogh paint his series of sunflowers in vases?',
    '["Arles","Rouen","Nice"]'::jsonb,
    0,
    'National Gallery · Vincent van Gogh, Sunflowers',
    'https://www.nationalgallery.org.uk/paintings/vincent-van-gogh-sunflowers',
    '2026-12-30'::date,
    true
  ),
  (
    'art_literature-125',
    'art_literature',
    'hard',
    'Which name does Viola adopt as a page in Twelfth Night?',
    '["Orsino","Cesario","Antonio"]'::jsonb,
    1,
    'Shakespeare Birthplace Trust • Twelfth Night',
    'https://www.shakespeare.org.uk/explore-shakespeare/shakespedia/shakespeares-plays/twelfth-night/',
    '2026-12-30'::date,
    true
  ),
  (
    'art_literature-126',
    'art_literature',
    'hard',
    'Which wood appears to advance towards Macbeth’s castle?',
    '["Sherwood Forest","The Forest of Arden","Birnam Wood"]'::jsonb,
    2,
    'Shakespeare Birthplace Trust • Macbeth',
    'https://www.shakespeare.org.uk/explore-shakespeare/shakespedia/shakespeares-plays/macbeth/',
    '2026-12-30'::date,
    true
  ),
  (
    'art_literature-127',
    'art_literature',
    'medium',
    'In Twelfth Night, which duke sends Viola to woo Olivia on his behalf?',
    '["Orsino","Theseus","Prospero"]'::jsonb,
    0,
    'Shakespeare Birthplace Trust • Twelfth Night',
    'https://www.shakespeare.org.uk/explore-shakespeare/shakespedia/shakespeares-plays/twelfth-night/',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'sport' and label = 'Sport' and sort_order = 50
      and icon_key = 'trophy' and color = '#FF8A4C' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'sport-121',
    'sport',
    'easy',
    'What do curlers use to sweep the ice ahead of a stone?',
    '["A rake","A brush","A paddle"]'::jsonb,
    1,
    'World Curling • How curling works',
    'https://worldcurling.org/about/curling/',
    '2026-12-30'::date,
    true
  ),
  (
    'sport-122',
    'sport',
    'easy',
    'In traditional team curling, how many players are on each side?',
    '["Six","Eight","Four"]'::jsonb,
    2,
    'World Curling • How curling works',
    'https://worldcurling.org/about/curling/',
    '2026-12-30'::date,
    true
  ),
  (
    'sport-123',
    'sport',
    'medium',
    'What is the circular target area called in curling?',
    '["The house","The crease","The pocket"]'::jsonb,
    0,
    'World Curling • How curling works',
    'https://worldcurling.org/about/curling/',
    '2026-12-30'::date,
    true
  ),
  (
    'sport-124',
    'sport',
    'medium',
    'Which event starts the men’s outdoor decathlon?',
    '["Long jump","100 metres","High jump"]'::jsonb,
    1,
    'Wikipedia • Decathlon – Event order',
    'https://en.wikipedia.org/wiki/Decathlon',
    '2026-12-30'::date,
    true
  ),
  (
    'sport-125',
    'sport',
    'hard',
    'Which fruit decorates the top of the Wimbledon gentlemen’s singles trophy?',
    '["Pomegranate","Pear","Pineapple"]'::jsonb,
    2,
    'Wimbledon • Official trophy fact sheet',
    'https://www.wimbledon.com/pdf/7.%20Media%20Fact%20Sheet%20-%20Trophies%202023.pdf#page=1',
    '2026-12-30'::date,
    true
  ),
  (
    'sport-126',
    'sport',
    'hard',
    'What is the last-stone advantage called in curling?',
    '["The hammer","The guard","The freeze"]'::jsonb,
    0,
    'World Curling • How curling works',
    'https://worldcurling.org/about/curling/',
    '2026-12-30'::date,
    true
  ),
  (
    'sport-127',
    'sport',
    'easy',
    'What surface do players compete on at Wimbledon?',
    '["Clay","Grass","Concrete"]'::jsonb,
    1,
    'Wimbledon · The Championships, grass courts (page 16)',
    'https://www.wimbledon.com/pdf/Media_Information_2015.pdf#page=16',
    '2026-12-30'::date,
    true
  ),
  (
    'sport-128',
    'sport',
    'easy',
    'What fills the landing pit in the long jump?',
    '["Gravel","Foam","Sand"]'::jsonb,
    2,
    'World Athletics • Long jump',
    'https://www.worldathletics.org/en/disciplines/jumps/long-jump',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'science' and label = 'Science' and sort_order = 10
      and icon_key = 'flask' and color = '#41E28C' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'science-142',
    'science',
    'easy',
    'Which element has the chemical symbol Cu?',
    '["Copper","Calcium","Cobalt"]'::jsonb,
    0,
    'Royal Society of Chemistry • Copper',
    'https://periodic-table.rsc.org/element/29/copper',
    '2026-12-30'::date,
    true
  ),
  (
    'science-143',
    'science',
    'easy',
    'Mercury’s heavily cratered surface most closely resembles which nearby body?',
    '["The Sun","The Moon","The Earth"]'::jsonb,
    1,
    'NASA Science • Mercury facts',
    'https://science.nasa.gov/mercury/facts/',
    '2026-12-30'::date,
    true
  ),
  (
    'science-144',
    'science',
    'medium',
    'Which two gases make up most of Saturn?',
    '["Nitrogen and oxygen","Argon and methane","Hydrogen and helium"]'::jsonb,
    2,
    'NASA Science • Saturn facts',
    'https://science.nasa.gov/saturn/facts/',
    '2026-12-30'::date,
    true
  ),
  (
    'science-145',
    'science',
    'medium',
    'Which moon of Saturn has lakes of liquid methane?',
    '["Titan","Europa","Triton"]'::jsonb,
    0,
    'NASA Science • Saturn facts',
    'https://science.nasa.gov/saturn/facts/',
    '2026-12-30'::date,
    true
  ),
  (
    'science-146',
    'science',
    'hard',
    'Which Mediterranean island gave copper its English name?',
    '["Sicily","Cyprus","Crete"]'::jsonb,
    1,
    'Royal Society of Chemistry • Copper',
    'https://periodic-table.rsc.org/element/29/copper',
    '2026-12-30'::date,
    true
  ),
  (
    'science-147',
    'science',
    'hard',
    'On which planet is the Caloris impact basin?',
    '["Venus","Mars","Mercury"]'::jsonb,
    2,
    'NASA Science • Mercury facts',
    'https://science.nasa.gov/mercury/facts/',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'technology' and label = 'Technology' and sort_order = 60
      and icon_key = 'cpu' and color = '#7C83FF' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'technology-121',
    'technology',
    'easy',
    'In a Windows text editor, which shortcut pastes copied text?',
    '["Ctrl + V","Ctrl + C","Ctrl + X"]'::jsonb,
    0,
    'Microsoft Support • Windows keyboard shortcuts',
    'https://support.microsoft.com/en-us/windows/keyboard-shortcuts-in-windows-dcc61a57-8ff0-cffe-9796-cb9706c75eec',
    '2026-12-30'::date,
    true
  ),
  (
    'technology-122',
    'technology',
    'easy',
    'Which shortcut usually selects all the text in a Windows document?',
    '["Ctrl + B","Ctrl + A","Ctrl + Z"]'::jsonb,
    1,
    'Microsoft Support • Windows keyboard shortcuts',
    'https://support.microsoft.com/en-us/windows/keyboard-shortcuts-in-windows-dcc61a57-8ff0-cffe-9796-cb9706c75eec',
    '2026-12-30'::date,
    true
  ),
  (
    'technology-123',
    'technology',
    'medium',
    'In which year was the World Wide Web invented?',
    '["1979","1999","1989"]'::jsonb,
    2,
    'CERN • Where the Web was born',
    'https://home.cern/science/computing/the-birth-of-the-web/where-web-was-born',
    '2026-12-30'::date,
    true
  ),
  (
    'technology-124',
    'technology',
    'medium',
    'Which HTTP status indicates a permanent redirect?',
    '["301","302","304"]'::jsonb,
    0,
    'MDN • HTTP 301',
    'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/301',
    '2026-12-30'::date,
    true
  ),
  (
    'technology-125',
    'technology',
    'hard',
    'Which US university worked with the Army to develop ENIAC?',
    '["Princeton","Pennsylvania","Stanford"]'::jsonb,
    1,
    'Computer History Museum • ENIAC',
    'https://www.computerhistory.org/tdih/may/17/',
    '2026-12-30'::date,
    true
  ),
  (
    'technology-126',
    'technology',
    'hard',
    'What name is given to HTTP status code 410?',
    '["Conflict","Forbidden","Gone"]'::jsonb,
    2,
    'MDN • HTTP 410',
    'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/410',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'gaming' and label = 'Gaming' and sort_order = 70
      and icon_key = 'gamepad' and color = '#B66CFF' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'gaming-121',
    'gaming',
    'easy',
    'Who is Mario’s brother in the Super Mario games?',
    '["Luigi","Wario","Toad"]'::jsonb,
    0,
    'Nintendo • Super Mario characters',
    'https://www.nintendo.com/en-gb/Games/Explore-Games/Characters-hub/Super-Mario-Hub/Characters-2493286.html',
    '2026-12-30'::date,
    true
  ),
  (
    'gaming-122',
    'gaming',
    'easy',
    'Which of Mario’s friends can turn swallowed enemies into eggs?',
    '["Toad","Yoshi","Luigi"]'::jsonb,
    1,
    'Nintendo • Super Mario characters',
    'https://www.nintendo.com/en-gb/Games/Explore-Games/Characters-hub/Super-Mario-Hub/Characters-2493286.html',
    '2026-12-30'::date,
    true
  ),
  (
    'gaming-123',
    'gaming',
    'medium',
    'Whose old farm does the player inherit in Stardew Valley?',
    '["Their uncle’s","Their father’s","Their grandfather’s"]'::jsonb,
    2,
    'Stardew Valley • Official game overview',
    'https://www.stardewvalley.net/about/',
    '2026-12-30'::date,
    true
  ),
  (
    'gaming-124',
    'gaming',
    'medium',
    'How many players take part in Portal 2’s standard co-op campaign?',
    '["Two","Three","Four"]'::jsonb,
    0,
    'Valve • Portal 2 on Steam',
    'https://store.steampowered.com/app/620/Portal_2/',
    '2026-12-30'::date,
    true
  ),
  (
    'gaming-125',
    'gaming',
    'hard',
    'Which kingdom is Princess Daisy originally from in the Mario games?',
    '["Dinosaur Land","Sarasaland","Sprixie Kingdom"]'::jsonb,
    1,
    'Nintendo • Super Mario characters',
    'https://www.nintendo.com/en-gb/Games/Explore-Games/Characters-hub/Super-Mario-Hub/Characters-2493286.html',
    '2026-12-30'::date,
    true
  ),
  (
    'gaming-126',
    'gaming',
    'hard',
    'Which corporation has moved into town by the start of Stardew Valley?',
    '["Shinra","Vault-Tec","Joja"]'::jsonb,
    2,
    'Stardew Valley • Official game overview',
    'https://www.stardewvalley.net/about/',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'nature_animals' and label = 'Nature & Animals' and sort_order = 90
      and icon_key = 'paw' and color = '#62D26F' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'nature_animals-121',
    'nature_animals',
    'easy',
    'Which bird does the bill of a platypus most resemble?',
    '["Duck","Eagle","Heron"]'::jsonb,
    0,
    'San Diego Zoo Wildlife Alliance • Platypus',
    'https://animals.sandiegozoo.org/animals/platypus',
    '2026-12-30'::date,
    true
  ),
  (
    'nature_animals-122',
    'nature_animals',
    'easy',
    'Where do red pandas spend most of their time?',
    '["In tunnels","In trees","In ponds"]'::jsonb,
    1,
    'San Diego Zoo Wildlife Alliance • Red panda',
    'https://animals.sandiegozoo.org/animals/red-panda',
    '2026-12-30'::date,
    true
  ),
  (
    'nature_animals-123',
    'nature_animals',
    'medium',
    'Where does a male platypus have its venomous spurs?',
    '["Front paws","Lower jaw","Rear ankles"]'::jsonb,
    2,
    'San Diego Zoo Wildlife Alliance • Platypus',
    'https://animals.sandiegozoo.org/animals/platypus',
    '2026-12-30'::date,
    true
  ),
  (
    'nature_animals-124',
    'nature_animals',
    'medium',
    'Which body part gives the red panda its false thumb?',
    '["A wrist bone","A toe bone","An elbow joint"]'::jsonb,
    0,
    'San Diego Zoo Wildlife Alliance • Red panda',
    'https://animals.sandiegozoo.org/animals/red-panda',
    '2026-12-30'::date,
    true
  ),
  (
    'nature_animals-125',
    'nature_animals',
    'hard',
    'Which signals help a platypus detect prey using its bill?',
    '["Ultraviolet rays","Electrical fields","Infrared waves"]'::jsonb,
    1,
    'San Diego Zoo Wildlife Alliance • Platypus',
    'https://animals.sandiegozoo.org/animals/platypus',
    '2026-12-30'::date,
    true
  ),
  (
    'nature_animals-126',
    'nature_animals',
    'hard',
    'Which of these countries is part of the red panda’s native range?',
    '["Mongolia","Japan","Bhutan"]'::jsonb,
    2,
    'San Diego Zoo Wildlife Alliance • Red panda',
    'https://animals.sandiegozoo.org/animals/red-panda',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'food_drink' and label = 'Food & Drink' and sort_order = 80
      and icon_key = 'utensils' and color = '#FFB347' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'food_drink-121',
    'food_drink',
    'easy',
    'Which two ingredients are usually added to feed a sourdough starter?',
    '["Flour and water","Sugar and butter","Milk and eggs"]'::jsonb,
    0,
    'King Arthur Baking • Sourdough guide',
    'https://www.kingarthurbaking.com/learn/guides/sourdough/faq',
    '2026-12-30'::date,
    true
  ),
  (
    'food_drink-122',
    'food_drink',
    'easy',
    'What shape is a whole traditional Parmigiano Reggiano cheese?',
    '["A pyramid","A wheel","A cube"]'::jsonb,
    1,
    'Consorzio del Formaggio Parmigiano Reggiano · The art of making',
    'https://www.parmigianoreggiano.com/product-art-of-making',
    '2026-12-30'::date,
    true
  ),
  (
    'food_drink-123',
    'food_drink',
    'medium',
    'Baker’s yeast belongs to which biological kingdom?',
    '["Plants","Animals","Fungi"]'::jsonb,
    2,
    'King Arthur Baking • Yeast in bread making',
    'https://www.kingarthurbaking.com/pro/reference/yeast',
    '2026-12-30'::date,
    true
  ),
  (
    'food_drink-124',
    'food_drink',
    'medium',
    'How does adding salt typically affect yeast fermentation in bread dough?',
    '["It slows it down","It speeds it up","It has no effect"]'::jsonb,
    0,
    'King Arthur Baking • Yeast in bread making',
    'https://www.kingarthurbaking.com/pro/reference/yeast',
    '2026-12-30'::date,
    true
  ),
  (
    'food_drink-125',
    'food_drink',
    'hard',
    'What is the minimum maturation period for Parmigiano Reggiano?',
    '["6 months","12 months","18 months"]'::jsonb,
    1,
    'Consorzio del Formaggio Parmigiano Reggiano · The art of making',
    'https://www.parmigianoreggiano.com/product-art-of-making',
    '2026-12-30'::date,
    true
  ),
  (
    'food_drink-126',
    'food_drink',
    'hard',
    'What do inspectors tap Parmigiano Reggiano with to listen for hidden flaws?',
    '["A skewer","A scraper","A hammer"]'::jsonb,
    2,
    'Consorzio del Formaggio Parmigiano Reggiano · The art of making',
    'https://www.parmigianoreggiano.com/product-art-of-making',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'mythology' and label = 'Mythology' and sort_order = 120
      and icon_key = 'thunderbolt' and color = '#C9A227' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'mythology-141',
    'mythology',
    'easy',
    'What three-pronged weapon is Poseidon usually shown holding?',
    '["A trident","A javelin","A harpoon"]'::jsonb,
    0,
    'Wikipedia • Poseidon – Mythology and ancient sources',
    'https://en.wikipedia.org/wiki/Poseidon',
    '2026-12-30'::date,
    true
  ),
  (
    'mythology-142',
    'mythology',
    'easy',
    'Which animals coil around the staff of Hermes?',
    '["Lizards","Snakes","Dragons"]'::jsonb,
    1,
    'Wikipedia • Hermes – Mythology and ancient sources',
    'https://en.wikipedia.org/wiki/Hermes',
    '2026-12-30'::date,
    true
  ),
  (
    'mythology-143',
    'mythology',
    'medium',
    'Which natural event was the Greek god Poseidon believed to cause?',
    '["Eclipses","Avalanches","Earthquakes"]'::jsonb,
    2,
    'Wikipedia • Poseidon – Mythology and ancient sources',
    'https://en.wikipedia.org/wiki/Poseidon',
    '2026-12-30'::date,
    true
  ),
  (
    'mythology-144',
    'mythology',
    'medium',
    'In Greek myth, what animal does Artemis turn the hunter Actaeon into?',
    '["A stag","A wolf","A boar"]'::jsonb,
    0,
    'Wikipedia • Artemis – Mythology and classical accounts',
    'https://en.wikipedia.org/wiki/Artemis',
    '2026-12-30'::date,
    true
  ),
  (
    'mythology-145',
    'mythology',
    'hard',
    'Who was the mother of Hermes in Greek mythology?',
    '["Hera","Maia","Leto"]'::jsonb,
    1,
    'Wikipedia • Hermes – Mythology and ancient sources',
    'https://en.wikipedia.org/wiki/Hermes',
    '2026-12-30'::date,
    true
  ),
  (
    'mythology-146',
    'mythology',
    'hard',
    'In Greek myth, whose cattle did the newborn Hermes steal?',
    '["Zeus’s","Ares’s","Apollo’s"]'::jsonb,
    2,
    'Wikipedia • Hermes – Mythology and ancient sources',
    'https://en.wikipedia.org/wiki/Hermes',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'harry_potter' and label = 'Harry Potter' and sort_order = 130
      and icon_key = 'wand' and color = '#4B2E83' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'harry_potter-121',
    'harry_potter',
    'easy',
    'Which animal can Professor McGonagall turn into?',
    '["A cat","An owl","A fox"]'::jsonb,
    0,
    'Harry Potter • Minerva McGonagall',
    'https://www.harrypotter.com/fact-file/characters-and-pets/minerva-mcgonagall',
    '2026-12-30'::date,
    true
  ),
  (
    'harry_potter-122',
    'harry_potter',
    'easy',
    'Which Hogwarts house does Professor McGonagall lead when Harry arrives?',
    '["Hufflepuff","Gryffindor","Ravenclaw"]'::jsonb,
    1,
    'Harry Potter • Minerva McGonagall',
    'https://www.harrypotter.com/fact-file/characters-and-pets/minerva-mcgonagall',
    '2026-12-30'::date,
    true
  ),
  (
    'harry_potter-123',
    'harry_potter',
    'medium',
    'Which Hogwarts subject does Neville Longbottom go on to teach?',
    '["Charms","Potions","Herbology"]'::jsonb,
    2,
    'Harry Potter • Neville and Herbology',
    'https://www.harrypotter.com/features/exploring-neville-longbottoms-love-of-herbology',
    '2026-12-30'::date,
    true
  ),
  (
    'harry_potter-124',
    'harry_potter',
    'medium',
    'Which subject does Professor McGonagall teach in Harry’s first year?',
    '["Transfiguration","Ancient Runes","History of Magic"]'::jsonb,
    0,
    'Harry Potter • Minerva McGonagall',
    'https://www.harrypotter.com/fact-file/characters-and-pets/minerva-mcgonagall',
    '2026-12-30'::date,
    true
  ),
  (
    'harry_potter-125',
    'harry_potter',
    'hard',
    'What form does Luna Lovegood’s Patronus take?',
    '["A fox","A hare","An otter"]'::jsonb,
    1,
    'Harry Potter • The characters’ Patronuses',
    'https://www.harrypotter.com/features/do-you-share-your-patronus-with-a-harry-potter-character',
    '2026-12-30'::date,
    true
  ),
  (
    'harry_potter-126',
    'harry_potter',
    'hard',
    'Which breed of dog is Ron Weasley’s Patronus?',
    '["Border terrier","Cairn terrier","Jack Russell terrier"]'::jsonb,
    2,
    'Harry Potter • The characters’ Patronuses',
    'https://www.harrypotter.com/features/do-you-share-your-patronus-with-a-harry-potter-character',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'star_wars' and label = 'Star Wars' and sort_order = 150
      and icon_key = 'sabres' and color = '#FFE25C' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'star_wars-121',
    'star_wars',
    'easy',
    'Which Sith Lord trained Darth Maul?',
    '["Darth Sidious","Darth Vader","Darth Tyranus"]'::jsonb,
    0,
    'Star Wars Databank • Maul',
    'https://www.starwars.com/databank/maul',
    '2026-12-30'::date,
    true
  ),
  (
    'star_wars-122',
    'star_wars',
    'easy',
    'Who forces Lando to betray Han Solo on Cloud City?',
    '["Jabba the Hutt","Darth Vader","Darth Maul"]'::jsonb,
    1,
    'Star Wars Databank • Lando Calrissian',
    'https://www.starwars.com/databank/lando-calrissian',
    '2026-12-30'::date,
    true
  ),
  (
    'star_wars-123',
    'star_wars',
    'medium',
    'Which Jedi defeats Darth Maul on Naboo in The Phantom Menace?',
    '["Qui-Gon Jinn","Mace Windu","Obi-Wan Kenobi"]'::jsonb,
    2,
    'Star Wars Databank • Maul',
    'https://www.starwars.com/databank/maul',
    '2026-12-30'::date,
    true
  ),
  (
    'star_wars-124',
    'star_wars',
    'medium',
    'What rank does Lando hold during the Rebel attack on the second Death Star?',
    '["General","Admiral","Captain"]'::jsonb,
    0,
    'Star Wars Databank • Lando Calrissian',
    'https://www.starwars.com/databank/lando-calrissian',
    '2026-12-30'::date,
    true
  ),
  (
    'star_wars-125',
    'star_wars',
    'hard',
    'What species is Ahsoka Tano?',
    '["Twi’lek","Togruta","Zabrak"]'::jsonb,
    1,
    'Star Wars Databank • Ahsoka Tano',
    'https://www.starwars.com/databank/ahsoka-tano',
    '2026-12-30'::date,
    true
  ),
  (
    'star_wars-126',
    'star_wars',
    'hard',
    'Who finds Maul alive after his defeat on Naboo and brings him back to Dathomir?',
    '["Feral","Pre Vizsla","Savage Opress"]'::jsonb,
    2,
    'Star Wars Databank • Maul',
    'https://www.starwars.com/databank/maul',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'family_guy' and label = 'Family Guy' and sort_order = 160
      and icon_key = 'retro_tv' and color = '#54E1BD' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'family_guy-121',
    'family_guy',
    'easy',
    'In Road to Rhode Island, who volunteers to bring Stewie home from his grandparents’ house?',
    '["Brian","Peter","Chris"]'::jsonb,
    0,
    'Wikipedia • Road to Rhode Island – Episode synopsis',
    'https://en.wikipedia.org/wiki/Road_to_Rhode_Island',
    '2026-12-30'::date,
    true
  ),
  (
    'family_guy-122',
    'family_guy',
    'easy',
    'Which Griffin plays Princess Leia in Blue Harvest?',
    '["Meg","Lois","Stewie"]'::jsonb,
    1,
    'Wikipedia • Blue Harvest – Episode synopsis',
    'https://en.wikipedia.org/wiki/Blue_Harvest',
    '2026-12-30'::date,
    true
  ),
  (
    'family_guy-123',
    'family_guy',
    'medium',
    'Which Star Wars character does Peter play in Blue Harvest?',
    '["Luke Skywalker","Obi-Wan Kenobi","Han Solo"]'::jsonb,
    2,
    'Wikipedia • Blue Harvest – Episode synopsis',
    'https://en.wikipedia.org/wiki/Blue_Harvest',
    '2026-12-30'::date,
    true
  ),
  (
    'family_guy-124',
    'family_guy',
    'medium',
    'In the first episode, what kind of factory fires Peter for falling asleep?',
    '["A toy factory","A car factory","A shoe factory"]'::jsonb,
    0,
    'Wikipedia • Death Has a Shadow – Episode synopsis',
    'https://en.wikipedia.org/wiki/Death_Has_a_Shadow',
    '2026-12-30'::date,
    true
  ),
  (
    'family_guy-125',
    'family_guy',
    'hard',
    'Where is Stewie staying with his grandparents at the start of Road to Rhode Island?',
    '["San Diego","Palm Springs","Santa Monica"]'::jsonb,
    1,
    'Wikipedia • Road to Rhode Island – Episode synopsis',
    'https://en.wikipedia.org/wiki/Road_to_Rhode_Island',
    '2026-12-30'::date,
    true
  ),
  (
    'family_guy-126',
    'family_guy',
    'hard',
    'Which neighbour plays R2-D2 in Blue Harvest?',
    '["Quagmire","Joe","Cleveland"]'::jsonb,
    2,
    'Wikipedia • Blue Harvest – Episode synopsis',
    'https://en.wikipedia.org/wiki/Blue_Harvest',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'game_of_thrones' and label = 'Game of Thrones' and sort_order = 110
      and icon_key = 'dragon' and color = '#9B1C1C' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'game_of_thrones-121',
    'game_of_thrones',
    'easy',
    'Who holds back the wights while Bran and Meera escape the cave?',
    '["Hodor","Samwell","Theon"]'::jsonb,
    0,
    'Wikipedia • Game of Thrones – The Door, episode synopsis',
    'https://en.wikipedia.org/wiki/The_Door_%28Game_of_Thrones%29',
    '2026-12-30'::date,
    true
  ),
  (
    'game_of_thrones-122',
    'game_of_thrones',
    'easy',
    'Which member of the Night’s Watch leads the rescue mission at Hardhome?',
    '["Samwell Tarly","Jon Snow","Alliser Thorne"]'::jsonb,
    1,
    'Wikipedia • Game of Thrones – Hardhome, episode synopsis',
    'https://en.wikipedia.org/wiki/Hardhome',
    '2026-12-30'::date,
    true
  ),
  (
    'game_of_thrones-123',
    'game_of_thrones',
    'medium',
    'Who leads the attack on King’s Landing at the Battle of the Blackwater?',
    '["Robb Stark","Renly Baratheon","Stannis Baratheon"]'::jsonb,
    2,
    'Wikipedia • Game of Thrones – Blackwater, episode synopsis',
    'https://en.wikipedia.org/wiki/Blackwater_%28Game_of_Thrones%29',
    '2026-12-30'::date,
    true
  ),
  (
    'game_of_thrones-124',
    'game_of_thrones',
    'medium',
    'Which of the Stark direwolves dies defending Bran in the cave of the Three-Eyed Raven?',
    '["Summer","Ghost","Grey Wind"]'::jsonb,
    0,
    'Wikipedia • Game of Thrones – The Door, episode synopsis',
    'https://en.wikipedia.org/wiki/The_Door_%28Game_of_Thrones%29',
    '2026-12-30'::date,
    true
  ),
  (
    'game_of_thrones-125',
    'game_of_thrones',
    'hard',
    'Who saves Tyrion from Ser Mandon Moore at the Battle of the Blackwater?',
    '["Lancel Lannister","Podrick Payne","Bronn"]'::jsonb,
    1,
    'Wikipedia • Game of Thrones – Blackwater, episode synopsis',
    'https://en.wikipedia.org/wiki/Blackwater_%28Game_of_Thrones%29',
    '2026-12-30'::date,
    true
  ),
  (
    'game_of_thrones-126',
    'game_of_thrones',
    'hard',
    'Who repeatedly shouts the command that gives Hodor his name?',
    '["Osha","Arya Stark","Meera Reed"]'::jsonb,
    2,
    'Wikipedia • Game of Thrones – The Door, episode synopsis',
    'https://en.wikipedia.org/wiki/The_Door_%28Game_of_Thrones%29',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;

-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  if not exists (
    select 1 from public.question_categories
    where id = 'marvel_cinematic_universe' and label = 'Marvel Cinematic Universe' and sort_order = 140
      and icon_key = 'shield' and color = '#ED1D24' and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
  (
    'marvel_cinematic_universe-121',
    'marvel_cinematic_universe',
    'easy',
    'Which fellow Avenger does Thor fight in the Grandmaster’s arena in Thor: Ragnarok?',
    '["Hulk","Hawkeye","Iron Man"]'::jsonb,
    0,
    'Wikipedia • Thor: Ragnarok – Film cast and story',
    'https://en.wikipedia.org/wiki/Thor:_Ragnarok',
    '2026-12-30'::date,
    true
  ),
  (
    'marvel_cinematic_universe-122',
    'marvel_cinematic_universe',
    'easy',
    'Who takes up the mantle of Black Panther in Wakanda Forever?',
    '["Okoye","Shuri","Nakia"]'::jsonb,
    1,
    'Wikipedia • Black Panther: Wakanda Forever – Film cast and story',
    'https://en.wikipedia.org/wiki/Black_Panther:_Wakanda_Forever',
    '2026-12-30'::date,
    true
  ),
  (
    'marvel_cinematic_universe-123',
    'marvel_cinematic_universe',
    'medium',
    'Who directed Thor: Ragnarok?',
    '["James Gunn","Jon Favreau","Taika Waititi"]'::jsonb,
    2,
    'Wikipedia • Thor: Ragnarok – Film cast and story',
    'https://en.wikipedia.org/wiki/Thor:_Ragnarok',
    '2026-12-30'::date,
    true
  ),
  (
    'marvel_cinematic_universe-124',
    'marvel_cinematic_universe',
    'medium',
    'Which golden warrior attacks the Guardians at the start of Guardians of the Galaxy Vol. 3?',
    '["Adam Warlock","The Collector","Ronan the Accuser"]'::jsonb,
    0,
    'Wikipedia • Guardians of the Galaxy Vol. 3 – Film cast and story',
    'https://en.wikipedia.org/wiki/Guardians_of_the_Galaxy_Vol._3',
    '2026-12-30'::date,
    true
  ),
  (
    'marvel_cinematic_universe-125',
    'marvel_cinematic_universe',
    'hard',
    'Which actor plays the golden warrior in Guardians of the Galaxy Vol. 3?',
    '["Tom Holland","Will Poulter","Kit Harington"]'::jsonb,
    1,
    'Wikipedia • Guardians of the Galaxy Vol. 3 – Film cast and story',
    'https://en.wikipedia.org/wiki/Guardians_of_the_Galaxy_Vol._3',
    '2026-12-30'::date,
    true
  ),
  (
    'marvel_cinematic_universe-126',
    'marvel_cinematic_universe',
    'hard',
    'Which actor plays the Grandmaster in Thor: Ragnarok?',
    '["Benicio del Toro","Kurt Russell","Jeff Goldblum"]'::jsonb,
    2,
    'Wikipedia • Thor: Ragnarok – Film cast and story',
    'https://en.wikipedia.org/wiki/Thor:_Ragnarok',
    '2026-12-30'::date,
    true
  )
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;
