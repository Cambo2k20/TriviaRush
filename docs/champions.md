# Category champions

## Player journey

Open **Collection → Champions** from the main menu. Each card shows progress towards Level 2 (100 XP) in its own category and links to mastery until eligible. Leave any Party before challenging a champion. The player starts with three hearts against six boss health. One hit deals one damage. A second consecutive hit deals two and consumes the bonus. A miss or timeout costs a heart and clears the bonus. Defeat the champion within seven turns. Each question has a 15-second server deadline. Reading feedback between questions is untimed.

A standard win permanently grants Pangaea or Jade Viper. Select **Caldera** on Pangaea’s card or **Marble Oracle** on Medusa’s. Level 5 (1,000 XP) in Geography or Mythology respectively opens that quiz even if the standard portrait is still locked. Complete all seven questions and score at least 6/7 to unlock the selected variant. Each question has a 15-second deadline. No streak bonuses apply. A timeout counts as a miss.

Each portrait is earned independently. Either portrait counts towards its champion’s slot. Owning all four portraits counts as two champions. Equip a reward immediately or through My Look. Rematches give no additional reward. Battles never spend coins or change the main question pool, game results, rankings, XP or wallet. Keep earned legacy portraits, purchases and matching sets available to their owners. Retire unearned portrait goals and keep existing title goals.

## Server boundary

The same-origin arena uses the current Collection frame. The parent checks the session before and after each call. The authenticated `champion_battle(p_args jsonb)` function uses the permanent player identity, the enabled rule and the saved category XP. It takes the same per-player transaction lock as Collection. Send `portrait_pangaea` or `portrait_medusa_jade` for a standard battle. `portrait_pangaea_caldera` and `portrait_medusa_marble` route to `trivia_private.champion_quiz`. Each player has an independent deadline, receipt, score and draw history per champion bank in `trivia_private.variant_attempts`. The retired `portrait_medusa` cannot start either challenge.

| Action | Request | Result |
|---|---|---|
| start | type only | New question or existing open turn with the remaining clock and hit history |
| answer | turn key and slot 0–2, or −1 to concede | Grade, explanation, progress and outcome. A repeat for the same turn returns its receipt |
| next | graded turn key | Next turn when neither side has finished |

A late choice always misses. Only the server deals cards and awards the portrait. An interrupted player can return to Collection to confirm a win. Reopening an unexpired question preserves its deadline. Starting again after expiry or a graded turn starts another fight. The standard battle row keeps the 84-card cycle and the last 14 dealt IDs across fights, reloads and devices. Prefer easy, medium, medium, hard, easy, medium, hard. If a tier runs out, prefer an unseen card over a repeat. No answer key, card ID or explanation is returned before grading.

The quiz draws medium, hard, medium, hard, medium, hard, hard from its champion’s private bank. Exhaust each tier before repeating any of its questions. Avoid the last 14 quiz draws when starting a new cycle. The standard battle has independent history, so questions can appear in both challenges.

## Pangaea activation · approved release only

1. Recheck the combined migration order and back up the existing portrait rules and private goal state. Apply `20270102095037_pangaea_champion.sql` after the private award goal migration. The empty schema leaves the original Collection active. No Edge Function change.
2. Deploy the matching allowlisted client. Verify the unchanged Collection before activation. The arena is a separate document. Its WebP art loads on demand.
3. With the reviewed private source outside the checkout, run `node scripts/champions/prepare-bank.mjs <absolute-private-draft-path>`. It checks the content digest and stable IDs and creates a single-use `pangaea-private.sql` beside that input. Keep this file and its contents out of Git, build artefacts, screenshots, tickets and CI logs. An existing output is never overwritten. Use the verified private file if already prepared.
4. In the expressly approved environment, execute the private transaction once as the database owner using the team's private SQL channel. It inserts the separate bank, validates 24 easy, 36 medium and 24 hard cards, retires old acquisition rules, clears retired portrait goals and adds the Pangaea rule in one commit. There is no change to the public question seed. Open a fresh Collection to receive the new catalogue.
5. Verify the lock at 99 XP, eligibility at 100 XP, a timeout, rematch, cross-device ownership, equip and public portrait. Check an existing owner and a new account, including portrait-free My Look, Party restrictions, account switching and interrupted requests. Check actual Discord clients and physical devices before broad rollout.

For an incident, set the Pangaea rule's `enabled` field to false in the approved environment to block battle calls. Keep ownership, receipts, cards and rotation history. Roll back a faulty client independently. For a full catalogue rollback, restore the saved legacy rules and reconcile affected goals with subsequent player choices. Do not delete the Pangaea rule or stored unlocks, which the Collection evaluator uses to retain the portrait. Do not rerun activation to recover.

## Medusa activation · approved release only

1. Apply `20270102111526_medusa_champion.sql` then `20270102113857_marble_oracle_quiz.sql` before activation. The second migration updates the owner-only activation function, adds private quiz storage and routes the public `champion_battle` RPC by portrait. The Collection RPC stays unchanged.
2. Deploy the matching static build. Verify Pangaea is active. On a fresh installation activate Pangaea first. Until Medusa is activated, the single-card view remains available.
3. Run `node scripts/champions/prepare-bank.mjs <private-folder>/medusa_boss/draft.json` outside public CI, or use the previously prepared matching private SQL. The helper verifies the approved payload digest and all 84 stable IDs before writing `medusa-private.sql` alongside the draft. Do not upload this file or log its contents.
4. With separate release approval, apply that transaction once through the private database channel. Its insert and activation succeed together. No public seed, voice, Edge Function or environment changes.
5. Reopen Collection. Check Mythology at 99, 100, 999 and 1,000 XP independently of Geography. Verify that beating Medusa awards only Jade Viper. Check separate deadlines, a 5/7 loss, a 6/7 win after seven answers, rematches, both equips, profile and independent Pangaea progression. Test a legacy Medusa owner and a second signed-in device.

For recovery set `enabled` to false on each affected rule (Jade battle, Marble quiz or both) to stop calls and restore the previous client if needed. A disabled rule still appears in Collection. Preserve both rules, cards, receipts and ownership. Use a forward migration for corrections.

## Caldera activation · approved release only

1. Apply `20270102124158_caldera_champion.sql` after the Marble Oracle migration. It renames the existing quiz table and function and keys attempts by player and bank. The public RPC signature stays the same. Existing turns and ownership carry forward.
2. Deploy the matching static client. Confirm Pangaea is active. The migration alone leaves Caldera hidden.
3. With release approval, run `select trivia_private.activate_caldera();` as the database owner. It validates Pangaea’s existing 84 cards and adds the Geography quiz rule. No bank import, public seed, Edge Function or environment change is required. Repeating activation leaves a disabled rule disabled.
4. Reopen Collection. Check Geography at 999 and 1,000 XP, a 5/7 loss, a 6/7 unlock and a rematch. Switch between Caldera and Marble Oracle with open turns, verify the remaining time and confirm the equipped look on a second device.

For recovery, set `enabled` to false on `portrait_pangaea_caldera` to block quiz calls. The card remains visible to clients that support it. Keep the saved attempts, rule, ownership and bank. Revert the static client independently if needed.

## Verification

Run `node scripts/champions/test.mjs` for the isolated PostgreSQL checks. Run `npm run build:cloudflare` then `node scripts/web-lobby-layout.mjs` for Chrome using synthetic cards and accounts. The latter exercises the database functions through a simulated transport at desktop and phone widths. It does not contact Discord or a hosted database.
