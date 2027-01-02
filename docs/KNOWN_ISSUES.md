# Trivia Rush known issues

## Party cross-play

The test client simulates the Discord SDK. Verify native mobile and desktop code entry, clipboard fallback, simultaneous rematch votes, server return and the separate browser player on real devices. The daily group limit does not detect one person controlling several active accounts or cycling through different groups.

## Champion battles

[Champion release checks](champions.md) need a real Activity and a second signed-in device. The client discovers new pairs when Collection reopens after a private import. Refresh Solo after an operator changes availability. If the optional lookup fails, use Collection. Disabling a rule blocks play but can leave its card visible. After approved activation, check older clients refresh, switching variants preserves the remaining time under network delay and the equipped portrait appears on another player’s profile view.

## Website Discord sign-in

A separate browser can open for installed-app consent. Use the private return code only in the original waiting game. If the original window has lost its temporary state, restart from Account. Check real Discord consent and iOS home-screen return separately. [Test plan](web-discord.md).

## R7F · Verification

The [local exercise](r7f.md) measures Party requests and lock contention with simulated players. It cannot establish hosted capacity. Keep the 16-player ceiling. Real Discord sound, device switching and phone keyboards remain separate checks.

## R7E · Playtesting

Verify that returning players recognise the lobby level as global and can find their next category title. Observe voluntary banking and continuation choices over three evenings with existing rates. Record the step, checkpoint, lifelines, group size and reasons for decisions without player identifiers. Separate terminal misses from protected retries and earlier games from sessions with earnings enabled. A simulated payout comparison cannot establish how players choose. Keep bonus activation and any economy change separate.

## R7D · Editorial follow-up

The bank scan is automated. Remaining review flags need individual editorial decisions. Recheck direct evidence before signing off a card. The multi-room tests use a disposable database and simulated clients. Measure real server contention separately before changing capacity.

## R7C · Device checks

`npm run test:r7c` covers delayed duel responses, final review, membership and access, rematches, voting and a simulated phone keyboard. The shared stage uses the visible viewport. Verify real Discord keyboard resizing, safe areas, source links and a two-account reconnect on iOS and Android separately. Expanding a question does not pause the 30-second result screen.

## [R7A recovery](r7a.md) · 30 December 2026

Unsignalled clients can play Rush and The Climb. They need to reopen on the current build for Give or Take. The server timer continues while a screen is unavailable. Verify real Discord cache refresh, reconnect and background recovery on desktop, iPhone and Android.

## Dailies · 30 December 2026

If Discord cannot report participants, open the normal personal default and keep Party available manually. A missing or slow calendar read leaves the startup screen on Solo. Verify physical devices and a real two-player Activity separately from simulated launches.

Dailies needs current Discord membership for Server scores. The first schedule ends on 28 January 2027 UTC. Empty days show as unavailable. Release checks include simulated sessions. Physical phone and cross-device sign-in checks remain outstanding.

The first eligible practice date is 30 December 2026, available from 31 December at 00:00 UTC once the change is deployed. Verify the header in a real Discord Activity and test leaving and resuming practice across devices.

## Private parties · Phase 1 · 29 December 2026

Check a real Discord Activity alongside a private game on Safari and an installed web app. Test locking the phone, backgrounding, a second device and switching accounts. A party code stays valid until the room expires. Create a fresh room if the code has been passed on.

[Project overview](PROJECT_OVERVIEW.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)

