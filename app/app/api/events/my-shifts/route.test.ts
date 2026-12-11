import { beforeEach, describe, expect, it, vi } from "vitest";

// The calendar export: only the caller's own assignments in the current edition,
// served as a downloadable .ics. A guest additionally loses events that are over.
const getCurrentUserAccess = vi.fn();
const resolveEditionIdOrNull = vi.fn();
const findMany = vi.fn();

vi.mock("@/lib/access", () => ({
  getCurrentUserAccess: (...a: unknown[]) => getCurrentUserAccess(...a),
}));
vi.mock("@/lib/db", () => ({
  prisma: { staffAssignment: { findMany: (...a: unknown[]) => findMany(...a) } },
}));
vi.mock("@/lib/edition-context", () => ({
  resolveEditionIdOrNull: (...a: unknown[]) => resolveEditionIdOrNull(...a),
}));
vi.mock("@/lib/i18n", () => ({
  getLocale: async () => "en",
  getDictionary: () => ({
    events: { myShiftsCalendarName: "Baleinev — my shifts", shiftFallbackRole: "Shift" },
  }),
}));

const { GET } = await import("./route");

function assignment(date: Date, overrides: { id?: string; days?: unknown[] } = {}) {
  const shift = { startTime: "18:00", endTime: "22:00", noTime: false };
  return {
    id: overrides.id ?? "as_1",
    shift: {
      ...shift,
      role: "Bar",
      eventDay: {
        date,
        isOff: false,
        event: {
          name: "Spring Fest",
          endDate: date,
          days: overrides.days ?? [{ date, isOff: false, shifts: [shift] }],
        },
      },
    },
  };
}

const FUTURE = new Date("2099-04-12T00:00:00.000Z");
const PAST = new Date("2020-04-12T00:00:00.000Z");

function call() {
  return GET(new Request("https://blv.example.ch/api/events/my-shifts"));
}

beforeEach(() => {
  vi.clearAllMocks();
  resolveEditionIdOrNull.mockResolvedValue("ed_1");
  getCurrentUserAccess.mockResolvedValue({ id: "user_1", userName: "Alex", role: "DEPARTMENT" });
  findMany.mockResolvedValue([assignment(FUTURE)]);
});

describe("GET /api/events/my-shifts", () => {
  it("serves a calendar download", async () => {
    const res = await call();
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="baleinev-shifts.ics"');
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(body).toContain("X-WR-CALNAME:Baleinev — my shifts");
    expect(body).toContain("UID:shift-as_1@blv.example.ch");
    expect(body).toContain("DTSTART:20990412T160000Z");
  });

  it("queries only the caller's assignments in the current edition", async () => {
    await call();

    const where = findMany.mock.calls[0][0].where;
    expect(where.userId).toBe("user_1");
    expect(where.shift.eventDay.event.editionId).toBe("ed_1");
    expect(where.shift.eventDay.isOff).toBe(false);
  });

  it("no edition: 404 and no query", async () => {
    resolveEditionIdOrNull.mockResolvedValue(null);

    const res = await call();

    expect(res.status).toBe(404);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("member: keeps shifts of events that are over", async () => {
    findMany.mockResolvedValue([assignment(PAST)]);

    expect(await (await call()).text()).toContain("BEGIN:VEVENT");
  });

  it("guest: drops shifts of events that are over", async () => {
    getCurrentUserAccess.mockResolvedValue({ id: "guest_1", userName: "Gail", role: "GUEST" });
    findMany.mockResolvedValue([assignment(PAST, { id: "old" }), assignment(FUTURE, { id: "new" })]);

    const body = await (await call()).text();

    expect(body).toContain("shift-new@");
    expect(body).not.toContain("shift-old@");
  });
});
