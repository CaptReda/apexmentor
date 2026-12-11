# APEX Mentor

A personal executive command center and live AI voice mentor, built as an installable iPhone PWA. Each person signs up for their own account, which starts empty: you tell the mentor your goals and deadlines out loud and it sets everything up. Built-in trackers cover Step 1, Pediatrics, body composition, Spanish and CV/courses, and any other goal can be tracked by %. It judges your pace without mercy, lets you run the whole app by talking, and can call you on a schedule.

- **Command Center.** Live countdowns, the Mentor Directive with 2–3 non-negotiables, a 6-pillar grid (rings or radar), a 30-second check-in, Standard/Heavy week floors and an activity feed.
- **Trackers.**
  - Step 1 subjects and Peds modules (Not Started → First Read → Reviewed → Mastered), plus Qbank and NBME.
  - Body: workouts vs target, weight/BF chart, PRs, nutrition strip.
  - Spanish Lab: streak, CEFR ladder, session log.
  - Courses/CV kanban.
- **Mentor.** A Gemini Live voice call that sees your whole dashboard and can change anything in the app through 24 tools: log, edit and delete entries; create, change, archive and delete goals; set floors and targets; manage subjects and courses; change its own personality, voice and memory; and set when it calls you. It has Spanish Sparring Mode, a transcript drawer and an action log.
- **Scheduled calls.** Pick call times (or say "call me at 7 every weekday"). Your phone gets an incoming call from APEX; the mentor opens with why it's calling. Unanswered calls are logged as missed. Optional surprise call at 7:30 PM when you're slipping.
- **Audit.** A one-tap weekly report with a score and grade, wins, missed floors, pace deltas and next week's focus. Copy or share it as Markdown.
- **Notifications.** A morning directive, plus an evening nudge only when your check-in is missing or floors are slipping.

Without Supabase the app runs in **local mode**: no accounts, data in the browser only. With Supabase it has **accounts**: email + password, every account starts from scratch, and data syncs across devices. Each environment block you add switches on one capability.

---

## 1. Run it locally (5 minutes)

Requirements: Node 20.9+ (Node 22 LTS recommended).

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. Without Supabase you land straight in an empty local dashboard. **Settings → Data → Erase all my data** starts over any time.

To try the voice mentor locally, put your key in `.env.local` and restart:

```
GEMINI_API_KEY=your-key-from-aistudio.google.com
```

Chrome and Safari allow microphone access on `localhost`. From a phone on your LAN you need HTTPS: deploy (step 3) or use `npx next dev --experimental-https`.

## 2. Create the Supabase database (optional, recommended)

Without Supabase your data stays on one device. With it, every device syncs, and the mentor's tool calls persist server-side.

1. Create a free project at https://supabase.com.
2. Open **SQL Editor → New query**, paste all of [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql), and click **Run**. Then do the same with [`supabase/migrations/0002_accounts.sql`](supabase/migrations/0002_accounts.sql), which adds accounts, the mentor persona and scheduled calls. If you use the Supabase CLI, `supabase db push` runs both.
   > `0002` deletes any rows created before accounts existed, so every account starts empty.
3. Go to **Project Settings → API** and copy:
   - the Project URL into `SUPABASE_URL`;
   - the `service_role` secret into `SUPABASE_SERVICE_ROLE_KEY`. It is only ever used on the server.
4. Restart `npm run dev`. You now get a **Create your account** screen. Sign up, and the header pill shows **Synced**. Supabase is the source of truth and each device caches your account locally.

Accounts use Supabase Auth (email + password, confirmed instantly, no email setup needed). The server scopes every query to the signed-in user. Every table has Row Level Security on with no policies, so the public keys cannot read anything. Deleting an account (Settings → Account) deletes all of its rows.

## 3. Deploy to Netlify

1. Push this folder to a GitHub repository (private is fine).
2. At https://app.netlify.com/start, choose **GitHub** and pick the repository. [`netlify.toml`](netlify.toml) already sets the build command, the publish folder and Netlify's Next.js runtime, so leave the build settings alone.
3. Before the first deploy, click **Add environment variables → Import from a .env file** and paste the keys you need. The full list, with comments, is in [`.env.example`](.env.example).

   | Variable | Needed for |
   | --- | --- |
   | `GEMINI_API_KEY` | Voice mentor |
   | `GEMINI_LIVE_MODEL` | Optional. Overrides `gemini-3.8-live` |
   | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Cloud sync, push |
   | `APEX_INVITE_CODE` | **Invite-only sign-up.** Set this. |
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Push notifications |
   | `CRON_SECRET` | Scheduled briefings |

4. Click **Deploy**. Open the `*.netlify.app` URL and create your account with the invite code.

