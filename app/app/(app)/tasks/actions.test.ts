import { beforeEach, describe, expect, it, vi } from "vitest";

// A due date typed in a datetime-local input is Swiss wall clock; the server
// runs in UTC, so the action has to turn it into the true instant.
const getCurrentUserAccess = vi.fn();
const resolveWritableEditionId = vi.fn();
const revalidatePath = vi.fn();
const prisma = { task: { create: vi.fn() } };

vi.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));
vi.mock("@/lib/access", () => ({ getCurrentUserAccess: () => getCurrentUserAccess() }));
vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/edition-context", () => ({
  requireWritableEdition: vi.fn(),
  resolveWritableEditionId: () => resolveWritableEditionId(),
}));

const { createTodoTaskAction } = await import("./actions");

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  fd.set("title", "Call the printer");
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentUserAccess.mockResolvedValue({ id: "user_1", role: "USER" });
  resolveWritableEditionId.mockResolvedValue("edition_1");
  prisma.task.create.mockResolvedValue({ id: "task_1" });
});

describe("createTodoTaskAction due date", () => {
  it("reads a winter datetime-local value as Swiss time", async () => {
    const result = await createTodoTaskAction({ error: null }, form({ dueDate: "2026-12-11T19:22" }));
    expect(result).toEqual({ error: null });
    expect(prisma.task.create.mock.calls[0][0].data.dueDate).toEqual(new Date("2026-12-11T18:22:00.000Z"));
  });

  it("reads a summer datetime-local value as Swiss time", async () => {
    await createTodoTaskAction({ error: null }, form({ dueDate: "2026-07-11T19:22" }));
    expect(prisma.task.create.mock.calls[0][0].data.dueDate).toEqual(new Date("2026-07-11T17:22:00.000Z"));
  });

  it("keeps an explicit offset as given", async () => {
    await createTodoTaskAction({ error: null }, form({ dueDate: "2026-12-11T19:22:00Z" }));
    expect(prisma.task.create.mock.calls[0][0].data.dueDate).toEqual(new Date("2026-12-11T19:22:00.000Z"));
  });

  it("stores no due date when the field is empty", async () => {
    await createTodoTaskAction({ error: null }, form({ dueDate: "" }));
    expect(prisma.task.create.mock.calls[0][0].data.dueDate).toBeNull();
  });

  it("refuses a due date that is not a date", async () => {
    const result = await createTodoTaskAction({ error: null }, form({ dueDate: "tomorrow-ish" }));
    expect(result).toEqual({ error: "Invalid due date." });
    expect(prisma.task.create).not.toHaveBeenCalled();
  });
});
