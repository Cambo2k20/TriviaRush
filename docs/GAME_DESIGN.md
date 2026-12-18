# How Trivia Rush plays

[Project overview](PROJECT_OVERVIEW.md) · [Decisions](DECISIONS.md) · [Possible changes](ROADMAP.md)

The rules below cover [Phase 4](https://github.com/Cambo2k20/TriviaRush/pull/71) and the separate Phase 5A history feature. Scores, attempts and deadlines belong to the server. A reconnect resumes the server's state.

| Mode | Players | Goal | Clock |
| --- | --- | --- | --- |
| Party Rush | 2–16 | Outscore the room across 15 questions | 15 seconds per question |
| The Climb | 2–16 on one team | Bank a prize or clear all 12 steps | 45 seconds per step |
| Daily server challenge | One attempt per player | Beat the server on the same five questions | 15 seconds per question |
| Solo | 1 | Set a personal best | 60 seconds total |
| Live duel | 2 | Beat an opponent playing at the same time | 30, 60 or 90 seconds |
| Turn-based challenge | 2 | Beat an opponent playing separately | 30, 60 or 90 seconds per turn |

## Shared Discord lobby

After sign-in and any recovery prompt, players in the same server Activity enter one lobby. The first eligible player hosts. The host can change when someone leaves or loses connection. **Other modes** returns to the regular menu. **Discord party** opens the lobby again.

- Each connected, ready player can change their vote until the host starts. The mode with more votes wins. The host's vote breaks a tie. Without a deciding vote, Party Rush wins.
- **Sit out** makes a player a spectator. Late arrivals watch until the next game. Starting needs at least two players.
- **Leave** immediately removes the player from the live answer count. A silent connection becomes **Reconnecting** after 16 seconds. Rejoining an active game restores the seat and score.
- The host can take everyone back to the lobby from the final screen. Otherwise the final lasts 30 seconds.

### Party history · Phase 5A

Through Phase 4, scores and awards expire with the game. In builds with [#72](https://github.com/Cambo2k20/TriviaRush/pull/72), **Party history** in the lobby lists completed games you played in this server. Results appear newest first, five at a time. Starting a game returns the group to play.

Party Rush saves places, scores, correct counts, best streaks and awards. The Climb saves the team, ending, questions cleared, points and lifelines used. A player who started and later disconnected keeps their result if the game finishes. Spectating or abandoning the whole game earns no entry. Party results give no XP or leaderboard credit.

## Party Rush

Each round, the picker rotates through connected players. They have 12 seconds to choose one of three offered categories. On timeout the server picks from the same list. A selected category cannot return that game.

A three-second countdown starts the round. Everyone gets the same three questions in sequence. The first tap locks. Other players see who has answered, with choices hidden until the reveal. Each question ends when all connected competitors answer or the deadline passes. Spectators alone cannot close a question early.

The five-second reveal shows choices, times and points. After every third question there are six seconds of standings, except after round five, which goes to the final.

| Scoring component | Points |
| --- | --- |
| Correct | 100 |
| Speed | 100 minus one per complete 150 ms, minimum zero |
| Fastest correct | 25 for each player tied on the lowest recorded millisecond |
| Streak | 50 on every third consecutive correct answer |
| Wrong or unanswered | Zero and the streak ends |

A third consecutive hit in 3.00 seconds, fastest in the room, earns 100 + 80 + 25 + 50 = **255 points**. All five rounds use the same formula.

Equal scores share rank. Awards cover top score, fastest correct answer, most hits, longest streak, slowest correct answer, fastest mistake and largest recovery in rank. See [award rendering](../party-rush.js) and [server scoring](../supabase/migrations/20261218044706_party_rush.sql).

## The Climb

Players discuss the question and may change their suggestions. The rotating captain selects an answer and locks it, banks the team's current prize or uses a shared lifeline. If the captain drops out, another connected player can take over. The host and captain can be different people.

| Step | Difficulty | Playing for | Safe after a correct answer |
| ---: | --- | ---: | ---: |
| 1 | Easy | 10 | 0 |
| 2 | Easy | 20 | 0 |
| 3 | Easy | 50 | 0 |
| **4** | Easy | **100** | **100** |
| 5 | Medium | 250 | 100 |
| 6 | Medium | 500 | 100 |
| 7 | Medium | 1,000 | 100 |
| **8** | Medium | **2,000** | **2,000** |
| 9 | Hard | 5,000 | 2,000 |
| 10 | Hard | 10,000 | 2,000 |
| 11 | Hard | 50,000 | 2,000 |
| **12** | Hard | **100,000** | Summit |

Each correct answer replaces the team total. After clearing step 10 the captain can bank **10,000**. An unprotected miss at step 11 ends the game with **2,000**. Clearing step 12 finishes with **100,000**.

At zero, the captain's selected answer counts. Without one, the unique leading suggestion among connected teammates counts. A tie or no selection counts as a miss.

### Three shared lifelines

Each is available once per game, controlled by the captain.

| Lifeline | Effect |
| --- | --- |
| 50/50 | Remove one wrong choice and clear suggestions for it. Requires three choices still available. |
| Second Chance | Arm before a miss on this question. A miss gives a fresh 30-second retry, clears suggestions and removes the wrong choice if one was made. |
| Swap Question | Replace the question at the same difficulty, clear suggestions and restart the 45-second clock. |

The [server rules](../supabase/migrations/20261218053948_three_climb_lifelines.sql) hold the ladder and lifeline logic. The [ladder fixture](../data/climb-ladder.json) and [Climb tests](../scripts/climb-test.mjs) check the values and outcomes.

## Daily server challenge

The first start creates one pack per Discord server and UTC date. Everyone in that server plays the same five cards once. The draw favours different categories and avoids recent prompts from the previous 30 days when alternatives exist.

Locking an answer or timing out reveals the correct choice. **Next question** starts the next clock. Closing the Activity does not pause a question. An unfinished attempt can resume during that UTC day.

A hit earns 100 plus up to 20 speed points. The first 500 ms earn the full bonus. Rank by correct answers, then total points, then least elapsed answering time. Exact ties share a place. The recap highlights the most missed question. **Copy result** lets the player share a spoiler-free summary.

## Solo and duels

A hit earns 100 plus up to 100 speed points, losing one speed point per complete 60 ms. Multiply by the current streak band and round to the nearest whole point.

| Consecutive hit | 1–3 | 4–6 | 7–9 | 10–12 | 13+ |
| --- | --- | --- | --- | --- | --- |
| Multiplier | ×1 | ×1.5 | ×2 | ×2.5 | ×3 |

A miss or pass earns zero and breaks the streak. In Solo, use A/B/C, 1/2/3 or tap. P passes and V activates voice input. An exact spoken answer takes priority over a command such as “option B”.

- **Live duel.** Both players receive the same deck. Cancelling before play starts ends the room. Confirming Leave during play forfeits the match. A lost connection alone does not forfeit. Scores decide at the deadline and equal scores draw.
- **Turn-based challenge.** The challenger plays first. The invitee has 72 hours from the end of that turn to start their own clock. The target score stays hidden until both turns finish.
- **Review and progression.** The private review shows the player's submitted answers, misses first. Eligible Solo and duel answers earn 10, 15 or 25 category XP for easy, medium or hard hits. Global XP also factors in performance. Daily and party points stay separate.

See [answer handling](../supabase/migrations/20261218011857_gameplay_and_daily_rounds.sql), [duel settlement](../supabase/migrations/20261218003511_recover_games_and_settle_duels.sql) and [turn-based rules](phase-5-turn-based-rollout.md).
