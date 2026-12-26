// Data store. DEFAULT: in-memory (labeled as such in README/dashboard), seeded
// with synthetic bookings. If DATA_FILE is set, bookings/callbacks persist to
// that local JSON file. Production path is Supabase — see supabase/schema.sql.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dateOnlyString } from "./validate.js";
import { serviceById } from "./salon.js";
import { toMinutes, toHHMM } from "./validate.js";

function nextOpenDay(from, addDays) {
  const dt = new Date(from.getFullYear(), from.getMonth(), from.getDate() + addDays);
  while (dt.getDay() === 0) dt.setDate(dt.getDate() + 1); // skip Sunday (closed)
  return dateOnlyString(dt);
}

export function seedBookings(now = new Date()) {
  const mk = (id, name, serviceId, date, time, phone) => {
    const s = serviceById(serviceId);
    return { id, name, serviceId, serviceName: s.name, date, time, endTime: toHHMM(toMinutes(time) + s.minutes), phone: phone || "", status: "booked", source: "seed (synthetic)", createdAt: now.toISOString() };
  };
  return [
    mk("BK-1001", "Demo Customer A", "haircut", nextOpenDay(now, 1), "10:00", "(555) 010-0001"),
    mk("BK-1002", "Demo Customer B", "manicure", nextOpenDay(now, 1), "13:00", "(555) 010-0002"),
    mk("BK-1003", "Demo Customer C", "blowout", nextOpenDay(now, 2), "11:00", "(555) 010-0003"),
  ];
}

export function createStore({ now = () => new Date(), dataFile = process.env.DATA_FILE || "", seed = true } = {}) {
  const store = {
    bookings: [],
    callbacks: [],
    sessions: new Map(),
    tokens: new Map(), // token -> expiry ms
    metrics: { turns: 0, latenciesMs: [], geminiCalls: 0, geminiFailures: 0 },
    nextBookingSeq: 1004,
    nextCallbackSeq: 1,
    persistence: dataFile ? `local JSON file (${dataFile})` : "in-memory only (resets on restart)",
    now,
  };

  if (dataFile && existsSync(dataFile)) {
    try {
      const raw = JSON.parse(readFileSync(dataFile, "utf8"));
      store.bookings = raw.bookings || [];
      store.callbacks = raw.callbacks || [];
      store.nextBookingSeq = raw.nextBookingSeq || 1004;
      store.nextCallbackSeq = raw.nextCallbackSeq || 1;
    } catch { /* corrupted file: fall through to seed rather than crash */ }
  }
  if (store.bookings.length === 0 && seed) store.bookings = seedBookings(now());

  store.save = () => {
    if (!dataFile) return;
    writeFileSync(dataFile, JSON.stringify({ bookings: store.bookings, callbacks: store.callbacks, nextBookingSeq: store.nextBookingSeq, nextCallbackSeq: store.nextCallbackSeq }, null, 2));
  };
  store.addBooking = (fields) => {
    const booking = { id: `BK-${store.nextBookingSeq++}`, status: "booked", createdAt: now().toISOString(), ...fields };
    store.bookings.push(booking);
    store.save();
    return booking;
  };
  store.addCallback = (fields) => {
    const cb = { id: `CB-${store.nextCallbackSeq++}`, status: "pending", createdAt: now().toISOString(), ...fields };
    store.callbacks.push(cb);
    store.save();
    return cb;
  };
  store.findBooking = (id) => store.bookings.find((b) => b.id === String(id || "").toUpperCase()) || null;
  return store;
}

export function summarizeMetrics(store) {
  const lat = [...store.metrics.latenciesMs].sort((a, b) => a - b);
  const pct = (p) => (lat.length ? lat[Math.min(lat.length - 1, Math.floor((p / 100) * lat.length))] : 0);
  const avg = lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length : 0;
  const ratePer1k = Number(process.env.GEMINI_EST_USD_PER_1K_TOKENS || 0);
  // Illustrative estimate only: ~800 tokens per optional Gemini fallback call.
  const estTokens = store.metrics.geminiCalls * 800;
  const estCostUsd = (estTokens / 1000) * ratePer1k;
  return {
    turns: store.metrics.turns,
    latencyMs: { avg: round2(avg), p50: round2(pct(50)), p95: round2(pct(95)), max: round2(lat[lat.length - 1] || 0), samples: lat.length },
    geminiCalls: store.metrics.geminiCalls,
    geminiFailures: store.metrics.geminiFailures,
    cost: {
      localUsd: 0,
      note: "$0 local (deterministic agent, no paid calls by default). Optional Gemini fallback estimate = geminiCalls × ~800 tokens × GEMINI_EST_USD_PER_1K_TOKENS/1000. Rate is operator-set (default 0); verify current vendor pricing before relying on it.",
      estimatedUsd: round2(estCostUsd),
      estimatedTokens: estTokens,
      rateUsdPer1kTokens: ratePer1k,
    },
  };
}
function round2(n) { return Math.round(n * 100) / 100; }
