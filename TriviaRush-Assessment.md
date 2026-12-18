# Trivia Rush: Independent Project Assessment (second review)

**Date:** 18 December 2026
**Code assessed:** `main` at commit `5c0f3b0`, "Add co-op play with The Climb and lobby voting (#69)"
**Compared with:** the first review of commit `8d88ab8`, dated 17 December 2026. That version of this report is in git history at commit `d94a8be`.
**What changed in between:** five pull requests (#65–#69): 57 files, +6,225 / −862 lines, six new migrations, three new game modules, and five new test scripts.

> **How to read this report.** Each finding carries a label:
> - **[Confirmed]**: I reproduced it with a test, a script or a screenshot, or the code path is unambiguous.
> - **[Likely]**: the code path is clear, but I couldn't run it against the live services.
> - **[Unknown]**: it depends on production state I couldn't see.
>
> File references are `path:line` at commit `5c0f3b0`. "Baseline" means `supabase/migrations/20260718172854_remote_schema_baseline.sql`.
> Findings from the first review keep their IDs: **B1–B28** for bugs, **Q1–Q7** for the question bank. New findings are **N1–N12**.

---

## Contents

- [At a glance](#at-a-glance)
- [How I assessed it](#how-i-assessed-it)
- [1. How the project works now](#1-how-the-project-works-now)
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

This is a big step forward. In one day of changes the project picked up the feature the first review ranked first, a party room for everyone in the Discord call. It also fixed most of the bugs that undermined trust in results.

**What landed**
- **Party Rush.** A 2–16 player party game that joins everyone in the same Discord Activity automatically. It has rotating category picks, five rounds of three questions, server-side scoring, spectators, host hand-over and end-of-game awards.
- **The Climb.** A co-op 12-step ladder with rotating captains, team suggestions, four shared lifelines, two checkpoints and banking. It is the most original thing in the project.
- **A lobby vote** between the two modes.
- **Fixes:** most duel and solo bugs from the first review. Forfeits no longer override scores, finished duels no longer reopen, there's a leave button, abandoned duels are settled by cron, solo resumes after a reload, the correct answer is highlighted, and answers are shuffled per deal.
- **A timed daily challenge** with reveals, a speed tie-break and a recap.
- **A round review** that lists your missed questions first.
- **Recovery** after a reload, and a nickname prompt for players stuck on "Player 3f9a2b1c".
- **Question bank:** 158 cards rebalanced. The "middle number" tell is gone (84% → 34%), and give-away pairs dropped from 14 to 0.
- **Tests:** all 18 suites I could run pass, and the new tests cover every new mode end to end.

**What still holds it back**
- **N2.** Party Rush depends on a server-membership check that expires after one hour. Re-checking it opens Discord's consent dialog, so friends see it on most evenings and sometimes in the middle of a game.
- **N3.** Nothing about a party game is saved: no winner, no stats, no XP. Its questions are not recorded as seen either, so an evening of parties repeats questions.
- **N1.** One dropped player makes every remaining question wait the full 15 seconds.
- **B16, B17.** Friends are still added by four-digit account number, and presence still never shows.
- **B11, B14, B26.** A few first-review items remain: Pass is still worse than guessing, the rare first-sign-in lockout, and desktop layout clipping.

| Area | First review | Now |
|---|---|---|
| Gameplay | 6 | **8** |
| Multiplayer | 5 | **8** |
| Replayability | 5 | **7** |
| Question quality | 6 | **7** |
| Social features | 5 | **7** |
| Visual design | 8 | **8** |
| User experience | 6 | **7** |
| Reliability | 6 | **8** |
| Code quality | 6 | **6** |
| Security | 8 | **8** |
| Maintainability | 5 | **6** |
| **Overall enjoyment potential** | **8** | **9** |

Justifications are in [section 8](#8-scores).

**Five most important fixes now** (details in [section 2](#2-bugs-and-broken-functionality)):
1. Stop the hourly Discord consent dialog. Keep server membership for weeks, not an hour, and re-check with `prompt: "none"` (N2, previously B21).
2. Close a Party Rush question as soon as every *connected* player has answered (N1).
3. Record party questions as seen, so an evening of parties doesn't repeat them (N3).
4. Let people add friends from the party roster instead of by account number, and fix presence (B16, B17).
5. Make Pass cost less than a wrong guess (B11).

**Five most exciting features now** (details in [section 7](#7-thirty-feature-ideas)):
1. Party night history: a per-server table of Party Rush wins, best Climbs and award counts.
2. Rivalry records ("You 12–9 Sam") across duels and parties.
3. Friend-written server question packs, played inside Party Rush.
4. A closest-number round in Party Rush.
5. A daily Climb: the same ladder for the whole server once a day, solo, compared by height reached.

---

## How I assessed it

**What I read**
- Every line of the diff from `8d88ab8` to `5c0f3b0`.
- The six new migrations in full:
  - `20261218003511_recover_games_and_settle_duels.sql`
  - `20261218011857_gameplay_and_daily_rounds.sql`
  - `20261218011901_timed_server_challenge.sql`
  - `20261218011905_rebalance_question_choices.sql`
  - `20261218044706_party_rush.sql`
  - `20261218051153_the_climb.sql`
- The new modules `party-rush.js`, `the-climb.js` and `voice-answers.js`, and the changes to `app.js`, `daily-server.js`, `social-redesign.js`, `progression-ui.js` and `index.html`.
- For every first-review finding, I re-read the code it pointed at.

**What I ran**
- Every suite in `npm test`, the four standalone smoke tests, and both Deno tests. I ran them in a copy of the repository, because `test:database` writes SQL files into the repo root while it runs. All 18 passed ([Appendix A](#appendix-a-test-results)).
- `test:solo-cron` needs Docker, which this environment doesn't have, so I didn't run it.

**Question bank**
- I re-ran my first-review scripts over the updated `data/categories/*.json` and compared the results line by line.

**UI**
- I served a scratch copy of the site and drove it with Playwright, with the Supabase client replaced by a mock and every outside request blocked.
- I fed the real `party-rush.js` and `the-climb.js` a fake Discord SDK and server responses shaped like `party_view` and `climb_view`. The layouts are real; the data is invented.
- 30 new screenshots at 1024×576 (landscape Discord), 390×844 (phone) and 1280×800 (desktop).

**What I did not do**
- Load the live site. A first visit calls `signInAnonymously()` (`app.js:705`), which would write to production.
- Query production.
- Run anything inside Discord.
- Change any file other than this report.

---

## 1. How the project works now

The architecture from the first review is unchanged: a vanilla JS frontend on Cloudflare Workers static assets, and Supabase for everything else. What's new sits on top of it.

### 1.1 New server pieces

**Game recovery** (`20261218003511_recover_games_and_settle_duels.sql`)
- `get_game_recovery(p_saved_match)` tells a returning client one of three things:
  - there's an active solo run to resume;
  - there's a duel to rejoin;
  - the player should be offered a nickname (`choose_nickname`).
- `trivia_private.settle_live_duel(p_match_id, p_now, p_leaver)` now decides every live duel. It records a forfeit only when a player explicitly leaves before the end; otherwise score or a draw decides. "A stale connection alone never costs a player the win."
- `leave_live_duel(p_match_id, p_forfeit)` gives players a real exit. Leaving before the start cancels the duel; leaving during play needs a confirmation and counts as a forfeit.
- A one-minute cron job, `settle-overdue-live-duels`, settles abandoned duels and expires stale waiting rooms.

**Fair dealing** (`20261218011857_gameplay_and_daily_rounds.sql`)
- `trivia_private.draw_questions(players, category, amount)` deals solo, duel and party questions:
  - questions no listed player has seen come first;
  - after that, the least recently seen, in batches of ten;
  - answer order is shuffled per deal (`:10-35`).
- Each dealt card is snapshotted into a new `card jsonb` column, so later question edits can't change a round in progress.
- `get_round_review(p_round_id, p_format)` returns the caller's own answers for a finished round, with the correct option.

**Timed daily** (`20261218011901_timed_server_challenge.sql`)
- 15 seconds per question, a speed bonus of up to 20 points, and a reveal between questions.
- Ranking is by score, then points, then total time. The pack avoids prompts the server has had in the last 30 days.

**Party rooms** (`20261218044706_party_rush.sql`, `20261218051153_the_climb.sql`)
- Two private tables, keyed by Discord guild and Activity instance:
  - `trivia_private.party_rooms`: one row per party, holding the phase, the deadline, the dealt cards and a `climb jsonb` state.
  - `trivia_private.party_seats`: one row per player, holding the score, the answer and the votes.
- One RPC, `party_rush(p_guild, p_instance, p_client, p_action, p_step, p_pick)`, runs the whole party:
  - it is a state machine (`party_request`, `:173-353`) wrapped by a router (`party_route`, the_climb `:221-311`);
  - each call locks the room row, advances the phase if its deadline has passed, applies the action, and returns a view;
  - the view never contains another player's choice or the answer before the reveal.
- **Phases:** `lobby → pick (12s) → ready (3s) → question (15s) → reveal (5s)`, three questions per round. Each round ends in `standings (6s)`, and five rounds end in `final (30s)`. The Climb uses `climb_turn (45s)`, `climb_poll (12s)`, `climb_reveal (5s)` and `climb_final (30s)`.
- **Clean-up:** an hourly cron job, `clear-idle-activity-parties`, deletes rooms idle for an hour. A room idle for two minutes mid-game resets to the lobby (`party_rush.sql:217-223`).

### 1.2 New client pieces

- **`party-rush.js`** (530 lines) runs a polling loop.
  - Every 0.75–2.6 seconds depending on phase, it re-aims each poll at the shared server deadline, so all players see a phase change within a round trip of each other (`:404-407`).
  - On "not a member" (`PT403`), it asks Discord to authorise the `guilds.members.read` scope and verifies through the `discord-auth` Edge Function (`:429-444`).
  - It opens automatically on the Home screen inside a Discord server (`app.js:565-572`).
- **`the-climb.js`** (126 lines) renders the ladder, suggestions and lifelines.
- **`voice-answers.js`** (28 lines) replaces the old voice matcher.
- **`app.js`** gained the round review, the leave-duel dialog, the nickname prompt, the multiplier badge, `revealChoices` (correct-answer highlighting) and recovery on launch.

### 1.3 Tests

New PGlite tests drive the real migrations:
- `gameplay-test.mjs`
- `game-recovery-test.mjs`
- `party-rush-test.mjs`
- `climb-test.mjs`
- additions to `daily-server-test.mjs`

New jsdom checks drive the new screens. CI (`verify.yml`) now also runs `test:content` and the daily-server smoke test.

---

## 2. Bugs and broken functionality

Severity reflects the impact on a friend group. **High:** players will notice it regularly, or it changes results. **Medium:** noticeable or confusing. **Low:** polish.

### 2.1 What happened to the first review's findings

| ID | First-review finding | Status | Evidence |
|---|---|---|---|
| B1 | A finished duel reopens on the next launch | **Fixed** | `showDuelResults` now calls `stopDuelRuntime()`, which always clears saved state (`app.js:5405`, `5442-5466`). Launch uses server recovery, not local storage (`app.js:4015-4027`). |
| B2 | A forfeit is shown as a win in History | **Fixed** | `normaliseOutcome` maps `forfeit` to a loss (`social-redesign.js:1013-1014`). The server writes `win` for the other player. |
| B3 | Away for the final 12 seconds forfeits a winning duel | **Fixed** | `settle_live_duel` forfeits only an explicit leaver (`20261218003511…sql:3-171`). |
| B4 | No way to leave a live duel | **Fixed** | "Leave duel" button, confirmation dialog and `leave_live_duel` (`app.js:5365-5399`). |
| B5 | Abandoned live duels never finalised | **Fixed** | `settle-overdue-live-duels` cron, every minute. |
| B6 | A stalled request can freeze the duel screen | **Fixed** | Duel calls go through `readOptionalRpc`, with an 8-second timeout and a caught error (`app.js:3162-3165`, `5093`). |
| B7 | Wrong answers never highlight the correct one | **Fixed** | `revealChoices` (`app.js:506-520`) in solo, pass and duels. Screenshot confirmed. |
| B8 | Reload mid-run blocks solo for 60 seconds | **Fixed** | `get_game_recovery` and `resumeSolo` (`app.js:3962-3986`). A failed start also checks recovery (`app.js:2644-2652`). |
| B9 | Voice input can pick the wrong option | **Fixed** | Exact full-answer match first, then "option A/B/C"; a bare "a" is ignored (`voice-answers.js`). |
| B10 | A/B/C labels vs 1/2/3 keys | **Fixed** | Both 1–3 and A–C work in solo, duels and parties (`app.js:5497-5511`). |
| B11 | Pass is strictly worse than guessing | **Not fixed** | A pass still resets the streak and scores nothing (`20261218011857…sql:670-685`). |
| B12 | Round trips count against the speed bonus | **Not fixed** | Response time is still measured from `current_question_started_at` (`:663-668`). Low. |
| B13 | Everyone becomes "Player xxxxxxxx" | **Mostly fixed** | Launch now offers "What should friends call you?" with "Keep …" (`app.js:4024-4026`, `requestPlayerName(true)`). The blanket rename itself is unchanged, but the prompt repairs it. |
| B14 | Partial first sign-in can lock a Discord user out | **Not fixed** | `discord-auth/index.ts` is untouched. |
| B15 | `alert()` during profile setup | **Mostly fixed** | Name errors are inline now. Two `alert()` calls remain, for rare states (`app.js:753`, `846`). |
| B16 | Friends added only by account number | **Not fixed** | `addFriend` still sends `p_account_number` (`app.js:4746-4754`). |
| B17 | Presence never shows | **Not fixed** | `social-redesign.js:998-1006` is unchanged, and the server still returns no presence field. |
| B18 | History totals from the last 30 matches only | **Not fixed** | Unchanged. |
| B19 | Notification links open GitHub Pages | **Fixed** | `deploy-notification-function.yml:25` and a host mapping in `dispatch-notifications/index.ts`. |
| B20 | Daily scores out of five, ties by account number | **Fixed** | Points with speed bonuses, ranked by `score, points, elapsed_ms` (`20261218011901…sql`). |
| B21 | Daily membership expires hourly; consent dialog | **Not fixed, and now worse** | See **N2**. |
| B22 | Daily: no feedback, no timer, random difficulty | **Mostly fixed** | Timer, reveal, review and recap are in. The pack still ignores difficulty. |
| B23 | Duel ranking rewards volume | **Not fixed** | Still ordered by `wins desc` first (baseline `:4732`). |
| B24 | XP and level-ups hidden on results | **Fixed** | A visible XP bar with "Level up!" (`progression-ui.js:376-386`). Screenshot confirmed. |
| B25 | Developer error messages, endless spinners | **Partly fixed** | Start and leave errors are friendly now. "Phase 4A" (`app.js:1866`) and "Phase 2 Supabase SQL migration" (`app.js:3948`) remain. |
| B26 | Desktop home clips panels; leaderboard footer overlaps | **Not fixed** | Re-captured at 1280×800: the category grid still cuts off after Game of Thrones, and the footer still covers row 2. |
| B27 | Anonymous user per first web visit | **Not fixed** | `getBrowserPlayer` (`app.js:700-705`). Low. |
| B28 | Stale copy | **Partly fixed** | README is current. The meta description still says "built for GitHub Pages" (`index.html:7`). |

**Account switching** remains solid. Every new module registers a reset and checks `state.accountVersion`: `party?.reset()`, `clearReview()` and `progression-ui.js:23-28`.

### 2.2 New findings

| ID | Area | Finding | Severity | Label |
|---|---|---|---|---|
| N1 | Party Rush | One disconnected player makes every question wait the full 15 seconds | Medium | Confirmed |
| N2 | Party / Daily | Membership expires hourly; re-verifying shows Discord's consent dialog, sometimes mid-game | High | Confirmed |
| N3 | Party / Climb | Nothing is saved, and party questions aren't marked as seen, so evenings repeat questions | High (for rivalry) | Confirmed |
| N4 | Party Rush | The "Fastest" bonus is decided by milliseconds that include network time | Low | Confirmed |
| N5 | Party | A player who chose "Leave" shows as "Reconnecting" for the rest of the game | Low | Confirmed |
| N6 | Party | Parties work only in a server, not in DMs or group DMs | Low | Likely |
| N7 | Invites | The duel invite link hard-codes the production hostname | Low | Confirmed |
| N8 | Questions | In-place question fixes change how old rounds read in History and Review | Low | Confirmed |
| N9 | Party | Party category rounds and the daily pack ignore difficulty | Low | Confirmed |
| N10 | Climb | Disabled lifelines look almost the same as usable ones | Low | Confirmed (screenshot) |
| N11 | UI | The nickname dialog's title wraps badly at Discord landscape size | Low | Confirmed (screenshot) |
| N12 | Party | The lobby opens automatically for a player alone in the Activity | Low | Confirmed |

### 2.3 Details

**N1. One disconnected player makes every question wait the full 15 seconds.** [Confirmed] Medium
- **Cause:** a question closes early only when no *playing* seat is still unanswered:
  `not exists (select 1 from trivia_private.party_seats where room_id=r.id and playing and choice is null)` (`20261218044706_party_rush.sql:319-320`).
  That check doesn't look at `seen`. A player who closed Discord, chose "Leave" (which sets `seen='-infinity'`, `:212-215`) or lost signal keeps `playing = true`, and never answers.
- **Effect:**
  - Every remaining question runs to the deadline. If friends usually answer in about 5 seconds, a 15-question game gains roughly 2½ minutes of waiting.
  - The "2 / 4 in" counter never reaches the total.
  - The Climb gets this right: its poll check uses `seen>cutoff` (`the_climb.sql:99-101`).
- **Fix:** add `and seen > cutoff` to the early-close check. A returning player still gets the next question. One line.

**N2. Server membership expires every hour, and re-verifying opens Discord's consent dialog.** [Confirmed] High
- **Cause:** three pieces combine.
  1. `confirm_daily_server_member` stores `expires_at = statement_timestamp() + interval '1 hour'` (`20261206054659_daily_server_challenges.sql:42`).
  2. Every Party Rush request checks `m.expires_at > t` (`20261218044706_party_rush.sql:187-192`), so the check runs on every poll, not just on join.
  3. On `PT403` the client calls `authorize` with the `guilds.members.read` scope and **no** `prompt: "none"` (`party-rush.js:434-436`; the same in `daily-server.js:257-259`). Main sign-in does use `prompt: "none"` (`app.js:68-72`).
- **Effect:**
  - The party lobby opens on its own at launch (`app.js:565-572`). So on the first launch of almost every evening, each friend sees Discord's authorisation modal before they can do anything.
  - Worse, an hour after joining, the next poll fails mid-game. The modal appears over a question while the client pauses (`s.pending = true`, up to 60 s). The player misses questions, and their seat scores nothing for them.
  - On a long evening this happens to each player about once an hour.
- **Fix:**
  - Store membership for 30 days, or slide `expires_at` forward on each successful request. For a friends' server, being removed from the server is rare, and blocks already exist for the case that matters.
  - Try `authorize` with `prompt: "none"` first, falling back to the normal prompt only if that fails.
  - Optionally re-verify in the background when fewer than 10 minutes remain, instead of waiting for a `PT403`.

**N3. Nothing about a party game is saved, and its questions are not recorded as seen.** [Confirmed] High for friendly rivalry
- **Cause:**
  - The migration says so deliberately: "No permanent party history or extra credits in Solo / Duels" (`party_rush.sql:367`).
  - Seats are reset on return to the lobby (`:334-341`), and idle rooms are deleted after an hour (`:371-372`).
  - `draw_questions` builds its "seen" history only from `game_run_answers` and `duel_answers` (`20261218011857…sql:13-19`). Party Rush and The Climb never write to either.
- **Effect:**
  - Nobody can answer "who won last night?", and the awards (Quick Draw, Confidently Wrong, Comeback King) vanish after 30 seconds.
  - Party play earns no XP, so the progression system ignores the mode most likely to be played together.
  - **Repeats grow as the group plays more solo.** Party picks draw three questions from the pool nobody in the group has seen. In a 100-question category, two picks of the same category have about a 9% chance of sharing a question when that pool is 100. That rises to 28% when it's 30, and 71% when it's 10. The pool shrinks every time anyone in the group plays that category solo or in a duel, and party games never shrink it, so the same "unseen" questions come back game after game.
  - The Climb draws from about 560 easy, 600 medium and 290 hard cards, so it repeats much less, but it has the same blind spot.
- **Fix:**
  - **Smallest step:** a `party_seen(guild_id, question_id, seen_at)` table written when cards are dealt (`party_rush.sql:291-293`, `the_climb.sql:301`), and included in the `history` CTE.
  - **Next step:** a `party_results` row per finished game (winner, scores, awards) for a per-server "party night" table.
  - I'd keep XP out of it at first, to stay true to "no extra credits".

**N4. The "Fastest" bonus is decided by milliseconds that include network time.** [Confirmed] Low
- **Cause:** `response_ms` is measured from when the server switched the phase to `question` (`party_rush.sql:316`). That switch happens on whichever client's poll arrives first after the ready deadline. Clients aim at the deadline (`party-rush.js:405-407`), which is good, but each player still sees the question about one request-and-response later.
- **Effect:** the speed bonus moves by under a point per 100 ms, which is harmless. The +25 "Fastest" award, though, can go to the friend on the better connection. This is the B12 pattern again.
- **Fix:** none needed for now. If it irritates people, award "Fastest" to everyone within 250 ms of the best time.

**N5. A player who chose "Leave" shows as "Reconnecting" for the rest of the game.** [Confirmed] Low
- `drawRoster` shows `!p.online ? "Reconnecting"` for any playing seat that is offline (`party-rush.js:202`). An explicit leave sets `seen='-infinity'` but keeps `playing`.
- **Fix:** return a `left` flag from `party_view` (true when `seen = '-infinity'`) and show "Left".

**N6. Parties work only in a Discord server.** [Likely] Low
- `available()` needs `sdk.guildId` (`party-rush.js:55-58`), and the server needs a verified guild member (`party_rush.sql:187-193`). Activities launched in a DM or group DM have no guild, so the party entry is hidden there.
- This doesn't matter if your friends always play in the server's voice channel. If they sometimes call in a group DM, the lobby could use the Activity instance alone, with membership replaced by "is in this instance".

**N7. The duel invite link hard-codes the production hostname.** [Confirmed] Low
- `copyDuelInviteLink` builds the Discord-side link from a literal workers.dev address (`app.js:5335`). A custom domain or a second deployment would silently send invites to the old address.
- **Fix:** add `siteUrl` to `runtime-config.js`, generated at build time like the Supabase settings.

**N8. In-place question fixes change how old rounds read.** [Confirmed] Low
- The recovery migration and the rebalance migration edit `trivia_questions` rows in place, with old and new text guards.
- New rounds snapshot their cards into `card jsonb`. Older rounds have no snapshot, so `get_round_review` and any history view fall back to the edited text (`coalesce(card->…, q.…)`).
- **Effect:** after an edit, an old round's review can show your recorded choice against a prompt or option list that wasn't what you saw. This is rare and only cosmetic, but worth knowing before larger edits. The snapshot column means it stops from now on.

**N9. Party categories and the daily pack ignore difficulty.** [Confirmed] Low
- `draw_questions` doesn't look at difficulty. A Party Rush round can be three hard questions in one category.
- The daily pack prefers five categories but not a difficulty mix. This is the remaining part of B22.
- The Climb is the exception: it orders by tier on purpose (`the_climb.sql:26-37`).
- **Fix:** in party rounds, deal one easy, one medium and one hard question per category pick (by `slot`), so each round rises.

**N10. Disabled lifelines look almost the same as usable ones.** [Confirmed] Low
- `#partyDialog button:disabled { opacity: 1 }` (`party-rush.css:36`) and the lifeline colours (`:278-281`) leave only a slightly dimmer label for non-captains. Teammates can't tell the buttons are captain-only.
- **Fix:** lower the opacity of disabled lifelines to about 0.5, and add a small "Captain only" caption above them for non-captains.

**N11. The nickname dialog's title wraps badly at Discord landscape size.** [Confirmed] Low
- At 1024×576, "What should friends call you?" breaks onto two lines, leaving "you?" alone, and the hint crowds the input label.
- **Fix:** a smaller title size in the short-viewport media query, or the shorter title "Pick a nickname".

**N12. The lobby opens automatically even for a player alone in the Activity.** [Confirmed] Low
- `party?.open()` runs on every launch inside a server (`app.js:565-572`). A friend who launches alone to play solo first sees "Waiting for another player" and must press "Other modes".
- With N2 unfixed, they may also see the consent dialog.
- **Fix:** auto-open only when the Activity instance has another participant (the SDK's participant list is already read at `party-rush.js:154-158`), or when a lobby already has players.

### 2.4 Things I checked that are fine

- **Answers are hidden until the reveal.** `party_view` exposes `choice`, `ms` and `points` only in `reveal` (`party_rush.sql:142-146`). `climb_view` exposes the key only in `climb_reveal`, and spare cards never leave the database (`the_climb.sql:189-218`).
- **Retries can't double-act.** Every action carries the current `step`; a stale step is downgraded to `view` (`party_rush.sql:253-256`, `the_climb.sql:256`).
- **First tap locks.** `… where seat=mine.seat and choice is null` (`party_rush.sql:315-317`).
- **Host hand-over** picks the earliest-joined connected seat on every request.
- **Second devices.** A second tab takes the seat; the first shows "joined from another device" and stops, so the two don't fight (`party-rush.js:463`).
- **Old clients** get a clear "Reopen Trivia Rush to play The Climb" instead of a broken screen (`the_climb.sql:258-260`).
- **Blocks are respected.** A blocked pair can't share a room (`party_rush.sql:228-232`).
- **Avatars** are matched by a per-instance hash, so no Discord ID goes to other players (`:137-138`, `party-rush.js:143-146`).

---
## 3. Gameplay and enjoyment

### 3.1 What works now

**Party Rush is a good party game already.**
- **Everyone gets a say.** The pick rotates through connected players. Each pick offers three categories not used yet that game, and a timeout picks one of the same three (`party_rush.sql:52-73`).
- **The reveal is the social moment, and it's done well.** Everyone's letter and time appear together ("A · 2.81s · Fastest"), and the standings slide into their new order.
- **The scoring is easy to explain** and printed under "How to play":
  - 100 for a correct answer;
  - up to 100 more for speed, linear over 15 seconds;
  - +25 for the fastest correct answer;
  - +50 on every third answer in a row.
  A correct answer is worth 100–275, so a lead of 500 after three rounds can still be caught.
- **The end-of-game awards are inspired.** "Confidently Wrong" (fastest wrong answer), "Eventually" (slowest correct) and "Comeback King" are the kind of thing friends screenshot and argue about.
- **Spectators and "Sit out"** let someone join the call without joining the game, and late arrivals wait for the next game instead of breaking this one.

**The Climb is the most distinctive thing in the project.**
- It turns trivia from "who's fastest" into "what do we think?", which suits a voice call far better than a 15-second race.
- The rules give real decisions:
  - teammates suggest, and the rotating captain locks in;
  - difficulty rises by tier (questions 1–4 easy, 5–8 medium, 9–12 hard);
  - the checkpoints after questions 4 and 8 matter;
  - "Bank" is a genuine push-your-luck choice.
- The lifelines are thoughtful:
  - **Ask the Server** pauses the clock for an anonymous vote, and spectators can vote, so watching friends are part of the game.
  - **Second Chance** removes the wrong pick and adds 30 seconds.
  - **Swap Question** draws a spare at the same tier that was dealt in advance and hidden.
- 45 seconds per question is right for discussion.

**Solo and duels feel fair now.**
- The correct answer lights up after a miss.
- The next multiplier shows beside the streak (`×1.5`).
- XP shows on the results screen.
- "Review your answers" lists misses first.
- Leaving a duel says clearly whether it costs you a loss.

**The daily challenge is a real daily now.** It is timed, shows reveals, breaks ties by speed and recaps the question most of the server missed.

### 3.2 The weakest aspects now, most damaging first

1. **Party results evaporate (N3).**
   - Friendly rivalry runs on memory: "I beat you three nights running", "our best Climb is 10,000". Today a Party Rush win and a Climb to the summit leave no trace 30 seconds after the final screen.
   - This is now the largest gap between what the game does and what makes friends come back.
2. **The first minute of an evening can be a consent dialog (N2, N12).** The lobby opens itself, then Discord asks for permissions, and an hour later it asks again mid-question. Players stop trusting a game that interrupts them.
3. **Party Rush has one kind of question.**
   - Fifteen three-option questions in a row is fun for two or three games. By the fourth game of a night it will feel the same.
   - The cheap fixes are a double-points final round and one closest-number question per game (features 2 and 3 in section 7).
4. **Duels and Party Rush now overlap inside Discord.**
   - A live duel is effectively Party Rush for two, with more setup: a room code, an account number, or a friend request first.
   - Live duels still matter on the web and turn-based challenges still matter for playing apart, but inside Discord the party should be the default way to play anyone.
5. **Pass still punishes (B11).** It ends your streak exactly like a wrong answer while scoring the same nothing, so a guess is always better. The Pass button is a trap for new players.
6. **Solo is unchanged in shape.** It is a 60-second rush with no variants. Reveals and review make it nicer, but it's still the same game every time. Lightning 30 or Sudden Death would cost little (features 22 and 23).

### 3.3 Small tuning with outsized effect

| Change | Where | Why |
|---|---|---|
| Double points in Party Rush round 5 | `party_score`, multiply `points` when `r.qno > 12` | A comeback is always possible, and the last round matters |
| Pass keeps the streak but scores 0, at most 3 passes per run | `submit_solo_answer` | Pass becomes a real choice |
| "Fastest" shared by everyone within 250 ms | `party_score`, `case when ms <= fastest + 250` | Removes the network lottery (N4) |
| Deal easy, medium, hard within each party category | `party_request` pick branch, by `slot` | Every round builds (N9) |
| Show the server's best Climb on the Climb final screen | Needs N3's table | Gives every Climb something to beat |
| Show "Left" instead of "Reconnecting" | `party_view` and `drawRoster` | Clearer roster (N5) |

---

## 4. Question bank

### 4.1 Size and balance

The bank is the same size as at the first review: **1,450 questions in 14 categories**, with no questions added.

| Category group | Questions each | Easy / medium / hard |
|---|---|---|
| Science, History | 125 | 50 / 50 / 25 |
| Geography, Entertainment, Sport, Technology, Gaming, Food & Drink, Nature & Animals, Art & Literature | 100 | 40 / 40 / 20 |
| Game of Thrones, Mythology, Harry Potter, Marvel Cinematic Universe | 100 | 35 / 45 / 20 |

- Overall: 560 easy, 600 medium and 290 hard (38.6% / 41.4% / 20.0%).
- The correct answer's stored position is still 484 / 483 / 483. That no longer matters, because options are shuffled every time a card is dealt.

### 4.2 What happened to the first review's question findings

| ID | Finding | Status | Evidence |
|---|---|---|---|
| Q1 | Shuffle answer positions per run | **Fixed** | `draw_questions` shuffles options per deal (`20261218011857…sql:33`). The Climb deck shuffles too (`the_climb.sql:36`). |
| Q2 | "Middle number" tell | **Fixed** | The correct value is the middle option in **33.6%** of the 107 numeric questions, down from 84.1%, against 33.3% by chance. Year questions: 11 of 22 (was 21 of 22). Sport: 14 of 46 (was 38). History: 10 of 21 (was 20). |
| Q3 | Qualifier distractors and wrong-type options | **Mostly fixed** | Distractors with "only", "alone" or "directly" fell from 50 to 10. The sigil and wand questions now use same-type options (`got_021`–`023`, `hp_041`). |
| Q4 | Extend the audit | **Partly done** | The audit now checks numeric-answer ranks and frozen answer keys. 147 ambiguity and 139 sensitivity flags are still listed for manual review. |
| Q5 | Add a one-line fact to each question | **Not done** | |
| Q6 | Broad or generic sources | **Not changed** | 15 broad-source warnings. |
| Q7 | Repetitive openers | **Not changed** | "What is the" opens 175 prompts (was 177). |
| — | 15 wrong or debatable questions | **All 15 rewritten** | See below. |
| — | Give-away pairs (one question answers another) | **Fixed** | 0, down from 7 pairs (14 ordered). |
| — | Answer word appears in the prompt | **Fixed** | 0, down from 8. |
| — | Duplicate facts | **Not fixed** | The same 8 pairs remain. |

**The rewrites are good.** For example:
- `mcu_085`: the 23-word Talos question is now "Who secretly poses as Nick Fury in Spider-Man: Far From Home?"
- `mcu_096`: it no longer offers the Mind Stone, which is arguably also correct.
- `got_098` now asks who fought as Tyrion's champion, avoiding the "who poisoned whom" ambiguity.
- `history-085` no longer repeats the year another question asks for.
- `geography-066`, `-069` and `-073` now say "Which of these…", which removes the "there are two right answers" complaint.
- `sport-044` no longer offers "FIFA directly".

### 4.3 What's left

**Eight duplicate facts.** In each pair, a player who sees one effectively knows the other. Deactivate one of each pair, or rewrite it to test a different fact.

| Pair | Shared fact |
|---|---|
| `science-078` / `geography-021` | The largest ocean is the Pacific |
| `geography-054` / `geography-087` | The lowest land point is beside the Dead Sea |
| `entertainment-065` / `got_001` | King's Landing is in Westeros |
| `hp_040` / `hp_041` | Phoenix-feather wand cores |
| `hp_033` / `hp_042` | Sirius Black is Harry's godfather |
| `gaming-002` / `gaming-040` | Sonic |
| `mcu_049` / `mcu_050` | Captain Marvel |
| `mcu_079` / `mcu_080` | The Quantum Realm |

**Templated families are fine.** 40 near-duplicate pairs remain, but they are deliberate families, such as "Which element has the symbol Na / Fe / He / Ag?" and golf scoring terms. Fine in solo. In Party Rush they can land in the same three-question round, which feels lazy. A "family" tag would let `draw_questions` avoid dealing two from one family together.

**Difficulty labels now matter more.** The Climb trusts the easy / medium / hard labels to build its ladder. A mislabelled "easy" at step 3 ends a game unfairly. Appendix B's query 6 lists questions whose real correct rate contradicts their label.

### 4.4 Selection, randomisation and repeats

| Mode | How it picks | Repeats |
|---|---|---|
| Solo | Questions you haven't answered first, then least recently answered in batches of 10 | **None** until you've answered every question in the category. Passed questions don't count as seen. |
| Duels | The same, using both players' history | None until both players' unseen pool runs out |
| Daily | Avoids any prompt the server had in the last 30 days, and prefers five categories | **None within 30 days** (150 questions) |
| Party Rush | `draw_questions` with all players' solo and duel history | **Not tracked across parties (N3).** The more the group plays solo, the smaller the shared unseen pool, and the more often parties repeat. |
| The Climb | Unseen by the team first, per tier, plus one spare per tier | Rare, given the pool sizes, but the same blind spot |

This is a large improvement on the first review, where daily repeats started around day 11 and duels repeated within days. The one remaining hole is that parties don't count as play.

### 4.5 Recommendations

1. **Record party deals as seen (N3).** One small table, two inserts, one line in the `history` CTE.
2. **Grow the categories people actually pick.**
   - Party picks consume 15 questions a game, and the daily another 5. Appendix B's query 7 shows which categories your group plays most.
   - 50 new questions in each of the top three will matter more than 10 in each of fourteen.
   - Use the rebalance tooling you already wrote (`build-question-seed-core.mjs`, the audit) so new cards get the same checks.
3. **Remove the eight duplicate facts** (above).
4. **Add the fact field (Q5).** The Party Rush reveal lasts 5 seconds and the daily has a reveal screen, so one sentence of "why" would make both memorable. Start with the 50 most-missed questions.
5. **Add closest-number questions.** A value with a tolerance would be a new party round type (section 7, feature 3), and would end the number tell for good.
6. **Recalibrate difficulty from data** before relying on it further in The Climb.

---

## 5. UI review

The identity is intact in the new screens: navy surfaces, yellow primary actions, mint for success and the chunky display type. The party dialog is the best-designed screen in the app.

### 5.1 New screens

**Party lobby: vote, roster, start**

Captured at 1024×576 and 390×844.
- **Strengths:**
  - The two mode cards (VERSUS Party Rush, CO-OP The Climb) show vote counts and a "✓ You" mark, and the facts row reads "5 rounds · 15 questions · 15s per question".
  - The start button carries the player count ("Start Party Rush · 4 players").
  - "Sit out" sits beside it. The roster shows avatars, levels and the host, and "+ Invite friends" uses Discord's own dialog.
  - On a phone the roster drops below the controls, which is the right order.
- **Issues:**
  - The roster cuts off its last row mid-name at 576 px tall. It scrolls, but nothing shows that it does; a fade at the bottom edge would.
  - The lobby appears even when you're alone (N12).

**Category pick**
- **Strengths:** "Your pick!" or "Sam is picking", three lettered options and a countdown. Clear.
- **Issue:** the categories show as plain text. The neon category icons and colours from the Home grid would make this screen feel like Trivia Rush, and they're the same assets.

**Question and reveal**
- **Strengths:**
  - The question screen shows "Gaming · Question 5 of 15", a large prompt, lettered options and a timer chip.
  - During the question, the roster shows who has locked in ("2 / 4 in").
  - On reveal, the right answer turns mint with a tick, your pick is tagged "You", and the roster becomes "Everyone's answers" with letter, time and points.
- **Issue:** the points column shows "+0" in red for misses. Fine, but "–" would be kinder and less noisy.

**Standings and final results**
- **Strengths:**
  - The standings show movement arrows.
  - The final screen leads with "You win!" or "Sam wins!", then a grid of award cards. The awards are the highlight.
- **Issues:**
  - At 576 px tall the award grid needs scrolling, and "Comeback King" falls below the fold. Two columns of smaller cards, or a carousel, would fit.
  - "Champion" repeats the headline. It could be dropped to make room.

**The Climb: question, captain controls, final**
- **Strengths:**
  - The "Playing for · Team · Safe" strip is excellent: three numbers that explain the stakes at a glance.
  - The ladder highlights the current step, the checkpoints and the steps already reached, and teammates' picks appear as "2 picks" on each option.
  - The captain sees "Lock in B" and "Bank 250"; teammates see "You suggested B. You can change your pick."
  - The final screen ("Points banked! 2,000 points") is clean.
- **Issue:** disabled lifelines look almost the same as usable ones (N10).
- **Issue:** on a phone the ladder sits below the question and lifelines. That's the right priority, but the current step is then off-screen. A one-line "Step 6 of 12 · 500" summary at the top would cover it.

**Round review (dialog)**
- Missed questions come first, with "Your answer · Mercury" in red and the correct answer in mint, then correct answers with points. Simple and useful.
- One gap: a "Report this question" link here would close the content-quality loop (feature 26).

**Leave-duel dialog**
- **Strengths:** the copy is honest: "Leaving now counts as a loss, even if you're ahead. The timer is still running." Focus starts on "Stay", the safe choice.

**Nickname prompt**
- **Strengths:** "What should friends call you?" with a placeholder showing the current alias, and "Keep Player 3f9a2b1c" as the second option. Good.
- **Issue:** the title wraps badly at Discord landscape size (N11).

**Solo reveal, multiplier and results**
- **Strengths:**
  - The wrong pick turns red with a cross, the right one solid green with a tick, and "The answer was Mars." appears below.
  - The `×1` badge beside the streak becomes `×1.5` and highlights once boosted.
  - Results show "+48 XP · Level 4 · 140 XP to Level 5" with a bar, then "Review your answers".
- The results screen is now the most complete it has been.

### 5.2 First-review UI issues

| Screen | First-review issue | Now |
|---|---|---|
| Desktop home (1280×800) | Category grid clipped after the 10th tile | **Still clipped.** Mythology, Harry Potter and Marvel are hidden unless you scroll inside the panel. |
| Leaderboard (desktop) | Fixed footer overlaps table rows | **Still overlaps** row 2 |
| Results | XP hidden in "Round details" | **Fixed** |
| Question screen | Correct answer not shown after a miss | **Fixed** |
| Key labels | A/B/C shown, 1/2/3 worked | **Fixed**, both work |
| Errors | Developer wording | **Mostly fixed**, two strings remain (B25) |

---
## 6. Technical assessment

### 6.1 Code quality and maintainability

**Better than before**
- **New features went into their own modules:** `party-rush.js`, `the-climb.js`, `voice-answers.js` and `round-feedback.css`. They are wired in through small dependency objects (`createPartyRush({ getContext, request, verify, … })`, `app.js:524-531`), not more globals inside `app.js`.
- **The new SQL is careful:**
  - every function sets `search_path = ''`;
  - views are built explicitly, field by field;
  - comments state the invariants ("No future cards, spare questions, pending answer key or individual Ask the Server ballots leave the database");
  - migrations guard in-place edits on the old text, so reapplying them is safe (the rebalance test checks this).
- **The tests cover the riskiest code.** Party admission, host transfer, 16 seats, spectators, scoring, retries and hidden choices are all exercised against the real migrations in PGlite (`scripts/party-rush-test.mjs`, `climb-test.mjs`).

**Still costly to change**
- **`app.js` is 5,763 lines**, up from 5,589. Most new work landed elsewhere, which is right, but recovery, review, leave and nickname logic all went into the same file.
- **The party state machine is compact to the point of being hard to read.**
  - `trivia_private.party_request` is a 180-line `plpgsql` function with one-letter names: `r` for the room, `t` for the time, `n` for a count.
  - `party_route` adds The Climb by calling `party_request` once as `view` and again as `start`. This is safe only because the first call already holds the room's row lock.
  - A `v2:` action prefix tells old clients from new ones.
  - All of this works, and the tests prove it, but a third mode added the same way would be very hard to follow.
- **`party-rush.js` reads densely:** one-letter helpers (`el`, `$`), long lines and no blank lines between steps. It's contained, so this is a style cost rather than a risk.
- **There are now 15 stylesheets.** The party CSS sets its own variables (`--pr-mint`, `--pr-dim`), separate from the main theme tokens.

**Recommendations**
- **When adding the next party mode,** split the SQL into three steps:
  1. admission (membership, seat, presence and host);
  2. one advance function per mode;
  3. one view function per mode.

  Keep the router. Drop the `v2:` shim once no old clients remain; a week after release is plenty for a friends' game.
- **Give `party_request`'s variables real names** (`room`, `now_ts`, `seat_count`). It costs nothing and helps you in six months.
- **Move recovery, review and leave into a small `duel-ui.js`** to stop `app.js` growing.

### 6.2 Database design

**Good choices**
- **Ephemeral rooms in a private schema.** No public grants, an index on `touched` for clean-up, and a cascade from rooms to seats.
- **A per-room row lock** (`select … for update`, `party_rush.sql:205-206`). Every request for a room runs one at a time, so there are no race conditions between friends tapping at once.
- **`card jsonb` snapshots** on solo and duel questions. Future edits can't change a round in progress.
- **`draw_questions` is one function** shared by solo, duels and parties.

**To watch**
- **Seen history is computed live.** Each deal scans the players' full answer history (`game_run_answers` plus `duel_answers`) to build it. That's fine at your scale. If it ever becomes slow, an index on `(player_id, question_id, answered_at)` for each table fixes it.
- **Solo still inserts 80 rows per run** (`start_solo_game`) for a game that uses 10–20. Harmless now; it's the first thing to trim if your database ever grows.
- **Membership is stored with an hour's lifetime** (N2). It's a design decision, not a schema bug, but now that parties check it on every request, it controls the whole experience.

### 6.3 Multiplayer reliability

- **Polling, not Realtime, is the right call for parties.**
  - Each client asks for the room's view every 0.75–2.6 seconds and aims one poll at each shared deadline (`party-rush.js:400-407`).
  - There's no socket state to lose, and a sleeping phone simply catches up on its next poll.
  - Phase changes happen inside a request, so the room only moves on while someone is polling. A room nobody polls for two minutes resets (`party_rush.sql:217-223`). I'd keep that.
- **Reconnects work.**
  - A returning player gets their seat and score back (`:233-249`).
  - A second device takes the seat over cleanly.
  - `pagehide` sends a leave request.
  - Errors back off from 650 ms to 5 s, with "Retry" and "Rejoin party" buttons.
- **Duels are now robust:**
  - explicit leave;
  - cron settlement every minute;
  - an 8-second timeout on every duel call;
  - server recovery on launch.
- **Remaining weak points** are N1 (an offline seat blocks the early close) and N2 (the membership check can fail mid-game).

### 6.4 Security and privacy

**Strong**
- **Membership is verified server-side** with Discord's API by the `discord-auth` Edge Function, never trusted from the client.
- **Nothing about the party is public.** Party tables are in `trivia_private`, with all grants revoked. The only entry point is `public.party_rush`, a `security invoker` wrapper.
- **Nothing leaks early.** Answer keys, other players' choices and spare Climb cards never leave the database before the reveal.
- **Avatars are matched with `sha256(instance_id || ':' || discord_user_id)`.** Other players never receive Discord IDs (`party_rush.sql:137-138`). Handles show only when the player has opted in.
- **Blocks are respected**, both in rooms and in recovery.

**Notes**
- **Lengthening the membership lifetime (N2) is a trade-off.** Someone removed from the server could keep playing parties there for the new lifetime. For a friends' server, blocks and reports already cover the case that matters, so I think 30 days is right. A sliding window, renewed while they keep playing, is a middle ground.
- **The invite URL is hard-coded** (N7). That's a maintenance issue, not a security one.

### 6.5 Performance

- **One player** sends about one party request a second during play: every 1.1 s in questions, 0.75 s in picks, 1.6 s in the lobby and 2.6 s in other phases, plus deadline polls.
- **One game.** A six-player, seven-minute Party Rush is roughly 2,000 small RPCs. Each locks one row, updates at most a few seats and returns a 2–4 KB view, so a game is a few megabytes of egress.
- **Lobbies left open.** One player sitting in an open lobby all evening sends about 2,250 requests an hour. N12's auto-open means everyone in the Activity does this. If that ever matters, slow lobby polling to 4 s while nobody is ready.

### 6.6 Test coverage

- **18 suites pass,** including 333 jsdom checks (up from 327) and the new PGlite suites for gameplay, recovery, parties and The Climb.
- **The new modes have unusually thorough tests.** The Climb suite covers rising difficulty, voting, captain rotation, lifelines, reconnects, checkpoints, banking, the summit and the timeout.

**Gaps**
- **The two Deno tests still aren't in CI** (`tests/*.test.ts`); `verify.yml` has no Deno step.
- **No test covers the stall in N1.** It's a one-line assertion in `party-rush-test.mjs`: mark one playing seat offline, answer with the rest, and expect `reveal`.
- **No test covers a membership expiring mid-game.**

### 6.7 Deployment

- **The README's deployment list is missing a migration** [Confirmed]. "Database deployment" (`README.md:79-87`) lists five migrations, but there are six. `20261218003511_recover_games_and_settle_duels.sql` is missing, and it is the one that adds `settle_live_duel`, `leave_live_duel`, `get_game_recovery` and the settlement cron.
  - `supabase db push` would apply it anyway, because it applies every pending file in order.
  - Someone following the README by hand would skip it, and the new client calls `get_game_recovery` and `leave_live_duel` on launch and on leave. Add it as step 1.
- **Old clients keep working.** `the_climb.sql` deliberately keeps Party Rush games already running when it is applied, and the `v2:` prefix means a client cached from before can still finish a Party Rush game. That's thoughtful.
- **Two redesign leftovers still run on every pull request to `main`** (unchanged from the first review):
  - `verify.yml` runs `scripts/sync-social-branch-with-main.mjs`, which rewrites `index.html` and then commits it back to the PR branch (`verify.yml:41-43`, `124-134`);
  - it also runs the screenshot capture (`:114-122`).

  If the redesign work is finished, delete those steps. An automatic commit to `index.html` on every PR is a surprising thing to keep.

### 6.8 Hosting costs

Unchanged in kind:
- Cloudflare static assets.
- Supabase database, two Edge Functions and pg_cron.

Parties add request volume, not new services. For one friend group this stays well within free-tier limits [Likely; check your plan's current egress allowance on the Supabase dashboard's Usage page after a party night].

### 6.9 Discord API compliance

- **Consent at launch.** Asking for `guilds.members.read` the moment the Activity opens, through the auto-opened lobby, goes against Discord's guidance to request a scope when the user does the thing that needs it. Fixing N2 and N12 also fixes this.
- **Avatars may not load inside Discord** [Unknown]. They load directly from `cdn.discordapp.com` (`party-rush.js:146`). Inside an Activity, outside hosts usually need a URL mapping in the Developer Portal, and I couldn't check yours. If avatars only ever show initials inside Discord, that's the reason. The code already falls back to initials.
- **Invites.** `openInviteDialog` is used when the SDK offers it, which is the intended way to invite.

### 6.10 Essential now vs only if it became popular

| Essential now | Only if it became popular |
|---|---|
| Fix N1, N2, N3 | Split `party_request` into admission, advance and view functions |
| Add the N1 test, and Deno tests in CI | Indexes for the seen-history scans |
| Fix B11, B14 and B16 | Trim `start_solo_game`'s 80 pre-dealt rows |
| Fix the desktop clipping (B26) | Replace polling with Realtime broadcasts |
| Make the invite URL configurable (N7) | Rate-limit `party_rush` per user |

---

## 7. Thirty feature ideas

### Built since the first review

Eight of the first review's thirty ideas are now in the game, wholly or in part:

| First-review idea | Status |
|---|---|
| 1. Party room | **Built** as Party Rush (2–16 players) |
| 2. "Who's here" lobby and one-tap challenges | **Lobby built** (automatic by Activity instance). One-tap 1v1 challenges are not. |
| 3. Daily Challenge 2.0 | **Mostly built**: timed, reveals, speed tie-break, recap. The difficulty mix is missing. |
| 8. Category draft | **Built** in Party Rush's rotating picks |
| 11. Lifelines | **Built** in The Climb |
| 15. Round review | **Built** |
| 20. Spectating | **Built** in parties. Reactions are not. |
| 26. Escalating difficulty | **Built** in The Climb |

The list below is the thirty ideas I'd consider now. Most build on the party system you have.

### Group play

**1. Party night history.** Difficulty: Easy–Medium · Replayability: Very high
- A `party_results` row per finished game, holding the winner, the scores and the awards.
- A per-server table: wins this week, best Climb, and the most "Confidently Wrong" awards.
- Shown on the final screen ("Third win this week") and in the lobby.
- **Depends on:** N3.

**2. Final round double points.** Difficulty: Easy · Replayability: High
- Round 5 of Party Rush scores ×2, announced on the standings screen ("Final round · double points").
- One multiplication in `party_score`. It keeps the bottom half interested to the end.

**3. Closest-number round.** Difficulty: Medium · Replayability: High
- One question per game asks for a number ("How tall is the Eiffel Tower in metres?"). Players type or slide; closest wins 150, and within 10% scores 75.
- Needs a `numeric_answer` column and a new phase.

**4. Picture rounds.** Difficulty: Medium · Replayability: High
- Flags, logos, album covers and silhouettes. Images go in `/assets` and are served by Cloudflare.
- Store `image_key` on the card. The question screen already has room above the prompt.

**5. Friend-written server packs.** Difficulty: Medium–Hard · Replayability: Very high
- Players in a server submit questions about their own in-jokes. The host approves them, and they appear as a category in that server's Party Rush picks.
- Reuses the audit checks in `scripts/audit-question-bank.mjs` for length and duplicates.

**6. Team Rush.** Difficulty: Medium · Replayability: High
- A Party Rush variant that splits the seats into two teams and adds up team points.
- Seats already exist, so it's a `team` column and a different standings view.

**7. Hot seat.** Difficulty: Medium · Replayability: High
- Once per game, one player answers alone while everyone else bets on whether they'll get it right.
- It creates a moment of pure banter and needs no new question content.

**8. Reactions during the reveal.** Difficulty: Easy–Medium · Replayability: Medium
- Four emoji (😂 😱 🔥 💀) that float over the roster for everyone.
- Stored as one `reaction` column on the seat, cleared each question.

**9. Daily Climb.** Difficulty: Medium · Replayability: Very high
- One shared 12-step ladder per server per day, played solo, with one attempt and no lifelines except a single 50/50.
- The daily table ranks by height, then by time. It reuses `climb_deck`, seeded by date and guild.

**10. Solo Climb practice.** Difficulty: Easy–Medium · Replayability: Medium
- The Climb for one player, where you are always captain. It lets people learn the mode before a party night.

**11. Category veto.** Difficulty: Easy · Replayability: Medium
- In the lobby, each player can veto one category for this game ("No sport tonight"). Picks then draw from the rest.

### Rivalry and social

**12. Rivalry records.** Difficulty: Easy–Medium · Replayability: High
- Head-to-head counts ("You 12–9 Sam") across duels and Party Rush finishes, shown on friend cards and on the final screen.

**13. "Your score was beaten" alerts.** Difficulty: Easy–Medium · Replayability: High
- When a friend beats your daily or solo best, a notification goes through the existing `dispatch-notifications` pipeline.

**14. Weekly league.** Difficulty: Medium · Replayability: High
- Points from parties, the daily and solo, reset every Monday, with a small trophy for the winner.

**15. Add friend and challenge from the party roster.** Difficulty: Easy–Medium · Replayability: indirect
- Tap a name in the roster to send a friend request or a duel, with no account numbers.
- The server already knows both seats, so this replaces B16's account-number flow inside Discord.

**16. Best-of-three duels.** Difficulty: Easy–Medium · Replayability: High
- A rematch button that keeps a running series score ("Sam leads 2–1").

**17. Tournament night.** Difficulty: Medium–Hard · Replayability: Medium–High
- A bracket of two-player Party Rush games for 4–8 friends, with a champion recorded in the party history.

**18. Ghost race.** Difficulty: Medium · Replayability: High
- Play a solo run against a friend's recorded run, with their score ticking up beside yours.

**19. Presence that works.** Difficulty: Easy · Replayability: indirect
- "In a party now · 4 players" on friend cards, from `party_seats`.
- This finally fills the presence slot that B17 found always empty.

### Progression and identity

**20. Achievements.** Difficulty: Medium · Replayability: Medium–High
- Seeded by the party awards: "Quick Draw ×10", "Reached the summit", "Banked at 2,000".

**21. Titles.** Difficulty: Easy–Medium · Replayability: Medium
- Wear an award as a title beside your name ("Confidently Wrong").

**22. Lightning 30 and Marathon 120.** Difficulty: Easy · Replayability: Medium
- Two more solo lengths. The server already takes `p_game_mode`.

**23. Sudden Death.** Difficulty: Easy · Replayability: High
- Solo with no timer, where one miss ends the run. Rank by questions answered.

**24. Play streaks with freezes.** Difficulty: Easy · Replayability: High
- Days in a row with any game, with one freeze a week.

**25. Personal stats page.** Difficulty: Easy–Medium · Replayability: Medium
- Best category, fastest answers and party record. Fixes B18's 30-match limit at the same time.

**26. Report a question.** Difficulty: Easy · Replayability: indirect
- A link in the round review that files a report through the existing reports pipeline.

**27. Mastery boss rounds.** Difficulty: Medium · Replayability: Medium–High
- At category level 5, unlock a 10-question all-hard round in that category.

**28. Themed weeks.** Difficulty: Easy–Medium · Replayability: Medium–High
- "Movie week": double XP in Entertainment and MCU, with the daily drawn from them.

**29. Predictions.** Difficulty: Easy–Medium · Replayability: Medium
- Before a party starts, everyone guesses who will win, and a correct guess earns a small award.

**30. Shareable party result.** Difficulty: Easy–Medium · Replayability: indirect
- A compact result ("🏆 Sam 2,840 · ⚡ Quick Draw 1.24s · 🧗 Climb 10,000") that can be posted to the channel.
- Uses Discord's share dialog where the SDK offers one, otherwise copy to the clipboard, as the daily already does (`daily-server.js:156-165`).

### Top 10, ranked

| Rank | Feature | Why |
|---|---|---|
| 1 | Party night history (1) | Turns every party into part of a running story; the missing half of Party Rush |
| 2 | Final round double points (2) | An hour's work for a better ending to every game |
| 3 | Rivalry records (12) | Easy, and it's what friends actually talk about |
| 4 | Add friend and challenge from the roster (15) | Removes the last account-number friction |
| 5 | Friend-written server packs (5) | In-jokes are the most memorable questions you can have |
| 6 | Closest-number round (3) | Variety where Party Rush needs it most |
| 7 | Daily Climb (9) | A daily ritual built on your most original mode |
| 8 | Beaten-score alerts (13) | Brings people back, using the existing pipeline |
| 9 | Shareable party result (30) | Free promotion in the server channel |
| 10 | Report a question (26) | Keeps quality up as the bank grows |

---

## 8. Scores

| Area | First | Now | Why |
|---|---|---|---|
| Gameplay | 6 | **8** | Party Rush and The Climb are both genuinely fun designs, and solo now reveals answers and shows the multiplier. Held back by one question type in parties and the punitive Pass. |
| Multiplayer | 5 | **8** | 2–16 players, server-authoritative, with reconnects, spectators and host hand-over. Duels are fixed. Held back by N1 and N2. |
| Replayability | 5 | **7** | Two new modes, fair dealing and a real daily. Held back because party results vanish and the bank hasn't grown. |
| Question quality | 6 | **7** | The tells are gone, all 15 flagged questions are rewritten and 158 cards are rebalanced. Eight duplicate facts and the templated families remain, and there's no "why" fact. |
| Social features | 5 | **7** | Automatic lobbies by Activity, avatars, invites, co-op and spectator voting. Friends are still added by account number, presence is empty, and there are no rivalry records. |
| Visual design | 8 | **8** | The party screens extend the identity well and are the best-looking part of the app. The old desktop clipping remains. |
| User experience | 6 | **7** | Reveals, review, honest leave dialogs, resume and the nickname prompt. Held back by the consent dialog at launch and the auto-opened lobby. |
| Reliability | 6 | **8** | Recovery, cron settlement, timeouts, idempotent steps and 18 passing suites. B14 and the hourly membership remain. |
| Code quality | 6 | **6** | The new SQL is careful and well tested but very dense. `app.js` is still growing. |
| Security | 8 | **8** | Verified membership, nothing leaked before reveals, hashed avatar keys and blocks respected. |
| Maintainability | 5 | **6** | The tests now cover every risky path, which matters most for a one-person project. Held back by the size of `app.js` and the layered party SQL. |
| **Overall enjoyment potential** | 8 | **9** | The party room was the missing piece. With history and a little variety, this is a game a friend group could play every week for months. |

---
## 9. Roadmap

Difficulty and impact are for one developer working on a friends' game. Phase 1 is the only one I'd call urgent.

### Phase 1: Make party nights smooth (about a weekend)

| Task | Difficulty | Impact | Depends on |
|---|---|---|---|
| N2: membership for 30 days (or sliding), and `authorize` with `prompt: "none"` first | Easy | Very high | — |
| N1: close questions when every connected player has answered, plus the test | Easy | High | — |
| N3, first step: a `party_seen` table written at deal time and read by `draw_questions` | Easy | High | — |
| N12: auto-open the lobby only when someone else is in the Activity | Easy | Medium | — |
| B11: Pass keeps the streak, at most three per run | Easy | Medium | — |
| B14: make `discord-auth` first sign-in retry-safe | Medium | Medium (rare, but permanent) | — |
| Housekeeping: README migration list, meta description (B28), "Phase" strings (B25), configurable invite URL (N7) | Easy | Low | — |
| CI: add the Deno tests; remove the redesign sync and capture steps | Easy | Low | — |

### Phase 2: Improve the existing gameplay

| Task | Difficulty | Impact | Depends on |
|---|---|---|---|
| Final round double points (feature 2) | Easy | High | — |
| Easy, medium, hard order within each party category, and a mixed daily (N9) | Easy | Medium | — |
| Shared "Fastest" window (N4) | Easy | Low | — |
| Remove the eight duplicate facts; recalibrate difficulty with Appendix B query 6 | Easy–Medium | Medium | Some play data |
| 50 new questions in each of the three most-played categories | Medium | High | Appendix B query 7 |
| A "why" fact for the 50 most-missed questions (Q5) | Medium | Medium | — |
| Lightning 30 and Sudden Death solo modes (features 22, 23) | Easy | Medium | — |

### Phase 3: Visual polish

| Task | Difficulty | Impact | Depends on |
|---|---|---|---|
| Desktop home clipping and leaderboard footer overlap (B26) | Easy–Medium | Medium | — |
| Category icons and colours in party picks and round headers | Easy | Medium | — |
| Disabled lifelines (N10), nickname title (N11), "Left" label (N5) | Easy | Low | — |
| Award grid fits at 576 px; scroll fade on the roster; step summary on phones in The Climb | Easy | Low | — |

### Phase 4: Social and competitive

| Task | Difficulty | Impact | Depends on |
|---|---|---|---|
| Party night history (feature 1) | Easy–Medium | Very high | N3 |
| Rivalry records (feature 12) | Easy–Medium | High | Feature 1 for party head-to-heads |
| Add friend and challenge from the roster (feature 15), with working presence (feature 19, B17) | Easy–Medium | High | — |
| Beaten-score alerts (feature 13) | Easy–Medium | High | — |
| Shareable party result (feature 30) | Easy | Medium | Feature 1 |
| Weekly league (feature 14) | Medium | High | Feature 1 |

### Phase 5: New modes and replayability

| Task | Difficulty | Impact | Depends on |
|---|---|---|---|
| Closest-number round (feature 3) | Medium | High | A numeric-answer column |
| Daily Climb (feature 9) | Medium | Very high | — |
| Friend-written server packs (feature 5) | Medium–Hard | Very high | Moderation basics |
| Picture rounds (feature 4) | Medium | High | Image assets |
| Team Rush and Hot seat (features 6, 7) | Medium | High | — |
| Achievements and titles (features 20, 21) | Medium | Medium | Feature 1 |

---

## 10. Final questions

### What works well?

- **The two party modes.**
  - Party Rush is fair, quick to learn and already has personality: the reveal with everyone's letter and time, the standings that slide, and awards like "Confidently Wrong".
  - The Climb is genuinely original for a Discord trivia game. It turns the call into a discussion, and it gives spectators a vote.
- **How the first review was handled.** Nearly every High finding (B1, B3, B7, B8, B13) and most Mediums were fixed within a day, each with a test that proves it.
- **The server design.**
  - Scores, timers and answer keys all live on the server, and nothing is revealed early.
  - Retries can't double-act, a reload resumes where you were, and abandoned games settle themselves.
- **The identity carries into the new screens.** The party dialog is the best-looking part of the app.
- **The question bank is cleaner.** The worst guessability tells are gone, and dealing now avoids repeats everywhere except parties.

### What feels unfinished?

- **Parties leave no trace** (N3). There's no winner history, no stats and no XP, and party questions aren't recorded as seen.
- **The way into a party.** The lobby opens by itself, a consent dialog appears, and an hour later it appears again (N2, N12).
- **Friends** are still added by account number, and the presence slot is always empty (B16, B17).
- **Party Rush has one question type.**
- **Solo hasn't changed shape**, and Pass still punishes (B11).
- **Small leftovers:** the README's missing migration, the meta description, two "Phase" error strings and the desktop clipping.

### What are the five most important fixes?

1. Membership that lasts weeks, re-checked with `prompt: "none"` (N2).
2. Early close for connected players in Party Rush (N1).
3. Record party questions as seen (N3).
4. Add friends from the party roster, and show presence (B16, B17).
5. A fair Pass (B11).

### What are the five most exciting features?

1. Party night history: a per-server record of wins, Climbs and awards.
2. Rivalry records across duels and parties.
3. Friend-written server question packs, played in Party Rush.
4. A closest-number round in Party Rush.
5. A daily Climb for the whole server.

### What should be removed or simplified?

- **The hourly membership lifetime.** It now does more harm than good.
- **The automatic lobby for a player alone** in the Activity.
- **The live duel's room-code flow, inside Discord.** With others in the Activity, Party Rush for two is a duel with less setup. Lead with the party there, and keep live duels for the web and turn-based challenges for playing apart.
- **The `v2:` action shim**, once old clients have gone; a week after release is enough.
- **The CI steps that rewrite and commit `index.html`** on every pull request, and the screenshot capture, if the redesign work is done.
- **Pass in its current form.** Either make it fair or remove the button.

### What would make friends play every evening?

1. **A reason to come back tonight.** The lobby should show last night's winner and this week's table (features 1 and 14). Rivalry needs memory.
2. **No friction.** Open the Activity, see your friends already in the lobby, and start, with no consent dialogs (N2, N12).
3. **A ritual.** A daily Climb or daily challenge result posted to the channel (features 9 and 30).
4. **Variety within a night.** A double-points final round, one closest-number question and the occasional picture round.
5. **Their own jokes.** Friend-written questions in server packs.

### What would I work on first?

One evening's work, in this order:

1. **N2.** Change the membership lifetime in `confirm_daily_server_member` to 30 days, and add `prompt: "none"` with a fallback in `party-rush.js` and `daily-server.js`.
2. **N1.** Add `and seen > cutoff` to the early-close check in `party_request`, and the test for it.
3. **N3, first step.** A `party_seen` table, written where cards are dealt and read in `draw_questions`.

That makes the next party night smooth and stops the repeats. After that, build party night history (feature 1). It's the natural next step for Party Rush, and the double-points final round can ship alongside it.

---

## Appendix A: Test results

I ran every suite in a copy of the repository on 18 December 2026, with Node 22, against commit `5c0f3b0`.

| Suite | Result | Notes |
|---|---|---|
| `test:questions` | Pass | 1,450 questions; seed and verification outputs not written |
| `test:content` | Pass | 0 blockers; numeric answer ranks 36 / 36 / 36; frozen answer keys match; 147 ambiguity, 139 sensitivity and 15 broad-source items for manual review |
| `test:baseline` | Pass | Includes the new suites: privacy; 158-card rebalance and safe reapply; solo recovery; solo selection (0 of 80 replay repeats); daily deadlines, reconnects, reveal privacy and ties; duel recovery, explicit forfeit and stale connections; shuffled decks and hidden keys; verified parties, 16 seats, spectators, five rounds, timed scoring and retries; The Climb's ladder, voting, captains, lifelines, checkpoints, banking, summit and timeout |
| `test:database` | Pass | |
| `test:global-progression` | Pass | |
| `test:global-progression-solo` | Pass | |
| `test:global-progression-live-duels` | Pass | |
| `test:global-progression-turn-based` | Pass | |
| `test:global-progression-backfill` | Pass | |
| `test:category-progression` | Pass | |
| `test:local-development` | Pass | |
| `test:frontend` | Pass | 333 checks passed, 0 failed |
| `test:cloudflare` | Pass | 46 allowlisted files (was 40) |
| `discord-recovery-smoke-test.mjs` | Pass | Nickname choice, solo resume, voice input, forfeit confirmation, party auto-join and verification, Climb flows |
| `discord-responsive-layout-smoke-test.mjs` | Pass | |
| `daily-server-smoke-test.mjs` | Pass | Gates, consent, retry, resume, scores, recaps, account switch |
| `mode-navigation-smoke-test.mjs` | Pass | |
| Deno: `tests/discord-daily-access.test.ts`, `tests/player-privacy.test.ts` | Pass (2 of 2) | Still not run in CI |
| `test:solo-cron` | **Not run** | Needs a Docker daemon, which this environment doesn't have. It runs in CI. |

Your working tree was not touched. `test:database` writes temporary SQL files into the repository root, which is why everything ran in a copy.

---

## Appendix B: Read-only checks to run against production

Each is a read-only query for the Supabase SQL editor. Nothing below changes data.

```sql
-- 1. Are all six new migrations applied?
select version from supabase_migrations.schema_migrations order by version desc limit 8;

-- 2. Are the new cron jobs present (settle-overdue-live-duels, clear-idle-activity-parties),
--    and is anything failing?
select jobname, schedule, active from cron.job order by jobname;
select j.jobname, d.status, d.return_message, d.start_time
from cron.job_run_details d join cron.job j using (jobid)
where d.status <> 'succeeded'
order by d.start_time desc limit 20;

-- 3. Membership lifetimes (N2): how many players are verified right now, and until when?
select guild_id, count(*) as verified, min(expires_at), max(expires_at)
from trivia_private.daily_server_members group by guild_id;

-- 4. Party rooms right now, by phase
select phase, count(*), max(touched) from trivia_private.party_rooms group by phase;

-- 5. Nicknames (B13): automatic aliases still in use, and players who chose to keep theirs
select count(*) filter (where p.display_name ~ '^Player [0-9a-f]{8}$') as auto_aliases,
       count(*) filter (where d.kept_game_alias) as kept_alias,
       count(*) as linked_players
from public.discord_links d join public.profiles p on p.id = d.user_id;

-- 6. Difficulty calibration: questions whose real correct rate contradicts their label
select q.id, q.category_id, q.difficulty, count(*) as answers,
       round(100.0 * avg(a.is_correct::int), 1) as pct_correct
from public.game_run_answers a join public.trivia_questions q on q.id = a.question_id
where a.selected_index is not null
group by q.id, q.category_id, q.difficulty
having count(*) >= 8
order by q.difficulty, pct_correct;

-- 7. Which categories your group actually plays (last 30 days, solo answers)
select q.category_id, count(*) as answers
from public.game_run_answers a join public.trivia_questions q on q.id = a.question_id
where a.answered_at > now() - interval '30 days'
group by q.category_id order by answers desc;

-- 8. Live duels stuck after their end time (should now be 0, given the new cron)
select count(*) from public.duel_matches
where match_format = 'live' and status in ('countdown', 'active')
  and ends_at < now() - interval '5 minutes';

-- 9. Discord accounts with no link row, i.e. locked out (B14, unchanged)
select u.id, u.created_at
from auth.users u left join public.discord_links d on d.user_id = u.id
where u.email like 'discord-%@triviarush.internal' and d.user_id is null;
```

**Also check by hand**
- **Avatars inside Discord.** If party avatars only show initials inside Discord, add a URL mapping for `cdn.discordapp.com` in the Developer Portal (§6.9).
- **Egress.** Your plan's egress and usage, on the Usage page of the Supabase dashboard, after a party night (§6.5, §6.8).
