# Mobile layout · M0 to M4

The supplied iPhone views showed the game logo behind Discord’s controls, a zero notification count and a roster starting below the party controls. The first two belong to M1. Moving the roster is M2.

## M0 · Baseline

The baseline was repeated on [R4](https://github.com/Cambo2k20/TriviaRush/pull/104) at `4bd897c` after the shop merged. These measurements are from local Chromium with synthetic accounts at normal text size, no insets and no initial scroll. All distances are CSS pixels from the top of the viewport. The button centre was tapped at its screen coordinates before any scrolling.

| Viewport | Start before | Dock top before | Tap before | Start after | Dock top after | Tap after |
| --- | --- | --- | --- | --- | --- | --- |
| 320 × 640 | 585–633 | 571 | Bottom bar | 387–435 | 579 | Start |
| 390 × 704 | 526–574 | 635 | Start | 431–479 | 643 | Start |
| 390 × 844 | 526–574 | 775 | Start | 431–479 | 783 | Start |

In four-player lobbies at those sizes, zero, zero and two complete player rows respectively fit before scrolling. Start was reachable on all three. Invite required scrolling. Repeat after changes to the shop, titles or roster. Keep the same groups of 1, 2, 4, 6 and 16 fictional players.

## M1 · Reproduce

Run `npm run test:lobby` for the party, mastery, mobile and shop browser checks. For local screenshots, run `node scripts/mobile-frame-test.mjs --capture` with Chrome installed. The test builds the allowlisted site, uses local fixtures and writes the images to ignored `artifacts/mobile-frame/`. It calls no live service. Use normal and enlarged text, signed-in and guest fixtures, and both sides of the 700, 710 and 760 px layout changes.

- On a fresh load with reduced motion, check the dock as soon as Start is enabled and the dock is mounted. At 320 × 640 with no insets the scroll area should end at the dock, 579 px from the top. Its previous 640 px minimum let the footer intercept the centre and both left samples on Account, plus Home, Rankings and signed-in Alerts.
- The [frame test](../scripts/mobile-frame-test.mjs) resolves the initial layout before the controls move, then records five hit points per visible dock button before the next paint. It taps the original Account coordinates on separate loads. Repeat with 125% text, simulated insets and short landscape. Keep this check independent of font loading, frame waits and automatic scrolling.
- Verify the centre and four inset corners of Start before scrolling. A locator click can scroll a hidden target into view. Check the actual tap as well as the hit area.
- At 125% text, simulate 48 px above and 34 px below. The smallest screen leaves 10 px between Start and the dock. Those insets are test inputs only. Never hard-code a device or Discord header height.
- Check the last category, the Rankings footer, a 16-seat lobby and Invite. Focus must clear the sticky header and bottom bar. Test zero, one and 100 alerts, including the 99+ cap. Make sure the hidden count takes no space.
- Rotate to a short landscape viewport with unequal side insets, then back. Open Sound from Home and the party. Verify Leda, Lounge and return focus. Check the shop exit remains reachable. The dock yields to active play and picture-in-picture keeps the expand prompt.

## M2 · Shared party lobby

The [lobby checks](../scripts/mobile-lobby-checks.mjs) run with `npm run test:lobby`. To save screenshots, set `MOBILE_LOBBY_SHOTS` to a directory outside the checkout. The fixture uses fictional players, a simulated Discord invite command and a read-only shop with a sample wallet.

| Viewport | Complete seats on M1 | Complete seats on M2 | M2 before scrolling |
| --- | ---: | ---: | --- |
| 320 × 640 | 0 | 4 | Both modes, count, Invite and Start or waiting message |
| 390 × 704 | 0 | 4 | Same, with four short aliases |
| 390 × 844 | 2 | 4 | Same, with four short aliases |

The comparison uses four players at normal text size, no insets and no initial scroll. Repeat M2 with 125% text and simulated 48 px and 34 px insets. Also check the host picking first, tied votes, switching host, six seats, the last action in a full party, a spectator joining a full room, a pending friend request, a duel invite and expiry while viewing player details.

## M3 · Solo home and mode switching

Run `node scripts/mobile-frame-test.mjs --capture` to save the local screenshots. The [Solo checks](../scripts/mobile-solo-checks.mjs) intercept the Activity origin, simulate Discord and use fictional scores. They exercise the built page, the initial party, reopening the same room, Duels, Daily, category selection and starting while stats are slow. They also check late responses after a topic or account change.

The table shows the gap in CSS pixels between the bottom of Start and the top of the dock **before scrolling**. The last column combines 125% text with 48 px above and 34 px below. All runs used the same returning player.

| Viewport | Current at 100% | Current with larger text and insets |
| --- | ---: | ---: |
| 320 × 640 | 178 | 42 |
| 390 × 704 | 183 | 60 |
| 390 × 844 | 303 | 180 |

Start must clear the dock without scrolling. Check both switches at the centre and two opposite corners. On short phones and in landscape, scroll past Start if needed to reach the switches. Confirm that Solo has no server daily shortcut and that Dailies still opens from the mode bar in eligible sessions.

## M4 · Play and results

Run `node scripts/mobile-play-test.mjs` or `npm run test:lobby`. Set `MOBILE_PLAY_SHOTS=artifacts/mobile-frame/play` to capture the fictional screens. The [play test](../scripts/mobile-play-test.mjs) runs the actual Party and Daily controllers against local responses. It sets up Solo and duel cards directly in the built page. The [frame test](../scripts/mobile-frame-test.mjs) also starts a Solo round through the app.

Use 48 px above and 34 px below as simulated Discord insets. At 320 × 640, 390 × 704 and 390 × 844, check the prompt, clock and all three answers with the same Geography question. Hit-test the controls before scrolling. With larger text, long answers or a short landscape frame, scroll to the last action and check the timer again.

**First layout of the timed strip.** At 100% text, the play test alternates The Climb and Party Rush ten times in the same dialog for each motion preference. It covers 390 × 704 and 320 × 640 with 48/34 px insets and 844 × 390 with 0/20 px insets. The fixture measures the joining stage before returning the synthetic response. A mutation observer records each new question strip before fonts or a later frame can mask a shift. Both edges must match the stage exactly, with zero horizontal overflow in the stage and dialog. The top of each strip must match its settled position.

Apply the mobile stage and header padding immediately. Even the short reduced-motion transition can carry 15 px of Climb padding into a Rush strip with −17 px margins. On short screens, the header can also keep 6 px above and below instead of 5 px, shifting the Climb strip down 2 px. Keep button transitions, the sticky clock and vertical scrolling. Verify that the captain can reach the last lifeline, open it and cancel back to the same control.

| Scenario | Expected behaviour |
| --- | --- |
| Party Rush | Two immediate choices submit one answer. The next read keeps it locked until the server reveals the answer. |
| The Climb | Suggestions can change without moving buttons. Only the captain can lock, bank or confirm a lifeline. Cancelling returns focus to the original control. |
| Results | A pending, missing or zero receipt leaves the vote in place. Keep the ready count, withdrawal and host controls visible. Keep details private when copying. |
| Solo and duels | Keep save status and retry available. Place the original replay buttons above private details and restore the desktop order when the window grows. |

## Checks on phones

**26 December 2026.** The initial playtest received positive feedback. Device models, orientations and individual scenarios were not recorded. M0 to M4 have browser coverage with simulated insets. Verify the deployed Activity on iOS and Android using the checks below. Use test accounts and redact identifiers, balances and names.

| Scenario | Record and verify |
| --- | --- |
| First tap | With reduced motion enabled, open a fresh guest session on a small phone. Tap Account immediately at the centre, then near each left corner on separate loads. Confirm Account opens every time. Try Home, Rankings and signed-in Alerts, then scroll to the footer and open How to play. |
| Solo home | From Other modes, pick a long topic, start once and resume after a reconnect. Check both audio controls against Sound, then open Dailies. Open Duels from a link, then return to the same party. |
| Party lobby | Check both votes, four names and Start or the host's name on entry. Open a player's actions, change a vote from another seat, then start a game from the host. Confirm that details close and spectators cannot answer. |
| Timed play | Race with two players. Repeat with a late spectator and a reconnect. In a four-player Climb, change suggestions, rotate captains, try all three lifelines, then bank. Check Leda plays once per card. |
| Results | Vote, withdraw, then rematch. Compare the copied result to the private receipt, check who can return the party to the lobby and switch accounts during a slow read. |
| Portrait, focused | Record usable width and height, reported insets and the bottom of Discord’s controls. Check the game header starts below them, with no double gap. Tap Start before scrolling. |
| Landscape and back | Repeat the measurements after rotation. Check both side insets, Sound, the roster, Other modes and the last scrollable control. |
| Keyboard open and closed | Record visual height while the name field is focused. Reach Confirm and Cancel. Dismiss the keyboard and check that the dock returns without a gap. |
| Grid and picture-in-picture | Verify the compact view, expand prompt and return to the current screen. Check a running timer continues and that background controls stay locked. |

Compare the mobile branch with the latest rewards changes before release. If a control is covered or a private reward becomes visible to another player, hold the release. If already live, revert only the mobile change on current main. Preserve all reward data and settings.
