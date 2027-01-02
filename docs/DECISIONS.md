# Trivia Rush decision log

## Friends and invitations · pending integration

Friends owns discovery and requests. Duels owns game setup. The Friends button retains the unread count and leads to notification preferences. Name discovery requires consent. Sharing exposes a random reference to a player card, with no automatic request, friendship or admission.

Keep party invitations in the game. The notification contains only an invitation ID. The server verifies the recipient, current friendship, blocks, expiry, lobby and capacity before using private party admission. Inviting from a Discord server creates a separate private party after confirmation. Never give a website player access to a Discord server through Friends.

## Cross-play standings · 2 January 2027

Keep private code admission separate from verified Discord server membership. Only new eligible games enter the shared weekly boards. Show aggregate wins and equipped looks under current aliases. The initial rules require at least three active players who each answer at least half the questions. The first three qualifying finishes per group count each UTC day. This limits repeated easy wins and preserves two-player casual games. The values remain open to playtesting. See [private parties](private-parties.md).

## Solo champion entry · 2 January 2027

Share a single portrait catalogue between Solo and Collection. Use a small authenticated lookup for enabled rewards, XP and ownership. Never start a timer from a navigation action. Keep the existing arena and server checks for both entry points. Give returning characters new reward IDs to preserve older purchases.

## Champion variants · 2 January 2027

Use the same 6/7 quiz rules for all ten variants. A private mapping binds each quiz reward to its bank and category. Use distinct reward IDs for Cyber Ronin and Plague Doctor so earlier shop ownership and matching sets stay intact. Category Level 5 grants entry without requiring a Level 2 win. Keep one slot per champion and one independent quiz record per player and champion bank. This preserves existing Marble Oracle turns while keeping timers, draw history and ownership separate. Keep the retired Medusa and its purchases intact.

## Champion ownership · 2 January 2027

Use the existing earned portrait inventory and equipment checks. Only a server-graded win grants a champion. Keep the exclusive bank and per-account rotation private. Enable the new catalogue only with a complete import. Preserve earned items when retiring milestone-based acquisition.

## Awards in the player profile · 2 January 2027

Give progress one home and keep appearance changes in Collection. Show suggestions without saving them. Reuse the existing private tracking slot and serialise explicit changes with Collection. The dedicated read avoids settling a character discovery while looking at an award. Keep the detailed celebration optional so a voting deadline or rematch remains reachable.

## Discord account ownership · 31 December 2026

Both sign-in paths use the verified Discord ID and existing one-to-one links. No email or display-name matching. Linking requires confirming the displayed Discord identity and authenticating the existing email account again. Preserve both accounts on conflicts. [Verification and recovery](web-discord.md).

## [R7A recovery](r7a.md) · 30 December 2026

A v2 request alone cannot distinguish a working Give or Take screen from an older Party client. Check readiness per connection and freeze the eligible roster after any wait. Use the existing server grading transaction for unattended fifths. Resolve uncertain Solo submissions with the same request ID and an authoritative read.

## Dailies · 30 December 2026

Read the existing personal calendar to choose the initial screen without starting a game. Use only today’s published modes and ranked finishes. Preserve direct links, game recovery and manual choices. Use Discord’s participant list only as a hint to open a shared lobby. The server still checks membership before admitting a player.

Use one runtime switch for both challenges. Reuse the game controls with separate server actions for attempts, time and scoring. Never expose a future pack through the game client. Compare completed scores by mode and show the viewer outside the first five. Either ranked finish maintains one streak day. Neither awards additional XP or currency.

Only ranked finishes affect the streak, daily progress and leaderboards. Use server UTC to open published packs for practice after their day ends. Keep the latest practice run per account, day and mode. A new run replaces that review after completion. Check the run number before accepting a replay or answer so a delayed request cannot change another run.

## Private parties · Phase 1 · 29 December 2026

Keep one game controller and server state machine. Discord proves membership and selects the Activity instance. Web players present a private code once for a room-specific grant. Never create artificial Discord links or Daily memberships. [Access model](private-parties.md).

[Project overview](PROJECT_OVERVIEW.md) · [Current rules](GAME_DESIGN.md) · [Proposals](ROADMAP.md)

These decisions describe the project through 26 December 2026. When a choice changes, mark the earlier entry as superseded, link the replacement and explain its effect on existing players.

## R6 · 27 December 2026

Keep the production Discord identity, server membership, privacy and wallet paths for R6. Check both single and multi-item purchases on the server. Treat a confirmed set as one transaction. Publish approved numerical cards separately from source. The mode is available only with at least five active cards.

