# Step 0 — Oracle

`no-deploy`. Read-only script, snapshot and compare modes, non-zero exit on any difference.

## Scope

- `scripts/check-cash-ledger.ts`, run by `tsx`. Read-only: no write query.
- Snapshot mode writes a JSON of the ledger and cash state; compare mode reads it and exits non-zero on any difference.
- Checks the README invariants, as far as the database of the day supports them.

Out of scope: writing or fixing anything; any UI.

## Gates

- Runs clean on a restored production snapshot; numbers recorded in the Design as the baseline.
- Exit code 0 on no difference, non-zero on any difference, checked with a deliberate difference.

## Open questions

- Q0.1 Where are snapshot files kept? They hold ledger data and must stay out of git (`.gitignore` has no entry for them).
- Q0.2 Which difference is allowed across a deploy that a person made on purpose between snapshot and compare (new sales, new entries)? Compare only what the migration must not touch, or everything?

## Code map

- `scripts/import-bank-statement.ts > main`, `parseArgs` — pattern: `new PrismaClient()`, hand-written flag switch, exit 1 on error. No dry-run needed here
- `scripts/measure-journal-typing.mjs > main` — pattern for a guard that refuses `NODE_ENV=production`
- `lib/cash-register.ts > registerFigures` — float, cashTaken, expected, actual, gap of one register
- `lib/cash.ts > toRappen`, `countTotal` — rappen conversion and count sheets
- `lib/edition-summary.ts > summarizeEdition`, `SELF_COUNTERPARTY` — balances and transfer convention
- `lib/journal-grid.ts > buildRunningBalances` — per-entry running balance
- `prisma/schema.prisma > CashRegister`, `CashCount`, `JournalEntry`, `MoneyAccount`, `PosSession`, `PosSale`, enum `AccountType`, enum `PosPaymentMethod`
- `package.json > scripts` — no oracle script today; `tsx` and `prisma` are `dependencies`, so it can run on the server
- `vitest.config.ts`, `lib/cash-register.test.ts`, `app/(app)/cash/actions.test.ts` — test setup; fake `tx` and mocked `@/lib/db`
- `deploy/self-update.sh > make_backup`, `restore_backup` — how a snapshot is made and restored, for the rehearsal
- `.gitignore`

## Evidence

- No script with snapshot and compare modes exists; no read-only ledger script exists.
- `docs/soa/analyze-trace.py` and the `docs/soa/accounting-mess/*.mjs` scripts write or analyse ledger data but are one-offs, not a pattern to extend.

## Corrections

- C4 (transfer line has no marker): settled by D13: a marker column, added in step 2. Until then no transfer line exists, so the oracle has none to recognise.
- C7: `scripts/import-workbook.ts --force` and `measure-journal-typing.mjs` can delete entries; the oracle must never run them.

## Design

(to be written by `/design plan 116 step 0`)
