import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createApp } from "../src/app.js";
import { createStore } from "../src/store.js";

let server, base;
before(async () => {
  const store = createStore({ now: () => new Date(2026, 11, 28, 9, 0, 0) });
  const { handler } = createApp({ store, env: { RATE_LIMIT_PER_MINUTE: "1000", LOGIN_RATE_LIMIT_PER_MINUTE: "1000" }, geminiFn: null });
  server = createServer(handler);
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function post(path, body, headers = {}) {
  const res = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json(), headers: res.headers };
}

test("health + salon endpoints", async () => {
  const health = await (await fetch(base + "/api/health")).json();
  assert.equal(health.ok, true);
  assert.equal(health.syntheticDataOnly, true);
  const salon = await (await fetch(base + "/api/salon")).json();
  assert.equal(salon.services.length, 5);
});

test("chat booking flow over HTTP with confirmation", async () => {
  const first = await post("/api/chat", { message: "Book a haircut tomorrow at 2pm, my name is Jamie Lee" });
  assert.equal(first.status, 200);
  assert.equal(first.data.action, "awaiting_confirmation");
  assert.ok(first.headers.get("x-ratelimit-limit"));
  const second = await post("/api/chat", { sessionId: first.data.sessionId, message: "yes" });
  assert.equal(second.data.action, "booked");
  assert.match(second.data.reply, /BK-\d+/);
});

test("chat validates input", async () => {
  assert.equal((await post("/api/chat", {})).status, 400);
  assert.equal((await post("/api/chat", { message: "x".repeat(1001) })).status, 400);
});

test("dashboard requires sign-in and shows bookings/metrics", async () => {
  assert.equal((await fetch(base + "/api/dashboard")).status, 401);
  assert.equal((await post("/api/login", { username: "owner", password: "wrong" })).status, 401);
  const login = await post("/api/login", { username: "owner", password: "demo1234" });
  assert.equal(login.status, 200);
  const res = await fetch(base + "/api/dashboard", { headers: { Authorization: `Bearer ${login.data.token}` } });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.ok(data.bookings.length >= 3);
  assert.ok(data.transcripts.length >= 1);
  assert.equal(data.metrics.cost.localUsd, 0);
  assert.ok(data.metrics.latencyMs.samples >= 1);
});

test("static UI is served", async () => {
  const res = await fetch(base + "/");
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Lumière Locks Salon/);
});

test("rate limiter returns 429 past the limit", async () => {
  const store = createStore();
  const { handler } = createApp({ store, env: { RATE_LIMIT_PER_MINUTE: "2" }, geminiFn: null });
  const limited = createServer(handler);
  await new Promise((resolve) => limited.listen(0, resolve));
  const url = `http://127.0.0.1:${limited.address().port}/api/health`;
  assert.equal((await fetch(url)).status, 200);
  assert.equal((await fetch(url)).status, 200);
  assert.equal((await fetch(url)).status, 429);
  limited.close();
});
