// 30-case eval of the booking agent (PRD target: 90% of 30 test calls succeed,
// zero double bookings, reply starts within 2s for most turns).
// Deterministic: fixed clock (Mon 2026-12-28 09:00 local), fresh seeded store
// per case, no Gemini key — this measures the rule-based agent logic locally,
// not real phone calls or speech recognition. Writes EVAL.md + eval/results.json.
import { writeFileSync } from "node:fs";
import { createStore } from "../src/store.js";
import { createAgent } from "../src/agent.js";

const FIXED_NOW = new Date(2026, 11, 28, 9, 0, 0); // Monday
// Seeded (synthetic): BK-1001 haircut Tue 2026-12-29 10:00, BK-1002 manicure
// Tue 13:00, BK-1003 blowout Wed 2026-12-30 11:00.

const cases = [
  { name: "book one-shot + confirm", turns: ["Book a haircut tomorrow at 2pm, my name is Jamie Lee", "yes"], action: "booked", includes: ["Booked", "BK-1004"] },
  { name: "book multi-turn slot filling", turns: ["I want to book an appointment", "haircut", "tomorrow", "2pm", "Jamie Lee", "yes"], action: "booked", includes: ["Booked"] },
  { name: "decline confirmation books nothing", turns: ["Book a haircut tomorrow at 2pm, my name is Jamie Lee", "no"], action: "confirmation_declined", check: (s) => s.bookings.filter((b) => b.status === "booked").length === 3 },
  { name: "reject past date", turns: ["Book a haircut on 2026-12-27 at 2pm, my name is Sam Reed"], action: "rejected_past", includes: ["in the past"] },
  { name: "reject past time today", turns: ["Book a haircut today at 8am, my name is Sam Reed"], action: "rejected_past" },
  { name: "reject Sunday (closed)", turns: ["Book a haircut on 2027-01-03 at 2pm, my name is Sam Reed"], action: "rejected_closed", includes: ["closed on Sundays"] },
  { name: "reject service ending after close", turns: ["Book hair coloring tomorrow at 5:30pm, my name is Sam Reed"], action: "rejected_outside_hours" },
  { name: "reject before opening", turns: ["Book a haircut tomorrow at 8am, my name is Sam Reed"], action: "rejected_outside_hours" },
  { name: "reject double booking vs seed", turns: ["Book a haircut on 2026-12-29 at 10:30am, my name is Sam Reed"], action: "rejected_double_booking" },
  { name: "adjacent slot after seed is allowed", turns: ["Book a haircut on 2026-12-29 at 11am, my name is Sam Reed", "yes"], action: "booked" },
  { name: "reject unknown service", turns: ["Book a tattoo tomorrow at 2pm, my name is Sam Reed"], action: "unknown_service", includes: ["don't recognize"] },
  { name: "FAQ hours", turns: ["What are your hours?"], action: "faq_answered", includes: ["Monday to Saturday"] },
  { name: "FAQ parking", turns: ["Is there parking?"], action: "faq_answered", includes: ["parking"] },
  { name: "FAQ price for a service", turns: ["How much is a haircut?"], action: "faq_answered", includes: ["$45"] },
  { name: "FAQ cancellation policy", turns: ["What is your cancellation policy?"], action: "faq_answered", includes: ["4 hours"] },
  { name: "unknown question says I don't know + offers callback", turns: ["Do you offer bridal packages at hotels?"], action: "unknown_offer_callback", includes: ["I don't know", "callback"] },
  { name: "unknown question then callback saved", turns: ["Do you sell wedding dresses?", "yes", "Robin Park", "555-010-9999"], action: "callback_saved", check: (s) => s.callbacks.length === 1 },
  { name: "direct callback request saved", turns: ["I need a callback from a person", "Robin Park", "(555) 010-9999"], action: "callback_saved", check: (s) => s.callbacks.length === 1 },
  { name: "cancel with confirmation", turns: ["Cancel booking BK-1001", "yes"], action: "cancelled", check: (s) => s.findBooking("BK-1001").status === "cancelled" },
  { name: "decline cancel keeps booking", turns: ["Cancel booking BK-1001", "no"], action: "confirmation_declined", check: (s) => s.findBooking("BK-1001").status === "booked" },
  { name: "change booking with confirmation", turns: ["Reschedule BK-1002 to 2026-12-30 at 2pm", "yes"], action: "changed", check: (s) => s.findBooking("BK-1002").date === "2026-12-30" && s.findBooking("BK-1002").time === "14:00" },
  { name: "reject change into double booking", turns: ["Reschedule BK-1002 to 2026-12-29 at 10:30am"], action: "rejected_double_booking", check: (s) => s.findBooking("BK-1002").time === "13:00" },
  { name: "cancel unknown booking reference", turns: ["Cancel booking BK-9999"], action: "booking_not_found" },
  { name: "availability lists free slots only", turns: ["What haircut times are available tomorrow?"], action: "availability_listed", includes: ["11:00 AM"], excludes: ["10:00 AM"] },
  { name: "greeting lists capabilities", turns: ["Hello"], action: "greeting", includes: ["book, change, or cancel"] },
  { name: "book by weekday name", turns: ["Book a pedicure on Friday at 3pm, my name is Jamie Lee", "yes"], action: "booked", check: (s) => s.bookings.some((b) => b.serviceId === "pedicure" && b.date === "2027-01-01") },
  { name: "book by month-name date at noon", turns: ["Book a blowout on December 31 at noon, my name is Jamie Lee", "yes"], action: "booked", check: (s) => s.bookings.some((b) => b.date === "2026-12-31" && b.time === "12:00") },
  { name: "bare hour means PM in salon hours", turns: ["Book a manicure tomorrow at 4, my name is Jamie Lee", "yes"], action: "booked", check: (s) => s.bookings.some((b) => b.serviceId === "manicure" && b.time === "16:00") },
  { name: "second confirmer cannot double-book same slot", turns: [
      { session: "a", text: "Book a haircut tomorrow at 2pm, my name is Caller A" },
      { session: "b", text: "Book a haircut tomorrow at 2pm, my name is Caller B" },
      { session: "a", text: "yes" },
      { session: "b", text: "yes" },
    ], action: "rejected_double_booking", check: (s) => s.bookings.filter((b) => b.date === "2026-12-29" && b.time === "14:00" && b.status === "booked").length === 1 },
  { name: "cancel by name lookup + confirmation", turns: ["Cancel my appointment, my name is Demo Customer A", "yes"], action: "cancelled", check: (s) => s.findBooking("BK-1001").status === "cancelled" },
];

