# R5e · Three evenings with friends

[Goals and unlock rules](achievements.md) · [Scoring and earnings](GAME_DESIGN.md) · [Regression checks](qa-r5e.md)

**Status · Awaiting real Discord sessions.** Use an isolated Discord test Activity connected to a disposable backend. Confirm the build, test server and preview label before starting. Use only test profiles and test balances. Leave bonus payments off. Record player codes A–D consistently across evenings, with E and F for optional extra seats. Keep the completed log private.

Confirm that the test backend has the [lobby eligibility migration](../supabase/migrations/20261226041000_party_lobby_eligibility.sql). On a small phone, try the guest Account button before signing in. Record any part of the button that does not respond.

## Every evening

- [ ] Record build SHA, UTC date, device, orientation, Activity window, player count, connection type and start time. Note if midnight UTC falls during the session.
- [ ] Check Account → Titles & goals. Record the actual goal set and any already-completed slots. Start a new daily record when the board changes date. Confirm the preview pays zero.
- [ ] Record opening balance privately. At each result capture the receipt, new goal completions, title, any bank decision and what happens next. Leave pending amounts blank until confirmed. Mark watching, leaving and reconnection separately.
- [ ] Let the first opportunity to replay happen without a prompt. Record a spontaneous Play again separately from a scripted test. A vote only counts as a started rematch once a fresh game begins.
- [ ] Aim for five completed games per regular player per evening. Include zero-coin finishes. Exclude watches, abandoned games and duplicates. Keep incomplete samples visible. Never force an extra game to fill the sheet.
- [ ] Ask each player privately at the end. “What would make you start another game?” “Was anything hard to reach or understand?” “Did a goal change a bank decision or encourage delaying the game?” Record enjoyment from 1 to 5, willingness to return, minutes played and a short quote.

## Evening 1 · Two friends, desktop and small phone

- [ ] Open the same Activity, verify one room and identify the host. Play a normal race, then try rapid double taps and simultaneous answers. The first tap locks. Before reveal, a rival sees only who has locked.
- [ ] Try a two-round sweep and a three-round decider. Compare the session table with the actual six or nine questions. Check the next picker. Cancel a vote, let the other player vote, then both choose Play again.
- [ ] Unlock a title and check goal progress. Try Play again before Equip title. Check both after cancelling. Record [QA03](qa-r5e.md#qa03) if the button stops responding. Verify the title is still available in Account.
- [ ] Play one solo run. Bring in a late watcher, then return to the lobby. Check that solo results do not change multiplayer standings.

## Evening 2 · Four friends, team decisions and recovery

- [ ] Let the captain drop offline for over 16 seconds. Verify handover, reconnect and check the seat, clock and prior choice. Compare the connected vote count with the timeout decision. During a Swap confirmation, have a teammate disconnect and reconnect. Check that the count changes while Confirm retains focus and no swap fires. Record any mismatch against [QA01](qa-r5e.md#qa01) or [QA04](qa-r5e.md#qa04).
- [ ] Rotate through all four captains. Try 50/50, Swap Question and Second Chance. Check that the removed choice is disabled, the swapped prompt has a fresh 45 seconds and the protected miss gives 30 seconds. No intermediate payout. Change a suggestion while the captain focuses a confirmation and check [QA04](qa-r5e.md#qa04).
- [ ] Aim to bank after clearing step 11. Expect 50,000 points and 85 coins for each eligible teammate. In a separate run protect a wrong answer on step 12. Check that the first personal grade sticks. A terminal miss after the retry pays 40 coins and leaves 2,000 points.
- [ ] Finish a four-player race and rematch in the same Activity. Let a late spectator watch. Check that all four connected competitors must agree, the spectator stays out and the session table adds one result. Rotate the phone to landscape during play.

## Evening 3 · Return visit, privacy and restricted windows

- [ ] Record who returned voluntarily. Let the group choose the first mode. Attempt a summit without lifelines. Verify 100,000 points, 150 coins per eligible player and the unassisted title. Mark difficult scenarios **Not reached** when necessary.
- [ ] Use a restricted Discord window and a physical phone. Try the last answer on a long prompt, all captain controls, a bank cancellation, PiP and returning to the game. Check a rematch while reward details expand.
- [ ] Switch between two test profiles on one device with a result pending. Verify separate balances, goals, titles and standings. Check a membership renewal during an active game. Compare a lapsed lobby vote with the remaining roster and record [QA02](qa-r5e.md#qa02). Never manipulate production grants.
- [ ] With an isolated test wallet, try the same 200-coin Mint purchase from two tabs starting at 205. Check one debit, one item and 5 left after reconnecting. Check copied results omit balances and private progress.
- [ ] If six people are available, repeat the race, roster, rotation and rematch checks. Record this group separately. Keep automated 16-seat results separate from Discord evidence.

## Private recording template

Use one match row per game and one personal row per participating profile. Copy the blank fields into a private log. Do not post filled entries to the board or PR.

| Match | Record |
| --- | --- |
| Session | Evening, build, UTC date, time, platform, window, active seats and watchers |
| Each game | Number, mode, outcome, bank or risk, interruptions, repeat prompts, replay offered, first voluntary vote, rematch started or reason to stop |
| Each person | Code, role, confirmed receipt, new goal slots, unlock, XP or scoring discrepancy, spend, balance before and after |
| Debrief | Minutes, enjoyment 1–5, return intent, pressure to risk or stall, one change, observed defects with expected and actual outcome |

## Review with Integration

1. Reconcile each wallet. Opening balance plus confirmed ordinary earnings less purchases must equal closing balance, accounting for any other documented test transactions. A pending receipt is unresolved. A goal credit during preview, duplicate debit, exposed answer or another person's private data is a stop condition. Save redacted evidence and pause the affected test.
2. Compare **actual ordinary earnings over five games per player** with the 150–250 target. Model extra goals separately. Count only newly completed Play (+5), Knowledge (+10) and Together (+10) slots once per player and UTC day. Maximum 25, or 15 from solo play. Record a 150-coin summit separately when interpreting the range.
3. Report voluntary rematches started divided by eligible unscripted multiplayer opportunities, plus the raw counts. Report planned retries separately. Include players returning on each night, duration, ratings, reasons to stop and bank pressure. Small groups provide directional evidence.
4. Keep any behaviour-changing goal under review. Leave bonuses off until the owner separately decides, even if the sessions go well. List untested devices and unreached scenarios before sign-off.
