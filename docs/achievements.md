# R5 · Achievements and daily goals

[Game rules](GAME_DESIGN.md) · [Wallet operations](wallet.md) · [Roadmap](ROADMAP.md)

Open **Profile → Awards** or the shortcut in Account. Browse 80 mastery titles and 20 achievement titles. Choose one in **Collection → My Look** or equip a new achievement directly from Results. Only you see your progress, tracked goal and daily rewards. Existing profile privacy and blocking rules govern earned awards.

## Preview a trophy

Choose The Climb, Party Rush or Personal. Inspect a trophy to see the requirement, current progress or earned date. **Try in Collection** stages an earned title. **View requirement** on a locked title opens the matching trophy or level without losing the Collection draft.

The private tracking operation compares the goal you last saw with the saved choice before updating it. A change on another device requires a fresh read. Reading a goal leaves character discovery receipts untouched. Test with `node scripts/player-showcase-test.mjs`, `node scripts/achievement-ui-test.mjs` and the built game in `node scripts/web-lobby-layout.mjs`.

## Titles

| The Climb | How to earn it |
| --- | --- |
| Rookie Climber | Clear step 4. |
| Mountaineer | Clear step 8. |
| The Banker | Bank in 10 games. |
| High Roller | Play question 12 in five games. A real attempt protected by Second Chance counts even if the captain then banks. |
| King of the Mountain | Reach 100,000. |
| No Assistance Required | Reach 100,000 without using any lifeline, including arming Second Chance. |
| Safe Hands | Bank 50,000 after step 11. |
| One Step Away | Lose on a wrong answer at step 12. |
| Unstoppable | Reach three summits in a row in solo play or three in a row with a team. The streaks are independent. |
| Conqueror | Reach 25 summits. |

| Multiplayer Party Rush | How to earn it |
| --- | --- |
| Quick off the Mark | Earn Quick Draw in five matches. |
| Against All Odds | Finish the first round alone in last place and win outright. |
| Perfect Timing | Answer all three questions in a round correctly. |
| On a Roll | Get six right in a row in one match. |
| Public Enemy No. 1 | Win five matches outright in a row. A tie ends the streak. |
| Pub Quiz Final Boss | Win 100 matches. A positive tie for first counts. |

| Personal | How to earn it |
| --- | --- |
| The Human Google | Get 100 hard answers right in eligible games with category XP. Includes scored duels. |
| Daily Double | Score 5/5 on the first eligible Daily across all servers on two consecutive UTC days. |
| Jack of All Trades | Reach level 3 in each of the original 16 categories. |
| Walking Wikipedia | Reach level 5 in each of the original 16 categories. |

The last two titles recognise saved levels, using the fixed list in the [catalogue migration](../supabase/migrations/20261226015136_achievement_titles.sql). Future categories cannot replace any of those 16. Other counters start with newly tracked games. No automatic equip, historical match bonuses or replay of old results.

## Daily goals

The board shows the qualifying modes on both the account page and game results. Open **Account → How rewards work** for a breakdown by mode. Give or Take, Daily Trivia, Give or Take Daily and past daily practice do not count towards these goals. The Daily in the rules below means the server daily challenge.

The same set rotates for everyone at midnight UTC, starting with A on 26 December 2026. The first two goals work alone. The third uses multiplayer Party Rush or a team Climb. The amounts below apply only during an approved bonus trial.

| Set | Play · 5 coins | Knowledge · 10 coins | Together · 10 coins |
| --- | --- | --- | --- |
| A | Finish one game | Give six correct answers | Finish two games of multiplayer Party Rush or team Climb |
| B | Answer five questions | Get three right in one game | Finish multiplayer Party Rush and team Climb once each |
| C | Finish two games | Get two medium or hard questions right | Answer six questions in multiplayer Party Rush or team Climb |

