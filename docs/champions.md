# Pangaea · Geography champion

## Player journey

Open **Collection → Champions** from the main menu. Before Geography Level 2 the card shows progress towards 100 XP and a link to mastery. Leave any Party before challenging Pangaea. The player starts with three hearts against six boss health. One hit deals one damage. A second consecutive hit deals two and consumes the bonus. A miss or timeout costs a heart and clears the bonus. Defeat Pangaea within seven turns. Each question has a 15-second server deadline. Reading feedback between questions is untimed.

Victory permanently grants the portrait. Equip it immediately or through My Look. Rematches give no additional reward. Battles never spend coins or change the main question pool, game results, rankings, XP or wallet. Keep earned legacy portraits, purchases and matching sets available to their owners. Retire unearned portrait goals and keep existing title goals.

## Server boundary

The same-origin arena uses the current Collection frame. The parent checks the session before and after each call. The authenticated `champion_battle(p_args jsonb)` function uses the permanent player identity, the enabled rule and the saved Geography XP. It takes the same per-player transaction lock as Collection. Each request includes `champion: "portrait_pangaea"`.

| Action | Request | Result |
|---|---|---|
| start | type only | New question or existing open turn with the remaining clock and hit history |
| answer | turn key and slot 0–2, or −1 to concede | Grade and explanation for that card, health, streak and outcome. A repeat for the same turn returns its receipt |
| next | graded turn key | Next turn when neither side has finished |

A late choice always misses. Only the server deals cards and awards the portrait. An interrupted player can return to Collection to confirm a win. Reopening an unexpired question preserves its deadline. Starting again after expiry or a graded turn starts another fight. The bounded row keeps the 84-card cycle and the last 14 dealt IDs across fights, reloads and devices. Prefer easy, medium, medium, hard, easy, medium, hard. If a tier runs out, prefer an unseen card over a repeat. No answer key, card ID or explanation is returned before grading.

## Approved release only

1. Recheck the combined migration order and back up the existing portrait rules and private goal state. Apply `20270102095037_pangaea_champion.sql` after the private award goal migration. The empty schema leaves the original Collection active. No Edge Function change.
2. Deploy the matching allowlisted client. Verify the unchanged Collection before activation. The arena is a separate document. Its WebP art loads on demand.
3. With the reviewed private source outside the checkout, run `node scripts/champions/prepare-bank.mjs <absolute-private-draft-path>`. It checks the content digest and stable IDs and creates a single-use `pangaea-private.sql` beside that input. Keep this file and its contents out of Git, build artefacts, screenshots, tickets and CI logs. An existing output is never overwritten. Use the verified private file if already prepared.
4. In the expressly approved environment, execute the private transaction once as the database owner using the team's private SQL channel. It inserts the separate bank, validates 24 easy, 36 medium and 24 hard cards, retires old acquisition rules, clears retired portrait goals and adds the Pangaea rule in one commit. There is no change to the public question seed. Open a fresh Collection to receive the new catalogue.
5. Verify the lock at 99 XP, eligibility at 100 XP, a timeout, rematch, cross-device ownership, equip and public portrait. Check an existing owner and a new account, including portrait-free My Look, Party restrictions, account switching and interrupted requests. Check actual Discord clients and physical devices before broad rollout.

For an incident, set the Pangaea rule's `enabled` field to false in the approved environment to block battle calls. Keep ownership, receipts, cards and rotation history. Roll back a faulty client independently. For a full catalogue rollback, restore the saved legacy rules and reconcile affected goals with subsequent player choices. Do not delete the Pangaea rule or stored unlocks, which the Collection evaluator uses to retain the portrait. Do not rerun activation to recover.

## Verification

Run `node scripts/champions/test.mjs` for the isolated PostgreSQL checks. Run `npm run build:cloudflare` then `node scripts/web-lobby-layout.mjs` for Chrome using synthetic cards and accounts. The latter exercises the database functions through a simulated transport at desktop and phone widths. It does not contact Discord or a hosted database.
