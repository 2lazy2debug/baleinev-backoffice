# Step 3 — Dashboard

`non-breaking`. One dashed `Card` per open register on the dashboard.

## Scope

- One dashed card per open register with its virtual balance (the expected figure of step 1).
- Virtual balances stay out of the ledger totals and out of the controlling export.

Out of scope: any ledger change.

## Open questions

- Q3.1 Who sees the cards? `/` redirects DEPARTMENT users, so only admins see the dashboard. Show the figure there and on `/cash` only?

## Gates

- `EditionSummary` and the controlling export are byte-identical before and after for the same data.
- The card figure equals `/cash`'s expected for the same register.

## Manual pass

- Dashboard with one and two open registers: one dashed card each, right figure.
- Dashboard with none: no card, no empty band.
- Controlling export unchanged.

## Code map

- `app/(app)/page.tsx > DashboardPage` — cards per money account (`Card span="1/4"`), totals, donuts
- `components/ui/Card.tsx > Card` (`dashed`, `span`), `CardGrid`
- `lib/edition-summary.ts > EditionSummary`, `loadEditionSummary`, `summarizeEdition` — read by the dashboard and the export; virtual balances must not enter it
- `lib/controlling-workbook.ts > buildControllingWorkbook`; `app/api/journal/controlling-export/route.ts > GET`
- `lib/cash-register.ts > registerFigures` — expected per register
- `proxy.ts` — redirects DEPARTMENT from `/`
- `lib/i18n-dictionaries.ts > dictionaries.*.dashboard`
- Tests: none for `DashboardPage` or `loadEditionSummary`; `lib/controlling-workbook.test.ts > summarizeEdition`
- Docs: `docs/business-processes.md` §2 (dashboard donuts)

## Evidence

- The dashed `Card` exists and is used for empty states in several screens; a virtual balance uses the same style, so the label must say what it is.
- `EditionSummary` is shared by dashboard and export; a separate query keeps the figure out.

## Corrections

- None.

## Design

(to be written by `/design plan 116 step 3`)
