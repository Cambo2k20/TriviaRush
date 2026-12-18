# Solo voice playtest

This is an isolated test of ten existing cards. The first is the Scottish kelpie card. The questions stay in the same sequence so that two runs are easy to compare. Each run shuffles the choices. Use **2 minutes** to hear every option, then **60 seconds** to try the usual Solo pace.

## Play

Run `npm run voice:playtest` with Node 22 and open the local URL it prints. This uses the existing Solo client with an in-memory [round server](../scripts/voice/round.mjs). It loads no production configuration, Supabase SDK or Discord session. Starting without audio is safe. Check the pack status before deciding which voice you are hearing.

- **Leda is reading** means the question and all three choices have decoded. **Browser voice** indicates a fallback. The controls and feedback tones stay available with the voice off.
- **Replay** repeats the current card without stopping the clock. An answer, Pass, voice input, mute or leaving the page stops queued speech. A/B/C or 1/2/3 select choices. P passes and V starts voice input on supported devices.
- Reloading the same tab during a round retains the shuffled choices and deadline while the server is running. Tap Replay if the browser needs a gesture to allow audio.
- Check whether names, years and multi-word answers sound natural. Note any awkward gaps and the card number. The test has no rankings, rewards, saved reviews or changes to live play.

## Ten-card recordings

The [pack definition](../scripts/voice/pack.mjs) selects existing IDs. Restore previously generated files to `artifacts/solo-voice/` when available. Run `npm run voice:pack` to see the missing count and character total. The default command makes no network requests. The initial pack is 40 MP3s and 688 characters.

Only on an authorised [Google Cloud Text-to-Speech project](https://docs.cloud.google.com/text-to-speech/docs/create-audio-text-command-line) with billing and the API already enabled, use an authenticated gcloud session to run the following command after reviewing the estimate.

```sh
npm run voice:pack -- --generate --project=YOUR_PROJECT_ID
```

The generator uses [en-GB-Chirp3-HD-Leda](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types) with default rate and pitch. It sends only individual question and choice strings to Google. The script uses a short-lived token in memory and stops at the first error. It refuses packs above 40 clips or 1,500 characters. Check the remaining estimate before resuming an interrupted run. Never put tokens, service account files or project credentials in the game or repository.

Generated files stay outside git and the Cloudflare distribution. Playback only fetches same-origin MP3s. There is no synthesis endpoint on the preview server. Binding defaults to loopback. In Google Cloud Shell use the [private web preview](https://docs.cloud.google.com/shell/docs/using-web-preview) on port 8791 while the session is active.

## Full recording bank

The 18 December 2026 snapshot covers 1,500 prompts and 4,500 choices across 14 active categories. Identical choices share audio. The pack needs 1,500 prompt files and 3,398 distinct choice files. The preview already supplied 40 of these. The remaining 4,858 phrases contain 123,988 characters.

Extract the private pack into one folder. Open **Listen.html** there to filter by category or search by ID, prompt or choice. Play the whole card, just the prompt or an individual answer. The player uses the MP3 files beside it and makes no synthesis requests. The order in the index carries no grading information. The preview still shuffles its choices on the server.

To reuse the audio locally, place the MP3s in `artifacts/solo-voice/`. [The index builder](../scripts/voice/catalogue.mjs) writes `catalogue.json` and the listening page. Each entry links a card ID to four recording filenames. Each filename hashes the exact synthesis request. The separate SHA-256 in the index checks the audio bytes. Keep the entire catalogue private.

### Check coverage without spending

Run `npm run voice:bank` to see the fingerprint, missing clips, characters and reserved spending. Use `npm run voice:index` to rebuild the index once the MP3s are available. Both commands accept `-- --folder=PATH` for an alternative folder. Neither uses a Google session.

### Authorised generation

Review the [price](https://cloud.google.com/text-to-speech/pricing), [request quota](https://docs.cloud.google.com/text-to-speech/quotas) and the exact dry-run fingerprint before starting a paid run. This snapshot uses Chirp 3 HD at US$30 per million characters. The full run reserves 30 millionths of a US dollar per UTF-8 byte. This conservative count excludes any free allowance. A reservation is an upper estimate of synthesis cost. The billing account determines the actual charge.

```sh
npm run voice:bank -- --folder=PATH --generate --project=PROJECT_ID --confirm=REVIEWED_FINGERPRINT
```

The [generator](../scripts/voice/bank.mjs) spaces requests 315 ms apart. Before sending each request it reserves the cost in `attempts.tsv`, including failures and retries. The run stops if the US$4 cap cannot cover the outstanding clips. Keep the same folder, original snapshot and ledger when resuming. Never start a second run to reset the cap. If a process ended unexpectedly, verify it has stopped before clearing a stale `recording.lock`. A valid existing clip is skipped. Keep logs and spending records separate from the distributed audio.

## Verify

Run `npm run test:voice` for offline generator, budget, catalogue, player, turn and HTTP checks. With dependencies and Chrome installed, run `node scripts/voice/check-layout.mjs` to check fallback in the real Solo interface and local file playback in the listening page. CI uses simulated speech and short silent MP3s. For actual recordings, decode each file, check for silence and truncation, and compare each SHA-256 with the index. Check pronunciation separately. Run `npm run test:cloudflare` to confirm that the preview is excluded.
