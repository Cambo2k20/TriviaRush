# Trivia Rush question standards

## Champion questions

The ten [champions](champions.md) use 840 private questions after full activation. Each has an isolated 84-question bank for their category. Each includes 24 easy, 36 medium and 24 hard questions. A Level 5 variant draws from the same bank as the base portrait with independent draw history. Each quiz uses three medium and four hard cards. Rotate each difficulty separately for each champion. Keep the private import, sources and answers outside the core seed, voice catalogue, repository and static distribution. Automated tests use synthetic content. Recheck overlap and the reviewed digest before replacing any card.

## R7D · Reviewing core questions

Run `node scripts/audit-question-bank.mjs --output artifacts/question-review.json` from the checkout after creating the local artifacts directory. Keep the report private. The audit covers all active categories. It scans broad topics for references to specialist topics, including Family Guy. Newly added topics enter the broad scan by default until a specialist rule is supplied.

Review source suggestions per card. A home page or an Olympic symbol link needs a check against the exact question. Examine pairs with the same answer and shared wording together. Distinct facts can have the same answer. The length check flags a longest choice at least five characters and 50% longer than the next choice, even when it is a distractor. These are editorial signals. Resolve the independent blocking checks before release.

The R7D review replaced seven citations without changing any spoken text, IDs, answer order or grading. Keep existing dealt cards intact. Approve changed wording separately and check matching Leda audio before publishing it.

## Sport 064 · Scoring by rules year

