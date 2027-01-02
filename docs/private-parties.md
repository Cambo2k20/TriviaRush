# Private parties · Cross-play

## Playing together

Open **Party** on the website or in the installed web app. In a signed-in Discord server Activity, open **Party → Party code** from the server lobby. Direct messages have no server lobby or Party button. Either client can create a room or enter a friend's code. Cancelling or entering a bad code keeps your server seat. A match starting in that lobby closes the code prompt. Choosing **Server lobby** from a private room leaves the code room and requests membership in the Activity lobby again.

Guests can open Account here. Sign in with a permanent account and choose a nickname. Select **Create party**, then **Copy code**. Friends enter the twelve characters under **Party** and choose **Join party**. Spaces and case are optional. Keep the code within the group. Anyone with it and an eligible account can request a seat. A room expires after an hour without activity.

The same tab can offer **Rejoin last party** for that account when session storage is available. On a different device enter the code again. The latest connection owns the seat. Existing game deadlines and inactivity resets still apply. **Other modes** leaves the party. A private code cannot join a Discord server game.

## Implementation

- The shared entry in `private-party.js` calls `private_party`. A creator and request UUID identify retries. The server limits each account to 12 requests per minute. Invalid codes receive a generic response.
- A separate room UUID and a non-numeric scope keep private seats isolated from Discord. Only the instance named `private` is valid in that scope. The grant follows the room through rematches and cascades on room cleanup. No code goes in a URL or game response.
- `party-rush.js` and `party_rush` handle both paths. The migration rebinds the R6 gameplay membership queries to `party_access`. Preserve this boundary when replacing those functions. Server history, competition, membership renewal and Daily remain Discord-specific. Personal rewards retain existing rules. Discord unlink detaches Discord game records. Account deletion also detaches private results.
- Keep automatic server entry, verified membership and native invites for Discord lobbies. Code rooms never start Discord participant subscriptions or membership renewals. Signing in with Discord on the web does not grant server membership.

## Competitive Party Rush

Only new multiplayer Party Rush games started after the competition migration can qualify. The terminal reveal already has a private grade for each answered question. Count a player who stayed to the finish, has an eligible account and answered at least half the questions. Timeouts and spectators contribute nothing. At least three players must qualify, including a winner with points. Two players can still play. The Climb, Give or Take and solo runs stay out of these boards.

The database counts at most three qualifying finishes per active group per UTC day. A sorted set of qualifying players determines the daily limit across hosts, room codes, rematches and Discord servers. The counter uses a one-way group digest and serialises concurrent updates. It does not stop people controlling several active accounts or rotating groups. Only the eligibility flag and status sit beside each saved result. A failed optional standings write leaves the game and rewards intact.

**Global** ranks eligible players for this UTC week. **Friends** filters to the viewer and accepted friends before ranking. A block removes the pair from each other's public boards. Return only game aliases, equipped public looks and aggregate statistics. Do not send contact details, account numbers, Discord identifiers, codes, room information or player rosters. **Server** uses the existing verified membership check and independent eligibility rules.

The lobby explains eligibility. Final results show the reason a game missed Global and Friends, or the player's movement for the completed game. The result lookup requires a participating account and the active final step. A new round invalidates that step. Keep votes and polling active while readers expand the weekly tables.

## Cross-play release checks

Run `node scripts/party-ranked-test.mjs`, `node scripts/rankings-db-test.mjs`, `npm run test:cloudflare`, `node scripts/private-party-test.mjs --browser` and `node scripts/web-lobby-layout.mjs`. The browser fixture intercepts networking and simulates Discord. Check both hosting directions in native Discord and a separate browser before release.

Apply `20270102095611_rankings_windows.sql` then `20270102102951_party_crossplay_rankings.sql` with the matching client. No Edge Function or new Discord scope is required. Historical private games are never backfilled.

## Original Phase 1 integration checks

Run `npm run build:cloudflare` followed by `node scripts/private-party-test.mjs --browser`. This uses disposable PGlite data, synthetic estimates, a phone-sized host and a desktop joiner. Run `npm run test:baseline`, `npm run test:frontend` and `npm run test:lobby` for regressions.

After approval, back up the schema and verify R6 is present. Apply migration 46 from the README during a quiet period because replacing foreign keys locks the party tables. Publish the matching web assets afterwards. No Edge Function or feature switch changes. Test a Discord auto-join, a separate private game, host change, rejoin and rematch on real devices. If rollout fails, restore the previous client and revoke authenticated execution of both admission functions to prevent new admissions. Keep existing grants and saved results intact. Correct any database issue with a forward migration.
