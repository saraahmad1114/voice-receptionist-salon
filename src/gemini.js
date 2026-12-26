// OPTIONAL Gemini fallback for unknown questions. Server-side only: the key is
// read from the environment here and never sent to the browser. Without a key
// this returns null and the deterministic agent answers "I don't know" (R4).
// Booking decisions NEVER go through the model — validation stays in code (R3).
import { SALON } from "./salon.js";

export function geminiConfigured(env = process.env) {
  return Boolean(env.GEMINI_API_KEY);
}

export async function askGemini(question, { env = process.env, fetchFn = fetch, timeoutMs = 8000 } = {}) {
  if (!env.GEMINI_API_KEY) return null;
  const model = env.GEMINI_MODEL || "gemini-2.0-flash";
  const faqContext = SALON.faq.map((f) => `- ${f.answer}`).join("\n");
  const prompt = [
    `You are the receptionist for ${SALON.name}, a made-up salon. Answer ONLY from the facts below.`,
    `If the facts do not answer the question, reply exactly: I don't know.`,
    `Facts:\n${faqContext}\nServices: ${SALON.services.map((s) => `${s.name} $${s.priceUsd} ${s.minutes}min`).join(", ")}`,
    `Question: ${question}`,
  ].join("\n\n");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      signal: controller.signal,
    });
    if (!res.ok) return null; // graceful fallback, never surface vendor errors to callers
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
