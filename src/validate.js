// Deterministic booking validation in code (PRD R3). No model involved.
import { SALON, serviceById } from "./salon.js";

export function toMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}
export function toHHMM(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
export function formatTime(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}
export function parseDateOnly(dateStr) {
  // Returns a local Date at midnight, or null if not a real calendar date.
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || "");
  if (!match) return null;
  const [, y, mo, d] = match.map(Number);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt;
}
export function formatDate(dateStr) {
  const dt = parseDateOnly(dateStr);
  if (!dt) return dateStr;
  return dt.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}
export function dateOnlyString(dt) {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/**
 * Validate a proposed booking slot.
 * @returns {{ok:true, service, endTime} | {ok:false, code, message}}
 * Codes: unknown_service, invalid_date, invalid_time, past, closed, outside_hours, double_booking, missing_name
 */
export function validateSlot({ serviceId, date, time, name, bookings = [], excludeBookingId = null, now = new Date(), requireName = true }) {
  const service = serviceById(serviceId);
  if (!service) {
    return { ok: false, code: "unknown_service", message: `I don't recognize that service. We offer: ${SALON.services.map((s) => s.name).join(", ")}.` };
  }
  if (requireName && (!name || !String(name).trim())) {
    return { ok: false, code: "missing_name", message: "I need a name for the booking." };
  }
  const day = parseDateOnly(date);
  if (!day) return { ok: false, code: "invalid_date", message: "That date doesn't look valid. Please give a date like 2026-12-30 or \"tomorrow\"." };
  if (!/^\d{2}:\d{2}$/.test(time || "")) {
    return { ok: false, code: "invalid_time", message: "That time doesn't look valid. Please give a time like 2:30 PM." };
  }
  const startMin = toMinutes(time);
  const endMin = startMin + service.minutes;
  const startDateTime = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(startMin / 60), startMin % 60);
  if (startDateTime.getTime() <= now.getTime()) {
    return { ok: false, code: "past", message: `${formatDate(date)} at ${formatTime(time)} is in the past. Please pick a future date and time.` };
  }
  const hours = SALON.hours[day.getDay()];
  if (!hours) {
    return { ok: false, code: "closed", message: `We're closed on Sundays, so ${formatDate(date)} doesn't work. We're open Monday to Saturday, 9:00 AM to 6:00 PM.` };
  }
  if (startMin < toMinutes(hours.open) || endMin > toMinutes(hours.close)) {
    return { ok: false, code: "outside_hours", message: `That falls outside our hours (9:00 AM to 6:00 PM, and a ${service.name.toLowerCase()} takes ${service.minutes} minutes). Please pick a time that finishes by 6:00 PM.` };
  }
  const clash = bookings.find((b) =>
    b.status === "booked" && b.date === date && b.id !== excludeBookingId &&
    startMin < toMinutes(b.endTime) && toMinutes(b.time) < endMin);
  if (clash) {
    return { ok: false, code: "double_booking", message: `That time overlaps an existing booking (${formatTime(clash.time)}–${formatTime(clash.endTime)} on ${formatDate(date)}). Please pick another time.` };
  }
  return { ok: true, service, endTime: toHHMM(endMin) };
}

/** Free start times (30-min grid) for a service on a date. */
export function freeSlots({ serviceId, date, bookings = [], now = new Date() }) {
  const service = serviceById(serviceId);
  const day = parseDateOnly(date);
  if (!service || !day) return [];
  const hours = SALON.hours[day.getDay()];
  if (!hours) return [];
  const out = [];
  for (let t = toMinutes(hours.open); t + service.minutes <= toMinutes(hours.close); t += 30) {
    const time = toHHMM(t);
    if (validateSlot({ serviceId, date, time, name: "check", bookings, now }).ok) out.push(time);
  }
  return out;
}