> **Vercel works too.** [`vercel.json`](vercel.json) holds the briefing cron config, so importing the repo at https://vercel.com/new also works. Scheduled mentor calls need a 5-minute cron, which Vercel's free plan doesn't allow, so calls only run on Netlify. Some networks block `*.vercel.app`, which is why Netlify is the default here.

> **Set `APEX_INVITE_CODE`.** Without it, anyone who finds your URL can create an account and spend your Gemini quota. Generate one with `openssl rand -base64 18` and share it only with people you want to let in. Each person's data is private to their account.
>
> **Netlify site protection must be off** (Site configuration → Access & security → Visitor access → No protection). It puts a Netlify login in front of every page, which blocks the app, push and the scheduled functions.

### Push notifications

1. Generate a key pair once:
   ```bash
   npx web-push generate-vapid-keys
   ```
2. Put the public key in `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, the private key in `VAPID_PRIVATE_KEY`, and set `VAPID_SUBJECT=mailto:you@yourdomain`. Redeploy, because `NEXT_PUBLIC_*` values are baked in at build time.
3. Set `CRON_SECRET` to any random string (`openssl rand -hex 24`). The Netlify scheduled functions in [`netlify/functions/`](netlify/functions) send it to `/api/cron/briefing`. On Vercel, Vercel Cron sends it for the routes in [`vercel.json`](vercel.json).
4. The schedules are in UTC:
   - `0 12 * * *`: 7:00 AM Eastern morning directive.
   - `0 1 * * *`: 8:00 PM Eastern evening audit.

   To change them, edit `config.schedule` in `netlify/functions/briefing-*.mts` (or `vercel.json` on Vercel). Use https://crontab.guru to convert. Scheduled functions run only on the published production deploy.

## 4. Install on your iPhone

1. Open your Netlify URL in **Safari**.
2. Tap **Share → Add to Home Screen → Add**.
3. Launch **APEX** from the Home Screen. It runs full-screen, without Safari chrome.
4. Go to **Settings → Notifications → Enable daily briefings** and allow notifications. iOS only allows web push for Home Screen apps on iOS 16.4 or later, so this must be done from the installed app.
5. Tap **Send briefing now** to confirm delivery.
6. Tap the center mic and allow microphone access when prompted.
7. Optional: **Settings → Mentor calls**, turn on scheduled calls, pick times and tap **Test call now**. Calls arrive as an "APEX Mentor is calling" notification that opens an Answer/Decline screen. (A native iPhone app with real CallKit ringing is planned; the server side is ready: see `APNS_*` in `.env.example`.)

## 4b. Native iPhone app (real ringing calls + Siri)

[`ios/`](ios) holds a SwiftUI app that shows the same dashboard and adds what a web app can't do:

- **The phone really rings.** Scheduled mentor calls arrive as a VoIP push and ring through CallKit, even when the phone is locked or the app is closed. Answering connects straight to the mentor.
- **Calls keep going with the screen off.** In the app, the mic button starts a native call instead of a browser one.
- **Siri.** "Hey Siri, talk to APEX" or "Practice Spanish with APEX". No setup needed.

Setup (once):

1. In the Apple Developer portal, register the App ID `com.apexmentor.app` with **Push Notifications**, and create an APNs key (.p8).
2. Add `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID` and `APNS_BUNDLE_ID` to Netlify (see `.env.example`) and redeploy.
3. Open `ios/APEXMentor.xcodeproj` in Xcode, sign in under **Settings → Accounts**, plug in the iPhone, pick it as the run destination and press **Run**. Builds run from Xcode use Apple's sandbox push servers; TestFlight/App Store builds use production. The server handles both.
4. Sign in inside the app. The phone registers for calls automatically. **Settings → Mentor calls → Test call now** should ring it.

## 5. Using the mentor

Talk naturally. For example:

- "Finished renal first read, started GI. Did 2 study blocks and hit protein."
- "Gym done, legs. Weighed 191 at 21% this morning."
- "Forty questions, sixty-eight percent. Heavy shift week, I'm on nights."
- "New goal: submit the case report by March 15."
- "Delete yesterday's workout, I logged it twice." / "That weigh-in was 90.8, not 91.2."
- "Drop the Spanish goal." / "Push the Step 1 deadline to October."
- "Be calmer with me, and remember I train at 6am."
- "Call me every weekday at 7."
- "Let's switch to Spanish."

Each tool call shows in the action log and updates the dashboard live. When the call ends, the transcript and actions are saved under **Recent calls**. Spanish Sparring Mode can be the default (Settings) or toggled mid-call; launching from the Spanish Lab starts in sparring mode.

The mentor gets your whole dashboard as JSON at the start of each call. That includes the pace engine's verdict on every pillar, this week's floors vs actuals, streaks, recent activity and the current directive. It can set the weekly directive that heads the Command Center.

### About the model name

The app targets `gemini-3.8-live` as specified. Google versions Live models frequently, e.g. `-preview-MM-YYYY` suffixes. If calls fail with a "model not found" error, set `GEMINI_LIVE_MODEL` to the current Live model id listed in Google AI Studio. No code change is needed.

---

## How the pace engine works

Each pillar has a start date, a deadline and a curve exponent *k*. On any day:

```
expected % = (days elapsed / total days)^k × 100
delta      = actual % − expected %
ON TRACK  delta ≥ −4     WATCH  −10 ≤ delta < −4     OFF TRACK  delta < −10
```

Linear goals use *k* = 1. Step 1 exam readiness uses *k* = 1.8 (back-loaded), so dedicated prep in summer carries most of the expected progress. Edit any goal's curve in **Settings → Goals**.

How actual progress is computed for each pillar:

| Pillar | Formula |
| --- | --- |
| Peds mastery | 75% modules (First Read 0.4, Reviewed 0.75, Mastered 1) + 25% peds questions |
| Step 1 first read | Subjects past First Read, plus partial credit from in-progress subjects |
| Body | Average of weight and body-fat progress from start toward goal. The status also drops if you missed last week's workout floor. |
| Step 1 exam | 40% subject review depth + 40% Qbank completion + 20% latest NBME vs target |
| Spanish | CEFR ladder position A1 → C1 plus progress within the current level |
| CV & courses | Completed / total courses (mandatory and CV boosters) |

**Weekly floors** are the minimum viable week. They lower automatically when you mark a week **Heavy clinical shift**, and they are pro-rated by weekday. A floor counts as behind when you're under 80% of the pro-rated target. The Mentor Directive ranks floors behind and pillars off-pace, then picks the 2–3 highest-leverage actions.

## Architecture

```
app/
  page.tsx                 Command Center
  trackers/ mentor/ audit/ settings/
  manifest.ts              → /manifest.webmanifest
  api/
    health                 capability flags (which env blocks are set)
    state                  GET full state / PUT diff  (Supabase)
    mentor/session         mints Gemini Live ephemeral token + config
    mentor/tools           executes a mentor tool call, persists the diff
    push/subscribe         save/remove a device's push subscription
    push/send-now          send the current briefing to every device
    cron/briefing          scheduled briefing: morning directive / evening nudge (all accounts)
    cron/calls             every 5 min: dial due scheduled calls, log missed ones
    auth                   sign up / sign in / refresh (Supabase Auth)
    account                change password, erase data, delete account
    calls                  answer a call, register the iPhone app, test call
