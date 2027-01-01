# Cloudflare `dist/` deployment

Trivia Rush builds an allowlisted static distribution before Wrangler deploys it.

## Repository commands

```bash
npm run build:cloudflare
npm run test:cloudflare
```

The build recreates `dist/` from explicit production entrypoints, referenced local assets, and the allowlisted `icons/` and `vendor/` directories. Generated output is ignored by Git.

## Cloudflare build settings

After this change is merged into `main`, configure Cloudflare Builds as follows:

```text
Build command:   npm run build:cloudflare
Deploy command:  npx wrangler deploy
Version command: npx wrangler versions upload
Root directory:  /
```

Do not switch the Cloudflare build command before the merge because the current production branch does not yet contain `build:cloudflare`.

## Automatic updates

The build stamps the same patch number into the game footer and `dist/patch.json`. A squash commit ending in `(#155)` produces **Patch 155**. Builds without a release number or Git use the UTC build time in `YYMMDD.HHmmss` format. Only the number is published. Ship the generated directory together and keep the existing cache version bumps for changed assets.

The loaded game checks the same-origin marker once a minute on visible menus and after returning to the tab or reconnecting. A change triggers a check that the new homepage is available before reloading. Both reads omit credentials, referrer and query parameters. The client checks game state again after the reads. While a party is connected, a game is starting, a score is being saved, a recap or dialog is open, or a player is typing, it waits. A failed check leaves the page alone. Pages opened before this feature need one normal reload.

After release, check the website and Discord routes for matching `patch.json` and footer numbers. To test locally run `npm run test:cloudflare` followed by `node scripts/web-lobby-layout.mjs`. The simulated browser update uses local files and no player accounts.

## Deployment boundary

`wrangler.jsonc` serves only `./dist`. The verification test rejects development and private repository content, including Git metadata, dependencies, scripts, tests, documentation, Supabase SQL, package metadata, Wrangler files, and environment files.
