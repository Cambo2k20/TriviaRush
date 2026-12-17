# Trivia Rush: Independent Project Assessment

**Date:** 17 December 2026
**Code assessed:** commit `8d88ab8`, "Make Discord identity sharing opt-in and add player safety controls (#64)"
**Scope:** the whole repository: frontend, Supabase schema and functions, Edge Functions, question bank, tests, CI and deployment config

> **How to read this report.** Each finding carries a label:
> - **[Confirmed]**: I reproduced it with a test, a script or a screenshot, or the code path is unambiguous.
> - **[Likely]**: the code path is clear, but I couldn't run it against the live services.
> - **[Unknown]**: it depends on production state I couldn't see.
>
> File references are `path:line` at commit `8d88ab8`. "Baseline" means `supabase/migrations/20260718172854_remote_schema_baseline.sql`.

---

## Contents

- [At a glance](#at-a-glance)
- [How I assessed it](#how-i-assessed-it)
- [1. How the project works](#1-how-the-project-works)
- [2. Bugs and broken functionality](#2-bugs-and-broken-functionality)
- [3. Gameplay and enjoyment](#3-gameplay-and-enjoyment)
- [4. Question bank](#4-question-bank)
- [5. UI review](#5-ui-review)
- [6. Technical assessment](#6-technical-assessment)
- [7. Thirty feature ideas](#7-thirty-feature-ideas)
- [8. Scores](#8-scores)
- [9. Roadmap](#9-roadmap)
- [10. Final questions](#10-final-questions)
- [Appendix A: Test results](#appendix-a-test-results)
- [Appendix B: Read-only checks to run against production](#appendix-b-read-only-checks-to-run-against-production)

---

## At a glance

Trivia Rush is more solid than most hobby games.

- **Backend:** genuinely good. Scoring is server-authoritative. Every write goes through `SECURITY DEFINER` functions with a locked `search_path`, under row-level security (RLS). Overdue solo runs are finalised by a cron job. All 13 automated suites pass.
- **Visuals:** the identity is distinctive and consistent: navy and yellow, neon category icons, chunky rounded type.
- **Questions:** the bank is clean, balanced and sourced, with 1,450 questions across 14 categories.

The biggest weaknesses are game feel and social friction, not infrastructure:

- Friends appear as "Player 3f9a2b1c".
- Adding a friend means swapping four-digit account numbers.
- The only multiplayer is one against one.
- A wrong answer never highlights the right one.
- The daily challenge is an untimed five-question quiz that most friends will tie on.

A handful of real bugs undermine trust in results:

- The History tab can count a forfeit as a win.
- A finished duel reopens on the next launch.
- Reloading mid-run locks you out of solo for up to a minute.
- A phone that sleeps in the last 12 seconds of a duel forfeits, even when well ahead.

The biggest opportunity is a **party room for everyone in the Discord call**. Discord Activities are built for groups, and the current one-against-one, room-code model doesn't use that.

| Area | Score |
|---|---|
| Gameplay | 6 |
| Multiplayer | 5 |
| Replayability | 5 |
| Question quality | 6 |
| Social features | 5 |
| Visual design | 8 |
| User experience | 6 |
| Reliability | 6 |
| Code quality | 6 |
| Security | 8 |
| Maintainability | 5 |
| **Overall enjoyment potential** | **8** |

Justifications are in [section 8](#8-scores).

**Five most important fixes** (details in [section 2](#2-bugs-and-broken-functionality)):
1. Stop the forfeit rule overriding a winning score, and record forfeits as losses in History (B3, B2).
2. Give players real names again: limit the blanket alias rename and add a name prompt (B13).
3. Highlight the correct answer after a wrong answer or a pass (B7).
4. Clear finished duels from saved state, and let solo runs resume after a reload (B1, B8).
5. Shuffle answer positions per run and fix the "middle number" tell (Q1, Q2 in [section 4](#4-question-bank)).

**Five most exciting features** (details in [section 7](#7-thirty-feature-ideas)):
1. A party room for 3–8 players, built on the Discord Activity instance.
2. Daily Challenge 2.0: timed, with answer reveals, a speed tie-break and a shareable result grid.
3. One-tap challenges to people in the same Activity, with no account numbers.
4. Rivalry records ("You 12–9 Sam") and "your score was beaten" alerts.
5. Friend-written server question packs.

---

## How I assessed it

**What I read**
- Every frontend module: `app.js` (5,589 lines) and 12 companion scripts, `index.html` and 13 stylesheets.
- All 14 Supabase migrations, including the 6,989-line baseline.
- Both Edge Functions, `supabase/config.toml`, `supabase/seed.sql` and the SQL phase scripts.
- The build, test and capture scripts, both GitHub workflows and the docs.

**What I ran**
- Every suite in `npm test`, plus the two Deno tests that aren't in `npm test`. I ran them in a copy of the repository, because `test:database` temporarily writes SQL files into the repo root. All passed ([Appendix A](#appendix-a-test-results)).
- `test:solo-cron` needs a Docker daemon, which this environment doesn't have, so I didn't run it. It does run in CI.

**Question bank analysis**
- I wrote my own scripts over `data/categories/*.json` to check for duplicates, near-duplicates, guessability tells, wording and sources.
- I simulated repeat rates using the real selection rules from the SQL.

**UI review**
- I built the site, served it locally and drove it with Playwright at three viewports: desktop 1280×800, mobile 390×844, and 1024×576 to mimic a landscape Discord Activity.
- The Supabase client was replaced with a mock returning realistic data. Layout and flows are real; the data is not. 55 screenshots in total.
- I didn't capture duel game screens or the daily challenge in Discord. Those were reviewed from code.

**What I did not do**
- **Load the live site.** On a first visit, `getBrowserPlayer` calls `signInAnonymously()` (`app.js:562-572`), which would create a user in your production project. The sandbox's network rules also block the host.
- Query production Supabase.
- Run anything inside Discord.
- Change any file other than creating this report.

[Appendix B](#appendix-b-read-only-checks-to-run-against-production) lists read-only queries that settle the [Unknown] items.

---

## 1. How the project works

### 1.1 Architecture

```
 Discord client (Activity iframe, *.discordsays.com)       Browser / installed PWA
          │  Embedded App SDK (vendor/discord-embedded-app-sdk.js)        │
          ▼                                                               ▼
 Static site on Cloudflare Workers static assets (dist/, built by scripts/build-cloudflare.mjs)
          │  supabase-js (vendor/supabase.js); inside Discord via the /supabase-api URL mapping
          ▼
 Supabase
   Postgres:  26 public tables + 10 in trivia_private, about 100 SQL and plpgsql functions
              RLS on tables, writes only through RPCs (SECURITY DEFINER, search_path '')
              pg_cron: finalise-overdue-solo-runs (every minute), trivia-player-privacy (hourly)
              Realtime publication: duel_matches, duel_live_progress, notifications
   Auth:      anonymous (web guests), email + password (web accounts), Discord (via a magic-link token)
   Functions: discord-auth (OAuth code exchange to session), dispatch-notifications (web push + Resend email)
```

### 1.2 Frontend

- **No framework, no bundler.** Plain JavaScript in IIFEs. `index.html` loads 14 scripts in a fixed order (`index.html:1095-1108`) and 13 stylesheets (8,832 lines of CSS). The stylesheets include patch layers such as `mobile-home-hotfix.css`, `mobile-shell-polish.css` and `discord-responsive.css`.
- **`app.js` does almost everything.** One closure holds all state (`state`, `elements`) and every flow: auth, profiles, solo, live and turn-based duels, social, leaderboards, notifications, voice input and output, and audio.
- **Redesigns were layered on rather than merged in.**
  - `social-rpc-bridge.js`, `progression-ui.js` and `category-progression-ui.js` each wrap `supabase.createClient` and `rpc` to watch responses.
  - `social-redesign.js` and `home-redesign.js` re-render from the legacy DOM. For example, `findLegacyRow` (`social-redesign.js:583-591`) matches rows by display name and account number.
- **Cache-busting is manual**, with query strings such as `app.js?v=43`.
- **Dead code:** `questions.js` (the legacy `window.TRIVIA_QUESTIONS`) is no longer loaded, and `shuffle()` (`app.js:5533`) is never called.

### 1.3 Hosting and deployment

- **Cloudflare.** `wrangler.jsonc` serves static assets from `./dist` with SPA fallback and `preview_urls: false`. There is no Worker script and no `_headers` file. `scripts/build-cloudflare.mjs` copies an allowlist of 40 files into `dist/`, and `test:cloudflare` checks it.
- **Database changes are applied by hand.** You use `supabase db push` or the SQL editor (`supabase/sql/README.md`, `docs/`). The question seed (`supabase/sql/phase-5-question-seed.sql`) is also run by hand.
- **Edge Function deploys:** `.github/workflows/deploy-notification-function.yml` deploys `dispatch-notifications` and sets its secrets.
- **CI:** `.github/workflows/verify.yml` runs the suites on pull requests to `main` and on pushes to `phase-5-foundation`. On pull requests it also commits a regenerated `index.html` back to the branch (`verify.yml:124-134`).

### 1.4 Database

- **Identity:**
  - `profiles`: display name, plus an account number from a sequence starting at 1000.
  - `discord_links`: Discord ID, handle and name, plus `share_handle_since` consent.
  - `player_stats`.
- **Questions:** `question_categories`, `trivia_questions`, `game_modes`.
- **Solo:** `game_runs`, `game_run_questions`, `game_run_answers`. There is also a legacy `game_sessions` table.
- **Duels:** `duel_matches`, `duel_players`, `duel_match_questions`, `duel_answers`, `duel_live_progress`.
- **Social:** `friendships`, `notifications`, `notification_preferences`, `notification_deliveries`, `push_subscriptions`.
- **Progression:** global XP and per-category mastery, each as a ledger plus an aggregate plus thresholds:
  - `global_xp_awards`, `player_global_progress`, `global_level_thresholds`
  - `category_xp_awards`, `player_category_progress`, `category_level_thresholds`
- **Private schema (`trivia_private`):** the daily challenge tables (`daily_server_challenges`, `daily_server_attempts`, `daily_server_members`), plus `player_blocks`, `player_reports`, `account_requests`, `departed_scores` and the backfill bookkeeping tables.

Clients can't write tables directly; every write is an RPC. Stats and XP are applied by triggers when a run or match completes. The legacy score RPC `submit_game_result` is revoked (the test suite checks `legacy_score_rpc_closed: true`).

### 1.5 Discord integration and auth

**Inside Discord:**
1. `initDiscordSdk` (`app.js:53-65`) waits up to 10 seconds for `discordSdk.ready()`.
2. `signInWithDiscord` (`app.js:67-95`) calls `authorize` with `prompt: "none"` and `scope: ["identify"]`, then posts the code to the `discord-auth` Edge Function.
3. `discord-auth` (`supabase/functions/discord-auth/index.ts`):
   - exchanges the code with Discord and reads `/users/@me`
   - finds or creates a Supabase user with a synthetic email (`discord-<id>@triviarush.internal`)
   - returns a magic-link `token_hash`
4. The client calls `verifyOtp` and gets a permanent session. If anything fails, `resolveDiscordPlayer` (`app.js:97-128`) offers Retry or Continue as guest.

**Things to know:**
- The app never calls `discordSdk.commands.authenticate`. SDK commands that need an authenticated session (participant lists, rich presence, invites) are therefore unavailable today. Several features in [section 7](#7-thirty-feature-ideas) depend on this.
- **Outside Discord:** the first visit creates an anonymous session (`app.js:562-572`). It can be upgraded to an email and password account (`app.js:1259-1640`), which unlocks friends and duels.
- **Daily challenge:** it requests `guilds.members.read` only when needed (`daily-server.js:151-153`) to prove server membership. The proof lasts one hour (`20261206054659_daily_server_challenges.sql:42`).

### 1.6 Game logic and scoring

**Solo "Rush"** (`rush_60` in `supabase/seed.sql`): 60 seconds, up to 80 questions, three options each.

**Scoring** happens on the server, per answer:
- Correct answer: `round((100 + speed_bonus) × multiplier)`.
- Speed bonus: `max(0, 100 − floor(ms / 60))`, which decays linearly to zero at 6 seconds.
- Multiplier: 1.0 for streaks 1–3, 1.5 for 4–6, 2.0 for 7–9, 2.5 for 10–12, and 3.0 from 13.
- Maximum per question: 600.
- A wrong answer or a pass scores 0 and resets the streak.
- The next question unlocks 850 ms after an answer.

**Duels:**
- *Live* duels last 30, 60 or 90 seconds. Both players get the same questions in the same order, at their own pace.
- *Turn-based* duels: each player plays the same set privately, any time before the deadline.
- Results are decided by `trivia_private.finalise_duel` (baseline `:4800`).

**Daily server challenge:** five questions and one attempt. The score is correct answers out of five, ranked per Discord server.

**XP:** a global level plus per-category mastery, both awarded by triggers.

### 1.7 Question bank pipeline

- **Source:** `data/questions.json` (manifest and targets) plus `data/categories/<id>.json`.
- **Build:** `scripts/build-question-seed-core.mjs` validates the bank (distinct answers, unique prompts, difficulty targets). It sets the correct answer's position as `globalIndex % 3` (`:273`), so positions are balanced (484/483/483) but **fixed forever** for each question.
- **Seed:** `npm run build:questions` writes `supabase/sql/phase-5-question-seed.sql`, which you run by hand.
- **Audit:** `scripts/audit-question-bank.mjs` (`test:content`) flags ambiguity, sensitive topics and broad sources. It reported 149 ambiguity flags, 136 sensitivity flags and 0 blockers.

### 1.8 Multiplayer

- **The server is authoritative.** Questions, timing, correctness and scores live in Postgres; the client only renders.
- **Live duels use Realtime and polling together.** They subscribe to Realtime changes on `duel_matches` and `duel_live_progress`, and they also poll `get_duel_state` every second (`app.js:4871-4872`).
  - Each poll doubles as the heartbeat: it updates `last_seen_at` (`20261206041858_live_duel_admission_and_score_privacy.sql:531-535`).
  - A poll after the end time finalises the match (`:522-524`).
- **Opponent correctness stays hidden during a match.** The test suite checks `opponent_correctness_private`.
- **Invites:** a room code or link (`?duel=CODE`), or an account number; a turn-based link (`?challenge=<id>`); and notifications through Realtime, web push and email.

### 1.9 Tests

- **13 Node suites.** They include:
  - PGlite-backed SQL suites: `test:database`, `test:baseline` and the six progression suites
  - jsdom frontend smoke tests (327 checks)
  - content checks
  - a Cloudflare build check
- **Two Deno tests aren't run by anything.** `tests/discord-daily-access.test.ts` and `tests/player-privacy.test.ts` are in neither `npm test` nor CI. Both pass.
- **Gaps:**
  - No test drives two real clients through a live duel.
  - No test covers the `discord-auth` function's account-creation path.
  - CI captures screenshots (`scripts/capture-social-redesign.mjs`) but never compares them.

---

## 2. Bugs and broken functionality

Severity reflects impact on a friend group, not on a business. **High** means players will notice it regularly or it changes results. **Medium** means it's noticeable or confusing. **Low** is polish.

### Summary table

| ID | Area | Finding | Severity | Label |
|---|---|---|---|---|
| B1 | Duels | A finished duel reopens on the next launch | High | Confirmed |
| B2 | Duels / History | A forfeit is shown and counted as a win when the forfeiting player was ahead | Medium | Confirmed |
| B3 | Disconnects | Being away for the final 12 seconds forfeits a duel you're winning | High | Confirmed rule, Likely in practice |
| B4 | Duels | There is no way to leave a live duel, and guests can't leave the waiting room | Medium | Confirmed |
| B5 | Abandoned matches | A live duel that both players leave is never finalised | Medium | Confirmed |
| B6 | Disconnects | A stalled request can freeze the duel screen | Low | Likely |
| B7 | Solo / scoring | A wrong answer never highlights the correct option | High | Confirmed |
| B8 | Solo | A reload mid-run blocks new runs for up to 60 seconds, with a raw database error | Medium | Confirmed |
| B9 | Solo | Voice answers can select the wrong option | Medium | Confirmed |
| B10 | Solo | Key labels (A/B/C) don't match the keys that work (1/2/3) | Low | Confirmed |
| B11 | Scoring | Pass is strictly worse than guessing | Low | Confirmed |
| B12 | Scoring | Network round trips count against the speed bonus | Low | Confirmed |
| B13 | Profiles | Everyone becomes "Player 3f9a2b1c" | High | Confirmed in code, Unknown if applied |
| B14 | Discord auth | A partial failure on first sign-in can lock a Discord user out permanently | Medium | Likely, rare |
| B15 | Profiles | `alert()` used during profile setup | Low | Assumption |
| B16 | Friends | Friends are added only by four-digit account number | Medium | Confirmed |
| B17 | Friends | Presence never shows | Low | Confirmed |
| B18 | History / stats | History totals are computed from the last 30 matches only | Low | Confirmed |
| B19 | Invitations | Push and email links open the old GitHub Pages site | Medium | Likely |
| B20 | Daily | Scores are out of five and ties are listed by account number | Medium | Confirmed |
| B21 | Daily | Membership expires hourly and re-verification shows Discord's consent dialog | Medium | Confirmed |
| B22 | Daily | No answer feedback, no timer, random difficulty | Medium | Confirmed |
| B23 | Leaderboards | The duel ranking rewards volume | Low | Confirmed |
| B24 | Progression | XP and level-ups are hidden on the results screen | Medium | Confirmed |
| B25 | Loading / errors | Developer error messages, spinners that never stop, no retry | Medium | Confirmed |
| B26 | Mobile / desktop | Desktop home clips its panels; leaderboard footer overlaps rows | Low | Confirmed |
| B27 | Saving data | Every first web visit creates an anonymous auth user | Low | Confirmed |
| B28 | Copy | Stale "Phase 2/4A", GitHub Pages and heartbeat text | Low | Confirmed |

**Account switching is in good shape.** Async responses are discarded after an account change using `state.accountVersion`, and saved duel state is cleared on switch (`app.js:455-467`). I found no bug there.

**Saving answers is also solid.** Every answer is stored on the server as it happens. Overdue solo runs are finalised by cron and at the next start (`20261128194446_profile_writes_and_solo_recovery.sql:63-68`). Saving the result retries four times (`app.js:2960-3018`).

### Duels, disconnects and abandoned matches

**B1. A finished duel reopens on the next launch.** [Confirmed] High
- **Cause:**
  - `enterDuelRoom` saves `triviaRushActiveDuel` to localStorage (`app.js:4850-4855`).
  - `showDuelResults` calls `stopDuelRuntime(false)` (`app.js:5170`), which keeps the saved duel (`app.js:5221-5228`).
  - On launch, `handleDuelLink` re-enters any saved duel (`app.js:3847-3857`).
  - Only the two results buttons ("Create rematch" and "Friends & history") clear it, because they go through `openSocialScreen` and then `stopDuelRuntime()` (`app.js:3889`, `app.js:2024`).
- **In normal play:** you finish a duel and close the Activity from the results screen, or tap Solo, the logo or Leaderboard. The next evening, the game opens on yesterday's "You win!" screen instead of the menu.
- **Fix:** call `localStorage.removeItem("triviaRushActiveDuel")` in `showDuelResults`, and when `refreshDuelState` sees a completed or cancelled match.

**B2. A forfeit can be shown and counted as a win.** [Confirmed] Medium
- **Cause:**
  - `finalise_duel` stores the outcome `'forfeit'` for the absent player (baseline `:4866-4875`).
  - `normaliseOutcome` (`social-redesign.js:1013-1015`) turns `forfeit` into **win** whenever `player_score >= opponent_score`.
  - The History summary (`social-redesign.js:879-885`) then counts it in wins and win rate.
- **In normal play:** your phone locks near the end of a duel you were winning. The results screen correctly says "Connection forfeited", but History lists the match as a WIN and adds it to your wins. The duel leaderboard counts it as a loss, so two screens disagree about your record.
- **Fix:** map `forfeit` to `loss`, or show a separate "Forfeit" chip.

**B3. Being away for the final 12 seconds forfeits a duel you're winning.** [Confirmed rule, Likely in practice] High
- **Cause:**
  - `finalise_duel` (baseline `:4861-4875`) gives a forfeit to any player whose last heartbeat is older than `ends_at − 12 seconds`, provided the opponent was present. The forfeit rule is checked before the score.
  - The heartbeat is the one-second `get_duel_state` poll.
  - The comment above the rule ("Clients heartbeat every five seconds") is out of date.
- **In normal play:** on Discord mobile, switching apps to answer a message, taking a call or letting the screen lock suspends the webview. Polling stops, and a player 2,000 points ahead loses by forfeit. A network drop near the end has the same effect.
- **The rule doesn't earn its harshness.** The match timer is on the server, so someone who is away already can't add points. The forfeit only punishes them further.
- **Fix:** decide by score unless the absent player was away for most of the match (for example, no answers and no heartbeat for over 30 seconds). Alternatively, award a forfeit only to a player who was also behind.

**B4. There is no way to leave a live duel.** [Confirmed] Medium
- **Cause:**
  - `showHome` refuses to leave the countdown, game, duel waiting and duel game screens (`app.js:5246-5249`).
  - Only the host sees Cancel on the waiting screen (`app.js:4863`).
  - The duel game screen has no Leave button.
- **In normal play:** a guest who joined the wrong room, or anyone who needs to stop, has to close the whole Activity, and B1 then brings the duel back next time.
- **Fix:**
  - A "Leave match" button with a confirmation, calling a new `leave_duel` RPC that records a loss.
  - A "Leave room" button for guests on the waiting screen.

**B5. A live duel that both players leave is never finalised.** [Confirmed] Medium
- **Cause:**
  - Live duels are only finalised lazily, when `get_duel_state` or `submit_duel_answer` runs after the end time (baseline `:1298-1299`, `:2998`).
  - The cron job `finalise-overdue-solo-runs` covers solo runs only (`20261128202202_finalise_overdue_solo_runs.sql:3`).
  - `get_duel_invitations` lists only waiting rooms (baseline `:1121-1123`), so nothing surfaces the stuck match.
- **In normal play:** both players close the Activity before time runs out. The match stays `active` forever, with no result, no History entry and no XP. Today B1 sometimes "fixes" this by accident, because the saved duel finalises it on the next launch.
- **Fix:** add a one-minute cron job that finalises live duels past `ends_at`, mirroring the solo job.

**B6. A stalled request can freeze the duel screen.** [Likely, rare] Low
- **Cause:** `refreshDuelState` sets `duelRefreshPending` and clears it only after the RPC resolves (`app.js:4900-4914`). The RPC has no timeout.
- **In normal play:** a request that hangs during a mobile network handover makes every later poll and Realtime event return early, so the screen stops updating until that request finally settles.
- **Fix:** add `.abortSignal(AbortSignal.timeout(4000))` to the RPC builder, or reset the flag after a few seconds.

### Solo, scoring and input

**B7. A wrong answer never highlights the correct option.** [Confirmed] High (game feel)
- **Cause:** `selectAnswer` adds `correct` or `wrong` only to the button you pressed (`app.js:2694-2700`). The right answer appears only as text ("The answer was X.") for the 850 ms gap before the next question. A pass shows no answer button at all.
- **In normal play:** players miss the right answer most of the time. That removes the learning moment and the "oh, of course" banter, and makes the bank's mistakes impossible to spot.
- **Fix:**
  - Highlight the correct button in green; the server already returns `correct_answer`.
  - Keep the reveal for about 1.5 seconds after a wrong answer. This means raising `next_question_at` in `submit_solo_answer` when the answer is incorrect.

**B8. A reload mid-run blocks new runs for up to 60 seconds.** [Confirmed] Medium
- **Cause:**
  - Only duels are saved for resume; solo state lives in memory.
  - `start_solo_game` raises `Player already has an active game` while the previous run hasn't reached its end time (`20261128194446_profile_writes_and_solo_recovery.sql:70-76`).
  - `startGame` runs after the 3-2-1 countdown and shows the raw error (`app.js:2503-2510`). The screenshot `desktop-17-start-failed` shows it in red above the start card.
- **In normal play:** Discord mobile reloads the Activity after an app switch, or someone refreshes. They press Start, sit through the countdown and get bounced with a database message.
- **Fix:**
  - Add `get_active_solo_run` and resume into the remaining time, since the server holds all the state.
  - Or add an "abandon run" RPC that finalises the old run immediately.
  - Either way, use friendly copy.

**B9. Voice answers can select the wrong option.** [Confirmed in code] Medium, for voice users
- **Cause:** `processVoiceAnswer` (`app.js:5444-5480`) has two problems:
  - **Number words are checked before answer text.** Saying "three" for the option *Three* selects the third option, whatever it is. Many Sport questions have number-word options (sport-029: Three, Two, Four). The same happens with *One Direction*, *The Two Towers* or *First World War*.
  - **Matching is by substring in both directions** (`spoken.includes(answer) || answer.includes(spoken)`). A misheard fragment such as "an" or "the" matches the first option containing it. A wrong pick ends the streak.
- **Fix:**
  - Match option text first, on whole words.
  - Treat number words as positions only when no option matches.
  - Ignore transcripts shorter than three characters.

**B10. Key labels don't match the keys that work.** [Confirmed] Low
- **Cause:**
  - Solo answer buttons are labelled A, B and C (`app.js:2637`), but only 1, 2 and 3 work (`app.js:5281`).
  - Duel buttons are labelled 1, 2 and 3 (`app.js:5024`).
  - How to play says "press 1, 2 or 3".
- **Fix:** accept both A/B/C and 1/2/3 everywhere, and use one label style.

**B11. Pass is strictly worse than guessing.** [Confirmed] Low, design
- **Cause:** a pass scores 0 and resets the streak, just like a wrong answer. `test:database` checks `pass_counted_incorrect: true`.
- **In normal play:** a blind guess has a one-in-three chance of points, so a player who knows the rules should never pass. The button is a trap for new players.
- **Fix:** let a pass keep the streak but cost time (for example, a two-second penalty, enforced on the server), or remove the button.

**B12. Network round trips count against the speed bonus.** [Confirmed in code] Low
- **Cause:** `get_current_solo_question` starts the question's clock when the request reaches the server (baseline `:1042-1046`), not when the question is drawn on screen. The return trip, the render and the submit trip all count. Live duels work the same way (baseline `:1322-1326`).
- **Impact:** small, about 2–4 of the 100 bonus points per question. It's systematic, though, and in a duel it favours the player on the better connection.
- **Fix:** subtract a fixed grace period (for example 250 ms) before computing the bonus.

### Profiles, names and Discord sign-in

**B13. Everyone becomes "Player 3f9a2b1c".** [Confirmed in code; Unknown whether applied to production] High, for social play
- **Cause:**
  - New Discord accounts are named `"Player " + 8 hex characters` (`supabase/functions/discord-auth/index.ts:28`).
  - The newest migration renames **every** Discord-linked profile to a random alias (`20261217220024_player_privacy.sql:390-412`). The comment says it targets "previously copied Discord names", but the loop runs over all `discord_links` rows, so players who chose their own names are renamed too.
  - Discord usernames are now hidden unless each player opts in (`player-privacy.js:42`).
  - Players can rename in Account (`index.html:808-839`), but nothing prompts them to.
- **In normal play:** the leaderboard, friends list, invitations and daily board fill with hex aliases. Friendly rivalry needs to know who is who.
- **Fix:**
  - If the migration hasn't run yet, limit the rename to profiles whose `display_name` equals their stored Discord name.
  - Add a one-time "Choose your game name" prompt for anyone still on an automatic alias.
  - Consider showing Discord display names to accepted friends only. That keeps your privacy intent and restores recognisability.

**B14. A partial failure on first Discord sign-in can lock a user out permanently.** [Likely, rare] Medium
- **Cause:** the new-user path in `discord-auth` runs `createUser`, then `createProfileWithRetry`, then the `discord_links` insert (`index.ts:194-218`), with no compensation if a later step fails.
- **What happens:**
  1. One of the later steps fails.
  2. On the next launch there is still no link, so the function calls `createUser` again with the same synthetic email.
  3. That fails because the email already exists, and the function returns 500.
  4. Steps 2 and 3 repeat on every later launch.
- **When it can happen:** two simultaneous first launches (a double tap, or two devices) can hit the same path.
- **Fix:** when `createUser` reports that the user exists, find the user by email and finish the profile and link, so the path is idempotent. Appendix B has a query that finds any orphaned accounts.

**B15. `alert()` in profile setup.** [Assumption] Low
- **Cause:** `ensurePlayerProfile` and its neighbours use `alert()` (`app.js:615, 645, 655, 716`).
- **Risk:** inside Discord's sandboxed iframe, browser dialogs may be suppressed or look out of place.
- **Fix:** use the existing status line.

### Friends and invitations

**B16. Friends are added only by account number.** [Confirmed] Medium (friction rather than a bug)
- **Cause:** "Add a friend" takes a four-digit number (screenshot `desktop-13-online-friends`). Combined with B13, players can't recognise each other either. Nothing lists the people in this Activity or server.
- **Fix:**
  - Short term: show your own number with Copy and Share buttons.
  - Proper fix: feature 2 in [section 7](#7-thirty-feature-ideas), a list of Activity participants.

**B17. Presence never shows.** [Confirmed] Low
- **Cause:** `getFriendPresence` reads `presence_status` and `is_online` (`social-redesign.js:998-1006`), but no SQL function returns either field (I searched all migrations). Friends always read "Friend · #1004" unless a match with them is active.
- **Fix:** return "Playing now" or "Played today" from `get_social_dashboard` using `last_seen_at`, or remove the dead branches.

**B18. History totals use only the last 30 matches.** [Confirmed] Low
- **Cause:** `loadSocialData` and `loadDuelHistory` request `p_limit: 30` (`app.js:3932-3936`, `app.js:4648-4652`), and the summary counts those rows (`social-redesign.js:879-885`).
- **Impact:** once you've played more than 30 matches, "Total matches" sticks at 30 and the win rate reflects only recent form.
- **Fix:** return all-time totals from the server, and keep the list paginated.

**B19. Push and email links open the old GitHub Pages site.** [Likely] Medium
- **Cause:** `SITE_URL` defaults to `https://cambo2k20.github.io/TriviaRush/` (`supabase/functions/dispatch-notifications/index.ts:27`), and the deploy workflow sets exactly that value on every deploy (`deploy-notification-function.yml:25` and `:55`).
- **In normal play:** a friend taps "You've been challenged" and lands on the GitHub Pages copy (an old build, or a 404), not the Cloudflare site. The service worker focuses an existing tab only if the origins match (`sw.js:28-33`), so it opens a new one.
- **Fix:** set `SITE_URL` to the workers.dev URL in the workflow.

### Daily challenge

**B20. Daily scores are out of five, and ties are listed by account number.** [Confirmed] Medium
- **Cause:** the score is the count of correct answers. The board uses `rank()` and orders ties by `account_number` (`20261206054659_daily_server_challenges.sql:111-112`).
- **In normal play:** with five mostly easy-to-medium questions, most friends score 4 or 5. Ties are the norm, and the oldest account is always listed first.
- **Fix:** time each question and use points (as in solo) or total time as the tie-break.

**B21. Membership expires every hour.** [Confirmed] Medium
- **Cause:** verification lasts one hour (`daily_server_challenges.sql:42`), and the verify call uses Discord's default prompt (`daily-server.js:151-153`).
- **In normal play:** players who come back on another day are asked to verify again and may see the Discord consent dialog each time.
- **Fix:** keep membership for 30 days, or until a check fails. When it lapses, re-verify automatically with `prompt: "none"`, which skips the dialog for a scope the user already granted.

**B22. No answer feedback, no timer, random difficulty.** [Confirmed] Medium
- **No feedback:** the next question appears without saying whether you were right (`daily-server.js:96-110`), even though the pack already stores the correct answer.
- **No timer:** it's easy to search for answers.
- **Random difficulty:** the pack takes one random question from each of five random categories, with no difficulty mix (`daily_server_challenges.sql:53-74`). One day can be five hard questions.
- **Discord only:** outside Discord, the dialog only says "Open Trivia Rush in a Discord server…" (`daily-server.js:134-138`).
- **Fix:** see Daily Challenge 2.0 in [section 7](#7-thirty-feature-ideas).

### Leaderboards, progression and stats

**B23. The duel ranking rewards volume.** [Confirmed] Low
- **Cause:** `duel_rankings_v2` ranks by wins first (baseline `:4730-4736`).
- **Example:** a player with 40 wins from 100 matches outranks one with 30 wins from 35.
- **Fix:** rank by an Elo rating, or by win rate with a minimum number of matches, and show W–L.

**B24. XP and level-ups are hidden on the results screen.** [Confirmed, screenshot] Medium
- **Cause:** the global and category XP panels sit inside the collapsed "Round details" section (`#roundDetails`). Screenshots `desktop-09-results` and `desktop-10-results-details-open` show this.
- **Impact:** levels are the main long-term reward, and most players will never see them go up.
- **Fix:** show "+120 XP · Science Lv 3 → 4" prominently on the results card.

### Loading, errors, mobile and desktop

**B25. Developer error messages, spinners that never stop, no retry.** [Confirmed, screenshot `desktop-16-categories-failed`] Medium
- **Cause:**
  - If categories fail to load, the page says "Try refreshing after the Phase 4A database migration is deployed" (`app.js:1736`). It leaves an empty grid, "Loading your stats…" and "Loading rankings…" spinners that never resolve, and a disabled Start button with no Retry.
  - Leaderboard errors tell players to "run the Phase 2 Supabase SQL migration" (`app.js:3806`).
  - RPC errors are shown raw (`app.js:2507`).
- **Fix:** a friendly message with a Retry button, and timeouts on every loading state.

**B26. Layout issues.** [Confirmed, screenshots] Low
- **Desktop home:** at 1280×800 the category grid and "Top Solo players" are cut off inside their own scroll areas. Only the #1 player is visible (`desktop-01-home`).
- **Leaderboard:** the footer bar overlaps the bottom rows (`desktop-11-leaderboard-full`).
- Details are in [section 5](#5-ui-review).

**B27. Every first web visit creates an anonymous auth user.** [Confirmed in code] Low (matters only at scale)
- **Cause:** `getBrowserPlayer` calls `signInAnonymously()` on page load (`app.js:562-572`). That includes people who only look, and crawlers that run JavaScript.
- **Mitigation already in place:** the privacy job deletes anonymous users older than 90 days (`20261217220024_player_privacy.sql`, `privacy_maintenance`).
- **Fix if it ever matters:** create the session when the player first presses Start.

**B28. Stale copy.** [Confirmed] Low
- The meta description says "built for GitHub Pages" (`index.html:7`), and `README.md:24` still describes GitHub Pages.
- The heartbeat comment says five seconds (baseline `:4861`).
- `docs/question-bank-review.md` describes a 1,400-question bank.
- The "Phase 2" and "Phase 4A" messages are covered in B25.

---

## 3. Gameplay and enjoyment

This section judges the game as a group of friends in a Discord server would experience it, rather than as a single player would.

### What already works

- **The round length is right.** Sixty seconds is perfect for "one more go". The scoring is easy to grasp, and it rewards both speed and streaks. Climbing to the 3× multiplier feels great.
- **Results are trustworthy.** Every answer is validated on the server, so nobody can argue about cheating.
- **Turn-based challenges suit real life.** Friends can compete across evenings and time zones.
- **The categories match friend groups.** Game of Thrones, Harry Potter, Marvel and Mythology are exactly what friends argue about, and per-category mastery gives each person a specialism to defend.
- **The voice host is a fun extra in a call.** It reads questions aloud, which few trivia games do.

### The weakest aspects, most damaging first

1. **It is a solo game with a one-on-one bolted on, inside a group platform.**
   - **Why it hurts:** in a five-person voice call, two people can duel and three watch nothing, because there is no spectating. Everything else (leaderboards, the daily challenge) is asynchronous.
   - **Improve it:** add a **party room** (feature 1).
     - Everyone in the Activity instance lands in one lobby.
     - Everyone gets the same question at the same moment.
     - A live scoreboard shows between questions.
     - Rounds are 10 questions, about three minutes.
     - The host picks the category.

   This single change turns Trivia Rush from a time-filler into an evening event.

2. **There is no reveal moment.**
   - **Why it hurts:** the best moment in pub trivia is the reveal ("It was *Rhaegar*?!"). Here, a wrong answer shows only a line of text for 0.85 seconds (B7), and there is no review at the end of a round.
   - **Improve it:**
     - Highlight the right answer and hold it for 1.5 seconds after a miss.
     - End each round with a list of misses, each with its correct answer and a one-line fact.
     - In party mode, show how many people picked each option.

3. **Rivalry is invisible.**
   - **Why it hurts:** friends appear as hex aliases (B13) and presence never shows (B17). There are no head-to-head records, the duel ranking rewards volume (B23), and nothing tells you when a friend beats your best score.
   - **Improve it:**
     - Use real names.
     - Show head-to-head records on friend rows and results ("You lead Sam 12–9").
     - Send "Sam just beat your Science best by 40" alerts through the existing notifications pipeline.
     - Add a weekly league.

4. **Guessing is too strong.**
   - **Why it hurts:** a blind guess among three options wins a third of the time, and the bank has learnable tells:
     - The middle number is right 84% of the time.
     - Words like "alone" or "only" mark wrong options.
     - Some distractors are the wrong kind of thing.

     Over a few weeks, a test-savvy friend will beat a knowledgeable one.
   - **Improve it:** fix the tells ([section 4](#4-question-bank)), shuffle answer positions, and give hard questions four options.

5. **The daily challenge is a quiz, not a contest.**
   - **Why it hurts:** it has five untimed questions, no reveal, near-certain ties and hourly re-verification (B20–B22). It is the feature most likely to bring friends back every day, and it is currently the weakest.
   - **Improve it:** build Daily Challenge 2.0 (feature 3).

6. **Solo has only one shape.**
   - **Why it hurts:** every round is the same 60-second sprint at random difficulty. Nothing escalates, and the only decision is how fast to tap. Pass is a trap (B11).
   - **Improve it:**
     - Make difficulty climb with your streak.
     - Add Sudden Death and Lightning variants.
     - Make Pass a real choice.

7. **Rewards don't land.**
   - **Why it hurts:** XP and mastery level-ups are hidden in a collapsed panel (B24). There are no titles or badges, and a new personal best gets one line of text.
   - **Improve it:** redesign the results card to show, in order:
     - score and a personal-best banner
     - an animated XP bar and a level-up burst
     - your rank change
     - a "Challenge a friend to beat this" button

8. **Starting a game together takes too many steps.**
   - **Why it hurts:** you need account numbers, room codes or links, and a permanent account before you can play socially. Inside Discord, everyone is already signed in and already in the same Activity instance.
   - **Improve it:** add a one-tap Challenge on the people in the Activity (feature 2), and have party rooms join automatically.

9. **Repeats will creep in.**
   - **Why it hurts:** duels draw randomly from a category with no history. Daily repeats start around day 11. Solo replays the same order on its second cycle (§4.5). Friends who play nightly will notice within a fortnight.
   - **Improve it:** use each player's history in duel selection, reshuffle solo cycles and grow categories to 150 questions.

### Small tuning changes with outsized effect

| Change | Current | Suggested |
|---|---|---|
| Pause after an answer | 850 ms always | 600 ms after a correct answer; 1,500 ms after a wrong answer or pass, with the correct option highlighted |
| Multiplier visibility | Only the streak count is shown | A "×1.5" pill from streak 4, pulsing at ×3 |
| Pass | 0 points, streak reset | Keeps the streak, costs 2 seconds on the server clock |
| Speed bonus | Network time counts against you | Subtract a 250 ms grace period |
| Daily scoring | Correct answers out of 5, no time limit | 15 seconds per question, 100 points + speed bonus, total time as tie-break |
| Results screen | Score first, XP hidden | Score, personal best, XP gained and rank change, all above the fold |

---

## 4. Question bank

### 4.1 Size and balance

| Category | Total | Easy | Medium | Hard |
|---|---:|---:|---:|---:|
| Science | 125 | 50 | 50 | 25 |
| History | 125 | 50 | 50 | 25 |
| Geography | 100 | 40 | 40 | 20 |
| Entertainment | 100 | 40 | 40 | 20 |
| Sport | 100 | 40 | 40 | 20 |
| Technology | 100 | 40 | 40 | 20 |
| Gaming | 100 | 40 | 40 | 20 |
| Food & Drink | 100 | 40 | 40 | 20 |
| Nature & Animals | 100 | 40 | 40 | 20 |
| Art & Literature | 100 | 40 | 40 | 20 |
| Game of Thrones | 100 | 35 | 45 | 20 |
| Mythology | 100 | 35 | 45 | 20 |
| Harry Potter | 100 | 35 | 45 | 20 |
| Marvel Cinematic Universe | 100 | 35 | 45 | 20 |
| **Total** | **1,450** | **560 (38.6%)** | **600 (41.4%)** | **290 (20.0%)** |

- **Balance:** every category hits its targets exactly, and the correct answer's position is balanced overall (484/483/483). The four franchise categories lean medium, which suits them.
- **Gaps for a friend group:** there is no dedicated **Music** or **TV** category (Entertainment carries a little of each), and there is no Football, Space, Words & Language, or Flags & Maps. Music is the most obvious gap.
- **The repo's own audit** (`test:content`) passes with 149 ambiguity warnings and 136 sensitivity warnings and no blockers. The ambiguity warnings are worth reviewing in batches.

### 4.2 Duplicates and near-duplicates

- **Exact duplicates:** none. The build also enforces this (`build-question-seed-core.mjs:265-266`).
- **Near-duplicate prompts:** 40 pairs with high word overlap. Almost all are deliberate templates (element symbols, golf scores, house sigils), which are fine one at a time but cluster. For example, five questions follow "Which element has the symbol X?".
- **The same fact asked twice.** Merge or rewrite one of each pair:

| Questions | Shared fact |
|---|---|
| science-078 / geography-021 | The Pacific is the largest ocean |
| geography-054 / geography-087 | The Dead Sea is the lowest exposed land |
| entertainment-065 / got_001 | King's Landing is in Westeros |
| hp_040 / hp_041 | Harry's wand core is a phoenix feather |
| hp_033 / hp_042 | Sirius Black is Harry's godfather |
| gaming-002 / gaming-040 | Sonic |
| mcu_049 / mcu_050 | Captain Marvel |
| mcu_079 / mcu_080 | Both answers are "The Quantum Realm" |
| entertainment-013 | "Who wrote the Harry Potter novels?" sits outside the Harry Potter category |

- **Give-away pairs.** One question's prompt contains another's answer, in the same category, so the two can meet in the same 60-second run:
  - geography-039 / 067 (Gobi and Mongolia)
  - food_drink-023 / 071 (risotto and rice)
  - food_drink-048 / 075 (gluten and wheat)
  - got_089 / 090 (Melisandre and the Lord of Light)
  - hp_043 / 044 (Azkaban and Dementors)
  - mcu_085 / 086 (Talos and Skrull)
  - mcu_047 / 089 (Thanos and Gamora)
  - history-085 ("…sealed Magna Carta in 1215?"), which answers history-004 ("In which year was Magna Carta first sealed?")

### 4.3 Guessability tells

These matter more than raw errors. Friends who play nightly will learn them, without meaning to, within weeks.

| Tell | How common | Examples | Fix |
|---|---|---|---|
| **The middle number is right** | 90 of 107 numeric questions (84%; chance is 33%). 21 of 22 "In which year…" questions, 38 of 46 Sport numbers, 20 of 21 History numbers | history-013: 1989 vs 1979/1999. history-023: 1912 vs 1905/1921. history-019: 1789 vs 1776/1815 | Put the answer lowest, middle or highest in equal thirds; use uneven gaps |
| **Absolute qualifiers mark wrong options** | 50 questions where a wrong option says "only", "alone" or "directly" and the answer doesn't | history-077 "Treaty of Rome in 1957 alone"; entertainment-069 "Parliament alone"; sport-040 "Paddles only"; sport-044 "FIFA directly"; technology-010 "Permanent firmware only"; gaming-040 "Shadow only"; got_093 "Stannis Baratheon directly"; food_drink-071 "Paella only" | Use plain, plausible alternatives |
| **Distractors of the wrong type** | A handful | got_021 asks for an animal and offers "Rose"; got_022 offers "Sun"; got_023 asks for a flower and offers "Falcon" and "Sun"; hp_041 asks for a feather and offers "Aragog the spider"; technology-025 "Server rack", "Router cable" vs "Client" | Distractors must be the same kind of thing |
| **Implausible distractors** | Common in Food & Drink and Technology | food_drink-021 Kimchi: Korea vs Greece/Mexico; food_drink-061 Tagine: Morocco vs Finland/Japan | Use near neighbours (Kimchi: Korea, Japan, China) |
| **The answer is in the prompt** | 8, plus 2 near-misses | sport-029, sport-044, technology-025, gaming-011, gaming-027, gaming-042, gaming-099, mcu_042; food_drink-040 (olive oil → Olives), food_drink-028 (lemonade → Lemon) | Rephrase, or keep one or two as deliberate freebies |
| **Length outliers** | 71 answers at least 1.6× longer than any distractor; 12 markedly shorter | science-027 "Carbon dioxide" vs Oxygen/Helium; science-084 "DNA polymerase" vs Amylase/Lipase | Balance just these. Overall the answer is the longest option 31% of the time, so there's no general bias |
| **Fixed positions** | All 1,450 | The answer to a given question is always in the same slot | Shuffle per run (Q1 below) |

### 4.4 Wrong, debatable or ambiguous questions

These are the clearest cases from reading the whole bank. They aren't exhaustive; the repo's own ambiguity warnings are the next place to look.

| ID | Problem | Suggested rewrite |
|---|---|---|
| mcu_085 | "…disguised as him **for much of the MCU**…": Talos posed as Fury in *Far From Home*, not for much of the MCU. At 23 words it's also the longest prompt | "In *Spider-Man: Far From Home*, which Skrull was secretly posing as Nick Fury?" |
| mcu_096 | "True source" of Wanda's power: answer "her own untrained chaos magic", distractor "a fragment of the Mind Stone". The show says she was born with chaos magic and the Stone amplified it, so this invites argument | "*WandaVision* reveals Wanda was born with what kind of magic?" Answer: Chaos magic |
| mcu_098 | "What title does Wanda take on… in *Multiverse of Madness*?" She is named the Scarlet Witch at the end of *WandaVision* | "At the end of *WandaVision*, Agatha calls Wanda by which legendary title?" |
| mcu_100 | Answer "Kang the Conqueror, as He Who Remains" merges two variants | Answer "He Who Remains" |
| mcu_036 | "…the first Avenger, whose research legacy inspires…": garbled, since Steve wasn't a researcher | "Which hero is the 'First Avenger'?" |
| mcu_031 | Distractor "The Time Stone loose": the Stone is inside the Eye, so it's arguably also right | Replace with "The Cloak of Levitation" |
| mcu_014 | "Who is Black Panther's alter ego?" is reversed: Black Panther is T'Challa's alter ego | "What is Black Panther's real name?" |
| got_062 | "…crowned King in the North **again**": Jon was never King in the North before | "Who is proclaimed King in the North at the end of Season 6?" |
| got_093 | "Who arranges the killing of Renly…": arguably Stannis, and the "directly" distractor is a tell | "Who gives birth to the shadow that kills Renly?" |
| got_098 | "Who **fatally** poisons Gregor Clegane…": Gregor survives, revived by Qyburn | "Who is Tyrion's champion against the Mountain?" |
| got_021–023 | Wrong-type options (see §4.3) | Use sigils from other houses (Tully trout, Arryn falcon) as animal options, and real flowers on the Tyrell question |
| geography-073 | "Which country's national flag is square…": Vatican City's is too | "Which of these countries has a square flag?" |
| geography-066, geography-069 | "Which South American / central European country is landlocked?": several are | "Which of these…" |
| history-085 | Gives away history-004's year, and adding Runnymede would give away history-042 | "Which English king was forced to seal Magna Carta?" |
| sport-044 | "Which confederation organises the UEFA Champions League?" Answer: UEFA | Retire, or ask which city hosted a final |

### 4.5 Selection, randomisation and repeats

**Solo** picks questions least-recently-answered first, counting both solo and duel answers, then randomly, up to 80 per run (`20261128194446_profile_writes_and_solo_recovery.sql:116`).
- **First cycle:** every question in a category appears once before any repeat. At an estimated 12–15 answers per 60-second run, a 100-question category lasts about 7–8 runs; Mixed (1,450) lasts about 100.
- **Second cycle:** questions return oldest-first, so the second cycle **replays the first cycle's order**. Answer positions never change, so a regular player sees the same sequence with the same letters.

**Duels** use `random()` over the category, with no player history (`20261206041858_live_duel_admission_and_score_privacy.sql:126` and `:372`). Simulated repeats over an evening of five duels:

| Questions seen per match (approx.) | One category (100 questions) | Mixed (1,450) |
|---|---:|---:|
| 9 (30-second duel) | 7.4 of 45 repeated (16%) | 0.6 of 45 |
| 15 (60-second duel) | 19.4 of 75 repeated (26%) | 1.5 of 75 |
| 22 (90-second duel) | 38.8 of 110 repeated (35%) | 3.3 of 110 |

**Daily** takes five random categories and one random question from each, avoiding only yesterday's (`20261206054659_daily_server_challenges.sql:53-74`). Simulated (2,000 runs per time window):
- The first repeat comes on **day 11** (median).
- About 7 repeats in the first 30 days (of 150 questions).
- About 62 repeats in 90 days (of 450).
- About 787 repeats in a year (of 1,825, so 43%).

**Answer order** is fixed per question at build time (`build-question-seed-core.mjs:273`) and returned as stored (`game_run_question_payload`, baseline `:5345`). Only the daily pack shuffles options, once per server per day.

### 4.6 How to improve and expand it

**Quality fixes, cheapest and most valuable first:**

1. **Q1. Shuffle answer positions per run on the server.**
   - Store the shown order in `game_run_questions` (and `duel_match_questions`, so both duellists see the same order).
   - Map the selected index back before scoring.
   - This removes position memory without changing any content.
2. **Q2. Rebalance numeric distractors.** Only 107 questions are involved. Make the answer lowest, middle and highest in equal thirds, with uneven gaps.
3. **Q3. Rewrite the 50 qualifier distractors and the wrong-type options**, and fix the 15 questions in §4.4.
4. **Q4. Add the tells to the audit.** Extend `scripts/audit-question-bank.mjs` to fail the build when:
   - the middle-value share exceeds 45%
   - a distractor contains a qualifier word (`only`, `alone`, `directly`)
   - the answer appears in the prompt
   - a give-away pair exists in the same category

   The checks are easy to automate and keep the bank clean as it grows.
5. **Q5. Add a one-line `fact` field** to show at the reveal and in the end-of-round review. It also forces a check against a specific source.
6. **Q6. Replace homepage sources with specific pages.** 738 questions (51%) cite a homepage or a very broad page, such as worldhistory.org or marvel.com. A specific page makes disputes quick to settle.
7. **Q7. Vary the phrasing.** "What is the…" opens 177 prompts, and "Who is the…" opens 65. Almost half of Mythology (48/100) starts "Who is…".

**Expansion plan:**

- **Deepen before widening.** Take every category to 150 (about 650 new questions). This alone cuts same-evening duel repeats by roughly a third.
- **Then add the categories a friend group asks for most:** Music, TV, Football, Space, and Flags & Maps (a picture round; see feature 14). Ask your friends; their answer is better than my guess.
- **Weekly fresh pack:** 15–20 topical questions, which keeps the daily challenge feeling current.
- **Allow small packs.** `loadQuestionCategories` hides any category with fewer than 80 questions (`app.js:1752-1756`). Keep that rule for Rush, but let party rooms and the daily challenge use small themed packs, such as a 30-question Christmas pack or a friends-written pack.
- **Keep the pipeline you have** (JSON → build → audit → SQL), but **move the seed into a real migration.** At present `supabase/sql/phase-5-question-seed.sql` is run by hand, which makes "which questions are live?" hard to answer.
- **Check drafts against specific pages.** If you draft questions with an assistant, check each one against a specific page. Most errors in §4.4 are overconfident "revealed in…" phrasing, the kind a quick source check catches.

---

## 5. UI review

I reviewed the screens at desktop 1280×800, mobile 390×844 and a 1024×576 Discord-landscape viewport, with mocked data. Screenshot names are given in brackets.

**Keep the visual identity.** It is the project's strongest asset:
- deep navy gradient background
- yellow for the primary action, teal for online
- neon line icons per category
- rounded cards with soft borders
- chunky rounded display type

Most suggestions below are about **less**: fewer buttons per screen, one yellow primary action per screen, and hiding what isn't needed right now.

### Main menu (Home)

**What works**
- The headline ("How many can you **get right?**") and the big yellow Start button are clear.
- The category grid with neon icons is attractive and scannable.
- The stats strip (best score, accuracy, best streak) gives instant context.

**Problems**
- **Panels are clipped on desktop.** At 1280×800 the category grid and "Top Solo players" sit inside fixed-height scroll areas. Only #1 on the board is visible, and Game of Thrones is cut in half (`desktop-01-home`).
- **The header has five or six buttons:** Notifications, Leaderboard, Level/XP, Account and Sound. During play, Notifications and Sound stay active.
- **Sound controls are split.** There's a header "Sound" button and a separate "♫ Music off" chip on the start card. On mobile, Sound takes one of four bottom-nav slots.
- **Labels don't match.** The leaderboard is "Leaderboard" on desktop but "Rankings" on mobile. The category is "All categories" in the grid but "Play mixed again" on results.
- **"How to play" is a tiny footer link** (`index.html:613`), yet it's the main help.
- **The account chip shows "Player 3f9a2b1c"** (B13).

**Suggestions**
- Let the page scroll as a whole instead of using internal scroll boxes.
- Show the top three players with your own rank underneath.
- Merge Sound and Music into one speaker button with a small menu (Effects / Music / Voice host).
- Fold the Level chip into the account chip ("LV 4 · Cam").
- Hide header actions during rounds.
- Rename consistently ("Leaderboard" everywhere; "Mixed" everywhere).
- Move "How to play" into the account menu, and show it automatically on a player's first visit.

### How to play (dialog)

**What works:** it's short and clear.

**Problems** (`desktop-02-howto`)
- The links ("The Trivia API", "CC BY-NC 4.0") use the browser's default blue on navy, which is hard to read and off-brand.
- It tells players to press 1, 2 or 3, while the buttons show A, B and C (B10).
- It doesn't explain the streak multiplier tiers or the speed bonus, which are the two things that decide scores.

**Suggestion:** style the links in teal. Add two lines: "Answer fast: up to +100 per question" and "Streaks multiply your points: ×1.5 at 4, up to ×3".

### Countdown

**What works:** clear and on-brand (`desktop-03-countdown`).

**Problem:** `start_solo_game` only runs after the countdown, so failures (B8) land after a wasted 3-2-1.

**Suggestion:** call `start_solo_game` when the countdown begins, and show "Get ready" only once it succeeds.

### Question screen

**What works**
- A clean HUD: score, a ring timer and streak.
- Large tap targets.
- The long Marvel question fits on mobile (`mobile-08-long-question`), and the Discord landscape layout fits well (`discord-04-question`).

**Problems**
- The multiplier isn't shown, only the streak count.
- The category label truncates on mobile ("MARVEL …").
- "Answer by voice", Pass and the music toggle compete for the space under the answers.
- The letters A, B and C mismatch the keys (B10).

**Suggestions**
- Add a "×1.5 / ×2 / ×3" pill next to the streak that pulses when it rises.
- Use short category labels on mobile ("Marvel").
- Make voice a small mic icon.
- Make Pass a quieter text button, or remove it (B11).

### Answer feedback

**What works:** clear green and red states, and "Correct! +N" is satisfying.

**Problem:** the correct option is never highlighted after a miss, and the text disappears in 850 ms (B7, `desktop-05-feedback-wrong`).

**Suggestion:** green outline plus tick on the right answer, red on yours, held for 1.5 seconds. Add a small "+120 · ×2" float on correct answers, so players can see the multiplier working.

### Results

**What works:** the score is big and proud, and "879 off your Solo best" and "Target: beat 1,029" are motivating (`desktop-09-results`).

**Problems**
- XP and level progress are hidden inside the collapsed "Round details", and the panels are slightly misaligned when opened (B24, `desktop-10-results-details-open`).
- There's no list of missed questions.
- There's no rank change ("You moved up to #3").
- There's no share option and no "Challenge a friend to beat this".
- "Play mixed again" doesn't match "All categories".

**Suggestion:** use one card, in this order:
1. score and personal-best banner
2. animated XP bar, with "Level up!" when it happens
3. rank change
4. two buttons: **Play again** (yellow) and **Challenge a friend** (teal)
5. a collapsible "Review your answers" section underneath

### Leaderboards

**What works:** the podium and the "Your rank" panel are polished, and the filters are clear (`desktop-11-leaderboard`).

**Problems**
- The footer bar overlaps the bottom rows (`desktop-11-leaderboard-full`).
- Names are hex aliases (B13).
- The duel board ranks by number of wins (B23).
- There is no weekly or friends-only view, which is what a friend group cares about.

**Suggestion:** add a "Friends · This week · All time" switch, with Friends and This week as the default views. Fix the footer by adding bottom padding equal to its height.

### Online lobby ("Play with friends")

**What works**
- The Play / Friends / History tabs are clear (`desktop-12-online`, `mobile-18-guest-online`).
- The empty state ("No active challenges", with a "Challenge a friend" button) is friendly.
- The daily card is easy to find.

**Problems**
- The page has a "Back" button *and* the Solo/Online mode switch, which are two ways to do the same thing.
- "Challenge a friend" leads to a form that needs an account number or room code.
- The challenge list mixes live rooms and turn-based challenges, each with different buttons (Join, Play, …).

**Suggestion:** lead with who's here. Show a row of avatars for people in this Activity, each with a **Challenge** button (feature 2). Then "Your turn" challenges, then "Waiting for them". Remove the Back button where the mode switch already does its job.

### Friends and invitations

**What works:** requests use clear tick and cross buttons, and the friends list is tidy (`desktop-13-online-friends`).

**Problems**
- Every row says "Friend · #1004" (B17).
- Adding a friend means typing a number.
- There's no head-to-head record on the row.
- There's no indication of who's online.

**Suggestion:** each row should show "Sam · You lead 12–9 · Played today", with a Challenge button. Give your own number a Copy button and a QR code or share link. Add a "Suggested: people in this server you've played" list.

### Duel waiting room, live duel and duel results (reviewed from code)

**What works**
- The status text adapts ("Waiting for an opponent…" / "Opponent found…").
- The room code is shown big.
- Results explain forfeits ("Connection forfeited").

**Problems**
- Guests can't leave (B4).
- Results don't show the head-to-head record or the questions you both missed.
- "Create rematch" creates a brand-new invitation that the opponent has to notice.

**Suggestion:** add a Leave button. On the results screen, show "Series: You 2–1 Sam" and a **Rematch** button that both players see; when both tap it, the next match starts automatically.

### Daily challenge (dialog, reviewed from code)

**What works:** a simple five-question card, today's board and "Yesterday's hardest question", which is a lovely touch.

**Problems**
- No timer, and no feedback per question (B22).
- Hourly re-verification (B21).
- Ties ordered by account number (B20).
- Outside Discord it shows only a message and no preview (`daily-server.js:134-138`).

**Suggestion:** show a progress strip with five dots that turn green or red after each answer, a 15-second ring timer, and a result card with an emoji grid and a "Copy result" button. Outside Discord, show yesterday's board as a teaser.

### Account (profile) dialog

**What works:** the level bar and the category mastery grid look great (`desktop-14-account`).

**Problems**
- "300 XP to LV / 2" wraps awkwardly.
- The rename field is buried below other settings.
- There's no stats summary (games played, best category, longest streak).

**Suggestion:** put the name and avatar at the top with a pencil icon to rename, then level, mastery, stats and settings.

### Privacy and safety dialog

**What works:** a clear accordion for reporting, blocked players and unlinking or deleting (`desktop-15-privacy`).

**Problem:** a personal email address is hard-coded as the contact (`index.html:1010`). It's public and easy for spammers to scrape.

**Suggestion:** use a dedicated alias or a contact form, and keep the copy short.

### Settings

**Problem:** there's no settings screen. Settings are scattered:
- Sound in the header
- Music and Voice host on the start card
- notification preferences in the social area
- privacy in its own dialog

**Suggestion:** one gear sheet containing Sound effects, Music, Voice host, Voice answers, Notifications, Privacy and How to play. This also frees the header.

### Loading and error states

**Problems**
- "Loading the question bank…", "Loading your stats…" and "Loading rankings…" never time out.
- Failures show developer text ("Phase 4A database migration", "Phase 2 Supabase SQL migration") and raw RPC errors (B25, `desktop-16-categories-failed`, `desktop-17-start-failed`).

**Suggestion:**
- Use skeleton cards in place of spinners.
- Time out after 8 seconds into "Couldn't reach the game server. [Try again]".
- Write one short message per known error code, for example "You already have a round running. [Resume] [End it]".

---

## 6. Technical assessment

### 6.1 Code quality and maintainability

**Strengths**
- **The SQL is the best part of the codebase.**
  - It's consistent.
  - Every exposed function has `search_path ''`.
  - Grants are explicit and revoke-first.
  - Private logic lives in `trivia_private`.
  - It's tested against PGlite.
- **The frontend guards against stale async results.** `state.accountVersion` checks run throughout `app.js`, which is why account switching works.
- **Retries and idempotency keys** (`p_request_id`) on answer submission make double taps and retries safe.

**Weaknesses**
- **`app.js` is 5,589 lines** in one closure. Finding anything means searching.
- **Three layers of monkeypatching.** `social-rpc-bridge.js`, `progression-ui.js` and `category-progression-ui.js` each wrap `createClient` and `rpc` to observe responses. The redesign modules then rebuild the legacy DOM from those responses (`social-redesign.js:583-591`, `findLegacyRow`). Every change has to keep both the legacy DOM and the redesign in step.
- **13 stylesheets (8,832 lines).** They include patch layers (`mobile-home-hotfix.css`, `mobile-shell-polish.css`, `discord-responsive.css`) that override earlier files.
- **Manual cache-busting** (`?v=43`) is easy to forget.
- **Dead and stale code:**
  - `questions.js`
  - `shuffle()` (`app.js:5533`)
  - the presence branches (B17)
  - the "Phase" copy (B25)
  - the 5-second heartbeat comment
  - the GitHub Pages references

**Recommendation (not a rewrite)**
- **Split `app.js` by feature** into plain script files: `auth.js`, `solo.js`, `duels.js`, `social.js`, `leaderboard.js`, `audio-voice.js`. They can share a `window.TriviaRush` namespace, so no bundler is needed.
- **Replace the monkeypatch layers with an event bus.** Have `app.js` emit events (`TriviaRush.emit("rpc:get_social_dashboard", data)`), and let the redesign modules listen instead of wrapping the client.
- **Migrate the legacy DOM screen by screen** until each redesign module renders its screen itself.
- **Merge each hotfix stylesheet into its parent.**

### 6.2 Database design

**Good**
- The tables are normalised.
- Ledgers for XP awards make awards idempotent and auditable.
- Triggers maintain aggregates.
- RLS is on, with RPC-only writes.
- Private schemas hold sensitive data.
- `departed_scores` keeps leaderboards meaningful after a deletion.

**Concerns**
- **The forfeit rule** in `finalise_duel` overrides the score (B3).
- **Live duels have no clean-up job** (B5).
- **Ranking rewards volume.** `duel_rankings_v2` sorts by `wins desc` first (baseline `:4730-4736`); see B23.
- **Each solo run inserts 80 rows into `game_run_questions` up front** (`…recovery.sql:114-122`), though players reach about 15. That's harmless now, but it's the main driver of database growth (§6.8).
- **Every solo start reads the player's whole answer history** (`…recovery.sql:99-112`). That's fine at this scale, but worth an index on `(player_id, question_id, answered_at)` if it ever slows.
- **There are two sources of schema truth:** the phase scripts in `supabase/sql/` and the migrations in `supabase/migrations/`. The README says the migrations are now the baseline, but the question seed and verification scripts still live in `supabase/sql/` and are run by hand.

### 6.3 Multiplayer reliability

**Good**
- **The server is authoritative**, so there are no client-trust issues.
- **Realtime plus one-second polling** means a dropped Realtime connection doesn't stall a match.
- **The match is finalised on read**, so whoever looks first settles it.
- **Turn-based deadlines** are advanced by `advance_due_turn_challenges` (baseline `:3746`).

**Weak**
- The forfeit rule (B3).
- No way to leave (B4).
- No clean-up for abandoned live duels (B5).
- The stale saved duel (B1).
- A hung request can freeze the screen (B6).
- No test drives two clients through a live match.

**Highest-value test to add:** a Playwright test against local Supabase (`npm run dev:local` exists) that:
1. opens two browser contexts
2. creates and joins a duel
3. answers in both
4. backgrounds one for 15 seconds
5. asserts the result and History

### 6.4 Security and privacy

**Good**
- RLS with RPC-only writes; `SECURITY DEFINER` functions with locked `search_path`.
- Scoring happens on the server, and the legacy score RPC is closed (`legacy_score_rpc_closed`).
- Opponent correctness stays private during a match.
- The Discord client secret stays in the Edge Function.
- Minimal Discord scopes (`identify`, plus `guilds.members.read` only when needed).
- Opt-in handle sharing, blocks and reports.
- Anonymous users are deleted after 90 days.

**Issues**

| Issue | Where | Risk at friend scale | Action |
|---|---|---|---|
| Personal email shown publicly | `index.html:1010` | Spam | Use an alias address |
| Any signed-in user (including anonymous) can trigger notification dispatch | `dispatch-notifications/index.ts:202-213` | Low. It only sends queued notifications sooner; clients call it by design | Rate-limit only if abused |
| A partial sign-up leaves an orphaned auth user | B14 | Low, but a lockout for that person | Make the path idempotent |
| `references, trigger, truncate` still granted on `discord_links` to `anon` and `authenticated` | Baseline `:6806-6807` | None through the API; this is hygiene | Revoke in the next migration |
| Profiles and `player_stats` are readable by anyone with the publishable key | RLS policies | By design, for leaderboards | Acceptable; just don't add private fields to these tables |
| Reports and deletion requests have no admin view | `player_controls`, `account_requests` | You must check them by SQL | A saved SQL query is enough (Appendix B) |

### 6.5 Performance

- **Fine for the audience.** The page loads 14 scripts and 13 stylesheets unbundled. Over HTTP/2 from Cloudflare that's acceptable, but merging the CSS files would cut requests and override conflicts.
- **Polling cost:** each live duel makes one request per second per player for 30–90 seconds, which is trivial.
- **Audio:** `playTone` creates a new `AudioContext` per tone (`app.js:5482-5503`), and closes it afterwards. It works, but on iOS a context created outside a tap may start suspended, so some sounds could be silent [Assumption]. A single shared context is simpler.
- **No caching headers are configured**, so Cloudflare's defaults apply and browsers revalidate. With `?v=` cache-busting you could cache assets for a long time; this isn't needed at this scale.

### 6.6 Test coverage

- **Strong on the database:** scoring, forfeits, draws, privacy, XP, backfill.
- **Reasonable smoke coverage on the frontend:** 327 jsdom checks.
- **Gaps:**
  - two-client duel tests
  - the `discord-auth` creation path
  - visual regressions (screenshots are captured but never compared)
- **The two Deno tests aren't wired in.** Add a CI step: `deno test --node-modules-dir=auto tests/`.
- **CI commits to pull-request branches.** `verify.yml:124-134` commits a regenerated `index.html`. A generated file committed by CI is surprising and can conflict with your next push. Prefer failing the check with "run `node scripts/sync-social-branch-with-main.mjs`".

### 6.7 Deployment

- **Frontend:** static assets on Cloudflare, built from an allowlist. This is simple and good.
- **Database:** changes are applied by hand. That's fine for one developer, but the order is easy to get wrong.
  - Write down one release checklist covering migrations, then the question seed, then the Edge Function deploy, then the frontend deploy.
  - Prefer `supabase db push` from the migrations folder over pasting phase scripts.
- **Edge Function deploys** re-set `SITE_URL` to GitHub Pages (B19).

### 6.8 Hosting costs

At friend-group scale this should stay at **£0 a month** (an estimate).

**Cloudflare:** requests for static assets are free.

**Supabase Free plan.** Check current limits on Supabase's pricing page, because they change. The ones that matter:
- 500 MB database
- 50,000 monthly active users
- 500,000 Edge Function invocations
- Realtime connection and message quotas
- **free projects are paused after about a week of inactivity**

The **pause is the real risk**. If friends stop playing over a holiday, the game goes offline until you restore the project in the dashboard. I couldn't confirm whether in-database cron jobs count as activity.

**Database growth** is driven by `game_run_questions` (80 rows per run). At about 10 KB per run, 20 runs a day is roughly 70 MB a year (an estimate). To slow it, delete unshown rows when a run finalises.

**Resend:** the free tier covers email notifications comfortably.

### 6.9 Discord API compliance

**Good**
- **Scopes are minimal.** The app requests `identify`, plus `guilds.members.read` only on demand.
- **Secrets stay on the server.** The token exchange happens in `discord-auth`.
- **Scripts and fonts are vendored**, which suits the Activity content security policy.
- **Supabase is reached through a URL mapping** (`app.js:135`).
- **External links open through `openExternalLink`** (`app.js:30-51`).
- **Terms and Privacy pages exist.**

**Watch**
- **`authenticate` is never called.** Several SDK commands (participants, rich presence, invites) need an authenticated SDK session. Adding them means returning the Discord access token from `discord-auth` (or a separate exchange), calling `discordSdk.commands.authenticate`, and possibly adding scopes such as `rpc.activities.write` for rich presence. Check the current SDK docs per command.
- **Daily verification:** keep the membership flag for as long as you need, but re-check silently (B21). Don't store guild member data beyond the ID and the expiry, which you already do.
- **Deletion:** Discord's developer policy expects user-data deletion on request. The manual `account_requests` flow is fine at this scale, if you check it regularly (Appendix B).

### 6.10 Essential now vs only if it became popular

| Essential now | Only if it became popular |
|---|---|
| B1 stale saved duel; B2 forfeit shown as win; B3 forfeit rule; B5 duel clean-up cron | Rate-limit `dispatch-notifications` and `discord-auth` |
| B7 reveal the correct answer; B8 solo resume or abandon | Create anonymous sessions on first Start, not on page load (B27) |
| B13 names and prompt; B19 `SITE_URL` | Long-cache headers for assets; bundling and minification |
| B14 idempotent Discord account creation | Admin UI for reports and deletion requests |
| B6 request timeout; friendly errors (B25) | Prune `game_run_questions`; history indexes |
| Wire the Deno tests into CI; one two-client duel test | Error monitoring (e.g. Sentry's free tier) |
| Shuffle answers (Q1) and fix the tells (Q2, Q3) | Move to a paid Supabase plan to avoid pausing |
| Release checklist; move the seed into a migration | Split the frontend into modules; component tests |

---

## 7. Thirty feature ideas

**Difficulty** assumes your current stack and one developer: Easy is an evening or two, Medium a weekend, Hard several weekends. **Replayability** is how much it brings friends back.

### Group play

**1. Party room (3–8 players, same question at the same time).** Difficulty: Hard · Replayability: Very high
- **How it works:**
  - Anyone taps "Start party". Everyone in the same Activity instance joins automatically, keyed on `discordSdk.instanceId`; on the web, players join with a room code.
  - The host picks a category and the length, for example 10 questions.
  - Each question runs on a server clock of about 12 seconds.
  - The reveal shows the right answer, who got it and who was fastest, and a scoreboard appears between questions.
  - The round ends on a podium.
- **Why it's fun:** it's the pub-quiz moment in a voice call (shouting, groans, "how did you know that?"), and nobody sits out.
- **Integration:**
  - Generalise `duel_players` to N players, or add `party_rooms` and `party_players`. Reuse `duel_match_questions` and the scoring from `submit_duel_answer`.
  - Each question gets a single server `question_started_at`.
  - Use Realtime on the room row, with the same one-second poll fallback.
  - The UI reuses the duel screens plus a scoreboard component.

**2. "Who's here" lobby and one-tap challenges.** Difficulty: Medium · Replayability: High
- **How it works:** the lobby shows avatars of the people currently in this Activity. Tap one to send a challenge that pops up on their screen.
- **Why it's fun:** no account numbers, no codes, no friction.
- **Integration:**
  - Call `discordSdk.commands.authenticate` (§6.9).
  - Use the SDK's instance-participants command and its update event.
  - Map Discord IDs to profiles through `discord_links`.
  - Send the challenge with the existing invite path in `create_duel`.

**3. Daily Challenge 2.0.** Difficulty: Medium · Replayability: Very high
- **How it works:**
  - Five questions: two easy, two medium and one hard.
  - 15 seconds each, with a reveal after every answer.
  - Points include a speed bonus, with total time as the tie-break.
  - A daily streak counter.
  - A copyable result line, for example "Trivia Rush Daily · 17 Dec · 🟩🟩🟥🟩🟩 · 412 pts".
- **Why it's fun:** the Wordle effect. Everyone gets the same puzzle and one shot, then compares results in the channel.
- **Integration:**
  - Add per-answer timestamps to `daily_server_attempts`.
  - Reveal from the pack's stored `correct_answer`.
  - Change the ranking in `20261206054659_daily_server_challenges.sql:111-112`.
  - Make membership last 30 days with a silent re-check (B21).
  - Share through the clipboard, or Discord's share command if available.

**4. Rivalry records.** Difficulty: Easy · Replayability: High
- **How it works:** "You 12–9 Sam" appears on friend rows, results and the lobby, along with your last five results as W and L dots, your biggest win and your current run against them.
- **Why it's fun:** every match has stakes beyond itself.
- **Integration:** one SQL function over `duel_players` grouped by opponent, rendered in the `social-redesign.js` rows.

**5. "Your score was beaten" alerts.** Difficulty: Easy–Medium · Replayability: High
- **How it works:** "Sam beat your Science best by 40. Take it back?", with a button that starts that category.
- **Why it's fun:** provocation is the best reason to come back.
- **Integration:**
  - A run-completion trigger compares the score with friends' bests and inserts a row into `notifications`, which feeds the existing push and email pipeline.
  - Limit it to one alert per friend per day.

**6. Weekly league.** Difficulty: Medium · Replayability: High
- **How it works:**
  - A Monday-to-Sunday table among friends or the server.
  - Points come from solo bests, duel wins and daily scores.
  - The winner wears a crown next to their name for the following week.
- **Why it's fun:** a fresh race every week, which even late joiners can win.
- **Integration:**
  - A SQL view over runs and matches, filtered by week.
  - A Monday pg_cron job that snapshots the winner into `weekly_champions`.
  - Show the crown through a profile join.

**7. Ghost race.** Difficulty: Medium · Replayability: High
- **How it works:** in a turn-based challenge, your opponent's "ghost" bar moves as you play ("Sam had 6 correct by now").
- **Why it's fun:** it's asynchronous but feels live.
- **Integration:**
  - Turn-based challenges already share questions and order.
  - `duel_answers.answered_at`, measured from the start of the round, gives the timeline.
  - Send it with the challenge state once the first player finishes.

**8. Category draft duels.** Difficulty: Medium · Replayability: High
- **How it works:** each player bans one category and picks one. The questions alternate between the two picks.
- **Why it's fun:** strategy and banter ("you banned Mythology because you're scared").
- **Integration:** a pre-match step in `create_duel` and `join_duel` stores the picks, and question selection filters by them.

**9. Confidence wagers.** Difficulty: Medium · Replayability: Medium–High
- **How it works:** choose ×1, ×2 or ×3 after reading the question but before seeing the options. A wrong answer at ×3 loses points.
- **Why it's fun:** big swings, and knowing your own weak spots matters.
- **Integration:** a new `game_modes` row, the wager sent with the answer, and a scoring branch in `submit_solo_answer`.

**10. Sudden Death.** Difficulty: Easy–Medium · Replayability: High
- **How it works:** one life, and the aim is the longest run of correct answers. Each category has its own board.
- **Why it's fun:** pure tension, and perfect for "beat my record" messages.
- **Integration:** a new `game_modes` row, with the run finalised on the first miss.

### Question variety

**11. Lifelines.** Difficulty: Medium · Replayability: Medium
- **How it works:** once per run, you can use:
  - **50:50:** removes one wrong option.
  - **Freeze:** pauses the clock for 5 seconds.
  - **Swap:** replaces the question with a new one.
- **Why it's fun:** decisions and comebacks.
- **Integration:**
  - A server RPC returns the option to hide, since only the server knows the answer.
  - The clock is adjusted on the server.

**12. Closest-number round.** Difficulty: Medium · Replayability: High
- **How it works:** type a number, for example "How tall is the Eiffel Tower in metres?". The closest answer wins in a party room; solo scores by percentage error.
- **Why it's fun:** everyone has a guess, and it removes the middle-value tell completely.
- **Integration:** a new question type with `numeric_answer` and a tolerance, and a number-pad UI.

**13. Server question packs (written by friends).** Difficulty: Medium–Hard · Replayability: Very high
- **How it works:** friends submit questions, including in-jokes about the group. You approve them, and the pack can only be played in that Discord server.
- **Why it's fun:** the most personal content possible ("Who got lost in Prague?").
- **Integration:**
  - Add `guild_id` and `author_id` to `trivia_questions`, plus a submit RPC.
  - Approve with a saved SQL query.
  - Exempt packs from the 80-question gate (`app.js:1752-1756`).

**14. Picture rounds.** Difficulty: Medium · Replayability: High
- **How it works:** questions built around images such as flags, country outlines, public-domain paintings and NASA photos.
- **Why it's fun:** variety, and fast recognition makes them great in party rooms.
- **Integration:**
  - Add an `image_path` column.
  - Put the images in `dist/` and add them to the allowlist in `scripts/build-cloudflare.mjs`.
  - Lazy-load them.
  - Avoid film stills and logos, which are copyrighted or trademarked.

**15. Round review.** Difficulty: Easy · Replayability: Medium
- **How it works:** after a round, list every question with your answer, the right one, a one-line fact and the source, with a Report button.
- **Why it's fun:** "I *knew* that!", and arguments get settled.
- **Integration:** one RPC returning a completed run's questions and answers (the data already exists), plus the `fact` field (Q5).

**16. Report a question.** Difficulty: Easy · Replayability: indirect
- **How it works:** flag a question as wrong, ambiguous or outdated. After two reports it's hidden until you review it.
- **Why it's fun:** it keeps the bank trustworthy.
- **Integration:** a `question_reports` table and RPC, plus a trigger that sets `is_active = false`.

### Progression and identity

**17. Achievements.** Difficulty: Medium · Replayability: Medium–High
- **How it works:** badges such as:
  - **Perfect 10:** a streak of 10.
  - **Photo finish:** win by fewer than 50 points.
  - **Polymath:** level 3 in every category.
  - **Giant-slayer:** beat the #1 player.
- **Why it's fun:** goals beyond the score, and bragging rights.
- **Integration:** `achievements` and `player_achievements` tables, awarded in the existing completion triggers.

**18. Titles and cosmetics.** Difficulty: Easy–Medium · Replayability: Medium
- **How it works:** earned titles appear under your name ("Mythology Nerd", "Weekly Champion"). Name colours and avatar frames unlock with level.
- **Why it's fun:** status that friends can see.
- **Integration:** a `profiles.equipped_title` column, unlocked by XP levels and achievements.

**19. Best-of-three series.** Difficulty: Easy–Medium · Replayability: High
- **How it works:** both players see a Rematch button. The series score carries over ("Sam leads 2–1"), and there's a final screen after three games.
- **Why it's fun:** it settles "one more!" arguments.
- **Integration:** a `series_id` on `duel_matches`, and a rematch RPC that both players accept.

**20. Reactions and spectating.** Difficulty: Medium · Replayability: Medium
- **How it works:** watchers, and players between questions, send emoji reactions that float across everyone's screen. Players knocked out of a party round stay on as spectators.
- **Why it's fun:** the banter happens inside the game.
- **Integration:** a Supabase Realtime broadcast channel, with no database writes.

**21. Team mode (2v2, 3v3).** Difficulty: Medium (after the party room) · Replayability: High
- **How it works:** a party room split into teams, scored by sum or by best answer per question.
- **Why it's fun:** cooperation, and carrying a friend.
- **Integration:** a `team` column on the party players.

**22. Tournament night.** Difficulty: Medium–Hard · Replayability: Medium–High
- **How it works:** a bracket of 30-second duels for 4 or 8 players. The winner gets a trophy on their profile for the week.
- **Why it's fun:** a Friday-night ritual.
- **Integration:** bracket tables that reuse live duels, and a bracket screen.

**23. Personal stats page.** Difficulty: Easy–Medium · Replayability: Medium
- **How it works:** shows:
  - accuracy by category and difficulty
  - average response time
  - best time of day
  - your "nemesis question" (one you've missed three times)
- **Why it's fun:** self-improvement and pride in a specialism.
- **Integration:** aggregates over `game_run_answers` and `duel_answers`, shown in a tab in Account.

**24. Themed weeks and double XP.** Difficulty: Easy–Medium · Replayability: Medium–High
- **How it works:** for example, "Mythology Week: double mastery XP", plus seasonal packs.
- **Why it's fun:** novelty, and a reason to try other categories.
- **Integration:** an `events` table with dates and multipliers, read by the XP award functions.

**25. Lightning 30 and Marathon 120.** Difficulty: Easy · Replayability: Medium
- **How it works:** two more solo lengths, each with its own board.
- **Why it's fun:** variety, and they test different skills (speed versus stamina).
- **Integration:** new `game_modes` rows and leaderboard filters.

**26. Escalating difficulty.** Difficulty: Medium · Replayability: High
- **How it works:** questions get harder as your streak grows, from easy to medium to hard, and harder questions are worth more.
- **Why it's fun:** a run builds to a climax.
- **Integration:** select each next question by streak tier in `get_current_solo_question`, instead of inserting 80 questions up front.

**27. Discord rich presence and invites.** Difficulty: Easy–Medium · Replayability: indirect
- **How it works:** your Discord status shows "Trivia Rush · Science · 1,240". An Invite button opens Discord's invite dialog.
- **Why it's fun:** it pulls in friends who aren't playing yet.
- **Integration:**
  - Use `setActivity` and `openInviteDialog` after `authenticate`.
  - Rich presence needs an extra scope (`rpc.activities.write`); check the current docs.

**28. Play streaks with freezes.** Difficulty: Easy · Replayability: High
- **How it works:** counts consecutive days played in any mode. You earn one freeze a week to protect it.
- **Why it's fun:** a habit with low pressure.
- **Integration:** columns on `player_global_progress`, updated by the completion triggers.

**29. Mastery boss rounds.** Difficulty: Medium · Replayability: Medium–High
- **How it works:** each category level unlocks a boss: 10 hard questions with 3 lives. Beating it earns a badge.
- **Why it's fun:** long-term goals for specialists.
- **Integration:** a boss mode restricted to hard questions, unlocked from `player_category_progress`.

**30. Predictions.** Difficulty: Easy–Medium · Replayability: Medium
- **How it works:** before a duel or party round, people watching predict the winner. Correct calls earn "pundit points" on their own board.
- **Why it's fun:** people who aren't playing still have a stake.
- **Integration:** a `predictions` table settled in `finalise_duel`.

### Top 10, ranked

| Rank | Feature | Why it's in the top 10 |
|---|---|---|
| 1 | Party room (1) | Turns the Activity into a group event; this is what Discord Activities are for |
| 2 | Daily Challenge 2.0 (3) | The cheapest route to daily play; builds on code you already have |
| 3 | "Who's here" lobby (2) | Removes the biggest friction, and is the foundation for the party room |
| 4 | Rivalry records (4) | Easy, and turns every duel into a story |
| 5 | Beaten-score alerts (5) | Uses the existing notifications pipeline; brings people back |
| 6 | Weekly league (6) | Gives casual players a real chance every week |
| 7 | Server question packs (13) | In-jokes are the most memorable content you can have |
| 8 | Round review (15) | Completes the reveal moment and improves question quality |
| 9 | Best-of-three series (19) | Small change, lots of drama |
| 10 | Closest-number round (12) | The best variety for party rounds, and it kills a tell |

---

## 8. Scores

| Area | Score | Justification |
|---|---|---|
| **Gameplay** | 6/10 | The 60-second loop with speed bonus and streak multiplier is genuinely satisfying, and nobody can cheat it. But a wrong answer never shows the right one (B7), Pass is a trap (B11), three options plus tells make guessing strong (§4.3), and solo has only one shape. |
| **Multiplayer** | 5/10 | Server-authoritative live and turn-based duels, with Realtime plus polling, are well built. But it's one against one only, there's no way to leave (B4), the forfeit rule overrides the score (B3), abandoned duels are never finalised (B5) and old duels reopen (B1). |
| **Replayability** | 5/10 | 1,450 questions, global and category XP, and a daily board give reasons to return. But solo replays the same order on its second cycle with fixed answer positions, duels repeat within an evening, daily repeats from about day 11, and rewards are hidden. |
| **Question quality** | 6/10 | Clean, balanced and sourced, with no exact duplicates and a real audit pipeline. Held back by systematic tells (84% middle value, qualifier words), about 15 wrong or debatable questions, duplicated facts and broad sources. |
| **Social features** | 5/10 | There's a lot of plumbing: friends, invites, challenges, push and email, history, leaderboards, a daily board, blocks and reports. But players can't recognise each other (B13), friends are added by number (B16), presence is absent (B17) and nothing shows rivalry. |
| **Visual design** | 8/10 | A strong, consistent identity with attractive icons and a polished leaderboard. Points off for clipped desktop panels, default-blue links, hidden XP, small misalignments and a crowded header. |
| **User experience** | 6/10 | The main path (pick a category, then Start) is clear. Inconsistent labels, split sound controls, raw errors, endless spinners, no leave button and a results screen with no next step make it feel rough around the edges. |
| **Reliability** | 6/10 | Answers save as you go, cron finalises solo runs, saving retries, and the tests pass. But B1, B3, B5, B8 and B14 are all reachable in normal play. |
| **Code quality** | 6/10 | The backend is an 8: disciplined SQL, locked search paths, explicit grants, good tests. The frontend is a 4: a 5,589-line file, three monkeypatch layers, re-rendering from a proxy DOM, hotfix stylesheets and dead code. |
| **Security** | 8/10 | RLS with RPC-only writes, server scoring, private schemas, minimal Discord scopes, and privacy controls that are themselves tested. The rest are minor: a public personal email, leftover grants, an orphaned-user path, and dispatch open to any user. |
| **Maintainability** | 5/10 | Good tests and docs. But two schema histories, the seed applied by hand, CI committing to branches, layered patches and manual cache-busting mean every change touches several places. |
| **Overall enjoyment potential** | 8/10 | Today it's about a 6 for a friend group. With Phase 1, Daily 2.0, real names and a party room, it could easily be the thing your server opens every evening. |

---

## 9. Roadmap

Difficulty uses the same scale as section 7. Impact is the effect on a friend group.

### Phase 1: Bugs and essentials (about two weekends)

| # | Item | Difficulty | Impact | Depends on |
|---|---|---|---|---|
| 1.1 | Remove the saved duel once the results are shown (B1) | Easy | High | – |
| 1.2 | Treat a forfeit as a loss in History (B2) | Easy | Medium | – |
| 1.3 | Decide by score unless the absent player was away for most of the match; fix the comment (B3) | Easy–Medium | High | – |
| 1.4 | Leave match and leave room, with a `leave_duel` RPC (B4) | Medium | Medium | 1.3 |
| 1.5 | One-minute cron that finalises overdue live duels (B5) | Easy | Medium | – |
| 1.6 | Timeout on the duel refresh RPC (B6) | Easy | Low | – |
| 1.7 | Highlight the correct answer; 1.5-second reveal after a miss (B7) | Easy–Medium | High | – |
| 1.8 | Resume or abandon an active solo run (B8) | Medium | Medium | – |
| 1.9 | Narrow the alias rename, and prompt for a name on first launch (B13) | Easy–Medium | High | Appendix B check 1 |
| 1.10 | Make Discord account creation idempotent (B14) | Easy–Medium | Medium | – |
| 1.11 | Point `SITE_URL` at Cloudflare (B19) | Easy | Medium | – |
| 1.12 | Friendly errors with Retry; remove the "Phase" copy (B25, B28) | Easy | Medium | – |
| 1.13 | Fix voice matching and key labels (B9, B10) | Easy | Low–Medium | – |
| 1.14 | Fix the 15 questions in §4.4 and the duplicated facts in §4.2 | Easy | Medium | – |
| 1.15 | Run the Deno tests in CI; add one two-client duel test | Medium | Medium | 1.3, 1.4 |

### Phase 2: Improve the existing gameplay

| # | Item | Difficulty | Impact | Depends on |
|---|---|---|---|---|
| 2.1 | Shuffle answer positions per run on the server (Q1) | Medium | High | – |
| 2.2 | Rebalance numeric and qualifier distractors; add the tells to the audit (Q2–Q4) | Medium (content) | High | – |
| 2.3 | Reshuffle solo cycles (random within "seen longest ago" groups) | Easy | Medium | – |
| 2.4 | Duels avoid questions either player has seen recently | Medium | Medium | – |
| 2.5 | Pass keeps the streak and costs 2 seconds (B11) | Easy | Low–Medium | – |
| 2.6 | Speed-bonus grace period (B12) | Easy | Low | – |
| 2.7 | Daily Challenge 2.0 core: timer, reveal, points, tie-break, 30-day membership with silent re-check (B20–B22) | Medium | High | 1.12 |
| 2.8 | Round review (feature 15) | Easy–Medium | Medium | Q5 helps |
| 2.9 | Escalating difficulty (feature 26) | Medium | Medium | 2.1 |

### Phase 3: Visual polish

| # | Item | Difficulty | Impact | Depends on |
|---|---|---|---|---|
| 3.1 | Results card: XP and level-ups visible, personal best, rank change, Play again and Challenge (B24) | Medium | High | 2.8 |
| 3.2 | Desktop home without clipped panels; top three plus your rank (B26) | Easy–Medium | Medium | – |
| 3.3 | Header clean-up: one sound menu, level inside the account chip, hidden during play | Easy | Medium | – |
| 3.4 | Multiplier pill and "+points ×2" floats on the question screen | Easy | Medium | – |
| 3.5 | One settings sheet | Easy–Medium | Medium | 3.3 |
| 3.6 | Consistent labels, link colours, leaderboard footer overlap, XP text wrap | Easy | Low | – |
| 3.7 | Skeleton loading states with timeouts | Easy | Medium | 1.12 |
| 3.8 | Merge the hotfix stylesheets into their parents | Medium | Low (maintenance) | – |

### Phase 4: Social and competitive

| # | Item | Difficulty | Impact | Depends on |
|---|---|---|---|---|
| 4.1 | SDK `authenticate`, the "Who's here" lobby and one-tap challenges (feature 2) | Medium | High | – |
| 4.2 | Rivalry records (feature 4) | Easy | High | – |
| 4.3 | Beaten-score alerts (feature 5) | Easy–Medium | High | 1.11 |
| 4.4 | Real presence from `last_seen_at` (B17) | Easy | Medium | – |
| 4.5 | Weekly league, with Friends and This week leaderboard views (feature 6) | Medium | High | – |
| 4.6 | Fair duel ranking: Elo, or win rate with a minimum number of games (B23) | Medium | Medium | – |
| 4.7 | Best-of-three series (feature 19) | Easy–Medium | Medium | 1.1 |
| 4.8 | Daily share line (part of feature 3) | Easy | Medium | 2.7 |
| 4.9 | Achievements and titles (features 17, 18) | Medium | Medium | – |

### Phase 5: New modes and replayability

| # | Item | Difficulty | Impact | Depends on |
|---|---|---|---|---|
| 5.1 | Party room (feature 1) | Hard | Very high | 1.3, 1.4, 4.1 |
| 5.2 | Closest-number and picture rounds (features 12, 14) | Medium | High | 5.1 for best effect |
| 5.3 | Server question packs (feature 13) | Medium–Hard | High | Report a question (feature 16) for moderation |
| 5.4 | Sudden Death, Lightning 30, Marathon 120 (features 10, 25) | Easy–Medium | Medium | – |
| 5.5 | Ghost race (feature 7) | Medium | Medium | – |
| 5.6 | Category draft duels (feature 8) | Medium | Medium | – |
| 5.7 | Grow every category to 150 questions; add Music, TV and Football | Ongoing | High | 2.2 |
| 5.8 | Team mode and tournament night (features 21, 22) | Medium–Hard | Medium | 5.1 |

---

## 10. Final questions

**What works well?**
- **The backend.** Scoring, timing and results all live on the server, behind disciplined SQL and a test suite that passes. Nobody can argue that someone cheated.
- **The visual identity.** It's distinctive, consistent and fun.
- **The core loop.** Sixty seconds of speed plus streaks is easy to learn and satisfying to master.
- **The question bank and its pipeline.** It's clean and balanced, and there is a real build and audit process.
- **The privacy and safety work.** Opt-in handles, blocks, reports, deletion requests and anonymous-user clean-up are more care than most hobby projects take.
- **The boring essentials.** Account switching and answer saving work.

**What feels unfinished?**
- **The redesign.** New screens are drawn on top of old ones, with three monkeypatch layers and hotfix stylesheets.
- **The social layer.** Friends are added by number, the presence code paths receive no data, and players see aliases instead of names.
- **The daily challenge.** No timer, no reveal, and ties.
- **Results.** XP is hidden, there's no review and no obvious next step.
- **Error and loading states.** They still show developer copy.
- **The move from GitHub Pages to Cloudflare.** `SITE_URL`, the meta description and the README still point to GitHub Pages.

**What are the five most important fixes?**
1. **The forfeit rule and forfeits shown as wins** (B3, B2). These change results and make records disagree.
2. **Names** (B13). Rivalry needs recognisable people.
3. **Show the correct answer** (B7). It's the reveal moment, and the quality feedback loop.
4. **Saved duels and solo resume** (B1, B8). Players see the wrong screen or a database error in normal use.
5. **Shuffle answers and fix the tells** (Q1, Q2). These keep the game about knowledge as friends get better at it.

**What are the five most exciting features?**
1. Party room
2. Daily Challenge 2.0 with a share line
3. A "Who's here" lobby with one-tap challenges
4. Rivalry records plus beaten-score alerts
5. Server question packs written by friends

**What should be removed or simplified?**
- **Pass.** Remove it, or make it worth something (B11).
- **The duplicate sound controls.** Merge the header Sound button and the Music chip, and take Sound out of the mobile bottom nav.
- **The Back button on the Online screen.** The mode switch already does the same job.
- **Dead code.** The presence branches, `questions.js` and `shuffle()`.
- **The three monkeypatch layers.** Replace them with an event bus.
- **The hotfix stylesheets.** Fold them into their parents.
- **The CI auto-commit of `index.html`.** Fail the check instead.
- **Duel options.** Default to a 60-second live duel and tuck 30 and 90 seconds and turn-based under "More options".
- **Hourly daily verification.**
- **Voice answers.** Hide them until B9 is fixed; keep the voice host, which works.

**What would make friends play every evening?**
A small ritual with a social payoff:
1. **Daily Challenge 2.0 in the morning.** Two minutes, one shot, and the result pasted in the channel.
2. **A party room in the evening voice call.** The main event, about ten minutes.
3. **Rivalry pings during the day.** "Sam beat your score" pulls people back in.
4. **A weekly league crown on Sunday night.** A reason for one more game.
5. **Server question packs.** In-jokes are content they can't get anywhere else.

**What would I work on first?**
1. **The first evening:**
   - 1.1 (saved duel)
   - 1.2 (forfeit shown as a loss)
   - 1.3 (forfeit rule)
   - 1.7 (reveal)
   - 1.11 (`SITE_URL`)

   Each is a few lines or a small migration, and together they fix the things that undermine trust in results.
2. **Names** (1.9), after running Appendix B check 1, before more friends see a board full of aliases.
3. **Daily Challenge 2.0** (2.7), because it's the cheapest route to daily play.
4. **The "Who's here" lobby** (4.1), which is the foundation for the party room (5.1), the big bet.

---

## Appendix A: Test results

I ran every suite in a copy of the repository on 17 December 2026, with Node 22.

| Suite | Result | Notes |
|---|---|---|
| `test:questions` | Pass | 1,450 questions; positions 484/483/483 |
| `test:content` | Pass | 0 blockers; 149 ambiguity warnings, 136 sensitivity warnings, 15 broad-source warnings |
| `test:baseline` | Pass | Baseline replay; legacy coverage |
| `test:database` | Pass | Includes `legacy_score_rpc_closed`, `reconnect_forfeit_rule`, `draw_rule`, `opponent_correctness_private`, `hidden_target_score`, `pass_counted_incorrect` |
| `test:global-progression` | Pass | |
| `test:global-progression-solo` | Pass | |
| `test:global-progression-live-duels` | Pass | |
| `test:global-progression-turn-based` | Pass | |
| `test:global-progression-backfill` | Pass | |
| `test:category-progression` | Pass | |
| `test:local-development` | Pass | |
| `test:frontend` | Pass | 327 checks passed, 0 failed |
| `test:cloudflare` | Pass | 40 allowlisted files |
| Deno: `tests/discord-daily-access.test.ts`, `tests/player-privacy.test.ts` | Pass (2 of 2) | Not part of `npm test` or CI |
| `test:solo-cron` | **Not run** | Needs a Docker daemon, which this environment doesn't have. It runs in CI. |

`test:database` writes SQL files into the repository root while it runs, which is why I ran everything in a copy. Your working tree was not touched.

---

## Appendix B: Read-only checks to run against production

These settle the **[Unknown]** items. Each is a read-only query you can run in the Supabase SQL editor. Nothing below changes data.

```sql
-- 1. Has the privacy migration (20261217220024, with the alias rename) been applied?
select version from supabase_migrations.schema_migrations order by version desc limit 5;

-- 2. How many players are on an automatic "Player xxxxxxxx" alias?
select count(*) filter (where display_name ~ '^Player [0-9a-f]{8}$') as auto_aliases,
       count(*) as profiles
from public.profiles;

-- 3. Do the cron jobs exist (solo clean-up, privacy, and any notification dispatch job),
--    and are any failing?
select jobname, schedule, active from cron.job;
select j.jobname, d.status, d.return_message, d.start_time
from cron.job_run_details d
join cron.job j using (jobid)
where d.status <> 'succeeded'
order by d.start_time desc
limit 20;

-- 4. Live duels stuck after their end time (B5)
select count(*) from public.duel_matches
where match_format = 'live'
  and status in ('countdown', 'active')
  and ends_at < now() - interval '5 minutes';

-- 5. Discord accounts with no link row, i.e. locked out (B14)
select u.id, u.created_at
from auth.users u
left join public.discord_links d on d.user_id = u.id
where u.email like 'discord-%@triviarush.internal'
  and d.user_id is null;

-- 6. Notification queue health
select channel, status, count(*)
from public.notification_deliveries
group by 1, 2
order by 1, 2;

-- 7. Anonymous users currently held
select count(*) from auth.users where is_anonymous;

-- 8. Reports and account requests waiting for you
select count(*) from trivia_private.player_reports;
select count(*) from trivia_private.account_requests;
```

**Also check by hand:**
- the `SITE_URL` secret for `dispatch-notifications`, under the Supabase dashboard's Edge Function secrets (B19)
- whether `https://cambo2k20.github.io/TriviaRush/` still serves an old copy of the game
- whether your plan pauses the project after a period of inactivity (§6.8)

**About check 1:** the privacy migration is dated today. If it hasn't been pushed yet, now is the time to narrow the rename loop (`20261217220024_player_privacy.sql:406-412`) to profiles whose name matches their stored Discord name.
