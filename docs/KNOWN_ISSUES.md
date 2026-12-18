# Trivia Rush known issues

[Project overview](PROJECT_OVERVIEW.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)

**Last checked against [1b2b04a](https://github.com/Cambo2k20/TriviaRush/commit/1b2b04a3b1be98b7953d4309634d670fbabef870) on 18 December 2026.** The B and N labels refer to the independent reviews. The second review covered [#69](https://github.com/Cambo2k20/TriviaRush/pull/69). This list accounts for the three releases that followed. The evidence below comes from the repository. Live Discord checks are listed separately.

## Current limitations

Start with history accuracy and friend visibility. Test changes with two accounts and switch between them on the same device.

| ID | What a player encounters | Where to look and how to check a fix |
| --- | --- | --- |
| B18 | History totals and win rate use the most recent 30 returned matches. Showing more rows only expands that set. | Follow `loadDuelHistory` in [app.js](../app.js) to `renderHistory` in [social-redesign.js](../social-redesign.js). Test 31 or more matches with mixed formats, forfeits and cancellations. Label the period or provide separate all-time totals. |
| B17 | Friends can show **In a game** by matching a name to active games. General online status is missing from the dashboard response. | Compare `getFriendPresence` with `get_social_dashboard` in the [baseline](../supabase/migrations/20260718172854_remote_schema_baseline.sql). Test two identical display names, stale activity, blocks and sign-out. |
| B16 | A friend request needs an account number. Players cannot send one directly from the party roster. | Check `addFriend` in [app.js](../app.js). A roster shortcut should reject self-requests, duplicates and blocked pairs while keeping Discord IDs private. |
| B25 | Two error messages still tell players to deploy a “Phase 4A” or “Phase 2” migration. | Simulate missing question-bank and leaderboard setup in [app.js](../app.js). Give the player a recovery action and keep setup detail in diagnostics. |
| B28, N7 | The [page description](../index.html) references GitHub Pages. Discord duel links and policy links use a fixed Workers hostname. | Check `copyDuelInviteLink` and policy link handling in [app.js](../app.js) before a domain change. Test a copied invite from both Discord and the web. |
| N8 | Older rounds without a card snapshot can display edited question text or choices in a review. | Inspect `get_round_review` in [the gameplay migration](../supabase/migrations/20261218011857_gameplay_and_daily_rounds.sql). Test one older round and one snapshotted round after an edit. Keep original scores intact. |

## Gameplay trade-offs

These are current rules. Changing them would affect how friends compare scores or experience difficulty.

- **B11 · Pass.** Passing in Solo scores zero and resets the streak. Guessing still has a chance of scoring. A limited number of streak-preserving passes is a [proposal](ROADMAP.md).
- **B12 and N4 · Timing.** Server timings include network delay. The Party Rush fastest bonus uses exact recorded milliseconds. Compare two clients with different simulated latency before changing the tie rule.
- **B23 · Duel rankings.** Wins sort first. A frequent player can outrank someone with a better win rate. Check small and large samples before changing the order.
- **N9 · Difficulty.** A Party Rush category or daily pack can include several hard questions. Only The Climb guarantees the three rising tiers. See the [editorial review queue](QUESTION_STANDARDS.md) for possible repeated facts.

## Verify in Discord

| Check | Expected result |
| --- | --- |
| Stay in a party across an hour and continue into another game | Renewal runs in the background. A failure leaves the current question clock intact. If consent is needed, the player can choose Verify. |
| Use two players with different sharing settings | Shared avatars load where available. Private players retain their game identity. A failed image falls back to initials. |
| Show the nickname prompt at 1024 × 576 (N11) | Title, input, hint and actions remain distinct. Confirm this with a rendered view. |
| Finish a game with six players in landscape and portrait | The roster and last award are reachable. The captain can see the current step, prize and remaining lifelines on a phone. |

Record platform, viewport, number of players, phase, expected and actual behaviour, and a redacted screenshot for any failure. Keep tokens, private IDs and other players' personal details out of reports.

## Reassessed after the second review

| ID | Current status and evidence |
| --- | --- |
| N1, N5 | [Party reliability](../supabase/migrations/20261218093242_party_reliability.sql) uses connected competitors for the counter and early reveal. Explicit Leave is immediate. A silent drop can still take 16 seconds to detect. See [party tests](../scripts/party-rush-test.mjs). |
| N2, B21 | The hour-long check remains. [Silent renewal](../server-membership.js) and limited grace for existing games address interruptions. See [access rules](DECISIONS.md). |
| N3 | Visible party cards now contribute to private per-server question history. Participants can review completed games through [private party history](../supabase/migrations/20261218095611_party_history.sql). Earlier games have no backfill. |
| B14 | A verified interrupted registration can be recovered when the account carries the matching admin-created marker. [Sign-up tests](../tests/discord-signup.test.ts) cover this guard. Older unmarked accounts need separate investigation. |
| B26, N10 | [Responsive fixes](../discord-responsive.css) and [lifeline styles](../party-rush.css) shipped in [#71](https://github.com/Cambo2k20/TriviaRush/pull/71). Repeat the [viewport checks](DESIGN_SYSTEM.md) after layout changes. |
| N6, N12 | The shared lobby is for Discord servers. The first player can wait alone, invite someone or choose Other modes. Direct messages and the web use the regular menu. |

## Test coverage to watch

[CI](../.github/workflows/verify.yml) runs the game and database checks. Run `deno test --allow-env tests` separately for the Edge Functions. The workflow still captures redesign screenshots and can commit a regenerated `index.html` to a pull request. Confirm the final diff and checks refer to the same commit.
