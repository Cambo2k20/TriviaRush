# Rush Coins

[Roadmap](ROADMAP.md) · [Decisions](DECISIONS.md) · [Migration order](../README.md#database-deployment)

## R1a · Private storage

A permanent profile starts at zero. The database creates its balance row on the first transaction. Linking or unlinking Discord leaves the profile's balance intact. Deleting the profile removes its wallet and private history. No earlier game is replayed.

Only the database owner can post entries. The [storage migration](../supabase/migrations/20261225061534_wallet_storage.sql) denies client table access and keeps the posting function private. Each entry records an opaque source UUID, reason, amount, rule version and server timestamp. Keep Discord identifiers, player names, questions and answers out of these records.

- Rewards use a positive amount and one entry per player, source and reason. A purchase has one negative amount per request. A retry must match the original request.
- The wallet lock serialises balance changes. An invalid entry rolls the balance change back. A purchase cannot overdraw a wallet.
- Use a new version to change rates. The initial version contains no earning rules. No shop or purchase endpoint is available in R1.

## Reconciliation

After applying the migration, run the following as the database owner. Expect zero rows. Never copy player identifiers into public logs or bug reports.

```sql
select * from trivia_private.wallet_discrepancies();
```

Investigate any difference before further posting. If a recorded payment was incorrect, post an adjustment referencing the original entry on the same wallet, using one stable correction request ID. If the stored balance alone is wrong, repair it under a wallet lock from the ledger total after reviewing the cause. An adjustment changes both totals and cannot fix a mismatch between them.

Run `npm run test:baseline` for the [storage tests](../scripts/wallet-storage-test.mjs), including duplicate debits, role restrictions, linked corrections, account deletion and a deliberately introduced balance discrepancy in a rolled-back fixture.

## R1b · Completion and recovery

Apply the [settlement](../supabase/migrations/20261225061612_wallet_settlement.sql) and [game events](../supabase/migrations/20261225061622_wallet_game_events.sql) migrations in that order before publishing the frontend. The new RPC takes no player ID. A permanent player opening **Account → Rush Coins** gets their own balance, pending flag and up to ten recent transactions. The client clears the view on account changes and discards late replies.

| Mode | Rules selected | Completion saved |
| --- | --- | --- |
| Timed Solo | New active run | First completed session for that run |
| Live duel | Guest joins and countdown begins | Completed match for each participant |
| Turn-based challenge | Challenger starts their turn | Completed match after both turns |
| Daily | First creation of the attempt | First transition to finished |
| Solo and group Party Rush | New start time in a room | Last reveal, including a two-round sweep |
| Solo and group Climb | New start time in a room | Bank or terminal reveal |

Solo and duel IDs identify their own games. A new daily attempt or party start gets a random internal ID. A rematch replaces that ID. Keep the original version during a retry, reconnect or second turn. Old, unversioned games are skipped. Guests, spectators and late observers have no completion. Retain the original playing seats through network loss.

A completion records that a game ended. It may include a timeout or a forfeit and does not imply eligibility for future rewards. R1 passes empty units and makes no entry for a zero award. R2 must check participation, outcome and award eligibility on the server before passing any units. Never turn match points directly into wallet credits.

The transaction that finishes a game also records its completion. The credit step runs inside a subtransaction. If any reason fails, the whole credit batch rolls back and the private completion stays pending. The retry job runs once a minute using the existing pg_cron extension. Each pass takes up to 50 due records. Failed attempts back off to one retry every 64 minutes. Opening Account only reads the result.

### Deployment checks

Check these queries as the database owner. The job should be active. Investigate repeated errors by SQLSTATE without exporting player or match details. In R1, expect no outstanding credits and no changes to previous balances.

```sql
select active, schedule from cron.job where jobname = 'retry-wallet-completions';
select last_error_code, count(*), min(retry_at) from trivia_private.wallet_completions
where settled_at is null group by last_error_code;
select count(*) from trivia_private.wallet_discrepancies();
```

If retries fail repeatedly, pause the job with `select cron.unschedule('retry-wallet-completions');`, repair the cause and restore it with `select cron.schedule('retry-wallet-completions','* * * * *','select trivia_private.retry_wallet_completions()');`. Do not delete pending rows, grant credit by hand or rewrite the captured rates. A frontend rollback can leave the compatible database changes in place.

### Verification

- `npm run test:baseline` exercises all eight mode paths and an interrupted posting, including a retry after a rule change.
- `npm run test:frontend` exercises the private panel, account changes and stale results. In Discord, check a permanent account, switch to a guest and return. Only the permanent account should see the panel.
- `npm run test:solo-cron` checks the scheduled retry on a disposable PostgreSQL database, then uses separate connections to race repeated credits, different credits and competing purchases.
