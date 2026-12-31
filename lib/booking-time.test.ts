import assert from "node:assert/strict";
import { test } from "node:test";
import { fitsAvailability, isValidTimeZone, slotTimes, wallClock, zonedTimeToInstant } from "./booking-time.ts";

const CHICAGO = "America/Chicago";
// Monday to Friday, 9 AM to 5 PM, stored the way Postgres returns `time`.
const hours = [1, 2, 3, 4, 5].map((weekday) => ({
  weekday, start_time: "09:00:00", end_time: "17:00:00", is_active: true,
}));
const fits = (start: string, end: string, windows = hours, zone = CHICAGO) =>
  fitsAvailability(new Date(start), new Date(end), windows, zone);

test("accepts 3:30 PM Chicago and refuses 3:30 AM Chicago", () => {
  assert.equal(fits("2027-01-04T21:30:00Z", "2027-01-04T22:00:00Z"), true);
  assert.equal(fits("2027-01-04T09:30:00Z", "2027-01-04T10:00:00Z"), false);
});

test("uses the provider's weekday when UTC is already on the next day", () => {
  const fridayEvening = [{ weekday: 5, start_time: "18:00:00", end_time: "21:00:00", is_active: true }];
  assert.equal(fits("2027-01-09T01:00:00Z", "2027-01-09T02:00:00Z", fridayEvening), true);
});

test("follows daylight saving time", () => {
  assert.equal(fits("2027-07-05T14:00:00Z", "2027-07-05T15:00:00Z"), true); // 9 AM CDT
  assert.equal(fits("2027-01-04T14:00:00Z", "2027-01-04T15:00:00Z"), false); // 8 AM CST
});

test("allows the exact window and nothing past it", () => {
  assert.equal(fits("2027-01-04T15:00:00Z", "2027-01-04T23:00:00Z"), true);
  assert.equal(fits("2027-01-04T22:30:00Z", "2027-01-04T23:00:01Z"), false);
});

test("refuses a range spanning days even when both times look open", () => {
  assert.equal(fits("2027-01-04T16:00:00Z", "2027-01-05T17:00:00Z"), false);
});

test("ignores paused windows", () => {
  const paused = hours.map((h) => ({ ...h, is_active: false }));
  assert.equal(fits("2027-01-04T21:30:00Z", "2027-01-04T22:00:00Z", paused), false);
});

test("converts provider time to an instant and back", () => {
  assert.equal(zonedTimeToInstant("2027-01-04", "15:30", CHICAGO)?.toISOString(), "2027-01-04T21:30:00.000Z");
  assert.equal(zonedTimeToInstant("2027-07-05", "15:30", CHICAGO)?.toISOString(), "2027-07-05T20:30:00.000Z");
  assert.equal(wallClock(new Date("2027-01-04T21:30:00Z"), CHICAGO).time, "15:30");
  assert.equal(zonedTimeToInstant("2027-03-14", "02:30", CHICAGO), null); // clocks skip this
  assert.equal(zonedTimeToInstant("", "", CHICAGO), null);
});

test("lists half-hour marks in provider hours", () => {
  const slots = slotTimes("2027-01-04", hours, CHICAGO);
  assert.equal(slots.length, 17);
  assert.equal(slots[0].toISOString(), "2027-01-04T15:00:00.000Z");
  assert.equal(slots.at(-1)?.toISOString(), "2027-01-04T23:00:00.000Z");
  assert.deepEqual(slotTimes("2027-01-03", hours, CHICAGO), []); // Sunday
});

test("recognises time zone names", () => {
  assert.equal(isValidTimeZone(CHICAGO), true);
  assert.equal(isValidTimeZone("Mars/Olympus"), false);
});
