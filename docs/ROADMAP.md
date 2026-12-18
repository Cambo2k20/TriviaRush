# Trivia Rush roadmap

[Project overview](PROJECT_OVERVIEW.md) · [Known issues](KNOWN_ISSUES.md) · [Release history](CHANGELOG.md)

**Last reviewed 18 December 2026.** The latest merged milestone is Phase 5A, private party history. Further ideas below are proposals.

## Delivered

| Milestone | What players can do | Evidence |
| --- | --- | --- |
| Foundation | Play Solo and duels, earn XP, manage friends, control Discord identity sharing and enter a server daily | [Earlier releases](CHANGELOG.md) |
| Phase 1 · Recovery | Resume a round, leave a duel deliberately and keep a score-based result after a disconnect | [#65](https://github.com/Cambo2k20/TriviaRush/pull/65) |
| Phase 2 · Round feedback | Review misses, play timed dailies and get shuffled choices and less predictable questions | [#66](https://github.com/Cambo2k20/TriviaRush/pull/66) and [#67](https://github.com/Cambo2k20/TriviaRush/pull/67) |
| Phases 3A and 3B · Shared lobby and Party Rush | Join a Discord Activity together, watch, pick categories and race to answer | [#68](https://github.com/Cambo2k20/TriviaRush/pull/68) |
| Phase 3C · The Climb | Vote for co-op, rotate captains and use three shared lifelines | [#69](https://github.com/Cambo2k20/TriviaRush/pull/69) and [#70](https://github.com/Cambo2k20/TriviaRush/pull/70) |
| Phase 4 · Party reliability | Continue through brief membership interruptions, leave or reconnect clearly and see fewer repeat cards | [#71](https://github.com/Cambo2k20/TriviaRush/pull/71) |
| Phase 5A · Private party history | Revisit completed games you played on the current server, including awards and Climb outcomes | [#72](https://github.com/Cambo2k20/TriviaRush/pull/72) |

Phase numbers have been reused. The second independent assessment called its social proposals “Phase 4”. The historical `phase-5-*` guides cover earlier progression and challenge work. Use the milestone **name** and linked change when comparing plans.

## What party history covers

[Party history](../supabase/migrations/20261218095611_party_history.sql) lets participants look back at their own games. A player can answer “Who won our last game?” and “How high did we climb?” from the lobby. The private question record, `party_seen`, cannot reconstruct results from before this change.

## Recommended next step · A personal party summary

**Proposed.** Give each player a short summary above their own game list. Start with this week's Party Rush wins and their best Climb in this server. Use completed games the player is already allowed to see. A public server table would need a separate decision about visibility.

| Proposed behaviour | Acceptance check |
| --- | --- |
| Count each game once | Opening the list again, changing pages or reusing a room never adds another win. |
| Make wins understandable | Agree how shared first place and a zero-score draw count. Explain the rule beside the figure. |
| Keep co-op outcomes distinct | A team that banks 2,000 and a team that falls back to 2,000 show the same final value with different endings. |
| Respect access | Changing servers or accounts clears the old summary. A spectator gains no record. Verify membership, blocks and unlinking. |
| Preserve scoring | No new XP or changes to Solo and duel rankings. Calculate across all eligible games, including results beyond page one. |

## Other candidates

These are planning estimates for a small friend group. They are open to revision after playtesting.

| Candidate | Player benefit | Relative effort | What comes first |
| --- | --- | --- | --- |
| Add friends or challenge from the roster | Skip account-number lookup during a call | Medium | Check blocks, duplicate requests and private identities |
| Accurate friend presence and history totals | Know who is available and trust the record | Medium | Resolve B17 and B18 in [known issues](KNOWN_ISSUES.md) |
| Rivalry records | Compare head-to-head performances across evenings | Medium | Define how tied finishes, duels and departures count. Exclude co-op from versus records. |
| Shareable party result | Copy a spoiler-free summary with one action | Small | Choose safe display names and keep sharing player-initiated |
| Weekly league and beaten-score alerts | Give the group a reason to return | Medium to large | Agree on scoring, reset time and opt-in alert limits |
| Fairer Pass, shared fastest bonus or double points in the final round | Test tactical choices and comebacks | Small per experiment | Trial one change at a time against [current rules](GAME_DESIGN.md) |
| Closest-number questions, server packs or Daily Climb | Add variety after repeated games | Larger | Prototype one format and review content quality, fairness and moderation needs |

## Before choosing the next release

- Play a two-person race and a four-person Climb in Discord. Record any interruptions, repeated prompts or confusing controls.
- Check the [open issues](KNOWN_ISSUES.md) against the latest code. Prioritise incorrect results or blocked access over new features.
- Give the selected milestone a name, a short scope and observable completion checks. Move it to **Delivered** after verifying the release.