## D01 · Start in the shared Activity lobby

**Accepted · [#68](https://github.com/Cambo2k20/TriviaRush/pull/68) and [#69](https://github.com/Cambo2k20/TriviaRush/pull/69)**

Friends in one call should be able to open the Activity and find each other without exchanging room codes. A Discord server and Activity instance identify a room. Design for two to four regular players and occasional groups of six. Keep support for up to 16 competitors.

The first arrival can wait or invite a friend. **Other modes** lets them play separately. A ready, connected player can vote. Among modes tied for the most votes, the host’s pick wins if it is tied for first. Otherwise Party Rush wins if tied for first. The remaining tie goes to the choice of the earliest joiner who voted for a leader. With no votes, Party Rush wins. Only the host starts play. Preserve the vote and the host's ability to leave when changing the lobby.

## D02 · Three ways to play together

**Accepted · [Party Rush](../party-rush.js), [The Climb](../the-climb.js) and [Give or Take](../estimate.js)**

Party Rush rewards a quick individual decision. A player's first tap locks and other players see the answer only at the reveal. The Climb gives the team time to discuss, change suggestions and rotate responsibility for the final choice. The captain can take the current prize or risk falling back to a checkpoint. Give or Take scores each player by numerical accuracy and reveals the source after estimates close.

The [12-step ladder](../data/climb-ladder.json) ends at 100,000. Each step replaces the previous prize. Steps 4 and 8 protect 100 and 2,000. A change to prizes must keep the server, display, fixture and [outcome tests](../scripts/climb-test.mjs) aligned.

## D03 · Limit The Climb to three shared lifelines

**Accepted · [#70](https://github.com/Cambo2k20/TriviaRush/pull/70) supersedes the four-lifeline version in [#69](https://github.com/Cambo2k20/TriviaRush/pull/69)**

The captain controls **50/50**, **Second Chance** and **Swap Question** once each per team. They cover eliminating a choice, protecting a risky answer and replacing a question. Keep all three easy to find in a short Discord window.

**Ask the Server** was retired. The [migration](../supabase/migrations/20261218053948_three_climb_lifelines.sql) returned a team in a poll to its existing question with its remaining time. Lobby voting and teammate suggestions remain part of the game.

## D04 · Let the server decide the result

**Accepted · [Duels](https://github.com/Cambo2k20/TriviaRush/pull/65) and [parties](https://github.com/Cambo2k20/TriviaRush/pull/71)**

Database functions own the deal, answer key, clock and score. Clients poll near phase deadlines. A room lock serialises concurrent actions and a step number makes a delayed tap harmless after a transition. Keep private cards, spare questions and hidden choices out of client responses.

A dropped connection is recoverable. An explicit mid-game duel forfeit is final. Party Rush checks the connected competitors before closing a question early. The tests should cover a retry, an account change and a reconnect whenever an action changes.

## D05 · Keep Discord identity and server access separate

**Accepted · [#57](https://github.com/Cambo2k20/TriviaRush/pull/57), [#64](https://github.com/Cambo2k20/TriviaRush/pull/64) and [#71](https://github.com/Cambo2k20/TriviaRush/pull/71)**

Signing in identifies a player. Public Discord handle sharing is opt-in. A failed sign-in offers a retry and an explicit guest choice. Clear the previous player's private state when switching accounts. Preserve blocks and the player's display preferences on every new social surface.

Server play also requires a membership check through [discord-auth](../supabase/functions/discord-auth/index.ts). The Activity instance identifies the room. It cannot establish membership by itself.

- A verified grant lasts one hour. [The client](../server-membership.js) attempts silent renewal with `prompt: "none"` when ten minutes or less remain. Only an explicit verification action may open a membership consent prompt.
- After expiry, the [server](../supabase/migrations/20261218093242_party_reliability.sql) allows up to 15 minutes for an eligible existing party connection and up to three minutes for an unfinished daily attempt. These allowances leave question deadlines intact and cannot start new games.

## D06 · Remember which questions the server saw

**Accepted · [#71](https://github.com/Cambo2k20/TriviaRush/pull/71)**

The private `party_seen` table records the latest showing per guild and question. It stores three fields, `guild_id`, `question_id` and `seen_at`. A swap records the replacement when it appears. An unused spare or unreached step remains fresh. Party draws prefer cards unseen in the server and also consider the team's Solo and duel history.

This record contains no player names, scores or answers. The separate history design in D08 governs completed results.

Two games can choose the same question before either room reaches it. Serialise deals within a server and avoid decks held by other active rooms. Keep reservations temporary by reading existing room state. Separate servers keep independent histories. No new player tracking is needed.

Use a softer preference for similar questions so every card stays playable. Defer a card if it shares a correct answer or at least three English word stems with one of the six most recent prompts in the category. Exact question freshness takes priority. See [question rotation](GAME_DESIGN.md#question-rotation).

## D07 · Keep published games reproducible

**Accepted · [#66](https://github.com/Cambo2k20/TriviaRush/pull/66)**

Stable question IDs link play history to the bank. New Solo and duel rounds store dealt cards, including option order. A daily pack is shared within a server and UTC date. Keep existing attempts on their original rules when rolling out changes.

Follow the [question standards](QUESTION_STANDARDS.md) for source checks, playtesting and scoped updates. Preserve previous results across releases, including when correcting a card.

## D08 · Limit party history to participants

**Accepted · [#72](https://github.com/Cambo2k20/TriviaRush/pull/72)**

Friends can look back at a game without making their activity visible to the whole server. The [history migration](../supabase/migrations/20261218095611_party_history.sql) saves a completed game once, keyed by room and start time. Results survive room cleanup. There is no backfill for earlier games.

Readers need current verified membership and a place in that game. Names come from current profiles. Blocked names are hidden and account removal or Discord unlinking permanently detaches the player's identity from saved results. Preserve those boundaries when designing summaries or rivalry records.

## D09 · Share new server standings under game aliases

**Accepted · [#74](https://github.com/Cambo2k20/TriviaRush/pull/74)**

Verified members of the same Discord server can compare weekly Party Rush results, see server records and check the last winner across rooms. Use current game aliases, hide blocked names in both directions and omit Discord handles, account identifiers and team rosters. Require current membership even when a player can finish an existing game during a grace period.

Only games completed after the migration enter shared standings. The migration leaves existing results marked private. D08 still governs full results. Personal stats include the caller's own saved history in this server, even from before standings launched.

## D10 · Keep rivalries and award collections private

**Accepted · [#75](https://github.com/Cambo2k20/TriviaRush/pull/75)**

A verified player can compare their own results with people they faced in this server. Use D08's private history for these views. A player cannot look up two other people or see another player's collection. Match opponents by their linked account and display their current game alias. Exclude a pair if either player blocked the other or if a link has been removed.

Compare recorded finishes even after a departure. Ties are draws, including a zero draw. Use the saved awards directly so a shared winner receives one credit regardless of room size. Keep each player's own awards when another player leaves or unlinks. The Climb has no opposing players.

## D11 · Decide Party Rush by round wins

**Accepted · [#76](https://github.com/Cambo2k20/TriviaRush/pull/76)**

Freeze the ready roster at the start. D18 updates how the first picker is chosen. Rotate the pick after every three questions, skipping offline players. A sole round leader wins one round. Stop at two wins or three rounds. Round wins outrank total points in the final standings, Champion award and private comparisons. Save the actual question count for accuracy. Older games retain their original results.

## D12 · Keep lobby actions and friend status private

**Accepted · [#76](https://github.com/Cambo2k20/TriviaRush/pull/76)**

Resolve roster actions against the current verified room, step, connection and target seat. Apply existing blocks and duel rules. Do not send account numbers or Discord IDs to make a roster action work. Only accepted, unblocked friends receive presence. Visible tabs refresh it every 25 seconds and the server ignores a tab after 60 seconds. A pending invitation never counts as play.

## D13 · Compare six and nine question matches fairly

**Accepted · [#78](https://github.com/Cambo2k20/TriviaRush/pull/78)**

A two-round sweep gives a player fewer chances to score than a three-round win. Use weekly wins, round difference and points per question, in order. Give equal results the same rank. Keep original match scores and use a separate three-question record from the first measured round. Draw from each difficulty in turn so every round follows the same progression.

## D14 · Keep personal results under player control

**Accepted · [#78](https://github.com/Cambo2k20/TriviaRush/pull/78)**

Calculate lifetime duel statistics and pages on the server for the same signed-in player and filters. Paging must never change the scope of a win rate. Copy party results only on request, with no names, account identifiers or answers. Keep a manual copy option for embedded clients.

## D15 · Record British English narration separately from gameplay

**Approved for gameplay · [Leda voice host](solo-voice-playtest.md)**

After the ten-card playtest, the owner approved the 1,500-card recording run and public distribution of 4,898 audio clips in [#81](https://github.com/Cambo2k20/TriviaRush/pull/81). The [Star Wars expansion](https://github.com/Cambo2k20/TriviaRush/pull/82) adds 356 approved recordings and reuses eight existing ones. Reuse identical phrases at the tested speed and pitch. Let each player interrupt narration independently and remember their preference on this device.

Generate privately with a persistent spending record. Only request the visible card in display order. Never ship a catalogue, grading data, credentials or generation tools in the live client. Give a temporarily unavailable recording one retry within a shared loading deadline. If the reading still cannot play, use browser speech for the full card where supported. Preserve the server clock.

## D16 · Mix match audio on each player's device

Fetch music and cues on demand and share one Web Audio context with Leda. Lower the mix during narration and silence it during Solo microphone input so friends can still talk and answer. Start narration on when the device has no saved preference. Honour previous mutes and store independent levels on the device. Enabling Leda does not enable microphone input.

Serve the [credited lounge recording](../audio/CREDITS.md) from the game itself. Stream it through one media element connected to the Music channel unless muted. This keeps a three-minute track out of the decoded match audio cache on mobile.

Only a confirmed game state may play an outcome or lifeline cue. A local tap can acknowledge a selection. Audio must never delay a submission, reveal an answer early or change a timer. A blocked player or failed download leaves the visual game intact. No new speech generation or external music service is needed.

## D17 · Keep the thinking time quiet

Players found the first mix distracting. Keep speech and short result sounds easy to distinguish. Use a restrained pulse, lower it promptly for narration and bring it back gradually. Remove the last-second volume boost and skip urgent ticks during speech. In The Climb, change the tone at checkpoints while keeping gain steady.

Adjust the mix in [match-audio.js](../match-audio.js) so both new and returning players hear the change with their own saved levels. Keep the optional lounge and Leda levels unchanged. When replacing MP3s, update the version in the request URL and the script reference to refresh cached copies.

## D18 · Carry category turns across races

Use the time of the last successful category deal on each seat. The next race starts with unserved players in join order and then the earliest previous pick. Host selection and Climb captain order are independent. A timeout consumes the turn so one player cannot repeatedly hold up the room.

## D19 · Rematch by consent and keep standings local to the room

Use the existing room lock, membership checks and final step for every vote. A new connection clears the previous device's request. A multiplayer rematch requires at least two connected competitors with current membership and unanimous consent. The host can return to the lobby instead. Compute session totals from completed Rush results in the same room and return only current roster seats. No additional history, XP or permanent ranking is needed.

## D20 · Let listeners choose a shorter reading

Keep full readings at the original speed by default. Question-only narration requests just the prompt. Faster playback and replay use existing recordings or local browser speech. The sound dialog never pauses a clock.

## D21 · Single-player Discord runs

One verified host can play any of the three lobby games. A solo start expects exactly one ready seat. A group start expects at least two. Freeze that choice under the room lock so a disconnect or a late join cannot change which stats receive a result. A solo rematch keeps spectators out and the host can return to the lobby to bring them in.

Use all nine Party Rush questions for comparable high scores. Remove fastest-player bonuses and round wins. Keep the full Climb ladder. Record a summary per player, server and mode at the last reveal or bank. This keeps attempts separate from multiplayer results and avoids retaining a list of solo answers. Unlinking Discord removes these summaries.

## D22 · Keep question reviews separate from play

Build [Studio](QUESTION_STANDARDS.md#trivia-rush-studio) from the existing question files. Keep one source of truth by reading complete revisions from GitHub and retaining the last working copy offline. Store reviews by card ID in the user's browser. Changes to live questions still require the usual review and release process.

Only the tool's source belongs in version control. Keep generated answer sheets, the dashboard and review notes out of the Activity. The existing source bank remains visible in the public repository. A future move to private storage would require a separate decision about access and refresh.

## D23 · Match the music to the party clock

Each Discord question plays a timed instrumental. Use the same deadline as the visible clock to choose the playback position after decoding. Keep at most two timer tracks in the decoded cache. The server can change the step for a lifeline without resetting the deadline. Restart only on a new timer, and keep result sounds separate so early answers, misses and retries always get the appropriate cue.

## D24 · Keep Rush Coins separate from scores

Use a private wallet per permanent player profile across devices and servers. Scores, rankings, global XP and category XP keep their current meanings. Guests have no wallet. The initial rule version awards nothing and historical games receive no coins. Future cosmetics must leave scoring, timing and lifelines unchanged.

Use the server's transaction history to explain each balance. Repeat requests return the original receipt. Corrections add a linked entry and preserve the earlier one. See [wallet operations](wallet.md).

## D25 · Save one wallet completion per player and game

Pin the current rules when the server starts a run. A run already in progress at rollout stays unversioned and earns nothing. A finish can happen while nobody is watching, so the server records it even if nobody opens the results screen. A reconnect reuses the same run. A rematch gets a new one.

A zero-credit finish is a completion, independent of future reward eligibility. Preserve the original facts if posting fails. Retry in the database and show pending status privately without changing the game result. Only a confirmed credit appears in the balance.

## D26 · Reward participation and keep the Climb decision visible

Apply [earnings](GAME_DESIGN.md#rush-coins) at the existing server finish. Each eligible Climb teammate receives the same amount for the final prize step. A payout never depends on the number of teammates or who opens results. Show protected coins and the bank value while the captain can still act. The app can verify suggestions and captain actions. It cannot measure voice contributions.

A deliberate exit disqualifies that player for the run. A connection change preserves participation. In duels, count the cards each player actually saw, including passes and a last open card. Both players must meet the threshold. Preserve the outcome and ranking regardless of payment.

## D27 · Separate the two UTC rewards and the release switch

A Daily pack and the first multiplayer Rush win have independent claims per profile and UTC day across servers. Reserve the claim on the completion, even while a failed credit awaits retry. Keep the ordinary Rush win payment on later wins. Only the caller sees the breakdown.

Publishing the R2 code leaves earnings off. A database owner can publish a paying ruleset for new games or pause it with an empty ruleset. Earlier rounds and pending credits keep their original rates. Spending has a separate release decision.

## D28 · Personal knowledge in a team game

Award [category XP](GAME_DESIGN.md#category-mastery) from each player's first graded choice. The team can bank, lose or win together while individual suggestions still count. Store grades privately until completion and keep Discord activity separate from existing Solo and duel counts. Games already in progress during rollout cannot supply a complete history, so start capture on the next run.

## D29 · Let players choose what to wear

Recognise saved progress across all five tiers without replaying games. An unlock stays with the profile. The player may wear one title or none. Show only the equipped name to eligible viewers in party screens. Keep XP, collections and unlock announcements out of shared summaries.

## D30 · Spend coins on permanent lobby cosmetics

Let players preview items for free. Ask for confirmation at the displayed price, then let the player decide when to equip. Keep the shop out of timed play and rematch controls. Share only the chosen styles alongside a visible lobby alias. Keep the four defaults free, even during a spending pause.

Use the existing wallet lock for earnings and purchases. A single transaction records the debit and grants ownership. The ledger entry is the receipt. Repeat the same request to recover it after an interrupted connection. Keep [spending](wallet.md#r4-rollout) independent of the earning switch.

## D31 — Reward repeat play without changing match decisions

Recognise verifiable saved levels across the same 16 categories for both breadth achievements. Start match counters on newly tracked games. Keep separate solo and team summit streaks, and distinguish a deliberate exit from losing connection. Use one equipment slot across both title collections. Only the wearer sees unlocks, streaks and goals.

Use one [daily rotation](achievements.md#daily-goals) across servers. Two goals work alone and one encourages multiplayer. Give credit for participation and personal answers so a captain can bank for the group without giving up a summit bonus from a goal. Keep bonuses off during preview. If approved, pay each slot once per UTC day through the existing wallet with a separate ceiling of 25 coins.

## D32 — Coordinate parallel work through GitHub

Separate worktrees protect edits while multiple chats develop features. The [integration board](https://github.com/Cambo2k20/TriviaRush/issues/110) records ownership and tested PR revisions. One [integration chat](integration.md) checks dependencies and tests the combined result before an approved release. This keeps a change to one mode from silently undoing another chat's shared UI or database work.

## D33 · Keep category creation reproducible and drafts private

The repository holds the [creator workflow](../.agents/skills/trivia-rush-category-creator/SKILL.md), shared validation, private playtest generator and Studio editor. Keep unfinished cards, evidence, feedback, playtest files, checkpoints and recording ledgers out of version control. The [builder](category-builder.md) prepares additive changes for review. It has no live write path. A complete draft still requires editorial review. Approvals for speech and publication are separate and specific to the batch.

## D34 · Share selected profile highlights and keep game records private by default

Store only validated display choices and a revision per permanent account. Check earned titles and achievements on the server. Filter the response for the authenticated reader, including during a preview. Both sides of a block lose access. A profile never returns another player’s inventory, wallet, XP breakdown, platform identifiers, private room codes or other opponents. Only completed duels involving the caller contribute to Rivalry. Existing rankings, Party records and score rules are unchanged.
