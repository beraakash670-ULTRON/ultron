# ULTRON

An installable AI assistant app (PWA): chat, voice, photos and videos, hands-free "Hey ULTRON", and one-tap phone actions.
Powered by Google's Gemini free tier. Red-and-black theme.

## Features
Chat with streaming replies, voice messages, photos and videos, spoken replies, hands-free "Hey ULTRON", one-tap phone actions, four personalities (Villain, Plain, Coder, Teacher), memory ("remember that ..."), past chats, regenerate, text size, share-to-ULTRON and launcher shortcuts.

## Files
`server.js` (the server), `index.html` (the app), `sw.js` (offline cache), `manifest.webmanifest`, `face.jpg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `package.json`.
Keep all files in one folder (no subfolders).

## Deploy (Render, free)
1. Put every file in a GitHub repository.
2. Render > New > Web Service > pick the repository. Start Command: `node server.js`. Instance type: Free.
3. Environment variables:
   - `GEMINI_API_KEY`: free key from aistudio.google.com (required)
   - `APP_TOKEN`: your secret access code (strongly recommended)
   - `TTS_VOICE` (optional): Algenib, Gacrux, Charon, Orus or Alnilam
   - `GEMINI_MODEL`, `TTS_MODEL` (optional): override the model lists
4. Open the Render address in Chrome > menu > Install app.

## Update
Upload the changed files to GitHub. Render redeploys by itself (about a minute).
Open ULTRON; if you see "A new version is ready", tap Update. Otherwise open it twice.

## Highlights
- Voice mode: a full-screen red eye you talk to; ULTRON answers aloud and listens again.
- Notes and lists: say "add milk to my shopping list"; manage them in the menu.
- Live web search with sources, memory, past chats with search, four personalities, hands-free "Hey ULTRON".

## Good to know
- The free Gemini plan has daily and per-minute limits, and the studio voice has very small ones. ULTRON falls back to your phone's voice.
- Hands-free works only while the app is open and the screen is on.
- Anything you attach or say is sent to Google's Gemini.

## Accounts (optional): sign in with Google or a phone number
Without the settings below ULTRON works exactly as before (open, or protected by `APP_TOKEN`).
Set any of these on Render (Environment) to turn the sign-in screen on:
- `GOOGLE_CLIENT_ID`: from Google Cloud Console > APIs & Services > Credentials > Create credentials > OAuth client ID > Web application. Add your Render address under "Authorized JavaScript origins". On the OAuth consent screen add your own email as a test user.
- `ALLOWED_EMAILS`, `ALLOWED_PHONES`: comma-separated lists. If either is set, ONLY those people can sign in (phones in E.164 form like +919876543210). Leave both empty to let anyone sign up.
- `PHONE_PROVIDER`: `twilio` (real SMS; also set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SID`; SMS costs money) or `log` (no SMS: the code is printed in the Render logs; fine for you alone, never for the public).
- `DAILY_LIMIT`: chat requests per account per day (default 150). `SESSION_SECRET`: optional; by default it is derived from your keys so people stay signed in across restarts.
- `APP_TOKEN` keeps working as an owner access code ("Use the access code instead").
Chats, notes and memory stay on each phone (no cloud sync). A different account signing in on the same phone starts with a clean chat.

## Profile
Menu > Profile (or tap your account card): name, gender, date of birth and phone number. It is saved on the phone only and cleared when a different account signs in. Only name, gender and age (never the date of birth or phone) are sent to the AI, and only while "Use my name, age and gender to personalise answers" is ticked.

If SMS sign-in is set up (`PHONE_PROVIDER`), a signed-in user can also tap "Verify this number by SMS" under the phone field in the profile. Verification never signs anyone in; it only marks the number as verified on that phone. Each account can request 5 codes per day.

## Backup AI (when Gemini is out of free quota)
Set `GROQ_API_KEY` on Render (free key from console.groq.com > API Keys; no card needed). When every Gemini model is out of quota or down, ULTRON answers through Groq instead and labels the reply "BACKUP AI · Groq".
- The backup is text only: it can't see photos or video frames, listen to voice messages, or search the web. It says so when that matters.
- Free Groq limits are per model (about 30 requests a minute and roughly 1,000 a day at the time of writing; see Groq's Limits page).
- Your messages go to Groq (another company) only while the backup is used.
- Optional: `GROQ_MODEL` to choose a model. Any other OpenAI-compatible service also works: set `BACKUP_API_KEY`, `BACKUP_BASE` (for example `https://api.cerebras.ai/v1`), `BACKUP_MODEL` and optionally `BACKUP_NAME`.
- `/auth/config` on your site lists the configured backups, so you can check the setup.

## AI team (Gemini + Groq working together)
With `GROQ_API_KEY` set, menu > **AI team** controls how the two AIs cooperate:
- **Auto** (default): for real questions, Groq writes a quick draft and Gemini checks it for mistakes and gaps, then writes the final answer in ULTRON's voice. Short chat, questions about live information (news, weather, prices) and anything with photos or voice go to Gemini alone.
- **Always**: both AIs work on every text message. **Off**: Gemini only.
- The reply is labelled "Team · Groq drafted, Gemini checked", with a "See the first draft" button. If Gemini is out of quota, the draft itself is delivered as the answer.
- If the draft is slow (12 seconds, adjustable with `DRAFT_TIMEOUT_MS`) or fails, Gemini simply answers alone.
- Cost: one extra Groq request per team message. Photos and voice never go to Groq.

## Getting updates onto the phone
After you upload new files to GitHub and Render says Live, open ULTRON: an "Update" banner appears. If it doesn't, menu > **Check for updates** loads the newest version immediately and keeps your chats. The build number in that row (and in the menu header) tells you which version the phone is running; `https://YOUR-ADDRESS/ping` shows the build the server has. If the two differ, the phone is behind; if they match but you expected something newer, Render hasn't redeployed yet.
