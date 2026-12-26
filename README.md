# Voice Receptionist for a Made-Up Salon — $0 MVP

A caller books, changes, or cancels a salon appointment by **voice or text in
the browser**; the owner reviews bookings, transcripts, latency, and cost in a
dashboard behind sign-in. The salon (**Lumière Locks Salon**) and every
booking are **synthetic demo data** — no real business, caller, or customer
details.

Built from PRD 1 in `../PRD.txt` (Dec 26, 2026). Honest scope: this is a
working, tested MVP of the booking brain + browser voice + dashboard, with
the LiveKit/Gemini/Supabase production pieces included as code/schema but
**not verified live** (no accounts/keys were available in this build). See
[Built vs not-yet](#built-vs-not-yet-vs-prd-r1r6).

## Demo

```bash
npm start          # zero-dependency Node 24, http://localhost:3000
```

Open it on a phone-sized screen, tap **🎙 Talk** (Chrome/Edge; the browser's
speech recognition + voice), or type. Try:

- “Book a haircut tomorrow at 2pm, my name is Jamie Lee” → it asks you to
  **confirm** before anything is booked; say “yes”.
- “What are your hours?” · “How much is a manicure?”
- “Do you sell wedding dresses?” → “I don't know” + callback offer.
- “Cancel booking BK-1001” / “Reschedule BK-1002 to tomorrow at 2pm”.
- Owner dashboard: sign in with the synthetic demo credentials
  **`owner` / `demo1234`** to see bookings, callbacks, transcripts, measured
  latency, and cost.

> **Demo video:** _placeholder — record a 60-second phone screen capture of a
> voice booking + dashboard and link it here before sharing._ (PRD shared
> requirement; not recorded in this build.)

## Measured results (actual local run, not estimates)

From `npm run eval` — 30 scripted conversations against the agent logic,
fixed clock, fresh seeded store per case. Full method and per-case table in
[EVAL.md](EVAL.md); raw data in `eval/results.json`. Re-run to refresh;
numbers move slightly between runs.

| Metric | Result | PRD target |
|---|---|---|
| Pass rate | **30/30 (100%)** | 90% of 30 test calls |
| Double bookings | **0** (invariant asserted in every case) | zero |
| Reply latency, server agent handling per turn | avg 0.68 ms · p50 0.17 ms · p95 1.33 ms · max 22.53 ms | reply starts < 2 s for most turns |
| Turns under 2 s | 100% of 53 turns | most |
| Cost per eval run / local demo | **$0** | $0 budget |
| Unit/integration tests | **28/28 pass** (`npm test`, `node --test`) | — |

Read the latency honestly: it is **in-process deterministic agent handling
time** on the eval machine. It excludes browser speech recognition/synthesis,
network, and any model call — those still need measuring on a real phone and
a real LiveKit room before claiming end-to-end voice latency. The eval is
also not 30 real calls; it is 30 scripted conversations (the PRD's own
fallback framing). What it does prove: booking rules, confirmation,
validation, FAQ/callback behavior, and zero double-bookings under the tested
cases, including two callers racing to confirm the same slot.

**Cost formula:** $0 by default (no paid calls). If the optional Gemini FAQ
fallback is enabled, the dashboard estimates
`geminiCalls × ~800 tokens × GEMINI_EST_USD_PER_1K_TOKENS / 1000`, with the
rate operator-set from current vendor pricing (default 0). That is an
illustrative estimate, not a vendor quote.

## Architecture

```mermaid
flowchart LR
  Caller["Caller (phone browser)"] -->|"voice: Web Speech API<br/>or text"| UI["public/ vanilla UI<br/>phone-friendly"]
  UI -->|"POST /api/chat<br/>rate-limited"| API["src/app.js<br/>node:http, zero deps"]
  API --> Agent["src/agent.js<br/>rule-based intent +<br/>slot filling (not an LLM)"]
  Agent --> Validate["src/validate.js<br/>past / closed / hours /<br/>double-booking / service"]
  Agent --> FAQ["src/salon.js<br/>services, hours, FAQ data"]
  Agent -.->|"unknown question only,<br/>if GEMINI_API_KEY set<br/>(server-side key)"| Gemini["Gemini API<br/>optional fallback"]
  Agent --> Store["src/store.js<br/>in-memory default<br/>(optional JSON file)"]
  Store -.->|"production path"| Supabase[("Supabase Postgres<br/>supabase/schema.sql")]
  Owner["Owner"] -->|"demo sign-in"| Dash["Dashboard<br/>bookings · transcripts<br/>latency · cost"]
  Dash --> API
  Worker["worker/agent.py<br/>LiveKit Agents (Python)<br/>STT/TTS + Gemini"] -.->|"same POST /api/chat<br/>one source of truth"| API
```

### Stack choices, honestly labeled

- **Zero-dependency Node 24** (`node:http`, `node:test`) + vanilla JS UI is a
  **$0 substitute for Next.js**: nothing to install, runs anywhere Node 24
  runs, and deploys to Vercel as static `public/` + a serverless handler
  (`api/index.js` + `vercel.json`). What you give up vs Next.js: framework
  routing/SSR ecosystem. The API surface is small enough that this is a fair
  trade for a $0 MVP; porting the UI to Next.js later does not change the
  agent/validation core.
- **The booking agent is deterministic rule-based code, not an LLM**, and
  never claims otherwise in the UI. Intent + slot filling in `src/agent.js`;
  every booking decision is validated in code (`src/validate.js`) — past
  dates/times, Sunday-closed, outside hours (including service duration),
  overlapping/double bookings, unknown services — and **book/change/cancel
  all require an explicit “yes” confirmation** before committing, with
  re-validation at commit time so a slot taken meanwhile cannot double-book.
- **Gemini is optional and server-side only** (`src/gemini.js`): used solely
  as a fallback for unknown FAQ-style questions when `GEMINI_API_KEY` is set,
  constrained to the salon FAQ facts, with graceful fallback to “I don't
  know” + callback offer. Booking decisions never go through the model. The
  key is read from the environment on the server and never sent to the
  browser.
- **Browser voice** uses the Web Speech API (`speechRecognition` +
  `speechSynthesis`), feature-detected with a clear text fallback where
  unsupported (e.g. some browsers block recognition). This is the $0 voice
  path that works today.
- **LiveKit Agents Python worker** (`worker/agent.py`) is the PRD's real-time
  voice path: speech + Gemini in the worker, booking decisions delegated to
  the same `/api/chat`. **Not verified live** in this build and **free
  hosting for the worker is unconfirmed** (PRD risk) — run it locally and
  show a recorded demo until current free-tier terms are confirmed. See
  `worker/README.md`.
- **Data:** in-memory store by default (seeded synthetic bookings
  BK-1001–1003; resets on restart — labeled in the dashboard), optional local
  JSON file via `DATA_FILE`. `supabase/schema.sql` is the production schema,
  including a Postgres exclusion constraint so double-bookings are rejected
  by the database too, RLS on, service-role key server-side only. Wiring the
  app to Supabase is **not** done yet (needs Sara's Supabase project).
- **Rate limits** on every public endpoint (per-IP fixed window; stricter for
  login), configurable via env. **API keys stay on the server.**

## Built vs not-yet vs PRD R1–R6

| ID | Requirement | Status |
|---|---|---|
| R1 | Caller talks to the agent in the browser | **Built (browser voice):** Web Speech recognition + spoken replies with text fallback. **Not yet:** verified end-to-end voice latency on a real phone; LiveKit room conversation (worker code included, unverified live). |
| R2 | Books, changes, cancels; confirmation | **Built:** all three with explicit yes/no confirmation before committing; decline commits nothing. |
| R3 | Validates every booking in code | **Built + tested:** past, closed Sunday, outside hours incl. duration, double-booking (incl. commit-time race), unknown service. |
| R4 | Answers from business FAQ; unknown → “I don't know” | **Built:** FAQ data in `src/salon.js`; unknown → “I don't know” + callback offer (optional Gemini fallback, FAQ-constrained). |
| R5 | Hands off to a person; callback saved | **Built:** callback name+phone saved, shown in dashboard. No real outbound call (out of scope: no phone numbers). |
| R6 | Owner dashboard behind sign-in: bookings, transcripts, latency, cost | **Built:** demo sign-in `owner`/`demo1234` (synthetic, env-changeable); measured per-turn latency; $0 local cost + labeled estimate formula. |

Shared requirements: phone-friendly web app ✔ · $0/free tiers only ✔ ·
made-up data ✔ · keys server-side ✔ · rate limits on public endpoints ✔ ·
README with diagram/pass rate/latency/cost/limits ✔ (demo video =
placeholder, see above) · Next.js/Supabase/Vercel — substituted/deferred as
labeled above (Vercel-ready; Supabase schema included, not wired; Next.js
replaced by zero-dep Node).

Out of scope per PRD and still out: phone numbers, payments, multiple
businesses, non-English languages.

## Known limits

- Rule-based understanding: phrasings outside the intent/slot patterns fall
  back to “I don't know” + callback rather than guessing. Date/time parsing
  covers ISO, month-name, weekday, today/tomorrow, am/pm, noon, and bare
  hours in salon hours (“at 4” = 4 PM); it is not a general NLP parser.
- One salon, one chair: any overlap on the same date/time conflicts (no
  multiple stylists/chairs). Phone number is optional for bookings (required
  for callbacks). No reminders, payments, or calendar sync.
- In-memory default loses data on restart and does not share state across
  serverless instances — use Supabase before any real deployment. Demo
  sign-in is a shared synthetic credential, not real auth.
- Browser speech recognition quality/availability varies by browser and
  needs microphone permission; LiveKit worker + Gemini paths are unmeasured
  until run with real accounts.
- Free-tier limits (Vercel/Supabase/LiveKit/Gemini) change — confirm current
  terms before building on them, per the PRD.

## Run, test, eval

```bash
npm start        # http://localhost:3000 (PORT env to change)
npm test         # node --test — 28 tests
npm run eval     # 30 cases → EVAL.md + eval/results.json, exit 1 below 90%
```

No `npm install` needed: zero dependencies. Node ≥ 24.

## Deploy (free tiers — confirm current limits first)

**Vercel (web app):** import this repo/folder in Vercel; no build command
needed — `public/` is served statically and `/api/*` rewrites to
`api/index.js` via `vercel.json`. Set env vars in the Vercel dashboard
(below). Caveat: in-memory state resets between serverless instances, so
bookings won't persist reliably until Supabase is wired.

**Supabase (data):** create a free project, run `supabase/schema.sql` in the
SQL editor, then wire `src/store.js` to Postgres using the service-role key
server-side only (not yet implemented — needs Sara's project + keys).

**LiveKit (voice worker):** create a LiveKit Cloud project, run
`worker/agent.py` locally first (`worker/README.md`). Free hosting for an
always-on worker is **unconfirmed** — do not assume it; local + recorded
demo is the PRD fallback.

**What Sara must provide to go further:** a Gemini API key (optional FAQ
fallback + worker), LiveKit account/keys (worker), Supabase project/keys
(durable data), a Vercel account (hosting), and a recorded demo video.
Nothing here needs a paid tier to try locally.

## Environment variables

See `.env.example`. All optional for the local demo:
`PORT`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_EST_USD_PER_1K_TOKENS`,
`DATA_FILE`, `RATE_LIMIT_PER_MINUTE`, `LOGIN_RATE_LIMIT_PER_MINUTE`,
`DEMO_OWNER_USER`, `DEMO_OWNER_PASSWORD`. Worker-only:
`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `GOOGLE_API_KEY`,
`RECEPTIONIST_API_URL`.

## Layout

```
server.js            local entry (npm start)
api/index.js         Vercel serverless handler
public/              phone-friendly UI (chat, browser voice, dashboard)
src/agent.js         deterministic intent + slot-filling agent
src/validate.js      booking validation in code (R3)
src/salon.js         made-up salon: services, hours, FAQ
src/store.js         in-memory/file store, seeded synthetic bookings, metrics
src/app.js           HTTP API, rate limits, demo sign-in, dashboard
src/gemini.js        optional server-side Gemini FAQ fallback
src/ratelimit.js     per-IP fixed-window limiter
worker/              LiveKit Agents Python worker (unverified live)
supabase/schema.sql  production Postgres schema (not yet wired)
eval/run-eval.mjs    30-case eval → EVAL.md
test/                node --test suites (validate, agent, api)
```
