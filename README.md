# Trivia Rush

Trivia Rush is a quiz game for the web and Discord. Play Dailies, Solo, Party or Duels. The shared lobby offers Party Rush, The Climb and Give or Take.

## Project guides

Start with the [project overview](docs/PROJECT_OVERVIEW.md) for the game, code map and test commands.

For parallel development, check the [integration board](https://github.com/Cambo2k20/TriviaRush/issues/110) and follow the [handover and release guide](docs/integration.md).

- **Planning** · [Roadmap](docs/ROADMAP.md) · [Decisions](docs/DECISIONS.md) · [Changelog](docs/CHANGELOG.md)
- **Gameplay and presentation** · [Game design](docs/GAME_DESIGN.md) · [Design system](docs/DESIGN_SYSTEM.md)
- **Quality** · [Question standards](docs/QUESTION_STANDARDS.md) · [Known issues](docs/KNOWN_ISSUES.md)

## Current state

- [2,100 sourced questions across 16 categories](docs/QUESTION_STANDARDS.md#question-bank), each with 42 hard questions. Players can turn on narration for the question and choices.
- Server-owned question order, clocks, answer validation, streaks and scoring.
- Solo, live 1v1 and asynchronous turn-based play. New rounds favour unseen questions, then older ones. Live duels deal the deck at join so both players’ histories count.
- Answer choices shuffle once per round and stay fixed through retries and reconnects. Both players in a duel see the same options.
- Misses and passes reveal the correct answer. The results screen offers a private review with misses first. Solo results show XP, level progress and a comparison with your previous best.
- **Friends** brings together the roster, requests and notifications. Use **Add friend** to search by player number or opted-in name, review recent players or share your card by link or QR code. Select friends to create a private party, invite them from an existing private lobby or start a Duel.
- Permanent accounts, friend requests, private match history and filtered rankings. **Online → History** shows lifetime duel results. Choose Live, Turn-based or All and filter by opponent account number. Load older matches five at a time.
- Installable PWA with in-app notifications and optional Web Push.
- Global and category progression are implemented and covered across solo, live-duel and turn-based flows.

## Private parties

On the website or installed web app, choose **Party** and sign in. Create a party or enter a friend’s code. [Room access and testing](docs/private-parties.md) cover the three shared games and the separate Discord path.

## Rush Coins

Permanent players can open **Account → Rush Coins** for their balance, pending status and ten latest transactions. R2 adds [match rewards](docs/GAME_DESIGN.md#rush-coins) and a private breakdown at the finish. The migrations leave earnings off until the database owner enables them. Game points and XP keep their existing rules. See [wallet operations](docs/wallet.md).

Open **Shop** beside the lobby balance or in **Account → Rush Coins** to browse [the collection and the original 12 cosmetics](docs/GAME_DESIGN.md#shop-and-collection). Confirm a purchase, then choose **Equip now** to show the item in the lobby. **Collection** holds owned styles and a free default in every slot. Spending has its [own switch](docs/wallet.md#r4-rollout).

## Titles and goals

Choose **Account → Titles & goals** to explore 80 mastery titles, [20 achievements and three daily goals](docs/achievements.md). Goals start in preview with bonus payments off. Preview any title and equip one you’ve earned. Only that title appears in the Discord party lobby, standings and results. [Category mastery](docs/GAME_DESIGN.md#category-mastery) covers the XP rules for individual answers in Party Rush and The Climb.

## Discord parties

In a shared Discord server Activity, opening the game with friends present takes you to Party after any recovery, direct link or nickname prompt. If you arrive alone, choose **Party** to open the room. The first eligible player hosts. Another player takes over if the host disconnects. Choose **Other modes** to leave the lobby and **Party** to rejoin.

**Playing alone** · Pick Party Rush (Versus) to chase a high score over nine questions. Choose all three categories and earn speed and streak bonuses. The Climb gives you all 12 steps, the three lifelines and the choice to bank your prize. **Play again** starts a new solo run immediately. Choose **Back to lobby** to play with friends who arrived during the run.

**My solo stats** tracks Party Rush and The Climb separately from timed Solo. Give or Take keeps its own estimate history. A solo run cannot earn a multiplayer win. See [XP and coins](docs/GAME_DESIGN.md#where-to-check-rewards) for the rules by mode.

**Playing with friends** · Vote for Party Rush, The Climb or Give or Take. Each ready player can change their vote until the host starts. The leading mode wins. Among tied leaders, the host’s vote takes priority, then Party Rush, then the earliest joining player who voted for a leader. With no votes the default is Party Rush. All three games allow up to 16 active players plus spectators subject to room availability.

**Give or Take** · Estimate five values alone or with friends. Use the slider or type a number within 20 seconds. Each estimate can earn up to 1,000 points. Open the review after the last reveal to compare your answers with the sources.

**Multiplayer Party Rush** supports 2–16 players. Choose **Sit out** to watch. Late arrivals watch until the next game. Pick order carries across matches in the same room. Players without a turn go first in join order, then whoever picked least recently. Each round skips disconnected players. Choose one of three categories within 12 seconds or the server picks for you. Each round has one easy, one medium and one hard question in that order. Everyone sees the same choices and has 15 seconds per question. Answers lock on the first tap and appear together when all connected players answer or time runs out. Choosing Leave removes a player from the count immediately. A lost connection shows as Reconnecting after 16 seconds. Returning players keep their seats and scores.

In solo and multiplayer Party Rush, answers appear for one second and standings appear for three seconds between rounds.

A correct answer earns 100 points plus up to 100 for speed. The fastest correct answer earns another 25 and every third consecutive correct answer earns 50. The sole leader in points for a round wins it. A tied round awards no win. Win two rounds to finish early. After three rounds, the most round wins take the match. Total points break a tie and equal totals share the place. The host can return everyone to the lobby or wait for the automatic return after 30 seconds. Party points decide that match. Eligible answers can earn category XP independently.

**Play again** in a multiplayer game starts a fresh game of the same mode as soon as all connected competitors agree. At least two are required. Anyone can withdraw their own vote while waiting. Spectators can join at the next lobby. Open **Session standings** in the lobby or results to see wins, games, accuracy and best streak for Party Rush in this room.

Leda starts on unless you previously muted it on this device. In **Sound**, choose **Question only** or **Question and answers**, and set 1×, 1.1× or 1.2×. **Replay question** repeats the current reading while the timer continues.

Use **Add friend** or **Challenge** beside a player in the lobby. Accept or decline requests there. For a duel, choose Live or Take turns, set the time and category, then confirm to leave the lobby. A live invitation appears for the recipient. Only accepted friends can see your Online, In a game or Offline status.

The server checks linked Discord membership using the same permission as Daily. The Discord SDK supplies the Activity instance ID to separate parties within that server. The database checks server membership, not presence in the specific instance. Players see game aliases and levels by default. Shared handles and available Discord avatars respect the account sharing setting. The client polls for updates while the party is open. An hourly job removes rooms idle for more than an hour.

Party Rush and The Climb share one question history per Discord server, including solo runs. Deals favour unseen questions, then the oldest eligible ones. The draw spaces out similar prompts, gives recently played categories a break and avoids questions set aside for other active rooms. A swap counts both questions. Unreached steps and unused spares never count as shown. No individual party question log is kept.

### Party history

Choose **Party history** in the Discord lobby to see games you played in this server, newest first. Open a result for the full standings and awards or the team’s Climb outcome, points, questions cleared and lifelines used. You remain in the lobby while reading. Starting a game automatically returns everyone to play.

Use **Copy result** on the final screen or in a saved game. Copy your place and score in Party Rush or your team’s progress in The Climb. Summaries omit names, questions and answers. Nothing posts automatically.

Only verified participants can read a match. Spectators and abandoned games have no saved result. A player who disconnects or leaves after starting keeps their place in a completed game. History uses current aliases, hides blocked players’ names and detaches accounts permanently when unlinked or deleted. Results survive room cleanup. Party games award no XP and leave Solo and duel rankings unchanged.

- **Rivalries** compares your round wins and total points with each opponent you faced in Party Rush. See wins, draws, losses, the last score and your five most recent results against each player. A block in either direction removes the comparison.
- **Awards** shows how many times you earned each of the seven Party Rush awards and your best result for each. Shared awards count once for each winner.

Both views are private to you and cover all your saved Party Rush games in this server, including earlier games. The Climb stays in **Games** and **My stats**.

### Server standings

Choose **Server standings** in the lobby to see this week's Party Rush table, server records and **My stats**. The lobby shows the last Party Rush winner. Verified members of the same Discord server can see these shared results under game aliases. Only games completed since standings launched count towards them.

Weeks start on Monday at 00:00 UTC. Each player tied for first with a positive score earns a win. A scoreless draw counts as a game and awards no wins. Break ties on wins by round difference (rounds won minus rounds lost) and then by points per question across all games that week, including misses. Equal results share rank. **Best round** tracks the highest score from three questions since Phase 6. The Climb has a separate team record measured by the final prize and then questions cleared.

Only you can see your personal stats, which include all your saved games in this server. **Party history** summarises your wins this week and your best Climb across all pages.

## The Climb

Play as one team. Discuss each question and tap an answer to suggest it. Change your pick as often as you like. A rotating captain locks in the final choice. Each turn lasts 45 seconds. At zero, the captain’s current selection counts. If they have no selection, the leading team pick counts. A tie without a captain’s pick or no answer counts as a miss. The Climb shows the correct answer for two seconds after each completed question, whether you play alone or with a team.

The [12 question values](data/climb-ladder.json) are 10, 20, 50, 100, 250, 500, 1,000, 2,000, 5,000, 10,000, 50,000 and 100,000. Each correct answer replaces the team score with that value. Every four questions the difficulty goes up. Questions 4 and 8 secure 100 and 2,000 points. A miss ends the game at the last checkpoint, or zero before the first. The captain can bank the current winnings before locking in a new answer.

The captain controls three shared lifelines. Each can be used once per game.

- **50/50** removes one incorrect option, leaving two choices.
- **Second Chance** gives the team 30 seconds to try again after a miss on the current question.
- **Swap Question** replaces the current question with a fresh one at the same difficulty and restarts the timer.

## Daily server challenge

Open **Daily server challenge** from Home or Online inside a Discord server. Each server gets five shared questions per UTC day. Players can resume their single attempt until midnight UTC. The first player to start creates the shared question set for that server.

Each new challenge gives you 15 seconds per question. The timer continues if you disconnect. Once you lock in an answer or time expires, read the correct answer and choose **Next question** to start the next timer. Correct answers earn 100 points plus up to 20 for speed. The leaderboard ranks by correct answers, then points, then shortest total answering time. Exact ties share a place. Use **Copy result** to share a spoiler-free score and emoji grid. The game never posts it automatically.

Finish to see the question the most players missed. Yesterday’s recap is available before starting today’s round.

The `discord-auth` Edge Function checks membership for the current server and matches it to the player’s linked Discord account. Party and Daily try `guilds.members.read` silently and show a Verify button when consent is needed. They try to renew the one-hour check in the background during its last ten minutes. An already connected player can continue the same party game for up to 15 minutes after expiry. An unfinished daily attempt has up to three minutes. Neither allowance changes a question deadline or allows a new game.

## Repository layout

| Path | Purpose |
| --- | --- |
| `index.html`, `app.js`, `styles.css` | Cloudflare frontend |
| `manifest.webmanifest`, `sw.js`, `icons/` | PWA and notification assets |
| `data/` | Controlled category manifest, sources and question records |
| `scripts/` | Seed generation, validation and smoke tests |
| `supabase/sql/` | Database migrations, verification scripts and rollback SQL |
| `supabase/functions/` | Supabase Edge Functions |
| `supabase/migrations/`, `supabase/seed.sql` | Ordered local schema baseline and sanitized content seed |
| `docs/` | Architecture, rollout and product-design documentation |

See `docs/repository-structure.md` for the organisation rules.

## Local verification

To review the question bank, run `npm ci` and `npm run studio`, then open `artifacts/studio/TriviaRush-Studio.html` in your browser. See [Trivia Rush Studio](docs/QUESTION_STANDARDS.md#trivia-rush-studio) for GitHub refresh, local reviews, Leda and export options. Keep this file and its exports private because they contain the answers.

```bash
npm install
npm test
```

`npm test` includes `npm run test:r5e` for party eligibility, Climb tallies, rematch title controls and keyboard focus. It checks the bank, Studio in headless Google Chrome, the deployment list below, database flows in PGlite, local configuration, the frontend and the Cloudflare build. Pull requests also run the following checks.

- `npm run test:edge` runs the Discord and privacy tests with Deno and simulated requests.
- `npm run test:lobby` checks the lobby in headless Google Chrome. It requires Chrome installed locally.
- `npm run test:solo-cron` checks two real expiry job executions and concurrent wallet transactions in Docker.

For a Docker-backed local database and a frontend that is safely wired to it,
follow `docs/local-supabase-development.md`. The local server injects local
public credentials at runtime and cannot silently fall through to production.

## Database deployment

Apply only missing migrations from `supabase/migrations/` in timestamp order. This list starts with Phase 1. A `*` stands for the migration timestamp.

1. `20261218003511_recover_games_and_settle_duels.sql` adds recovery and duel settlement.
2. `20261218011857_gameplay_and_daily_rounds.sql` adds saved card order, shared draws and completed-round review.
3. `20261218011901_timed_server_challenge.sql` adds timed play for newly created server days. Existing packs keep the original one-point, untimed rules for everyone until midnight UTC.
4. `20261218011905_rebalance_question_choices.sql` preserves dealt cards and updates 158 question records. It stops if the existing question text or choices differ from the expected bank.
5. `*_party_rush.sql` creates private party state, the authenticated party operation and idle cleanup. It reuses the existing `discord-auth` server membership check.
6. `*_the_climb.sql` adds mode ballots and co-op play to the same party operation. It preserves active Party Rush games. Existing clients can finish a Party Rush game and relaunch to join The Climb.
7. `*_three_climb_lifelines.sql` retires the in-game poll. It resumes any paused question with its saved time and keeps lobby voting and team suggestions.
8. `*_party_reliability.sql` adds private server question history, membership grace periods and service-only lookup for interrupted Discord registrations. Deploy the matching `discord-auth` Edge Function after this migration. Retry only recovers a confirmed internal account with the matching admin-created signup marker. Run `npm run test:edge` to exercise sign-in and membership with simulated requests.
9. `*_party_history.sql` saves completed games alongside the last scored answer or bank action. It exposes a read-only history operation, with five results per page. Install before releasing the lobby button. There is no backfill of earlier parties.
10. `*_party_competition.sql` enables server standings for future finishes and exposes `get_party_competition` to verified members. Apply it before publishing the standings panel. Existing results remain private.
11. `*_party_collection.sql` adds the read-only `get_party_collection` operation for the caller’s rivalries and award totals. Apply it before publishing the new history tabs. It uses existing results and requires no data backfill.
12. `*_party_series_and_social.sql` enables best-of-three games, lobby social actions and friend presence. Existing games in progress keep their original length. Apply before publishing the lobby and social scripts.
13. `*_phase_6_balance_and_polish.sql` deals Party Rush by difficulty, records best rounds, updates weekly standings and serves private duel history through `get_duel_history_page`. Apply before publishing the new client. Existing dealt questions and recorded points stay intact.
14. `*_add_mythology_batch_01.sql` adds 25 Mythology questions.
15. `*_refresh_questions_and_expand_geography.sql` replaces five overlapping questions, saves older cards and adds 25 Geography questions.
16. `*_phase_7a_review_integrity.sql` restores four archived Duel cards, flags conflicting choices in reviews and preserves older cards on future edits. Grades, points and XP stay unchanged.
17. `*_add_star_wars_category.sql` adds the Star Wars category and 100 approved cards. It refuses conflicting categories and card edits. No Edge Function changes.
18. `20261222132704_phase_7b_party_rematches.sql` adds the room pick queue, session standings and rematch votes. Apply before serving the updated party and sound controls. The existing party RPC and Edge Functions keep their signatures.
19. `20261222171503_discord_single_player.sql` enables single-player Discord starts and saves per-server solo stats. Apply before the new lobby scripts. No Edge Function changes are required.
20. `20261222182616_party_rush_pacing.sql` sets Party Rush reveals to one second, round standings to three seconds and The Climb reveals to two seconds.
21. `20261222200325_party_question_repeats.sql` improves question rotation across games on the same server. Existing decks, scores and question history stay intact.
22. `20261222205920_expand_hard_questions.sql` adds 280 hard cards. Serving the matching Leda audio first makes narration available as soon as these cards are dealt. The migration checks for conflicting keys and keeps existing cards, game history and scores intact.
23. `20261223051829_add_family_guy_category.sql` adds Family Guy and 120 reviewed questions. Deploy the picker and voice assets first. The migration rejects conflicting category or question data and can be reapplied safely. No Edge Function changes.
24. `20261225061534_wallet_storage.sql` adds private Rush Coin storage, immutable rules and balance reconciliation. The first ruleset has no payouts. No backfill is needed.
25. `20261225061612_wallet_settlement.sql` adds private completion records, a scheduled retry and the signed-in wallet read.
26. `20261225061622_wallet_game_events.sql` pins rules at game start and records new finishes once. Apply both R1b migrations before publishing the Account panel. Game payouts stay at zero. No Edge Function changes are required.
27. `20261225063918_wallet_rewards.sql` adds the earning switch, cross-server daily claims and private receipt builder.
28. `20261225063923_wallet_individual_rewards.sql` checks participation in timed Solo, Daily and both duel formats.
29. `20261225063928_wallet_party_rewards.sql` tracks accepted party inputs and early exits, then prices the final Rush and Climb outcomes.
30. `20261225063933_wallet_results.sql` connects the existing completion triggers, private receipts and Climb previews. Deploy the client afterwards. Follow the [R2 rollout](docs/wallet.md#r2-rollout) before enabling payments. No Edge Function changes.
31. `20261225071838_mastery_titles.sql` installs the catalogue, grants titles for saved category levels and adds the private Account controls.
32. `20261225071843_party_mastery.sql` records personal grades in new Discord games and awards category XP at the finish. Active games keep their original rules until a new start.
33. `20261225071847_mastery_display.sql` adds private result summaries and visible titles to party views. Publish the client after all three migrations. R3 needs no change to the coin switch, Edge Functions or historical XP.
34. `20261225074614_coin_shop.sql` installs the catalogue, receipts, collection, lobby visibility and shop controls. Apply before publishing the client. Spending starts paused. Existing earnings, titles and Edge Functions are unchanged.
35. `20261226015131_achievement_events.sql` adds private completion tracking. It starts off.
36. `20261226015136_achievement_titles.sql` adds 20 titles and recognises saved category levels.
37. `20261226015140_daily_goals.sql` adds preview goals and the separate bonus switch.
38. `20261226015144_achievement_results.sql` enables tracking for new games and private results. Follow the [R5 rollout](docs/achievements.md#rollout) before publishing the client.
39. `20261226041000_party_lobby_eligibility.sql` aligns lobby membership, ballots, readiness, host and roster freeze. Apply before publishing the matching QA01/QA02 client. No switches or Edge Function changes. `npm run test:r5e` uses disposable local databases.
40. `20261226060800_reviewed_question_corrections.sql` checks all 16 reviewed cards against the previous or approved values and updates them in place. Keep dealt cards, IDs, correct positions and history. Stop on a mismatch. On an existing installation do not replay the seed. Deploy the matching client and recording packs after both R5e migrations. No Edge Function changes. Leave daily goal payments disabled.
41. `20261227000100_estimate_rules.sql` adds private card storage, validation and scoring.
42. `20261227000101_estimate_gameplay.sql` adds server-controlled turns, results and history.
43. `20261227000102_party_estimates.sql` connects solo and multiplayer estimates to the shared lobby.
44. `20261227000103_rush_collection.sql` adds earned portraits, matching cosmetics and atomic purchases.
45. `20261227000104_estimate_history.sql` connects personal scores, styles and history. Follow the [R6 release steps](docs/r6-release.md) for the client and separately approved private question load. Keep existing player data, wallet settings and Edge Functions.
46. `20261227083000_private_party_rooms.sql` adds web admission after R6. Apply before the matching client. Follow [private party checks](docs/private-parties.md).
47. `20261230065500_global_player_identity.sql` adds read-only authenticated player card RPCs. Apply before the matching client; existing balances, items, reward rules and Edge Functions remain unchanged.
48. `20261230103000_daily_hub_foundation.sql` adds empty private packs, account attempts and the authenticated daily challenge function. See [Dailies rollout and recovery](docs/daily-hub-foundation.md).
49. `20261230123000_daily_hub_standings.sql` adds rankings, personal streak and weekly progress. Load reviewed packs separately before enabling the page. The existing Discord membership function is reused.
50. `20261230150000_daily_hub_practice.sql` adds personal calendar and practice functions and one private practice record per player, date and mode. Apply it after standings and before the updated client. Existing ranked attempts and packs stay in place.
51. `20261230163500_settle_final_estimates.sql` protects pending fifth estimates and schedules settlement. Verify both jobs in the [R7A rollout](docs/r7a.md).
52. `20261230163600_party_estimate_capability.sql` checks each ready connection. Let active estimate games finish before this step.
53. `20261230163700_date_badminton_scoring.sql` dates Sport 064 to the 2026 rules. Back up the row and previous build. Verify the new Leda clip on both delivery paths before applying the guarded update. It preserves the key, answer positions and previously dealt cards.
54. `20261230184411_r7b_collection_receipts.sql` adds account-scoped character receipts, authoritative shop offers and Solar Eclipse progress from eligible Daily claims. Apply before the collection client. No changes to payouts or historical receipts.
55. `20261230214520_r7c_estimate_review.sql` returns the caller’s released, graded Give or Take review with differences and explanations. Back up `trivia_private.estimate_final_fields` and the current build. Apply before updating the client. No table, grant, scoring, Edge Function or scheduler changes.
56. `20261230222433_r7d_rotation_and_question_sources.sql` adds a per-server rotation counter, updates the existing estimate deal and open functions, and corrects seven source records. Back up both functions and affected rows first. Apply as one transaction in a quiet window before the Party client. The earlier client accepts the existing conflict code. No new RPC, grant, Edge Function or job.
57. `20261230234056_core_depth_questions.sql` appends 100 questions to the 16 active categories. First back up the bank and distribution and verify the 301 additional Leda files on the Worker. Check all 2,000 previous IDs and slots after upgrading. Never load the full seed into a populated service.
58. `20261230234057_core_fact_spacing.sql` links the two reviewed same-fact pairs in the private draw functions. Back up both previous functions. Run `node scripts/core-fact-spacing-test.mjs` and repeat with `--upgrade`. Check the two links and private permissions after applying.
59. `20261231022700_discord_web_confirmations.sql` adds service-only, expiring confirmation digests. Apply before deploying `discord-web-auth` with its shared player resolver. Verify the [website redirect, identity and recovery checks](docs/web-discord.md) before publishing the client.

60. `20270102053956_player_showcases.sql` adds private display preferences and the authenticated `player_showcase` RPC. Back up the migration list and verify the target has no existing showcase objects. Run `node scripts/player-showcase-test.mjs`, apply this migration, then publish the frontend. No Edge Function or feature switch. For recovery, restore the previous client first. Leave saved selections intact. Revoke authenticated execution of both showcase functions if the feature must be disabled immediately.
61. `20270102082207_private_award_goal.sql` adds the owner-only `my_tracked_award` RPC. Apply before enabling Awards on an approved release. Verify reads leave portrait discoveries untouched, stale changes return PT409 and guests cannot read or change tracking. No backfill, Edge Function or unlock changes. Restore the previous client first for recovery and preserve the existing tracked selection.
62. `20270102095037_pangaea_champion.sql` installs the private battle tables and authenticated `champion_battle` RPC. [Release instructions](docs/champions.md) cover deploying the client before the separate approved private bank transaction, verifying ownership and recovery. No Edge Function or public seed change.
63. `20270102095611_rankings_windows.sql` adds read-only `rankings_page` and `rankings_result` for signed-in players.
64. `20270102102951_party_crossplay_rankings.sql` adds the weekly `party_rankings` read and two eligibility triggers. Apply during a quiet period before publishing the client. Existing games stay out of the new standings. No Edge Function or feature switch changes. For recovery, restore the previous client and retain saved results. Correct database issues with a forward migration. See [Party cross-play](docs/private-parties.md).
65. `20270102111526_medusa_champion.sql` adds the private Medusa activation function. Apply the next migration before importing any cards.
66. `20270102113857_marble_oracle_quiz.sql` separates the Level 5 quiz from the Level 2 battle. Deploy the matching client, then follow the [champion rollout](docs/champions.md) to import Medusa separately after Pangaea. No public seed or Edge Function changes.
67. `20270102124158_caldera_champion.sql` preserves Marble Oracle attempts and adds a separate Geography quiz. Deploy the matching client before [activating Caldera](docs/champions.md#caldera-activation--approved-release-only). Reuse Pangaea’s existing bank.
68. `20270102141952_four_category_champions.sql` adds four champion pairs. Deploy the matching client before the [four private imports](docs/champions.md#four-champion-expansion).
69. `20270102152822_friends_invitations.sql` must run before the Friends client. It adds `friends_hub(text,jsonb)`, private settings and party invitations. No seed data or Edge Function changes are required. Run `npm run test:friends` locally for database and browser checks.
70. `20270102171559_champions_and_solo.sql` enables the Solo lookup and adds four pair mappings. Deploy the client, then follow [Champions 7–10](docs/champions.md#champions-710) for the four private imports. No seed or Edge Function changes.

For lobby updates, publish the frontend after the database changes. Relaunch open Discord Activities to load the new lobby. Use `supabase/seed.sql` only when setting up a fresh local database.

The historical rollout guides are available here.

- `docs/phase-5-category-rollout.md`
- `docs/phase-5-turn-based-rollout.md`

Do not rerun historical migrations merely because their repository path changed.

## Security model

- The game API reveals the correct answer only after a choice is locked or a question has expired. Completed-round reviews are scoped to the player who submitted the answers.
- Competitive game state is validated and finalised server-side.
- Answer submissions are idempotent for safe retries.
- Private multiplayer and notification tables are protected by RLS.
- Service-role credentials, VAPID private keys and dispatch secrets are never committed.
