// HTTP layer: built-in node:http only, zero dependencies.
// Public endpoints are rate-limited; dashboard requires demo sign-in (R6).
import { readFileSync } from "node:fs";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { SALON } from "./salon.js";
import { createStore, summarizeMetrics } from "./store.js";
import { createAgent } from "./agent.js";
import { createRateLimiter } from "./ratelimit.js";
import { askGemini, geminiConfigured } from "./gemini.js";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const STATIC = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
};

export function createApp({ store = createStore(), env = process.env, geminiFn } = {}) {
  const agent = createAgent({ store, geminiFn: geminiFn !== undefined ? geminiFn : (geminiConfigured(env) ? (q) => askGemini(q, { env }) : null) });
  const publicLimiter = createRateLimiter({ limit: Number(env.RATE_LIMIT_PER_MINUTE || 60) });
  const loginLimiter = createRateLimiter({ limit: Number(env.LOGIN_RATE_LIMIT_PER_MINUTE || 10) });
  const ownerUser = env.DEMO_OWNER_USER || "owner";
  const ownerPassword = env.DEMO_OWNER_PASSWORD || "demo1234";

  async function handler(req, res) {
    const url = new URL(req.url, "http://localhost");
    const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket?.remoteAddress || "unknown";
    try {
      if (STATIC[url.pathname] && req.method === "GET") {
        const [file, type] = STATIC[url.pathname];
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
        return res.end(readFileSync(join(publicDir, file)));
      }
      if (!url.pathname.startsWith("/api/")) return json(res, 404, { error: "not found" });

      const limiter = url.pathname === "/api/login" ? loginLimiter : publicLimiter;
      const gate = limiter(ip);
      res.setHeader("X-RateLimit-Limit", gate.limit);
      res.setHeader("X-RateLimit-Remaining", gate.remaining);
      if (!gate.allowed) return json(res, 429, { error: "rate limit exceeded, try again in a minute" });

      if (url.pathname === "/api/health" && req.method === "GET") {
        return json(res, 200, { ok: true, salon: SALON.name, syntheticDataOnly: true, geminiConfigured: geminiConfigured(env), persistence: store.persistence });
      }
      if (url.pathname === "/api/salon" && req.method === "GET") {
        return json(res, 200, { name: SALON.name, address: SALON.address, phone: SALON.phone, hours: SALON.hours, services: SALON.services.map(({ aliases, ...s }) => s), faq: SALON.faq.map(({ keywords, ...f }) => f) });
      }
      if (url.pathname === "/api/chat" && req.method === "POST") {
        const body = await readJson(req);
        if (!body || typeof body.message !== "string" || !body.message.trim()) return json(res, 400, { error: "message (string) is required" });
        if (body.message.length > 1000) return json(res, 400, { error: "message too long (max 1000 chars)" });
        const result = await agent.handleMessage(body.sessionId || null, body.message);
        return json(res, 200, result);
      }
      if (url.pathname === "/api/login" && req.method === "POST") {
        const body = await readJson(req);
        if (!body || !safeEqual(body.username || "", ownerUser) || !safeEqual(body.password || "", ownerPassword)) {
          return json(res, 401, { error: "invalid demo credentials" });
        }
        const token = randomBytes(24).toString("hex");
        store.tokens.set(token, Date.now() + 8 * 60 * 60 * 1000);
        return json(res, 200, { token, note: "Synthetic demo sign-in only. Change DEMO_OWNER_PASSWORD before any real use." });
      }
      if (url.pathname === "/api/dashboard" && req.method === "GET") {
        const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
        const expiry = store.tokens.get(token);
        if (!expiry || expiry < Date.now()) return json(res, 401, { error: "sign-in required" });
        return json(res, 200, {
          salon: SALON.name,
          syntheticDataOnly: true,
          persistence: store.persistence,
          bookings: [...store.bookings].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)),
          callbacks: store.callbacks,
          transcripts: [...store.sessions.values()].map((s) => ({ sessionId: s.id, stage: s.stage, transcript: s.transcript })),
          metrics: summarizeMetrics(store),
        });
      }
      return json(res, 404, { error: "not found" });
    } catch (err) {
      return json(res, 500, { error: "internal error" });
    }
  }
  return { handler, store, agent };
}

function json(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}
function safeEqual(a, b) {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) return null;
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { return null; }
}
