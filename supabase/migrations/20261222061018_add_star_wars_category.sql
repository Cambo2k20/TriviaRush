-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;
begin
  if not exists (select 1 from public.question_categories) then return; end if;

  insert into public.question_categories (id, label, sort_order, icon_key, color, is_active)
  values
  ('star_wars', 'Star Wars', 150, 'sabres', '#FFE25C', true)
  on conflict (id) do nothing;
  if not exists (
    select 1 from public.question_categories
    where id = 'star_wars' and label = 'Star Wars' and sort_order = 150
      and icon_key = 'sabres' and color = '#FFE25C' and is_active
  ) then
    raise exception 'Star Wars category differs from the reviewed definition';
  end if;

  for card in select * from (values
    ('star_wars-001', 'star_wars', 'easy', 'On which desert planet did Luke grow up under twin suns?', '["Tatooine","Jakku","Geonosis"]'::jsonb, 0, 'Star Wars Databank – Tatooine', 'https://www.starwars.com/databank/tatooine', '2026-12-22'::date, true),
    ('star_wars-002', 'star_wars', 'easy', 'Which ship does Han Solo captain in A New Hope?', '["Razor Crest","Millennium Falcon","Invisible Hand"]'::jsonb, 1, 'Star Wars Databank – Han Solo', 'https://www.starwars.com/databank/han-solo', '2026-12-22'::date, true),
    ('star_wars-003', 'star_wars', 'easy', 'Which droid does Leia trust with the stolen plans in A New Hope?', '["C-3PO","BB-8","R2-D2"]'::jsonb, 2, 'Star Wars Databank – R2-D2', 'https://www.starwars.com/databank/r2-d2', '2026-12-22'::date, true),
    ('star_wars-004', 'star_wars', 'easy', 'What species is Han Solo''s co-pilot Chewbacca?', '["Wookiee","Gungan","Trandoshan"]'::jsonb, 0, 'Star Wars Databank – Chewbacca', 'https://www.starwars.com/databank/chewbacca', '2026-12-22'::date, true),
    ('star_wars-005', 'star_wars', 'easy', 'Who is Luke Skywalker''s twin sister?', '["Padmé Amidala","Leia Organa","Jyn Erso"]'::jsonb, 1, 'Star Wars Databank – Leia Organa', 'https://www.starwars.com/databank/leia-organa', '2026-12-22'::date, true),
    ('star_wars-006', 'star_wars', 'easy', 'Which Imperial battle station can destroy a planet in A New Hope?', '["Star Forge","Starkiller Base","Death Star"]'::jsonb, 2, 'Star Wars Databank – Death Star', 'https://www.starwars.com/databank/death-star', '2026-12-22'::date, true),
    ('star_wars-007', 'star_wars', 'easy', 'Which Jedi Master trains Luke in a swamp in The Empire Strikes Back?', '["Yoda","Obi-Wan","Qui-Gon"]'::jsonb, 0, 'Star Wars Databank – Luke Skywalker', 'https://www.starwars.com/databank/luke-skywalker', '2026-12-22'::date, true),
    ('star_wars-008', 'star_wars', 'easy', 'On which icy planet do the Rebels defend Echo Base?', '["Bespin","Hoth","Endor"]'::jsonb, 1, 'Star Wars Databank – Hoth', 'https://www.starwars.com/databank/hoth', '2026-12-22'::date, true),
    ('star_wars-009', 'star_wars', 'easy', 'Which fighter does Luke fly on his trench run in A New Hope?', '["Y-wing","A-wing","X-wing"]'::jsonb, 2, 'Star Wars Databank – X-wing Starfighter', 'https://www.starwars.com/databank/x-wing-starfighter', '2026-12-22'::date, true),
    ('star_wars-010', 'star_wars', 'easy', 'What is Han frozen in at Cloud City?', '["Carbonite","Durasteel","Beskar"]'::jsonb, 0, 'Star Wars Databank – Han Solo', 'https://www.starwars.com/databank/han-solo', '2026-12-22'::date, true),
    ('star_wars-011', 'star_wars', 'easy', 'Which small, furry allies help the Rebels on the forest moon of Endor?', '["Jawas","Ewoks","Ugnaughts"]'::jsonb, 1, 'Star Wars Databank – Ewok', 'https://www.starwars.com/databank/ewok', '2026-12-22'::date, true),
    ('star_wars-012', 'star_wars', 'easy', 'What disguise do Luke and Han wear to rescue Leia in A New Hope?', '["Pilot flight suits","Officer uniforms","Stormtrooper armour"]'::jsonb, 2, 'Star Wars Databank – Chewbacca', 'https://www.starwars.com/databank/chewbacca', '2026-12-22'::date, true),
    ('star_wars-013', 'star_wars', 'easy', 'What colour is Mace Windu''s lightsaber blade?', '["Purple","Green","Blue"]'::jsonb, 0, 'Star Wars Databank – Mace Windu', 'https://www.starwars.com/databank/mace-windu', '2026-12-22'::date, true),
    ('star_wars-014', 'star_wars', 'easy', 'Who fights with a double-bladed red lightsaber in The Phantom Menace?', '["Count Dooku","Darth Maul","Darth Sidious"]'::jsonb, 1, 'Star Wars Databank – Maul', 'https://www.starwars.com/databank/darth-maul', '2026-12-22'::date, true),
    ('star_wars-015', 'star_wars', 'easy', 'What species is Jar Jar Binks?', '["Twi''lek","Rodian","Gungan"]'::jsonb, 2, 'Star Wars Databank – Jar Jar Binks', 'https://www.starwars.com/databank/jar-jar-binks', '2026-12-22'::date, true),
    ('star_wars-016', 'star_wars', 'easy', 'Which planet elects Padmé Amidala as its queen?', '["Naboo","Alderaan","Coruscant"]'::jsonb, 0, 'Star Wars Databank – Padmé Amidala', 'https://www.starwars.com/databank/padme-amidala', '2026-12-22'::date, true),
    ('star_wars-017', 'star_wars', 'easy', 'What contest does young Anakin win to gain his freedom?', '["A swoop race","A Podrace","A sabacc match"]'::jsonb, 1, 'Star Wars Databank – Anakin Skywalker', 'https://www.starwars.com/databank/anakin-skywalker', '2026-12-22'::date, true),
    ('star_wars-018', 'star_wars', 'easy', 'Which general duels Obi-Wan with four lightsabers at once?', '["Veers","Pryde","Grievous"]'::jsonb, 2, 'Star Wars Databank – General Grievous', 'https://www.starwars.com/databank/general-grievous', '2026-12-22'::date, true),
    ('star_wars-019', 'star_wars', 'easy', 'Which order commands the clone troopers to turn on the Jedi?', '["Order 66","Order 67","Order 65"]'::jsonb, 0, 'Star Wars Databank – Clone Troopers', 'https://www.starwars.com/databank/clone-troopers', '2026-12-22'::date, true),
    ('star_wars-020', 'star_wars', 'easy', 'What Sith name does Palpatine use?', '["Darth Tyranus","Darth Sidious","Darth Plagueis"]'::jsonb, 1, 'Star Wars Databank – Emperor Palpatine (Darth Sidious)', 'https://www.starwars.com/databank/darth-sidious', '2026-12-22'::date, true),
    ('star_wars-021', 'star_wars', 'easy', 'What does Rey do for a living at the start of The Force Awakens?', '["Farmhand","Courier","Scavenger"]'::jsonb, 2, 'Star Wars Databank – Rey', 'https://www.starwars.com/databank/rey', '2026-12-22'::date, true),
    ('star_wars-022', 'star_wars', 'easy', 'Which droid rolls away with a clue to Luke''s location in The Force Awakens?', '["BB-8","R2-D2","D-O"]'::jsonb, 0, 'Star Wars Databank – BB-8', 'https://www.starwars.com/databank/bb-8', '2026-12-22'::date, true),
    ('star_wars-023', 'star_wars', 'easy', 'What was Finn''s job in the First Order before he defected?', '["TIE pilot","Stormtrooper","Fleet officer"]'::jsonb, 1, 'Star Wars Databank – Finn', 'https://www.starwars.com/databank/finn', '2026-12-22'::date, true),
    ('star_wars-024', 'star_wars', 'easy', 'What was Kylo Ren''s given name before he turned to the dark side?', '["Jacen","Anakin","Ben"]'::jsonb, 2, 'Star Wars Databank – Supreme Leader Kylo Ren', 'https://www.starwars.com/databank/kylo-ren', '2026-12-22'::date, true),
    ('star_wars-025', 'star_wars', 'easy', 'Which small creatures roost on Luke''s island in The Last Jedi?', '["Porgs","Mynocks","Convorees"]'::jsonb, 0, 'Star Wars Databank – Porg', 'https://www.starwars.com/databank/porg', '2026-12-22'::date, true),
    ('star_wars-026', 'star_wars', 'easy', 'What is Din Djarin''s trade at the start of The Mandalorian?', '["Spice smuggler","Bounty hunter","Scrap dealer"]'::jsonb, 1, 'Star Wars Databank – Din Djarin (The Mandalorian)', 'https://www.starwars.com/databank/the-mandalorian', '2026-12-22'::date, true),
    ('star_wars-027', 'star_wars', 'easy', 'What is the name of the little green foundling in The Mandalorian?', '["Yaddle","Yoda","Grogu"]'::jsonb, 2, 'Star Wars Databank – Grogu', 'https://www.starwars.com/databank/grogu', '2026-12-22'::date, true),
    ('star_wars-028', 'star_wars', 'easy', 'Which weapon do Jedi traditionally use to deflect blaster bolts?', '["Lightsaber","Vibroblade","Electrostaff"]'::jsonb, 0, 'Star Wars Databank – Lightsaber', 'https://www.starwars.com/databank/lightsaber', '2026-12-22'::date, true),
    ('star_wars-029', 'star_wars', 'easy', 'Who played Princess Leia in the original trilogy?', '["Natalie Portman","Carrie Fisher","Daisy Ridley"]'::jsonb, 1, 'StarWars.com – Remembering Carrie Fisher', 'https://www.starwars.com/news/carrie-fisher-our-princess-passes-away', '2026-12-22'::date, true),
    ('star_wars-030', 'star_wars', 'easy', 'Who provided Darth Vader''s speaking voice in the original trilogy?', '["David Prowse","Christopher Lee","James Earl Jones"]'::jsonb, 2, 'StarWars.com – James Earl Jones (1931–2024)', 'https://www.starwars.com/news/james-earl-jones', '2026-12-22'::date, true),
    ('star_wars-031', 'star_wars', 'easy', 'Who returned as Obi-Wan in the live-action series named after him?', '["Ewan McGregor","Liam Neeson","Hayden Christensen"]'::jsonb, 0, 'StarWars.com – Obi-Wan Kenobi series cast', 'https://www.starwars.com/news/obi-wan-kenobi-is-here', '2026-12-22'::date, true),
    ('star_wars-032', 'star_wars', 'easy', 'Who won the Oscar for composing the score of the 1977 Star Wars film?', '["Jerry Goldsmith","John Williams","John Barry"]'::jsonb, 1, 'Academy of Motion Picture Arts and Sciences – 50th Academy Awards', 'https://www.oscars.org/oscars/ceremonies/1978', '2026-12-22'::date, true),
    ('star_wars-033', 'star_wars', 'easy', 'In which year did the original Star Wars film reach US cinemas?', '["1975","1980","1977"]'::jsonb, 2, 'StarWars.com – A New Hope (Episode IV)', 'https://www.starwars.com/films/star-wars-episode-iv-a-new-hope', '2026-12-22'::date, true),
    ('star_wars-034', 'star_wars', 'easy', 'Which droid specialises in etiquette and translation?', '["C-3PO","K-2SO","BB-8"]'::jsonb, 0, 'Star Wars Databank – C-3PO (See-Threepio)', 'https://www.starwars.com/databank/c-3po', '2026-12-22'::date, true),
    ('star_wars-035', 'star_wars', 'easy', 'Who was Anakin Skywalker''s Padawan in The Clone Wars?', '["Barriss Offee","Ahsoka Tano","Aayla Secura"]'::jsonb, 1, 'Star Wars Databank – Ahsoka Tano', 'https://www.starwars.com/databank/ahsoka-tano', '2026-12-22'::date, true),
    ('star_wars-036', 'star_wars', 'medium', 'Which bounty hunter confronts Han at a table in the Mos Eisley cantina?', '["Bossk","Dengar","Greedo"]'::jsonb, 2, 'Star Wars Databank – Han Solo', 'https://www.starwars.com/databank/han-solo', '2026-12-22'::date, true),
    ('star_wars-037', 'star_wars', 'medium', 'Which officer orders the destruction of Alderaan in A New Hope?', '["Tarkin","Piett","Krennic"]'::jsonb, 0, 'Star Wars Databank – Grand Moff Tarkin', 'https://www.starwars.com/databank/grand-moff-tarkin', '2026-12-22'::date, true),
    ('star_wars-038', 'star_wars', 'medium', 'Who sells refurbished droids from enormous sandcrawlers?', '["Tusken Raiders","Jawas","Ugnaughts"]'::jsonb, 1, 'Star Wars Databank – Jawa', 'https://www.starwars.com/databank/jawa', '2026-12-22'::date, true),
    ('star_wars-039', 'star_wars', 'medium', 'What does Luke fire into the exhaust port in A New Hope?', '["Concussion missiles","Seismic charges","Proton torpedoes"]'::jsonb, 2, 'Star Wars Databank – Death Star', 'https://www.starwars.com/databank/death-star', '2026-12-22'::date, true),
    ('star_wars-040', 'star_wars', 'medium', 'What creature does Han cut open to keep Luke warm on the ice planet?', '["Tauntaun","Wampa","Bantha"]'::jsonb, 0, 'Star Wars Databank – Han Solo', 'https://www.starwars.com/databank/han-solo', '2026-12-22'::date, true),
    ('star_wars-041', 'star_wars', 'medium', 'Which predator drags Luke into an ice cave in The Empire Strikes Back?', '["Rancor","Wampa","Acklay"]'::jsonb, 1, 'Star Wars Databank – Wampa', 'https://www.starwars.com/databank/wampa', '2026-12-22'::date, true),
    ('star_wars-042', 'star_wars', 'medium', 'Who runs Cloud City when the Falcon arrives in The Empire Strikes Back?', '["Wedge Antilles","Biggs Darklighter","Lando Calrissian"]'::jsonb, 2, 'Star Wars Databank – Lando Calrissian', 'https://www.starwars.com/databank/lando-calrissian', '2026-12-22'::date, true),
    ('star_wars-043', 'star_wars', 'medium', 'Which weapon is Chewbacca famous for using?', '["Bowcaster","Pulse rifle","Electrostaff"]'::jsonb, 0, 'Star Wars Databank – Chewbacca', 'https://www.starwars.com/databank/chewbacca', '2026-12-22'::date, true),
    ('star_wars-044', 'star_wars', 'medium', 'Who collects the frozen Han Solo at Cloud City for delivery to Jabba?', '["IG-88","Boba Fett","Cad Bane"]'::jsonb, 1, 'Star Wars Databank – Boba Fett', 'https://www.starwars.com/databank/boba-fett', '2026-12-22'::date, true),
    ('star_wars-045', 'star_wars', 'medium', 'Which creature waits beneath the trapdoor in Jabba''s throne room?', '["Sarlacc","Krayt dragon","Rancor"]'::jsonb, 2, 'Star Wars Databank – Rancor', 'https://www.starwars.com/databank/rancor', '2026-12-22'::date, true),
    ('star_wars-046', 'star_wars', 'medium', 'Which Rebel commander spots the trap at Endor and warns the fleet?', '["Admiral Ackbar","General Dodonna","Admiral Raddus"]'::jsonb, 0, 'Star Wars Databank – Admiral Ackbar', 'https://www.starwars.com/databank/admiral-ackbar', '2026-12-22'::date, true),
    ('star_wars-047', 'star_wars', 'medium', 'Where does Luke hide his new lightsaber before rescuing Han from Jabba?', '["In a false boot heel","In R2-D2''s dome","In a cargo crate"]'::jsonb, 1, 'Star Wars Databank – Luke Skywalker''s Lightsaber (Green Blade)', 'https://www.starwars.com/databank/luke-skywalkers-lightsaber', '2026-12-22'::date, true),
    ('star_wars-048', 'star_wars', 'medium', 'What does Leia use to defeat Jabba on his sail barge?', '["A tow cable","A leather belt","Her chain"]'::jsonb, 2, 'Star Wars Databank – Jabba the Hutt', 'https://www.starwars.com/databank/jabba-the-hutt', '2026-12-22'::date, true),
    ('star_wars-049', 'star_wars', 'medium', 'Whose apprentice is Obi-Wan at the start of The Phantom Menace?', '["Qui-Gon Jinn","Plo Koon","Ki-Adi-Mundi"]'::jsonb, 0, 'Star Wars Databank – Obi-Wan Kenobi', 'https://www.starwars.com/databank/obi-wan-kenobi', '2026-12-22'::date, true),
    ('star_wars-050', 'star_wars', 'medium', 'Which organisation blockades Naboo in The Phantom Menace?', '["Techno Union","Trade Federation","Banking Clan"]'::jsonb, 1, 'Star Wars Databank – Trade Federation', 'https://www.starwars.com/databank/trade-federation', '2026-12-22'::date, true),
    ('star_wars-051', 'star_wars', 'medium', 'Which junk dealer loses a bet with Qui-Gon over Anakin''s freedom?', '["Sebulba","Unkar Plutt","Watto"]'::jsonb, 2, 'Star Wars Databank – Watto', 'https://www.starwars.com/databank/watto', '2026-12-22'::date, true),
    ('star_wars-052', 'star_wars', 'medium', 'Who built C-3PO as a child?', '["Anakin Skywalker","Luke Skywalker","Ezra Bridger"]'::jsonb, 0, 'Star Wars Databank – C-3PO (See-Threepio)', 'https://www.starwars.com/databank/c-3po', '2026-12-22'::date, true),
    ('star_wars-053', 'star_wars', 'medium', 'Whose DNA provides the template for the Republic''s clone army?', '["Boba Fett","Jango Fett","Cad Bane"]'::jsonb, 1, 'Star Wars Databank – Jango Fett', 'https://www.starwars.com/databank/jango-fett', '2026-12-22'::date, true),
    ('star_wars-054', 'star_wars', 'medium', 'Which planet is missing from the Jedi Archives when Obi-Wan seeks the cloners?', '["Kashyyyk","Mustafar","Kamino"]'::jsonb, 2, 'Star Wars Databank – Kamino', 'https://www.starwars.com/databank/kamino', '2026-12-22'::date, true),
    ('star_wars-055', 'star_wars', 'medium', 'Where does the opening battle of the Clone Wars take place?', '["Geonosis","Felucia","Utapau"]'::jsonb, 0, 'Star Wars Databank – Geonosis', 'https://www.starwars.com/databank/geonosis', '2026-12-22'::date, true),
    ('star_wars-056', 'star_wars', 'medium', 'Which Sith name does Count Dooku adopt?', '["Darth Bane","Darth Tyranus","Darth Maul"]'::jsonb, 1, 'Star Wars Databank – Count Dooku', 'https://www.starwars.com/databank/count-dooku', '2026-12-22'::date, true),
    ('star_wars-057', 'star_wars', 'medium', 'On which volcanic planet do Anakin and Obi-Wan duel in Revenge of the Sith?', '["Sullust","Dathomir","Mustafar"]'::jsonb, 2, 'Star Wars Databank – Mustafar', 'https://www.starwars.com/databank/mustafar', '2026-12-22'::date, true),
    ('star_wars-058', 'star_wars', 'medium', 'Which forested planet is the Wookiee homeworld?', '["Kashyyyk","Dagobah","Felucia"]'::jsonb, 0, 'Star Wars Databank – Kashyyyk', 'https://www.starwars.com/databank/kashyyyk', '2026-12-22'::date, true),
    ('star_wars-059', 'star_wars', 'medium', 'What weapon does Rey use to fend off Unkar Plutt''s thugs on Jakku?', '["Stun baton","Quarterstaff","Vibroblade"]'::jsonb, 1, 'Star Wars Databank – Rey''s Quarterstaff', 'https://www.starwars.com/databank/reys-quarterstaff', '2026-12-22'::date, true),
    ('star_wars-060', 'star_wars', 'medium', 'Who gives Finn his new name during their escape from the First Order?', '["Han Solo","Maz Kanata","Poe Dameron"]'::jsonb, 2, 'Star Wars Databank – Finn', 'https://www.starwars.com/databank/finn', '2026-12-22'::date, true),
    ('star_wars-061', 'star_wars', 'medium', 'Which captain wears chromium armour in The Force Awakens?', '["Phasma","Canady","Peavey"]'::jsonb, 0, 'Star Wars Databank – Captain Phasma', 'https://www.starwars.com/databank/captain-phasma', '2026-12-22'::date, true),
    ('star_wars-062', 'star_wars', 'medium', 'Whose castle does Rey visit on Takodana in The Force Awakens?', '["Zorii Bliss","Maz Kanata","Mon Mothma"]'::jsonb, 1, 'Star Wars Databank – Maz Kanata', 'https://www.starwars.com/databank/maz-kanata', '2026-12-22'::date, true),
    ('star_wars-063', 'star_wars', 'medium', 'What does Starkiller Base drain to power its weapon?', '["A gas giant","A black hole","A star"]'::jsonb, 2, 'Star Wars Databank – Starkiller Base', 'https://www.starwars.com/databank/starkiller-base', '2026-12-22'::date, true),
    ('star_wars-064', 'star_wars', 'medium', 'What is the white crust on the surface of Crait in The Last Jedi?', '["Salt","Snow","Ash"]'::jsonb, 0, 'Star Wars Databank – Crait', 'https://www.starwars.com/databank/crait', '2026-12-22'::date, true),
    ('star_wars-065', 'star_wars', 'medium', 'Who jumps a Resistance cruiser through the enemy flagship in The Last Jedi?', '["Rose Tico","Amilyn Holdo","Leia Organa"]'::jsonb, 1, 'Star Wars Databank – Amilyn Holdo', 'https://www.starwars.com/databank/vice-admiral-holdo', '2026-12-22'::date, true),
    ('star_wars-066', 'star_wars', 'medium', 'Which hidden world do the Sith wayfinders lead to in The Rise of Skywalker?', '["Malachor","Moraband","Exegol"]'::jsonb, 2, 'Star Wars Databank – Sith wayfinder', 'https://www.starwars.com/databank/sith-wayfinder', '2026-12-22'::date, true),
    ('star_wars-067', 'star_wars', 'medium', 'Where do the Rebels steal the plans at the end of Rogue One?', '["Scarif","Eadu","Jedha"]'::jsonb, 0, 'Star Wars Databank – Cassian Andor', 'https://www.starwars.com/databank/cassian-andor', '2026-12-22'::date, true),
    ('star_wars-068', 'star_wars', 'medium', 'Which scientist secretly builds a weakness into the Empire''s planet-killer?', '["Orson Krennic","Galen Erso","Doctor Pershing"]'::jsonb, 1, 'Star Wars Databank – Galen Erso', 'https://www.starwars.com/databank/galen-erso', '2026-12-22'::date, true),
    ('star_wars-069', 'star_wars', 'medium', 'In Rogue One, what kind of Imperial droid was K-2SO built to be?', '["Protocol droid","Medical droid","Security droid"]'::jsonb, 2, 'Star Wars Databank – K-2SO', 'https://www.starwars.com/databank/k-2so-kay-tuesso', '2026-12-22'::date, true),
    ('star_wars-070', 'star_wars', 'medium', 'Which game does Han beat Lando at to win his ship?', '["Sabacc","Pazaak","Dejarik"]'::jsonb, 0, 'Star Wars Databank – Sabacc', 'https://www.starwars.com/databank/sabacc', '2026-12-22'::date, true),
    ('star_wars-071', 'star_wars', 'medium', 'What is the Mandalorian''s ship called in season one?', '["The Ghost","Razor Crest","The Marauder"]'::jsonb, 1, 'Star Wars Databank – Razor Crest', 'https://www.starwars.com/databank/razor-crest', '2026-12-22'::date, true),
    ('star_wars-072', 'star_wars', 'medium', 'Which metal is prized for making Mandalorian armour?', '["Cortosis","Durasteel","Beskar"]'::jsonb, 2, 'Star Wars Databank – beskar', 'https://www.starwars.com/databank/beskar', '2026-12-22'::date, true),
    ('star_wars-073', 'star_wars', 'medium', 'What colour is the blade inside the Darksaber''s white outline?', '["Black","Blue","Violet"]'::jsonb, 0, 'Star Wars Databank – Darksaber', 'https://www.starwars.com/databank/darksaber', '2026-12-22'::date, true),
    ('star_wars-074', 'star_wars', 'medium', 'Which Imperial Moff hunts the Child in The Mandalorian?', '["Tarkin","Gideon","Jerjerrod"]'::jsonb, 1, 'Star Wars Databank – Moff Gideon', 'https://www.starwars.com/databank/moff-gideon', '2026-12-22'::date, true),
    ('star_wars-075', 'star_wars', 'medium', 'Which prison world does Cassian escape from in season one of Andor?', '["Wobani","Niamos","Narkina 5"]'::jsonb, 2, 'Star Wars Databank – Cassian Andor', 'https://www.starwars.com/databank/cassian-andor', '2026-12-22'::date, true),
    ('star_wars-076', 'star_wars', 'medium', 'Who captains the Ghost in Star Wars Rebels?', '["Hera Syndulla","Sabine Wren","Ahsoka Tano"]'::jsonb, 0, 'Star Wars Databank – Ghost', 'https://www.starwars.com/databank/ghost', '2026-12-22'::date, true),
    ('star_wars-077', 'star_wars', 'medium', 'Which member of the Rebels crew is a Mandalorian graffiti artist?', '["Ezra Bridger","Sabine Wren","Kanan Jarrus"]'::jsonb, 1, 'Star Wars Databank – Sabine Wren', 'https://www.starwars.com/databank/sabine-wren', '2026-12-22'::date, true),
    ('star_wars-078', 'star_wars', 'medium', 'What is the Bad Batch''s official unit designation?', '["Domino Squad","Delta Squad","Clone Force 99"]'::jsonb, 2, 'Star Wars Databank – Hunter', 'https://www.starwars.com/databank/hunter', '2026-12-22'::date, true),
    ('star_wars-079', 'star_wars', 'medium', 'Who directed The Empire Strikes Back?', '["Irvin Kershner","Richard Marquand","George Lucas"]'::jsonb, 0, 'Lucasfilm – The Empire Strikes Back', 'https://www.lucasfilm.com/productions/episode-v/', '2026-12-22'::date, true),
    ('star_wars-080', 'star_wars', 'medium', 'Who directed Rogue One?', '["Rian Johnson","Gareth Edwards","Ron Howard"]'::jsonb, 1, 'StarWars.com – Rogue One cast and crew', 'https://www.starwars.com/news/rogue-one-the-daring-mission-has-begun-cast-and-crew-announced', '2026-12-22'::date, true),
    ('star_wars-081', 'star_wars', 'hard', 'Which creature grabs Luke in the rubbish compactor in A New Hope?', '["Mynock","Rathtar","Dianoga"]'::jsonb, 2, 'Star Wars Databank – Dianoga', 'https://www.starwars.com/databank/dianoga', '2026-12-22'::date, true),
    ('star_wars-082', 'star_wars', 'hard', 'Which resource do the miners of Cloud City extract?', '["Tibanna gas","Kyber crystals","Raw coaxium"]'::jsonb, 0, 'Star Wars Databank – Cloud City', 'https://www.starwars.com/databank/cloud-city', '2026-12-22'::date, true),
    ('star_wars-083', 'star_wars', 'hard', 'Who leads Red Squadron during the attack on the second Death Star?', '["Garven Dreis","Wedge Antilles","Arvel Crynyd"]'::jsonb, 1, 'Star Wars Databank – Wedge Antilles', 'https://www.starwars.com/databank/wedge-antilles', '2026-12-22'::date, true),
    ('star_wars-084', 'star_wars', 'hard', 'Which Ewok befriends Leia after the speeder bike chase?', '["Logray","Paploo","Wicket"]'::jsonb, 2, 'Star Wars Databank – Wicket W. Warrick', 'https://www.starwars.com/databank/wicket-w-warrick', '2026-12-22'::date, true),
    ('star_wars-085', 'star_wars', 'hard', 'Who commands the Imperial walkers attacking the Rebel shield generators?', '["Veers","Piett","Ozzel"]'::jsonb, 0, 'Star Wars Databank – General Veers', 'https://www.starwars.com/databank/general-veers', '2026-12-22'::date, true),
    ('star_wars-086', 'star_wars', 'hard', 'Who tells Obi-Wan where the assassin''s poisoned dart came from?', '["Jocasta Nu","Dexter Jettster","Lama Su"]'::jsonb, 1, 'Star Wars Databank – Dexter Jettster', 'https://www.starwars.com/databank/dexter-jettster', '2026-12-22'::date, true),
    ('star_wars-087', 'star_wars', 'hard', 'Who succeeds Captain Panaka as head of Padmé''s security detail?', '["Captain Antilles","Captain Tarpals","Captain Typho"]'::jsonb, 2, 'Star Wars Databank – Captain Typho', 'https://www.starwars.com/databank/captain-typho', '2026-12-22'::date, true),
    ('star_wars-088', 'star_wars', 'hard', 'Which tiny droidsmith works with the Spice Runners of Kijimi?', '["Babu Frik","Peli Motto","Kuiil"]'::jsonb, 0, 'Star Wars Databank – Babu Frik', 'https://www.starwars.com/databank/babu-frik', '2026-12-22'::date, true),
    ('star_wars-089', 'star_wars', 'hard', 'Which casino city features in The Last Jedi?', '["Cloud City","Canto Bight","Mos Espa"]'::jsonb, 1, 'Star Wars Databank – Canto Bight', 'https://www.starwars.com/databank/canto-bight', '2026-12-22'::date, true),
    ('star_wars-090', 'star_wars', 'hard', 'What was Finn''s stormtrooper designation?', '["FN-2199","FN-2003","FN-2187"]'::jsonb, 2, 'Star Wars Databank – Finn', 'https://www.starwars.com/databank/finn', '2026-12-22'::date, true),
    ('star_wars-091', 'star_wars', 'hard', 'Which volatile hyperfuel is mined on Kessel in Solo?', '["Coaxium","Rhydonium","Tibanna"]'::jsonb, 0, 'Star Wars Databank – Coaxium', 'https://www.starwars.com/databank/coaxium', '2026-12-22'::date, true),
    ('star_wars-092', 'star_wars', 'hard', 'Who leads the masked Cloud-Riders in Solo?', '["Dryden Vos","Enfys Nest","Tobias Beckett"]'::jsonb, 1, 'Star Wars Databank – Enfys Nest', 'https://www.starwars.com/databank/enfys-nest', '2026-12-22'::date, true),
    ('star_wars-093', 'star_wars', 'hard', 'What is Luthen Rael''s cover occupation on Coruscant in Andor?', '["Shipping agent","Art restorer","Antiques dealer"]'::jsonb, 2, 'Star Wars Databank – Luthen Rael', 'https://www.starwars.com/databank/luthen-rael', '2026-12-22'::date, true),
    ('star_wars-094', 'star_wars', 'hard', 'Which ageing salvage droid lives with the Andor family on Ferrix?', '["B2EMO","T3-M4","CB-23"]'::jsonb, 0, 'Star Wars Databank – B2EMO', 'https://www.starwars.com/databank/b2emo', '2026-12-22'::date, true),
    ('star_wars-095', 'star_wars', 'hard', 'Which world does Greef Karga govern as magistrate?', '["Arvala-7","Nevarro","Sorgan"]'::jsonb, 1, 'Star Wars Databank – Greef Karga', 'https://www.starwars.com/databank/greef-karga', '2026-12-22'::date, true),
    ('star_wars-096', 'star_wars', 'hard', 'Who is Bo-Katan Kryze''s sister?', '["Ursa","Koska","Satine"]'::jsonb, 2, 'Star Wars Databank – Bo-Katan Kryze', 'https://www.starwars.com/databank/bo-katan-kryze', '2026-12-22'::date, true),
    ('star_wars-097', 'star_wars', 'hard', 'What name did Kanan Jarrus use as a Jedi Padawan?', '["Caleb Dume","Cal Kestis","Quinlan Vos"]'::jsonb, 0, 'Star Wars Databank – Kanan Jarrus / Caleb Dume', 'https://www.starwars.com/databank/kanan-jarrus', '2026-12-22'::date, true),
    ('star_wars-098', 'star_wars', 'hard', 'Which Kaminoan scientist did Omega assist before joining the Bad Batch?', '["Lama Su","Nala Se","Taun We"]'::jsonb, 1, 'Star Wars Databank – Omega', 'https://www.starwars.com/databank/omega', '2026-12-22'::date, true),
    ('star_wars-099', 'star_wars', 'hard', 'Which Jedi brought a very young Ahsoka to the Jedi Order?', '["Kit Fisto","Saesee Tiin","Plo Koon"]'::jsonb, 2, 'Star Wars Databank – Plo Koon', 'https://www.starwars.com/databank/plo-koon', '2026-12-22'::date, true),
    ('star_wars-100', 'star_wars', 'hard', 'Which pirate took Dooku, Anakin and Obi-Wan prisoner during the Clone Wars?', '["Hondo Ohnaka","Talon Karrde","Cikatro Vizago"]'::jsonb, 0, 'Star Wars Databank – Hondo Ohnaka', 'https://www.starwars.com/databank/hondo-ohnaka', '2026-12-22'::date, true)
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
