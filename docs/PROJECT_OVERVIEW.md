# Trivia Rush project overview

## Category champions

[Champions](champions.md) pairs Pangaea, Medusa, Folio, Cyber Ronin, Dr Flint, Plague Doctor, DJ Capybara, The Highlander, The Mimic and Chip Thief with ten categories in Collection. Choose a matching category on Solo to open either challenge directly. Each champion has a Level 2 battle and a Level 5 variant quiz with independent permanent rewards. Each pair draws from one private bank of 84 questions, separate from the main game.

## Website Discord sign-in

On the standalone [game](https://playtriviarush.com/), **Account → Continue with Discord** resolves the same player ID as the Activity. A signed-in email player can use **Link Discord** after verifying the password. See [account rules, rollout and rollback](web-discord.md).

## Dailies · 30 December 2026

Dailies is the first mode. On a fresh launch a signed-in player with a ranked challenge left opens the Dailies page. Players who have finished both start on Solo. Invitations, active games and shared Discord sessions take priority.

The [Dailies page](daily-hub-foundation.md) sits beside Solo, Party and Duels. It reuses the Solo card and Give or Take stage. Separate packs, attempts and standings keep daily results independent of the ordinary games and Discord server daily.

Past dailies lets signed-in players revisit earlier published packs. A separate practice record preserves the player's ranked history. Open the calendar from the streak panel.

## Private parties · Cross-play

The standalone browser and installed web app can open private parties from **Party**. Discord opens the server lobby when other players are already in the Activity. A lone player can choose **Party** to start one. Discord's **Party code** opens the web room controls. The shared weekly boards use `party_rankings` for Global and Friends. The server board continues to use `get_party_competition`. See [room access and release checks](private-parties.md).

Trivia Rush is a quiz game for friends in a Discord voice call. Play alone for a personal best in any lobby mode. With friends, open the same Activity, meet in the lobby and vote for Party Rush, The Climb or Give or Take. A private web party has the same three games.

Design first for **2–4 friends**, check a group of six, and protect the existing 16-player limit. A successful evening means a player can join, understand their next action and play another game without organising a new room.

See [the changelog](CHANGELOG.md) for release history and [the roadmap](ROADMAP.md) for work awaiting release.

## R6 · 27 December 2026

R6 extends the shared Discord Activity with Give or Take and a character collection. The existing party RPC handles numerical play. The new estimate_history and rush_collection calls require an authenticated account. No new Edge Function, service or voice generation is required. See [release notes](r6-release.md).

## Start here

| If you need to… | Read |
| --- | --- |
| Decide what to build next | [Roadmap](ROADMAP.md) separates shipped work from proposals |
| Check a timer, point value, tie or disconnect | [Game design](GAME_DESIGN.md) |
| Change a screen or fit a small Discord window | [Design system](DESIGN_SYSTEM.md) |
| Add, correct or playtest questions | [Question standards](QUESTION_STANDARDS.md) |
| Understand why a rule exists | [Decision log](DECISIONS.md) |
| Investigate a reported problem | [Known issues](KNOWN_ISSUES.md) |
| Find the change that introduced a behaviour | [Changelog](CHANGELOG.md) |

## How a session works

1. Cloudflare Workers serves the static game built from [index.html](../index.html). [app.js](../app.js) starts the Discord SDK inside the Activity and obtains a Supabase session. A failed Discord sign-in offers **Retry** or an explicit guest choice.
2. The game loads the profile and checks for a saved round, duel link or nickname prompt before opening a lobby. On account changes it clears private UI and ignores stale responses.
3. A signed-in player in a Discord server joins the room identified by **guild and Activity instance**. [server-membership.js](../server-membership.js) obtains permission and [discord-auth](../supabase/functions/discord-auth/index.ts) verifies the Discord account and guild. The instance ID separates rooms. Voice-channel attendance remains unverified.
4. The client sends an action to a Supabase database function. The server validates the player, state and deadline, then returns only the information that player may see. The client renders that response and uses server time to display the countdown.

## Public links

[playtriviarush.com](https://playtriviarush.com/) is the public game address. A copied live duel link carries only the room code. Discord Party uses the native invite dialogue. Keep the existing Worker address available for older links and the Discord proxy. Local and preview builds should use their own Auth projects and return addresses.

For production, set the Supabase Auth Site URL to `https://playtriviarush.com/` and allow that exact redirect before releasing the client. Keep existing required redirects. The recovery email must verify the one-time link with Supabase before returning to the game. Check the reset template for a hard-coded destination and test the `PASSWORD_RECOVERY` form. The account creation flow still requests the current page for verification.

## Where to change things

| Area | Client | Server or data |
| --- | --- | --- |
| Lobby, category picks and results | [party-rush.js](../party-rush.js) | [Best of three](../supabase/migrations/20261218111741_party_series_and_social.sql), [difficulty, scoring and ranking](../supabase/migrations/20261218115122_phase_6_balance_and_polish.sql) |
| Rematches and session standings | [Party results](../party-rush.js), [The Climb](../the-climb.js) | [Phase 7B routing and pick queue](../supabase/migrations/20261222132704_phase_7b_party_rematches.sql), [rematch tests](../scripts/party-rematch-test.mjs) |
| Single-player Discord runs | [Lobby and results](../party-rush.js), [My stats](../party-competition.js) | [Private solo summaries](../supabase/migrations/20261222171503_discord_single_player.sql), [single-player tests](../scripts/party-solo-test.mjs) |
| Roster actions and friend presence | [party-social.js](../party-social.js), [app.js](../app.js) | [Party and social functions](../supabase/migrations/20261218111741_party_series_and_social.sql), [series and social tests](../scripts/party-series-social-test.mjs) |
| Private party history | [party-history.js](../party-history.js) | [Completion trigger and access checks](../supabase/migrations/20261218095611_party_history.sql), [history tests](../scripts/party-history-test.mjs) |
| Rivalries and awards | [party-history.js](../party-history.js) | [Private comparisons and totals](../supabase/migrations/20261218104313_party_collection.sql), [collection tests](../scripts/party-collection-test.mjs) |
| Server standings and personal stats | [party-competition.js](../party-competition.js) | [Eligibility, ranking and records](../supabase/migrations/20261218102016_party_competition.sql), [competition tests](../scripts/party-competition-test.mjs) |
| The Climb | [the-climb.js](../the-climb.js) | [Voting and co-op turns](../supabase/migrations/20261218053948_three_climb_lifelines.sql), [ladder fixture](../data/climb-ladder.json) |
| Daily challenge | [daily-server.js](../daily-server.js) | [Daily pack and recap](../supabase/migrations/20261218011901_timed_server_challenge.sql), [current attempt handling](../supabase/migrations/20261218093242_party_reliability.sql) |
| Solo, duels and voice | [app.js](../app.js), [voice-answers.js](../voice-answers.js), [Leda host](../leda-host.js), [playback](../voice-player.js) | [Scoring and private reviews](../supabase/migrations/20261218011857_gameplay_and_daily_rounds.sql), [recovery and settlement](../supabase/migrations/20261218003511_recover_games_and_settle_duels.sql) |
| Music, effects and volume settings | [Match audio](../match-audio.js), [Sound controls](../sound-controls.js), [styles](../sound-controls.css), [tracks and cues](../audio/match/) | Device preferences only. [Audio tests](../scripts/voice/match-audio.test.mjs) |
| Match earnings | [Results](../wallet-ui.js), [Climb preview](../the-climb.js) and [participation rules](GAME_DESIGN.md#rush-coins) | [Rates and claims](../supabase/migrations/20261225063918_wallet_rewards.sql), [individual games](../supabase/migrations/20261225063923_wallet_individual_rewards.sql), [party games](../supabase/migrations/20261225063928_wallet_party_rewards.sql), [private results](../supabase/migrations/20261225063933_wallet_results.sql) |
| Lifetime duel history | [app.js](../app.js), [social-redesign.js](../social-redesign.js) | [Private history and paging](../supabase/migrations/20261218115122_phase_6_balance_and_polish.sql), [tests](../scripts/duel-admission-test.mjs) |
| Friends and account controls | [friends.js](../friends.js), [social-redesign.js](../social-redesign.js), [player-privacy.js](../player-privacy.js) | [Friends and invitations](../supabase/migrations/20270102152822_friends_invitations.sql), [privacy controls](../supabase/migrations/20261217220024_player_privacy.sql) |
| Rush Coins | [Account view](../wallet-ui.js) and [checks](wallet.md) | [Storage](../supabase/migrations/20261225061534_wallet_storage.sql), [settlement](../supabase/migrations/20261225061612_wallet_settlement.sql), [game events](../supabase/migrations/20261225061622_wallet_game_events.sql) |
| Player profiles | [Host](../profile-parent.js), [profile](../profile.js) and [layout](../profile.css) | [Server visibility and preferences](../supabase/migrations/20270102053956_player_showcases.sql), [database checks](../scripts/player-showcase-test.mjs) and [browser checks](../scripts/profile-ui-test.mjs) |
| Personal Collection | [Entry points](../shop.js), [host and session](../collection-parent.js), [view](../wardrobe.html), [My Look and Discover](../collection-ui.js), [styles](../collection.css), [catalogue and previews](../wardrobe.js) and [cosmetics](../cosmetics.js) | [Catalogue, purchases and equipped styles](../supabase/migrations/20261225074614_coin_shop.sql) and [spending switch](wallet.md#r4-rollout) |
| Achievements and goals | [Profile Awards](../profile-awards.js), [goals and result cards](../achievement-ui.js), [browser checks](../scripts/awards-ui-test.mjs) | [Events](../supabase/migrations/20261226015131_achievement_events.sql), [titles](../supabase/migrations/20261226015136_achievement_titles.sql), [goals](../supabase/migrations/20261226015140_daily_goals.sql), [private tracking](../supabase/migrations/20270102082207_private_award_goal.sql) |
| Mastery titles | [My Look](../collection-ui.js), [Timepiece badges](DESIGN_SYSTEM.md#timepiece-mastery-badges), [subject levels and results](../category-progression-ui.js) and [party roster](../party-rush.js) | [Catalogue and ownership](../supabase/migrations/20261225071838_mastery_titles.sql), [party grades](../supabase/migrations/20261225071843_party_mastery.sql), [visibility](../supabase/migrations/20261225071847_mastery_display.sql) |
| Progress and alerts | [Global](../progression-ui.js) and [category](../category-progression-ui.js) progress, [service worker](../sw.js) | [Database migrations](../supabase/migrations/), [notification dispatcher](../supabase/functions/dispatch-notifications/index.ts) |
| Question content | [Category files](../data/categories/), [manifest](../data/questions.json) | [Seed builder](../scripts/build-question-seed.mjs), [content audit](../scripts/audit-question-bank.mjs) |

**When debugging a party**, trace `public.party_rush` through `party_route` and `party_request`. The room lock serialises requests. A step identifier prevents an old tap from acting on the next question. A different device can take over the seat. Polling advances the room against the deadline, so a client that wakes up requests a fresh view. Inspect the last definition of each function across migrations.

## Development and release

For parallel work, check the [integration board](https://github.com/Cambo2k20/TriviaRush/issues/110) and follow the [branch, handover and combined release guide](integration.md). Each task has its own worktree. The designated integration chat coordinates approved releases.

Use Node.js 22 to match [CI](../.github/workflows/verify.yml). Run commands from the repository root.

| Goal | Command |
| --- | --- |
| Install pinned dependencies and run the main suite | `npm ci` followed by `npm test` |
| Check committed migration history against main and guard private files | `npm run test:integration -- <full-main-SHA>` |
| Exercise migrations with PGlite | `npm run test:baseline` |
| Check full startup, rematches, rewards and local load | [R7F verification](r7f.md) · `npm run report:reliability` |
| Recheck party eligibility, Climb tallies, rematch controls and keyboard focus | `npm run test:r5e` (also runs in `npm test`) · [QA01–QA04](qa-r5e.md) |
| Check browser flows and the distribution boundary | `npm run test:frontend` and `npm run test:cloudflare` |
| Exercise real scheduled Solo settlement with Docker | `npm run test:solo-cron` |
| Check Edge Functions with stubbed network calls | `npm run test:edge` |
| Check the six-player party lobby and results in Chrome | `npm run test:lobby` |
| Create, resume and playtest official categories privately | [Category Builder](category-builder.md) · [Creator workflow](../.agents/skills/trivia-rush-category-creator/SKILL.md) · `npm run category -- status` · `npm run test:category` |
| Browse the question bank, review cards and export a selection locally | [Trivia Rush Studio](QUESTION_STANDARDS.md#trivia-rush-studio) · `npm run studio` and `npm run test:studio` |
| Try the private ten-card Solo host with no live accounts | [Voice playtest](solo-voice-playtest.md) · `npm run voice:playtest` |
| Try the Star Wars category in isolated ten-card sets | [Question standards](QUESTION_STANDARDS.md#star-wars-playtest) · `npm run voice:playtest -- --star-wars=1` |
| Check cached Leda recordings and remaining characters offline | [Full recording bank](solo-voice-playtest.md#full-recording-bank) · `npm run voice:bank` |

For interactive testing, follow [local Supabase development](local-supabase-development.md) and use `npm run dev:local`. A generic file server can load production configuration. Keep database resets and the [sanitised seed](../supabase/seed.sql) local.

For an approved release, check the pull request's latest commit. Compare the [privacy page](../privacy.html) with any shared fields, including standings, records and identity rules. Apply any required forward migrations and matching Edge Functions in dependency order. Verify the [Cloudflare build](cloudflare-dist-deployment.md) against the merged commit. Merging frontend code alone does not apply database migrations. Keep credentials, private exports and test data out of the repository.

## Keep the guides current

Update the relevant rule or design guide in the same change as the feature. Record the reason for a lasting decision, link the merged work in the changelog and close issues with evidence. Historical rollout guides preserve their original dates and assumptions.