**Updated 31 December 2026.** The B and N labels refer to the independent reviews. The second review covered [#69](https://github.com/Cambo2k20/TriviaRush/pull/69). The evidence below comes from the repository. Live Discord checks are listed separately.

## R6 · 27 December 2026

The R6 automated release checks use simulated Discord sessions. Verify real invitations, voice-channel reconnects, small Activity windows and the first post-upgrade purchase in Discord. Reopen an older Activity to load the three-mode client.

## Current limitations

Local Chrome playback completed all 16 corrected cards at normal speed. The longest took about 10.1 seconds. Allow for extra loading time on slow connections. The 22 replacement recordings cover 16 prompts and six choices.

Test account changes with two accounts on the same device. Repeat the Discord checks below after layout changes.

| ID | What a player encounters | Where to look and how to check a fix |
| --- | --- | --- |
| B28, N7 | Public links now use the [game domain](PROJECT_OVERVIEW.md#public-links). The hosted recovery destination also depends on Supabase Auth settings. | Check a copied duel link in Discord, open a legacy invitation on the web and verify that an authorised reset returns to the password form. |
| N8 | The original choice order for 13 Solo answers from 17 July could not be verified. Older answers can have missing or late snapshots. | The [migration](../supabase/migrations/20261218204918_phase_7a_review_integrity.sql) and [review tests](../scripts/gameplay-test.mjs) cover four recovered Duel cards, unavailable choices, passes and later bank edits. Recorded grades and points remain authoritative. Matching an old grade alone cannot identify which wrong choice a player picked. |

## Reliability review · R5e

The release includes fixes for [QA01–QA04](qa-r5e.md). Multiplayer tests used simulated players. Further [group sessions](r5e-playtest.md) can inform a separate decision on daily goal payments. Keep payments disabled.

**Small screens.** The first-frame Account overlap, question strip shift and Play Again movement are covered by browser regressions. Real phone layouts and calls still need observation.

## Gameplay trade-offs

These are current rules. Changing them would affect how friends compare scores or experience difficulty.

- **B11 · Pass.** Passing in Solo scores zero and resets the streak. Guessing still has a chance of scoring. A limited number of streak-preserving passes is a [proposal](ROADMAP.md).
- **B12 and N4 · Timing.** Server timings include network delay. The Party Rush fastest bonus uses exact recorded milliseconds. Compare two clients with different simulated latency before changing the tie rule.
- **B23 · Duel rankings.** Wins sort first. A frequent player can outrank someone with a better win rate. Check small and large samples before changing the order.
- **N9 · Difficulty.** Daily packs can still contain several hard questions. Party Rush now deals easy, medium and hard in sequence. See the [review findings](QUESTION_STANDARDS.md#editorial-review-queue) for repeated facts.

## Verify in Discord

Initial mobile playtest feedback was positive. For device-specific coverage, check the [M0 to M4 mobile layouts](MOBILE_FRAME.md#checks-on-phones) on iPhone and Android. Try voting in a four-player party, returning to Solo, changing category and starting a round. Confirm that the Activity controls clear the game header in both orientations and the keyboard leaves the focused action reachable. On a small phone, try the last answer, Bank and all three lifelines, then vote for a rematch while rewards load. Browser fixtures can reproduce covered controls but cannot measure Discord’s native overlays.

Verify [R5](achievements.md#playtest) with two and four friends in Discord. On the smallest phone, reveal a title and a goal together. Try Play again before expanding the details. Reconnect, change accounts and confirm progress stays private. Check that the equipped title replaces the old one on other devices. Verify the preview leaves existing coin amounts intact.

On physical phones and native Discord, test opening and dismissing a player card during a Party lobby, a host starting a game with the card open, picture-in-picture, account switching and returning to a scrolled ranking. Confirm the normal Challenge setup opens with the selected opponent, and changing profile visibility on one device updates the next read on another.

Test [Collection](GAME_DESIGN.md#shop-and-collection) on physical phones and in a real Discord call. Check My Look, Discover and purchase confirmation with a long name and larger text. The server Daily reset hint uses a completed challenge observed in this session. After a reload, the challenge itself confirms eligibility. Open Collection in the Party lobby on one device, then start the match from another seat. Check the first question and Play again remain reachable. With spending approved, use 205 earned coins to buy Mint from two tabs. Confirm one debit, 5 left and one owned item after reconnect. Equip it, switch accounts and return. Check the default, all four styles and a long title in a crowded lobby. Verify that neither the balance nor the collection appears in copied results.

Check [R3 mastery](GAME_DESIGN.md#category-mastery) on two devices in a real Activity. Equip an earlier title, check the lobby and weekly standings, then remove it. Verify the title disappears for a blocked player. Suggest the right answer in The Climb while the captain chooses a wrong one. Use Second Chance, reconnect and check that each player sees only their own first decision credited once. Check the rematch button with a long title in picture-in-picture.

Check the R2 payouts with earnings enabled. On desktop and mobile, finish a two-player Rush and a four-player Climb, including a disconnect and a spectator. Compare the bank preview, each participant’s receipt and the Account wallet. Copy a result and confirm the share text omits rewards. Check the smallest landscape layout and picture-in-picture before starting a rematch. Automated coverage is recorded in [wallet checks](wallet.md#r2-rollout).

The first match mix distracted players while answering. Check the game show music in a two-person Party Rush and a four-person Climb on desktop and mobile with voice chat active. Listen through a long final choice, a quiet thinking gap and a full countdown. Check early locks, checkpoint transitions and the summit theme. Confirm urgent ticks skip narration and the captain can hear suggestions. Open Sound, change one player's levels, background the Activity, reconnect and confirm the other players hear no change.

Check both Dailies in Discord on desktop and mobile with the [Daily voice release checks](daily-hub-foundation.md#voice-and-feedback). Confirm the proxy serves audio promptly, the speaker controls are reachable above the keyboard, and music resumes when leaving practice. A local run cannot establish the autoplay rules or sound mix inside a real call.

Check Leda in a real voice channel on mobile and desktop. Enable narration for one player only, join late, reconnect, mute and use a Climb swap. Listen for unexpected replays, noisy microphones and interruptions to the call. Browser automation cannot reproduce Discord’s audio routing.

One player reported a card read by the browser voice. The original incident has no confirmed cause. On 26 December, all 6,728 pre-correction clips decoded locally. Two slow clips at the halfway check and a brief pause during decoding each reproduced avoidable fallback in Chromium. The [player tests](../scripts/voice/player.test.mjs) cover recovery within 2.4 seconds. Missing recordings or sustained interruptions can still trigger whole-card browser speech.

Check [Leda recovery](solo-voice-playtest.md#in-the-game) on a slow connection. Return from the background both during the same question and after a new question arrives. Only the new one should start on a fresh party update. If the indicator turns gold, note the mode, connection conditions and whether Replay restores Leda.

| Check | Expected result |
| --- | --- |
| Start alone in each mode | Complete nine Rush questions, bank a Climb prize and check My solo stats. A friend joining late can watch, then play after Back to lobby. Check that the server standings stay unchanged. |
| Finish a 2–0 race with four people and play again | Third and fourth players pick next. Withdraw and vote again, check a late spectator stays out, then compare the standings on both devices. |
| Try Leda at 1.2× and replay a prompt | A question-only reading omits the choices. Answering stops replay. The countdown and another player's settings stay unchanged. |
| Stay in a party across an hour and continue into another game | Renewal runs in the background. A failure leaves the current question clock intact. If consent is needed, the player can choose Verify. |
| Use two players with different sharing settings | Shared avatars load where available. Private players retain their game identity. A failed image falls back to initials. |
| Show the nickname prompt at 1024 × 576 (N11) | Title, input, hint and actions remain distinct. Confirm this with a rendered view. |
| Finish a game with six players in landscape and portrait | The roster and last award are reachable. The captain can see the current step, prize and remaining lifelines on a phone. |

Record platform, viewport, number of players, phase, expected and actual behaviour, and a redacted screenshot for any failure. Keep tokens, private IDs and other players' personal details out of reports.

## Reassessed after the second review

| ID | Current status and evidence |
| --- | --- |
| B18 | [Private pages](../scripts/duel-admission-test.mjs) and [account-switch tests](../social-page-integration-smoke-test.mjs) cover 37 completed matches, equal finish times, cancellation, forfeits and filter changes. |
| B25 | [Recovery tests](../discord-recovery-smoke-test.mjs) confirm players can retry loading questions and rankings without seeing migration instructions. |
| B16, B17 | The [lobby roster](../party-social.js) supports requests and challenges. Only accepted friends receive status based on active tabs and games. [Regression tests](../scripts/party-series-social-test.mjs) cover blocks, similar aliases, stale activity and multiple tabs. |
| N1, N5 | [Party reliability](../supabase/migrations/20261218093242_party_reliability.sql) uses connected competitors for the counter and early reveal. Explicit Leave is immediate. A silent drop can still take 16 seconds to detect. See [party tests](../scripts/party-rush-test.mjs). |
| N2, B21 | The hour-long check remains. [Silent renewal](../server-membership.js) and limited grace for existing games address interruptions. See [access rules](DECISIONS.md). |
| N3 | Visible party cards now contribute to private per-server question history. Participants can review completed games through [private party history](../supabase/migrations/20261218095611_party_history.sql). Earlier games have no backfill. |
| B14 | A verified interrupted registration can be recovered when the account carries the matching admin-created marker. [Sign-up tests](../tests/discord-signup.test.ts) cover this guard. Older unmarked accounts need separate investigation. |
| B26, N10 | [Responsive fixes](../discord-responsive.css) and [lifeline styles](../party-rush.css) shipped in [#71](https://github.com/Cambo2k20/TriviaRush/pull/71). Repeat the [viewport checks](DESIGN_SYSTEM.md) after layout changes. |
| N6, N12 | The shared lobby is for Discord servers. The first player can start any of the three games alone, invite someone or choose Other modes. The web and installed app offer private parties by code. |

## Test coverage to watch

[CI](../.github/workflows/verify.yml) runs the game, database, Edge Function and headless Chrome checks with read-only repository access. [Lobby checks](../scripts/party-lobby-layout-test.mjs) cover a pending invitation, six players at 1024 × 576, compact actions and results. Discord and API responses are simulated. Confirm access and wrapping in a real Activity before judging the live experience.
