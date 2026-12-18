# Solo voice playtest

This is an isolated test of ten existing cards. The first is the Scottish kelpie card. The questions stay in the same sequence so that two runs are easy to compare. Each run shuffles the choices. Use **2 minutes** to hear every option, then **60 seconds** to try the usual Solo pace.

## Play

Run `npm run voice:playtest` with Node 22 and open the local URL it prints. This uses the existing Solo client with an in-memory [round server](../scripts/voice/round.mjs). It loads no production configuration, Supabase SDK or Discord session. Starting without audio is safe. Check the pack status before deciding which voice you are hearing.

- **Leda is reading** means the question and all three choices have decoded. **Browser voice** indicates a fallback. The controls and feedback tones stay available with the voice off.
- **Replay** repeats the current card without stopping the clock. An answer, Pass, voice input, mute or leaving the page stops queued speech. A/B/C or 1/2/3 select choices. P passes and V starts voice input on supported devices.
- Reloading the same tab during a round retains the shuffled choices and deadline while the server is running. Tap Replay if the browser needs a gesture to allow audio.
- Check whether names, years and multi-word answers sound natural. Note any awkward gaps and the card number. The test has no rankings, rewards, saved reviews or changes to live play.

## Prepare recordings once

The [pack definition](../scripts/voice/pack.mjs) selects existing IDs. Restore previously generated files to `artifacts/solo-voice/` when available. Run `npm run voice:pack` to see the missing count and character total. The default command makes no network requests. The initial pack is 40 MP3s and 688 characters.

Only on an authorised [Google Cloud Text-to-Speech project](https://docs.cloud.google.com/text-to-speech/docs/create-audio-text-command-line) with billing and the API already enabled, use an authenticated gcloud session to run the following command after reviewing the estimate.

```sh
npm run voice:pack -- --generate --project=YOUR_PROJECT_ID
```

The generator uses [en-GB-Chirp3-HD-Leda](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types) with default rate and pitch. It sends only individual question and choice strings to Google. The script uses a short-lived token in memory and stops at the first error. It refuses packs above 40 clips or 1,500 characters. Check the remaining estimate before resuming an interrupted run. Never put tokens, service account files or project credentials in the game or repository.

Generated files stay outside git and the Cloudflare distribution. Playback only fetches same-origin MP3s. There is no synthesis endpoint on the preview server. Binding defaults to loopback. In Google Cloud Shell use the [private web preview](https://docs.cloud.google.com/shell/docs/using-web-preview) on port 8791 while the session is active.

## Verify

Run `npm run test:voice` for offline generator, player, turn and HTTP checks. With dependencies and Chrome installed, run `node scripts/voice/check-layout.mjs` to check the fallback path in the real Solo interface. Both checks use simulated audio. Check real recordings separately before approving a larger batch. Run `npm run test:cloudflare` to confirm that the preview is excluded.
