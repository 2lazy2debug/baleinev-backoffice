import { describe, expect, it } from "vitest";

import { eventEndsAt, isEventDayPast, isEventExpired, isTimelessShiftLocked, pastDaysLast } from "./events";

function day(dateIso: string, shifts: { startTime: string | null; endTime: string | null; noTime: boolean }[], isOff = false) {
  return { date: new Date(dateIso), isOff, shifts };
}

function shift(startTime: string, endTime: string) {
  return { startTime, endTime, noTime: false };
}

// Shift hours are Swiss wall clock: May is CEST (UTC+2), December CET (UTC+1).
describe("eventEndsAt", () => {
  it("ends at the last shift's end time on its day", () => {
    const event = {
      endDate: new Date("2026-05-10T00:00:00.000Z"),
      days: [day("2026-05-10", [shift("09:00", "17:00"), shift("10:00", "22:00")])],
    };

    expect(eventEndsAt(event)).toEqual(new Date("2026-05-10T20:00:00.000Z"));
  });

  it("rolls a midnight-crossing shift into the next Zurich day", () => {
    const event = {
      endDate: new Date("2026-05-10T00:00:00.000Z"),
      days: [day("2026-05-10", [shift("22:00", "02:00")])],
    };

    expect(eventEndsAt(event)).toEqual(new Date("2026-05-11T00:00:00.000Z"));
  });

  it("holds a timeless shift open until end of its day", () => {
    const event = {
      endDate: new Date("2026-05-10T00:00:00.000Z"),
      days: [day("2026-05-10", [{ startTime: null, endTime: null, noTime: true }])],
    };

    expect(eventEndsAt(event)).toEqual(new Date("2026-05-10T21:59:59.999Z"));
  });

  it("falls back to end of endDate when the event has no shifts at all", () => {
    const event = {
      endDate: new Date("2026-05-12T00:00:00.000Z"),
      days: [day("2026-05-10", []), day("2026-05-11", [])],
    };

    expect(eventEndsAt(event)).toEqual(new Date("2026-05-12T21:59:59.999Z"));
  });

  it("falls back to endDate when the only day with shifts is off", () => {
    const event = {
      endDate: new Date("2026-05-11T00:00:00.000Z"),
      days: [day("2026-05-10", [shift("09:00", "17:00")], true), day("2026-05-11", [])],
    };

    expect(eventEndsAt(event)).toEqual(new Date("2026-05-11T21:59:59.999Z"));
  });
});

describe("eventEndsAt in winter", () => {
  it("reads shift hours at UTC+1", () => {
    const event = {
      endDate: new Date("2026-12-11T00:00:00.000Z"),
      days: [day("2026-12-11", [shift("18:00", "22:00")])],
    };

    expect(eventEndsAt(event)).toEqual(new Date("2026-12-11T21:00:00.000Z"));
  });

  it("rolls a midnight-crossing shift into the next day at UTC+1", () => {
    const event = {
      endDate: new Date("2026-12-11T00:00:00.000Z"),
      days: [day("2026-12-11", [shift("22:00", "02:00")])],
    };

    expect(eventEndsAt(event)).toEqual(new Date("2026-12-12T01:00:00.000Z"));
  });

  it("ends a timeless day at Zurich midnight", () => {
    const event = {
      endDate: new Date("2026-12-11T00:00:00.000Z"),
      days: [day("2026-12-11", [{ startTime: null, endTime: null, noTime: true }])],
    };

    expect(eventEndsAt(event)).toEqual(new Date("2026-12-11T22:59:59.999Z"));
  });

  it("ends the 25-hour clock-change day (25 Oct) at Zurich midnight", () => {
    const event = { endDate: new Date("2026-10-25T00:00:00.000Z"), days: [day("2026-10-25", [])] };

    expect(eventEndsAt(event)).toEqual(new Date("2026-10-25T22:59:59.999Z"));
  });
});

describe("isEventExpired", () => {
  const event = {
    endDate: new Date("2026-05-10T00:00:00.000Z"),
    days: [day("2026-05-10", [shift("09:00", "17:00")])],
  };

  it("is expired once now is after the end", () => {
    expect(isEventExpired(event, new Date("2026-05-10T15:00:01.000Z"))).toBe(true);
  });

  it("is not expired while now is before the end", () => {
    expect(isEventExpired(event, new Date("2026-05-10T14:59:59.000Z"))).toBe(false);
  });
});

describe("isEventDayPast", () => {
  it("is past only after the last shift finishes", () => {
    const d = day("2026-05-10", [shift("09:00", "17:00"), shift("10:00", "12:00")]);

    expect(isEventDayPast(d, new Date("2026-05-10T14:59:00.000Z"))).toBe(false);
    expect(isEventDayPast(d, new Date("2026-05-10T15:01:00.000Z"))).toBe(true);
  });

  it("keeps a midnight-crossing day current until its shift ends", () => {
    const d = day("2026-05-10", [shift("22:00", "02:00")]);

    expect(isEventDayPast(d, new Date("2026-05-10T23:00:00.000Z"))).toBe(false);
    expect(isEventDayPast(d, new Date("2026-05-11T00:01:00.000Z"))).toBe(true);
  });

  it("holds an off day or an empty day open until end of its date", () => {
    for (const d of [day("2026-05-10", []), day("2026-05-10", [shift("09:00", "10:00")], true)]) {
      expect(isEventDayPast(d, new Date("2026-05-10T21:59:00.000Z"))).toBe(false);
      expect(isEventDayPast(d, new Date("2026-05-10T22:00:00.000Z"))).toBe(true);
    }
  });
});

describe("pastDaysLast", () => {
  const ids = (flags: boolean[]) => pastDaysLast(flags.map((isPast, id) => ({ id, isPast }))).map((d) => d.id);

  it("moves past days to the bottom, both groups in order", () => {
    expect(ids([true, true, false, false])).toEqual([2, 3, 0, 1]);
  });

  it("is chronological when every day is past", () => {
    expect(ids([true, true, true])).toEqual([0, 1, 2]);
  });
});

describe("isTimelessShiftLocked", () => {
  const timed = (assignedCount: number, capacity = 2) => ({ noTime: false, capacity, assignedCount });
  const renfort = { noTime: true, capacity: 10, assignedCount: 0 };

  it("never locks a timed shift", () => {
    expect(isTimelessShiftLocked({ noTime: false }, [timed(0), renfort])).toBe(false);
  });

  it("locks a timeless shift while a timed shift of the day has room", () => {
    expect(isTimelessShiftLocked(renfort, [timed(2), timed(1), renfort])).toBe(true);
  });

  it("opens it once every timed shift is full", () => {
    expect(isTimelessShiftLocked(renfort, [timed(2), timed(3, 3), renfort])).toBe(false);
  });

  it("leaves it open on a day with no timed shift", () => {
    expect(isTimelessShiftLocked(renfort, [renfort])).toBe(false);
  });
});
