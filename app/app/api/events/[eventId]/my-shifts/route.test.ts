import { beforeEach, describe, expect, it, vi } from "vitest";

// The per-event calendar export: only the caller's own assignments in that
// event, served as a downloadable .ics. Same reach as the schedule PDF — a
// guest gets 404 for an event outside the default edition or already over.
const getCurrentUserAccess = vi.fn();
const resolveEditionIdOrNull = vi.fn();
const findUnique = vi.fn();

vi.mock("@/lib/access", () => ({
  getCurrentUserAccess: (...a: unknown[]) => getCurrentUserAccess(...a),
}));
vi.mock("@/lib/db", () => ({
  prisma: { event: { findUnique: (...a: unknown[]) => findUnique(...a) } },
}));
vi.mock("@/lib/edition-context", () => ({
  resolveEditionIdOrNull: (...a: unknown[]) => resolveEditionIdOrNull(...a),
}));
vi.mock("@/lib/i18n", () => ({
  getLocale: async () => "en",
  getDictionary: () => ({
    events: { myShiftsCalendarName: "my shifts", shiftFallbackRole: "Shift" },
  }),
}));

const { GET } = await import("./route");

function eventFixture(date: Date, overrides: Record<string, unknown> = {}) {
  return {
    name: "Spring Fest",
    editionId: "ed_default",
    endDate: date,
    days: [
      {
        date,
        isOff: false,
        shifts: [
          { startTime: "18:00", endTime: "22:00", noTime: false, role: "Bar", assignments: [{ id: "as_1" }] },
          { startTime: "10:00", endTime: "12:00", noTime: false, role: "Setup", assignments: [] },
        ],
      },
    ],
    ...overrides,
  };
}

const FUTURE = new Date("2099-04-12T00:00:00.000Z");
const PAST = new Date("2020-04-12T00:00:00.000Z");

function call() {
  return GET(new Request("https://blv.example.ch/api/events/evt_1/my-shifts"), {
    params: Promise.resolve({ eventId: "evt_1" }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resolveEditionIdOrNull.mockResolvedValue("ed_default");
  getCurrentUserAccess.mockResolvedValue({ id: "user_1", userName: "Alex", role: "DEPARTMENT" });
  findUnique.mockResolvedValue(eventFixture(FUTURE));
});

describe("GET /api/events/[eventId]/my-shifts", () => {
  it("serves a calendar download named after the event", async () => {
    const res = await call();
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="spring-fest-my-shifts.ics"');
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(body).toContain("X-WR-CALNAME:Spring Fest — my shifts");
    expect(body).toContain("UID:shift-as_1@blv.example.ch");
    expect(body).toContain("DTSTART:20990412T160000Z");
  });

  it("exports only the shifts the caller is on, in that event", async () => {
    const body = await (await call()).text();

    expect(findUnique.mock.calls[0][0].where).toEqual({ id: "evt_1" });
    expect(findUnique.mock.calls[0][0].select.days.select.shifts.select.assignments.where).toEqual({
      userId: "user_1",
    });
    expect(body.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(body).not.toContain("Setup");
  });

  it("unknown event: 404", async () => {
    findUnique.mockResolvedValue(null);

    expect((await call()).status).toBe(404);
  });

  it("member: keeps an event that is over", async () => {
    findUnique.mockResolvedValue(eventFixture(PAST));

    expect(await (await call()).text()).toContain("BEGIN:VEVENT");
  });

  it("guest: 404 for an event that is over", async () => {
    getCurrentUserAccess.mockResolvedValue({ id: "guest_1", userName: "Gail", role: "GUEST" });
    findUnique.mockResolvedValue(eventFixture(PAST));

    expect((await call()).status).toBe(404);
  });

  it("guest: 404 outside the default edition", async () => {
    getCurrentUserAccess.mockResolvedValue({ id: "guest_1", userName: "Gail", role: "GUEST" });
    findUnique.mockResolvedValue(eventFixture(FUTURE, { editionId: "ed_other" }));

    expect((await call()).status).toBe(404);
  });

  it("guest: open event in the default edition is served", async () => {
    getCurrentUserAccess.mockResolvedValue({ id: "guest_1", userName: "Gail", role: "GUEST" });

    expect((await call()).status).toBe(200);
  });
});