Keep the 2026 rules year and a losing score of nine in the prompt. This rules out a deuce or a later scoring system. [Badminton Scotland explains the scoring change](https://badmintonscotland.org.uk/uncategorized/adoption-of-the-new-3-x-15-scoring-system-in-scotland/). Keep the same question key, answer order, correct index and historical cards. The matching Leda recording covers the revised prompt. Reuse all three recorded choices.

Run `node scripts/sport-064-test.mjs` to check repeat upgrades, drift rejection and parity with a newly seeded bank.

## Dailies · 30 December 2026

Each format needs five distinct categories per UTC day. Check ids, normalised prompts and fact keys across the whole schedule, plus semantic overlap with ordinary and Beta questions. Use the [disposable schedule check](daily-hub-foundation.md#verification) before assigning dates. A passing check confirms structure and scoring. Source accuracy and semantic duplication still require editorial review. Keep packs, citations and playable exports in private storage.

Practice reuses the exact published questions, order and starting ticks. Retain past packs and their answer keys on the server. Do not seed extra copies or include a question bank in the calendar.

[Project overview](PROJECT_OVERVIEW.md) · [Game rules](GAME_DESIGN.md) · [Known issues](KNOWN_ISSUES.md)

A good card has one answer the group can defend after the reveal. A player should have time to read it, consider three plausible choices and tap within a 15-second round.

## R6 · 27 December 2026

Give or Take cards need distinct fact keys, a definition, dated HTTPS evidence, an explanation, consistent precision and an interior answer on a valid linear or logarithmic grid. Verify a full 1,000 points for an exact estimate. Publish only approved cards to the private database. Never ship the bank or solution data in the frontend.

## Question bank

The R5e correction test preserves the existing keys, answer positions and history. Three older cards have a second verified choice order. The upgrade maps the corrected text into that order without moving the correct position. Tests reject unexpected edits and compare both orders with the fresh install. Check playback against the displayed wording and order, including after a repeated server update. A fallback check alone cannot verify a recording's duration.

The [manifest](../data/questions.json) defines active categories, targets, sources and protected keys. [Category files](../data/categories/) contain the cards. The [hard question expansion](../supabase/migrations/20261222205920_expand_hard_questions.sql) added 280 questions across the original 15 categories. It preserves the earlier 1,600 cards and refuses conflicting keys.

| Categories | Cards each | Easy each | Medium each | Hard each |
| --- | ---: | ---: | ---: | ---: |
| Science, History | 146 | 52 | 52 | 42 |
| Geography | 147 | 52 | 53 | 42 |
| Entertainment, Technology, Gaming, Food & Drink, Nature & Animals | 126 | 42 | 42 | 42 |
| Sport | 128 | 44 | 42 | 42 |
| Art & Literature | 127 | 42 | 43 | 42 |
| Mythology | 146 | 47 | 57 | 42 |
| Game of Thrones, Harry Potter, Marvel Cinematic Universe, Star Wars, Family Guy | 126 | 37 | 47 | 42 |
| **Total across 16 categories** | **2,100** | **684** | **744** | **672** |

### Core expansion and repeat protection

The [100 additions](../supabase/migrations/20261230234056_core_depth_questions.sql) retain all earlier IDs, grade keys and answer positions. This expansion adds 34 easy, 34 medium and 32 hard questions. Its UK Leda pack contains 301 new lines. The five smallest pools now contain 37 easy questions each. Prioritise those groups on the next editorial pass.

The [spacing rule](../supabase/migrations/20261230234057_core_fact_spacing.sql) links two pairs by stable ID. Link questions only when they test the same fact. Matching correct answers alone are insufficient. Retain separate cards for clues that require different knowledge. When either member is replaced with a new fact, review its link in a forward migration.

Solo and Duels check each participant's last 20 answers and passes across categories. Party Rush and The Climb use the server's 20 most recently shown distinct cards, including other categories, plus active reservations. A second copy of a linked fact waits until alternatives run out. The Climb includes its spare cards in the check. Existing games keep their deals. No extra player history is recorded. Curated Daily sets and numerical estimates retain their own selection rules.

Run `node scripts/core-fact-spacing-test.mjs` on a fresh install and repeat with `--upgrade` for a populated bank. The baseline suite replays older upgrades in order and checks all final rows against the seed. The new editorial flags concerned ten wording checks and nine references to fictional events, conflicts or mythology. Review the context and the named work before changing a card.

The hard question expansion keeps the easy and medium pools unchanged. Party Rush uses one hard card in each three-question round. The Climb uses four hard steps and reserves a fifth card for a swap. The [database test](../scripts/hard-questions-test.mjs) checks both modes on a server that has seen all the earlier hard questions.

The content audit flags “most valuable player” in `sport-118` and “breadth-first” in `technology-110`. These are the award criterion and algorithm name. The sensitivity matches refer to named historical events, races, scientific terms, mythological figures and fictional conflicts.

The [two breadth achievements](achievements.md#titles) use a fixed set of 16 categories. Adding a category leaves both targets unchanged. Check that its difficulty labels support personal hard-answer counts and daily goals.

For a new category, add five [mastery titles](GAME_DESIGN.md#category-mastery) in its migration. Use stable IDs built from the category ID and level. Verify unlock order, distinct names, unchanged existing IDs and mobile wrapping. Update [catalogue tests](../scripts/mastery-titles-test.mjs) alongside the new bank targets.

### Family Guy

The [120 cards](../data/categories/family_guy.json) cover the series, its setting, episodes and production. Each correct answer text occurs once in this category. The three audit matches were reviewed. Card 044 mentions a wardrobe, 062 refers to Star Wars and 080 asks about a fictional character. The [upgrade tests](../scripts/category-upgrade-test.mjs) compare every card with the seed and reject conflicting edits.

### Category Builder

Follow the [creation standards](category-creation.md) and [builder commands](category-builder.md) for new official topics and expansions. Start with `npm run category -- status`. Check each batch of 20 against the existing bank and retain evidence privately. Preview defaults to text. Inventory checks existing Leda assets offline. Paid recording and publishing are separate decisions. The migration generator writes only to a private review directory.

For a new category, enter the five names in Studio or the private draft before preparing the migration. Check the result against both title catalogues. Expansions reuse the published category and its titles. The two [breadth achievements](achievements.md#titles) still count the original 16 categories. Adding a topic must leave existing progress, equipped titles and daily goals intact.

### Trivia Rush Studio

Run `npm ci` and `npm run studio`, then open `artifacts/studio/TriviaRush-Studio.html` directly in a browser. This file and its exports contain answers. Keep them out of Git, the Activity and shared game folders.

- **Updates**. The file opens with a complete copy of the active bank. On opening or pressing **Refresh**, Studio checks GitHub for the latest `main` commit. It reads the manifest and every active category at that same revision. It keeps the previous bank if any category fails validation or the network is unavailable. The last successful update is cached when the browser permits. Rebuild the file to pick up changes to Studio itself.
- **Local edits**. Use `npm run studio -- --local` to review a branch without fetching from GitHub. Uncommitted data changes or a checkout without Git also select local mode. Actual corrections still follow the batch, playtest and release process below. Studio has no database access.
- **Builder**. Create a private draft, set the difficulty mix, edit questions and sources, and export a checkpoint. Import a checked draft to see its validation, preview and recording progress. Browser storage is local to this file. Keep a private export before changing devices. The offline selection excludes Builder.
- **Browse**. Search prompts, answers, IDs and sources. Filter by category, difficulty, review status or batch. The latest batch uses the newest addition date and the highest batch order on that date. **Stats** shows the whole bank. **Hide answers** lets you try a card before revealing it. **Play Leda** streams existing clips for the selected question and its displayed choices. It needs internet access and never generates speech.
- **Review**. Flag possible duplicates, incorrect answers or difficulty issues and write notes. Reviews use the stable card ID and stay in browser storage for this file. Moving the file, clearing storage or using a different browser may lose them. To remove a flag or note, choose **Clear review** and **Save review**.
- **Export**. Excel, CSV and offline HTML contain every matching row across all pages, including answers. Reviews are opt-in for Excel and CSV. CSV prefixes potential formulas with an apostrophe. Excel preserves the original strings. Offline HTML omits reviews, audio and updates.

`npm run test:studio` exercises the generated file in Chrome with simulated GitHub responses and real local clips. It runs as part of `npm test`.

### Star Wars playtest

For all 120 cards including the 20 later hard questions, run `npm run category -- preview star_wars --bank --audio` or choose a set from 1–12 with `npm run voice:playtest -- --category=star_wars --set=12`. The following links cover the original trial only.

Run `npm run voice:playtest -- --star-wars=1` for the first ten cards. Choose sets 1–10. The [preview](solo-voice-playtest.md) spreads the easy and medium cards across sets and ends each with two hard ones. Answer positions shuffle on every run. Each set has a separate recovery slot.

The 100 original prompts cover the films and series, including animation, with 90 source entries from the Star Wars Databank, official film and cast pages, Lucasfilm and the Academy. Each correct answer text occurs once within the category. The two Entertainment cards about the saga's creator and Luke's father test separate facts. Keep both IDs in Entertainment.

The audit flags “First Order” on 023 and 060. This is the faction's name. The sensitivity matches on 006, 032, 033, 035, 040, 046, 055, 076, 083 and 100 refer to fictional events, names and titles. The reviewed set has no broad-source warnings.

## Write and verify a batch

1. Pick one category and a manageable batch. The [Mythology](https://github.com/Cambo2k20/TriviaRush/pull/77), [Science](https://github.com/Cambo2k20/TriviaRush/pull/61) and [History](https://github.com/Cambo2k20/TriviaRush/pull/62) expansions used 25 cards each.
2. Verify the fact against a specific, reliable source. Read the evidence for each alternative too. Record the source name and HTTPS URL in the manifest. Keep source credits, including the existing attribution for adapted questions from The Trivia API in [How to play](../index.html).
3. Ask one clear question in 10–240 trimmed characters. Read it aloud. State the year, unit, jurisdiction or fictional continuity when it changes the answer. Prefer stable facts over records that will change.
4. Supply one correct answer and two distinct, credible distractors of the same type. Match precision, grammar and approximate length. Check for accidental clues in the prompt, qualifiers such as “only”, and consistently middle-valued numerical answers.
5. Search every category for the fact, its reverse and giveaways. A different wording can still reward someone for seeing the same fact twice. Read the three choices in different orders.
6. Assign **easy** for broad recognition, **medium** for familiarity with the topic and **hard** for specialist recall. The Climb uses four steps per tier. Resolve ambiguity before assigning difficulty.

## Store a card

This existing record in [science.json](../data/categories/science.json) shows the seven fields in order.

```json
["science-001","easy","Which planet is the largest in our solar system?","Jupiter","Earth","Saturn","nasa_solar"]
```

The fields are **stable ID**, **difficulty**, **prompt**, **correct answer**, **first distractor**, **second distractor** and **source key**. Author the correct answer first. The [builder](../scripts/build-question-seed-core.mjs) distributes stored answer positions across the bank. The game shuffles choices when dealing cards.

- Use the category ID, a hyphen and at least three digits for a new card. Check unused IDs first. Science has 146 cards and already uses `science-147`.
- Keep published IDs stable. The legacy ranges `got_`, `myth_`, `hp_` and `mcu_` cover 001–100. The audit hashes the original underscore IDs in each category. Append new cards with hyphenated IDs such as `mythology-101` and leave the existing 400 IDs, ranges and hashes intact. The compiler checks every new ID, prompt, source and difficulty against the manifest.
- Update the category's `target` counts with the batch. Use `added_on` on a new batch source to preserve the order of earlier cards. The builder sorts by addition date, defaulting to the manifest date. When two batches share a date, set `batch_order` on the later sources to the next integer after the earlier batch (default 0). For a revised card, keep its original addition date and order and set `verified_at` on the new source. This keeps existing answer positions stable.

## Check, playtest and publish

| Stage | Action and evidence |
| --- | --- |
| Structure | Run `npm run test:questions`. Check target totals, the 80-card minimum per category, unique IDs and prompts, three distinct choices and valid sources. This run leaves generated files alone. |
| Content | Run `npm run test:content`. Resolve blockers. Review ambiguity, sensitivity, category overlap and broad-source warnings. Attach the findings for the changed cards to the review. |
| Generate | Run `npm run build:questions` in the working branch. Inspect [question seed](../supabase/sql/phase-5-question-seed.sql), [category checks](../supabase/sql/phase-5-category-verification.sql) and [local seed](../supabase/seed.sql). Investigate unexpected changes outside the batch. |
| Playtest | Use an isolated preview or [local Supabase](local-supabase-development.md). Let the owner try the batch before publication. Check mobile wrapping, answer order, timing and reveal text. For a voice playtest, read one card at a time with shuffled choices and wait for a reply before revealing the answer. Record rejected or revised IDs. |
| Release | Run `npm test` after corrections. Include a scoped forward migration for the approved cards. Guard edits against the expected old values, preserve existing scores and dealt cards, and verify the final counts. Keep full seed imports local. |

For the detailed report, run `node scripts/audit-question-bank.mjs --output question-audit.json` locally. The [audit](../scripts/audit-question-bank.mjs) checks frozen keys, duplicate and inverse fact candidates, answer clues and numeric balance. More than 45% of eligible numerical answers in one value rank is a blocker. A clean audit still needs human fact-checking.

For [recorded narration](solo-voice-playtest.md#full-recording-bank), changing a single prompt or choice only affects that phrase. Keep the text identical to the reviewed card, check which recordings are missing and reuse unchanged clips. Keep the source answer order out of the listening index. The index never determines the correct answer.

Before promoting changed text, run the offline recording inventory. Include approved replacements in the [playback assets](solo-voice-playtest.md#in-the-game). The distribution check compares the filenames against the active bank. Never run paid synthesis as part of a test or build.

## Editorial review queue

The Phase 6 review flagged eight pairs. The [question refresh](../supabase/migrations/20261218130431_refresh_questions_and_expand_geography.sql) replaced one card in each of the five overlapping pairs. The replacements retain the original IDs, difficulty levels and answer slots. Earlier games keep their dealt prompts and choices. The three pairs below test different facts.

| Updated card | Kept card | New topic |
| --- | --- | --- |
| `science-078` | `geography-021` | Weather instruments |
| `geography-087` | `geography-054` | Socotra |
| `entertainment-065` | `got_001` | The 2020 Oscars |
| `hp_041` | `hp_040` | Professor Flitwick’s subject |
| `hp_042` | `hp_033` | A secret passage in Hogsmeade |

| Cards retained | Finding | Recommendation |
| --- | --- | --- |
| `gaming-002` and `gaming-040` | Sega’s mascot and the character in Green Hill Zone require different clues. | Keep both for now. Consider widening the second card’s distractors. |
| `mcu_049` and `mcu_050` | Identifying a film heroine and matching a civilian name to an alias use separate clues. | Keep both. Avoid grouping them in a curated set. |
| `mcu_079` and `mcu_080` | The prompts refer to different films and events. The second asks for a mechanism but gives a location as the answer. | Keep the first and clarify the second in the next wording pass. |
