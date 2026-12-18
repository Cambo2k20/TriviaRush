-- Add only the 25 approved Mythology cards. A clean reset loads them from seed.sql.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories where id = 'mythology') then
    if not exists (select 1 from public.question_categories) then return; end if;
    raise exception 'Missing Mythology category';
  end if;

  for card in select * from (values
    ('mythology-101', 'mythology', 'easy', 'What did King Midas turn things into with a touch?', '["Silver","Gold","Bronze"]'::jsonb, 1, 'World History Encyclopedia – Midas', 'https://www.worldhistory.org/midas/', '2026-12-18'::date, true),
    ('mythology-102', 'mythology', 'easy', 'In Scottish folklore, what animal does a kelpie often look like?', '["A stag","A hound","A horse"]'::jsonb, 2, 'Historic Environment Scotland – Supernatural Creatures in Scottish Folklore', 'https://blog.historicenvironment.scot/2018/10/supernatural-creatures-scottish-folklore/', '2026-12-18'::date, true),
    ('mythology-103', 'mythology', 'easy', 'Who flew too close to the sun on wings his father made?', '["Icarus","Perseus","Phaethon"]'::jsonb, 0, 'World History Encyclopedia – Daedalus', 'https://www.worldhistory.org/Daedalus/', '2026-12-18'::date, true),
    ('mythology-104', 'mythology', 'easy', 'Which animal''s head does the Hindu god Ganesha have?', '["A lion","An elephant","A monkey"]'::jsonb, 1, 'The Metropolitan Museum of Art – Ganesha', 'https://www.metmuseum.org/art/collection/search/37397', '2026-12-18'::date, true),
    ('mythology-105', 'mythology', 'easy', 'What did Sisyphus have to push up a hill again and again?', '["A chariot","A barrel","A boulder"]'::jsonb, 2, 'World History Encyclopedia – Sisyphus', 'https://www.worldhistory.org/sisyphus/', '2026-12-18'::date, true),
    ('mythology-106', 'mythology', 'easy', 'Which mythical bird is reborn from its own ashes?', '["The phoenix","The roc","The thunderbird"]'::jsonb, 0, 'Getty – What Did People Believe about Animals in the Middle Ages?', 'https://www.getty.edu/news/what-did-people-believe-about-animals-in-the-middle-ages/', '2026-12-18'::date, true),
    ('mythology-107', 'mythology', 'easy', 'In Greek myth, who fell in love with his own reflection in a pool?', '["Adonis","Narcissus","Hyacinthus"]'::jsonb, 1, 'The National Gallery – Echo and Narcissus', 'https://www.nationalgallery.org.uk/paintings/glossary/echo-and-narcissus', '2026-12-18'::date, true),
    ('mythology-108', 'mythology', 'easy', 'In Orkney folklore, what does a selkie slip out of to become human?', '["An otter skin","A wolf skin","A seal skin"]'::jsonb, 2, 'Historic Environment Scotland – Orkney''s folklore', 'https://blog.historicenvironment.scot/2024/09/orkney-folktales-the-outrun/', '2026-12-18'::date, true),
    ('mythology-109', 'mythology', 'easy', 'What kind of birds are Odin''s companions Huginn and Muninn?', '["Ravens","Hawks","Owls"]'::jsonb, 0, 'World History Encyclopedia – Norse-Viking Symbols and Meanings', 'https://www.worldhistory.org/article/1309/norse-viking-symbols--meanings/', '2026-12-18'::date, true),
    ('mythology-110', 'mythology', 'easy', 'Which creature is the West African trickster Anansi usually shown as?', '["A hare","A spider","A tortoise"]'::jsonb, 1, 'Bowling Green State University – Ananse', 'https://libguides.bgsu.edu/fairytales/ananse', '2026-12-18'::date, true),
    ('mythology-111', 'mythology', 'medium', 'In the Odyssey, what did the crew use to block out the Sirens'' song?', '["Wool","Clay","Wax"]'::jsonb, 2, 'Homer – The Odyssey, Book 12, translated by Samuel Butler (MIT)', 'https://classics.mit.edu/Homer/odyssey.12.xii.html', '2026-12-18'::date, true),
    ('mythology-112', 'mythology', 'medium', 'Which Roman god has two faces looking in opposite directions?', '["Janus","Saturn","Vulcan"]'::jsonb, 0, 'World History Encyclopedia – Visual Guide to Ancient Roman Gods and Heroes, Janus', 'https://www.worldhistory.org/collection/94/visual-guide-to-ancient-roman-gods--heroes/22/', '2026-12-18'::date, true),
    ('mythology-113', 'mythology', 'medium', 'In Irish legend, which fish gives young Fionn his wisdom?', '["A trout","A salmon","A pike"]'::jsonb, 1, 'Ask About Ireland – The Salmon of Knowledge', 'https://www.askaboutireland.ie/reading-room/history-heritage/folklore-of-ireland/folklore-in-ireland/traditional-storytelling/fionn-and-the-fianna/the-salmon-of-knowledge/index.xml', '2026-12-18'::date, true),
    ('mythology-114', 'mythology', 'medium', 'What does Orpheus do wrong as he leads Eurydice out of the underworld?', '["He says her name","He takes her hand","He looks back"]'::jsonb, 2, 'World History Encyclopedia – Orpheus', 'https://www.worldhistory.org/Orpheus/', '2026-12-18'::date, true),
    ('mythology-115', 'mythology', 'medium', 'In Japanese myth, where does Amaterasu hide, leaving the world in darkness?', '["In a cave","In a well","In a hollow tree"]'::jsonb, 0, 'World History Encyclopedia – Amaterasu', 'https://www.worldhistory.org/Amaterasu/', '2026-12-18'::date, true),
    ('mythology-116', 'mythology', 'medium', 'In the Prose Edda, which fruit does Idunn guard to keep the Norse gods young?', '["Pears","Apples","Plums"]'::jsonb, 1, 'World History Encyclopedia – Idunn', 'https://www.worldhistory.org/Idunn/', '2026-12-18'::date, true),
    ('mythology-117', 'mythology', 'medium', 'In Chinese legend, where does Chang''e flee after taking the elixir of immortality?', '["The Sun","The North Star","The Moon"]'::jsonb, 2, 'The Metropolitan Museum of Art – Mirror with moon goddess and rabbit', 'https://www.metmuseum.org/art/collection/search/61405', '2026-12-18'::date, true),
    ('mythology-118', 'mythology', 'medium', 'What animals pull Freyja''s chariot in Norse mythology?', '["Cats","Goats","Wolves"]'::jsonb, 0, 'World History Encyclopedia – Freyja', 'https://www.worldhistory.org/Freyja/', '2026-12-18'::date, true),
    ('mythology-119', 'mythology', 'medium', 'What does the name of the Aztec god Quetzalcoatl mean?', '["Smoking Mirror","Feathered Serpent","Turquoise Lord"]'::jsonb, 1, 'World History Encyclopedia – Quetzalcóatl', 'https://www.worldhistory.org/Quetzalcoatl/', '2026-12-18'::date, true),
    ('mythology-120', 'mythology', 'medium', 'In Māori legend, why did Māui and his brothers snare the sun?', '["To end a drought","To keep winter away","To make days longer"]'::jsonb, 2, 'Te Ara – The Encyclopedia of New Zealand, Snaring the Sun', 'https://teara.govt.nz/en/1966/maui-legends-of/page-3', '2026-12-18'::date, true),
    ('mythology-121', 'mythology', 'hard', 'In Egyptian myth, which drink does Ra have dyed red to trick Sekhmet?', '["Beer","Wine","Milk"]'::jsonb, 0, 'World History Encyclopedia – Beer in Ancient Egypt', 'https://www.worldhistory.org/article/1033/beer-in-ancient-egypt/', '2026-12-18'::date, true),
    ('mythology-122', 'mythology', 'hard', 'In Welsh legend, what was the woman Blodeuwedd made from?', '["Sea foam","Flowers","Snow"]'::jsonb, 1, 'National Library of Wales – The White Book of Rhydderch', 'https://www.library.wales/discover-learn/education/learning-resources/the-white-book-of-rhydderch', '2026-12-18'::date, true),
    ('mythology-123', 'mythology', 'hard', 'In the Epic of Gilgamesh, which creature takes the plant that restores youth?', '["A raven","A scorpion","A snake"]'::jsonb, 2, 'Yale-New Haven Teachers Institute – Teaching the Epic of Gilgamesh', 'https://teachersinstitute.yale.edu/curriculum/units/2007/2/07.02.01/4', '2026-12-18'::date, true),
    ('mythology-124', 'mythology', 'hard', 'Which crop are humans made from in the Maya creation story of the Popol Vuh?', '["Maize","Squash","Beans"]'::jsonb, 0, 'Smithsonian National Museum of the American Indian – Creation Story of the Maya', 'https://maya.nmai.si.edu/the-maya/creation-story-maya', '2026-12-18'::date, true),
    ('mythology-125', 'mythology', 'hard', 'In Egyptian myth, what does Khnum use to shape human beings?', '["A weaver''s loom","A potter''s wheel","A blacksmith''s forge"]'::jsonb, 1, 'Getty Research Institute – Khnum', 'https://www.getty.edu/cona/CONAIconographyRecord.aspx?iconid=901001638', '2026-12-18'::date, true)
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key;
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
