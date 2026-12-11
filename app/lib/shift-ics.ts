/**
 * A person's shifts as an iCalendar (RFC 5545) file, for import into Apple,
 * Google or Outlook calendar. Pure: the route loads the rows, this renders text.
 *
 * Timed shifts are written as UTC instants (`...Z`) so no VTIMEZONE block is
 * needed and every client reads them the same. Timeless shifts ("renfort") have
 * no hours, so they become all-day events. UIDs are stable per assignment, so
 * importing the file again updates the entries instead of duplicating them.
 */

import { zurichDateTime } from "@/lib/zurich-time";

export type IcsShift = {
  /** StaffAssignment id — the stable part of the UID. */
  assignmentId: string;
  eventName: string;
  role: string | null;
  /** `EventDay.date` (`@db.Date`, UTC midnight). */
  dayDate: Date;
  dayIsOff?: boolean;
  /** Swiss wall clock "HH:MM". */
  startTime: string | null;
  endTime: string | null;
  noTime: boolean;
};

export type IcsOptions = {
  calendarName: string;
  now: Date;
  /** Domain part of every UID. */
  host: string;
  /** SUMMARY suffix for a shift with no role. */
  fallbackRole: string;
};

const MAX_LINE_OCTETS = 75;
const encoder = new TextEncoder();

/** RFC 5545 TEXT escaping. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** Folds a content line at 75 octets, never inside a UTF-8 sequence; continuations start with a space. */
export function foldIcsLine(line: string): string {
  if (encoder.encode(line).length <= MAX_LINE_OCTETS) return line;

  const lines: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    // A continuation line spends one of its octets on the leading space.
    const limit = lines.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (octets + size > limit) {
      lines.push(current);
      current = "";
      octets = 0;
    }
    current += char;
    octets += size;
  }
  lines.push(current);
  return lines.join("\r\n ");
}

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

function formatUtcStamp(date: Date): string {
  return (
    `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function formatDateValue(date: Date, dayOffset = 0): string {
  const shifted = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + dayOffset),
  );
  return `${pad(shifted.getUTCFullYear(), 4)}${pad(shifted.getUTCMonth() + 1)}${pad(shifted.getUTCDate())}`;
}

function minutesOf(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** endTime <= startTime means the shift crosses midnight (same rule as `lib/events.ts`). */
function timedRange(shift: IcsShift): { start: Date; end: Date } | null {
  if (!shift.startTime || !shift.endTime) return null;
  const startMinutes = minutesOf(shift.startTime);
  const endMinutes = minutesOf(shift.endTime);
  if (startMinutes === null || endMinutes === null) return null;

  const start = zurichDateTime(shift.dayDate, shift.startTime);
  const end = zurichDateTime(shift.dayDate, shift.endTime, endMinutes <= startMinutes ? 1 : 0);
  return start && end ? { start, end } : null;
}

function renderEvent(shift: IcsShift, options: IcsOptions, dtstamp: string): string[] | null {
  const lines = [
    "BEGIN:VEVENT",
    `UID:shift-${shift.assignmentId}@${options.host}`,
    `DTSTAMP:${dtstamp}`,
  ];

  if (shift.noTime) {
    lines.push(
      `DTSTART;VALUE=DATE:${formatDateValue(shift.dayDate)}`,
      `DTEND;VALUE=DATE:${formatDateValue(shift.dayDate, 1)}`,
    );
  } else {
    const range = timedRange(shift);
    if (!range) return null;
    lines.push(`DTSTART:${formatUtcStamp(range.start)}`, `DTEND:${formatUtcStamp(range.end)}`);
  }

  const role = shift.role?.trim() || options.fallbackRole;
  lines.push(`SUMMARY:${escapeIcsText(`${shift.eventName} — ${role}`)}`, "END:VEVENT");
  return lines;
}

/** Off days and shifts with an unreadable time are left out. */
export function renderShiftsIcs(shifts: IcsShift[], options: IcsOptions): string {
  const dtstamp = formatUtcStamp(options.now);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Baleinev//Backoffice//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(options.calendarName)}`,
    "X-WR-TIMEZONE:Europe/Zurich",
  ];

  for (const shift of shifts) {
    if (shift.dayIsOff) continue;
    const event = renderEvent(shift, options, dtstamp);
    if (event) lines.push(...event);
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}