lib/
  types.ts  empty.ts  dates.ts  horizons.ts
  pace.ts                  progress formulas, pace engine, floors, streaks
  directive.ts             Mentor Directive + notification copy
  audit.ts                 weekly audit + Markdown
  actions.ts               pure reducer shared by UI, tools and server
  tools.ts                 Gemini function declarations + executor
  mentor-context.ts        persona + dashboard JSON system instruction
  store.tsx                client store: localStorage + diff sync
  sync.ts                  reference-equality diff → minimal upserts
  client/audio.ts          mic capture (16 kHz PCM worklet) + 24 kHz playback
  server/                  Supabase, auth, push, calls, APNs, validation (server-only)
public/sw.js               offline shell + push handler
netlify/functions/         scheduled briefings + call dialer (Netlify)
supabase/migrations/       SQL schema
```

The key design choices:

- **Every change is an action through one pure reducer.** That holds for taps, mentor tool calls and imports. The UI and the server apply identical logic, so a voice-logged workout and a tapped one are indistinguishable.
- **Diff-based sync.** After each change the store compares collections by reference and upserts only the rows that changed. Local writes are instant. Cloud writes are debounced; a failed save is retried when the app regains focus or the network returns.
- **Secrets never reach the browser.**
  - The Gemini key mints single-use tokens, locked to the model and to a config that the server builds.
  - The Supabase key is service-role and used on the server only.
  - Every data route requires a signed-in session and only ever touches that user's rows.
  - Cron routes require `CRON_SECRET`.

## Scripts

```bash
npm run dev        # local dev server
npm run build      # production build
npm run typecheck  # tsc --noEmit
npm run lint       # eslint
npm run icons      # regenerate public/icons from scripts/generate-icons.mjs
```

## Troubleshooting

- **Header shows "Local" when deployed.** `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are missing or wrong. **Settings → Integrations** shows the exact error.
- **"Voice mentor not configured".** `GEMINI_API_KEY` isn't set in the environment that's running. Redeploy after adding it.
- **The mentor connects, then drops immediately.** The model id is probably wrong. See *About the model name* above.
- **No sound on iPhone.** Turn off the ring/silent switch, or raise the volume once the call is live. The audio session is set to play-and-record.
- **Notifications button missing on iPhone.** Open the app from the Home Screen icon, not from Safari.
