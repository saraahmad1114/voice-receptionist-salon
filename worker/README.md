# LiveKit Agents worker (Python)

Real-time voice path from the PRD stack (LiveKit Agents + Gemini), alongside
the browser Web Speech API path in `../public/app.js`.

## Honest status

- **Code included, not verified live in this build.** No LiveKit or Gemini
  account/key was available, so this worker has not been run against a real
  LiveKit room. Treat it as a starting point, not a proven deployment.
- **Free hosting for the worker is unconfirmed** (PRD risk). Fallback per the
  PRD: run it locally and show a recorded demo. Do not claim a free hosted
  voice worker until you have confirmed current free-tier terms yourself.
- The browser demo (text + Web Speech voice) works without this worker.

## Run locally

```bash
cd worker
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

export LIVEKIT_URL=wss://<your-project>.livekit.cloud
export LIVEKIT_API_KEY=...        # server-side only, never commit
export LIVEKIT_API_SECRET=...     # server-side only, never commit
export GOOGLE_API_KEY=...         # Gemini key, server-side only
export RECEPTIONIST_API_URL=http://localhost:3000   # the Node app (npm start)

python agent.py dev
```

Then join the room with a LiveKit client (e.g. the LiveKit Agents Playground)
and talk to the agent.

## How it works

Speech (VAD/STT/TTS) and the Gemini model run in this worker, but **booking
decisions never do**: the `receptionist_api` tool forwards the caller's words
to `POST /api/chat`, the same deterministic agent + code validation the web UI
uses, and the worker reads back that reply. One source of truth for rules,
confirmation, and double-booking checks.
