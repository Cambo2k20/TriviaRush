# Trivia Rush question standards

[Project overview](PROJECT_OVERVIEW.md) · [Game rules](GAME_DESIGN.md) · [Known issues](KNOWN_ISSUES.md)

A good card has one answer the group can defend after the reveal. A player should have time to read it, consider three plausible choices and tap within a 15-second round.

## Current bank

The [manifest](../data/questions.json) defines active categories, targets, sources and protected keys. [Category files](../data/categories/) contain the cards. These counts include the [Mythology expansion](https://github.com/Cambo2k20/TriviaRush/pull/77) on 18 December 2026.

| Categories | Cards each | Easy each | Medium each | Hard each |
| --- | ---: | ---: | ---: | ---: |
| Science, History | 125 | 50 | 50 | 25 |
| Geography, Entertainment, Sport, Technology, Gaming, Food & Drink, Nature & Animals, Art & Literature | 100 | 40 | 40 | 20 |
| Mythology | 125 | 45 | 55 | 25 |
| Game of Thrones, Harry Potter, Marvel Cinematic Universe | 100 | 35 | 45 | 20 |
| **Total across 14 categories** | **1,475** | **570** | **610** | **295** |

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

- Use the category ID, a hyphen and at least three digits for a new card. Check unused IDs first. Science already contains `science-126` despite having 125 cards.
- Keep published IDs stable. The legacy ranges `got_`, `myth_`, `hp_` and `mcu_` cover 001–100. The audit hashes the original underscore IDs in each category. Append new cards with hyphenated IDs such as `mythology-101` and leave the existing 400 IDs, ranges and hashes intact. The compiler checks every new ID, prompt, source and difficulty against the manifest.
- Update the category's `target` counts with the batch. Use `added_on` on a new batch source to preserve the order of earlier cards. The builder falls back to the manifest's `verified_at` date and sorts by addition date.

## Check, playtest and publish

| Stage | Action and evidence |
| --- | --- |
| Structure | Run `npm run test:questions`. Check target totals, the 80-card minimum per category, unique IDs and prompts, three distinct choices and valid sources. This run leaves generated files alone. |
| Content | Run `npm run test:content`. Resolve blockers. Review ambiguity, sensitivity, category overlap and broad-source warnings. Attach the findings for the changed cards to the review. |
| Generate | Run `npm run build:questions` in the working branch. Inspect [question seed](../supabase/sql/phase-5-question-seed.sql), [category checks](../supabase/sql/phase-5-category-verification.sql) and [local seed](../supabase/seed.sql). Investigate unexpected changes outside the batch. |
| Playtest | Use an isolated preview or [local Supabase](local-supabase-development.md). Let the owner try the batch before publication. Check mobile wrapping, answer order, timing and reveal text. For a voice playtest, read one card at a time with shuffled choices and wait for a reply before revealing the answer. Record rejected or revised IDs. |
| Release | Run `npm test` after corrections. Include a scoped forward migration for the approved cards. Guard edits against the expected old values, preserve existing scores and dealt cards, and verify the final counts. Keep full seed imports local. |

For the detailed report, run `node scripts/audit-question-bank.mjs --output question-audit.json` locally. The [audit](../scripts/audit-question-bank.mjs) checks frozen keys, duplicate and inverse fact candidates, answer clues and numeric balance. More than 45% of eligible numerical answers in one value rank is a blocker. A clean audit still needs human fact-checking.

## Editorial review queue

Phase 6 review on 18 December 2026 compared the prompts, correct answers and difficulties for all 16 cards with the live bank. They matched. Five pairs repeat a fact or give away an answer. Three ask different things about the same subject. The review covers overlap only. Verify replacement facts and sources separately before publication. The review left those 16 cards unchanged.

| Cards | Finding | Recommendation |
| --- | --- | --- |
| `science-078` and `geography-021` | Both ask for the largest ocean and give the same choices. | Keep the Geography card. Replace the Science prompt with a different medium fact. |
| `geography-054` and `geography-087` | Both identify the Dead Sea from the lowest exposed land elevation. | Retain the medium version. Replace the hard card with a different feature. |
| `entertainment-065` and `got_001` | Both locate King’s Landing on the same continent. Adding Winterfell leaves the answer unchanged. | Keep the dedicated category card and replace the Entertainment prompt. |
| `hp_040` and `hp_041` | The second prompt gives away the shared feather core when the first offers one feather option. | Keep `hp_040`. Replace `hp_041` with an unrelated medium fact. |
| `hp_033` and `hp_042` | The second card reverses Harry’s relationship to Sirius. Each prompt supplies the other answer. | Retain `hp_033` and replace `hp_042`. |
| `gaming-002` and `gaming-040` | Sega’s mascot and the character in Green Hill Zone require different clues. | Keep both for now. Consider widening the second card’s distractors. |
| `mcu_049` and `mcu_050` | Identifying a film heroine and matching a civilian name to an alias use separate clues. | Keep both. Avoid grouping them in a curated set. |
| `mcu_079` and `mcu_080` | The prompts refer to different films and events. The second asks for a mechanism but gives a location as the answer. | Keep the first and clarify the second in the next wording pass. |
