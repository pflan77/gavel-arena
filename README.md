# Gavel Arena

Gavel is a voice debate game about AI. You say where you stand, and it matches you with one of ten fictional opponents built to argue the other side. It was made by Forge (Chicago) for the Forge Superdebate.

There are five ways to use it. Only the first needs an API key.

**No API key is included in this repo.** To run the app with real voices and replies you must create your own xAI key, and its usage is billed to your own xAI account. Steps are under [Add your xAI API key](#step-4-add-your-xai-api-key).

| | What you get | Needs | Jump to |
|---|---|---|---|
| 1 | **Gavel Arena app**: the full game in a browser, with portraits, score bars, rounds, a referee and a different voice per fighter | A Mac or PC, Node, Chrome, an xAI API key | [Install](#1-gavel-arena-app) |
| 2 | **Gavel on Grok Bot**: voice debates on your phone | A Grok account | [Install](#2-gavel-on-grok-bot) |
| 3 | **Gavel in any AI assistant, on your phone** | ChatGPT, Claude, Gemini or Grok | [Install](#3-gavel-in-any-ai-assistant-on-your-phone) |
| 4 | **Gavel at home, with a scoreboard** | Any AI assistant, ideally on a laptop | [Install](#4-gavel-at-home-with-a-scoreboard) |
| 5 | **Two follow-on prompts**: build your own debater, or a new cast for a new topic | Any AI assistant | [Install](#5-the-two-follow-on-prompts) |

---

## 1. Gavel Arena app

Follow these steps and you get your own Gavel Arena link, `http://localhost:4747`, running on your own computer. It works the same as the original: same fighters, same voices, same game.

### What you need

- **A Mac, Windows or Linux computer.**
- **Node.js 22 or newer.** The app has no other dependencies, so there is no `npm install` step.
- **Google Chrome.** The microphone features were built for Chrome.
- **Your own xAI API key** for real voices and replies. Without one the app still runs, in mock mode with canned replies.

### Step 1. Install Node.js

Download the LTS installer from https://nodejs.org and run it. Then open a terminal (Terminal on a Mac, PowerShell on Windows) and check it worked:

```bash
node -v
```

It should print a version number of 22 or higher.

### Step 2. Download Gavel Arena

With git:

```bash
git clone https://github.com/pflan77/gavel-arena.git
```

Without git: on the GitHub page press **Code**, then **Download ZIP**, and unzip it.

Then go into the folder (if you used the ZIP, the folder is named `gavel-arena-main`):

```bash
cd gavel-arena
```

### Step 3. Create your settings file

Mac or Linux:

```bash
cp .env.example .env
```

Windows (PowerShell):

```powershell
Copy-Item .env.example .env
```

### Step 4. Add your xAI API key

You must use your own key. None is included, and nobody else's key will work for you.

1. Sign in at https://console.x.ai and create an API key. API usage is billed by xAI to your account.
2. Open the `.env` file you just created in a text editor.
3. Put the key after `XAI_API_KEY=` on the first line, with no spaces or quotes:

   ```
   XAI_API_KEY=your-key-here
   ```

4. Save the file. Restart the app if it is already running.

Keeping the key safe:

- `.env` is listed in `.gitignore`, so git will not commit it. Never put the key in `.env.example` or any other file.
- The key stays on the server. It is never sent to the browser and never written to the log.
- If a key is ever exposed, delete it in the xAI console and create a new one.

You can skip this step to try the app in mock mode first.

### Step 5. Start it

```bash
npm start
```

The terminal prints `Gavel Arena on http://localhost:4747`. Leave that window open: the link works for as long as it is running. Press `Ctrl+C` to stop it.

### Step 6. Open your link

Open http://localhost:4747 in Chrome and allow the microphone when asked.

To check your key, models and speech are working, open a second terminal in the same folder and run:

```bash
node scripts/verify-live.mjs
```

### About your link

- **It is yours and it is local.** `localhost` means "this computer", so the link opens your copy only on the computer running it. Nobody else can open it, and other people's links will not open on yours.
- **Showing it to a room:** connect that computer to a TV or projector and put Chrome on the big screen.
- **It is not a public website.** Putting it on the internet for other people's phones would need a hosting service with HTTPS, and your key would pay for every visitor. That is not set up here.
- **"Address already in use"** when starting means something else has port 4747. Change `PORT=4747` in `.env` to another number such as `4800`, start again, and use `http://localhost:4800`.
- **QR codes on the Take Gavel Home screen** are optional. They need the `qrencode` tool (on a Mac: `brew install qrencode`) and your own links in `.env`, listed below.

### No key? Mock mode

With no key, or with `GAVEL_MOCK=1` in `.env`, the app runs with canned replies and shows a yellow **MOCK MODE** tag on every screen. Useful for trying the interface before you pay for anything.

### Other settings in `.env`

All optional. Restart after changing any of them.

| Setting | What it does |
|---|---|
| `PORT` | Port to serve on. Default `4747`. |
| `GAVEL_TEMPLATE_URL` | Link behind the "Grok Bot" QR code on the Take Gavel Home screen. |
| `GAVEL_PHONE_URL` | Download link behind the "Any LLM, on your phone" QR code. |
| `GAVEL_FILE_URL` | Download link behind the "At home" QR code. |
| `GAVEL_PROMPT1_URL`, `GAVEL_PROMPT2_URL` | Download links behind the two QR codes on the Keep Going screen. |
| `GAVEL_VOICES` | Override a fighter's voice, for example `{"tad":"atlas"}`. `npm run voices` lists the choices. |
| `GAVEL_MOCK` | Set to `1` to force mock mode. |

If the phone and file links are left empty, those QR codes point at this computer's address on the local network, which only works for phones on the same Wi-Fi.

### How to play

- **Hands-free mode** (on by default): the microphone opens by itself when it is the player's turn and sends when they stop talking. Turn it off on the welcome screen to use the talk button or the space bar instead.
- **Voice commands**: "objection", "my turn", "switch sides", "call a witness", "finish me".
- Typing always works as a fallback.
- Click **GAVEL ARENA** in the top bar to go back to the start.

### External microphone

Chrome keeps its own microphone choice. The app looks for a DJI wireless receiver and switches to it when it is carrying sound; otherwise it uses Chrome's default microphone. To use a different microphone, choose it in Chrome's site settings for `localhost:4747`.

---

## 2. Gavel on Grok Bot

1. On your phone, open https://x.ai/bot/IwFsIWYP9psPEfaJs7j8F
2. Sign in to Grok if asked, and add the bot.
3. Start a voice chat and say where you stand on AI.

**To build your own copy of the bot instead:** create a new Grok Bot and paste the contents of [`gavel-v2-compact.md`](gavel-v2-compact.md) into its instructions. That file is trimmed to fit Grok Bot's 20,000-character limit. [`gavel-v2.md`](gavel-v2.md) is the full-length version and [`gavel-v1-fallback.md`](gavel-v1-fallback.md) is the simpler original.

No API key needed.

## 3. Gavel in any AI assistant, on your phone

1. Download [`public/take-home/gavel-mobile.md`](public/take-home/gavel-mobile.md).
2. Open a new chat in ChatGPT, Claude, Gemini or Grok.
3. Attach the file and send the word **start**.
4. Switch to voice mode if your assistant has one.

The file begins with these same setup steps. No API key needed.

## 4. Gavel at home, with a scoreboard

1. Download [`public/take-home/gavel-home.md`](public/take-home/gavel-home.md).
2. Open a new chat in any AI assistant, ideally on a laptop.
3. Attach the file and send the word **start**.

This edition keeps rounds and a running scoreboard in the chat. No API key needed.

## 5. The two follow-on prompts

Each works the same way: download the file, attach it to a new chat in any AI assistant, and follow the setup steps at the top.

- [`public/take-home/build-my-debater.md`](public/take-home/build-my-debater.md): "Based on who I am, what kind of debater would I be? Help me build that character."
- [`public/take-home/build-your-own-debaters.md`](public/take-home/build-your-own-debaters.md): "What different topic would I want to build debaters for?"

No API key needed.

---

## How the app works

Speech goes to xAI speech-to-text, then to a Grok model for the reply, then to xAI text-to-speech with one voice per fighter. A separate referee call scores each exchange in the background so it never delays the reply.

Scores are validated in code: award types and point values are fixed, one exchange is scored once, a side can win at most 8 points a round, totals never go down, and achievements are decided from that validated state.

## Privacy

- Nothing is written to disk. A match lives in memory and its transcript is wiped when the match ends, or after 30 idle minutes.
- Audio is sent to xAI for transcription.
- The server accepts connections from the local network, but other devices can only fetch the take-home page, the take-home files and the logo. The game and every API route answer only to the computer it runs on.

## Tools

- `npm test` runs a full match through the running server and checks the scoring rules.
- `node scripts/scenario.mjs weak|strong|facts` prints a live debate for review.
- `node scripts/verify-live.mjs` checks the key, models, speech and judging.
- `npm run portraits -- --force` regenerates the fighter portraits.
- `npm run voices` lists available voices.

## Not done

- Animated faces and lip-sync.
- Phones as players: the microphone needs HTTPS, so the game cannot be opened from another device on the network. It would need hosting.

The ten fighters are fictional characters with original portraits. They are not based on real people.
