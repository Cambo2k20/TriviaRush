# R7F verification · 31 December 2026

[Main backlog](https://github.com/Cambo2k20/TriviaRush/issues/126) · [Integration board](https://github.com/Cambo2k20/TriviaRush/issues/110)

## Release record

| Area | Current position | Evidence |
| --- | --- | --- |
| Party | Party Rush, The Climb and Give or Take. One player or a group with up to 16 ready seats. The website and installed app use private room codes. | [R6](https://github.com/Cambo2k20/TriviaRush/pull/122), [private parties](https://github.com/Cambo2k20/TriviaRush/pull/123) |
| Navigation | Dailies, Solo, Party and Duels. Shared sessions, recovery and direct links take precedence over the personal daily default. | [Desktop](https://github.com/Cambo2k20/TriviaRush/pull/124), [launch](https://github.com/Cambo2k20/TriviaRush/pull/130) |
| Economy | Earnings and spending enabled for eligible players. Daily goal tracking on, bonus payments off. Global level and category mastery are separate. Shop closes in Discord picture-in-picture. | [Wallet](wallet.md), [R7E](https://github.com/Cambo2k20/TriviaRush/pull/138), [shop guard](../shop.js) |
| Questions | The repository contains 2,100 core questions across 16 categories and 7,023 distinct UK Leda lines. Check deployment evidence separately for hosted content. | [Expansion](https://github.com/Cambo2k20/TriviaRush/pull/139), [standards](QUESTION_STANDARDS.md#question-bank) |
| Proposals | Sponsored trophies, standalone Discord sign-in and changing the room limit have no approval in R7F. | [Roadmap](ROADMAP.md) |
| Physical tests | Earlier private Discord access was confirmed. Two simulated users exercise R7F. Real group play, phone checks and listening in a call remain open. | [Known issues](KNOWN_ISSUES.md#verify-in-discord) |

The earnings change described in [#102](https://github.com/Cambo2k20/TriviaRush/pull/102) is already recorded in the roadmap and changelog. Do not reapply the earlier combined candidate [#114](https://github.com/Cambo2k20/TriviaRush/pull/114) as a release. Compare any outstanding changes with [R5e](https://github.com/Cambo2k20/TriviaRush/pull/121) before separate review. Neither PR is a source of this change.

## Regression checks

Use Node 22, `npm ci` and Chrome or a Chromium executable specified by `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Run `npm run build:cloudflare` then `npm run test:r7f`. CI includes this exercise after the existing lobby tests.

- The [two-player check](../scripts/r7f/activity-test.mjs) runs the built client, including app.js, the Supabase library and the actual Party SQL. The browser intercepts Discord identity, application service requests and unrelated reads. The accounts, server and number cards are disposable fixtures. The test checks two five-question Give or Take games, reviews, result rows, rematch consent and when the client may receive answers. Only display deadlines are shortened.
- [Recovery](../scripts/r7a/browser-test.mjs) checks missing modules, failed renders, wake events and a manual retry. A failed renderer allows four attempts at 0, 1, 3 and 7 seconds before automatic retries stop. [Audio](../scripts/r7b-audio-test.mjs) checks the real Web Audio mixer in a muted browser. It cannot judge the balance of voices in a call.
- [Mobile layouts](../scripts/mobile-play-test.mjs) check a 10-coin Solo receipt and a 20-coin qualifying Duel win. [Settlement](../scripts/wallet-individual-rewards-test.mjs) checks actual ledger amounts and eligibility across both Duel formats. A Party first-win bonus does not apply to a Duel.

## Repeating the measurements

Run `npm run measure:party` for performance alone or `npm run report:reliability` for all 13 checks and a timestamped JSON report under `artifacts/`. Use a clean checkout. The benchmark requires local PostgreSQL binaries (tested with 18), including initdb, pg_ctl and psql. Put their directory on PATH or set `PG_BIN`. On Unix, run as an ordinary user. No hosted credentials, API calls or existing database are needed. The script starts and stops its own loopback cluster. It skips the scheduler migration covered separately by the cron job in CI.

Each seat uses its own persistent connection. Tests exercise Party Rush joins, 1,600 ms lobby reads, 1,100 ms question reads, 400 ms waiting reads, simultaneous answers, old step tokens and standings. They shorten non-interactive phases. Each trial covers three questions. Compare groups of 2, 4, 6 and 16, three concurrent four-seat rooms, six seats with 90 ms added each way and 15 six-seat rounds on reused connections.

- Request rates use elapsed time including deliberate pauses. Peak counts use one-second buckets from the start of each scenario. A scripted burst can exceed normal traffic.
- Median, 95th percentile and maximum cover the complete local request and response through psql. The separate local timings exclude injected delay. The first small room includes cold connections and query plans.
- Waits count PostgreSQL acquisitions logged after the 5 ms threshold. Multiple waits can affect one request. The highest wait and its frequency help distinguish room contention from added network delay.
- Memory samples sum the participating backends’ allocated memory contexts before play and after each round. They exclude shared buffers, browser memory and other operating system memory. Short samples cannot rule out long-term growth.
- An old tap must return the current question without answering it. Each seat must have exactly three recorded inputs. Unexpected database errors fail the run. Only a complete run produces performance data for the report.

Use comparable hardware, application revisions and workload settings when comparing runs. The measurements exclude hosted latency, the API gateway, real devices and background traffic. Keep the current limit. A larger rollout needs a separate decision and real group evidence.

## Follow-up

On desktop, iPhone and Android, check launch, input focus, rotation, mute, narration, a reconnect, a second game and the private receipt. Record actual observations separately. Continue [FIX-028](KNOWN_ISSUES.md#r7e--playtesting) with volunteers over three evenings at unchanged rates. No part of this suite switches on a reward, changes a production account or deploys a migration.
