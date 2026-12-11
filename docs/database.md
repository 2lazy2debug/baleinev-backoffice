# Database Design

The database uses **PostgreSQL** accessed via **Prisma 6**. The schema is in [`prisma/schema.prisma`](../prisma/schema.prisma).

Dev workflow: `npm run db:generate` (regenerate the Prisma client) then `npm run db:push` (apply schema changes to the database without migrations).

**Times.** Every `DateTime` column is a true UTC instant. The server runs in UTC but every person types and reads Swiss wall-clock time, so any conversion from a Swiss wall clock to an instant (a `datetime-local` input, a shift's `"18:00"` on an `EventDay`) goes through [`lib/zurich-time.ts`](../app/lib/zurich-time.ts), never `new Date("YYYY-MM-DDTHH:MM")`. Showing an instant uses `timeZone: APP_TIME_ZONE` from the same file. `@db.Date` columns are the exception: day-stamps compared in UTC. Rows written before this rule (`Appointment.startAt`/`endAt`, `Task.dueDate`) were fixed once by migration `20261211180000_zurich_wall_clock_fix`.

---

## Entity-Relationship Overview

```
Department                        (global, not Edition-scoped)
 ├─> User             (many-to-many)
 ├─> PasswordEntry    (many-to-many)
 └─> BudgetDepartment (many-to-many) ─── Budget ─< BudgetLine

Edition
 ├─< Budget
 ├─< MoneyAccount
 ├─< CostCenter
 ├─< JournalEntry
 ├─< Invoice
 ├─< ExpenseReport
 ├─< CashRegister
 ├─< PosTemplate ─< PosTemplatePage ─< PosTemplateCell >─ StockElement (Restrict)
 └─< PosSession

JournalEntry ─── Budget (optional)
             ─── MoneyAccount
             ─── CostCenter (optional)
             ─── CashRegister? (SetNull, set on the three entries a booked register writes)

CashRegister ─── MoneyAccount (a CASH account, Restrict)
            ─< CashCount      (OPENING / CLOSING denomination sheets)
            ─< JournalEntry   (the three entries booking it wrote)
            ─── User (openedBy / closedBy / journaledBy, SetNull)

PosSession ─── PosTemplate (Restrict)
           ─── CashRegister? (Restrict, set only when CASH is accepted)
           ─── StockPlace? (SetNull, fixed at open; each tracked line sold writes an Out of it)
           ─── User (openedBy, SetNull; usersSelecting = phones in the session)
           ─< PosSessionPayment  (accepted methods, fixed at open)
           ─< PosSale ─< PosSaleLine >─ StockElement? (SetNull, snapshot label/price)
                      ─< PosSaleChange   (change handed back, one row per denomination)

ExpenseReport ─── User (submittedBy)
              ─── Department

Task ─── User (createdBy / assignedTo / resolvedBy)
     ─── Department (DEPARTMENT_ACCESS_REQUEST)
     ─── ExpenseReport | StaffAssignment | Todo

Invoice ─── MoneyAccount (bankAccount)

InvoiceSettings   (global, not Edition-scoped; a single row)

Address ─< AddressBankAccount     (global, not Edition-scoped)
AddressType ─< Address            (global; the FK is optional and SetNull)
City                              (global lookup table, no relations)

StockUnit ─< StockElement         (global, not Edition-scoped)
StockPlace ─< StockItem >─ StockElement
StockPlace ─< PosSession           (SetNull; the shelf a session sells out of)
StockMovement ─ StockPlace / StockElement / StockItem? / User?
```

---

## Models

### `User`
Represents an authenticated application user.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | Primary key |
| `email` | String | Unique |
| `name` | String? | Display name |
| `passwordHash` | String | bcrypt hash |
| `role` | `Role` enum | `ADMIN`, `DEPARTMENT` or `GUEST` |
| `refundFirstName` | String? | For refund tracking |
| `refundLastName` | String? | |
| `refundIban` | String? | |
| `refundZip` | String? | |
| `refundCity` | String? | |
| `twoFactorEnabled` | Boolean | Default `false`. When true, login asks for a TOTP code on top of the password |
| `twoFactorCipher` | String? | Base64 AES-256-GCM ciphertext of the TOTP seed |
| `twoFactorIv` | String? | Base64 nonce |
| `twoFactorTag` | String? | Base64 GCM auth tag |
| `selectedEditionId` | String? | FK → Edition (`onDelete: SetNull`). The edition this user works in — see below |
| `selectedStockPlaceId` | String? | FK → StockPlace (`onDelete: SetNull`). Which stock place this user works in — a preference, asked once |
| `selectedPosSessionId` | String? | FK → PosSession (`onDelete: SetNull`). Which point-of-sale session this user is selling in. Same "asked once, then remembered" idea; closing a session clears it for every user pointing at it |
| `departments` | `Department[]` | Many-to-many: which departments this user belongs to |

**`selectedEditionId` is how edition scoping works.** There is no global active edition; every
request resolves the edition from the signed-in user (`app/lib/edition-context.ts`). The column is
seeded once from `Edition.isDefault` — at account creation, at first login, or on the next request
if it is still null — and only the user's own picker changes it afterwards. The relation is
`SetNull`, not `Cascade` like every other `Edition` relation: deleting an edition must never delete
its users, so their selection is cleared and re-seeds from the default instead.

**The three `twoFactor*` cipher columns hold a seed, not a state.** They are written the
moment the user starts enrolling and `twoFactorEnabled` only flips once a code from that seed
has been verified — so a seed with `twoFactorEnabled = false` is a *pending* enrolment that
login ignores, and a half-finished setup can never lock an account out. The seed is sealed with
the same `PASSWORD_VAULT_KEY` as the Passwords vault (`app/lib/secret-crypto.ts`), so rotating
that key makes every enrolled account's 2FA unverifiable — see [`auth.md`](./auth.md).

**Role enum:** `ADMIN` can access all routes and all admin actions. `DEPARTMENT` is blocked by
middleware from admin routes (editions, journal, cost centers, invoices, templates, `pos/templates`,
departments, users) and redirected to `/budget`; budget, tasks, calendar, events, expense reports
and the point-of-sale till (`/pos`) remain accessible. Money accounts are a special case: `DEPARTMENT` users in the `"Comptabilité"`
department can access and manage them like an `ADMIN` would — see [`auth.md`](./auth.md).

---

### `PasswordEntry`
Shared, department-scoped credential store (the Passwords tab). **Not** edition-scoped — entries persist across editions. Secret fields are encrypted at rest with AES-256-GCM; see [passwords.md](passwords.md).

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `name` | String | Display name (e.g. "Canva") |
| `login` | String | Email / login — plaintext, so entries stay searchable |
| `website` | String? | Link to the page that uses the login |
| `passwordCipher` / `passwordIv` / `passwordTag` | String | AES-256-GCM sealed password (base64) |
| `totpCipher` / `totpIv` / `totpTag` | String? | AES-256-GCM sealed 2FA seed (base32 or `otpauth://` URI); null when no 2FA |
| `createdById` | String? | FK → User (`onDelete: SetNull`) |
| `departments` | `Department[]` | Many-to-many: which departments can see this entry |

Visibility: a user sees an entry if they share at least one `Department` with it; admins see all. Secret columns never leave the server except through the authorized reveal actions.

---

### `Edition`
Top-level scoping unit for a fiscal year / accounting period.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `name` | String | Unique — e.g. "2024-2025" |
| `startDate` / `endDate` | DateTime? | Optional bounds of the fiscal year |
| `drivingRatePerKm` | Decimal | CHF per km for driving expense reports |
| `isDefault` | Boolean | At most one. Seeds `User.selectedEditionId` for accounts that have none; never a runtime fallback |
| `closedAt` | DateTime? | Set when the year is closed. Non-null makes the edition read-only — `requireWritableEdition()` refuses every write against it, while reads, exports and PDFs keep working. Clearing it (`reopenEditionAction`) makes the edition writable again |
| `usersSelecting` | `User[]` | Users currently working in this edition |
| `posTemplates` | `PosTemplate[]` | Saved till layouts for this edition's point of sale |
| `posSessions` | `PosSession[]` | Point-of-sale sessions opened in this edition |

There is no carry-forward balance on the edition itself: a previous year's closing balance arrives
as a locked opening `JournalEntry` per money account, written by `carryOverEdition()`.

The global `isActive` flag this model used to carry was replaced by `isDefault` in
`20260817230613_user_selected_edition` and dropped in `20260818071444_drop_edition_is_active` —
additive first, destructive second, one release apart, as `production.md` requires.

All transactional data (journal entries, invoices, expense reports, budget lines, budgets, money accounts, cost centers) is tied to one Edition. Departments themselves are not — see `Department` below.

Flipping `isDefault` moves nobody — every existing user keeps the edition already written to their
`selectedEditionId`. That is deliberate: it is a seed for new accounts, not a switch for everyone.

---

### `Department`
An organisational unit of the association (committee, section, team). **Not** edition-scoped: the
same PROGRAMMATION carries from one edition to the next, and it is what a user belongs to, what a
password entry is shared with, and what an appointment invites. Managed at `/departments` by
`ADMIN` users only.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `name` | String | Unique |
| `abbreviation` | String? | Short code for dense rows; optional |
| `budgets` | `BudgetDepartment[]` | The budgets this department is attached to and can see |
| `users` / `passwordEntries` | many-to-many | Membership, and vault visibility |
| `expenseReports` | `ExpenseReport[]` | Expenses filed under it |
| `appointmentInvites` | `AppointmentInviteDepartment[]` | Calendar invitations addressed to it |

**Budgets and departments are independent.** A department has just a name and an abbreviation —
it does not own a budget, gate one, or carry a flag about one. Any department may be attached to
any budget from `/budget`, and the attachment (`BudgetDepartment`) is visibility only.

Deleting a department is refused while **people, expense reports, appointment invitations or
password entries** still point at it. Budgets do **not** stand in the way: the delete cascades the
`BudgetDepartment` join rows away and every budget, its lines and its journal entries stay put.
The `/departments` delete dialog warns when the department is attached to budgets, listing them,
before the admin confirms.

---

### `Budget`
One named envelope of money inside one edition — what used to be a department's budget, now a
thing in its own right. It holds the budget lines that were planned and the journal entries that
were actually booked. Created by hand at `/budget`. The departments attached to it (via
`BudgetDepartment`) only get to look — a budget with no attachment is visible to admins only.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `editionId` | String | FK → Edition (onDelete: Cascade) |
| `name` | String | Unique per edition |
| `departments` | `BudgetDepartment[]` | Who may see this budget |
| `budgetLines` | `BudgetLine[]` | |
| `journalEntries` | `JournalEntry[]` | |

`(editionId, name)` is unique. `carryOverEdition` copies a budget's name, its department
attachments and its lines into the next edition.

---

### `BudgetDepartment`
The many-to-many join between a budget and the departments that may see it. It carries **no
money and no share** — attaching or detaching a department moves nothing and destroys nothing.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `budgetId` | String | FK → Budget (onDelete: Cascade) |
| `departmentId` | String | FK → Department (onDelete: Cascade) |

`(budgetId, departmentId)` is unique.

---

### `MoneyAccount`
A bank, cash or other account used as the debit/credit side of journal entries and also as the
sender account for invoices. Created, edited and deleted from `/money-accounts` (menu entry under
"Editions") by `ADMIN` users and by `DEPARTMENT` users in the `"Comptabilité"` department — see
[`auth.md`](./auth.md). Deletion is blocked while the account still has journal entries or
invoices attached, and a `CASH` account that has held a cash register cannot be deleted either
(`CashRegister.moneyAccountId` is `Restrict`).

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `editionId` | String | FK → Edition (onDelete: Cascade) |
| `name` | String | Unique per edition |
| `type` | `MoneyAccountType` | `BANK` \| `CASH` \| `OTHER` — only `BANK` shows/needs IBAN and beneficiary fields |
| `openingBalance` | Decimal | Carried forward from the prior edition's closing balance |
| `iban` | String? | Needed for Swiss QR invoices (BANK only) |
| `beneficiaryName` | String? | Sender name for invoice header (BANK only) |
| `beneficiaryAddress` | String? | Sender address for invoice header (BANK only) |
| `beneficiaryPostalCode` | String? | (BANK only) |
| `beneficiaryCity` | String? | (BANK only) |
| `beneficiaryCountry` | String | Defaults to `"CH"` |

---

### `CostCenter`
Optional free-form label that can be attached to a journal entry for sub-categorisation.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `name` | String | |
| `editionId` | String | FK → Edition (onDelete: Cascade) |

---

### `BudgetLine`
One planned spending or earning inside a budget.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `label` | String | Description of the allocation |
| `amount` | Decimal | Budgeted amount |
| `budgetId` | String | FK → Budget (onDelete: Cascade) |

---

### `JournalEntry`
A single accounting entry (debit or credit) in the general ledger.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `sequenceNumber` | Int | Auto-increment within edition via `autoincrement()` |
| `date` | DateTime | Entry date |
| `description` | String | Free-text description |
| `debit` | Decimal | Amount debited (can be 0) |
| `credit` | Decimal | Amount credited (can be 0) |
| `isOpeningEntry` | Boolean | If true, the entry is locked (opening balance import, cannot be edited or deleted) |
| `budgetId` | String? | FK → Budget (onDelete: SetNull); a budget with lines is kept from deletion by the delete action, not the FK |
| `moneyAccountId` | String | FK → MoneyAccount |
| `costCenterId` | String? | FK → CostCenter (optional) |
| `cashRegisterId` | String? | FK → [`CashRegister`](#cashregister) (onDelete: SetNull). Set on the three entries a booked register produces, so a re-worded label still traces back |
| `editionId` | String | FK → Edition (onDelete: Cascade) |

---

### `InvoiceSettings`
The invoices app's settings — a single row, `id = "default"`, edited at `/invoices/settings`.
Not edition-scoped. There is one invoice layout, not a template library.

| Field | Type | Notes |
|---|---|---|
| `id` | String | Always `"default"` |
| `templateHtml` | String | Full HTML with `[[field]]` placeholders, rendered for every invoice PDF |
| `updatedAt` | DateTime | |

Seeded from the built-in layout (`defaultInvoiceTemplateHtml`) on first read by
`getInvoiceTemplateHtml()`. Replaced the `DocumentTemplate` table on 2026-10-07; `Invoice` no
longer carries a `templateId`.

---

### `Invoice`
A persisted invoice record generated from the invoice builder.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `invoiceNumber` | String | Unique — e.g. "2025-001" |
| `recipientName` | String | |
| `recipientAddress` | String | |
| `lineItems` | Json | Line items array of `{ description, quantity, unitPrice }` |
| `totalAmount` | Decimal | Derived server-side as the sum of `quantity × unitPrice`; not trusted from the client |
| `currency` | String | e.g. "CHF" |
| `date` | DateTime | |
| `dueDate` | DateTime? | |
| `reference` | String? | QR reference number |
| `isProForma` | Boolean | Default `false`. A pro forma keeps its amount but is never booked: `PATCH /api/invoices` refuses to mark it `PAID`, so it cannot be linked to a journal entry. Its PDF title reads "Facture pro forma" (`[[documentTitle]]`) |
| `moneyAccountId` | String | FK → MoneyAccount (the sender's bank account) |
| `editionId` | String | FK → Edition (onDelete: Cascade) |

---

### `ExpenseReport`
An expense submitted by a department user for approval and reimbursement.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `title` | String | Short description |
| `amount` | Decimal | |
| `date` | DateTime | |
| `proof` | Bytes? | Raw file bytes of the attached proof |
| `proofMimeType` | String? | MIME type of the proof file |
| `status` | `ExpenseStatus` | `PENDING`, `APPROVED`, or `REJECTED` |
| `rejectionReason` | String? | Admin-filled when rejecting |
| `submittedById` | String | FK → User |
| `editionId` | String | FK → Edition (onDelete: Cascade) |

**ExpenseStatus enum:** `PENDING` (just submitted), `APPROVED` (admin approved — links to journal), `REJECTED` (admin rejected with reason).

---

### `Task`
One thing waiting to be done. A task is addressed either to **one user** (`assignedToUserId`) or to
a **role** (`assignedToRole`) — a role-assigned task is shared: every user with that role sees it,
and the first to resolve it clears it for all of them.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `type` | `TaskType` | See below |
| `status` | `TaskStatus` | `PENDING` or `DONE` |
| `title` | String | Written server-side in English, displayed as-is |
| `createdById` | String? | FK → User (onDelete: SetNull — tasks outlive their creator) |
| `editionId` | String? | FK → Edition; null for global tasks, which stay writable in a closed edition |
| `assignedToUserId` | String? | FK → User (onDelete: Cascade) |
| `assignedToRole` | `UserRole?` | Shared task: every user of that role sees it |
| `resolvedById` / `resolvedAt` | String? / DateTime? | Who marked it done, and when |
| `expenseReportId` | String? | `REVIEW_EXPENSE_REPORT` / `RECORD_JOURNAL` |
| `staffAssignmentId` | String? | `STAFF_SHIFT`, unique |
| `departmentId` | String? | `DEPARTMENT_ACCESS_REQUEST`: the department asked for (onDelete: Cascade) |
| `todoId` | String? | `GENERAL` tasks grouped under a `Todo` |
| `dueDate` | DateTime? | |

**TaskType enum:** `GENERAL` (hand-written), `REVIEW_EXPENSE_REPORT`, `RECORD_JOURNAL`,
`STAFF_SHIFT`, `DEPARTMENT_ACCESS_REQUEST` (a user asked to join a department — see
[business-processes.md](./business-processes.md)). Resolving a task never performs the underlying
action: it records that somebody dealt with it.

---

### `EventType`
A category an event belongs to (e.g. "Concert", "Workshop"). Global, not edition-scoped — an
event type outlives any single edition.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `name` | String | Unique |
| `description` | String? | |
| `color` | String? | |

A type still in use by an event cannot be deleted (enforced in the server action, not the FK).

### `Event`
One internal event inside an edition — a concert, a staffed activity — made of days, each with
shifts.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `editionId` | String | FK → Edition (onDelete: Cascade) |
| `eventTypeId` | String | FK → [`EventType`](#eventtype) (onDelete: Restrict) |
| `costCenterId` | String? | FK → CostCenter (onDelete: SetNull) |
| `name` | String | |
| `startDate` / `endDate` | DateTime | Must fall within the edition's own dates, when the edition has them set |
| `notes` | String? | |
| `info` | String? | Free-form Markdown shown behind the header's info button — briefings, contacts |

### `EventDay`
One calendar day of an event.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `eventId` | String | FK → [`Event`](#event) (onDelete: Cascade) |
| `date` | DateTime `@db.Date` | Compared in UTC — the app reasons about it with `timeZone: "UTC"` throughout |
| `isOff` | Boolean | Default `false`. A day off shows no shifts and takes no signups |

`@@unique([eventId, date])` — one row per event per calendar day.

### `EventShift`
A staffing slot on a day: a role, a headcount, and — unless it is timeless — a time window.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `eventDayId` | String | FK → [`EventDay`](#eventday) (onDelete: Cascade) |
| `startTime` / `endTime` | String? | `"HH:MM"`. Null exactly when `noTime` is true. `endTime <= startTime` means the shift crosses midnight, not that it is invalid |
| `noTime` | Boolean | Default `false`. A shift with no fixed hours ("renfort", "surplus") — sorts to the end of its day's list and never overlaps another shift. Self-service sign-up to it stays closed until every timed shift of the same day is full (`isTimelessShiftLocked` in `lib/events.ts`); admin assignment is not gated |
| `role` | String? | |
| `capacity` | Int | Default `1` |

### `StaffAssignment`
One user signed up for, or assigned to, a shift.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `shiftId` | String | FK → [`EventShift`](#eventshift) (onDelete: Cascade — deleting a shift deletes who was on it) |
| `userId` | String | FK → User (onDelete: Cascade) |
| `createdAt` | DateTime | |

`@@unique([shiftId, userId])` — a user is on a given shift at most once. Also the anchor for
`Task.staffAssignmentId` (`STAFF_SHIFT`, above).

### `ShiftUnavailability`
The other answer to a shift — "not me, not this shift" — picked per shift, private to the person
who picked it. Not a status on `StaffAssignment`: an assignment consumes capacity, anchors a
STAFF_SHIFT task and prints on the schedule PDF, and none of that is true of a decline, so it gets
its own table.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `shiftId` | String | FK → [`EventShift`](#eventshift) (onDelete: Cascade) |
| `userId` | String | FK → User (onDelete: Cascade) |
| `createdAt` | DateTime | |

`@@unique([shiftId, userId])` — a user has at most one answer per shift. Signing up
(`signUpForShiftAction`) or being assigned (`adminAssignUserToShiftAction`) clears this row for
that user rather than leaving a stale decline behind. A reader only ever sees their own row; an
admin sees everyone's — enforced in the `page.tsx` query, not in the markup (see
[Events — the staffing log](business-processes.md#14-events--the-staffing-log)).

### `EventBoard` · `BoardCard` · `BoardCardUser` · `BoardCardDepartment`
The per-event kanban board (`/events/[eventId]/board`). One board per event, cascading with it;
cards sit in one of four fixed `BoardLane`s with a dense per-lane `position`. Full model, ordering
rules and the copy helper: [kanban.md](kanban.md).

### `EventStaffLog`
Who put whom on a shift, and when — admin-only, read-only, `/events/logs`.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `eventId` | String? | FK → [`Event`](#event), **`SetNull`** |
| `shiftId` | String? | FK → [`EventShift`](#eventshift), **`SetNull`** |
| `actorId` | String? | Who did it. FK → User, **`SetNull`** |
| `subjectId` | String? | Who it was done to. FK → User, **`SetNull`** |
| `action` | `EventStaffAction` | `SIGNUP` \| `WITHDRAW` \| `ASSIGN` \| `UNASSIGN` \| `UNAVAILABLE` \| `AVAILABLE` |
| `eventName` / `shiftLabel` / `actorName` / `subjectName` | String | Denormalised snapshots |
| `createdAt` | DateTime | |

Every relation is `SetNull`, not `Cascade`: `StaffAssignment` itself cascades away when a shift or
day is deleted, but the log of it having happened must outlive that — the same trade
[`StockMovement`](#stockmovement) makes for a deleted stock item. The four name columns are what
keep a line readable once the rows they point at are gone; a signup logs `actor == subject`, an
admin assignment or removal logs the admin as actor and the staffer as subject.

---

### `Address`
One person or organisation the festival deals with. **Global, not edition-scoped:** a supplier does
not stop existing when an edition closes, so the book carries across years and stays writable in a
closed one.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `firstName` | String? | One of `firstName` / `companyName` is required — see below |
| `lastName` | String? | |
| `companyName` | String? | |
| `street` | String? | |
| `country` | String | ISO 3166-1 alpha-2, default `"CH"` |
| `postalCode` / `city` | String? | Proposed from `City`, never constrained by it |
| `phonePrefix` | String? | International dialling prefix with its `+` (`"+41"`), kept apart from the number so a list can filter on either |
| `phoneNumber` | String? | |
| `email` | String? | |
| `note` | String? | The contact's description — labelled **Description** on every screen |
| `addressTypeId` | String? | The contact type. Optional, `onDelete: SetNull` — see `AddressType` |
| `bankAccounts` | `AddressBankAccount[]` | |

**"A first name or a company name" is enforced in the server action, not the database.** Postgres
cannot express "one of these two columns is NOT NULL" as a constraint, so
`app/(app)/addresses/actions.ts` is the single place that decides it — a row with neither has no
name to be found by.

**Access is deliberately wide.** Any signed-in user may add and edit an address, because the book is
only useful when whoever has the address in front of them can file it. Deleting is the one exception
and is admin-only (`isAdmin()`), since an address is referenced by invoices by the time it matters.

### `AddressType`
What an address *is* to the festival — the contact type shown on every address:
sponsor, supplier, partner, artist, staff. A table rather than an enum, so an
admin adds one from `/addresses/settings` without shipping a migration; the five
starting rows are inserted by the migration that creates the table, the same way
the stock units are.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `name` | String | Unique |
| `addresses` | `Address[]` | |

**Blank is a valid answer**, so the FK on `Address` is nullable and `SetNull`:
deleting a type leaves its addresses untyped rather than taking them with it. The
settings screen says how many that is before it happens.

### `AddressBankAccount`
One IBAN belonging to an address — an address can hold several, because the same supplier invoices
from more than one account often enough.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `addressId` | String | FK → Address (onDelete: Cascade) |
| `displayName` | String | Required |
| `street` | String? | |
| `postalCode` / `city` / `country` | String | All required; country defaults to `"CH"` |
| `iban` | String | Required. Stored normalised — no spaces, upper case — the way `lib/swiss-qr.ts` reads it |

### `City`
The postal-code ↔ locality lookup that feeds the address fields' proposals.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `country` | String | Default `"CH"` |
| `postalCode` | String | |
| `name` | String | |

Unique on `(country, postalCode, name)`, indexed on `(country, postalCode)` and `(country, name)` —
the two directions the fields query it in.

**Cities are proposals, never constraints.** An address keeps whatever locality was typed, so a
foreign or brand-new one is still writable. Two things follow:

- The Swiss list (geonames.org, CC BY 4.0 — ~4,300 pairs, distribution-district suffixes like
  "Lausanne 10" folded into the locality) ships as a **data migration**, not as seed data.
  `prisma migrate deploy` is the only step the deploy pipeline runs on its own; `npm run db:seed` is
  a first-install command, so anything left to it would never reach a running box.
- Every pair a user actually saves is written back by `rememberCity()` (`lib/city-book.ts`), so the
  second person to write to a foreign supplier gets the proposal the first one had to type out.

---

### `StockPlace`
A place stock is held in — a cellar, a container, a van. Global: a shelf does not empty when an
edition closes.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `name` | String | Unique |

`User.selectedStockPlaceId` points here (`SetNull`) — which stock a user works in is a preference on
the user, exactly like `selectedEditionId`. `PosSession.stockPlaceId` points here too (`SetNull`):
a point-of-sale session may sell out of a place, and deleting the place must not take a night's
sales with it.

### `StockUnit`
The unit an item is measured in. A table rather than an enum, so an admin adds one without shipping
a migration; the seven starting values (`pce`, `l`, `ml`, `kg`, `g`, `m`, `m2`) are inserted by the
migration that creates the table, for the same reason the Swiss city list is
(see [`City`](#city)). `StockElement.unitId` is `Restrict`: a unit in use cannot vanish under the
items measured in it.

### `StockUnitConversion`
"One `from` is `factor` `to`" — the table the item dialogs offer a unit swap from.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `fromUnitId` | String | FK → StockUnit, `Cascade` |
| `toUnitId` | String | FK → StockUnit, `Cascade` |
| `factor` | Decimal(18,9) | How many `to` one `from` is: one ml is `0.001` l |

Unique on `(fromUnitId, toUnitId)`, and one row is one **direction** — ml → l and l → ml are two
rows, so an admin keeps only the direction the shelves use. `Cascade` both ways: a conversion whose
unit is gone has nothing left to describe.

Nothing here converts stored data. A factor fills in a form field before it is saved, so correcting
one never moves stock, and items saved earlier keep the numbers they were saved with.

### `StockElement`
The catalogue entry — what *can* be stocked or sold, not the stock itself. Managed at `/articles`
("article" is the UI word for it); the model keeps its name here and in every relation.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `name` | String | |
| `brand` | String? | |
| `barcode` | String? | Unique. The EAN/GTIN printed on the packaging, digits only — what the scanner looks an article up by |
| `unitId` | String | FK → StockUnit, `Restrict` |
| `unitQty` | Decimal(12,3) | The size of **one piece**: a 1.5 l bottle is unit `l`, unitQty `1.5` |
| `expireable` | Boolean | Whether a piece carries an expiry date. False hides the field entirely |
| `tracksStock` | Boolean | Default `true`. Whether pieces are counted on a shelf. `false` = sold but never stocked (a poured glass, not the barrel): hidden from every stock screen and the "add stock" picker, still available to a POS template. Turning it off is refused while any `StockItem` references it |
| `posCells` | `PosTemplateCell[]` | Tiles on POS templates that sell this article |
| `posSaleLines` | `PosSaleLine[]` | Lines of recorded POS sales that pointed at this article (`SetNull` — the line snapshots its own label and price) |

Deleting one is refused while any `StockItem` **or `PosTemplateCell`** references it (`Restrict`),
and takes its movements with it when it is allowed (`Cascade`) — a log of an item that no longer
exists has nothing left to name it by.

### `StockItem`
One element, in one place, at one expiry date, counted in **pieces**.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `stockPlaceId` | String | FK → StockPlace, `Cascade` |
| `elementId` | String | FK → StockElement, `Restrict` |
| `quantity` | Int | Pieces. The total is `quantity × element.unitQty`. **May be negative**: a POS sale of pieces the shelf did not have writes the shortfall onto the undated row rather than refusing, so a count below zero is the record of a miscount or an unfiled delivery |
| `expireDate` | Date? | NULL when the element does not expire, or the date is unknown |

Unique on `(stockPlaceId, elementId, expireDate)`: two rows of the same item in the same place exist
precisely when their expiry dates differ. Postgres counts two NULLs as different values, so the
undated case is merged in the action (`addToPlace()`), not by the index.

`expireDate` is editable on a row that already exists (`setStockItemQuantityAction()` saves it
alongside the recount). Re-dating a row onto a date the place already holds for that item would
break the unique index, so the action merges instead: everything leaves the corrected row, lands on
the row that was already there — both legs logged — and the empty row is deleted.

### `StockMovement`
Every quantity change, in the order it happened.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `stockPlaceId` | String | FK → StockPlace, `Cascade` |
| `elementId` | String | FK → StockElement, `Cascade` |
| `stockItemId` | String? | FK → StockItem, **`SetNull`** |
| `expireDate` | Date? | The dated shelf this was against, kept after the row is gone |
| `delta` | Int | A magnitude, never signed |
| `isIn` | Boolean | Which way it went |
| `createdById` | String? | FK → User, `SetNull` |

`delta` + `isIn` rather than a signed number, so a movement reads the same after the row it changed
is deleted — which is the point of `stockItemId` being `SetNull`. The place is the one thing it
cannot outlive: deleting a `StockPlace` cascades its movements, because there is no place left for
them to describe (and a place can only be deleted once its contents have been moved out).

---

### `CashRegister`
One till, opened on one `CASH` [`MoneyAccount`](#moneyaccount) for one stretch of work, from
`/cash`. It holds two count sheets and no amount of its own. Counting is not booking: closing a
register writes nothing to the journal. An admin books it later — three [`JournalEntry`](#journalentry)
rows from the two counts and what the point of sale sold.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `editionId` | String | FK → Edition, `Cascade` |
| `moneyAccountId` | String | FK → MoneyAccount, **`Restrict`** — must be a `CASH` account |
| `name` | String | Not unique — two "Bar 1" tills are two registers |
| `openedById` | String? | FK → User, `SetNull` |
| `openedAt` | DateTime | Defaults to now |
| `closedById` | String? | FK → User, `SetNull` |
| `closedAt` | DateTime? | Null while the register is open; set once, never re-set |
| `journaledAt` | DateTime? | When the three closing entries were written. Null = counted but not yet booked; a register is booked exactly once |
| `journaledById` | String? | FK → User, `SetNull` — who pressed **Book to the journal** |

Opening and closing require `canManageMoneyAccounts` (admin or the accounting department) and a
writable edition. A register can only be closed once, and **not** while an `OPEN` or `PAUSED`
[`PosSession`](#possession) is still on it (`posSessions` back-relation, FK `Restrict`).

**Booking** is **admin-only** and needs a writable edition: it refuses a second press
(`journaledAt` already set), and refuses while any session on the register is not `CLOSED`. It
writes three entries on `moneyAccountId` (`journalEntries` back-relation), each tagged with
`cashRegisterId`, and sets `journaledAt` / `journaledById`. The net effect on the cash account is
exactly `counted − float`.

---

### `CashCount`
How many of one denomination were counted, at one end of a register's life.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `registerId` | String | FK → CashRegister, `Cascade` |
| `kind` | `CashCountKind` | `OPENING` \| `CLOSING` |
| `denomination` | Int | Rappen — `5` for a 5-centime coin, `20000` for a 200 note |
| `quantity` | Int | Always > 0; a denomination counted zero is simply not stored |

Unique on `(registerId, kind, denomination)`. The twelve Swiss denominations and the
rappen/franc conversion live in [`app/lib/cash.ts`](./file-structure.md).

---

### `PosTemplate`
A saved till layout: which articles a bar sells, at what price, and in what **order**. Per
edition, managed at `/pos/templates`, admin-only. Holds only its cells — nothing points at a
template yet (selling is a later part of the POS chain).

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `editionId` | String | FK → Edition, `Cascade` |
| `name` | String | |
| `pages` | `PosTemplatePage[]` | Always at least one — created with the template |
| `cells` | `PosTemplateCell[]` | |

Unique on `(editionId, name)` — one template name per edition, caught in the action before the
index can throw.

### `PosTemplatePage`
A named page of a template — "Beers", "Softs", "Deposits" — drawn as one tab on the till and one
accordion in the editor. `position` is the tab order, dense and 0-based: a new page goes last, and
`reorderPosTemplatePagesAction` rewrites the whole order (parked above `1000000` first, like the
tiles). A page is removed only while it holds no tile,
and never the last one. A page longer than the device's grid still overflows onto further screens
of that page (`tillScreens()` in `app/lib/pos-layout.ts`).

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `templateId` | String | FK → PosTemplate, `Cascade` |
| `position` | Int | Dense 0-based tab order |
| `title` | String? | Null draws as "Page n" |
| `cells` | `PosTemplateCell[]` | |

Unique on `(templateId, position)`. The migration that introduced pages gave every existing
template one untitled page holding all its tiles, in the order they had.

### `PosTemplateCell`
One tile of a page's stack. `position` is a **dense 0-based index into its page's order** and stays
dense: adding appends to a page, removing closes the gap, and a reorder rewrites the whole layout —
which page every tile is on, and where. Where a long page overflows onto a second screen is decided
when the till draws it, from the column count that device sells at (`app/lib/pos-layout.ts`).

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `templateId` | String | FK → PosTemplate, `Cascade` — kept beside `pageId` so a template-wide renumber is one `updateMany` |
| `pageId` | String | FK → PosTemplatePage, `Cascade` (a page is only deleted empty) |
| `position` | Int | Dense 0-based order index within the page — no holes |
| `kind` | `PosCellKind` | `ARTICLE` (default) or `SPACER` — blank space that holds a slot so what follows starts on the next row or page |
| `elementId` | String? | FK → StockElement, **`Restrict`** — an article a template sells cannot be deleted under it. Null on a `SPACER` |
| `label` | String | Snapshot of the article's name when the tile was made, then free text. Renaming the article does not rewrite it. `""` on a `SPACER` |
| `price` | Decimal(10,2) | On the cell, never on the article. **Negative is legal** — a deposit handed back. `0` on a `SPACER` |

Unique on `(pageId, position)` — one tile per place in a page's order. It is a plain, non-deferrable
index, so PostgreSQL checks it row by row inside an `UPDATE`: every renumbering (the reorder action,
the remove action, a tile edited onto another page, and the migration that made positions dense)
**parks the whole template above `1000000` first**, then writes the final page and position of each
tile into free space. Shifting in place would collide
with the rows that had not moved yet.

Prisma's `Restrict` on `elementId` is backed by an explicit count check in `deleteArticleAction`, so
the user gets a sentence rather than a raw constraint error.

---

### `PosSession`
One stretch of selling at `/pos`: one template, a fixed set of accepted payment methods, and — only
when `CASH` is one of them — one open `CashRegister`. Several sessions run at once and several
phones share one (`User.selectedPosSessionId` points here). **Any signed-in user** may open, join,
pause, resume, close and sell; every write goes through `resolveWritableEditionId()`.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `editionId` | String | FK → Edition, `Cascade` |
| `templateId` | String | FK → PosTemplate, **`Restrict`** — a template a session has used cannot be deleted |
| `cashRegisterId` | String? | FK → CashRegister, **`Restrict`**. Set exactly when `CASH` is accepted, and at most one |
| `stockPlaceId` | String? | FK → StockPlace, **`SetNull`**. Optional and fixed at open. While set, every tracked line sold writes an Out of this place (oldest expiry first, never refused; a shortfall takes the undated row below zero). Null → the session moves no stock |
| `name` | String | Not unique |
| `status` | `PosSessionStatus` | `OPEN` \| `PAUSED` \| `CLOSED`. Default `OPEN`. `CLOSED` is terminal |
| `openedById` | String? | FK → User, `SetNull` |
| `openedAt` | DateTime | Defaults to now |
| `closedAt` | DateTime? | Set on close. **Closing writes nothing to the journal** — the takings are read when the register is closed |
| `methods` | `PosSessionPayment[]` | The accepted payment methods, fixed at open |
| `sales` | `PosSale[]` | Every transaction rung up |
| `usersSelecting` | `User[]` | Phones currently in this session; closing clears all of them |

Indexes: `(editionId, status)`, `(cashRegisterId)`, `(stockPlaceId)`.

### `PosSessionPayment`
One accepted payment method on a session. Unique on `(sessionId, method)`.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `sessionId` | String | FK → PosSession, `Cascade` |
| `method` | `PosPaymentMethod` | `CASH` \| `TWINT` \| `BANK` |

### `PosSale`
One completed transaction, written as it happens. `total` is what was charged and **may be negative
or zero** — an all-refund sale is money leaving the drawer. The server recomputes `total` in integer
rappen from the lines; the client's arithmetic is never trusted.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `sessionId` | String | FK → PosSession, `Cascade` |
| `soldById` | String? | FK → User, `SetNull` |
| `soldAt` | DateTime | Defaults to now |
| `method` | `PosPaymentMethod` | One the session accepts |
| `total` | Decimal(10,2) | Charged amount; negative/zero allowed |
| `cashGiven` | Decimal(10,2)? | Cash only — what the customer put down (`0` on an all-refund sale). Null otherwise |
| `changeDue` | Decimal(10,2)? | Cash only — what the app said to hand back. Null otherwise |

Index: `(sessionId, soldAt)`.

### `PosSaleLine`
One line of a sale. Label and unit price are **snapshotted**, so history still reads after the
template is re-priced. `elementId` is null for a custom sale.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `saleId` | String | FK → PosSale, `Cascade` |
| `elementId` | String? | FK → StockElement, **`SetNull`** — the line stands on its own snapshot |
| `label` | String | Snapshot at sale time |
| `unitPrice` | Decimal(10,2) | Snapshot; negative allowed |
| `quantity` | Int | Positive integer |

Indexes: `(saleId)`, `(elementId)`.

### `PosSaleChange`
The coins and notes the app told the seller to hand back on a cash sale, one row per denomination —
greedy over the twelve Swiss denominations (`makeChange()` in `app/lib/cash.ts`). Recorded because
"what did we say to give?" is a question a short till has to be able to ask. Unique on
`(saleId, denomination)`.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | |
| `saleId` | String | FK → PosSale, `Cascade` |
| `denomination` | Int | Rappen |
| `quantity` | Int | > 0 |

---

## Key Patterns

### Edition-scoping
Every transactional model has an `editionId` FK with `onDelete: Cascade`. When an Edition is deleted, all its data is removed.

Reads and writes alike scope to the **signed-in user's** edition, resolved through
`app/lib/edition-context.ts`:

- `resolveEditionIdOrNull()` — nullable, for pages, which render a "pick an edition" state rather than throwing.
- `resolveEditionId()` — throws, for write paths, where "no edition" is an error to report back to the form.
- `resolveEdition()` — the edition record itself, for headers and the sidebar picker.
- `ensureUserEdition(userId)` — the only writer of the seed.

`User.selectedEditionId` is the one exception to the Cascade rule: it is `SetNull`, because deleting
an edition must not delete the users who were looking at it.

### Cascade vs Restrict
- Edition delete cascades to all its records.
- Department delete cascades to its BudgetDepartment join rows (not the budgets themselves). It is
  refused only while people, expense reports, invitations or password entries point at it — never
  because of a budget.
- Edition delete cascades to its Budget records, those to their BudgetLine records, and each
  journal entry's `budgetId` is set null on the way (SetNull, so the cascade cannot deadlock).
- StockPlace delete cascades to its items and movements, and sets `PosSession.stockPlaceId` null on
  any session that sold out of it (the sales themselves stay); StockElement delete is *refused*
  while it is stocked anywhere.

### Decimal precision
Monetary amounts use `Prisma.Decimal` / PostgreSQL `DECIMAL` to avoid floating-point rounding. The helper `decimalToNumber()` in `lib/utils.ts` converts for display.
