// Deterministic rule-based booking agent: intent detection + slot filling.
// This is NOT an LLM and never claims to be one. An optional Gemini fallback
// (server-side, see gemini.js) is used only for unknown FAQ-style questions,
// and only when GEMINI_API_KEY is set; booking validation always runs in code.
import { SALON, serviceById, serviceListText } from "./salon.js";
import { validateSlot, freeSlots, formatDate, formatTime, dateOnlyString } from "./validate.js";

const MONTHS = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11, jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const WEEKDAYS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
const NAME_STOPWORDS = new Set(["booking", "looking", "here", "calling", "trying", "wondering", "interested", "sorry", "not", "just", "going", "hoping", "asking"]);

export function extractService(text) {
  const lower = ` ${text.toLowerCase()} `;
  let best = null;
  for (const service of SALON.services) {
    for (const alias of service.aliases) {
      if (lower.includes(` ${alias} `) || lower.includes(` ${alias}.`) || lower.includes(` ${alias},`) || lower.includes(` ${alias}?`)) {
        if (!best || alias.length > best.alias.length) best = { service, alias };
      }
    }
  }
  return best ? best.service.id : null;
}

export function extractDate(text, now = new Date()) {
  const lower = text.toLowerCase();
  let m = lower.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = lower.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (m) {
    let year = m[3] ? Number(m[3]) : now.getFullYear();
    if (year < 100) year += 2000;
    return `${year}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  if (/\bday after tomorrow\b/.test(lower)) return addDays(now, 2);
  if (/\btomorrow\b/.test(lower)) return addDays(now, 1);
  if (/\btoday\b/.test(lower)) return addDays(now, 0);
  m = lower.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/);
  if (!m) {
    const rev = lower.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\b(?:,?\s+(\d{4}))?/);
    if (rev) m = [rev[0], rev[2], rev[1], rev[3]];
  }
  if (m) {
    const month = MONTHS[m[1]], day = Number(m[2]);
    let year = m[3] ? Number(m[3]) : now.getFullYear();
    // No year given and that month/day already passed: assume next year.
    if (!m[3] && new Date(year, month, day) < new Date(now.getFullYear(), now.getMonth(), now.getDate())) year += 1;
    return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  m = lower.match(/\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (m) {
    const target = WEEKDAYS[m[2]];
    let diff = (target - now.getDay() + 7) % 7;
    if (m[1] && diff === 0) diff = 7;
    return addDays(now, diff);
  }
  return null;
}
function addDays(now, n) {
  return dateOnlyString(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
}

export function extractTime(text) {
  const lower = text.toLowerCase();
  if (/\bnoon\b/.test(lower)) return "12:00";
  if (/\bmidnight\b/.test(lower)) return "00:00";
  let m = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (m) {
    let h = Number(m[1]) % 12;
    if (m[3] === "pm") h += 12;
    return `${String(h).padStart(2, "0")}:${m[2] || "00"}`;
  }
  m = lower.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (m) return `${m[1].padStart(2, "0")}:${m[2]}`;
  // Bare hour: "at 2" / "at 10". Salon hours are 9–18, so 1–6 means PM, 9–12 means AM/noon.
  m = lower.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\b(?!\s*(?:am|pm))/);
  if (m) {
    let h = Number(m[1]);
    if (h >= 1 && h <= 6) h += 12;
    if (h >= 7 && h <= 23) return `${String(h).padStart(2, "0")}:${m[2] || "00"}`;
  }
  return null;
}

export function extractPhone(text) {
  const m = text.match(/(\+?1[\s.-]?)?(\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/);
  return m ? m[0].trim() : null;
}
export function extractBookingId(text) {
  const m = text.match(/\bBK-\d+\b/i);
  return m ? m[0].toUpperCase() : null;
}
export function extractName(text) {
  let m = text.match(/my name is\s+([A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){0,2})/i);
  if (m) return cleanName(m[1]);
  m = text.match(/\bname\s*:\s*([A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){0,2})/i);
  if (m) return cleanName(m[1]);
  m = text.match(/\bi(?:'m| am)\s+([A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?)\b/);
  if (m && !NAME_STOPWORDS.has(m[1].split(" ")[0].toLowerCase())) return cleanName(m[1]);
  return null;
}
function cleanName(raw) {
  return raw.replace(/\s+(and|for|on|at|tomorrow|today)$/i, "").trim();
}

export function matchFaq(text) {
  const lower = text.toLowerCase();
  let best = null;
  for (const entry of SALON.faq) {
    let score = 0;
    for (const kw of entry.keywords) if (lower.includes(kw)) score += kw.length;
    if (score > 0 && (!best || score > best.score)) best = { entry, score };
  }
  return best ? best.entry : null;
}

const YES = /\b(yes|yeah|yep|yup|correct|confirm|confirmed|go ahead|book it|sure|ok|okay|please do|sounds good)\b/i;
const NO = /\b(no|nope|don't|do not|stop|wait|cancel that|never mind|nevermind)\b/i;

function newSession(id) {
  return { id, stage: "idle", intent: null, slots: {}, pending: null, lastAsked: null, transcript: [], createdAt: new Date().toISOString() };
}

export function createAgent({ store, geminiFn = null }) {
  async function handleMessage(sessionId, rawMessage) {
    const started = performance.now();
    const message = String(rawMessage || "").trim();
    const now = store.now();
    let session = sessionId ? store.sessions.get(sessionId) : null;
    if (!session) {
      session = newSession(sessionId || `sess-${Math.random().toString(36).slice(2, 10)}`);
      store.sessions.set(session.id, session);
    }
    const result = await route(session, message, now);
    const latencyMs = Math.round((performance.now() - started) * 100) / 100;
    session.transcript.push(
      { role: "caller", text: message, at: now.toISOString() },
      { role: "agent", text: result.reply, at: now.toISOString(), latencyMs, action: result.action },
    );
    if (session.transcript.length > 200) session.transcript = session.transcript.slice(-200);
    store.metrics.turns += 1;
    store.metrics.latenciesMs.push(latencyMs);
    if (store.metrics.latenciesMs.length > 1000) store.metrics.latenciesMs.shift();
    return { sessionId: session.id, reply: result.reply, action: result.action, stage: session.stage, booking: result.booking || null, callback: result.callback || null, latencyMs };
  }

  function reply(text, action, extra = {}) { return { reply: text, action, ...extra }; }
  function resetFlow(session) { session.stage = "idle"; session.intent = null; session.slots = {}; session.pending = null; session.lastAsked = null; }

  async function route(session, message, now) {
    const lower = message.toLowerCase();
    if (!message) return reply("Sorry, I didn't catch that. You can ask me to book, change, or cancel an appointment.", "clarify");

    // 1) Explicit confirmation step before committing book/change/cancel (R2).
    if (session.stage === "confirming" && session.pending) {
      if (YES.test(message) && !NO.test(message)) return commitPending(session, now);
      if (NO.test(message)) {
        const kind = session.pending.kind;
        resetFlow(session);
        return reply(`No problem — I haven't ${kind === "cancel" ? "cancelled" : kind === "change" ? "changed" : "booked"} anything. What would you like to do instead?`, "confirmation_declined");
      }
      return reply(`Please say "yes" to confirm, or "no" and I'll leave it unchanged. ${session.pending.summary}`, "awaiting_confirmation");
    }

    // 2) Callback offer after an unknown question (R4/R5).
    if (session.stage === "offer_callback") {
      if (YES.test(message) && !NO.test(message)) {
        session.stage = "collecting"; session.intent = "callback"; session.slots = {};
        return askNext(session, now);
      }
      if (NO.test(message)) { resetFlow(session); return reply("Okay. Is there anything else I can help with — booking, changing, or cancelling an appointment?", "callback_declined"); }
      resetFlow(session); // fall through and treat as a fresh request
    }

    // 3) Continue an in-progress slot-filling flow, unless a new intent overrides.
    const newIntent = detectIntent(lower, message);
    if (session.stage === "collecting" && session.intent && (!newIntent || newIntent === session.intent || newIntent === "provide_info")) {
      absorbSlots(session, message, now);
      return askNext(session, now);
    }
    if (newIntent && newIntent !== "provide_info") {
      resetFlow(session);
      session.intent = newIntent;
      session.stage = "collecting";
      absorbSlots(session, message, now);
      if (newIntent === "faq") return answerFaq(session, message);
      if (newIntent === "availability") return answerAvailability(session, now);
      if (newIntent === "greeting") { resetFlow(session); return reply(greetingText(), "greeting"); }
      if (newIntent === "thanks") { resetFlow(session); return reply("You're welcome! Anything else I can help with?", "thanks"); }
      return askNext(session, now);
    }

    // 4) Unknown / unhandled: honest "I don't know" + callback offer (R4/R5),
    //    with optional server-side Gemini fallback when configured.
    return unknownAnswer(session, message);
  }

  function detectIntent(lower, message) {
    if (/cancellation policy|cancel policy/.test(lower)) return "faq";
    if (/\b(callback|call me back|call back|speak (to|with) (a|an|someone|a person|a human)|talk to (a|an|someone|a person|a human)|real person|human|representative|hand ?off)\b/.test(lower)) return "callback";
    if (/\b(cancel|delete|remove)\b.*\b(appointment|booking|haircut|coloring|blowout|manicure|pedicure|bk-)/.test(lower) || /^cancel\b/.test(lower)) return "cancel";
    if (/\b(change|reschedule|move|shift)\b/.test(lower) && /\b(appointment|booking|bk-|to|it)\b/.test(lower)) return "change";
    if (/how much|what.*(price|cost)|price of|cost of/.test(lower)) return "faq";
    if (/\b(available|availability|free slots|open slots|any openings)\b/.test(lower)) return "availability";
    if (/\b(book|schedule|reserve|appointment|slot)\b/.test(lower)) return "book";
    if (/^(hi|hello|hey|good morning|good afternoon|good evening)\b[!. ]*$/.test(lower.trim())) return "greeting";
    if (/\b(thank|thanks|bye|goodbye)\b/.test(lower)) return "thanks";
    // A question mentioning a service ("Do you do manicures?") is a question,
    // not a booking; a bare service request ("a haircut tomorrow") books.
    if (message.includes("?") || /^(what|where|when|how|do|does|is|are|can|could)\b/.test(lower)) return "faq";
    if (extractService(message)) return "book";
    if (extractDate(message) || extractTime(message) || extractName(message) || extractPhone(message) || extractBookingId(message)) return "provide_info";
    return null;
  }

  function absorbSlots(session, message, now) {
    const s = session.slots;
    const serviceId = extractService(message);
    if (serviceId) s.serviceId = serviceId;
    const date = extractDate(message, now);
    if (date) s.date = date;
    const time = extractTime(message);
    if (time) s.time = time;
    const phone = extractPhone(message);
    if (phone) s.phone = phone;
    const bookingId = extractBookingId(message);
    if (bookingId) s.bookingId = bookingId;
    const name = extractName(message);
    if (name) s.name = name;
    // "book a tattoo" — a named service we don't offer (unknown-service rejection).
    if (session.intent === "book" && !s.serviceId && !s.unknownService) {
      const m = message.toLowerCase().match(/\b(?:book|schedule|reserve|want|need|get)\s+(?:a|an)\s+([a-z][a-z ]{2,24}?)(?:\s+(?:tomorrow|today|on|at|for)\b|[.,!?]|$)/);
      const generic = new Set(["appointment", "booking", "slot", "time", "visit"]);
      if (m && !generic.has(m[1].trim()) && !extractService(m[1])) s.unknownService = m[1].trim();
    }
    // Bare answer to the question we just asked.
    if (session.lastAsked === "name" && !s.name && /^[A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){0,2}$/.test(message.trim())) {
      s.name = message.trim();
    }
    if (session.lastAsked === "service" && !s.serviceId) {
      const word = message.trim().toLowerCase();
      if (word && !["yes", "no"].includes(word)) s.unknownService = message.trim();
    }
  }

  function askNext(session, now) {
    const s = session.slots;
    if (session.intent === "book") {
      if (s.unknownService && !s.serviceId) {
        const unknown = s.unknownService; delete s.unknownService;
        session.lastAsked = "service";
        return reply(`I don't recognize "${unknown}" — we don't offer that. We offer: ${serviceListText()}. Which would you like?`, "unknown_service");
      }
      if (!s.serviceId) { session.lastAsked = "service"; return reply(`Sure! Which service would you like? We offer: ${serviceListText()}.`, "ask_service"); }
      if (!s.date) { session.lastAsked = "date"; return reply(`A ${serviceById(s.serviceId).name.toLowerCase()} — what day works for you? (for example "tomorrow" or 2026-12-30)`, "ask_date"); }
      if (!s.time) { session.lastAsked = "time"; return reply(`On ${formatDate(s.date)}, what time would you like? We're open 9:00 AM to 6:00 PM.`, "ask_time"); }
      if (!s.name) { session.lastAsked = "name"; return reply("And what name should I put the booking under?", "ask_name"); }
      const check = validateSlot({ serviceId: s.serviceId, date: s.date, time: s.time, name: s.name, bookings: store.bookings, now });
      if (!check.ok) {
        if (["past", "closed", "outside_hours", "double_booking", "invalid_date", "invalid_time"].includes(check.code)) { delete s.date; delete s.time; session.lastAsked = "date"; }
        if (check.code === "unknown_service") { delete s.serviceId; session.lastAsked = "service"; }
        return reply(`${check.message} What day and time would you like instead?`, `rejected_${check.code}`);
      }
      const svc = check.service;
      const summary = `${svc.name} on ${formatDate(s.date)} at ${formatTime(s.time)}–${formatTime(check.endTime)} for ${s.name} ($${svc.priceUsd}, paid at the salon).`;
      session.pending = { kind: "book", summary, slots: { ...s, endTime: check.endTime } };
      session.stage = "confirming"; session.lastAsked = null;
      return reply(`Please confirm: ${summary} Say "yes" to book it, or "no" to change something.`, "awaiting_confirmation");
    }

    if (session.intent === "cancel" || session.intent === "change") {
      if (!s.bookingId) {
        // Allow lookup by name when it matches exactly one active booking.
        if (s.name) {
          const matches = store.bookings.filter((b) => b.status === "booked" && b.name.toLowerCase() === s.name.toLowerCase());
          if (matches.length === 1) s.bookingId = matches[0].id;
        }
      }
      if (!s.bookingId) { session.lastAsked = "bookingId"; return reply(`I can ${session.intent} that. What's your booking reference (like BK-1001)? It's in your confirmation.`, "ask_booking_id"); }
      const existing = store.findBooking(s.bookingId);
      if (!existing) { const bad = s.bookingId; delete s.bookingId; session.lastAsked = "bookingId"; return reply(`I couldn't find booking ${bad}. Please check the reference, or say "callback" and a person will help.`, "booking_not_found"); }
      if (existing.status === "cancelled") { resetFlow(session); return reply(`Booking ${existing.id} is already cancelled, so there's nothing to ${session.intent}.`, "already_cancelled"); }

      if (session.intent === "cancel") {
        const summary = `Cancel ${existing.serviceName} on ${formatDate(existing.date)} at ${formatTime(existing.time)} for ${existing.name} (${existing.id})?`;
        session.pending = { kind: "cancel", summary, bookingId: existing.id };
        session.stage = "confirming"; session.lastAsked = null;
        return reply(`Please confirm: ${summary} Say "yes" to cancel it, or "no" to keep it.`, "awaiting_confirmation");
      }
      // change
      if (!s.date) { session.lastAsked = "date"; return reply(`Your current booking is ${existing.serviceName} on ${formatDate(existing.date)} at ${formatTime(existing.time)}. What new day would you like?`, "ask_date"); }
      if (!s.time) { session.lastAsked = "time"; return reply(`Moving to ${formatDate(s.date)} — what new time would you like? We're open 9:00 AM to 6:00 PM.`, "ask_time"); }
      const serviceId = s.serviceId || existing.serviceId;
      const check = validateSlot({ serviceId, date: s.date, time: s.time, name: existing.name, bookings: store.bookings, excludeBookingId: existing.id, now });
      if (!check.ok) {
        delete s.date; delete s.time; session.lastAsked = "date";
        return reply(`${check.message} What new day and time would you like instead?`, `rejected_${check.code}`);
      }
      const summary = `Move ${existing.id} (${check.service.name} for ${existing.name}) to ${formatDate(s.date)} at ${formatTime(s.time)}–${formatTime(check.endTime)}?`;
      session.pending = { kind: "change", summary, bookingId: existing.id, slots: { serviceId, date: s.date, time: s.time, endTime: check.endTime } };
      session.stage = "confirming"; session.lastAsked = null;
      return reply(`Please confirm: ${summary} Say "yes" to make the change, or "no" to keep the original.`, "awaiting_confirmation");
    }

    if (session.intent === "callback") {
      if (!s.name) { session.lastAsked = "name"; return reply("Of course — a person can call you back. What name should I leave for them?", "ask_name"); }
      if (!s.phone) { session.lastAsked = "phone"; return reply(`Thanks, ${s.name}. What's the best phone number for the callback?`, "ask_phone"); }
      const cb = store.addCallback({ name: s.name, phone: s.phone, reason: s.reason || "Caller asked for a human callback", source: "chat/voice agent" });
      resetFlow(session);
      return reply(`Done — callback ${cb.id} is saved for ${cb.name} at ${cb.phone}. A person will call you back during opening hours (Mon–Sat, 9 AM–6 PM).`, "callback_saved", { callback: cb });
    }
    resetFlow(session);
    return reply(greetingText(), "greeting");
  }

  function commitPending(session, now) {
    const pending = session.pending;
    if (pending.kind === "book") {
      const s = pending.slots;
      // Re-validate at commit time so a slot taken in the meantime cannot double-book.
      const check = validateSlot({ serviceId: s.serviceId, date: s.date, time: s.time, name: s.name, bookings: store.bookings, now });
      if (!check.ok) { resetFlow(session); return reply(`Sorry — that slot is no longer available: ${check.message} Please tell me another day and time.`, `rejected_${check.code}`); }
      const booking = store.addBooking({ name: s.name, serviceId: s.serviceId, serviceName: check.service.name, date: s.date, time: s.time, endTime: check.endTime, phone: s.phone || "", source: "chat/voice agent" });
      resetFlow(session);
      return reply(`Booked! ${booking.serviceName} on ${formatDate(booking.date)} at ${formatTime(booking.time)} for ${booking.name}. Your booking reference is ${booking.id}.`, "booked", { booking });
    }
    if (pending.kind === "cancel") {
      const existing = store.findBooking(pending.bookingId);
      if (!existing || existing.status === "cancelled") { resetFlow(session); return reply("That booking was already cancelled, so nothing changed.", "already_cancelled"); }
      existing.status = "cancelled"; existing.cancelledAt = now.toISOString(); store.save();
      resetFlow(session);
      return reply(`Cancelled. Booking ${existing.id} (${existing.serviceName} on ${formatDate(existing.date)} at ${formatTime(existing.time)}) is cancelled.`, "cancelled", { booking: existing });
    }
    if (pending.kind === "change") {
      const existing = store.findBooking(pending.bookingId);
      const s = pending.slots;
      const check = validateSlot({ serviceId: s.serviceId, date: s.date, time: s.time, name: existing?.name, bookings: store.bookings, excludeBookingId: pending.bookingId, now });
      if (!existing || !check.ok) { resetFlow(session); return reply(`Sorry — I couldn't make that change: ${check.ok ? "booking not found" : check.message}`, "change_rejected"); }
      Object.assign(existing, { serviceId: s.serviceId, serviceName: check.service.name, date: s.date, time: s.time, endTime: check.endTime, changedAt: now.toISOString() });
      store.save();
      resetFlow(session);
      return reply(`Changed! Booking ${existing.id} is now ${existing.serviceName} on ${formatDate(existing.date)} at ${formatTime(existing.time)} for ${existing.name}.`, "changed", { booking: existing });
    }
    resetFlow(session);
    return reply(greetingText(), "greeting");
  }

  function answerFaq(session, message) {
    const lower = message.toLowerCase();
    const serviceId = extractService(message);
    if (/how much|price|cost/.test(lower) && serviceId) {
      const svc = serviceById(serviceId);
      resetFlow(session);
      return reply(`A ${svc.name.toLowerCase()} is $${svc.priceUsd} and takes about ${svc.minutes} minutes. Would you like me to book one?`, "faq_answered");
    }
    if (serviceId) {
      const svc = serviceById(serviceId);
      resetFlow(session);
      return reply(`Yes, we offer a ${svc.name.toLowerCase()} — $${svc.priceUsd}, about ${svc.minutes} minutes. Would you like me to book one?`, "faq_answered");
    }
    const entry = matchFaq(message);
    if (entry) { resetFlow(session); return reply(`${entry.answer} Anything else I can help with?`, "faq_answered"); }
    return unknownAnswer(session, message);
  }

  function answerAvailability(session, now) {
    const s = session.slots;
    if (!s.serviceId || !s.date) {
      resetFlow(session);
      return reply(`I can check that — tell me the service and day, like "What haircut times are available tomorrow?" We're open Mon–Sat, 9 AM–6 PM.`, "ask_availability_details");
    }
    const slots = freeSlots({ serviceId: s.serviceId, date: s.date, bookings: store.bookings, now });
    const svc = serviceById(s.serviceId);
    resetFlow(session);
    if (!slots.length) return reply(`There are no free ${svc.name.toLowerCase()} slots on ${formatDate(s.date)}. Try another day (we're closed Sundays).`, "availability_none");
    return reply(`Free ${svc.name.toLowerCase()} start times on ${formatDate(s.date)}: ${slots.slice(0, 8).map(formatTime).join(", ")}. Tell me a time and your name and I'll book it.`, "availability_listed");
  }

  async function unknownAnswer(session, message) {
    if (geminiFn) {
      store.metrics.geminiCalls += 1;
      const text = await geminiFn(message).catch(() => null);
      if (text && !/^i don'?t know\.?$/i.test(text.trim())) {
        resetFlow(session);
        return reply(`${text.trim()} Anything else I can help with?`, "faq_answered_gemini");
      }
      if (!text) store.metrics.geminiFailures += 1;
    }
    session.stage = "offer_callback"; session.intent = null; session.slots = {}; session.pending = null; session.lastAsked = null;
    return reply("I don't know the answer to that. Would you like me to save a callback request so a person can help? Say \"yes\" for a callback, or ask me to book, change, or cancel an appointment.", "unknown_offer_callback");
  }

  function greetingText() {
    return `Hi, thanks for contacting ${SALON.name} (a made-up salon for this demo). I can book, change, or cancel appointments, answer questions about the salon, or save a callback request. We offer: ${serviceListText()}. What would you like to do?`;
  }

  return { handleMessage };
}
