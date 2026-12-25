# Mobile frame and party lobby · M0 to M2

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

## Checks on phones

**Pending on physical devices.** The attached iPhone screenshots provide visual evidence only. Capture the current Discord Activity on both iOS and Android before release. Record just the following measurements for each run. Use test accounts and redact identifiers, balances and names.

| Scenario | Record and verify |
| --- | --- |
| Party lobby | Check both votes, four names and Start or the host's name on entry. Open a player's actions, change a vote from another seat, then start a game from the host. Confirm that details close and spectators cannot answer. |
| Portrait, focused | Record usable width and height, reported insets and the bottom of Discord’s controls. Check the game header starts below them, with no double gap. Tap Start before scrolling. |
| Landscape and back | Repeat the measurements after rotation. Check both side insets, Sound, the roster, Other modes and the last scrollable control. |
| Keyboard open and closed | Record visual height while the name field is focused. Reach Confirm and Cancel. Dismiss the keyboard and check that the dock returns without a gap. |
| Grid and picture-in-picture | Verify the compact view, expand prompt and return to the current screen. Check a running timer continues and that background controls stay locked. |

Compare the mobile branch with the latest rewards changes before release. If a control is covered or a private reward becomes visible to another player, hold the release. If already live, revert only the mobile change on current main. Preserve all reward data and settings.
