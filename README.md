# Trivia Rush

Trivia Rush is a browser-based trivia game with 14 controlled question categories, solo rush games, live duels, turn-based challenges, leaderboards and opt-in notifications.

## Current state

- 1,450 sourced questions across 14 categories. History and Science each have 125 cards. The other categories each have 100.
- Server-owned question order, clocks, answer validation, streaks and scoring.
- Solo, live 1v1 and asynchronous turn-based play. New rounds favour unseen questions, then older ones. Live duels deal the deck at join so both players’ histories count.
- Answer choices shuffle once per round and stay fixed through retries and reconnects. Both players in a duel see the same options.
- Misses and passes reveal the correct answer. The results screen offers a private review with misses first. Solo results show XP, level progress and a comparison with your previous best.
- Permanent accounts, friend requests, private match history and filtered rankings.
- Installable PWA with in-app notifications and optional Web Push.
- Global and category progression are implemented and covered across solo, live-duel and turn-based flows.

## Discord parties

Open Trivia Rush in a Discord server to join the party for that Activity instance. The game handles a saved Solo game, duel or nickname prompt first. The first active player hosts. If the host leaves or loses connection, another player takes over. Select **Other modes** to go Home and **Party Rush** to rejoin from Home or Online. Guests, direct messages and the standalone site keep the regular menu.

**Party Rush** supports 2–16 players. Choose **Sit out** to watch. Late arrivals watch until the next game. Players take turns picking one of three categories, with an automatic pick after 12 seconds. Each of five rounds has three questions in a different category. Everyone sees the same choices and has 15 seconds per question. Answers lock on the first tap and appear together when everyone answers or time runs out.

A correct answer earns 100 points plus up to 100 for speed. The fastest correct answer earns another 25 and every third consecutive correct answer earns 50. Ties share places. Each round shows the standings and the final screen gives awards. The host can return everyone to the lobby or wait for the automatic return after 30 seconds. Scores belong to this party game and do not award XP or affect existing leaderboards.

The server checks linked Discord membership using the same permission as Daily. The Discord SDK supplies the Activity instance ID to separate parties within that server. The database checks server membership, not presence in the specific instance. Players see game aliases and levels by default. Shared handles and available Discord avatars respect the account sharing setting. The client polls for updates while the party is open. An hourly job removes rooms idle for more than an hour.

**The Climb** is planned for 3C. Its 12 question values are 10, 20, 50, 100, 250, 500, 1,000, 2,000, 5,000, 10,000, 50,000 and 100,000. [The ladder](data/climb-ladder.json) is reserved for that release. Only Party Rush is selectable in the shared lobby for now.

## Daily server challenge

Open **Daily server challenge** from Home or Online inside a Discord server. Each server gets five shared questions per UTC day. Players can resume their single attempt until midnight UTC. The first player to start creates the shared question set for that server.

Each new challenge gives you 15 seconds per question. The timer continues if you disconnect. Once you lock in an answer or time expires, read the correct answer and choose **Next question** to start the next timer. Correct answers earn 100 points plus up to 20 for speed. The leaderboard ranks by correct answers, then points, then shortest total answering time. Exact ties share a place. Use **Copy result** to share a spoiler-free score and emoji grid. The game never posts it automatically.

Finish to see the question the most players missed. Yesterday’s recap is available before starting today’s round.

Opening this mode can ask for Discord’s `guilds.members.read` permission. The `discord-auth` Edge Function checks membership for the current server and matches it to the player’s linked Discord account.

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

```bash
npm install
npm test
```

`npm test` validates the question bank, executes the authoritative database flows with PGlite and runs the frontend smoke suite.

For a Docker-backed local database and a frontend that is safely wired to it,
follow `docs/local-supabase-development.md`. The local server injects local
public credentials at runtime and cannot silently fall through to production.

## Database deployment

Apply the following migrations from `supabase/migrations/` in order on top of Phase 1 before publishing the frontend.

1. `20261218011857_gameplay_and_daily_rounds.sql` adds saved card order, shared draws and completed-round review.
2. `20261218011901_timed_server_challenge.sql` adds timed play for newly created server days. Existing packs keep the original one-point, untimed rules for everyone until midnight UTC.
3. `20261218011905_rebalance_question_choices.sql` preserves dealt cards and updates 158 question records. It stops if the existing question text or choices differ from the expected bank.
4. `*_party_rush.sql` creates private party state, the authenticated party operation and idle cleanup. It reuses the existing `discord-auth` server membership check.

Publish the frontend immediately after the database changes. Relaunch any open Discord Activities to load the new lobby. Existing results do not need a backfill. Use `supabase/seed.sql` only when setting up a fresh local database.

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
