# Working on Trivia Rush in parallel

Start at the [integration board](https://github.com/Cambo2k20/TriviaRush/issues/110). The **Project Manager & Integration** chat coordinates priorities, dependencies, combined playtests and approved releases. Each feature chat owns a specific outcome through testing and handover. Use GitHub for the shared record. Other chats may have different context or older local files.

## Start a task

1. Read [AGENTS.md](../AGENTS.md), the eight guides, the board and [open PRs](https://github.com/Cambo2k20/TriviaRush/pulls). Verify the latest main SHA on GitHub. Check named PRs directly. Search results can lag.
2. For public work, reserve the area in a board comment or linked draft PR. Include the task, branch, shared files, database functions and dependencies. Update your own comment. Never put private drafts, player details, chat identifiers or credentials on the public board.
3. Use a fresh worktree and branch per task. Check the remote points to Cambo2k20/TriviaRush. With a configured origin, a typical start is below. Replace the example names and compare the fetched SHA with GitHub before editing.

```sh
git fetch origin main
git rev-parse origin/main
git worktree list
git worktree add -b feature/lobby-seats ../TR-lobby-seats origin/main
```

If using the GitHub connector, start the branch at the verified main SHA and check that the separate local checkout has the same tree. Never use a different chat's editable folder. Keep test databases and development ports separate when running concurrently. Follow [local Supabase development](local-supabase-development.md).

## Agree shared changes early

| If two tasks affect… | Agree before editing |
| --- | --- |
| Lobby or results | Assign one owner for shared markup, events, layout and focus. Put feature logic in its own module. |
| `app.js`, `index.html`, assets or cache versions | Identify the exact imports, entry points and invalidation needed. Preserve both features when combining. |
| Database and Edge Functions | Record affected functions and the expected request and response shape. Review the final definition of each shared SQL function even when Git sees separate files. |
| Questions or narration | Follow [Question standards](QUESTION_STANDARDS.md). Rebuild generated files from the combined approved inputs. Keep private playtests and spending approvals separate. |
| Documentation and tests | Keep both changes. Reconcile counts, rollout order, decisions and test registrations against the combined result. |

Use a new UTC migration version after the latest published one. Check active branches for clashes. Reorder only unpublished migrations after coordinating with their owner. If a migration has already run anywhere shared, reconcile the recorded version before proceeding. Include rollout order in the [deployment list](../README.md#database-deployment).

## Hand over a feature

Open a PR to `main`. Use the [feature template](../.github/pull_request_template.md) even when creating a PR via API. Include the tested commit, separate real Discord evidence from simulation and list any release steps. Link the PR and full tested SHA on the board. Use one [status label](https://github.com/Cambo2k20/TriviaRush/labels) at a time, retaining unrelated labels.

| Label | When to use it |
| --- | --- |
| In development | Work is in progress, including revisions after handover. |
| Playtesting | A build awaits feedback. Keep private material off GitHub. |
| Ready to integrate | The current head passed checks and the handover is complete. |
| Conflict | A dependency, merge, migration or behaviour needs reconciliation. |
| Integrated | The tested change is included in a combined build pending release verification. |
| Live | The release has been verified in the target environment. |

The responsible chat updates the label. A push after handover requires new checks and a new handover. A label cannot authorise a release.

## Combine and verify

1. The coordinator confirms the requested scope, reads each PR directly and verifies its head, base, checks, review threads, dependencies and readiness. Exclude independent releases and superseded work. Inspect overlapping files and operations, including migration order and cached assets.
2. Create a fresh `integration/<release>` worktree from current main. Fetch the selected PR heads by number and verify every full SHA against its handover. Merge the pinned commits into the integration branch in dependency order. Preserve ancestry until the final squash. Do not rewrite a source branch. Stop on a conflict, reconcile behaviour, and retest both features.
3. Open one PR to main using the [combined template](../.github/PULL_REQUEST_TEMPLATE/integration.md). Include one line per input in the exact format `- Source PR #123 @ <40-character SHA>`, replacing the example number and the entire placeholder. Link to the board. A single independent feature can use its own PR directly.
4. Run the [verification workflow](../.github/workflows/verify.yml) on the combined revision and repeat affected cross-feature checks. For example, finish a two-player Rush and four-player Climb with rewards on a phone, reconnect and start a rematch. Check account switching, spectators, six seats and desktop when relevant. Record genuine Discord tests separately.
5. Review the diff against main, including conflict resolutions, missing changes and unintended extras. Refresh and retest if main or any source moves. Only the coordinator changes the selected sources' status to Integrated. Revert the status if a build is abandoned.

### Automated checks

Use Node 22. Run `npm run test:integration -- <full-main-SHA>` on committed changes from the repository root. Omitting the SHA checks migration naming and collisions across the current tree without comparing history. The private file check examines the Git index. Untracked drafts stay local.

The required `test` job compares the PR merge result with the event's exact base. It rejects changed or removed migrations, duplicate or backdated additions, invalid UTC versions and tracked private outputs under `artifacts/` or ending in `.trivia-draft.json`. For `integration/` branches it also checks each declared PR ref and its ancestry. Keep the template lines in the PR body before pushing. A body edit or source push alone may leave an old result visible. Push an updated combined commit and verify the latest run.

The [private file check](../scripts/integration/sources.mjs) also catches named Category Builder reports, previews, browser copies of checkpoints, loose recordings, ledgers and Studio exports outside the default folder. Keep working directories outside Git. Review staged paths before committing because renamed files can evade a filename check.

These checks cannot establish whether every intended feature was listed or whether two changes work together. Review the requested list, check the source PRs are still open and ready, and playtest the combined result. Never rely on an old green check.

## Release and reconcile

After the user authorises the specific release, verify the exact head, latest main, checks and resolved review threads again. Apply the documented rollout in dependency order. Coordinate any Supabase migrations, Edge Functions, Cloudflare deployment and feature switches separately. Protect active games and existing data. For a failure, stop further rollout, report which steps completed and use the documented recovery path.

Squash the release PR into main. Verify the deployed commit and the affected flows before marking Live. Record evidence on the PR and board. Close each fully included source PR with a link to the release after confirming its head has not moved. If a source changed, preserve its outstanding work. Never merge a source a second time. Keep the board open for the next release.