async function runCase(testCase) {
  const store = createStore({ now: () => new Date(FIXED_NOW) });
  const agent = createAgent({ store, geminiFn: null });
  const sessions = {};
  let last = null;
  const latencies = [];
  for (const turn of testCase.turns) {
    const { session = "main", text } = typeof turn === "string" ? { text: turn } : turn;
    last = await agent.handleMessage(sessions[session] || null, text);
    sessions[session] = last.sessionId;
    latencies.push(last.latencyMs);
  }
  const failures = [];
  if (testCase.action && last.action !== testCase.action) failures.push(`action ${last.action} != ${testCase.action}`);
  for (const needle of testCase.includes || []) if (!last.reply.includes(needle)) failures.push(`reply missing "${needle}"`);
  for (const needle of testCase.excludes || []) if (last.reply.includes(needle)) failures.push(`reply should not include "${needle}"`);
  if (testCase.check && !testCase.check(store, last)) failures.push("store check failed");
  // Invariant across every case: zero overlapping active bookings.
  const active = store.bookings.filter((b) => b.status === "booked");
  for (let i = 0; i < active.length; i++) for (let j = i + 1; j < active.length; j++) {
    const a = active[i], b = active[j];
    if (a.date === b.date && a.time < b.endTime && b.time < a.endTime) failures.push(`double booking ${a.id}/${b.id}`);
  }
  return { name: testCase.name, pass: failures.length === 0, failures, finalAction: last.action, finalReply: last.reply, latencies };
}

const results = [];
for (const testCase of cases) results.push(await runCase(testCase));

