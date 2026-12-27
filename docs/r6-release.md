# R6 release

Run `npm run build:cloudflare` then `node scripts/r6-release-test.mjs --browser` with Chrome installed. These checks use an in-memory database, synthetic cards and simulated Discord identity. Use a separate local database to validate the authorised card batch. No real credentials or live purchases are required.

1. Verify the previous release source, static build, Edge Functions and a protected snapshot of player and game data. Record existing account, question, score and wallet totals.
2. Apply the five migrations in filename order from estimate_rules through estimate_history. Do not replay seeds or older migrations. Existing sign-in, notifications and spending settings stay in place.
3. Publish the app from the reviewed tree. Verify the live scripts and styles, artwork, collection and Discord proxy. Load the approved batch into trivia_private.estimate_cards in one transaction after validation. Fewer than five active cards keeps the third mode hidden.
4. Compare the saved totals and verify server-side grading, access restrictions and catalogue. Complete a fresh Discord session with real members for final device testing.

For rollback, retire the affected numerical cards to prevent new games, allow existing matches to finish, and redeploy the saved previous build or revert the release commit. Retain the additive tables, wallet receipts and all later player activity. If a server fix is required, use a forward migration. Never overwrite live player data from a snapshot without reconciling newer activity.
