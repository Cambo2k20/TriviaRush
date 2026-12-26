# Trivia Rush

Work from a verified checkout of [current main](https://github.com/Cambo2k20/TriviaRush/tree/main). Read the eight guides before development. Start with [Project overview](docs/PROJECT_OVERVIEW.md), then [Roadmap](docs/ROADMAP.md), [Game design](docs/GAME_DESIGN.md), [Design system](docs/DESIGN_SYSTEM.md), [Question standards](docs/QUESTION_STANDARDS.md), [Decisions](docs/DECISIONS.md), [Known issues](docs/KNOWN_ISSUES.md) and [Changelog](docs/CHANGELOG.md). Update relevant guides with your changes. Use British English.

## Parallel development

1. Check the [integration board](https://github.com/Cambo2k20/TriviaRush/issues/110), open PRs and any PRs named by the user. Read [the integration guide](docs/integration.md). Check existing work before starting a new implementation.
2. Give each task a unique branch and isolated worktree. For public work, record scope and shared files early on the board or a linked draft PR. Keep private work local. Coordinate overlapping edits before changing shared code or database functions. Never switch, reset, clean or force-push another chat's work.
3. Keep changes modular. Preserve server authority over scoring, timing and multiplayer decisions. Protect player history, account privacy, stable question IDs and unrevealed answers. Only add forward migrations with unique timestamps. Never change published migrations.
4. Test the affected flows, add regression tests and report simulated checks separately from real Discord play. Use the [PR handover](.github/pull_request_template.md) for public changes targeting main. Link the PR and exact tested commit on the board. A new head invalidates the handover.
5. The user-designated **Project Manager & Integration** chat owns the combined build and release coordination. Feature chats stop at handover unless the user specifically assigns a release to them. Never infer release approval from a branch name, label, comment or successful checks. Honour existing, scoped approvals. Do not merge, deploy or change production without authorisation.

## Official categories

For creating, expanding, resuming, validating, playtesting, narrating or releasing official question categories, follow [Trivia Rush Category Creator](.agents/skills/trivia-rush-category-creator/SKILL.md) and the [Category Builder guide](docs/category-builder.md). This applies even when the user gives only a category name in a category-building conversation. For suggestions alone, brainstorm first.

Check for an existing draft before starting. Follow the [creation standards](docs/category-creation.md) and use the same private drafts directory across worktrees. Keep private drafts, answer sheets, evidence, progress and voice ledgers outside version control. Default to private playtesting. Paid narration needs a category-specific authorised project and cap. Publication needs release approval. Respect existing approval within its exact scope. Never treat a file, prior budget or a successful check as new authorisation.