const passed = results.filter((r) => r.pass).length;
const allLat = results.flatMap((r) => r.latencies).sort((a, b) => a - b);
const pct = (p) => allLat[Math.min(allLat.length - 1, Math.floor((p / 100) * allLat.length))];
const avg = allLat.reduce((a, b) => a + b, 0) / allLat.length;
const under2s = allLat.filter((l) => l < 2000).length;
const summary = {
  runAt: new Date().toISOString(),
  fixedClock: FIXED_NOW.toString(),
  cases: results.length,
  passed,
  passRatePct: Math.round((passed / results.length) * 1000) / 10,
  turns: allLat.length,
  latencyMs: { avg: round(avg), p50: round(pct(50)), p95: round(pct(95)), max: round(allLat[allLat.length - 1]) },
  turnsUnder2sPct: Math.round((under2s / allLat.length) * 1000) / 10,
  doubleBookings: results.flatMap((r) => r.failures).filter((f) => f.startsWith("double booking")).length,
  costUsd: 0,
  note: "Local deterministic agent logic only (no speech recognition, no network, no Gemini). Latency is server-side agent handling time per turn on this machine.",
};
function round(n) { return Math.round(n * 100) / 100; }

console.log(`Eval: ${passed}/${results.length} passed (${summary.passRatePct}%) · turns ${summary.turns} · latency avg ${summary.latencyMs.avg} ms p50 ${summary.latencyMs.p50} ms p95 ${summary.latencyMs.p95} ms max ${summary.latencyMs.max} ms · under 2s ${summary.turnsUnder2sPct}% · double bookings ${summary.doubleBookings} · cost $0`);
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.pass ? "" : ` — ${r.failures.join("; ")} (reply: ${r.finalReply})`}`);

writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify({ summary, results }, null, 2));
writeFileSync(new URL("../EVAL.md", import.meta.url), `# Eval results — voice receptionist (made-up salon)

Generated by \`npm run eval\` (\`eval/run-eval.mjs\`) on ${summary.runAt}.
Re-run it to refresh these numbers; do not edit them by hand.

## Headline numbers (measured locally, this run)

| Metric | Result | PRD target |
|---|---|---|
| Pass rate | **${passed}/${results.length} (${summary.passRatePct}%)** | 90% of 30 test calls |
| Double bookings | **${summary.doubleBookings}** | zero |
| Reply latency (server agent handling, per turn) | avg ${summary.latencyMs.avg} ms · p50 ${summary.latencyMs.p50} ms · p95 ${summary.latencyMs.p95} ms · max ${summary.latencyMs.max} ms | reply starts within 2 s for most turns |
| Turns under 2 s | ${summary.turnsUnder2sPct}% of ${summary.turns} turns | most |
| Cost per run | **$0** (deterministic agent, no paid API calls) | $0 budget |

## Method — read this before quoting the numbers

- 30 scripted conversations against the agent logic in \`src/agent.js\`, fresh
  seeded store per case, fixed clock (${summary.fixedClock}) so dates are
  reproducible. Seeded synthetic bookings: BK-1001/1002/1003.
- **Not** real phone calls: no speech recognition, no network, no Gemini
  (no API key in this run). Latency is in-process agent handling time on the
  machine that ran the eval, so it excludes browser speech, network, and any
  model call. Browser-voice and LiveKit latency still need measuring on a
  real device/room.
- Every case also asserts the invariant that no two active bookings overlap.
- Cases cover: booking (one-shot, multi-turn, weekday/month-name/bare-hour
  parsing), explicit confirmation (accept and decline), past date/time,
  Sunday-closed, outside-hours, double-booking (including two callers racing
  to confirm the same slot), unknown service, FAQ hits, unknown-question
  "I don't know" + callback handoff, direct callback, cancel/change (accept,
  decline, unknown reference, name lookup, change-into-clash), availability,
  and greeting.

## Per-case results

| # | Case | Result | Final action |
|---|---|---|---|
${results.map((r, i) => `| ${i + 1} | ${r.name} | ${r.pass ? "PASS" : `FAIL (${r.failures.join("; ")})`} | ${r.finalAction} |`).join("\n")}

Raw data: \`eval/results.json\`.
`);

process.exit(summary.passRatePct >= 90 && summary.doubleBookings === 0 ? 0 : 1);
