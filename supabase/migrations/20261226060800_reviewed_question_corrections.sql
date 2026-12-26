-- R5e. Guard question identity and preserve all dealt snapshots.
do $refresh$
declare
  change record;
  before_row jsonb;
  proposed jsonb;
  current_row jsonb;
  positions integer[];
begin
  if not exists (select 1 from public.trivia_questions) then
    return;
  end if;
  for change in select * from (values
    ('science-058', '["science-058","science","medium","Approximately how many particles are in one mole?",["6.022 × 10^23","9.81 × 10^2","3.00 × 10^8"],0,"Royal Society of Chemistry Periodic Table","https://www.rsc.org/periodic-table","2026-07-17",true]', '["science-058","science","medium","In scientific notation, what is the exponent of Avogadro’s number?",["23","21","25"],0,"BIPM – SI Brochure, Appendix 2, definition of the mole, section 2","https://www.bipm.org/documents/20126/41489679/SI-App2-mole.pdf#page=1","2026-12-26",true]'),
    ('science-085', '["science-085","science","hard","Which type of cell division produces gametes?",["Meiosis","Mitosis","Binary fission"],0,"National Human Genome Research Institute","https://www.genome.gov/human-genome-project","2026-07-17",true]', '["science-085","science","hard","Which type of cell division halves the chromosome count as human gametes form?",["Meiosis","Mitosis","Binary fission"],0,"National Human Genome Research Institute – Meiosis","https://www.genome.gov/genetics-glossary/Meiosis","2026-12-26",true]'),
    ('history-064', '["history-064","history","medium","Which international organisation was created after the First World War?",["United Nations","League of Nations","Council of Europe"],1,"The National Archives","https://www.nationalarchives.gov.uk/education/","2026-07-17",true]', '["history-064","history","medium","Which organisation’s founding covenant was part of the Treaty of Versailles?",["United Nations","League of Nations","Council of Europe"],1,"United Nations Office at Geneva – The Covenant of the League of Nations","https://www.ungeneva.org/en/about/league-of-nations/covenant","2026-12-26",true]'),
    ('geography-020', '["geography-020","geography","easy","What is the federal city and capital of Switzerland?",["Bern","Zurich","Geneva"],0,"United Nations Data","https://data.un.org/","2026-07-17",true]', '["geography-020","geography","easy","Which Swiss city is the seat of the federal government?",["Bern","Zurich","Geneva"],0,"Swiss Federal Department of Foreign Affairs – Political system, federal city","https://www.aboutswitzerland.eda.admin.ch/en/political-system","2026-12-26",true]'),
    ('entertainment-080', '["entertainment-080","entertainment","medium","A common blues progression spans how many bars?",["Twelve","Eight","Ten"],0,"Library of Congress","https://www.loc.gov/","2026-07-17",true]', '["entertainment-080","entertainment","medium","How many bars are in the most common blues form?",["Twelve","Eight","Ten"],0,"PBS – The Blues Classroom, 12-Bar Blues","https://www.pbs.org/theblues/classroom/essays12bar.html","2026-12-26",true]'),
    ('entertainment-122', '["entertainment-122","entertainment","medium","Which musician recorded the jazz album Kind of Blue?",["John Coltrane","Thelonious Monk","Miles Davis"],2,"Library of Congress","https://www.loc.gov/","2026-07-17",true]', '["entertainment-122","entertainment","medium","Who led the recording sessions for the 1959 jazz album Kind of Blue?",["John Coltrane","Thelonious Monk","Miles Davis"],2,"Miles Davis Official Site – 60 Years Ago, Miles Davis Completes Kind of Blue","https://milesdavis.com/news/60-years-ago-miles-davis-completes-kind-of-blue/","2026-12-26",true]'),
    ('sport-025', '["sport-025","sport","easy","How many runs are scored when a cricket ball clears the boundary without bouncing?",["Four","Six","Five"],1,"International Olympic Committee","https://olympics.com/ioc/olympic-symbol","2026-07-17",true]', '["sport-025","sport","easy","In cricket, how many runs for a shot off the bat that first lands beyond the boundary?",["Four","Six","Five"],1,"Marylebone Cricket Club – Laws of Cricket, Law 19.7.1, runs from boundaries","https://www.lords.org/getmedia/a4ef9f77-2a25-4f5b-a286-4601f08e6334/Laws-of-Cricket-2017-Code-4th-Edition-%282026%29_5.pdf#page=32","2026-12-26",true]'),
    ('technology-082', '["technology-082","technology","hard","Which sequence begins a standard TCP three-way handshake?",["ACK, FIN, RST","GET, POST, PUT","SYN, SYN-ACK, ACK"],2,"Internet Engineering Task Force","https://www.ietf.org/standards/","2026-07-17",true]', '["technology-082","technology","hard","Which flags mark step two of a basic TCP handshake?",["FIN and ACK","RST and ACK","SYN and ACK"],2,"IETF RFC 9293 – TCP, section 3.5, Figure 6","https://www.rfc-editor.org/rfc/rfc9293.html#section-3.5","2026-12-26",true]'),
    ('gaming-054', '["gaming-054","gaming","medium","In which year did the original Xbox launch?",["1998","2002","2001"],2,"Xbox","https://www.xbox.com/en-GB/","2026-07-17",true]', '["gaming-054","gaming","medium","In which year did the original Xbox launch in North America?",["1998","2002","2001"],2,"Microsoft – Xbox Erupts on the Scene, North American launch","https://news.microsoft.com/source/2001/11/15/xbox-erupts-on-the-scene/","2026-12-26",true]'),
    ('art_literature-022', '["art_literature-022","art_literature","easy","A traditional Japanese haiku is arranged in how many lines?",["Three","Four","Five"],0,"British Library","https://www.bl.uk/","2026-07-17",true]', '["art_literature-022","art_literature","easy","How many lines does a haiku in English typically have?",["Three","Four","Five"],0,"The Haiku Foundation – New to Haiku for Beginners","https://thehaikufoundation.org/new-to-haiku-for-beginners/","2026-12-26",true]'),
    ('art_literature-033', '["art_literature-033","art_literature","medium","Who painted The Kiss completed in 1907–08?",["Egon Schiele","Gustav Klimt","Edvard Munch"],1,"The Metropolitan Museum of Art Collection","https://www.metmuseum.org/art/collection","2026-07-17",true]', '["art_literature-033","art_literature","medium","Who painted The Kiss in Vienna’s Belvedere collection?",["Egon Schiele","Gustav Klimt","Edvard Munch"],1,"Belvedere, Vienna – The Kiss (Lovers), permanent collection","https://www.belvedere.at/sites/default/files/2025-11/PM_WienerModerne_EN.pdf#page=8","2026-12-26",true]'),
    ('hp_039', '["hp_039","harry_potter","medium","What are the three Deathly Hallows?",["The Time-Turner, the Pensieve, and the Mirror of Erised","The Sorting Hat, the Sword of Gryffindor, and the Marauder''s Map","The Elder Wand, the Resurrection Stone, and the Invisibility Cloak"],2,"Wizarding World","https://www.wizardingworld.com","2026-07-17",true]', '["hp_039","harry_potter","medium","Which object is a Deathly Hallow?",["The Sorting Hat","The Time-Turner","The Elder Wand"],2,"Official Harry Potter Encyclopedia – The Deathly Hallows","https://www.harrypotter.com/fact-file/objects/the-deathly-hallows","2026-12-26",true]'),
    ('mcu_041', '["mcu_041","marvel_cinematic_universe","medium","What is the name of James Rhodes'' superhero alias?",["Iron Patriot","Falcon","War Machine"],2,"Marvel","https://www.marvel.com","2026-07-17",true]', '["mcu_041","marvel_cinematic_universe","medium","Which suit does James Rhodes wear in the final battle of Iron Man 2?",["Iron Patriot","Falcon","War Machine"],2,"Disney D23 – MCU costume evolutions, War Machine and Iron Patriot","https://d23.com/10-favorite-costume-evolutions-from-more-than-10-years-of-the-marvel-cinematic-universe/","2026-12-26",true]'),
    ('mcu_048', '["mcu_048","marvel_cinematic_universe","medium","What is unique about the planet belonging to Ego, the Guardians'' adoptive father figure?",["It is made from Ego himself","It orbits two suns","It is entirely underwater"],0,"Marvel","https://www.marvel.com","2026-07-17",true]', '["mcu_048","marvel_cinematic_universe","medium","In Guardians of the Galaxy Vol. 2, how did Ego acquire his planet?",["He created it","He conquered it","He inherited it"],0,"TIME – Guardians of the Galaxy Vol. 2, Ego and his world","https://time.com/4754483/guardians-of-the-galaxy-vol-2/","2026-12-26",true]'),
    ('history-120', '["history-120","history","medium","Which Istanbul landmark was rebuilt under Emperor Justinian I and turned into a mosque after the Ottoman conquest of 1453?",["The Blue Mosque","Hagia Sophia","Topkapı Palace"],1,"www.metmuseum.org (adapted from The Trivia API, CC BY-NC 4.0)","https://www.metmuseum.org/exhibitions/listings/2012/byzantium-and-islam/blog/where-in-the-world/posts/hagia-sophia","2026-12-06",true]', '["history-120","history","medium","Which Istanbul landmark was rebuilt under Justinian I?",["The Blue Mosque","Hagia Sophia","Topkapı Palace"],1,"The Metropolitan Museum of Art – Hagia Sophia (adapted from The Trivia API, CC BY-NC 4.0)","https://www.metmuseum.org/exhibitions/listings/2012/byzantium-and-islam/blog/where-in-the-world/posts/hagia-sophia","2026-12-26",true]'),
    ('mythology-129', '["mythology-129","mythology","hard","Which Egyptian protector of women in childbirth is shown as a small figure with a lion’s mane?",["Tsukuyomi","Izanagi","Susanoo"],2,"World History Encyclopedia – Susanoo","https://www.worldhistory.org/Susanoo/","2026-12-22",true]', '["mythology-129","mythology","hard","In Japanese myth, who slew the eight-headed serpent Yamata no Orochi?",["Tsukuyomi","Izanagi","Susanoo"],2,"Kokugakuin University, Encyclopedia of Shinto – Yamatanoorochi","https://d-museum.kokugakuin.ac.jp/eos/detail/?id=9729","2026-12-26",true]')
  ) as expected(card_key, prior, proposed) order by card_key loop
    before_row := change.prior::jsonb;
    proposed := change.proposed::jsonb;
    select jsonb_build_array(question_key, category_id, difficulty, question_text, answers, correct_index,
         source_name, source_url, verified_at, is_active)
      into current_row from public.trivia_questions where question_key=change.card_key for update;
    if not found then raise exception 'Missing reviewed question %',change.card_key; end if;
    if current_row = proposed then continue; end if;
    -- Three cards have a second known order on older installations.
    -- Only allow the exact reviewed permutations, retaining each live index.
    if current_row is distinct from before_row then
      positions := case change.card_key
        when 'hp_039' then array[0,2,1]
        when 'mcu_041' then array[0,2,1]
        when 'mcu_048' then array[1,2,0]
      end;
      if positions is not null then
        before_row := jsonb_set(jsonb_set(before_row, '{4}', jsonb_build_array(
          before_row->4->(positions[1]), before_row->4->(positions[2]), before_row->4->(positions[3]))),
          '{5}', to_jsonb(array_position(positions, (before_row->>5)::int) - 1));
        proposed := jsonb_set(jsonb_set(proposed, '{4}', jsonb_build_array(
          proposed->4->(positions[1]), proposed->4->(positions[2]), proposed->4->(positions[3]))),
          '{5}', to_jsonb(array_position(positions, (proposed->>5)::int) - 1));
        if current_row = proposed then continue; end if;
      end if;
    end if;
    if current_row is distinct from before_row then
      raise exception 'Unreviewed question change at %',change.card_key;
    end if;
    update public.trivia_questions set question_text=proposed->>3, answers=proposed->4,
      source_name=proposed->>6, source_url=proposed->>7, verified_at=(proposed->>8)::date
      where question_key=change.card_key;
  end loop;
end;
$refresh$;
