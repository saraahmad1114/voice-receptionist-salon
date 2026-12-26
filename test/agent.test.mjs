import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/store.js";
import { createAgent, extractDate, extractTime, extractService } from "../src/agent.js";

const now = new Date(2026, 11, 28, 9, 0, 0); // Monday
function setup(geminiFn = null) {
  const store = createStore({ now: () => new Date(now) });
  return { store, agent: createAgent({ store, geminiFn }) };
}
async function talk(agent, turns) {
  let sessionId = null, last = null;
  for (const turn of turns) { last = await agent.handleMessage(sessionId, turn); sessionId = last.sessionId; }
  return last;
}

test("extractors: dates, times, services", () => {
  assert.equal(extractDate("tomorrow", now), "2026-12-29");
  assert.equal(extractDate("on Friday", now), "2027-01-01");
  assert.equal(extractDate("December 31", now), "2026-12-31");
  assert.equal(extractDate("2026-12-30", now), "2026-12-30");
  assert.equal(extractTime("at 2:30pm"), "14:30");
  assert.equal(extractTime("at noon"), "12:00");
  assert.equal(extractTime("at 4"), "16:00");
  assert.equal(extractService("a blow dry please"), "blowout");
  assert.equal(extractService("a tattoo"), null);
});

test("booking requires explicit confirmation before committing", async () => {
  const { store, agent } = setup();
  const before = store.bookings.length;
  const ask = await talk(agent, ["Book a haircut tomorrow at 2pm, my name is Jamie Lee"]);
  assert.equal(ask.action, "awaiting_confirmation");
  assert.equal(store.bookings.length, before); // nothing committed yet
  const done = await agent.handleMessage(ask.sessionId, "yes");
  assert.equal(done.action, "booked");
  assert.equal(store.bookings.length, before + 1);
});

test("declining confirmation commits nothing", async () => {
  const { store, agent } = setup();
  const last = await talk(agent, ["Book a haircut tomorrow at 2pm, my name is Jamie Lee", "no"]);
  assert.equal(last.action, "confirmation_declined");
  assert.equal(store.bookings.filter((b) => b.status === "booked").length, 3);
});

test("change and cancel also require confirmation", async () => {
  const { store, agent } = setup();
  const ask = await talk(agent, ["Cancel booking BK-1001"]);
  assert.equal(ask.action, "awaiting_confirmation");
  assert.equal(store.findBooking("BK-1001").status, "booked");
  const done = await agent.handleMessage(ask.sessionId, "yes");
  assert.equal(done.action, "cancelled");
  assert.equal(store.findBooking("BK-1001").status, "cancelled");
});

test("unknown question: I don't know + callback offer, then saved", async () => {
  const { store, agent } = setup();
  const last = await talk(agent, ["Do you sell wedding dresses?", "yes", "Robin Park", "555-010-9999"]);
  assert.equal(last.action, "callback_saved");
  assert.equal(store.callbacks.length, 1);
  assert.equal(store.callbacks[0].phone, "555-010-9999");
});

test("FAQ answer comes from salon data", async () => {
  const { agent } = setup();
  const last = await talk(agent, ["What are your hours?"]);
  assert.equal(last.action, "faq_answered");
  assert.match(last.reply, /Monday to Saturday/);
});

test("optional Gemini fallback used only for unknown questions", async () => {
  let calls = 0;
  const { agent } = setup(async () => { calls += 1; return "We are open Monday to Saturday."; });
  const faq = await talk(agent, ["What are your hours?"]);
  assert.equal(faq.action, "faq_answered");
  assert.equal(calls, 0); // known FAQ never calls the model
  const unknown = await talk(agent, ["Can you recommend a restaurant nearby?"]);
  assert.equal(unknown.action, "faq_answered_gemini");
  assert.equal(calls, 1);
});

test("Gemini failure falls back to I don't know", async () => {
  const { agent } = setup(async () => null);
  const last = await talk(agent, ["Do you sell wedding dresses?"]);
  assert.equal(last.action, "unknown_offer_callback");
  assert.match(last.reply, /I don't know/);
});

test("transcript and latency are recorded per turn", async () => {
  const { store, agent } = setup();
  await talk(agent, ["Hello", "What are your hours?"]);
  const session = [...store.sessions.values()][0];
  assert.equal(session.transcript.length, 4);
  assert.equal(store.metrics.turns, 2);
  assert.equal(store.metrics.latenciesMs.length, 2);
});
