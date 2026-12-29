# Private parties · Phase 1

## Playing together

Open **Party** on the web or the installed web app. Guests can open Account here. Sign in with a permanent account and choose a nickname. Select **Create party**, then **Copy code**. Friends enter the twelve characters under **Party** and choose **Join party**. Spaces and case are optional. Keep the code within the group. Anyone with it and an eligible account can request a seat. A room expires after an hour without activity.

The same tab can offer **Rejoin last party** for that account when session storage is available. On a different device enter the code again. The latest connection owns the seat. Existing game deadlines and inactivity resets still apply. **Other modes** leaves the party. A private code cannot join a Discord server game.

## Implementation

- The web entry in `private-party.js` calls `private_party`. A creator and request UUID identify retries. The server limits each account to 12 requests per minute. Invalid codes receive a generic response.
- A separate room UUID and a non-numeric scope keep private seats isolated from Discord. Only the instance named `private` is valid in that scope. The grant follows the room through rematches and cascades on room cleanup. No code goes in a URL or game response.
- `party-rush.js` and `party_rush` handle both paths. The migration rebinds the R6 gameplay membership queries to `party_access`. Preserve this boundary when replacing those functions. Server history, competition, membership renewal and Daily remain Discord-specific. Personal rewards retain existing rules. Discord unlink detaches Discord game records. Account deletion also detaches private results.
- No cross-play, Discord sign-in on the website, automatic contact invitations or changes to the default Home in this phase.

## Integration checks

Run `npm run build:cloudflare` followed by `node scripts/private-party-test.mjs --browser`. This uses disposable PGlite data, synthetic estimates, a phone-sized host and a desktop joiner. Run `npm run test:baseline`, `npm run test:frontend` and `npm run test:lobby` for regressions.

After approval, back up the schema and verify R6 is present. Apply migration 46 from the README during a quiet period because replacing foreign keys locks the party tables. Publish the matching web assets afterwards. No Edge Function or feature switch changes. Test a Discord auto-join, a separate private game, host change, rejoin and rematch on real devices. If rollout fails, restore the previous client and revoke authenticated execution of both admission functions to prevent new admissions. Keep existing grants and saved results intact. Correct any database issue with a forward migration.
