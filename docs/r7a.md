# Party and timed Solo recovery · R7A

[Released on 30 December](https://github.com/Cambo2k20/TriviaRush/pull/131) for [FIX-001 through FIX-004](https://github.com/Cambo2k20/TriviaRush/issues/126). The steps below document the original rollout.

## Player behaviour

- **Party compatibility.** Rush and The Climb remain available in mixed lobbies. Give or Take appears when every ready player has a working estimate screen and the server has enough cards. A spectator may sit out. An older app must reopen before joining an estimate game. It cannot take over a healthy connection.
- **Missing game screen.** The Party shell can close a broken estimate dialog without using its controls. It checks the screen after 1, 2 and 4 seconds, then stops. Retry, a completed module load or reopening can recover the latest state. A recovery request only joins or reads. The server clock keeps running.
- **60-second Solo.** A tap or Pass locks one selection and request ID for that account, round and position. Two writes can each wait up to 1.8 seconds, with a 250 ms pause. A missing or replayed reply leads to a current-position read. The game observes the server's next-question time and original end. A hung write permits only the same choice until resolved. If two reads fail, **Check round** reads again. Account changes and the end of a round invalidate delayed work.
- **Give or Take.** The final lock used to rely on someone polling after the guesses phase. A spectator arriving after 16 seconds, the two-minute reset or hourly cleanup could discard the pending grades. Unreleased fifth guesses and partial fifths with an accepted lock survive those paths. Earlier abandoned questions stay abandoned. A deliberate Leave retains its early-exit semantics. Unlink and deletion still remove the identity.

## Database and client order

1. Verify the current deployed versions and take a restorable backup. Apply `20261230163500_settle_final_estimates.sql` first. It preserves private and Discord admission in `party_request`, guards `estimate_leave` and the existing hourly cleanup, and reuses `estimate_turn` for grading and archival. The job takes at most 64 due rooms every five seconds using row locks and skips busy rooms. An exception rolls back only that room. A partial fifth must still spend two seconds in guesses before release. Check the two jobs below before continuing.
2. Apply `20261230163600_party_estimate_capability.sql` after allowing ongoing Give or Take games to finish. Check for active rooms below and postpone the cutover if people are playing. Older v2 clients cannot be distinguished reliably. After migration they can continue Rush and Climb. For an in-flight estimate, reopen on the current client with the same identity. An authorised join restores the seat and accepted entries. Pending fifths remain protected independently.
3. Publish the matching frontend and relaunch Activities. The new client sends `p_pick=-701` only on `v2:join` and `v2:view` after the renderer and controls are ready. An older server ignores that unused field and cannot enforce compatibility. Verify the migrated database before relying on this protection. No public RPC signatures, answer banks, Edge Functions, economy rules or feature switches change.

`party_route` binds readiness to the authenticated seat and current connection. `estimate_ballot`, `estimate_start` and `estimate_rematch` recheck it. The host cannot silently start with a smaller roster after waiting for a deck. A replacement needs fresh consent. Unsupported actions return PT410 and stale votes or roster changes return PT409. The marker conveys no permission to join a room.

## Checks and recovery

Use aggregate checks from a trusted database session. Both jobs should be active. Investigate repeated failures or a growing queue. On an otherwise idle database a fully locked game should archive within 15 seconds of the guesses deadline. Contention or repeated failures can lengthen that interval.

```sql
select jobname, schedule, active from cron.job
where jobname in ('settle-final-estimates', 'clear-idle-activity-parties');

select count(*) as in_play from trivia_private.party_rooms
where phase in ('estimate_question','estimate_guesses','estimate_reveal','estimate_final')
  and touched > now() - interval '2 minutes';

select count(*) as overdue, max(now()-p.expires_at) as oldest
from trivia_private.party_rooms p
where p.expires_at < now() - interval '15 seconds' and trivia_private.estimate_pending(p);
```

If the scheduler stalls, inspect its job history and repair the failing pass. The owner can rerun `select trivia_private.settle_final_estimates()` safely. Keep pending rooms and archives intact. For a frontend regression, restore the previous static build. That build can play Rush and Climb but cannot advertise estimate readiness. Restore the tested client before resuming estimates. Retain the settlement guards and use a reviewed forward database repair. Never replay a seed over existing data.

## Repeatable verification

- `npm run test:r7a` runs synthetic database checks including populated upgrade, mixed clients, solo and group results, a failed archive, rejoin, rematches and private access.
- `npm run build:cloudflare` then `npm run test:lobby` exercise the shipped client, blocked scripts, render failures, retry limits, lost replies and hanging requests. The fault tests use local SQL and simulated accounts.
- `npm run test:solo-cron` provisions disposable native PostgreSQL with pg_cron. It waits for real executions and overlaps transactions for settlement, lobby admission and Solo.
- Verify a real Discord call, a second device, iPhone and Android. Include stale tabs, backgrounding during the fifth answer, rotation, returning to a private room and replay. Track these separately from synthetic sessions.
