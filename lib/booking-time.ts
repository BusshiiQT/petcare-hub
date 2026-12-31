// Provider hours are wall-clock times ("HH:MM[:SS]") in the provider's own time
// zone. Every availability check, in the browser and on the server, goes through
// this file so the two can't disagree or depend on where the code runs.

export type AvailabilityWindow = {
  weekday: number; // 0 (Sun) -> 6 (Sat)
  start_time: string;
  end_time: string;
  is_active: boolean;
};

const DAY_MS = 86_400_000;

export function isValidTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

function secondsOfDay(time: string) {
  const [h = 0, m = 0, s = 0] = time.split(":").map(Number);
  return h * 3600 + m * 60 + s;
}

/** The calendar day and time a clock in `timeZone` shows at `instant`. */
export function wallClock(instant: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value])
  );
  const dateKey = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${parts.hour}:${parts.minute}`;
  return {
    dateKey,
    time,
    weekday: new Date(`${dateKey}T00:00:00Z`).getUTCDay(),
    seconds: secondsOfDay(`${time}:${parts.second}`),
  };
}

/**
 * The instant at which a clock in `timeZone` shows `dateKey` + `time`, or null
 * for invalid input and times skipped when daylight saving starts.
 */
export function zonedTimeToInstant(dateKey: string, time: string, timeZone: string) {
  const wanted = Date.parse(`${dateKey}T${time.slice(0, 5)}:00Z`);
  if (Number.isNaN(wanted)) return null;

  // The zone's UTC offset either side of the wanted time covers any DST change.
  for (const probe of [wanted - DAY_MS, wanted + DAY_MS]) {
    const shown = wallClock(new Date(probe), timeZone);
    const offset = Date.parse(`${shown.dateKey}T${shown.time}:00Z`) - probe;
    const instant = new Date(wanted - offset);
    const check = wallClock(instant, timeZone);
    if (check.dateKey === dateKey && check.time === time.slice(0, 5)) return instant;
  }
  return null;
}

export function addDays(dateKey: string, days: number) {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** True when the whole range sits inside one active window on one provider day. */
export function fitsAvailability(
  start: Date,
  end: Date,
  windows: AvailabilityWindow[],
  timeZone: string
) {
  if (end <= start) return false;
  const from = wallClock(start, timeZone);
  const to = wallClock(end, timeZone);
  if (from.dateKey !== to.dateKey) return false;
  return windows.some(
    (w) =>
      w.is_active &&
      w.weekday === from.weekday &&
      secondsOfDay(w.start_time) <= from.seconds &&
      secondsOfDay(w.end_time) >= to.seconds
  );
}

/** Every `stepMinutes` mark in the provider's windows on one day, ends included. */
export function slotTimes(
  dateKey: string,
  windows: AvailabilityWindow[],
  timeZone: string,
  stepMinutes = 30
) {
  const weekday = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  const instants = new Set<number>();
  for (const w of windows) {
    if (!w.is_active || w.weekday !== weekday) continue;
    const last = secondsOfDay(w.end_time) / 60;
    for (let m = secondsOfDay(w.start_time) / 60; m <= last; m += stepMinutes) {
      const time = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.floor(m % 60)).padStart(2, "0")}`;
      const instant = zonedTimeToInstant(dateKey, time, timeZone);
      if (instant) instants.add(instant.getTime());
    }
  }
  return [...instants].sort((a, b) => a - b).map((ms) => new Date(ms));
}

/** Readable zone name, e.g. "Central Time". */
export function timeZoneLabel(timeZone: string) {
  return (
    new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longGeneric" })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value ?? timeZone
  );
}
