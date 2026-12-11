import { beforeEach, describe, expect, it, vi } from "vitest";

// An appointment's start and end come from datetime-local inputs: Swiss wall
// clock, read by a server that runs in UTC.
const requireAdmin = vi.fn();
const revalidatePath = vi.fn();
const prisma = { appointment: { create: vi.fn() } };

vi.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));
vi.mock("@/lib/access", () => ({
  requireAdmin: () => requireAdmin(),
  getCurrentUserAccess: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/edition-context", () => ({
  requireWritableEdition: vi.fn(),
  resolveWritableEditionId: vi.fn().mockResolvedValue("edition_1"),
}));

const { createAppointmentAction } = await import("./actions");

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  fd.set("title", "Sponsor meeting");
  fd.set("description", "At the office");
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockResolvedValue({ id: "admin_1", role: "ADMIN" });
  prisma.appointment.create.mockResolvedValue({ id: "appointment_1" });
});

describe("createAppointmentAction times", () => {
  it("reads start and end as Swiss time", async () => {
    const result = await createAppointmentAction(
      { error: null },
      form({ startAt: "2026-12-11T19:22", endAt: "2026-12-11T20:00" }),
    );
    expect(result).toEqual({ error: null });
    const data = prisma.appointment.create.mock.calls[0][0].data;
    expect(data.startAt).toEqual(new Date("2026-12-11T18:22:00.000Z"));
    expect(data.endAt).toEqual(new Date("2026-12-11T19:00:00.000Z"));
  });

  it("reads a summer start at UTC+2", async () => {
    await createAppointmentAction({ error: null }, form({ startAt: "2026-07-11T19:22" }));
    const data = prisma.appointment.create.mock.calls[0][0].data;
    expect(data.startAt).toEqual(new Date("2026-07-11T17:22:00.000Z"));
    expect(data.endAt).toBeNull();
  });

  it("keeps an explicit offset as given", async () => {
    await createAppointmentAction({ error: null }, form({ startAt: "2026-12-11T19:22:00+02:00" }));
    expect(prisma.appointment.create.mock.calls[0][0].data.startAt).toEqual(new Date("2026-12-11T17:22:00.000Z"));
  });

  it("refuses a start that is not a date", async () => {
    const result = await createAppointmentAction({ error: null }, form({ startAt: "soon" }));
    expect(result).toEqual({ error: "Invalid date and time." });
    expect(prisma.appointment.create).not.toHaveBeenCalled();
  });

  it("refuses an end before the start", async () => {
    const result = await createAppointmentAction(
      { error: null },
      form({ startAt: "2026-12-11T19:22", endAt: "2026-12-11T18:00" }),
    );
    expect(result).toEqual({ error: "End date must be after start date." });
  });
});
