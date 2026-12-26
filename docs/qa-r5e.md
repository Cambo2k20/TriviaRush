# Reliability assessment and defect register

**26 December 2026 · [main 21d113f](https://github.com/Cambo2k20/TriviaRush/commit/21d113fd817e13ddeccd07ee9cadf72df6929e8d)** · [Rules](GAME_DESIGN.md) · [R5e checklist](r5e-playtest.md) · [Integration board](https://github.com/Cambo2k20/TriviaRush/issues/110)

**Candidate [#114](https://github.com/Cambo2k20/TriviaRush/pull/114)** includes all four fixes. The original diagnostics failed on [c9693d8](https://github.com/Cambo2k20/TriviaRush/commit/c9693d8f9b7b538357340eb0272b7327fab82a07) and passed together in a local simulation with the fixes. Real Discord and physical device checks remain open. Keep goal payments off.

- [#116](https://github.com/Cambo2k20/TriviaRush/pull/116) updates the tally when presence changes and checks lobby membership through to game start. Apply the [forward migration](../supabase/migrations/20261226041000_party_lobby_eligibility.sql) before the client on an authorised rollout.
- [#115](https://github.com/Cambo2k20/TriviaRush/pull/115) separates rematch controls from title saves in both modes.
- [#117](https://github.com/Cambo2k20/TriviaRush/pull/117) keeps focus on a valid captain action during a refresh. The [eligibility suite](../scripts/party-eligibility-test.mjs) also checks this during a disconnect and return.

## Original findings on 21d113f

Priority is the suggested order of work. High means a wrong live decision or blocked group. Medium means a broken action with a workaround. Low means a recoverable interaction problem. No evidence of player data loss or a production incident was collected.

| Priority | ID | Severity | Player impact | Suggested owner |
| --- | --- | --- | --- | --- |
| P1 | [QA01](#qa01) | High | The captain sees a majority the timer will ignore | Gameplay and UI |
| P1 | [QA02](#qa02) | Medium | A removed voter can select the game for the remaining pair | Gameplay and server access |
| P2 | [QA03](#qa03) | Medium | Voting first disables the new title action for the rest of the result | Progression and party UI |
| P2 | [QA04](#qa04) | Medium | A teammate's suggestion takes keyboard focus away during a timed decision | Party UI and accessibility |

### QA01

**Stale suggestions can reverse the apparent majority.** Start a four-player Climb. The captain leaves their choice blank. Two teammates select the same option and the fourth chooses another. One of the first two leaves, the other misses heartbeats for 18 seconds. Poll from the captain and let the clock expire.

- **Expected** — The tally shows only the connected teammate's one pick. At zero their selection decides the step.
- **Observed** — The roster recognised both departures. The cards still showed “2 picks” and “1 pick”. The server correctly took the lone connected selection. In the fixture this ended the run despite the displayed majority favouring the right choice.
- **Evidence** — QA01 feeds the before and after snapshots from the real party RPC into the client. The native PostgreSQL replay also confirmed two stale votes and one eligible vote.
- **Fix** — Count only online playing seats in [the-climb.js](../the-climb.js) and invalidate the [stage render key](../party-rush.js) when their eligibility changes. Alternatively project the live tally server-side. Keep accepted grades and choices for a reconnect. Match the cutoff in [resolve_climb_turn](../supabase/migrations/20261222182616_party_rush_pacing.sql) and the projection in [climb_view](../supabase/migrations/20261218053948_three_climb_lifelines.sql). Recheck a rejoin and a connected tie.

### QA02

**An expired player's ballot still decides the mode.** Return three players to the lobby, let only C vote for The Climb and let C's server membership expire while their seat is still online. In the disposable fixture advance the grant expiry by moving it one second into the past. A refreshes and starts the displayed mode with B.

- **Expected** — Only A and B qualify. Neither voted, so the board should show zero votes and default to Party Rush. If eligibility changed since the host's last view, refresh before starting a different mode.
- **Observed** — The refreshed ballot was [0, 1] and The Climb started with two players. C was removed at roster freeze. This reproduces on PGlite and native PostgreSQL. C did not gain entry to the new match.
- **Fix** — In a forward migration, apply the same current-membership filter to [party_route](../supabase/migrations/20261222171503_discord_single_player.sql) ballots, lobby ready count and host selection as [party_request](../supabase/migrations/20261222182616_party_rush_pacing.sql) uses at start. Preserve active-game grace. Recheck a tied ballot, an expired host and an in-flight renewal.

### QA03

**Voting disables Equip title.** Earn a new title in a two-player match. On the result press Play again before equipping, leave the other vote outstanding, cancel the vote and try Equip title.

- **Expected** — Both the initial and expanded title actions remain usable while the result is open, except while their own save is pending.
- **Observed** — The same title element remained in the result with its native disabled flag set after voting and again after withdrawal. A poll did not restore it. Both buttons looked active. Account → Titles & goals remains available. Unlock ownership was intact.
- **Evidence** — QA03 uses an actual two-player Climb result after banking at step 4. A separate Chromium replay with two simulated unlocks reproduced it at all five sizes below. Existing coverage handles another player's vote arriving during an equip.
- **Fix** — Limit the pending disable in [party-rush.js](../party-rush.js) to party actions. The reused achievement element has its own save state in [achievement-ui.js](../achievement-ui.js). Preserve the expanded panel and prevent duplicate equips. Retest vote, withdrawal, a failed request and an account change during a save.

### QA04

**A teammate update drops keyboard focus.** In a four-player Climb, select Bank or Swap Question using the keyboard. Confirm has focus. Have a teammate change their suggestion while the captain decides. Wait for the tally to redraw.

- **Expected** — Focus remains on the same valid action while the captain, question and confirmation are unchanged.
- **Observed** — Focus moved to the document body. The next Enter did nothing until the captain navigated back. Focusing 50/50 before a suggestion update produced the same loss. No bank or lifeline fired accidentally.
- **Evidence** — QA04 checks the swap confirmation against actual RPC snapshots. The bank confirmation and lifeline reproduced across the five simulated Chromium sizes.
- **Fix** — Preserve the active control when [party-rush.js](../party-rush.js) rebuilds the stage from [the-climb.js](../the-climb.js), or update the count in place. Include confirm, cancel and lifelines. Move focus safely on handover, deadline or a new question. Never trigger an action when restoring focus.

## Coverage and evidence

Existing coverage was reviewed before adding tests. The new [series and handover checks](../scripts/r5e-reliability-test.mjs) run in the baseline, the [overlapping writers](../scripts/party-concurrency-test.mjs) in the native job and the [late account response](../scripts/achievement-ui-test.mjs) in the frontend suite.

| Risk | Coverage and observed result |
| --- | --- |
| Simultaneous answers and retries | Two independent PostgreSQL connections with confirmed lock contention. Conflicting taps kept one choice and one input. Five further pairs of overlapping answers retained both results. Concurrent votes produced one fresh start and one settled finish per player. |
| Disconnect, expiry and host migration | Existing [party](../scripts/party-rush-test.mjs) and [rematch](../scripts/party-rematch-test.mjs) tests exercise bounded grace, old-device rejection, deliberate exits, duplicate and stale votes, expiry, 2–0 and 2–1 session totals. New Climb test restores the old captain's choice on another device without reclaiming command. The candidate covers QA01 and QA02 in `npm run test:r5e`. |
| Account changes and spectators | Delayed final delivered after changing accounts left the new player without the old receipt, host actions or unlocks. Late watchers received no XP, goal board, coins or premature choices, including seat 17. Tested synthetic identities and stubbed Edge requests. |
| Question rotation and visibility | No ID repeated within any measured series. Locked choices stayed private until reveal. [Previous coverage](../scripts/party-rush-test.mjs) exercises reserved deals, unused spares, exhausted categories and separate servers. This cannot detect every pair of similar facts. |
| Scoring and rematches | Recomputed each perfect hit from server milliseconds, fastest and streak. Six hits gave 100 category XP, 72 coins on the first UTC win and 47 on later same-day wins. Six wrong submissions gave 20 coins and zero XP. Session wins, accuracy and best streak survived repeated votes. |
| The Climb | Rotation after a silent drop, swap and stale retry, 50/50, protected miss and bank at 100. Four contributors each earned 10 coins with personal XP of 30, 10, 0 and 10. [Existing checks](../scripts/wallet-party-rewards-test.mjs) cover all banks, checkpoints, losses and summit. |
| Shop, claims and R5 | Native races exercised a two-tab Mint purchase, overspend, concurrent credits, independent first wins and Daily claims, titles and removal. Five straight wins tested Perfect Timing, On a Roll, Quick off the Mark and Public Enemy No. 1. The new preview tests assert no paid goal claims and check that the day’s rotation advances. Existing [goal tests](../scripts/daily-goals-test.mjs) include simulated trial logic in disposable fixtures. |
| Controls and layout | Local Chromium with fictional replies, 320 × 640, 390 × 844, 704 × 320, 1024 × 576 and 1280 × 800 for the targeted UI checks. The mobile suite also covers 390 × 704, enlarged text, simulated insets, tap locks, long answers, keyboard, shop closure and PiP. Check QA03 and QA04 again in Discord. |

### Repeated games

Three runs of the same script with one late watcher per room. Each group played in its own rolled-back transaction on a local PostgreSQL 17.6 instance with the sanitised 2,000-card seed. The clock was advanced at phase boundaries. RPC timing includes the local database round trip and decoding. It excludes setup, private fixture queries, role switching, Discord, network latency, audio and rendering. Actions within each series were sequential. The separate native lock tests cover overlap.

| Competitors | Races per run | Total races | Recorded RPCs | Range of p95 across runs |
| --- | ---: | ---: | ---: | ---: |
| 2 | 20 | 60 | 2,628 | 17–39 ms |
| 4 | 20 | 60 | 3,462 | 22–38 ms |
| 6 | 5 | 15 | 1,056 | 18–36 ms |
| 16 | 5 | 15 | 2,076 | 18–37 ms |

150 sweeps, 900 questions, 9,222 timed calls and 690 participant events. No discrepancy in any wallet check. For four players, first-five to last-five p95 changed from 11 to 42 ms, 36 to 30 ms and 32 to 33 ms. The slowest single call took 391 ms. The increase did not repeat consistently. Record delays during real sessions before drawing conclusions about repeated-game performance. These measurements describe local conditions only.

### Reproduction commands

Use Node 22 at the repository root. Install with `npm ci`. The database tests use test roles, synthetic players and local databases only.

| Command | Purpose |
| --- | --- |
| `npm test` | Main suite, including `test:r5e`, the short R5e series and account response checks |
| `R5E_SOAK=1 npm run test:baseline` | Extended 20 / 20 / 5 / 5 race sequence in PGlite, plus a four-player Climb. Runtime differs from the native measurements. |
| `npm run test:solo-cron` | Docker PostgreSQL with scheduled jobs, lock contention and purchase races |
| `npm run test:edge` | Authentication, membership and privacy with stubbed network calls |
| `npm run test:lobby` and `node scripts/voice/check-layout.mjs` | Browser layouts, interruptions and local playback |
| `npm run test:r5e` | Run 16 tests covering the four original diagnostics, seven eligibility cases and five independent-client scenarios for 2, 4, 6 and 16 players. Use R5E_NATIVE=1 with local PostgreSQL to check concurrent transactions separately. |
| `node --test --test-name-pattern=QA03 scripts/r5e-diagnostics.mjs` | Run a single diagnostic. Substitute the corresponding ID. |

Run the [integration comparison](integration.md#automated-checks) against the exact main revision. Recheck both lobby games after any fix touching shared party routing, stage rendering or account state. Do not edit historical migrations.
