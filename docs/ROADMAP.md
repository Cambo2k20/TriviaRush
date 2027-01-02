# Trivia Rush roadmap

## Champions · four new pairs pending integration

Pangaea and Medusa are live with Caldera and Marble Oracle. Review the four new private banks and verify their [staged activation](champions.md#four-champion-expansion) on a second device and in Discord.

## [Website Discord sign-in](web-discord.md) · 31 December 2026

IDEA-001 covers returning players, first-time creation and explicit linking in the standalone game and installed app. Verify a real consent round trip on iPhone and Android separately from the simulated browser checks.

## [R7A recovery](r7a.md) · 30 December 2026

[R7A](https://github.com/Cambo2k20/TriviaRush/pull/131) shipped with Solo recovery and Party settlement. [R7B](https://github.com/Cambo2k20/TriviaRush/pull/134) covered rewards and audio, [R7C](https://github.com/Cambo2k20/TriviaRush/pull/135) covered duels and estimates, [R7D](https://github.com/Cambo2k20/TriviaRush/pull/137) covered question quality and [R7E](https://github.com/Cambo2k20/TriviaRush/pull/138) clarified progression. The [Sport correction](https://github.com/Cambo2k20/TriviaRush/pull/132) shipped separately.

## R7F · Verification · 31 December 2026

See [release evidence and remaining device checks](r7f.md). Track changes in the [main backlog](https://github.com/Cambo2k20/TriviaRush/issues/126). The Climb banking study needs three evenings of voluntary choices. Keep the current reward rates and room limits while gathering evidence.

## Private parties · Phase 1 · 29 December 2026

Cross-play adds manual code entry inside Discord and competitive Global and Friends boards. Check the participation and rematch thresholds with real groups.

Phase 1 adds standalone private rooms with manual code entry. Website account linking followed on 31 December. A universal Home, shared invite links and joining an existing Discord Activity from the browser remain proposals.

[Project overview](PROJECT_OVERVIEW.md) · [Known issues](KNOWN_ISSUES.md) · [Release history](CHANGELOG.md)

**Last reviewed 31 December 2026.** The [core bank](QUESTION_STANDARDS.md#question-bank) has 2,100 cards across 16 categories, including 42 hard questions per category. The numbered Phase 7A and the R7A recovery release are separate milestones.

## R6 · 27 December 2026

R6 includes the three-mode lobby, solo and party estimates, character goals, earned portraits and cosmetic sets. Follow up with real Discord device testing and review how often facts repeat for regular groups.

## Rush Coins, the shop and titles

The rewards roadmap uses R1 to R6 to distinguish it from the earlier numbered releases. Keep activation separate from deployment. See [R2 rollout](wallet.md#r2-rollout).

| Phase | Scope | Status |
| --- | --- | --- |
| R1a | [Private wallet, ledger and rules](wallet.md) | [Delivered](https://github.com/Cambo2k20/TriviaRush/pull/98) |
| R1b | [Completion tracking, retry and private Account view](wallet.md#r1b--completion-and-recovery) | [Delivered](https://github.com/Cambo2k20/TriviaRush/pull/99) |
| R2a | [Finish, accuracy, first-win and Daily payments](GAME_DESIGN.md#rush-coins) with private receipts | [Delivered](https://github.com/Cambo2k20/TriviaRush/pull/101), earnings live for new games |
| R2b | [The Climb](GAME_DESIGN.md#the-climb) banking, checkpoints and summit rewards for each eligible player | [Delivered](https://github.com/Cambo2k20/TriviaRush/pull/101), earnings live for new games |
| R3 | [Category XP in Discord games and 80 mastery titles](GAME_DESIGN.md#category-mastery) | [Delivered](https://github.com/Cambo2k20/TriviaRush/pull/103) · [Discord checks](KNOWN_ISSUES.md#verify-in-discord) |
| R4 | [Shop and collection with 12 permanent cosmetics](GAME_DESIGN.md#shop-and-collection) | [Delivered](https://github.com/Cambo2k20/TriviaRush/pull/104) with [spending enabled](wallet.md#r4-rollout) |
| R5a–d | [20 achievement titles and three rotating goals](achievements.md) | [Preview release](https://github.com/Cambo2k20/TriviaRush/pull/109). Tracking enabled. Goal payments off. |
| R5e | [Party reliability](qa-r5e.md), mobile fixes and 16 voiced corrections | Private Discord launch confirmed. Group games simulated. [Play with friends](r5e-playtest.md) before deciding on bonus payments. |
| R6 | Give or Take, earned portraits and matching cosmetic sets | [Delivered](https://github.com/Cambo2k20/TriviaRush/pull/122) |
| Unscheduled | Sponsored trophies and optional reputation messages | Proposed |

Initial playtest feedback was positive on 26 December. The R5e trial covers the new goals separately. Keep all scoring rules and all three Climb lifelines independent of a player's wallet.

## Delivered

| Milestone | What players can do | Evidence |
| --- | --- | --- |
| Foundation | Play Solo and duels, earn XP, manage friends, control Discord identity sharing and enter a server daily | [Earlier releases](CHANGELOG.md) |
| Phase 1 · Recovery | Resume a round, leave a duel deliberately and keep a score-based result after a disconnect | [#65](https://github.com/Cambo2k20/TriviaRush/pull/65) |
| Phase 2 · Round feedback | Review misses, play timed dailies and get shuffled choices and less predictable questions | [#66](https://github.com/Cambo2k20/TriviaRush/pull/66) and [#67](https://github.com/Cambo2k20/TriviaRush/pull/67) |
| Phases 3A and 3B · Shared lobby and Party Rush | Join a Discord Activity together, watch, pick categories and race to answer | [#68](https://github.com/Cambo2k20/TriviaRush/pull/68) |
| Phase 3C · The Climb | Vote for co-op, rotate captains and use three shared lifelines | [#69](https://github.com/Cambo2k20/TriviaRush/pull/69) and [#70](https://github.com/Cambo2k20/TriviaRush/pull/70) |
| Phase 4 · Party reliability | Continue through brief membership interruptions, leave or reconnect clearly and see fewer repeat cards | [#71](https://github.com/Cambo2k20/TriviaRush/pull/71) |
| Phase 5A · Private party history | Revisit completed games you played on the current server, including awards and Climb outcomes | [#72](https://github.com/Cambo2k20/TriviaRush/pull/72) |
| Phase 5B · Server standings | See weekly wins, server records and the last winner, plus personal stats and a private history summary | [#74](https://github.com/Cambo2k20/TriviaRush/pull/74) |
| Phase 5C · Private rivalries and awards | Compare scores with each Party Rush opponent and revisit all seven awards | [#75](https://github.com/Cambo2k20/TriviaRush/pull/75) |
| Best-of-three Party Rush and lobby social controls | Take turns choosing categories, add friends, challenge players and see friend status | [#76](https://github.com/Cambo2k20/TriviaRush/pull/76) |
| Phase 6 · Gameplay balance and polish | Play escalating rounds, compare weekly results and best rounds, copy party summaries, page through lifetime duels and retry failed loads | [#78](https://github.com/Cambo2k20/TriviaRush/pull/78) |
| Mythology expansion | Play 25 more Mythology questions across three difficulty levels | [#77](https://github.com/Cambo2k20/TriviaRush/pull/77) |
| Geography expansion and question refresh | Play 25 more Geography cards and five new questions in place of repeated facts | [#79](https://github.com/Cambo2k20/TriviaRush/pull/79) |
| Phase 7A · Reliability and polish | See clear historical reviews, use compact lobby actions and understand results when the points leader loses | [#80](https://github.com/Cambo2k20/TriviaRush/pull/80) |
| Leda and match audio | Hear the question and choices, adjust the music and mute individual channels | [#81](https://github.com/Cambo2k20/TriviaRush/pull/81) and [#83](https://github.com/Cambo2k20/TriviaRush/pull/83) |
| Family Guy | Play 120 new questions with Leda, including 40 hard cards | [Questions and review](QUESTION_STANDARDS.md#family-guy) |
| Star Wars | Choose a fifteenth category with 100 questions and optional narration for each prompt and choice | [#82](https://github.com/Cambo2k20/TriviaRush/pull/82) · [Practice sets](QUESTION_STANDARDS.md#star-wars-playtest) |
| Quieter match audio | Hear softer cues and steady music as the timer runs down, with no countdown ticks over Leda’s choices | [#84](https://github.com/Cambo2k20/TriviaRush/pull/84) |
| Phase 7B · Rematches and narration | Carry category picks across races, replay either party mode by consent, see session standings and choose Leda’s reading, speed and replay | [#85](https://github.com/Cambo2k20/TriviaRush/pull/85) · [Rematch tests](../scripts/party-rematch-test.mjs) |
| Single-player Discord lobby | Play Party Rush or The Climb alone and track private stats in each server | [#88](https://github.com/Cambo2k20/TriviaRush/pull/88) · [Solo lobby tests](../scripts/party-solo-test.mjs) |
| Mobile redesign · M0 to M3 | Reach Start above the bottom bar, see four players in the lobby and play Solo for a category best | [Frame](https://github.com/Cambo2k20/TriviaRush/pull/105) · [Lobby](https://github.com/Cambo2k20/TriviaRush/pull/106) · [Solo](https://github.com/Cambo2k20/TriviaRush/pull/107) |

Phase numbers have been reused. The second independent assessment called its social proposals “Phase 4”. The historical `phase-5-*` guides cover earlier progression and challenge work. Use the milestone **name** and linked change when comparing plans.

## Next mobile checks

- Verify the [frame, party lobby and Solo home](MOBILE_FRAME.md#checks-on-phones) in Discord on iPhone and Android. Browser checks cover simulated insets and test accounts.
- **[M4 · Play and results](MOBILE_FRAME.md#m4--play-and-results)** has browser coverage. Check long questions, captain controls and the order of rematch and reward details on the two phones before signing off.
- **M5 · Discord playtest and rollout** received positive initial feedback. Record the devices and scenarios covered on the next pass.

## What party history covers

[Party history](../supabase/migrations/20261218095611_party_history.sql) lets participants look back at their own games. A player can answer “Who won our last game?” and “How high did we climb?” from the lobby. The private question record, `party_seen`, cannot reconstruct results from before this change.

The [server standings](GAME_DESIGN.md#server-standings) cover new results across rooms in the same server. Only verified members can read them. Earlier games still contribute to the participant's own private totals. See [D09](DECISIONS.md#d09--share-new-server-standings-under-game-aliases).

The [private collection](GAME_DESIGN.md#rivalries-and-awards) compares only players who finished a Party Rush together, including any recorded departures. The Climb stays separate.

## Implemented · British English voice

[Leda](solo-voice-playtest.md) uses 7,023 distinct recordings for the 2,100 questions and their choices. The ten preview readings take 59.7 seconds before feedback. Preserve early interruption and the 60-second Solo timer. Follow up with desktop and mobile Discord sessions to check voice balance during calls, mute, reconnects, poor connections and fallback.

## Match audio follow-up

The original tracks distracted players during questions. Test the quieter arrangement alongside Leda and friends in a real Discord call. Listen for the transition into thinking time and the final ticks before considering further music. See [Discord checks](KNOWN_ISSUES.md#verify-in-discord).

## Other candidates

These are planning estimates for a small friend group. They are open to revision after playtesting.

| Candidate | Player benefit | Relative effort | What comes first |
| --- | --- | --- | --- |
| Beaten-score alerts | Let a player know when a record changes | Medium | Agree on opt-in alert limits |
| Fairer Pass, shared fastest bonus or double points in the final round | Test tactical choices and comebacks | Small per experiment | Trial one change at a time against [current rules](GAME_DESIGN.md) |
| Server packs or Daily Climb | Add variety after repeated games | Larger | Prototype one format and review content quality, fairness and moderation needs |

## Before choosing the next release

- Play a two-person race and a four-person Climb in Discord. Record any interruptions, repeated prompts or confusing controls.
- Check the [open issues](KNOWN_ISSUES.md) against the latest code. Prioritise incorrect results or blocked access over new features.
- Give the selected milestone a name, a short scope and observable completion checks. Move it to **Delivered** after verifying the release.

### IDEA-002 — shared progression and customisation

[The shared header, wallet and identity](https://github.com/Cambo2k20/TriviaRush/pull/127) shipped on 30 December. Verify the layout on physical devices. Standalone Discord sign-in remains a separate proposal.

### Dailies · 30 December 2026

Verify the Dailies default on a fresh solo launch and the Party default with two connected Discord players. Check UTC rollover while viewing another mode.

The [Dailies page](daily-hub-foundation.md) has a 30-day schedule from 30 December 2026 through 28 January 2027 UTC. Prepare and review the next packs before 29 January. Unscheduled challenges show as unavailable.

Check the calendar across a UTC reset on Discord. A past date must open practice without changing ranked progress. A new day must open only the new ranked challenges.
