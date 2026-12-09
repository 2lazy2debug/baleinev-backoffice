import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.fn();
const requireWritableEdition = vi.fn();
const prisma = {
  invoice: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
  journalEntry: { findUnique: vi.fn() },
};

vi.mock("@/lib/access", () => ({ requireAdmin: () => requireAdmin() }));
vi.mock("@/lib/edition-context", () => ({ requireWritableEdition: (id: string) => requireWritableEdition(id) }));
vi.mock("@/lib/db", () => ({ prisma }));

const { POST, PATCH, PUT } = await import("./route");

function request(method: string, body: Record<string, unknown>) {
  return new Request("http://localhost/api/invoices", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const invoiceBody = {
  editionId: "ed_1",
  moneyAccountId: "acc_1",
  invoiceNumber: "F-1",
  invoiceDate: "2026-12-09",
  supplierName: "Client SA",
  supplierAddress: "Rue 1",
  supplierPostalCode: "1400",
  supplierCity: "Yverdon",
  creditorName: "Baleinev",
  creditorAddress: "Route 2",
  creditorPostalCode: "1400",
  creditorCity: "Yverdon",
  bankAccountName: "Banque",
  iban: "CH00",
  qrPayload: "SPC",
  lineItems: [{ description: "Stand", quantity: 2, unitPrice: 50 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockResolvedValue({ id: "admin_1", role: "ADMIN" });
  requireWritableEdition.mockResolvedValue(undefined);
  prisma.invoice.create.mockResolvedValue({ id: "inv_1" });
  prisma.invoice.update.mockResolvedValue({ id: "inv_1" });
});

describe("POST /api/invoices", () => {
  it("stores a pro forma with its amount", async () => {
    const response = await POST(request("POST", { ...invoiceBody, isProForma: true }));
    expect(response.status).toBe(201);
    const data = prisma.invoice.create.mock.calls[0][0].data;
    expect(data.isProForma).toBe(true);
    expect(data.totalAmount).toBe(100);
  });

  it("treats anything but a literal true as a regular invoice", async () => {
    await POST(request("POST", { ...invoiceBody, isProForma: "true" }));
    await POST(request("POST", invoiceBody));
    expect(prisma.invoice.create.mock.calls.map((call) => call[0].data.isProForma)).toEqual([false, false]);
  });
});

describe("PUT /api/invoices", () => {
  it("switches an unpaid invoice to pro forma", async () => {
    prisma.invoice.findUnique.mockResolvedValue({
      id: "inv_1",
      editionId: "ed_1",
      invoiceNumber: "F-1",
      paidAt: null,
      linkedJournalEntryId: null,
    });
    const response = await PUT(request("PUT", { ...invoiceBody, invoiceId: "inv_1", isProForma: true }));
    expect(response.status).toBe(200);
    expect(prisma.invoice.update.mock.calls[0][0].data.isProForma).toBe(true);
  });
});

describe("PATCH /api/invoices", () => {
  it("refuses to record a pro forma in the journal", async () => {
    prisma.invoice.findUnique.mockResolvedValue({
      id: "inv_1",
      editionId: "ed_1",
      linkedJournalEntryId: null,
      isProForma: true,
    });
    const response = await PATCH(request("PATCH", { invoiceId: "inv_1", status: "PAID", journalEntryId: "je_1" }));
    expect(response.status).toBe(409);
    expect(prisma.journalEntry.findUnique).not.toHaveBeenCalled();
    expect(prisma.invoice.update).not.toHaveBeenCalled();
  });

  it("still links a regular invoice to an earning entry", async () => {
    prisma.invoice.findUnique.mockResolvedValue({
      id: "inv_1",
      editionId: "ed_1",
      linkedJournalEntryId: null,
      isProForma: false,
    });
    prisma.journalEntry.findUnique.mockResolvedValue({
      id: "je_1",
      editionId: "ed_1",
      accountType: "PRODUITS",
      isOpeningEntry: false,
    });
    const response = await PATCH(request("PATCH", { invoiceId: "inv_1", status: "PAID", journalEntryId: "je_1" }));
    expect(response.status).toBe(200);
    expect(prisma.invoice.update.mock.calls[0][0].data.linkedJournalEntryId).toBe("je_1");
  });
});
