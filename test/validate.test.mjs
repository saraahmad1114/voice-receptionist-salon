import { test } from "node:test";
import assert from "node:assert/strict";
import { validateSlot, freeSlots } from "../src/validate.js";
import { createStore } from "../src/store.js";

const now = new Date(2026, 11, 28, 9, 0, 0); // Monday
const store = createStore({ now: () => new Date(now) });
const base = { serviceId: "haircut", date: "2026-12-29", time: "14:00", name: "Test Person", bookings: store.bookings, now };

test("valid slot passes with computed end time", () => {
  const r = validateSlot(base);
  assert.equal(r.ok, true);
  assert.equal(r.endTime, "15:00");
});
test("unknown service rejected", () => assert.equal(validateSlot({ ...base, serviceId: "tattoo" }).code, "unknown_service"));
test("missing name rejected", () => assert.equal(validateSlot({ ...base, name: " " }).code, "missing_name"));
test("invalid calendar date rejected", () => assert.equal(validateSlot({ ...base, date: "2026-02-30" }).code, "invalid_date"));
test("past date rejected", () => assert.equal(validateSlot({ ...base, date: "2026-12-27" }).code, "past"));
test("past time today rejected", () => assert.equal(validateSlot({ ...base, date: "2026-12-28", time: "08:00" }).code, "past"));
test("Sunday closed rejected", () => assert.equal(validateSlot({ ...base, date: "2027-01-03" }).code, "closed"));
test("ending after close rejected", () => assert.equal(validateSlot({ ...base, serviceId: "coloring", time: "17:30" }).code, "outside_hours"));
test("before opening rejected", () => assert.equal(validateSlot({ ...base, time: "08:30" }).code, "outside_hours"));
test("overlap with seeded booking rejected", () => assert.equal(validateSlot({ ...base, time: "10:30" }).code, "double_booking"));
test("adjacent slot allowed", () => assert.equal(validateSlot({ ...base, time: "11:00" }).ok, true));
test("excluding self allows keeping own slot on change", () => {
  assert.equal(validateSlot({ ...base, time: "10:00", excludeBookingId: "BK-1001" }).ok, true);
});
test("freeSlots excludes booked and closed times", () => {
  const slots = freeSlots({ serviceId: "haircut", date: "2026-12-29", bookings: store.bookings, now });
  assert.ok(slots.includes("11:00"));
  assert.ok(!slots.includes("10:00"));
  assert.deepEqual(freeSlots({ serviceId: "haircut", date: "2027-01-03", bookings: store.bookings, now }), []);
});
