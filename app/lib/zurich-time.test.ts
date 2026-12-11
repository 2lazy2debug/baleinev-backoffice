import { describe, expect, it } from "vitest";

import {
  formatZurichDateTimeLocal,
  parseZurichDateTimeLocal,
  zurichDateTime,
  zurichWallClockToDate,
} from "./zurich-time";

// Whatever the machine's own TZ, Zurich is UTC+1 in winter (CET) and UTC+2 in summer (CEST).
describe("zurichWallClockToDate", () => {
  it("reads a winter wall clock at UTC+1", () => {
    expect(zurichWallClockToDate(2026, 12, 11, 19, 22)).toEqual(new Date("2026-12-11T18:22:00.000Z"));
  });

  it("reads a summer wall clock at UTC+2", () => {
    expect(zurichWallClockToDate(2026, 6, 12, 18, 0)).toEqual(new Date("2026-06-12T16:00:00.000Z"));
  });

  it("moves to the next day with dayOffset, across a month end", () => {
    expect(zurichWallClockToDate(2026, 12, 31, 1, 30, 1)).toEqual(new Date("2027-01-01T00:30:00.000Z"));
  });

  it("handles midnight on both sides of an offset", () => {
    expect(zurichWallClockToDate(2026, 12, 11, 0, 0)).toEqual(new Date("2026-12-10T23:00:00.000Z"));
    expect(zurichWallClockToDate(2026, 7, 1, 0, 0)).toEqual(new Date("2026-06-30T22:00:00.000Z"));
  });

  it("switches offset at the spring-forward change (29 March 2026, 02:00 -> 03:00)", () => {
    expect(zurichWallClockToDate(2026, 3, 29, 1, 59)).toEqual(new Date("2026-03-29T00:59:00.000Z"));
    expect(zurichWallClockToDate(2026, 3, 29, 3, 0)).toEqual(new Date("2026-03-29T01:00:00.000Z"));
    // The skipped hour lands an hour later.
    expect(zurichWallClockToDate(2026, 3, 29, 2, 30)).toEqual(new Date("2026-03-29T01:30:00.000Z"));
  });

  it("switches offset at the fall-back change (25 October 2026, 03:00 -> 02:00)", () => {
    expect(zurichWallClockToDate(2026, 10, 25, 1, 59)).toEqual(new Date("2026-10-24T23:59:00.000Z"));
    expect(zurichWallClockToDate(2026, 10, 25, 3, 0)).toEqual(new Date("2026-10-25T02:00:00.000Z"));
    // The repeated hour happens twice (00:30Z and 01:30Z); either is a valid answer.
    expect([
      new Date("2026-10-25T00:30:00.000Z").getTime(),
      new Date("2026-10-25T01:30:00.000Z").getTime(),
    ]).toContain(zurichWallClockToDate(2026, 10, 25, 2, 30).getTime());
  });
});

describe("zurichDateTime", () => {
  const winterDay = new Date("2026-12-11T00:00:00.000Z");
  const summerDay = new Date("2026-06-12T00:00:00.000Z");

  it("combines a @db.Date day with an HH:MM wall clock", () => {
    expect(zurichDateTime(winterDay, "18:00")).toEqual(new Date("2026-12-11T17:00:00.000Z"));
    expect(zurichDateTime(summerDay, "18:00")).toEqual(new Date("2026-06-12T16:00:00.000Z"));
  });

  it("rolls a night shift's end into the next day", () => {
    expect(zurichDateTime(winterDay, "02:00", 1)).toEqual(new Date("2026-12-12T01:00:00.000Z"));
  });

  it("returns null for a malformed time", () => {
    expect(zurichDateTime(winterDay, "")).toBeNull();
    expect(zurichDateTime(winterDay, "6pm")).toBeNull();
    expect(zurichDateTime(winterDay, "18:0")).toBeNull();
  });
});

describe("parseZurichDateTimeLocal", () => {
  it("reads a datetime-local value as Swiss time", () => {
    expect(parseZurichDateTimeLocal("2026-12-11T19:22")).toEqual(new Date("2026-12-11T18:22:00.000Z"));
    expect(parseZurichDateTimeLocal("2026-07-11T19:22")).toEqual(new Date("2026-07-11T17:22:00.000Z"));
  });

  it("accepts optional seconds", () => {
    expect(parseZurichDateTimeLocal("2026-12-11T19:22:30")).toEqual(new Date("2026-12-11T18:22:00.000Z"));
  });

  it("returns null for anything else, so callers can fall back to an offset-carrying parse", () => {
    expect(parseZurichDateTimeLocal("2026-12-11T19:22:00Z")).toBeNull();
    expect(parseZurichDateTimeLocal("2026-12-11T19:22+02:00")).toBeNull();
    expect(parseZurichDateTimeLocal("2026-12-11")).toBeNull();
    expect(parseZurichDateTimeLocal("nope")).toBeNull();
  });
});

describe("formatZurichDateTimeLocal", () => {
  it("shows an instant as the Swiss wall clock", () => {
    expect(formatZurichDateTimeLocal(new Date("2026-12-11T18:22:00.000Z"))).toBe("2026-12-11T19:22");
    expect(formatZurichDateTimeLocal(new Date("2026-07-11T17:22:00.000Z"))).toBe("2026-07-11T19:22");
  });

  it("accepts an ISO string, as a serialized Date arrives in a client component", () => {
    expect(formatZurichDateTimeLocal("2026-12-11T18:22:00.000Z")).toBe("2026-12-11T19:22");
  });

  it("crosses midnight into the next Zurich day", () => {
    expect(formatZurichDateTimeLocal(new Date("2026-12-11T23:30:00.000Z"))).toBe("2026-12-12T00:30");
  });

  it("renders midnight as 00:00, never 24:00", () => {
    expect(formatZurichDateTimeLocal(new Date("2026-12-10T23:00:00.000Z"))).toBe("2026-12-11T00:00");
  });

  it("round-trips with parseZurichDateTimeLocal, including across both DST changes", () => {
    for (const value of ["2026-12-11T19:22", "2026-06-12T08:05", "2026-03-29T03:00", "2026-10-25T01:59", "2026-10-25T03:00"]) {
      expect(formatZurichDateTimeLocal(parseZurichDateTimeLocal(value)!)).toBe(value);
    }
  });

  it("returns an empty string for an invalid date", () => {
    expect(formatZurichDateTimeLocal("garbage")).toBe("");
  });
});
