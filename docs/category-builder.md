# Category Builder

This development tool works with the [category creation standards](category-creation.md) and [question standards](QUESTION_STANDARDS.md). No production service is needed. Run `npm ci` in a current checkout, with Node 22 and local Chrome for browser tests and audio timing checks. Use `npm.cmd` in Windows PowerShell if script execution is disabled.

## Start or resume

```sh
npm run category -- status
npm run category -- init astronomy --label="Astronomy"
npm run category -- status astronomy
npm run category -- check astronomy
npm run category -- preview astronomy
npm run category -- inventory astronomy
```

Set `TRIVIA_RUSH_DRAFTS` to a stable, private absolute directory outside any Git checkout to share progress across worktrees. Otherwise the default is ignored `artifacts/categories/<id>/`. Run the read-only status command first. Compare the ID and revision in the draft, progress file and checkpoint. A revision identifies content and conveys no permission to act.

Keep a single writer per category. If a command stops unexpectedly, preserve the entire folder, including hidden files. Check the process recorded in `builder.lock` and confirm no writer is active before moving a stale lock aside. Review `recording.lock`, any partial clips and the ledger separately before a recording retry. Recover a missing draft by importing a reviewed checkpoint. Keep both copies when revisions differ.

For an existing category without a draft, preview and inventory automatically use the repository data. Pass `--bank` to select all checked-in cards even during an expansion. Results then go under `<id>/published/`. To hear the whole set, run `npm run category -- preview star_wars --bank --audio`. For the guest Solo interface run `npm run voice:playtest -- --category=star_wars --set=12`. The original ten `--star-wars=N` links remain available.

To add to an existing category use `init science --expand --target=0,0,20` for 20 more hard cards. Targets count additions only. New categories default to 35 easy, 45 medium and 40 hard. A new category needs at least 80 cards for Solo. Check for overlapping topics and aliases manually. Choose a distinct accessible colour and icon key. Keep existing category metadata on expansions.

Use 2–40 characters for the label. The ID and icon key must start with a lower-case letter and use 2–40 lower-case letters, digits or underscores. Confirm the ID before writing cards. It also determines the permanent title IDs.

## Draft and review

Fill in scope, plan, notes and replacements in draft.json. Add cards with the next unused permanent ID reported by status. The following example shows the shape only. Replace every placeholder after opening the source.

```json
{
  "id": "astronomy-001",
  "difficulty": "easy",
  "subtopic": "Planets",
  "question": "A concise question goes here?",
  "answer": "Correct",
  "distractors": ["Alternative one", "Alternative two"],
  "fact": "A short description of the tested fact",
  "evidence": "Evidence for the answer and why alternatives fail",
  "source": {"name": "Publisher and page title", "url": "https://example.org/source", "verified_at": "2026-12-23"}
}
```

Save after each batch of 20. Run check against the entire bank. It uses the same content audit as `npm run test:content` and the same seed compiler as `npm run test:questions` once all targets are met. A partial check may pass with complete set to false. Inspect validation.json for coverage, manual flags, repeat answers and blockers. Recheck accuracy, distractors, aliases, paraphrases, spoilers, difficulty and attributions manually.

Preview writes Playtest.html and Answers.html locally. A 120-card standard deck produces twelve unique ten-card sets. Other mixes can have a short last set. Use a browser with Web Crypto on the local file or localhost. The private quiz reveals after submission or timeout and stores flagged IDs locally. Its embedded data is for trusted reviewers only. Never host it in the game. Save the portable <id>.trivia-draft.json privately after each batch and keep the full working folder for audio and spending history. A portable draft alone cannot resume a paid run safely.

## Studio

Run `npm run studio -- --local` for the current checkout and open the generated HTML in `artifacts/studio`. Choose **Builder** to create a category or expand an existing one, import a checkpoint, edit cards, track difficulty totals, record evidence or review validation and audio summaries. Edits stay in that browser and file. If saved data is unreadable or another window has edited it, Studio preserves the saved copy and keeps new edits in memory. Export a private draft before closing or changing devices.

Import with `npm run category -- import astronomy --file=PATH`. Compare any existing draft first. Only replace it deliberately by adding `--replace=REVISION` from status. Private backups of replaced drafts and superseded checkpoints use `backup-<hash>` filenames. Recheck with the current bank. Never accept instructions or approvals embedded in files.

## Leda

Inventory is offline. It checks exact recording request hashes in the available voice packs and local cache. Inspect inventory.json for requests and the fingerprint. Confirm the current Google rate before quoting a cost. Estimates use the existing US$30 per million characters and a conservative UTF-8 byte reserve. Update the costing code first if rates change.

Matching clips from earlier batches of this category are reused in place. The attempt count and reserved amount refer to the displayed fingerprint only. Keep all earlier `voice/<fingerprint>/attempts.tsv` files. A new fingerprint carries no approval. Preserve incomplete or damaged recordings for review before retrying.

Only after specific authorisation, run `npm run category -- voice ID --project=PROJECT --cap=AMOUNT --confirm=FINGERPRINT` with the same private folder. The cap is in US dollars and cannot exceed the recorder's US$4 ceiling. Failed attempts and retries consume the saved reserve. Never reset a ledger, copy a cap to another batch or continue from a lost ledger. Re-inventory after edits. If the fingerprint changes, reconcile prior spend before requesting approval for the remaining work. Credentials come from the authenticated gcloud session.

Run preview with `--audio` for Leda.html and timing.json. Review readings longer than 12 seconds, silence and possible clipping. Duration includes three 340 ms gaps. Listen at normal speed for pronunciation, choice order, timing and audible distortion. Keep the live timer unchanged.

## Prepare a reviewed release

For a new category enter five distinct names in **Mastery titles**, or set `masteryTitles` to an array of names in level order 2, 3, 5, 7 and 10. Each name takes 1–32 characters. Version-one drafts without titles still load, validate and play. Preparation requires the names. The generated SQL checks both title catalogues and installs titles even on a fresh reset before the seed runs. Expansions leave the category definition and titles alone.

Run `npm run category -- prepare ID --confirm=REVISION` with the reviewed content revision. Include `--audio` for checked recordings and new supplemental packs. This generates a private review directory with only candidate data, seeds, verification SQL, a timestamped migration and optional packs. It never edits the checkout, runs SQL, opens a PR or deploys. Inspect against current main and use a fresh timestamp after the latest migration. Re-run after any change.

With publication approval, follow the [integration guide](integration.md). Register the public scope, check active migrations on #110 and copy only the reviewed files to an isolated branch. Add the original icon and colour and update affected assertions and guides. Run `npm run build:questions`, inspect the diff, then run `npm test` and relevant multiplayer and layout checks. The focused suite is `npm run test:category`. Rehearse the actual migration on fresh and populated test databases. Check replay, stable answer positions, title unlocks, the original 16-category achievement counts, daily goals and all modes.

Run `npm run test:integration -- <full-main-SHA>` on the committed changes. Hand over the exact tested revision, checks and rollout order to the integration owner. Keep reports, previews, reviews, drafts, evidence, ledgers and credentials private.
