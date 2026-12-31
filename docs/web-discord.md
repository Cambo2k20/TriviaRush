# Website Discord sign-in

[IDEA-001](https://github.com/Cambo2k20/TriviaRush/issues/126) uses the same player as the Discord Activity. The website requests only `identify`. Consent to join a server game is separate.

## Player choices

- **Account → Continue with Discord** restores the linked player. The website resolves the verified Discord user ID. It never guesses a match from an email, handle or alias.
- If the Discord ID is new, the player can confirm a new account or sign in with email first and link an existing player. Guest results remain separate. No player is created just by opening the consent screen.
- **Account → Link Discord** shows the verified username and destination player. The holder confirms their current Trivia Rush password directly with Supabase Auth. The temporary password session is closed locally. The original profile, number, login and wallet stay in place.
- An existing link on either side blocks reassignment. Keep both profiles. Unlink requests still go through Privacy & safety. Never transfer progress as a side effect of authentication.

## Rollout

1. Preserve the existing application redirects and register exactly `https://playtriviarush.com/discord-return.html` in the Discord application. Keep the app confidential. The existing server-only Discord settings are shared with Activity authentication. No Discord email or guild scopes are needed.
2. Back up the production source and Worker assets. Apply `20261231022700_discord_web_confirmations.sql`. Verify RLS, no grants to anon or authenticated and service-only insert, select and delete. The only new table contains expiring confirmation digests. No account backfill is needed.
3. Deploy `discord-web-auth` with `_shared/discord-player.ts`. The handler validates the Supabase bearer with Auth on every POST, including anonymous sessions, and checks the caller ID against the initiating player. It performs its own authentication. The original Activity exchange keeps its API and does not require redeployment for this release.
4. Run `npm run test:edge`, `node scripts/web-discord-db.mjs`, `npm run build:cloudflare` and `node scripts/web-discord-browser.mjs`. Release the client after server checks. Compare the website, callback assets, Worker and Activity build against the tested distribution.
5. Use consenting test players for real Discord authorisation, denial, email linking, conflicts and a return on a phone. Compare the player number, wallet, friends and Daily history across the website and Activity. Simulated checks do not prove provider configuration or iOS behaviour.

## Boundaries and recovery

The browser uses random state and PKCE S256, a fixed redirect and a ten-minute local limit. The callback clears its query immediately and loads no external services. An installed app can have a separate browser store. A private return code is bound to the original waiting game by state and the verifier. Never share or log the code. When the original game has been closed, restart from Account.

Only the service can issue a confirmation digest bound to the verified Discord identity, operation, random ticket and current user. A conditional delete claims it once within five minutes. A new issue clears expired digests. Linking additionally checks for a verified email, a recent password authentication and outstanding privacy requests. The two unique indexes on `discord_links` settle concurrent claims. An insert conflict cannot reassign a player.

To withdraw the feature, restore the preceding Worker or a targeted revert if main has moved. Disable only the new website exchange if needed. Preserve the existing Activity exchange, profiles, links, progress, account requests and earlier redirects. The empty or expired confirmation store can remain in place. No database restore is required.
