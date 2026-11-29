# Step 2 — Immediate ledger

`requires-migration`. Deploy with no register open. On hold until the user lifts it (README, Event hold).

## Scope

- Float line at open, in the same transaction as the open (D2).
- R, takings and correction at close, in the same transaction as the close (D4).
- Budget required and cost centre optional at opening (D6).
- Entry locks: transfer lines cannot be edited (label excepted) or deleted (D3, D14); existing register locks kept.
- D5: registers opened before this step close with R = 0; closed but not booked ones keep a Book action, budget picked then.
- D11 for existing flows: sale, close (and any register-closing path) lock the register row and re-check inside the transaction.
- D13 marker column, D14 locks, D15 edition close, D16 budget and cost-centre delete, D17 account type, D19 `SANS EFFET` / `INTERNE`, D20 unassigned query, D21 imports.
- D12: the bank import never deletes entries with a `cashRegisterId`; carry-over refuses while the source edition has an open register.

Out of scope: moves (step 4), checkpoints (step 5), dashboard (step 3), till UI.

## Open questions

None. Settled by D13–D21 (README).

## Gates

- `SANS EFFET` and `INTERNE` exist in the current edition on the restored production snapshot.
- Before executing: the user has lifted the event hold; every session and register of the event is closed.
- Oracle clean on a restored production snapshot before and after the migration; unrelated balances unchanged.
- Transfer lines of a closed register sum to zero; its takings equal its CASH sales; its net ledger effect equals counted + take-outs − float − top-ups (float and top-ups only, in this step).
- Two close requests for one register: one succeeds, the other is refused, nothing doubled.

## Manual pass

- Open a register: vault balance drops by the float; the line is in the journal with `SANS EFFET` / `INTERNE`.
- Sell in cash, close with the exact count: R and takings written, no correction; vault back to its figure.
- Close short and over: correction line, budget of the register.
- Edit, re-price, delete a transfer line from the journal: refused.
- Open a register before this step (restored snapshot), close it after: R = 0, totals right.
- Run the bank import on an edition holding register lines: lines untouched.
- Create an edition from one with an open register: refused.
- Open a register in an edition without `SANS EFFET` or `INTERNE`: refused, message names it.
- Takings without a cost centre appear in the unassigned cost-centre split.

## Code map

- `app/(app)/cash/actions.ts > openCashRegisterAction`, `closeCashRegisterAction`, `journalCashRegisterAction`, `requireCashManager`, `parseCounts`, `sheetTotal` — all writes of a register; booking guard, dates, labels, advisory lock
- `app/(app)/cash/page.tsx > CashPage`, `client.tsx > CashRegistersClient`, `open-register-modal.tsx > OpenRegisterModal`, `close-register-modal.tsx > CloseRegisterModal`, `journal-register-modal.tsx > JournalRegisterModal`, `denomination-counter.tsx > DenominationCounter` — open form gains budget and cost centre; budgets and cost centres are sent to admins only today (`editionBudgets`, `prisma.costCenter.findMany`)
- `lib/cash-register.ts > registerFigures`, `plannedEntries`, `PlannedEntryKind` — figures and the three planned entries; replaced or extended by R, S, gap
- `lib/cash.ts > fromRappen`, `toRappen`, `countTotal`, `CASH_DENOMINATIONS`
- `lib/edition-summary.ts > SELF_COUNTERPARTY`, `loadEditionSummary`, `summarizeEdition` — counterparty value; null counterparties dropped by `not` (C10)
- `lib/access.ts > canManageMoneyAccounts`, `requireMoneyAccountManager`, `requireAdmin`
- `lib/edition-context.ts > resolveWritableEditionId`, `requireWritableEdition`
- `lib/budgets.ts > assertBudgetInEdition`
- `app/(app)/journal/actions.ts > deleteJournalEntryAction`, `updateJournalEntryAction`, `bulkUpdateJournalEntriesAction`, `assertRegisterMoneyUnchanged`, `REGISTER_ENTRY_LOCKED`, `REGISTER_ENTRY_FIELDS_LOCKED`
- `app/(app)/journal/[journalEntryId]/edit-form.tsx`, `components/journal-table.tsx > JournalTable`, `isLocked`, `deleteDisabled` — UI shows no register lock
- `app/(app)/pos/session-actions.ts > recordPosSaleAction`, `sessionInEdition`, `openPosSessionAction`, `setPosSessionStatusAction`, `deletePosSessionAction` — checks before the transaction; `sessionInEdition` does not select `cashRegisterId`
- `scripts/import-bank-statement.ts > main`, `refreshCarryOver` — delete filter, opening rewrite
- `lib/edition-carry-over.ts > carryOverEdition`; `app/(app)/editions/actions.ts > createEditionAction`, `closeEditionAction`, `deleteEditionAction` — carry-over and its callers
- `app/(app)/budget/actions.ts > deleteBudgetAction`, `app/(app)/cost-centers/actions.ts > deleteCostCenterAction`, `app/(app)/money-accounts/actions.ts > updateMoneyAccountAction`, `deleteMoneyAccountAction`
- `prisma/schema.prisma > CashRegister`, `JournalEntry`, `Budget`, `CostCenter`; migrations `20260906210000_cash_registers`, `20260907090000_cash_register_journal` as the pattern
- `lib/i18n-dictionaries.ts > dictionaries.*.cash`, `.journal`, `.editions`
- Tests: `app/(app)/cash/actions.test.ts`, `app/(app)/journal/actions.test.ts`, `app/(app)/pos/session-actions.test.ts`, `lib/cash-register.test.ts`; no test covers `carryOverEdition`, `createEditionAction` or the import script
- Docs: `docs/business-processes.md` (3, 8, 12), `docs/auth.md`, `docs/database.md` (`CashRegister`, `JournalEntry`)

## Evidence

- D2, D11, D12 confirmed (README).
- D4 arithmetic and D5 evidence: see README. The old-app build window between migration and restart can open a register without a float line; D5 covers it (R = 0).
- The lock pattern today is one `pg_advisory_xact_lock` per edition; there is no `FOR UPDATE` anywhere. Deadlock order must be fixed: register row, then edition advisory lock.
- A session without CASH has `cashRegisterId` null: the sale has nothing to lock.
- D6: Book needs `requireAdmin` today; open and close need `canManageMoneyAccounts`. `/journal` is not reachable for DEPARTMENT users, so a non-admin cash manager closes without seeing the lines.

## Corrections

- README C2 to C10, C13 and C14 apply here.
- D5 in C3: state the close identity for registers with no posted float.
- `updateJournalEntryAction` requires a budget, so a transfer line now passes that check: D14's refusal must compare every field, in the single, inline and bulk paths.
- The bank import's rule "an entry without budget, cost centre and `enteredById` is a transfer leg" meets D3's lines when the author is deleted (`enteredById` SetNull).

## Design

(to be written by `/design plan 116 step 2`)
