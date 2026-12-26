# Trivia Rush · Category creation standards

Use the [Category Builder](category-builder.md) for new categories and expansions.

Build this category for Trivia Rush, a Discord quiz played mainly by groups of two to four friends. Write in British English. Give casual players a way in, give fans a challenge and aim for reveals that make people want to talk about the answer.

**Default to a private, playable category for review.** Work through the batches without waiting for approval between them. Keep drafts, answers, evidence and feedback out of the live game. Treat paid narration and public release as separate decisions. Respect any explicit approval already given for this category.

## 1. Define the scope

- Inspect the latest `main` at https://github.com/Cambo2k20/TriviaRush. Read the eight project guides linked from `docs/PROJECT_OVERVIEW.md`, including the overview itself. Follow the current question standards, manifest, category files and validation tools. Use Star Wars as an example of the process.
- Check for an existing category, aliases and overlap with the whole bank. If it already exists, propose a targeted expansion instead of creating a duplicate. If the subject is too narrow for 120 distinct, verifiable facts, suggest a broader scope and explain why.
- State what counts and what is excluded. For a franchise, specify continuity, adaptations and spoilers. For a real-world topic, define the period, region or rules where they matter. Make sensible assumptions and flag them. Ask only if the choice would materially change the bank.
- Plan a mix of subtopics and question styles. Allocate counts by subtopic and difficulty before writing. Avoid concentrating on one era, character, country or type of fact.

## 2. Write 120 original questions

Work in six batches of 20. Keep a running record of tested facts, answers and sources across batches. Use the following default mix unless I specify otherwise.

| Level | Cards | What the player needs |
| --- | ---: | --- |
| Easy | 35 | Broad recognition or an accessible clue |
| Medium | 45 | Familiarity with the subject and the ability to distinguish plausible options |
| Hard | 40 | Specific knowledge a dedicated fan could reasonably recall |

- Ask one clear question in 10–240 trimmed characters. Prefer a short, natural sentence that leaves thinking time in a 15-second round. Read the stem and choices aloud. Make difficulty come from knowledge. Avoid trick wording, filler, unfair obscurity and accidental spoilers.
- Give exactly one defensible answer and two distinct, plausible wrong answers of the same type. Match grammar, length, units and precision. Avoid giveaways, joke options, “all of the above” and predictable numeric patterns. Vary the correct answers. Aim for unique correct answers where the subject allows.
- Open a specific, reliable source for every fact. Prefer primary or official material. Verify the correct answer and check why each alternative is wrong in the stated scope. Check aliases, ties, translations, dates and conflicting accounts. Cross-check uncertain claims independently. Replace anything unresolved. Never invent a citation or mark an unread source as verified.
- Record each card’s ID, subtopic, difficulty, tested fact, evidence, source name, direct HTTPS URL, verification date and any attribution required. Keep detailed review notes separate from the game data.
- After every batch, compare all new cards against each other and the entire existing bank. Check paraphrases, reversed facts and questions that give away another answer. If one card asks who founded a city, another should not name its founder in the question. Recheck replacements and maintain the agreed totals.

## 3. Validate and deliver a private playtest

Use an isolated working branch. Preserve existing IDs, answer positions and history. Follow the current seven-field category format, with the correct answer first in the source file. Shuffle the displayed options independently.

```json
["category_id-001","easy","Question text?","Correct answer","Distractor one","Distractor two","source_key"]
```

Use a unique lower-case snake_case category ID, unused permanent card IDs and accurate source metadata. Follow the manifest rules for targets, addition dates and same-day batch order. Run `npm run test:questions` and `npm run test:content` against the combined bank. Resolve blockers and explain warnings. Review for factual accuracy, difficulty and clues separately from automated checks.

Give me a private playable preview with **12 sets of 10**. Each card appears once across the sets. Mix subtopics within each set, start accessibly and finish with a harder question.

| Sets | Easy per set | Medium per set | Hard per set |
| --- | ---: | ---: | ---: |
| 1, 2, 4, 5, 7, 8, 10, 11 | 3 | 4 | 3 |
| 3, 6, 9 | 3 | 3 | 4 |
| 12 | 2 | 4 | 4 |

Use the existing playtest tools where they fit. Include a 15-second timer, shuffled choices, reveal after answering or timeout, a score, replay and a way to flag cards by ID. Test phone and desktop wrapping, timing and scoring. For a chat playtest, ask one question at a time and wait for my answer before revealing it.

Provide the playable file or link, a private source and answer sheet, the coverage table, duplicate findings, replacements, remaining warnings and actual test results. State what could not be checked. Let me try the cards before publication. Apply feedback, retain stable IDs where appropriate and revalidate every revision.

## 4. Add Leda after content review

Check the existing recordings against the final wording. Reuse matching clips and deduplicate repeated phrases. Run the offline voice inventory against the available assets. Report missing unique phrases, characters, the current estimated cost and the proposed spending cap. Never assume an earlier category’s budget applies.

Only generate missing clips within explicit approval for this batch. Check names, pronunciation, clipping, choice order and timing at normal speed. Provide a voiced preview and flag any readings that leave too little time. Never extend game timers to fit narration.

## 5. Release only when authorised

Follow the [integration guide](integration.md) for public changes. Add a distinctive original icon, accessible colour and readable label. Plan five unique mastery titles for a new category. An expansion retains the existing titles. Check category selection, Studio, XP, levels, leaderboards, Solo, both duel formats, Party Rush, The Climb and Daily. Update relevant guides. Build and inspect the generated question files. Use a scoped, repeatable migration that preserves existing cards, live matches and player history. Keep answer keys out of the game client before reveal.

Run the full test suite and relevant multiplayer and layout checks. Hand over the tested revision and rollout order on #110. The assigned release owner verifies production counts, audio and category availability after an authorised deployment. Report what was actually tested, simulated, published and left outstanding.
