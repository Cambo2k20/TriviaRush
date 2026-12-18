# Trivia Rush roadmap

[Project overview](PROJECT_OVERVIEW.md) · [Known issues](KNOWN_ISSUES.md) · [Release history](CHANGELOG.md)

**Last reviewed 18 December 2026.** Phase 4, party reliability, shipped in [#71](https://github.com/Cambo2k20/TriviaRush/pull/71). No further development phase is marked approved here.

## Delivered

| Milestone | What players can do | Evidence |
| --- | --- | --- |
| Foundation | Play Solo and duels, earn XP, manage friends, control Discord identity sharing and enter a server daily | [Earlier releases](CHANGELOG.md) |
| Phase 1 · Recovery | Resume a round, leave a duel deliberately and keep a score-based result after a disconnect | [#65](https://github.com/Cambo2k20/TriviaRush/pull/65) |
| Phase 2 · Round feedback | Review misses, play timed dailies and get shuffled choices and less predictable questions | [#66](https://github.com/Cambo2k20/TriviaRush/pull/66) and [#67](https://github.com/Cambo2k20/TriviaRush/pull/67) |
| Phases 3A and 3B · Shared lobby and Party Rush | Join a Discord Activity together, watch, pick categories and race to answer | [#68](https://github.com/Cambo2k20/TriviaRush/pull/68) |
| Phase 3C · The Climb | Vote for co-op, rotate captains and use three shared lifelines | [#69](https://github.com/Cambo2k20/TriviaRush/pull/69) and [#70](https://github.com/Cambo2k20/TriviaRush/pull/70) |
| Phase 4 · Party reliability | Continue through brief membership interruptions, leave or reconnect clearly and see fewer repeat cards | [#71](https://github.com/Cambo2k20/TriviaRush/pull/71) |

Phase numbers have been reused. The second independent assessment called its social proposals “Phase 4”. The historical `phase-5-*` guides cover earlier progression and challenge work. Use the milestone **name** and linked change when comparing plans.

## Recommended next step · Party night history

**Proposed.** The group can see a winner for 30 seconds, then the lobby resets. A useful next release would let someone open the lobby tomorrow and answer “Who won last night, and how high did we climb?”

Start with recent results and a server best. The existing `party_seen` record contains only question exposure. It cannot reconstruct winners, participant scores or awards from past games.

| Proposed behaviour | Acceptance check |
| --- | --- |
| Save a completed game once | Two clients poll the final step, the host returns to the lobby and the room is later removed. Exactly one result remains. |
| Preserve fair outcomes | Equal first-place scores retain all winners. A spectator never earns a placement. An abandoned room never produces a winner. |
| Distinguish co-op outcomes | Banking at 2,000, falling back to 2,000 and reaching 100,000 display distinct outcomes and the correct final value. |
| Keep results within the server | A player in another server cannot read the result. Recheck aliases, handle consent, blocks and account deletion against saved results. |
| Protect existing progress | Solo rankings, duel rankings and XP stay the same after a party finish. Joining another game in the same room creates a separate result. |

Before storing results, settle who can see them, how long they remain and how a mid-game departure affects eligibility. Start coverage with the first qualifying finish after release. Avoid creating historical results from guesses.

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
