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

## R2 rollout

Install the [four R2 migrations](../README.md#database-deployment) in order, after R1. Deploy the client after the database. No new Edge Function, client permission or external service is needed. The migration itself creates no paying version. The first paying version covers every permanent account on that database, so use an isolated database for a private pilot.

Check the current setting as the database owner. A fresh R1 upgrade should still report version 1 and false.

```sql
select version, rates <> '{}'::jsonb as earnings_enabled
from trivia_private.wallet_rules order by version desc limit 1;
```

For an approved pilot use `select trivia_private.set_earnings_enabled(true);`. To pause new earnings use `select trivia_private.set_earnings_enabled(false);`. Repeating the same setting leaves the version unchanged. A pause creates a new empty ruleset. Games in progress and pending credits still use their pinned version. Keep the retry job running. The setting does not enable purchases.

- The [payout rules](GAME_DESIGN.md#rush-coins) use accepted actions. Seat counters reset at a new start and survive reconnection. Explicitly leaving sets a flag that persists until the next start.
- One unique claim per profile, mode and UTC date protects Daily packs and first Rush wins across servers. A pending completion retains its claim. Daily uses the pack date. Multiplayer Rush uses the finish date.
- Results return a private `reward` only for the caller's completed run on a paying version. It includes the confirmed total, line items, pending status and a short reason code for a zero payout. The Climb previews come from the pinned rates. Older clients may ignore all new fields.
- The Solo and duel validation routines now live in the private schema. The public functions keep their original arguments. When changing game logic, update the private implementation and keep the caller-specific result wrapper.

Run `npm run test:baseline` for the R1 upgrade, payout pause, retry, cross-account checks, both duel formats and the complete Climb ladder. Run `npm run test:solo-cron` for separate PostgreSQL sessions competing for the first Daily and first win. Run `npm run test:frontend` and `npm run test:lobby` for receipts, sharing and layout checks. Use the [Discord pilot checklist](KNOWN_ISSUES.md#verify-in-discord) before a wider release. After activation, confirm the scheduler, pending count and reconciliation using the R1 checks above.

## R5 goal bonuses

Follow the [R5 rollout](achievements.md#rollout) after R4. The owner controls goal payments separately. The three ledger reasons are `goal_play`, `goal_knowledge` and `goal_together`. A preview completion pays zero permanently. The existing wallet retry job also handles delayed achievement events and goal claims. Keep original match and bonus receipts together when reconciling a balance.

## R4 rollout

Apply the [shop migration](../supabase/migrations/20261225074614_coin_shop.sql) after R3, then publish the client. No Edge Function or scheduled job changes are needed. The initial spending setting is false. Applying the migration again preserves the existing setting, prices and ownership. Never change R2 rates to open the shop.

Check the catalogue and ledger as the database owner. At launch expect 12 available items across four slots and zero discrepancies. Each shop debit should have one owner and one receipt.

```sql
select spending from trivia_private.shop_settings where singleton;
select slot, count(*) from trivia_private.shop_items where available group by slot;
select count(*) from trivia_private.wallet_discrepancies();
select count(*) as unmatched_debits
from trivia_private.wallet_entries e
left join trivia_private.shop_purchases p on (p.player_id,p.receipt_id)=(e.player_id,e.id)
where e.kind='purchase' and e.reason like 'shop\_%'
  and e.reason is distinct from ('shop_' || p.item_id);
```

After spending approval, run `update trivia_private.shop_settings set spending=true where singleton returning spending;` as the owner. Use `false` to pause new purchases. Refresh the shop to read the new setting. A pause leaves match earnings, receipts, previews, equipment and free defaults intact. A problem with a debit calls for reconciliation and a forward fix. Preserve receipts and ownership.

- **Purchases** use the wallet lock shared with rewards. The server checks ownership, the switch, the current price and the balance. A stale quote requires confirmation again. Retry an uncertain response with the same item, price and request ID. Opening the shop again reads the server’s current collection.
- **Retirement** uses `available=false` on the catalogue row. Keep the ID, slot and client artwork for owners. Only the selected asset keys can accompany a visible alias in a verified lobby.
- **Checks** include the [database and native races](../scripts/coin-shop-test.mjs), [Account against migrated SQL](../scripts/shop-ui-test.mjs) and [shop controls in Chrome](../scripts/shop-layout-test.mjs). Run `npm run test:baseline`, `npm run test:solo-cron` and `npm run test:lobby` on disposable fixtures. Follow up with the [Discord pilot](KNOWN_ISSUES.md#verify-in-discord).

### Shared player header

The authenticated `get_my_player_card()` read combines the current player’s balance, existing global progression and equipped appearance. `get_visible_player_looks(bigint[])` reads at most 50 public account numbers at once and returns only equipped cosmetics and title; blocked, deleted, banned and anonymous profiles are excluded. Neither function writes to the ledger or changes earning rules. The client refreshes after confirmed collection changes and existing reward receipts, never increments an estimated balance.
