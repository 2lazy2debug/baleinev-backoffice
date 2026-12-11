/**
 * The festival happens in Switzerland, and every wall-clock time a person types
 * or a shift carries ("18:00" on 2026-12-11) is Swiss local time. The server runs
 * in UTC, so `new Date("2026-12-11T18:00")` there reads it as 18:00 UTC — an hour
 * late in winter, two in summer, once a browser in Zurich shows it back.
 *
 * Every conversion from a Swiss wall clock to an instant goes through here.
 * DST-aware via Intl, no dependency.
 */

export const APP_TIME_ZONE = "Europe/Zurich";

const offsetFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Minutes Zurich is ahead of UTC at the given instant (60 in winter, 120 in summer). */
function zurichOffsetMinutes(instant: number): number {
  const parts = Object.fromEntries(
    offsetFormatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((asUtc - Math.floor(instant / 1000) * 1000) / 60000);
}

/**
 * The instant at which Zurich's clock reads the given wall time.
 * `dayOffset` moves the date (a shift ending past midnight ends the next day).
 * In the spring-forward gap (02:00–03:00, a time that never happens) the result
 * lands an hour later; in the autumn overlap (02:00–03:00 happens twice) it
 * picks the second (winter) one.
 */
export function zurichWallClockToDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  dayOffset = 0,
): Date {
  const naive = Date.UTC(year, month - 1, day + dayOffset, hour, minute);
  const firstGuess = naive - zurichOffsetMinutes(naive) * 60000;
  return new Date(naive - zurichOffsetMinutes(firstGuess) * 60000);
}

/**
 * `@db.Date` day (UTC midnight) + "HH:MM" Swiss wall clock → instant.
 * Returns null for a malformed time.
 */
export function zurichDateTime(dayDate: Date, time: string, dayOffset = 0): Date | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return null;
  return zurichWallClockToDate(
    dayDate.getUTCFullYear(),
    dayDate.getUTCMonth() + 1,
    dayDate.getUTCDate(),
    Number(match[1]),
    Number(match[2]),
    dayOffset,
  );
}

/**
 * A `<input type="datetime-local">` value ("2026-12-11T19:22", seconds optional)
 * read as Swiss local time. Returns null when it is not that shape — callers
 * that also accept a full ISO string with an offset should try `new Date` then.
 */
export function parseZurichDateTimeLocal(raw: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(raw.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const date = zurichWallClockToDate(y, mo, d, h, mi);
  return Number.isNaN(date.getTime()) ? null : date;
}

const dateTimeLocalFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * An instant as the Swiss wall clock reads it, in the shape a
 * `<input type="datetime-local">` takes ("2026-12-11T19:22"). The inverse of
 * `parseZurichDateTimeLocal`; same result on the server and in any browser.
 */
export function formatZurichDateTimeLocal(date: Date | string): string {
  const instant = new Date(date);
  if (Number.isNaN(instant.getTime())) return "";
  const parts = Object.fromEntries(
    dateTimeLocalFormatter.formatToParts(instant).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
