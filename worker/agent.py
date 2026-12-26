"""LiveKit Agents voice worker for the made-up salon receptionist.

Honest status: this worker is code-complete but NOT verified live in this
$0 build (no LiveKit/Gemini accounts or keys were available, and free
hosting for the worker is unconfirmed per the PRD). Run it locally:

    pip install -r requirements.txt
    # set LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, GOOGLE_API_KEY
    python agent.py dev

Design: the worker handles speech (STT/TTS via LiveKit plugins + Gemini)
but every booking decision is delegated to the same deterministic HTTP API
the web UI uses (POST /api/chat), so validation/confirmation rules live in
exactly one place (src/agent.js + src/validate.js). The model never writes
bookings directly. Synthetic data only.
"""

import os

import httpx
from livekit.agents import Agent, AgentSession, JobContext, WorkerOptions, cli, function_tool
from livekit.plugins import google, silero

RECEPTIONIST_API = os.environ.get("RECEPTIONIST_API_URL", "http://localhost:3000")


class SalonReceptionist(Agent):
    def __init__(self) -> None:
        super().__init__(
            instructions=(
                "You are the voice receptionist for Lumiere Locks Salon, a made-up salon. "
                "For anything about booking, changing, cancelling, salon questions, or "
                "callbacks, call the receptionist_api tool with the caller's exact words "
                "and read back its reply. Never invent availability, prices, or policies. "
                "If the tool says it does not know, say so and offer a callback."
            )
        )
        self._session_id: str | None = None

    @function_tool
    async def receptionist_api(self, caller_words: str) -> str:
        """Send the caller's words to the deterministic booking agent and return its reply."""
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(
                f"{RECEPTIONIST_API}/api/chat",
                json={"sessionId": self._session_id, "message": caller_words},
            )
            response.raise_for_status()
            data = response.json()
        self._session_id = data["sessionId"]
        return data["reply"]


async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect()
    session = AgentSession(
        vad=silero.VAD.load(),
        # Gemini via LiveKit's Google plugin; key stays server-side (env only).
        llm=google.LLM(model=os.environ.get("GEMINI_MODEL", "gemini-2.0-flash")),
        stt=google.STT(),
        tts=google.TTS(),
    )
    await session.start(agent=SalonReceptionist(), room=ctx.room)
    await session.generate_reply(
        instructions="Greet the caller as Lumiere Locks Salon and ask how you can help."
    )


if __name__ == "__main__":
    cli.run_app(WorkerOptions(entrypoint_fnc=entrypoint))
