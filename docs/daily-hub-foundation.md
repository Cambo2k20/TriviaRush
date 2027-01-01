# Dailies · Rollout and recovery

## Agreed scope

- Two independent, account-based daily challenges: Daily Trivia and Daily Give or Take.
- Exactly five questions each, with five distinct categories, fixed for all players on a given UTC date.
- Separate private daily packs, independent of both existing banks and the existing server daily.
- The first schedule covers 30 December 2026 through 28 January 2027 UTC, with 30 packs and 150 questions per mode.
- One ranked attempt per permanent account, per mode, per day. Midnight UTC reset.
- Daily Trivia uses standard three-choice presentation, 15 seconds per question. Give or Take uses the existing numerical estimate slider and base grading, 20 seconds per question.
- The original modes, history, reward rules and gameplay remain unchanged.

## Foundation contract

The additive migration creates private packs and unique card/fact/prompt keys, immutable on insert, and a mode/date/account attempt table. Validation rejects exact normalised prompts, matching estimate fact keys and matching IDs from either ordinary bank at pack insertion. Cross-bank paraphrases and facts still require editorial review; future normal-bank imports must separately check the daily bank. The shared starting tick is chosen independently of answers. No question data is seeded by the migration. All pack/attempt storage stays private.

The authenticated public RPC `daily_hub_challenge` takes mode, action (view/start/answer/next), date, position and pick (option index or estimate tick). It rejects anonymous accounts and stale actions, supports safe retries, uses server time and stores a single attempt. The current question contains no answer, source or future questions; completed answers become visible in the review. Expired timers are reconciled by subsequent action. The caller must use the server deadline and not infer it from a local clock.

Trivia uses the existing server daily's 100 base points plus up to 20 speed bonus. Give or Take uses the existing estimate scoring function, up to 1,000 per answer. Neither daily mode grants coins or XP. The two modes have separate scoreboards.

## Gameplay integration

The Dailies mode entry is behind `TRIVIA_RUSH_CONFIG.dailyHubEnabled === true` (enabled for production, opt-in for local testing). An authorised isolated local database can be tested with `TRIVIA_RUSH_LOCAL_DAILY_HUB=1 npm run dev:local` after applying the three Dailies migrations in README order and loading approved private fixtures. The UI adapter clones the original Solo question card, shares its reveal markup logic and sends only daily actions; the standard Solo timer, voice, multiplier and scoring are not reused as authority. Its daily timer reflects the RPC deadline and ends by refreshing the server rather than submitting an invented answer.

Give or Take uses the existing R6 numeric dialog and EstimateStage/EstimateEntry/reveal controls, with one display seat and a separate daily RPC callback. The shared stage is cleared on exit and before switching back to a party. Revealed review records now carry the public question presentation fields so a reveal can resume after reload without leaking future questions. The feature uses the existing sound preference controls, but no new daily narration or paid recordings. Guests are directed to account sign-in; existing server daily access remains unchanged.

Both modes support resume, answer reveal and a personal result review. No replay or normal-bank fallback is offered for unavailable packs. The in-progress attempt survives closing the dialog; changing accounts clears the display and ignores stale requests.

## Daily standings and progress

The first mode tab displays a numbered UTC calendar and the date or ranked progress. On a fresh launch the client looks at today’s entries from `daily_hub_calendar`. A scheduled mode with no ranked finish opens the overview. Completed days, missing packs and guest sessions retain Solo. Opening the page does not start an attempt. An invitation, recovered game, manual choice or shared Discord launch takes priority. A late response can update the tab without moving the player. This navigation change is frontend only. To undo it, restore the prior assets and keep all Dailies migrations and records.

The Dailies tab opens a full page inside the game shell. Ready, resume, completed and unavailable states come from the two challenge reads. The header counts down to the next UTC reset using server time. The ranked date is fixed. The calendar opens historical practice only. The server daily keeps its own entry, scoring, rewards and history.

`public.daily_hub_standings(p_mode, p_scope, p_guild_id)` requires a permanent authenticated account. The private implementation filters finished attempts by date and mode, both directions of player blocks and account eligibility. Friends includes the viewer and accepted friends. Global includes eligible players. Server requires a current verified membership for the viewer and each included player. It reuses the existing Discord access flow and never accepts a guild ID alone. People with expired verification reappear after verifying again.

The response includes the first five scores plus the viewer's row when outside those five. Tied scores have the same rank. The viewer's Monday-to-Sunday calendar and streak count either completed mode once per UTC date. Yesterday's streak remains visible until the end of today. No personal review, answers or account identifiers appear in board rows.