A finish can complete multiple goals. Each slot counts once per profile per UTC day, across servers and devices. The maximum is 15 coins alone or 25 including multiplayer. Existing Daily and first-win payments are separate. The result shows progress as of that game. Reopen Account for the current day.

- Timed Solo and the first eligible Daily require three submitted answers. Daily uses the server challenge date. Other modes use the finish date in UTC. Duels do not advance goals.
- A lobby race requires participation on at least half the questions. A Climb needs a recorded contribution. Team milestones are shared by eligible players. Personal answer counts use the first graded decision on each card, including a suggestion when another player is captain.
- An explicit exit ends the relevant streak immediately. Reconnecting does not reset it. Guests, spectators and late arrivals cannot collect a reward by watching. A rematch starts a fresh run.
- Private server events retain counts and outcomes. Title unlocks and goal claims are unique. The existing wallet job retries failures in order. A delayed payment keeps the amount reserved at completion. Reading results never awards extra progress.

## Rollout

On 26 December 2026 the four migrations were applied to production in order. Tracking is enabled for new games. The launch check found 20 achievements, 80 mastery titles, no wallet discrepancies and no bonus start date. The sequence below is for fresh installations and release verification.

1. Verify the current [mobile checks](MOBILE_FRAME.md#checks-on-phones) and the R1–R4 playtest in Discord. Use a disposable database for rehearsals. Run `npm test`, `npm run test:solo-cron`, `npm run test:edge`, `npm run test:lobby` and `node scripts/voice/check-layout.mjs`.
2. On release approval, follow [README steps 35–38](../README.md#database-deployment) after R4. Install events, titles, preview goals and the final results integration in order. The last migration enables tracking for new games. Existing games keep their original rules. Publish the client after the database. No new Edge Function or cron schedule is needed.
3. Check the counts as the database owner. Expect 20 titles, tracking on, a null bonus start day and zero wallet discrepancies. Investigate outstanding retries. Verify the older client can still equip mastery titles. In the new client switch title types, reconnect, check the lobby and check one private result. Verify that preview leaves base earnings intact.

```sql
select count(*) from trivia_private.achievement_titles;
select tracking from trivia_private.achievement_settings where singleton;
select start_day from trivia_private.goal_settings where singleton;
select count(*) from trivia_private.wallet_discrepancies();
select last_error_code, count(*) from trivia_private.achievement_events
where processed_at is null group by last_error_code;
select last_error_code, count(*) from trivia_private.goal_claims
where coins > 0 and receipt_id is null group by last_error_code;
```

Only after separate approval, the owner can schedule the trial with `select trivia_private.set_goal_payouts(true);`. The first activation returns tomorrow’s UTC date. Playing with R2 earnings off still gives preview progress. Preview completions never become paid claims. Pause new bonuses immediately with `select trivia_private.set_goal_payouts(false);`. Keep existing receipts, pending amounts, R2 earnings and R4 spending intact.

For an event-processing incident, pause bonuses and set `tracking=false` on the single row in `trivia_private.achievement_settings` to stop enrolling new games. Existing runs, saved levels, claims and equipment persist. Restore the previous client if needed, correct the fault with a forward migration, then recheck pending work and balances before resuming.

## Playtest

Use the [three-evening checklist and private log template](r5e-playtest.md). Check the [reliability findings](qa-r5e.md) when recording a failed vote, an unexpected bank decision or a missing control.

Run R5e over three evenings with two to four friends. Include a four-player rematch, a late spectator, a reconnect, an account switch and a solo session. Check desktop, a small phone and landscape inside Discord. Try a bank after step 11, a protected final miss and a no-lifeline summit. Verify that no one sees another player's private board.

Record completed goals, rematches, banking choices and earned coins per player over five games. Compare the existing earnings and potential bonuses separately against the 150–250 coin target. Check whether players choose another game together and whether any goal makes a captain feel pressured to risk a bank. Keep bonus payments off while reviewing the results. Adjust or drop a goal that rewards stalling or undermines the team.
