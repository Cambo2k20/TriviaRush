# Rush Coins

[Roadmap](ROADMAP.md) · [Decisions](DECISIONS.md) · [Migration order](../README.md#database-deployment)

## R1a · Private storage

A permanent profile starts at zero. The database creates its balance row on the first transaction. Linking or unlinking Discord leaves the profile's balance intact. Deleting the profile removes its wallet and private history. No earlier game is replayed.

Only the database owner can post entries. The [storage migration](../supabase/migrations/20261225060100_wallet_storage.sql) denies client table access and keeps the posting function private. Each entry records an opaque source UUID, reason, amount, rule version and server timestamp. Keep Discord identifiers, player names, questions and answers out of these records.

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
