# Trivia Rush question standards

[Project overview](PROJECT_OVERVIEW.md) · [Game rules](GAME_DESIGN.md) · [Known issues](KNOWN_ISSUES.md)

A good card has one answer the group can defend after the reveal. A player should have time to read it, consider three plausible choices and tap within a 15-second round.

## Question bank

The [manifest](../data/questions.json) defines active categories, targets, sources and protected keys. [Category files](../data/categories/) contain the cards. The [hard question expansion](../supabase/migrations/20261222205920_expand_hard_questions.sql) adds 280 questions across all 15 categories. It preserves the earlier 1,600 cards and refuses conflicting keys.

| Categories | Cards each | Easy each | Medium each | Hard each |
| --- | ---: | ---: | ---: | ---: |
| Science, History, Geography | 140 | 50 | 50 | 40 |
| Entertainment, Sport, Technology, Gaming, Food & Drink, Nature & Animals, Art & Literature | 120 | 40 | 40 | 40 |
| Mythology | 140 | 45 | 55 | 40 |
| Game of Thrones, Harry Potter, Marvel Cinematic Universe, Star Wars | 120 | 35 | 45 | 40 |
| **Total across 15 categories** | **1,880** | **615** | **665** | **600** |

The expansion keeps the easy and medium pools unchanged. Party Rush uses one hard card in each three-question round. The Climb uses four hard steps and reserves a fifth card for a swap. The [database test](../scripts/hard-questions-test.mjs) checks both modes on a server that has seen all the earlier hard questions.

The content audit flags “most valuable player” in `sport-118` and “breadth-first” in `technology-110`. These are the award criterion and algorithm name. The sensitivity matches refer to named historical events, races, scientific terms, mythological figures and fictional conflicts.

### Star Wars playtest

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

- Use the category ID, a hyphen and at least three digits for a new card. Check unused IDs first. Science has 140 cards and already uses `science-141`.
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