## Past dailies

The weekly strip and the month view use server dates. A teal tick records a ranked finish, a purple loop records practice activity and a gold outline marks today. The selected date lists both modes independently. Published packs open at the next UTC midnight. No earlier packs are created to populate the calendar.

- `public.daily_hub_calendar(p_month)` returns this player's status by date and mode for a month, including boundary weeks up to today. It returns no questions, source material or future availability.
- `public.daily_hub_practice(p_mode, p_day, p_action, p_run, p_position, p_pick)` accepts only earlier published packs. Start opens or resumes a personal run. View reconciles a timeout. Answer and next take a position. Replay requires a completed run. All actions after start require the current run number.
- `trivia_private.daily_hub_practice_runs` stores the latest run per account, date and mode. Starting another run replaces the previous practice review. The ranked tables, streak, boards, sessions and rewards remain independent. Both endpoints require a permanent eligible account.

## Voice and feedback

Both ranked and practice games use the shared mixer and the current device's Leda preferences. A turn includes mode, UTC date, practice run and position. An answer, timeout, error or departure stops the reading. Hidden pages silence it. Only the current prompt and visible Trivia options are eligible. A stored result cannot trigger a new celebration.

Daily voice media is a separate release dependency. Keep the packs, catalogue, recording ledger and private listening page out of Git and the game. The client requests individual content-addressed MP3s from the project's `daily-voice` Storage bucket, using the same Supabase origin or Discord proxy as the game. Core modes keep their original static assets. A slow Daily recording can finish within six seconds of starting playback preparation. A single outstanding clip gets one retry from 1.2 seconds. Answering, muting and leaving cancel both requests immediately. Missing recordings still fall back to browser speech for the complete card where supported.

1. Inventory the verified schedule with [the same Leda recording requests](../scripts/voice/pack.mjs). Use only each card's prompt and the three displayed Trivia choices. Read all dates, deduplicate and include reused core clips in the Daily inventory. Check the new batch's spending approval before recording. Check timing, pronunciation and peak levels privately.
2. With publication approval, upload only the verified MP3s named by their recording hashes, with no manifest, dates or card associations. Use public file delivery with no client listing or write policies. Anyone with an exact URL can fetch that file. Verify every served file against the private inventory before releasing the client. Preserve earlier audio for calendar practice.
3. Check both games with Leda off, prompt only and choices enabled, a saved mute, reduced motion and a return from the background. Verify the first gesture starts Lounge on browsers that block autoplay. Test inside Discord separately. Rolling back the frontend leaves scores, schedules, history and the separate recordings intact.

## Verification

- `npm run test:daily-hub` runs disposable PGlite, DOM and local Chromium checks with synthetic fixtures. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to a usable Chromium executable to include the browser test.
- `node scripts/daily-hub/verify-packs.mjs <private-directory>` reads two files named `daily-trivia.json` and `daily-estimate.json`. Each must contain a mode and 30 ordered packs with a one-based day_index and five cards. This command checks all 60 attempts and standings in temporary transactions, then inserts the whole schedule together to check uniqueness. It never connects to a hosted project or changes the input files.
- Run `npm test` and the repository integration check before handover. Local fixtures do not establish real Discord, device or hosted behaviour.

## Deployment and recovery

1. Keep the previous build and source revision available. For a fresh installation apply all three additive migrations in README order. For an existing Dailies installation apply only `20261230150000_daily_hub_practice.sql` before serving the new assets. Leave existing packs and ranked attempts in place. No Edge Function or rewards switch changes are required.
2. For a new schedule, validate the complete reviewed schedule against the target banks in a rolled-back transaction. Load the approved pairs in a single statement. Check that each day has exactly two packs and ten cards. Keep drafts, test accounts and previous environment scores out of the release.
3. Enable the production runtime flag and verify the served version on the Worker and Discord proxy. Existing sessions may need to relaunch. Future schedules need fresh approval. Continue monitoring real attempts and membership verification.
4. To restore the previous frontend, redeploy the pre-release assets or use the last good Worker deployment. If later work has shipped, turn off `dailyHubEnabled` and update the runtime asset version instead. Keep the published migrations, private packs and results. The old frontend has no dependency on the new functions. For a practice-only rollback, restore the previous frontend. If the practice server must also stop, revoke authenticated execution on `daily_hub_calendar`, `daily_hub_practice` and their two private handlers in a transaction. Leave the ranked and standings grants alone. Re-enable only those grants after verification. Never undo unrelated play, purchases or account activity to roll back this feature.
