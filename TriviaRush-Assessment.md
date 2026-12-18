# Trivia Rush: Independent Project Assessment (third review)

**Date:** 18 December 2026
**Code assessed:** `main` at commit `f4f95bd`, "Replace five overlapping questions and add 25 Geography cards (#79)"
**Compared with:** the second review of commit `5c0f3b0` ("Add co-op play with The Climb and lobby voting (#69)"). That version of this report is in git history at commit `ad73692`. The first review (commit `8d88ab8`) is at `d94a8be`.
**What changed in between:** ten pull requests (#70–#79): 77 files, +7,922 / −393 lines, nine new migrations, four new JavaScript modules and three stylesheets, eight new PGlite test modules, one new Deno test, and eight project guides in `docs/`.

> **How to read this report.** Each finding carries a label:
> - **[Confirmed]**: I reproduced it with a test, a script or a screenshot, or the code path is unambiguous.
> - **[Likely]**: the code path is clear, but I couldn't run it against the live services.
> - **[Unknown]**: it depends on production state I couldn't see.
>
> File references are `path:line` at commit `f4f95bd`. Migration files are shortened to their descriptive suffix, for example `party_series_and_social.sql` for `supabase/migrations/20261218111741_party_series_and_social.sql`. "Baseline" means `supabase/migrations/20260718172854_remote_schema_baseline.sql`.
> Findings keep their IDs from earlier reviews: **B1–B28** (bugs), **Q1–Q7** (question bank) and **N1–N12** (second review). New findings start at **N13**.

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

This range turned Party Rush from a good game into a complete one. Every High finding from the second review is fixed or largely fixed, the game now remembers what happened, and I found no new High or Medium problems.

**What landed**
- **Parties survive real evenings (N1, N2, N5).**
  - A question now closes as soon as every *connected* player has answered.
  - Membership renews silently with `prompt: "none"` while you play, and an expired check gets 15 minutes' grace to finish the game in progress.
  - A player who chose "Leave" shows as "Left", not "Reconnecting".
- **Parties are remembered (N3).** Every finished Party Rush and Climb is saved. There is a per-server question history, so evenings don't repeat questions, plus:
  - **Party history**, five games per page;
  - **Server standings**: a weekly table, all-time records and your own stats;
  - **Rivalries**: head-to-head records with your last five results;
  - **Awards**: a collection of all seven end-of-game awards.
- **Best-of-three Party Rush.** Up to three rounds of three questions, each rising easy → medium → hard. The first to win two rounds takes the match, and tied rounds award nothing. Picks rotate in lobby order.
- **Social inside the lobby (B16, B17).** Add a friend, accept a request or challenge someone from the party roster. Friends now show as Online, In a game or Offline.
- **Duel history is lifetime (B18),** paged five at a time and filterable by opponent.
- **The Climb has three lifelines.** Ask the Server is retired, and disabled lifelines are labelled "Captain only" (N10).
- **Copy result** gives an anonymous, numbers-only summary to paste into the channel.
- **Questions:** 1,500 cards, up from 1,450. There are 25 new Mythology and 25 new Geography cards, and five cards that repeated another card's fact were replaced.
- **Docs:** eight guides, including a `KNOWN_ISSUES.md` that answers this review's previous findings by ID.
- **Tests:** all 13 npm suites and all three Deno tests pass. The frontend suite has 346 checks (was 333), and the PGlite suite gained nine party scenarios.

**What still holds it back**
- **Nothing serious.** The new findings are all Low: a README deployment list that stops two migrations short (N13), two small history quirks around replaced questions and party cards (N14, N15), some UI tightness at Discord's landscape size (N16), and a possible records quirk that depends on production data (N19).
- **Older items, kept as deliberate trade-offs:**
  - Pass still costs a streak (B11).
  - Duel rankings still reward volume (B23).
  - The lobby still opens on its own (N12), but it now shows a "Verify and join" button rather than a consent dialog.
- **Party Rush still has one question type:** three-option multiple choice.

| Area | Second review | Now |
|---|---|---|
| Gameplay | 8 | **9** |
| Multiplayer | 8 | **9** |
| Replayability | 7 | **8** |
| Question quality | 7 | **7** |
| Social features | 7 | **8** |
| Visual design | 8 | **8** |
| User experience | 7 | **8** |
| Reliability | 8 | **9** |
| Code quality | 6 | **6** |
| Security | 8 | **8** |
| Maintainability | 6 | **7** |
| **Overall enjoyment potential** | **9** | **9** |

Justifications are in [section 8](#8-scores).

**Five most important fixes now** (details in [section 2](#2-bugs-and-broken-functionality)):
1. Add the two question migrations to the README's deployment list, and a check that keeps it complete (N13).
2. Make Pass cost less than a wrong guess (B11).
3. Count party questions towards each player's own seen history, so solo doesn't replay last night's party (N15).
4. Make the lobby fit at 1024×576: one compact control per roster row, and the Start button above the fold (N16).
5. Share "Fastest" between answers within 250 ms of each other, because it now helps decide rounds (N4).

**Five most exciting features now** (details in [section 7](#7-thirty-feature-ideas)):
1. A closest-number tiebreak and round for Party Rush.
2. Friend-written server question packs.
3. A daily Climb for the whole server.
4. "Tonight" recaps: the evening's wins, best round and awards on the final screen.
5. Rivalry lines on the final screen and friend cards ("You lead Sam 7–6").

---

## How I assessed it

**Range**
- `git log --oneline 5c0f3b0..origin/main`: ten merged pull requests, #70–#79.

| PR | Commit | Title |
|---|---|---|
| #70 | `0dc7268` | Keep three shared lifelines in The Climb |
| #71 | `b5bbc19` | Keep Discord parties running through disconnects and membership renewal |
| #72 | `1b2b04a` | Save private party history |
| #73 | `c50a76c` | Add eight project guides and a README index |
| #74 | `fa42401` | Weekly server standings, records and private party stats (Phase 5B) |
| #75 | `48a8b9c` | Private Party Rush rivalries and award collections (Phase 5C) |
| #76 | `414ad3d` | Best-of-three Party Rush, lobby challenges and friend presence |
| #78 | `3daaf31` | Phase 6: balance Party Rush, lifetime duel stats and shareable results |
| #77 | `5f283c3` | 25 Mythology questions |
| #79 | `f4f95bd` | Replace five overlapping questions and add 25 Geography cards |

- **Diff:** 77 files, +7,922 / −393.
  - **New migrations (9):** `three_climb_lifelines`, `party_reliability`, `party_history`, `party_competition`, `party_collection`, `party_series_and_social`, `phase_6_balance_and_polish`, `add_mythology_batch_01` and `refresh_questions_and_expand_geography`.
  - **New modules:** `server-membership.js` (58 lines), `party-history.js` (251), `party-competition.js` (188), `party-social.js` (81), with `party-competition.css`, `party-collection.css` and `party-social.css`.
  - **New tests:**
    - PGlite: `party-history-test`, `party-competition-test`, `party-collection-test`, `party-series-social-test`, `party-upgrade-test`, `geography-expansion-test`, `mythology-batch-test` and `question-bank-targets`;
    - Deno: `tests/discord-signup.test.ts`.
  - **Biggest changes to existing files:** `party-rush.js` (+287), `app.js` (+130), `social-redesign.js`, the Mythology and Geography JSON, and both seed files (+660 each).

**What I read**
- All nine new migrations, in full.
- Every changed frontend file: `party-rush.js`, `the-climb.js`, `daily-server.js`, `social-redesign.js`, `app.js`, `index.html`, `privacy.html` and the CSS. Also the new modules and the `discord-auth` Edge Function.
- The new docs, especially `docs/KNOWN_ISSUES.md` and `docs/CHANGELOG.md`.
- For every finding still open in the second review, the code it points at.

**What I ran**
- Every npm suite and all Deno tests in a copy of the repository, because `test:database` writes into the repo root. Everything I could run passed ([Appendix A](#appendix-a-test-results)).
- `test:solo-cron` needs a running Docker daemon. The `docker` binary is here but no daemon, so I didn't run it.

**Question bank**
- I re-ran my earlier scripts over `data/categories/*.json` (1,500 cards) and compared every figure with the second review. I also read all 50 new cards and the five replacements.

**UI**
- I served a scratch copy of the site with Playwright, with the Supabase client mocked and every non-local request blocked.
- I drove the real `createPartyRush` with a fake Discord SDK and responses shaped like `party_view`, `get_party_history`, `get_party_competition`, `get_party_collection` and `party_social`. The layouts are real; the data is invented.
- 50 screenshots at 1024×576 (landscape Discord), 390×844 (phone) and 1280×800 (desktop).

**What I did not do**
- Load the live site, query production or run anything inside Discord.
- Change any file other than this report.

---

## 1. How the project works now

The architecture is unchanged: a vanilla JavaScript frontend served as static files on Cloudflare Workers, and Supabase behind it (Postgres with `SECURITY DEFINER` functions, row-level security, pg_cron, Realtime and two Edge Functions). Everything in this range builds on the party system from the second review.

### 1.1 Party Rush, best of three

**Match structure** (`party_series_and_social.sql`)
- `start` freezes `pick_order`, the ready seats in join order (`:206`).
- `party_pick` hands the pick to the next connected player in that order and skips anyone offline (`:16-39`).
- Each round is three questions. When a round ends (`qno % 3 = 0`), a seat wins it only if its `round_score` is the unique positive maximum (`:71-78`).
- `rush_done` is set after question 6 if someone has two round wins, and after question 9 in every case (`:257-261`).
- Places rank by `rounds_won`, then total `score`.
- Games already in flight when the migration ran keep the old 15-question rules, because their `pick_order` is null.

**Dealing by difficulty** (`phase_6_balance_and_polish.sql`)
- `party_deck` deals one easy, one medium and one hard card per Rush round, in that order (`:8-37`).
- `party_pick` only offers categories that have all three tiers (`:40-64`).
- Within a tier, the order is: cards this server has never seen, then cards nobody at the table has played, then random.

**Scoring** (unchanged)
- 100 for a correct answer.
- Up to 100 for speed (`100 − ms/150`).
- +25 for the fastest correct answer.
- +50 for every third correct answer in a row.
- The lobby's "How to play" text matches the code (`party-rush.js:365-366`).

### 1.2 Remembering parties

| Piece | What it does | Where |
|---|---|---|
| `party_seen(guild_id, question_id, seen_at)` | The last time each question was shown in this server. The trigger `party_card_shown` records only the card on screen, never spares. | `party_reliability.sql:3-88` |
| `party_games`, `party_results` | One row per finished game, and one per seat: place, score, hits, best streak, rounds won, best round and awards. | `party_history.sql`, `party_series_and_social.sql:367-423` |
| `party_finished` trigger | Saves the game on the transition to `reveal` or `final` once `rush_done` (or `qno = 15` for old games), or on a Climb result. The unique key `(room_id, started_at)` makes it idempotent. | `party_series_and_social.sql:418-423` |
| `get_party_history` | Your games in this server, five per page with keyset paging. Players show as "Former player" or "Hidden player" where needed. | `:425-466` |
| `get_party_competition` | The weekly table (wins, then round difference, then points per question), records, the best Climb, your own stats and the last winner. | `phase_6_balance_and_polish.sql:243-345` |
| `get_party_collection` | Your rivalries (one row per shared finish, rounds first, then points) and your award counts. | `party_series_and_social.sql:564-633` |

- `counts_for_server` is false for games saved before standings launched, so results played under the old rules stay private (`party_competition.sql:4-5`).
- Every read checks current server membership and applies blocks.

### 1.3 Membership and sign-in

- `server-membership.js` calls `authorize` with `prompt: "none"` unless the player tapped "Verify and join". The timeout is 8 seconds, or 60 seconds when interactive.
- `renew()` re-checks silently once fewer than 10 minutes remain, at most once a minute (`server-membership.js:44-51`).
- The server still stores an hour's membership. If it lapses, `party_request` lets an existing, connected, playing seat carry on for up to 15 minutes. That grace never covers the lobby or a new seat (`party_reliability.sql:165-197`). An unfinished daily gets three minutes (`:425`).
- `pagehide` no longer sends "leave". A closed tab just goes offline, so a quick reload keeps your seat.
- `discord-auth` now:
  - marks the accounts it creates with a hash in `app_metadata` (`supabase/functions/discord-auth/index.ts:28`, `205`);
  - after a half-finished sign-up, recovers only an account that carries that marker, through the service-only `pending_discord_registration` (`:215`; `party_reliability.sql:520-533`);
  - tolerates a `discord_links` race only when the same user won it (`:238`).

### 1.4 Social

- **`party_social(p_guild, p_instance, p_client, p_step, p_action, p_seat, …)`** (`party_series_and_social.sql:639-724`) resolves a roster seat to a player on the server.
  - It works only inside a verified lobby, on the current step.
  - It reuses the existing friend-request, live-duel and turn-based functions.
  - A player who starts or joins a duel leaves the party (`:708`).
- **Presence.**
  - The client sends `update_friend_presence` every 25 seconds while visible, and "hidden" on `pagehide` or `visibilitychange` (`app.js:554-576`).
  - `get_social_dashboard` derives Online, In a game or Offline from that and from active games (`party_series_and_social.sql:758-827`).
  - Nothing reveals where you are or whom you're playing.
- **Duel history.** `get_duel_history_page` returns lifetime totals plus five matches per page, using a `(played_at, id)` cursor (`phase_6_balance_and_polish.sql:348-405`). `social-redesign.js` renders it.

### 1.5 The Climb

- `three_climb_lifelines.sql` removes the poll phase and the `poll_vote` column.
- Any poll that was in progress resumes as a normal turn, with at least 8 seconds on the clock.
- Old clients that send "ask" get "This lifeline has been retired" (`:187-190`).
- The Climb deck now comes from `party_deck(room, null)`: four cards and a spare per tier, unseen in this server first.

### 1.6 Documentation

`docs/` now holds `PROJECT_OVERVIEW`, `GAME_DESIGN`, `DESIGN_SYSTEM`, `QUESTION_STANDARDS`, `DECISIONS`, `ROADMAP`, `CHANGELOG` and `KNOWN_ISSUES`. `KNOWN_ISSUES.md` lists this review's B and N IDs with a status for each, which made re-checking quick. It's a good habit for a one-person project.

---

## 2. Bugs and broken functionality

### 2.1 Every previous finding

Items fixed in an earlier review are listed for completeness. I re-checked one only where this range touched its code.

| ID | Finding | Status now | Evidence at `f4f95bd` |
|---|---|---|---|
| B1 | A finished duel reopens on the next launch | Fixed (2nd review) | Not touched. |
| B2 | A forfeit shows as a win in History | Fixed (2nd review) | Re-checked, because History was rewritten. `normaliseOutcome` still maps `forfeit` to a loss (`social-redesign.js:986-992`), and the new SQL counts `forfeit` as a loss (`phase_6_balance_and_polish.sql:388`). |
| B3 | Away for the last 12 seconds forfeits a winning duel | Fixed (2nd review) | Not touched. |
| B4 | No way to leave a live duel | Fixed (2nd review) | Not touched. |
| B5 | Abandoned live duels never settle | Fixed (2nd review) | Not touched. |
| B6 | A stalled request can freeze the duel screen | Fixed (2nd review) | Every new call (`party_social`, presence, history pages) also goes through `readOptionalRpc` (`app.js:524-533`, `556`, `4881`). |
| B7 | Wrong answers never highlight the correct one | Fixed (2nd review) | Not touched. |
| B8 | A reload mid-run blocks solo for 60 seconds | Fixed (2nd review) | Not touched. |
| B9 | Voice input can pick the wrong option | Fixed (2nd review) | Not touched. |
| B10 | A/B/C labels vs 1/2/3 keys | Fixed (2nd review) | Not touched. |
| B11 | Pass is strictly worse than guessing | **Not fixed** | No migration in the range touches `submit_solo_answer`. `docs/KNOWN_ISSUES.md` lists it as a trade-off. |
| B12 | Round trips count against the solo speed bonus | **Not fixed** | Unchanged. Listed as a trade-off. Low. |
| B13 | Everyone becomes "Player xxxxxxxx" | Mostly fixed (2nd review) | Not touched. |
| B14 | A half-finished first sign-in can lock a Discord user out | **Partly fixed** | Accounts created from now on carry a `trivia_signup` marker and recover through `pending_discord_registration` (`discord-auth/index.ts:205-238`, `party_reliability.sql:520-533`; `tests/discord-signup.test.ts` passes). Accounts stranded *before* the marker existed still can't sign in. Appendix B query 7 finds them. |
| B15 | `alert()` during profile setup | Mostly fixed (2nd review) | Two `alert()` calls remain for rare states (`app.js:796`, `889`). |
| B16 | Friends are added only by account number | **Partly fixed** | Inside a Discord party, "Add friend", "Accept" and "Challenge" work from the roster (`party-social.js:12-26`, `party_series_and_social.sql:682-693`). On the web the Friends tab still asks for an account number (screenshot `desktop-s01`). |
| B17 | Presence never shows | **Fixed** | `friend_presence` plus `presence_status` in `get_social_dashboard` (`party_series_and_social.sql:727-827`), rendered by `getFriendPresence` (`social-redesign.js:976-982`). Screenshot shows "In a game", "Online" and "Offline". |
| B18 | History totals count only the last 30 matches | **Fixed** | `get_duel_history_page` returns lifetime totals for the chosen filter (`phase_6_balance_and_polish.sql:348-397`). The tests cover eight stable pages. |
| B19 | Notification links open GitHub Pages | Fixed (2nd review) | Not touched. |
| B20 | Daily scores out of five; ties broken by account number | Fixed (2nd review) | Not touched. |
| B21 | Daily membership expires hourly | **Mostly fixed** | Same as N2. The daily now uses `server-membership.js` and retries once after a silent check (`daily-server.js:259-279`). |
| B22 | Daily: no feedback, no timer, random difficulty | Mostly fixed | The difficulty mix is still missing (N9). Listed as a trade-off. |
| B23 | Duel ranking rewards volume | **Not fixed** | Unchanged. Listed as a trade-off. |
| B24 | XP and level-ups hidden on results | Fixed (2nd review) | Not touched. |
| B25 | Developer error messages | **Fixed** | No "Phase 4A" or "Phase 2 Supabase" strings remain in `app.js`. Retry messages are friendly. |
| B26 | Desktop home clips panels; leaderboard footer overlaps rows | **Mostly fixed** | At 1280×800 all 15 category tiles are visible and the leaderboard rows are no longer covered (screenshots `desktop-h01`, `desktop-h02`). The "Top Solo players" box on Home now shows only its first row at that size. |
| B27 | An anonymous user per first web visit | **Not fixed** | Unchanged. Low. |
| B28 | Stale copy | **Fixed** | The meta description is current (`index.html:7`). |
| N1 | One disconnected player makes every question wait 15 s | **Fixed** | Early close uses `bool_and(choice is not null)` over playing seats seen within 16 s (`party_series_and_social.sql:255-256`). With nobody connected it waits for the deadline. Tested ("Connected answers…"). |
| N2 | Membership expires hourly; re-verifying shows the consent dialog | **Mostly fixed** | Silent `prompt: "none"` renewal (`server-membership.js:21-24`, `44-51`). A 15-minute grace for a seat already playing (`party_reliability.sql:165-197`). An explicit "Verify and join" button is the only path to the dialog (`party-rush.js:531-566`). The server lifetime is still one hour, so everything rests on silent renewal working on every Discord client [Likely]. |
| N3 | Nothing about a party is saved; party questions aren't marked seen | **Fixed** | `party_seen`, `party_games` and `party_results`, with history, standings, rivalries and awards (§1.2). One gap remains: N15. |
| N4 | "Fastest" is decided by milliseconds that include network time | **Not fixed, and it matters more now** | Unchanged (`party_series_and_social.sql:51-56`). In best of three, the +25 can decide a round, and a round is a third of the match. See §3.3. |
| N5 | "Leave" shows as "Reconnecting" | **Fixed** | `party_view` returns `left` (`party_series_and_social.sql:317`), and the roster shows "Left" (`party-rush.js:250`). |
| N6 | Parties work only in a server, not in DMs | **Not fixed** | `available()` still needs `sdk.guildId` (`party-rush.js:103`). Deliberate (`docs/KNOWN_ISSUES.md`). |
| N7 | The duel invite link hard-codes the production hostname | **Not fixed** | `copyDuelInviteLink` still builds the link from a literal workers.dev address (`app.js:5397-5399`). |
| N8 | In-place question fixes change how old rounds read | **Partly fixed** | Before editing, the refresh migration freezes each older round's card into `card` (`refresh_questions_and_expand_geography.sql:88-92`), so old reviews keep what was shown. The edit-in-place pattern remains and causes N14. |
| N9 | Party categories and the daily ignore difficulty | **Partly fixed** | Party Rush deals easy → medium → hard in each round (`phase_6_balance_and_polish.sql:8-37`). The daily pack is unchanged. |
| N10 | Disabled lifelines look the same as usable ones | **Fixed** | 0.65 opacity, muted colours, and a "Lifelines · Captain only" caption for teammates (`party-rush.css:337-339`, `the-climb.js:104`). Screenshot confirmed. |
| N11 | The nickname title wraps badly at 1024×576 | **Not fixed** | Same title (`app.js:814`), and no CSS change for it in this range. |
| N12 | The lobby opens automatically for a player alone | **Not fixed, but less harmful** | Auto-open is unchanged (`app.js:605-609`), but it now shows a "Verify and join" button rather than Discord's dialog. Deliberate (`docs/KNOWN_ISSUES.md`). |

### 2.2 New findings

| ID | Area | Finding | Severity | Label |
|---|---|---|---|---|
| N13 | Deployment | The README deployment list stops two migrations short | Low | Confirmed |
| N14 | Questions | A replaced question keeps its ID, so history treats it as already seen | Low | Confirmed |
| N15 | Questions | Party cards don't count towards a player's own seen history | Low | Confirmed |
| N16 | UI | At 1024×576 the lobby pushes Start to the fold, and the roster shows three players | Low | Confirmed (screenshot) |
| N17 | UI | Award values on the final screen skip thousands separators | Low | Confirmed (screenshot) |
| N18 | Privacy copy | The privacy page lists fewer weekly fields than the table shows | Low | Confirmed |
| N19 | Standings | A 15-question game saved after standings launched can hold records that best of three can't beat | Low | Unknown |

I found no new High or Medium problems in this range. I looked hard at the series logic, the new triggers, the grace rules and the social RPC, because they're the riskiest new code (§2.4).

### 2.3 Details

**N13. The README deployment list stops two migrations short.** [Confirmed] Low
- **Cause:** "Database deployment" (`README.md:113-126`) numbers 12 migrations, ending with `*_phase_6_balance_and_polish.sql`. It omits:
  - `20261218124053_add_mythology_batch_01.sql`;
  - `20261218130431_refresh_questions_and_expand_geography.sql`.
  The same thing happened in the second review with the recovery migration.
- **Failure scenario:** you deploy by hand from the README. Production keeps 1,450 cards and the five overlapping questions, while `seed.sql`, the content audit and the tests all describe 1,500. Nothing breaks, so nobody notices. `supabase db push` would apply them, because it applies every pending file.
- **Smallest fix:** add both as items 13 and 14, with a line each on what they change.
- **Test that would catch it:** a 10-line script in `npm test` that fails when a file in `supabase/migrations/` newer than the baseline isn't named in `README.md`.

**N14. A replaced question keeps its ID, so history treats it as already seen.** [Confirmed] Low
- **Cause:** the refresh migration updates the five rows in place: new prompt, new answers, same `id` and `question_key` (`refresh_questions_and_expand_geography.sql:93-95`).
  - Solo and duels deal unseen cards first, by `question_id`. Party Rush orders by `party_seen.seen_at`, also by `question_id`.
- **Failure scenario:**
  - Someone who answered the old `science-078` ("Which is Earth's largest ocean?") gets the new hygrometer question only after every other Science card. In Party Rush, a server that saw the old card gets the new one last in its tier.
  - Appendix B's difficulty check mixes answers to both questions under one ID.
  - With five cards this barely matters. With a larger rewrite it would hide new content from the people who play most.
- **Smallest fix:** for future replacements, insert a new card and set the old one to `is_active = false`. That keeps history and statistics true, and `card` snapshots already protect old rounds. Leave these five alone.
- **Test that would catch it:** in `geography-expansion-test.mjs`, a player who answered the old card should be dealt the replacement as unseen in a one-category solo run.

**N15. Party cards don't count towards a player's own seen history.** [Confirmed] Low
- **Cause:** `party_seen` is keyed by server only (`party_reliability.sql:3-8`). `draw_questions` builds solo and duel history from `game_run_answers` and `duel_answers` only.
  - It works in one direction only: `party_deck` *does* read the players' solo and duel history (`phase_6_balance_and_polish.sql:9-18`).
- **Failure scenario:** a hard Science card that came up in tonight's party is dealt again in your solo Science run straight afterwards. In a 125-card category with your unseen pool already small, that's likely within a few runs.
- **Smallest fix:** in `record_party_card` (`party_reliability.sql:56-77`), also upsert `(player_id, question_id, seen_at)` for each playing seat, and add that table to `draw_questions`'s history.
- **Test that would catch it:** deal a party card to a player, then start a solo run in that category with a two-card unseen pool. The party card should come last.

**N16. At 1024×576 the lobby pushes Start to the fold, and the roster shows three players.** [Confirmed, screenshot `discord-p01`] Low
- **Cause:** two additions, one on each side.
  - The invitation banner adds about 70 px above "Vote for a game" (`party-rush.js:321`).
  - Each other online player's roster row gains a second line of buttons ("Friends / Accept / Decline / Add friend" plus "Challenge") (`party-rush.js:267-269`, `party-social.js:12-26`).
- **Failure scenario:** five friends in the call at Discord's landscape size. "Start Party Rush · 4 players" sits half off the bottom edge. The "Server standings" entry is below it and unseen, and only three of five roster rows fit.
- **Smallest fix:** one compact "⋯" button per row that opens the same controls, or controls only on the focused or tapped row. Move the invitation into the roster header, or make it one line.
- **Test that would catch it:** in `discord-responsive-layout-smoke-test.mjs`, at 1024×576 with six players and an invitation, assert that the Start button's bounding box ends inside the viewport.

**N17. Award values on the final screen skip thousands separators.** [Confirmed, screenshot `discord-p13`] Low
- **Cause:** `awards()` prints `best + units` (`party-rush.js:78`), so "Champion · 1640 pts" sits under "2 rounds won · 1,640 points".
- **Smallest fix:** `best.toLocaleString("en-GB") + units`.
- **Test:** a jsdom assertion on the Champion card's text in the final-screen smoke test.

**N18. The privacy page lists fewer weekly fields than the table shows.** [Confirmed] Low
- **Cause:** `privacy.html:88` says members can see "weekly Party Rush wins, games played and best scores, server records and the last winner". The table also shows round difference and points per question (`party-competition.js:58-66`), and the records include "Best round".
- **Smallest fix:** add "round difference, points per question and best round" to that sentence.
- **Test:** not worth automating. Add "privacy page matches new shared fields" to the release checklist in `docs/`.

**N19. A 15-question game saved after standings launched can hold records that best of three can't beat.** [Unknown] Low
- **Cause:** "Highest score" and "Longest streak" are all-time maxima over every Rush game with `counts_for_server` (`phase_6_balance_and_polish.sql:291`, `299-303`).
  - Standings (#74) went live before best of three (#76). Any Party Rush finished in between was a 15-question game that counts for the server.
  - A 15-question game can score up to 3,625 points with a 15-answer streak. A nine-question match tops out at 2,175 points and a streak of 9.
- **Failure scenario:** if the group played even one long game in that window, its winner holds "Highest score" and possibly "Longest streak" for good. "Your best score" in My stats has the same problem. Appendix B query 4 shows whether any such game exists.
- **Smallest fix:** compute the score and streak records over `questions in (6, 9)` only, or show older games' records separately as "15-question era".
- **Test that would catch it:** in `party-competition-test.mjs`, a counted 15-question game with 2,500 points should not appear as the Highest score record.

### 2.4 Things I checked that are fine

- **The game is always saved.** The `party_finished` trigger fires when `rush_done` is set on the move to `reveal`, in the same update that scored the last question. A second transition to `final` hits `on conflict (room_id, started_at) do nothing` (`party_series_and_social.sql:367-423`). Abandoned games, where the room resets after two idle minutes, aren't saved, which is right.
- **Round wins.** A round goes to the unique positive top score only (`:71-78`), so a 0–0 round or an exact tie gives nobody a win. `rush_done` checks for two wins after question 6 and stops after question 9 regardless (`:257-261`). Final places use rounds, then points, both in the view and in the saved result.
- **Pick rotation.** It follows the frozen join order, skips anyone offline, and wraps around (`:16-25`). A player who reconnects keeps their place in the order.
- **Hidden information.**
  - The difficulty label comes from the dealt card (`phase_6_balance_and_polish.sql:127`).
  - `answer`, `choice`, `ms` and `points` still appear only in `reveal`.
  - Spare Climb cards and unshown Rush cards are never recorded in `party_seen` or sent to clients.
- **Retries and double taps.** Every action still carries the step and is downgraded to `view` if stale. The PT403 retry reuses the original step (`party-rush.js:540-544`), so a late retry can't answer the next question. `party_social` requires the lobby's current step (`party_series_and_social.sql:652-653`).
- **The membership grace is tight.**
  - It never covers the lobby, a new seat, a reconnect after the 16-second window, a room idle for two minutes, or a game that started after the membership lapsed.
  - `start` removes seats whose membership has expired.
  - The recheck runs after taking the room lock (`party_reliability.sql:185-197`).
- **Two tabs or devices.** A second tab still takes over the seat. Presence is per tab, so one hidden tab doesn't make you Offline while another is visible.
- **Sign-up recovery is safe.** Only the service role can call `pending_discord_registration`, and it recovers an account only if `app_metadata.trivia_signup` matches. Users can't write `app_metadata`. The Deno test covers "without taking over unrelated accounts".
- **Standings privacy.** Results from before standings launched stay out (`counts_for_server`). Names are current game aliases, blocked players are hidden in both directions, and the queries never return a user ID or Discord identity.
- **Migrations are safe to re-run and to apply mid-game.**
  - The question migrations skip exact matches and stop on any other difference (`refresh…sql:73-87`).
  - A Rush game in flight keeps 15 questions until the rematch (tested: "Active Party Rush keeps its card…").
  - A paused Climb poll resumes with at least 8 seconds.
  - Old cached clients get a clear error for "Ask the Server". A pre-#76 client shows "Round x / 5" during a best-of-three game, which is cosmetic, and the bumped `?v=` query strings in `index.html` replace it on the next launch.
- **The `three_climb_lifelines.sql` comment says "Take the room lock"** without an explicit `for update`. It doesn't matter: the `alter table … drop column` in the same transaction takes an exclusive lock on the table.
- **Account switches.** History, presence and the history pages compare `state.accountVersion` or a serial before rendering (`app.js:563-568`, `4862-4886`). The party panels check `active()`, which includes the user ID (`party-rush.js:123`).
- **Keyboard and dialogs.** The new panels move focus to their headings, Escape closes a panel before the dialog (`party-rush.js:669-671`), the tabs use `aria-pressed`, and the lists are `aria-live`.

---

## 3. Gameplay and enjoyment

### 3.1 What works now

**Best of three suits a friend group better than fifteen questions.**
- **Games are shorter, so there are more of them.** A sweep ends after six questions and a full match after nine. With the early close, a two-round sweep for four players takes about two and a half minutes. That means more rematches in an evening, and more chances for someone else to win.
- **Every round starts level.** The round score resets, so a bad first round doesn't decide the match. "Tied rounds award no win" makes the third round genuinely tense.
- **Difficulty rises within each round,** easy → medium → hard, so every round builds to a hard question. The pick screen says so ("Easy, medium, then hard").
- **The pick order is fair and visible.** The first player in the lobby picks first, then everyone in turn. Offline players are skipped.
- **The rules on screen match the code,** including the scoring, the tie rules and "total points break a tie on rounds won" (`party-rush.js:365-366`).

**The game now has a memory, and that's the biggest change for rivalry.**
- **The lobby shows "Last winner · Morgan · 1,580 pts".** It's the reason to start the next game.
- **The weekly table resets on Monday,** so nobody is permanently out of reach.
- **The records mix skill with fun:** best round, highest score, longest streak and Quick Draw.
- **Rivalries** ("7 wins · 1 draw · 6 losses" with a W/L/D form strip) are exactly what friends argue about.
- **The award collection** gives the joke awards ("Confidently Wrong", "Eventually") a life beyond the final screen.
- **Personal stats stay private.** Only the shared table is public, which keeps it friendly.

**The Climb is simpler and still distinctive.**
- With Ask the Server gone, three lifelines remain, and each is a clear decision.
- Teammates can now see that lifelines belong to the captain.

**Social is part of the party.**
- Add a friend or challenge someone from the roster, with no account numbers.
- "Copy result" gives something to paste into the channel without exposing names.

### 3.2 The weakest aspects now, most damaging first

1. **Party Rush still has one kind of question.** Nine three-option questions per match is better than fifteen, but by the fourth match of a night every question feels the same. A closest-number question or a picture round would add the most variety (features 1 and 3).
2. **Speed decides close rounds, and network time is part of speed (N4).**
   - When two friends both get all three right, the round goes to whoever was faster: up to 100 speed points per question, plus the +25 "Fastest".
   - Response time is measured from when the server switched to the question, so it includes one round trip. On similar home connections that's tens of milliseconds, but "Fastest" is decided by exactly that margin.
   - A shared "Fastest" window would fix it (§3.3).
3. **The deciding tiebreak is quiet.** If rounds end 1–1 with a tied third round, or 1–1–1 with three players, total points decide, and the screen says so afterwards. A sudden-death closest-number question would make that moment exciting (feature 1).
4. **The weekly table rewards volume.** It ranks by wins first, and round difference is a sum, so whoever plays most games usually leads. For a friend group that's fine, because it rewards turning up. It does mean a strong player who joins only on Fridays can't top it. A "win rate, minimum five games" view would be the fix if anyone complains.
5. **Pass still punishes (B11).** It ends your streak like a wrong answer and scores nothing, so a guess is always better.
6. **Solo is unchanged in shape.** It's a 60-second rush every time. Lightning 30 and Sudden Death are cheap to add (features 21 and 22).
7. **A roster challenge takes two players out of the party.** Both leave the lobby for the duel (`party_series_and_social.sql:708`). That's the right behaviour, but on a busy night it can split the call. Showing "Sam and Jaketh are duelling" in the roster would keep everyone in the loop.

### 3.3 Small tuning with outsized effect

| Change | Where | Why |
|---|---|---|
| Share "Fastest" with everyone within 250 ms of the best time | `party_score`: `case when ms <= fastest + 250` | Takes network luck out of a bonus that now decides rounds (N4) |
| A closest-number sudden-death question when the match is still tied after round 3 | New phase after `reveal` at question 9 | Turns the quietest moment into the loudest |
| "Round 3 decides it" banner on standings at 1–1 | `party-rush.js` standings branch | Makes the decider feel like one |
| Pass keeps the streak but scores 0, at most three per run | `submit_solo_answer` | Pass becomes a real choice (B11) |
| An easy → hard mix in the daily pack | Daily pack builder | The same arc Party Rush now has (N9) |
| Highlight the round winner on the last question's reveal | `party-rush.js` reveal branch, using `won_round` | The round result lands with the answer, not 5 seconds later |

---

## 4. Question bank

### 4.1 Size and balance

The bank grew from 1,450 to **1,500 questions** in 14 categories: 25 Mythology cards, 25 Geography cards, and five replacements in place.

| Category | Questions | Easy / medium / hard | Change |
|---|---|---|---|
| Science, History | 125 each | 50 / 50 / 25 | — |
| Geography | 125 | 50 / 50 / 25 | +25 (was 100) |
| Mythology | 125 | 45 / 55 / 25 | +25 (was 100) |
| Entertainment, Sport, Technology, Gaming, Food & Drink, Nature & Animals, Art & Literature | 100 each | 40 / 40 / 20 | — |
| Game of Thrones, Harry Potter, Marvel Cinematic Universe | 100 each | 35 / 45 / 20 | — |

- **Overall:** 580 easy, 620 medium, 300 hard (38.7% / 41.3% / 20.0%), against 560 / 600 / 290 before.
- **Every category has all three tiers,** so every category can be offered in a Party Rush pick (`phase_6_balance_and_polish.sql:51-53`).
- **Stored answer positions are exactly 500 / 500 / 500.** That doesn't matter, because options are shuffled on every deal.

### 4.2 Guessability and quality, compared with the second review

| Check | Second review (1,450) | Now (1,500) | Note |
|---|---|---|---|
| Numeric answers that are the middle value | 33.6% of 107 | **33.6% of 107** | No new numeric cards; chance is 33.3% |
| Year questions with the answer in the middle | 11 of 22 | 11 of 22 | Unchanged |
| Pure-number subset with the answer as the median | 39.6% of 48 | 39.6% of 48 | Unchanged |
| Correct answer is strictly the longest option | 31.5% | **31.2%** | Chance is 33.3%. The 50 new cards: 24% longest, 20% shortest |
| Markedly longest (≥1.6×) / shortest (≤0.5×) | 66 / 11 | 66 / 11 | None of the new cards is flagged |
| Distractors with "only", "all", "always" when the answer has none | 10 | 10 | Same ten (`technology-053`, `-066`, `-070`, `-095`, `food_drink-053`, `-070`, `-080`, `nature_animals-073`, `-095`, `mcu_048`) |
| Answer text appears in the prompt | 0 | 0 | |
| Give-away pairs (one card answers another) | 0 | 0 | |
| Answer shares a content word with the prompt, but no distractor does | 31 | 32 | New: `geography-120` ("state or territory" → "Northern Territory"). Mild. |
| Exact duplicate prompts | 0 | 0 | |
| Near-duplicate prompt pairs (Jaccard ≥ 0.6) | 40 | 40 | The same templated families |
| Duplicate facts (one card effectively answers another) | 8 pairs | **3 pairs** | See §4.3 |
| Prompts opening "What is the" | 175 | 176 | |
| Content audit: ambiguity / sensitivity / broad-source flags | 147 / 139 / 15 | 147 / 142 / 15 | Three more sensitivity flags from the new cards |

### 4.3 What happened to the earlier question findings

| ID | Finding | Status | Evidence |
|---|---|---|---|
| Q1 | Shuffle answer positions per deal | Fixed (2nd review) | `party_deck` shuffles too (`phase_6_balance_and_polish.sql:34`). |
| Q2 | The "middle number" tell | Fixed (2nd review) | Still 33.6%. |
| Q3 | Qualifier distractors and wrong-type options | **Mostly fixed** | The same 10 remain. |
| Q4 | Extend the audit | **Partly done** | The audit now also checks per-category targets (`scripts/question-bank-targets.mjs`). 147 ambiguity and 142 sensitivity flags still await manual review. |
| Q5 | A one-line fact on each question | **Not done** | |
| Q6 | Broad or generic sources | **Better for new cards** | All 50 new cards and the five replacements cite a specific page (NASA Earth Observatory, NPS, the Met, World History Encyclopedia and similar). The 15 older broad-source warnings remain. |
| Q7 | Repetitive openers | **Not changed** | "What is the" opens 176 prompts. |
| — | Duplicate facts | **5 of 8 fixed** | Replaced: `science-078` (largest ocean), `geography-087` (Dead Sea), `entertainment-065` (King's Landing), `hp_041` (phoenix-feather core), `hp_042` (Sirius as godfather). Remaining: `gaming-002`/`gaming-040` (Sonic), `mcu_049`/`mcu_050` (Captain Marvel), `mcu_079`/`mcu_080` (the Quantum Realm). |

### 4.4 The 50 new cards and five replacements

I read all 55. All are correct as worded.
- **The Mythology cards widen the category well beyond Greece:** Scottish and Orkney folklore (kelpie, selkie), Anansi, Fionn and the salmon, Amaterasu, Chang'e, Māui, Blodeuwedd, the Popol Vuh and Khnum. That's the right direction for a category that was heavy on Greek and Norse myth.
- **The Geography cards are well pitched.**
  - Easy covers the Rialto Bridge, Table Mountain, the map key and the Pyrenees.
  - Medium covers contour lines, Knossos, Patagonia and Cook Strait.
  - Hard covers the Ennedi Mountains, Bab el-Mandeb, the Strait of Belle Isle, the Harmattan and the esker.
  - The hard tier mixes physical and human geography, which the old hard tier lacked.
- **Distractors are plausible:** Phaethon beside Icarus, Tezcatlipoca's "Smoking Mirror" beside "Feathered Serpent", Drumlin and Moraine beside Esker.

**Debatable wording (minor)**
- `entertainment-065`: "Which film won the Oscar for Best Adapted Screenplay in 2020?" "In 2020" means the ceremony, which honoured 2019 films. The options make it clear, but "at the 2020 Academy Awards" is unambiguous.
- `geography-106`: "Which part of a map explains what its symbols mean?" → "Key". Many players say "legend". No option says "Legend", so nobody can be marked wrong, but "Key (or legend)" is friendlier.
- `geography-120`: the answer is the only option containing "Territory", which the prompt mentions. Swap "South Australia" for "Queensland" to remove the hint.

### 4.5 Selection, randomisation and repeats

| Mode | How it picks | Repeats now |
|---|---|---|
| Solo | Unseen by you first, then least recently answered, in batches of ten | None until you've answered the whole category. Party cards don't count (N15). |
| Duels | The same, over both players' history | None until both unseen pools run out |
| Daily | Avoids any prompt this server had in the last 30 days, and prefers five categories | None within 30 days (150 cards) |
| Party Rush | One card per tier per round: unseen **in this server** first, then unseen by the players, then random (`party_deck`) | **None until a category's tier runs out in this server.** The tightest pool is a hard tier of 20–25 cards, so a category's hard cards last 20–25 picks of that category. An average category is picked about once per evening (15 picks over 14 categories), so that's roughly 20 evenings. A favourite category, picked about three times a night, starts repeating its oldest hard card after about a week of evenings. Then it cycles oldest-first. |
| The Climb | Four cards plus a spare per tier, unseen in this server first | About 75 games before a hard card repeats (300 hard cards, four per game) |

This is the fix N3 asked for, done properly. In the second review, Party Rush's chance of repeating a card between two picks of the same category was 9–71%, depending on how much solo the group played. It's now zero until the server has exhausted the tier.

### 4.6 Recommendations

1. **Grow the hard tiers first.** Party Rush consumes one hard card per round, and hard tiers are the smallest (20–25 per category). Fifteen extra hard cards in each of the group's three favourite categories doubles the time before repeats there. Appendix B query 6 shows which categories they are.
2. **Remove the last three duplicate facts** (§4.3), and use insert-and-deactivate rather than editing in place (N14).
3. **Add the fact line (Q5).** The Party Rush reveal is five seconds and now the emotional peak of each question. One sentence of "why" on the 50 most-missed cards would make it memorable.
4. **Add numeric-answer cards** for the closest-number tiebreak (feature 1). They need a value and a tolerance rather than three options.
5. **Recalibrate the difficulty labels.** Rush rounds now rely on easy → medium → hard as much as The Climb does. Appendix B query 5 lists cards whose real correct rate contradicts their label.

---

## 5. UI review

The new panels keep the identity exactly: navy surfaces, yellow primary actions, mint for success, coral for losses, and the chunky display type for headings. They reuse the party dialog's layout (stage on the left, roster on the right; roster below on a phone), so nothing feels bolted on. I captured each new screen at 1024×576, 390×844 and 1280×800.

### 5.1 New and changed screens

**Lobby (best of three, invitation, roster controls, standings entry)**
- **Strengths:**
  - "Best of three. Win two rounds to take the match…" and the facts row ("3 rounds max · 3 questions per round · 15s per question") explain the format in one glance.
  - The invitation banner ("Sam invited you to a 60s live duel · Join duel") is clear.
  - On a phone, the "Server standings · Last winner · Morgan · 1,580 pts" card sits right under Start, the perfect spot.
- **Issues:**
  - At 1024×576, Start sits on the fold, and the roster fits three players (N16).
  - The friend and Challenge controls on every row make the roster busy even when nobody wants them.

**Category pick**
- **Strengths:** "Jaketh is picking" plus "Easy, medium, then hard. If time runs out, the game picks for you." The roster shows rounds won and "0 this round".
- **Issue (from the second review, unchanged):** categories are still plain text. The neon category icons and colours from Home would make this screen feel like Trivia Rush.

**Question, reveal and round standings**
- **Strengths:**
  - "ROUND 2 / 3", and "Gaming · Question 2 of 3 · Medium".
  - The roster shows "1 round · 190 this round". The reveal adds "+181 · 370 this round".
  - The standings screen leads with "Morgan won round 2!" and "400 points this round", then the top three by rounds and points. The structure of the match is always visible.
- **Issue:** a tied round says "No round win awarded", which is accurate but flat. "Tied round · nobody scores a win" is friendlier.

**Final results**
- **Strengths:**
  - "You win!" with "2 rounds won · 1,640 points".
  - "Total points broke the tie on rounds won" appears when it applies.
  - "Copy result" falls back to a selected text box if the clipboard is blocked, which matters inside Discord's iframe.
  - Mastermind now reads "8 / 9", counting the questions actually played.
- **Issues:**
  - Award values lack thousands separators (N17).
  - At 576 px, the award grid still scrolls below the fold.

**Server standings: This week, Records, My stats**
- **Strengths:**
  - A clear table (Rank, Player with games played, Wins, Diff, Pts/Q). Your row is highlighted, the leader's rank is gold, and the week is labelled "14 Dec – 20 Dec UTC".
  - The rules sit under the table in plain English: "Most wins first. Ties go to round difference… Drawn rounds are neutral." Players can see why they're ranked where they are.
  - Records and My stats use big yellow numbers with names or context underneath. The Climb tiles are mint, which separates co-op from versus at a glance.
- **Issues:**
  - "Pts/Q" shows two decimals ("171.40"). Whole numbers read faster at this size.
  - "Diff" needs the explanation below the table to make sense. "Round +/−" would be self-explanatory.

**Party history: Games, Rivalries, Awards**
- **Strengths:**
  - Game cards expand to show places, rounds won, "5 / 6 correct" and award chips. The summary strip ("Rush wins this week · 4", "Your best Climb · 5,000 pts · Banked") puts the important numbers first.
  - Rivalries are the best new screen: a W/L/D form strip, "7 wins · 1 draw · 6 losses", and "Last game · You 2–0 rounds · 1,640 – 1,580". Instantly readable, and exactly what friends will screenshot.
  - Awards show "4 of 7 collected", with locked cards greyed and earned ones showing a count and personal best.
- **Issue:** none worth fixing. On a phone the game cards are long when expanded, but they collapse.

**Challenge from the roster**
- **Strengths:**
  - "Challenge Jaketh", with Format, Time and Category selects.
  - The button says what will happen: "Leave lobby and invite" or "Leave lobby and play". The hint says "You'll wait in a private duel room until they join". It's honest about leaving the party.

**The Climb**
- **Strengths:** "Lifelines · Captain only" above dimmed buttons (N10 fixed). Spent lifelines are struck through.
- **Issue:** at 576 px the lifelines sit below the fold for teammates. That's fine, since teammates can't use them.

**Online → Friends and History**
- **Strengths:**
  - Friends show "In a game" (amber), "Online" (mint) or "Offline" (grey).
  - History now reads "Lifetime duels · 37 matches · 21 wins · 57% win rate" with "13 losses · 3 draws · Showing 5 of 37" and "Load older matches". Honest totals at last (B18).
- **Issue:** "Add a friend" still asks for an account number on the web (B16, partly fixed).

### 5.2 Earlier UI issues

| Screen | Earlier issue | Now |
|---|---|---|
| Desktop home (1280×800) | Category grid clipped after Game of Thrones | **Fixed.** All 15 tiles are visible. The "Top Solo players" box now shows only its first row at this size. |
| Leaderboard (desktop) | Fixed footer covered row 2 | **Fixed** |
| Lobby roster | Last row cut off mid-name with no scroll hint | **Still true**, and more noticeable with taller rows (N16) |
| Category pick | Plain-text categories | **Unchanged** |
| Final screen at 576 px | Award grid scrolls | **Unchanged** |
| Climb lifelines | Disabled looked enabled (N10) | **Fixed** |
| Nickname title at 1024×576 | Wraps badly (N11) | **Unchanged** |
| Reveal | Red "+0" for misses | **Unchanged** |

---

## 6. Technical assessment

### 6.1 Code quality and maintainability

**Better than before**
- **The new client code is modular.**
  - `party-history.js`, `party-competition.js` and `party-social.js` are factories wired in through small dependency objects (`app.js:524-536`).
  - `server-membership.js` is shared by Party Rush and the daily, so the membership logic lives in one place instead of two.
- **The new SQL is careful and readable.**
  - Every function sets `search_path = ''` and revokes then grants explicitly.
  - Comments state the invariants ("Never return handles, IDs or a team roster to the server", `party_competition.sql:9-10`).
  - Triggers are idempotent, and every upgrade path has a test, including games in flight during a migration.
- **The docs are a real asset.** `KNOWN_ISSUES.md`, `DECISIONS.md` and `QUESTION_STANDARDS.md` record why things are the way they are, which is what you forget first.

**Still costly to change**
- **Whole functions are copied forward in each migration.**
  - Across the migrations, `party_view` is defined 4 times, and `party_request`, `party_score`, `party_pick`, `finish_party_game` and `party_competition` 3 times each.
  - Phase 6 re-copies the whole of `party_view` to add one field (`difficulty`) and the whole of `party_score` to add `best_round`.
  - To read the current behaviour you must find the latest copy, and a fix applied to an older copy silently does nothing. This is now the main maintenance cost.
- **`party_request` is about 190 lines of `plpgsql`** (`party_series_and_social.sql:92-295`), with one-letter names (`r`, `t`, `n`) and the grace rules inline.
- **The frontend keeps growing:**
  - `app.js` is 5,827 lines (was 5,763);
  - `party-rush.js` is 723 (was about 530);
  - there are 18 stylesheets (was 15).

**Recommendations**
- **Keep a readable copy of the current schema.** Add `supabase/schema/party.sql`: the current definitions of the party functions, regenerated from a local database (`pg_dump --schema-only --schema=trivia_private`) after each migration and checked by a test that compares it with the database. You read one file; migrations stay append-only.
- **Next time you touch `party_request`,** split it into admission (membership, seat, presence, host), one advance function per mode, and the view. The grace rules would then sit in one 20-line function.
- **Move duel recovery, review and leave into `duel-ui.js`** to stop `app.js` growing.

### 6.2 Database design

**Good choices**
- **`party_seen` is an upsert of one row per question per server.** It's bounded at 1,500 rows per server and needs no clean-up.
- **`party_results.player_id` is `on delete set null`.** Unlinking or deleting an account anonymises old results ("Former player") instead of deleting other people's history.
- **`counts_for_server`** keeps games from before standings launched private, with no backfill and no ambiguity.
- **Keyset paging everywhere** (`g.id < before_game`, `(played_at, id) < (…)`), so pages are stable while new games are saved.
- **An index for the competition read** (`party_competition.sql:6-7`).

**To watch**
- **`get_party_competition` recomputes everything on each open:** weekly table, all-time records and your stats, over every saved result for the server. That's trivial at hundreds or thousands of rows. If it ever reaches six figures, cache the records in a small table updated by the `party_finished` trigger.
- **The lobby view now does a friendship lookup per seat on every poll** (`party_series_and_social.sql:318-322`), plus one invitation lookup. Fine for 16 seats; it's the first thing to optimise if lobbies ever get busy.
- **Membership is still stored for one hour.** With silent renewal working that's harmless, but it means every player calls the `discord-auth` Edge Function once an hour while playing.

### 6.3 Multiplayer reliability

- **The two failures from the second review are gone.**
  - A dropped player no longer stalls questions (N1).
  - A lapsed membership no longer interrupts a game: silent renewal, then 15 minutes' grace, then a button rather than a modal (N2).
- **Reloads keep your seat.** `pagehide` no longer sends "leave" (`party-rush.js:719`), so a reload within 16 seconds reconnects to the same seat (`party_series_and_social.sql:307`). An explicit "Leave" still marks the seat as left (N5).
- **Recovering from PT403 is safe.** The client retries the original request with its original step after verifying (`party-rush.js:531-544`). The server either applies it, if the step is still current, or downgrades it to `view`.
- **The social RPC can't race the game.** It requires the lobby's current step and takes the same row lock (`party_series_and_social.sql:652-653`).
- **What's left:**
  - **N4:** network time in "Fastest".
  - **Silent renewal:** it relies on `authorize` with `prompt: "none"` being honoured by every Discord client your friends use [Likely]. If it isn't on some client, those players will see "Verify and join" about once an hour, after the 15-minute grace.

### 6.4 Security and privacy

**Strong**
- **Every new read checks current server membership and applies blocks in both directions.** None returns a user ID, Discord ID or handle.
- **Sign-up recovery** is service-only and bound to a marker that users can't write (§2.4).
- **Presence reveals the minimum:** Online, In a game or Offline, to accepted, unblocked friends only. Rows older than 60 seconds are deleted by the hourly privacy job (`party_series_and_social.sql:829-833`).
- **The privacy page and the in-app notice** describe the new data (history, standings, rivalries, presence, the per-server question record) in plain English. This is better than most hobby projects.

**Notes**
- **The 15-minute grace** means someone removed from the server could finish the game in progress. That's the right trade-off.
- **N18** is a small wording gap in the privacy page.
- **N7, the hard-coded invite host,** remains a maintenance issue rather than a security one.

### 6.5 Performance

- **Party polling is unchanged:** every 1.1 s in questions, 0.75 s in picks, 1.6 s in the lobby and 2.6 s otherwise (`party-rush.js:505`), plus deadline-aimed polls. A six-player, nine-question match is roughly 1,200–1,500 small RPCs. Shorter games mean more games per evening, at the same requests per minute.
- **New background traffic per player:**
  - a presence heartbeat every 25 seconds while visible, plus a dashboard refresh on the same tick while the Online screen is open (`app.js:558-570`);
  - one lobby standings preview a minute;
  - one silent membership renewal an hour.
- **Party history, standings and rivalries** load on demand and page in fives or sixes.

### 6.6 Test coverage

**Covered** (all passing; [Appendix A](#appendix-a-test-results))
- **PGlite**, against the real migrations:
  - best-of-three ("2–1 beats higher points"), frozen pick order and the 2–0 sweep;
  - connected-only early close, explicit leave, reconnects and bounded membership;
  - history (privacy, awards, shared ranks, Climb endings, room reuse, paging);
  - competition (week boundaries, ties, records, spectators, blocks, unlinking);
  - rivalries (seven awards, ties, five-game form, paging, expiry);
  - presence, roster friend requests and both duel formats;
  - the mythology and geography migrations (match the seed, reject conflicts, replay safely);
  - in-flight upgrades for Party Rush and The Climb.
- **jsdom:** 346 checks, including the standings panel with retries and stale reads, the history pages with a failed page keeping loaded rows, silent `prompt: "none"` renewal in both party and daily, and account switches.
- **Deno:** three Edge Function tests, including the new interrupted sign-up recovery.

**Gaps, each with a one-line test**

| Gap | Test case |
|---|---|
| README migration list (N13) | Fail `npm test` if a migration newer than the baseline isn't named in `README.md`. |
| Replaced cards keep their seen history (N14) | A player who answered the old `science-078` is dealt the new card as unseen. |
| Party cards don't reach solo history (N15) | After a party deals card X to a player, their next solo run in that category deals X last. |
| Lobby fits at 1024×576 (N16) | With six players and an invitation, the Start button's bounding box ends inside 576 px. |
| Legacy 15-question records (N19) | A counted 15-question game with 2,500 points is not the "Highest score" record. |
| `party_social` timeout | The duel is created but the client times out after 8 s: the next poll returns `PT410`, and Online shows the waiting room. |
| Old cached client | The pre-#76 `party-rush.js`, given a best-of-three view, reaches `final` after question 6 without errors. |

**CI**
- The Deno tests still aren't in `verify.yml`. Add one step running `deno test --allow-env tests`, the command the README (`:121`) and `docs/KNOWN_ISSUES.md:52` already give.
- The redesign steps still run on every pull request to `main`: `sync-social-branch-with-main.mjs` (`verify.yml:43`), the screenshot capture (`:115`) and an automatic commit and push of `index.html` (`:133-134`). `docs/KNOWN_ISSUES.md:52` acknowledges this. If the redesign is finished, delete them.

### 6.7 Deployment

- **The README is two migrations short again (N13).**
- **Upgrades are well handled:**
  - every behaviour change keeps games in flight on their old rules;
  - the `?v=` query strings in `index.html` were bumped for every changed file;
  - the README says which Edge Function to redeploy after `party_reliability.sql`.
- **Ordering:**
  - `party_series_and_social.sql` replaces the `party_finished` trigger that `party_history.sql` created, so applying history without series and running a best-of-three client would never save a game. In practice, both ship with the client that needs them.
  - The order in `supabase/migrations/` is correct.

### 6.8 Hosting costs

No new services: still Cloudflare static assets, plus Supabase (database, two Edge Functions, pg_cron).

| New item | Volume for one friend group (8 people, 20 evenings a month, about 2 hours each) | Cost impact |
|---|---|---|
| Presence heartbeat | About 290 calls per person per evening, roughly 46,000 a month. Under 1 KB each. | Negligible |
| Lobby standings preview | One a minute per player in a lobby | Negligible |
| Silent membership renewal | About 2 Edge Function calls per person per evening, roughly 320 a month | Negligible against the free tier's Edge Function allowance |
| Saved games | 1 game row plus 1 row per player. At 10 games of 5 players an evening, about 1,200 rows a month (tens of kB). | Negligible |
| `party_seen` | At most 1,500 rows per server, ever | Negligible |
| Party polling (existing) | 2–4 KB per response at about 1 request a second per player. A 6-player, 2-hour evening is roughly 40,000 requests, or 80–160 MB. | **The one figure to watch.** At 20 such evenings a month that's about 1.5–3 GB of egress. The Supabase free tier allows 5 GB at the time of writing [Likely; check the Usage page after a busy week]. If it gets close, slow lobby polling to 4 s when nobody is ready. That roughly halves lobby traffic. |

### 6.9 Discord API compliance

- **Consent is now requested when the player acts.** Only "Verify and join" uses the interactive prompt; everything else uses `prompt: "none"` (`server-membership.js:21-24`). That fixes the second review's concern.
- **Scopes:** `identify` and `guilds.members.read`, only for server features. No new scopes.
- **Avatars** still load from `cdn.discordapp.com` [Unknown]. If they show only initials inside Discord, add a URL mapping in the Developer Portal.
- **Sharing.** "Copy result" uses the clipboard, with a select-the-text fallback. Where the Embedded App SDK offers a share command, it would be a nicer path (feature 19).

### 6.10 Essential now vs only if it became popular

| Essential now | Only if it became popular |
|---|---|
| README migration list plus a check (N13) | Split `party_request` into admission, advance and view |
| Deno tests in CI; remove the redesign CI steps | Cache server records in a table updated by the trigger |
| B11 (Pass), N16 (lobby fit), N15 (party → personal seen) | Slower lobby polling, or Realtime broadcasts |
| A readable current-schema file for the party functions | A friendship cache for the lobby view |
| N19 check (Appendix B query 4) | Rate-limit `party_rush` and `party_social` per user |

---

## 7. Thirty feature ideas

### Built since the second review

| Second-review idea | Status |
|---|---|
| 1. Party night history | **Built:** history, weekly table, records, best Climb, award counts |
| 12. Rivalry records | **Built for Party Rush** (Rivalries tab). Not yet on friend cards or the final screen, and not for duels. |
| 14. Weekly league | **Partly built:** weekly Party Rush standings. Daily and solo don't feed it. |
| 15. Add friend and challenge from the roster | **Built** |
| 19. Presence that works | **Built** |
| 20. Achievements | **Partly built:** the seven-award collection with counts and bests |
| 25. Personal stats page | **Partly built:** "My stats" for parties, and lifetime duel totals (B18) |
| 30. Shareable party result | **Built** as Copy result. There's no share dialog. |

Ideas carried over unchanged keep their substance; the numbering below is new.

### Group play

**1. Closest-number tiebreak and round.** Difficulty: Medium · Replayability: High
- When a match is still level after round 3, play one sudden-death question with a numeric answer ("How tall is the Eiffel Tower in metres?"). Closest wins.
- The same mechanic can be a bonus question in round 2.
- Needs a `numeric_answer` and `tolerance` on the card, and a slider or number input.

**2. Friend-written server packs.** Difficulty: Medium–Hard · Replayability: Very high
- Players submit questions about their own in-jokes. The host approves them, and they appear as a category in that server's picks.
- Reuse `audit-question-bank.mjs` for length and duplicate checks.

**3. Picture rounds.** Difficulty: Medium · Replayability: High
- Flags, logos, album covers and silhouettes, with `image_key` on the card and the images served by Cloudflare.

**4. Daily Climb.** Difficulty: Medium · Replayability: Very high
- One 12-step ladder per server per day, played solo with one attempt, ranked by height and then time.
- Reuses `party_deck`, seeded by date and server.

**5. "Tonight" recap.** Difficulty: Easy–Medium · Replayability: High
- Group games finished within three hours of each other into an evening. Show "Tonight: Sam 3 wins, you 2 · Best round 655 · Most Confidently Wrong: Jaketh" on the final screen and in the lobby.
- It's a query over `party_games`, with no new tables.

**6. Team Rush.** Difficulty: Medium · Replayability: High
- Two teams, summed round scores. A `team` column on seats and a different standings view.

**7. Hot seat.** Difficulty: Medium · Replayability: High
- Once per match, one player answers alone while everyone else bets on whether they'll get it right.

**8. Reactions during the reveal.** Difficulty: Easy–Medium · Replayability: Medium
- Four emoji that float over the roster, stored as one column on the seat and cleared each question.

**9. Solo Climb practice.** Difficulty: Easy–Medium · Replayability: Medium
- The Climb for one player, who is always captain.

**10. Category veto.** Difficulty: Easy · Replayability: Medium
- Each player vetoes one category in the lobby ("No sport tonight"), and `party_pick` skips it.

**11. Fact line on the reveal.** Difficulty: Medium (content) · Replayability: Medium
- One sentence of "why" under the answer for the 50 most-missed cards first (Q5).

### Rivalry and social

**12. Rivalry lines everywhere.** Difficulty: Easy · Replayability: High
- "You lead Sam 7–6" on the final screen, the friend card and the challenge panel, from `get_party_collection`'s data.

**13. "Your score was beaten" alerts.** Difficulty: Easy–Medium · Replayability: High
- A friend beats your daily score or a server record, and a notification goes through `dispatch-notifications`.

**14. Last week's champion.** Difficulty: Easy · Replayability: High
- On Monday the lobby shows "Last week's champion · Morgan · 9 wins", and the champion wears a small crown in the roster all week.

**15. Best-of-three duels.** Difficulty: Easy–Medium · Replayability: High
- A rematch button that keeps a series score, matching Party Rush's format.

**16. Tournament night.** Difficulty: Medium–Hard · Replayability: Medium–High
- A bracket of two-player Party Rush matches for 4–8 friends, with the champion saved to history.

**17. Ghost race.** Difficulty: Medium · Replayability: High
- Play a solo run against a friend's recorded run.

**18. Predictions.** Difficulty: Easy–Medium · Replayability: Medium
- Before a match, everyone picks a winner, and a correct pick earns a small award.

**19. Share to the channel.** Difficulty: Easy · Replayability: indirect
- Use the Embedded App SDK's share command where available, falling back to Copy result.

**20. "Duelling now" in the roster.** Difficulty: Easy · Replayability: indirect
- When two players leave for a roster challenge, show "Sam vs Jaketh · live duel" in the lobby, so the party knows where they went.

### Progression and identity

**21. Lightning 30 and Marathon 120.** Difficulty: Easy · Replayability: Medium
- Two more solo lengths. `p_game_mode` already exists.

**22. Sudden Death.** Difficulty: Easy · Replayability: High
- Solo with no timer, where one miss ends the run.

**23. Titles from awards.** Difficulty: Easy–Medium · Replayability: Medium
- Wear an award you've won ten times as a title ("Confidently Wrong ×10").

**24. Capped party XP.** Difficulty: Easy · Replayability: Medium
- Now that games are saved, give a small XP award per finished match, capped per day, so the mode friends play most feeds the level bar.

**25. Play streaks with freezes.** Difficulty: Easy · Replayability: High
- Days in a row with any game, with one freeze a week.

**26. Report a question.** Difficulty: Easy · Replayability: indirect
- A link in the round review and the party reveal that files a report through the existing pipeline.

**27. Mastery boss rounds.** Difficulty: Medium · Replayability: Medium–High
- At category level 5, unlock a 10-question all-hard round.

**28. Themed weeks.** Difficulty: Easy–Medium · Replayability: Medium–High
- "Movie week": Entertainment and MCU are offered more often in picks and the daily.

**29. Monthly seasons.** Difficulty: Easy–Medium · Replayability: Medium
- Archive each month's records and champion into a "Hall of fame" tab, then reset the records. This also solves N19 cleanly.

**30. One profile page.** Difficulty: Medium · Replayability: Medium
- Solo bests, duel totals, party stats and awards on one screen, with an "Only you" toggle for what friends can see.

### Top 10, ranked

| Rank | Feature | Why |
|---|---|---|
| 1 | Closest-number tiebreak and round (1) | The most variety for the effort, and it fixes the quietest moment in Party Rush |
| 2 | Rivalry lines everywhere (12) | The data already exists; an afternoon's work for the thing friends talk about |
| 3 | Friend-written server packs (2) | In-jokes are the most memorable questions there are |
| 4 | "Tonight" recap (5) | Gives an evening a story, using tables you already have |
| 5 | Fact line on the reveal (11) | Makes the five-second reveal teach something |
| 6 | Daily Climb (4) | A daily ritual built on your most original mode |
| 7 | Share to the channel (19) | Brings people who aren't in the call into the next game |
| 8 | Report a question (26) | Keeps quality up as the bank grows |
| 9 | Beaten-score alerts (13) | Brings people back, using the existing pipeline |
| 10 | Titles from awards (23) | Turns the award collection into identity |

---

## 8. Scores

| Area | Second review | Now | Why it changed, or didn't |
|---|---|---|---|
| Gameplay | 8 | **9** | Best of three with a rising difficulty arc gives every match a shape and a decider, and the early close removed the dead time. It isn't a 10, because every party question is still three-option multiple choice and Pass still punishes. |
| Multiplayer | 8 | **9** | N1 and N5 are fixed, N2 is mostly fixed with silent renewal and grace, reloads keep seats, and PT403 retries are step-safe. Held back by N4 and by DMs being unsupported. |
| Replayability | 7 | **8** | Parties are remembered (weekly table, records, rivalries, awards), repeats are tracked per server, and the bank grew by 50. Held back by one question type and hard tiers of only 20–25 cards per category. |
| Question quality | 7 | **7** | Five duplicate facts are gone, and the 50 new cards are accurate, well sourced and free of length tells. Not a full point, because the fact line (Q5), the 147 ambiguity flags, the opener repetition and three duplicate pairs are unchanged. |
| Social features | 7 | **8** | Presence works, friends and challenges are one tap from the roster, and rivalries and standings give the group something shared to talk about. Account numbers remain on the web, and there are no reactions or friend-written content. |
| Visual design | 8 | **8** | The new panels match the identity and the Rivalries screen is excellent. The 576 px lobby tightness (N16), plain-text category picks and unformatted award numbers stop it rising. |
| User experience | 7 | **8** | No more consent dialog mid-game, friendly errors (B25), honest challenge copy, lifetime history and clear tie explanations. Held back by the busy lobby at Discord size and the auto-opened lobby (N12). |
| Reliability | 8 | **9** | Every second-review reliability finding is fixed, saving is idempotent, upgrades keep games in flight, sign-up recovery is safe, and all suites pass. B14 remains for older accounts. |
| Code quality | 6 | **6** | The new modules and SQL are careful, but whole-function copies across migrations (`party_view` ×4) and a 190-line `party_request` make the current behaviour hard to read. |
| Security | 8 | **8** | Every new read is scoped and block-aware, presence is minimal, and recovery is service-only. Nothing got weaker; nothing needed to get stronger. |
| Maintainability | 6 | **7** | The `docs/` guides (especially `KNOWN_ISSUES.md`) and a test for every new path make the project much easier to pick up after a break. Held back by the function copies and the README drifting again (N13). |
| **Overall enjoyment potential** | 9 | **9** | Already a 9 for potential. This range turned much of that potential into something real. The next step is variety within a match, not more structure. |

---

## 9. Roadmap

Difficulty and impact are for one developer working on a friends' game. Nothing here is urgent.

### Phase 1: Tidy up (an evening)

| Task | Difficulty | Impact | Depends on |
|---|---|---|---|
| README: add the two question migrations, plus a check in `npm test` (N13) | Easy | Low | — |
| Run Appendix B query 4; if needed, limit score and streak records to 6- and 9-question games (N19) | Easy | Medium (fairness of records) | — |
| Format award numbers (N17); add the missing fields to the privacy page (N18) | Easy | Low | — |
| CI: add the Deno tests; remove the redesign sync, capture and auto-commit steps | Easy | Low | — |
| Configurable invite host (N7) | Easy | Low | — |

### Phase 2: Improve the existing gameplay

| Task | Difficulty | Impact | Depends on |
|---|---|---|---|
| Shared "Fastest" within 250 ms (N4) | Easy | Medium | — |
| Pass keeps the streak, at most three a run (B11) | Easy | Medium | — |
| Party cards count towards personal seen history (N15) | Easy | Medium | — |
| An easy → hard daily pack (N9) | Easy | Medium | — |
| 15 more hard cards in each of the three most-played categories | Medium | High | Appendix B query 6 |
| Remove the last three duplicate facts; replace by insert-and-deactivate (N14) | Easy | Low | — |
| Fact line for the 50 most-missed cards (feature 11) | Medium | Medium | — |

### Phase 3: Visual polish

| Task | Difficulty | Impact | Depends on |
|---|---|---|---|
| Lobby fits at 1024×576: one control per roster row, compact invitation (N16) | Easy–Medium | Medium | — |
| Category icons and colours on the pick screen | Easy | Medium | — |
| Whole numbers for Pts/Q; "Round +/−" for Diff | Easy | Low | — |
| Nickname title (N11); award grid fits at 576 px; scroll hint on the roster | Easy | Low | — |
| Home "Top Solo players" shows three rows at 1280×800 | Easy | Low | — |

### Phase 4: Social and competitive

| Task | Difficulty | Impact | Depends on |
|---|---|---|---|
| Rivalry lines on the final screen and friend cards (feature 12) | Easy | High | — |
| "Tonight" recap (feature 5) | Easy–Medium | High | — |
| Last week's champion (feature 14) | Easy | Medium | — |
| Share to the channel (feature 19) | Easy | Medium | — |
| Beaten-score alerts (feature 13) | Easy–Medium | High | — |
| "Duelling now" in the roster (feature 20) | Easy | Low | — |

### Phase 5: New modes and replayability

| Task | Difficulty | Impact | Depends on |
|---|---|---|---|
| Closest-number tiebreak and round (feature 1) | Medium | High | Numeric cards (§4.6) |
| Daily Climb (feature 4) | Medium | Very high | — |
| Friend-written server packs (feature 2) | Medium–Hard | Very high | Report a question (26) for moderation |
| Picture rounds (feature 3) | Medium | High | Image assets |
| Team Rush and Hot seat (features 6, 7) | Medium | High | — |
| Monthly seasons and titles (features 29, 23) | Easy–Medium | Medium | — |

---

## 10. Final questions

### What works well?

- **Party Rush is now a complete party game.** Best of three, a difficulty arc in every round, fair pick rotation, no dead time, and awards people will quote.
- **The game remembers.**
  - "Last winner" in the lobby, a weekly table that resets on Monday, all-time records, private stats.
  - Rivalries with a W/L/D form strip, which is the single best new screen.
- **The review loop works.** Every High finding from the second review was fixed or largely fixed. `docs/KNOWN_ISSUES.md` answers each previous ID, and almost every change arrived with a test against the real migrations.
- **Reliability under real conditions:** silent renewal, grace periods, step-safe retries, idempotent saving, and upgrades that keep games running.
- **Privacy is taken seriously.** Aliases, blocks in both directions, anonymous Copy result, minimal presence, and a privacy page that explains all of it.

### What feels unfinished?

- **Variety within a match.** Every party question is three-option multiple choice.
- **The deciding moment.** A level match is settled by total points, explained after the fact.
- **The lobby at Discord's landscape size** (N16).
- **Small drift:** the README migration list (N13), the privacy wording (N18), unformatted award numbers (N17).
- **Older trade-offs still waiting:** Pass (B11), duel ranking by volume (B23), the auto-opened lobby (N12), and DMs (N6).

### What are the five most important fixes?

1. README migration list, plus a check that keeps it complete (N13).
2. A fair Pass (B11).
3. Party cards count towards each player's own seen history (N15).
4. A lobby that fits at 1024×576 (N16).
5. A shared "Fastest" window (N4).

Also run Appendix B query 4. If it returns rows, N19 moves into this list.

### What are the five most exciting features?

1. A closest-number tiebreak and round.
2. Friend-written server question packs.
3. A daily Climb for the whole server.
4. "Tonight" recaps on the final screen and in the lobby.
5. Rivalry lines on the final screen and friend cards.

### What should be removed or simplified?

- **The CI steps that rewrite, screenshot and commit `index.html`** on every pull request, if the redesign is done.
- **Whole-function copies as the way to change party SQL.** Keep migrations, but add a current-schema file so you only ever read one definition (§6.1).
- **The friend and challenge buttons on every roster row.** One "⋯" per row is enough.
- **Two decimals in Pts/Q**, and the word "Diff".
- **Pass in its current form:** make it fair or remove it.

### What would make friends play every evening?

1. **A story for the evening:** "Tonight: Sam 3, you 2" and last week's champion in the lobby (features 5 and 14). The memory exists now, so surface it.
2. **A moment of drama:** the closest-number tiebreak (feature 1).
3. **Their own jokes:** friend-written packs (feature 2).
4. **A daily reason to open it:** the daily Climb, shared to the channel (features 4 and 19).
5. **No friction,** which they mostly have now. Keep the lobby tidy at Discord size (N16).

### What would I work on first?

One evening, in this order:

1. **Appendix B query 4, then N19 if needed.** It decides whether your records are fair.
2. **N13.** Two README lines and a ten-line check.
3. **Rivalry lines on the final screen (feature 12).** The data is already returned by `get_party_collection`. "You lead Sam 7–6" under "You win!" is the cheapest new excitement in the project.

After that, build the closest-number tiebreak. It's the feature that changes how Party Rush feels to play, and the numeric cards it needs also start the new question type.

---

## Appendix A: Test results

I ran every suite in a copy of the repository on 18 December 2026, with Node 22.23, against commit `f4f95bd`.

| Suite | Result | Notes |
|---|---|---|
| `test:questions` | Pass | 1,500 questions in 14 categories |
| `test:content` | Pass | 0 blockers. Numeric answer ranks 36 / 36 / 36; frozen answer keys match for the original 100 cards each of Game of Thrones, Mythology, Harry Potter and MCU. 147 ambiguity, 142 sensitivity and 15 broad-source items for manual review. |
| `test:baseline` | Pass | 23 scenario groups (was 10), all passing. They include the new party history, competition, rivalries, series and social, presence, the in-flight upgrades, the lifeline migration, the mythology migration and the question refresh. |
| `test:database` | Pass | |
| `test:global-progression` | Pass | |
| `test:global-progression-solo` | Pass | |
| `test:global-progression-live-duels` | Pass | |
| `test:global-progression-turn-based` | Pass | |
| `test:global-progression-backfill` | Pass | |
| `test:category-progression` | Pass | |
| `test:local-development` | Pass | |
| `test:frontend` | Pass | 346 checks passed, 0 failed (was 333), across 14 smoke-test files |
| `test:cloudflare` | Pass | 53 allowlisted files (was 46), no forbidden content |
| Deno: `discord-daily-access`, `discord-signup`, `player-privacy` | Pass (3 of 3) | Still not run in CI |
| `test:solo-cron` | **Not run** | Needs a running Docker daemon. The binary is installed here but no daemon is reachable. It runs in CI. |

Your working tree was not touched. `test:database` writes temporary files into the repository root, which is why everything ran in a copy.

---

## Appendix B: Read-only checks to run against production

Each is a read-only query for the Supabase SQL editor. Nothing below changes data.

```sql
-- 1. Are all nine new migrations applied, including the two question migrations (N13)?
select version from supabase_migrations.schema_migrations order by version desc limit 10;
select count(*) as active_questions from public.trivia_questions where is_active;  -- expect 1500

-- 2. Is anything failing in cron (privacy maintenance, idle parties, duel settlement)?
select j.jobname, d.status, d.return_message, d.start_time
from cron.job_run_details d join cron.job j using (jobid)
where d.status <> 'succeeded'
order by d.start_time desc limit 20;

-- 3. Is silent renewal working (N2)? Lapsed rows are kept for 15 minutes before cleanup.
--    Run this during a party: a lapsed count while people are playing suggests prompt "none" is failing.
select m.guild_id, count(*) filter (where m.expires_at > now()) as current,
       count(*) filter (where m.expires_at <= now()) as lapsed_in_grace
from trivia_private.daily_server_members m group by m.guild_id;

-- 4. N19: counted 15-question games that could hold unbeatable records
select g.guild_id, count(*) as long_games, max(r.score) as best_score, max(r.best_streak) as best_streak
from trivia_private.party_games g join trivia_private.party_results r on r.game_id = g.id
where g.mode = 'rush' and g.counts_for_server and coalesce(g.questions, 15) = 15
group by g.guild_id;

-- 5. Difficulty calibration: cards whose real correct rate contradicts their label
select q.id, q.category_id, q.difficulty, count(*) as answers,
       round(100.0 * avg(a.is_correct::int), 1) as pct_correct
from public.game_run_answers a join public.trivia_questions q on q.id = a.question_id
where a.selected_index is not null
group by q.id, q.category_id, q.difficulty
having count(*) >= 8
order by q.difficulty, pct_correct;

-- 6. Which categories parties actually use, and how far each server is through each tier
select g.guild_id, q.category_id, lower(q.difficulty) as tier, count(*) as seen,
       (select count(*) from public.trivia_questions t
        where t.category_id = q.category_id and lower(t.difficulty) = lower(q.difficulty) and t.is_active) as pool
from trivia_private.party_seen g join public.trivia_questions q on q.id = g.question_id
group by g.guild_id, q.category_id, lower(q.difficulty)
order by seen::numeric / nullif(pool, 0) desc limit 20;

-- 7. B14: Discord accounts with no link row, created before the sign-up marker existed
select u.id, u.created_at
from auth.users u left join public.discord_links d on d.user_id = u.id
where u.email like 'discord-%@triviarush.internal' and d.user_id is null
  and coalesce(u.raw_app_meta_data->>'trivia_signup', '') = '';

-- 8. Saved games so far, by mode, and how many count for the server
select mode, count(*) as games, count(*) filter (where counts_for_server) as counted,
       min(finished_at), max(finished_at)
from trivia_private.party_games group by mode;
```

**Also check by hand**
- **Avatars inside Discord.** If party avatars show only initials, add a URL mapping for `cdn.discordapp.com` in the Developer Portal (§6.9).
- **Egress after a busy week,** on the Supabase dashboard's Usage page (§6.8).
- **Silent renewal on phones.** Ask a friend on Discord mobile to stay in a party for over an hour. They should never see the Verify button.
