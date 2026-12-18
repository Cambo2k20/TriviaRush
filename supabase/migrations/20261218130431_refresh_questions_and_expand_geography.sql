-- Fresh installations run the migrations before seed.sql. On an existing
-- installation change only the five reviewed cards and add 25 Geography cards.
-- All 30 changes and the legacy snapshots succeed or roll back together.
do $refresh$
declare
  item record;
  prior public.trivia_questions%rowtype;
  snapshot jsonb;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  for item in
    with reviewed (question_key, category_id, difficulty, prompt, answers, idx, credit, url, checked) as (values
      ('entertainment-065', 'entertainment', 'medium', 'Which film won the Oscar for Best Adapted Screenplay in 2020?', '["Jojo Rabbit","Little Women","Joker"]'::jsonb, 0, 'The Guardian – Taika Waititi’s adapted screenplay Oscar', 'https://www.theguardian.com/film/2020/feb/10/taika-waititi-best-adapted-screenplay-oscar-jojo-rabbit', '2026-12-18'::date),
      ('geography-087', 'geography', 'hard', 'The island of Socotra belongs to which country?', '["Oman","Yemen","Somalia"]'::jsonb, 1, 'NASA Earth Observatory – Socotra, Yemen', 'https://science.nasa.gov/earth/earth-observatory/socotra-yemen-9090/', '2026-12-18'::date),
      ('geography-101', 'geography', 'easy', 'In which city does the Rialto Bridge cross the Grand Canal?', '["Amsterdam","Bruges","Venice"]'::jsonb, 2, 'Italia.it – Rialto Bridge', 'https://www.italia.it/en/veneto/venice/rialto-bridge', '2026-12-18'::date),
      ('geography-102', 'geography', 'easy', 'Which river carved the Grand Canyon?', '["Colorado River","Columbia River","Rio Grande"]'::jsonb, 0, 'US National Park Service – Geology of Grand Canyon', 'https://www.nps.gov/grca/learn/nature/grca-geology.htm', '2026-12-18'::date),
      ('geography-103', 'geography', 'easy', 'Which South African city sits at the foot of Table Mountain?', '["Durban","Cape Town","Johannesburg"]'::jsonb, 1, 'NASA Earth Observatory – Cape Town, South Africa', 'https://science.nasa.gov/earth/earth-observatory/cape-town-south-africa-4665/', '2026-12-18'::date),
      ('geography-104', 'geography', 'easy', 'What is the geographical term for a group of islands?', '["Peninsula","Isthmus","Archipelago"]'::jsonb, 2, 'NOAA Ocean Service – What is an archipelago?', 'https://oceanservice.noaa.gov/facts/archipelago.html', '2026-12-18'::date),
      ('geography-105', 'geography', 'easy', 'On which continent are the plains of the Serengeti?', '["Africa","Asia","South America"]'::jsonb, 0, 'NASA Earth Observatory – Circling the Serengeti', 'https://science.nasa.gov/earth/earth-observatory/circling-the-serengeti-145568/', '2026-12-18'::date),
      ('geography-106', 'geography', 'easy', 'Which part of a map explains what its symbols mean?', '["Scale","Key","Compass rose"]'::jsonb, 1, 'Ordnance Survey – Map symbols', 'https://www.ordnancesurvey.co.uk/mapzone/map-skills/map-symbols', '2026-12-18'::date),
      ('geography-107', 'geography', 'easy', 'Which country is home to the Taj Mahal?', '["Pakistan","Bangladesh","India"]'::jsonb, 2, 'NASA Earth Observatory – Smog Yellows Taj Mahal', 'https://science.nasa.gov/earth/earth-observatory/smog-yellows-taj-mahal-7690/', '2026-12-18'::date),
      ('geography-108', 'geography', 'easy', 'What do you call a stream that flows into a larger river?', '["Tributary","Meander","Delta"]'::jsonb, 0, 'California Watershed Assessment Manual – Glossary', 'https://www.epa.gov/system/files/documents/2022-02/caliwam.pdf', '2026-12-18'::date),
      ('geography-109', 'geography', 'easy', 'Which mountain range forms a natural border between France and Spain?', '["Alps","Pyrenees","Carpathians"]'::jsonb, 1, 'European Space Agency – Cloud-free France', 'https://www.esa.int/articles/about-us/directorates/earth-observation-programmes/earth-from-space-cloud-free-france', '2026-12-18'::date),
      ('geography-110', 'geography', 'easy', 'In which ocean are the Galápagos Islands?', '["Atlantic Ocean","Indian Ocean","Pacific Ocean"]'::jsonb, 2, 'NASA Earth Observatory – Galapagos Islands', 'https://science.nasa.gov/earth/earth-observatory/galapagos-islands-2324/', '2026-12-18'::date),
      ('geography-111', 'geography', 'medium', 'On a topographic map, what do closely spaced contour lines indicate?', '["A steep slope","A gentle slope","A flat plain"]'::jsonb, 0, 'Ordnance Survey – Relief and contours', 'https://www.ordnancesurvey.co.uk/mapzone/assets/doc/map-skills/Relief-and-Contours-en.pdf', '2026-12-18'::date),
      ('geography-112', 'geography', 'medium', 'Which river plunges over Victoria Falls?', '["Limpopo","Zambezi","Congo"]'::jsonb, 1, 'NASA Earth Observatory – Victoria Falls, Zambezi River', 'https://science.nasa.gov/earth/earth-observatory/victoria-falls-zambezi-river-3813/', '2026-12-18'::date),
      ('geography-113', 'geography', 'medium', 'In which modern country are the ruins of ancient Carthage?', '["Libya","Algeria","Tunisia"]'::jsonb, 2, 'NASA Earth Observatory – Carthage, Tunisia', 'https://science.nasa.gov/earth/earth-observatory/carthage-tunisia-45211/', '2026-12-18'::date),
      ('geography-114', 'geography', 'medium', 'What is a steep-sided inlet formed when the sea floods a valley carved by a glacier?', '["Fjord","Lagoon","Atoll"]'::jsonb, 0, 'US National Park Service – U-Shaped Valleys, Fjords and Hanging Valleys', 'https://www.nps.gov/articles/ushapedvalleysfjordshangingvalleys.htm', '2026-12-18'::date),
      ('geography-115', 'geography', 'medium', 'Which Greek island is home to the Palace of Knossos?', '["Rhodes","Crete","Corfu"]'::jsonb, 1, 'Greek National Tourism Organisation – The Palace of Knossos', 'https://www.visitgreece.gr/en/experiences/culture/archaeological-sites-monuments/the-palace-of-knossos', '2026-12-18'::date),
      ('geography-116', 'geography', 'medium', 'Which canal connects the Mediterranean Sea to the Red Sea?', '["Corinth Canal","Kiel Canal","Suez Canal"]'::jsonb, 2, 'NASA Earth Observatory – Ship Traffic on the Suez Canal, Egypt', 'https://science.nasa.gov/earth/earth-observatory/ship-traffic-on-the-suez-canal-egypt-6794/', '2026-12-18'::date),
      ('geography-117', 'geography', 'medium', 'Which island is shared by Brunei, Indonesia and Malaysia?', '["Borneo","Sumatra","New Guinea"]'::jsonb, 0, 'European Space Agency – South Kalimantan, Borneo', 'https://www.esa.int/media/south-kalimantan-borneo-en-375572', '2026-12-18'::date),
      ('geography-118', 'geography', 'medium', 'Which two countries share the region of Patagonia?', '["Peru and Bolivia","Argentina and Chile","Brazil and Uruguay"]'::jsonb, 1, 'European Space Agency – Patagonia', 'https://www.esa.int/media/patagonia', '2026-12-18'::date),
      ('geography-119', 'geography', 'medium', 'Which sea lies at the western end of New Zealand’s Cook Strait?', '["Coral Sea","Arafura Sea","Tasman Sea"]'::jsonb, 2, 'European Space Agency – New Zealand’s wind tunnel', 'https://www.esa.int/Applications/Observing_the_Earth/Earth_from_Space_New_Zealand_s_wind_tunnel', '2026-12-18'::date),
      ('geography-120', 'geography', 'medium', 'In which Australian state or territory is Uluru?', '["Northern Territory","South Australia","Western Australia"]'::jsonb, 0, 'Tourism Australia – Guide to Uluru and Kata Tjuta', 'https://www.australia.com/en/places/alice-springs-and-surrounds/guide-to-uluru-and-kata-tjuta.html', '2026-12-18'::date),
      ('geography-121', 'geography', 'hard', 'In which country are the Ennedi Mountains?', '["Niger","Chad","Mali"]'::jsonb, 1, 'NASA Earth Observatory – Dust Storm in Chad', 'https://science.nasa.gov/earth/earth-observatory/dust-storm-in-chad-13276/', '2026-12-18'::date),
      ('geography-122', 'geography', 'hard', 'Which strait connects the Red Sea to the Gulf of Aden?', '["Strait of Hormuz","Strait of Tiran","Bab el-Mandeb Strait"]'::jsonb, 2, 'US Energy Information Administration – The Bab el-Mandeb Strait', 'https://www.eia.gov/todayinEnergy/detail.php?id=41073', '2026-12-18'::date),
      ('geography-123', 'geography', 'hard', 'Which strait separates the island of Newfoundland from Labrador?', '["Strait of Belle Isle","Cabot Strait","Hudson Strait"]'::jsonb, 0, 'Government of Canada – Newfoundland and Labrador marine regions', 'https://www.canada.ca/en/environment-climate-change/services/migratory-bird-conservation/regions-strategies/description-region-8/newfoundland-labrador-marine-units.html', '2026-12-18'::date),
      ('geography-124', 'geography', 'hard', 'Which dry wind carries Saharan dust towards the Gulf of Guinea?', '["Sirocco","Harmattan","Mistral"]'::jsonb, 1, 'NASA Earth Observatory – Choking on Saharan Dust', 'https://science.nasa.gov/earth/earth-observatory/choking-on-saharan-dust-144970/', '2026-12-18'::date),
      ('geography-125', 'geography', 'hard', 'What is a winding ridge of sand and gravel left by a meltwater stream beneath a glacier?', '["Drumlin","Moraine","Esker"]'::jsonb, 2, 'US National Park Service – Outwash Plains and Eskers', 'https://www.nps.gov/articles/outwashplainsandeskers.htm', '2026-12-18'::date),
      ('hp_041', 'harry_potter', 'medium', 'Which subject does Professor Flitwick teach at Hogwarts?', '["Divination","Charms","Transfiguration"]'::jsonb, 1, 'Official Harry Potter Encyclopedia – Filius Flitwick', 'https://www.harrypotter.com/fact-file/characters-and-pets/filius-flitwick', '2026-12-18'::date),
      ('hp_042', 'harry_potter', 'medium', 'Which Hogsmeade shop has a secret passage to Hogwarts in its cellar?', '["Zonko’s","Dervish and Banges","Honeydukes"]'::jsonb, 2, 'Official Harry Potter Encyclopedia – Honeydukes', 'https://www.harrypotter.com/fact-file/locations/honeydukes', '2026-12-18'::date),
      ('science-078', 'science', 'medium', 'Which instrument measures the humidity of the air?', '["Anemometer","Barometer","Hygrometer"]'::jsonb, 2, 'US National Weather Service – Hygrometer', 'https://forecast.weather.gov/glossary.php?word=HYGROMETER', '2026-12-18'::date)
    ), originals (question_key, old_prompt, old_answers, old_credit, old_url, old_date) as (values
      ('entertainment-065', 'On which fictional continent is King''s Landing located?', '["Westeros","Essos","Númenor"]'::jsonb, 'British Film Institute', 'https://www.bfi.org.uk/', '2026-07-17'::date),
      ('geography-087', 'The lowest exposed land point is found beside which body of water?', '["Caspian Sea","Dead Sea","Lake Assal"]'::jsonb, 'United Nations Data', 'https://data.un.org/', '2026-07-17'::date),
      ('hp_041', 'Which creature''s feather is the core of both Harry and Voldemort''s wands?', '["Buckbeak the hippogriff","Fawkes the phoenix","Hedwig the owl"]'::jsonb, 'Wizarding World', 'https://www.wizardingworld.com', '2026-07-17'::date),
      ('hp_042', 'Which member of the Order of the Phoenix is Harry Potter’s godfather?', '["Remus Lupin","Alastor Moody","Sirius Black"]'::jsonb, 'Wizarding World', 'https://www.wizardingworld.com', '2026-07-17'::date),
      ('science-078', 'Which is Earth''s largest ocean?', '["Atlantic Ocean","Indian Ocean","Pacific Ocean"]'::jsonb, 'NOAA Ocean Service', 'https://oceanservice.noaa.gov/facts/', '2026-07-17'::date)
    )
    select * from reviewed left join originals using (question_key)
    order by old_prompt is null, question_key
  loop
    select q.* into prior from public.trivia_questions q
    where q.question_key = item.question_key for update;

    if not found then
      if item.old_prompt is not null then
        raise exception 'Missing original card %', item.question_key;
      end if;
      insert into public.trivia_questions (
        question_key, category_id, difficulty, question_text, answers, correct_index,
        source_name, source_url, verified_at, is_active
      ) values (
        item.question_key, item.category_id, item.difficulty, item.prompt, item.answers,
        item.idx, item.credit, item.url, item.checked, true
      );
      continue;
    end if;

    -- The five replacements retain the same category, tier and answer slot.
    -- A replay can only skip an exact match, including the source and date.
    if (prior.category_id, prior.difficulty, prior.correct_index, prior.is_active)
        is distinct from (item.category_id, item.difficulty, item.idx, true) then
      raise exception 'Card % has a conflicting category, tier, answer slot or status', item.question_key;
    end if;
    if (prior.question_text, prior.answers, prior.source_name, prior.source_url, prior.verified_at)
        is not distinct from (item.prompt, item.answers, item.credit, item.url, item.checked) then
      continue;
    end if;
    if item.old_prompt is null or
       (prior.question_text, prior.answers, prior.source_name, prior.source_url, prior.verified_at)
       is distinct from (item.old_prompt, item.old_answers, item.old_credit, item.old_url, item.old_date) then
      raise exception 'Card % differs from the reviewed version', item.question_key;
    end if;

    -- Pre-shuffle games still fall back to the bank. Freeze exactly what they
    -- dealt. Never overwrite a game's own shuffled choices or change its score.
    snapshot := jsonb_build_object('prompt', prior.question_text, 'options', prior.answers,
      'answer', prior.answers ->> prior.correct_index);
    update public.game_run_questions set card = snapshot where question_id = prior.id and card is null;
    update public.duel_match_questions set card = snapshot where question_id = prior.id and card is null;
    update public.trivia_questions set question_text = item.prompt, answers = item.answers,
      source_name = item.credit, source_url = item.url, verified_at = item.checked, updated_at = statement_timestamp()
    where id = prior.id;
  end loop;
end;
$refresh$;
