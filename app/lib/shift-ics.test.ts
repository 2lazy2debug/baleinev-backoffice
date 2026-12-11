import { describe, expect, it } from "vitest";

import { escapeIcsText, foldIcsLine, renderShiftsIcs, type IcsShift } from "./shift-ics";

const options = {
  calendarName: "Baleinev — my shifts",
  now: new Date("2026-12-01T09:30:15Z"),
  host: "blv.example",
  fallbackRole: "Shift",
};

function shift(overrides: Partial<IcsShift> = {}): IcsShift {
  return {
    assignmentId: "as_1",
    eventName: "Spring Fest",
    role: "Bar",
    dayDate: new Date("2026-12-11T00:00:00Z"),
    startTime: "18:00",
    endTime: "22:00",
    noTime: false,
    ...overrides,
  };
}

const unfold = (ics: string) => ics.replace(/\r\n /g, "");

describe("renderShiftsIcs", () => {
  it("wraps events in a CRLF-terminated VCALENDAR with the fixed headers", () => {
    const ics = renderShiftsIcs([shift()], options);

    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    for (const line of [
      "PRODID:-//Baleinev//Backoffice//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:Baleinev — my shifts",
      "X-WR-TIMEZONE:Europe/Zurich",
    ]) {
      expect(ics).toContain(`\r\n${line}\r\n`);
    }
  });

  it("writes a winter shift in UTC (CET = UTC+1)", () => {
    const ics = renderShiftsIcs([shift()], options);

    expect(ics).toContain("DTSTART:20261211T170000Z\r\n");
    expect(ics).toContain("DTEND:20261211T210000Z\r\n");
    expect(ics).toContain("UID:shift-as_1@blv.example\r\n");
    expect(ics).toContain("DTSTAMP:20261201T093015Z\r\n");
    expect(ics).toContain("SUMMARY:Spring Fest — Bar\r\n");
  });

  it("writes a summer shift in UTC (CEST = UTC+2)", () => {
    const ics = renderShiftsIcs([shift({ dayDate: new Date("2026-07-11T00:00:00Z") })], options);

    expect(ics).toContain("DTSTART:20260711T160000Z\r\n");
    expect(ics).toContain("DTEND:20260711T200000Z\r\n");
  });

  it("ends a cross-midnight shift on the next day", () => {
    const ics = renderShiftsIcs([shift({ startTime: "22:00", endTime: "02:00" })], options);

    expect(ics).toContain("DTSTART:20261211T210000Z\r\n");
    expect(ics).toContain("DTEND:20261212T010000Z\r\n");
  });

  it("writes a timeless shift as an all-day event, month boundary included", () => {
    const ics = renderShiftsIcs(
      [shift({ noTime: true, startTime: null, endTime: null, dayDate: new Date("2026-12-31T00:00:00Z") })],
      options,
    );

    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101\r\n");
  });

  it("skips off days and unreadable times", () => {
    const ics = renderShiftsIcs(
      [shift({ dayIsOff: true }), shift({ assignmentId: "as_2", startTime: "late" })],
      options,
    );

    expect(ics).not.toContain("BEGIN:VEVENT");
  });

  it("falls back to the given role label", () => {
    const ics = renderShiftsIcs([shift({ role: null })], options);

    expect(ics).toContain("SUMMARY:Spring Fest — Shift\r\n");
  });

  it("escapes TEXT values", () => {
    expect(escapeIcsText("a;b,c\\d\ne")).toBe("a\;b\\,c\\\\d\\ne");
    const ics = renderShiftsIcs([shift({ eventName: "Rock; Roll, live" })], options);

    expect(ics).toContain("SUMMARY:Rock\; Roll\\, live — Bar\r\n");
  });

  it("folds long lines at 75 octets without splitting accented characters", () => {
    const eventName = "Soirée d'ouverture à l'Éléphant énergique ".repeat(4).trim();
    const ics = renderShiftsIcs([shift({ eventName })], options);

    const encoder = new TextEncoder();
    const lines = ics.split("\r\n");
    expect(lines.every((line) => encoder.encode(line).length <= 75)).toBe(true);
    expect(lines.some((line) => line.startsWith(" "))).toBe(true);
    expect(unfold(ics)).toContain(`SUMMARY:${eventName.replace(/,/g, "\\,")} — Bar`);
  });

  it("foldIcsLine leaves a short line alone and wraps a long one on a space", () => {
    expect(foldIcsLine("SHORT")).toBe("SHORT");
    const folded = foldIcsLine("X".repeat(160));
    expect(folded.split("\r\n").map((l) => l.length)).toEqual([75, 75, 12]);
    expect(folded.replace(/\r\n /g, "")).toBe("X".repeat(160));
  });
});
