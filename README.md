# Gavel Arena

A voice debate fighting game for the Forge Superdebate. Two ways to run it:

| | What it is | File |
|---|---|---|
| **Native Grok Bot (backup, and the take-home)** | Paste-in instructions for the Gavel bot. No app needed. | `gavel-v2.md` (original kept as `gavel-v1-fallback.md`) |
| **Gavel Arena app** | Browser game on your Mac: portraits, bars, rounds, referee, results. | `npm start` |

## Run the app

```bash
cd "/Users/patrickflanagan/Documents/Ask Chicago AI Clips/gavel-arena" && npm start
```

Then open http://localhost:4747 in **Chrome** and allow the microphone. No install step; it has no dependencies beyond Node.

- `.env` holds `XAI_API_KEY` (server only, git-ignored, never logged or sent to the browser) and `GAVEL_TEMPLATE_URL` (the QR destination for Take Gavel Home). Restart after editing.
- No key, or `GAVEL_MOCK=1`: the app runs with canned replies and shows a yellow **MOCK MODE** tag and banner on every screen.
- Hold the big button (or the space bar) to talk, release to send. Holding it while the opponent is talking cuts them off. Typing always works.
- **Projector** button goes full screen with larger captions.
- `http://localhost:4747/#home` opens straight to the Take Gavel Home screen.

## How a turn works (and why)

Push-to-talk → xAI speech-to-text → Grok reply (text) → xAI text-to-speech, one voice per fighter. A separate Grok referee call scores each exchange in the background and never delays the reply. Chosen over the realtime speech-to-speech socket because the app, not the model, owns rounds, scores and moves, and push-to-talk is immune to a loud room.

Measured on 2026-12-08: speech-to-text about 0.25 s, reply 0.6–1.2 s, first audio 0.2–0.4 s. End of speech to start of reply audio is about 1.2–1.6 s. The last measurement shows as a tooltip on **Skip voice** and in the browser console.

Scores are validated in code: award types and point values are fixed, one exchange is scored once, 8 points a side per round at most, totals never go down, a short "I'm not sure" or "what do you mean?" scores for nobody, and achievements are decided from that validated state.

## Privacy

Nothing is written to disk. A match lives in memory and its transcript is wiped when the match ends (or after 30 idle minutes). Audio is sent to xAI for transcription. The server only listens on this Mac (`127.0.0.1`).

## Event checklist

1. Plug the Mac into power and the room audio. Open Chrome at `localhost:4747`, press **Projector**.
2. Play one Lightning match to confirm mic, voice and volume.
3. Put the public template link in `.env` as `GAVEL_TEMPLATE_URL=...`, restart, and scan the QR on the Take Gavel Home screen with your own phone.
4. If the venue network drops: the page shows an error and typing or voice will fail. Switch to the native Grok Bot with `gavel-v2.md`, or `gavel-v1-fallback.md` if v2 misbehaves.

## What goes home with attendees, and what stays in the Arena

| Feature | Native Grok Bot (`gavel-v2.md`) | Gavel Arena app |
|---|---|---|
| Ten fighters, lore, fighting styles, signature moves, weak spots | Yes | Yes |
| Matchmaking, spoken reveal, "someone else" / "random" | Yes | Yes |
| Three rounds, lightning and extended modes | Yes (the bot keeps track) | Yes (the app keeps track) |
| Difficulty: Casual, Contender, Final Boss | Yes, by asking | Yes, on the welcome screen |
| Voice commands: objection, my turn, switch sides, call a witness, finish me, rematch, stop | Yes | Yes, plus buttons |
| Scoring and achievements | Yes, judged by the bot itself, as text cards | Yes, by a separate referee call, enforced in code |
| A different voice for each fighter | No, one bot voice | Yes |
| Portraits, integrity bars, round animations, sound effects | No (text cards only) | Yes |
| Guaranteed arithmetic and no double scoring | No, depends on the model | Yes |
| Works with no laptop | Yes | No, runs on the host Mac |

## Tools

- `npm test` runs a full match through the running server and checks scoring rules.
- `node scripts/scenario.mjs weak|strong|facts` prints a live debate for review.
- `node scripts/verify-live.mjs` checks the key, models, speech and judging.
- `npm run portraits -- --force` regenerates portraits (before the event only).
- `npm run voices` lists available voices; override with `GAVEL_VOICES='{"tad":"atlas"}'` in `.env`.

## Not done yet

- Animated faces and lip-sync (deferred by design).
- Phones as players: the mic needs HTTPS, so attendees cannot open the app from the host Mac's address. It would need hosting.
