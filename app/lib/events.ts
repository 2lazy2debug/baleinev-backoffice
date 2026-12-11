/**
 * An event is expired once its last shift has finished — derived on every
 * read, never stored, so there is no cron to keep a flag honest.
 *
 * `EventDay.date` is `@db.Date` (a day-stamp at UTC midnight) and shift hours
 * are Swiss wall clock, so every instant here is built through
 * `lib/zurich-time.ts` — the server runs in UTC, and reading "22:00" as UTC
 * would end a shift one or two hours late. See `lib/stock.ts:46` for the
 * day-stamp convention on the read side.
 */

import { zurichDateTime, zurichWallClockToDate } from "@/lib/zurich-time";

export type ShiftForExpiry = {
  startTime: string | null;
  endTime: string | null;
  noTime: boolean;
};

export type EventDayForExpiry = {
  date: Date;
  isOff: boolean;
  shifts: ShiftForExpiry[];
};

export type EventForExpiry = {
  endDate: Date;
  days: EventDayForExpiry[];
};

/** Last millisecond of the Zurich calendar day the `@db.Date` stamp names. */
function endOfZurichDay(date: Date): number {
  return (
    zurichWallClockToDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), 0, 0, 1).getTime() - 1
  );
}

/**
 * A timeless shift ("renfort", "surplus") has no hours to end at, so it holds
 * the day open until midnight rather than pretending to a specific instant.
 */
function shiftEndsAt(day: EventDayForExpiry, shift: ShiftForExpiry): number {
  if (shift.noTime || !shift.startTime || !shift.endTime) {
    return endOfZurichDay(day.date);
  }

  const [startHour, startMinute] = shift.startTime.split(":").map(Number);
  const [endHour, endMinute] = shift.endTime.split(":").map(Number);
  // endTime <= startTime means the shift crosses midnight into the next day.
  const crossesMidnight = endHour < startHour || (endHour === startHour && endMinute <= startMinute);

  return zurichDateTime(day.date, shift.endTime, crossesMidnight ? 1 : 0)?.getTime() ?? endOfZurichDay(day.date);
}

/** The instant the event's last shift finishes — or end of `endDate` for an event with no shifts. */
export function eventEndsAt(event: EventForExpiry): Date {
  const instants: number[] = [];

  for (const day of event.days) {
    if (day.isOff) continue;
    for (const shift of day.shifts) {
      instants.push(shiftEndsAt(day, shift));
    }
  }

  if (instants.length === 0) {
    return new Date(endOfZurichDay(event.endDate));
  }

  return new Date(Math.max(...instants));
}

export function isEventExpired(event: EventForExpiry, now: Date = new Date()): boolean {
  return eventEndsAt(event).getTime() < now.getTime();
}

/**
 * A day is past once its last shift has finished — so a night shift keeps its
 * day current past midnight — or at the end of the date when nothing is
 * scheduled on it (off, or no shifts).
 */
export function isEventDayPast(day: EventDayForExpiry, now: Date = new Date()): boolean {
  const endsAt =
    day.isOff || day.shifts.length === 0
      ? endOfZurichDay(day.date)
      : Math.max(...day.shifts.map((shift) => shiftEndsAt(day, shift)));

  return endsAt < now.getTime();
}

/**
 * Upcoming days first, past ones at the bottom, each group in the order it came
 * in — so once every day is past, the list is back to plain chronological.
 */
export function pastDaysLast<T extends { isPast: boolean }>(days: T[]): T[] {
  return [...days.filter((day) => !day.isPast), ...days.filter((day) => day.isPast)];
}

export type ShiftFill = {
  noTime: boolean;
  capacity: number;
  assignedCount: number;
};

/**
 * A timeless shift ("renfort") is the overflow: staff may only sign up for it
 * once every timed shift of the same day is full, so nobody parks on the
 * reinforcement while an opening or a closing still has a hole. A day with no
 * timed shift at all leaves it open. Admins assigning someone are not held to
 * this — it gates self-service sign-up only.
 */
export function isTimelessShiftLocked(shift: { noTime: boolean }, dayShifts: ShiftFill[]): boolean {
  if (!shift.noTime) return false;
  return dayShifts.some((other) => !other.noTime && other.assignedCount < other.capacity);
}
