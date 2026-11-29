# Step 2 — Immediate ledger

`requires-migration`. Deploy with no register open. On hold until the user lifts it (README, Event hold).

## Scope

- Float line at open, in the same transaction as the open (D2).
- R, takings and correction at close, in the same transaction as the close (D4).
- Budget required and cost centre optional at opening (D6).
- Entry locks: transfer lines cannot be given a budget, re-priced or deleted (D3); existing register locks kept.
- D5: registers opened before this step close with R = 0; closed but not booked ones keep a Book action, budget picked then.
- D11 for existing flows: sale, close (and any register-closing path) lock the register row and re-check inside the transaction.
- D13 marker column, D14 locks, D15 edition close, D16 budget and cost-centre delete, D17 account type, D19 `SANS EFFET` / `INTERNE`.
- D12: the bank import never deletes entries with a `cashRegisterId`; carry-over refuses while the source edition has an open register.

Out of scope: moves (step 4), checkpoints (step 5), dashboard (step 3), till UI.

## Open questions

- Q2.2a D19: which lines carry `SANS EFFET` / `INTERNE`? Recommended: transfers only; takings and corrections keep the budget picked at opening (takings in `SANS EFFET` would remove the event's revenue from its budget). An open float then shows as spending in `SANS EFFET` until close.
- Q2.2b C10: takings and corrections without a cost centre vanish from the cost-centre split. Recommended: fix the filter so null counterparties count (already booked lines reappear, so the split rises once). Alternative: require a cost centre at opening.
- Q2.2c D19: both are found by name, unique per edition but editable and deletable, and carry-over skips a budget with no budget line, so `SANS EFFET` may be missing in a new edition. Recommended: refuse to open a register, with a message naming what is missing. Confirm both exist on the restored production snapshot.
- Q2.8 C7: stop `refreshCarryOver` from rewriting opening entries while the source edition has an open register; protect register lines whose author was deleted; refuse `import-workbook --force` on an edition with register lines. Recommended: all three.

## Gates

- Before executing: the user has lifted the event hold; every session and register of the event is closed.
- Oracle clean on a restored production snapshot before and after the migration; unrelated balances unchanged.
- Transfer lines of a closed register sum to zero; its takings equal its CASH sales; its net ledger effect equals counted + take-outs − float − top-ups (float and top-ups only, in this step).
- Two close requests for one register: one succeeds, the other is refused, nothing doubled.

## Manual pass

- Open a register: vault balance drops by the float; the line is in the journal with no budget.
- Sell in cash, close with the exact count: R and takings written, no correction; vault back to its figure.
- Close short and over: correction line, budget of the register.
- Edit, re-price, delete a transfer line from the journal: refused.
- Open a register before this step (restored snapshot), close it after: R = 0, totals right.
- Run the bank import on an edition holding register lines: lines untouched.
- Create an edition from one with an open register: refused.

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
- `updateJournalEntryAction` requires a budget, so "cannot be given a budget" needs a refusal before `assertBudgetInEdition`, plus an opposite-move path.
- The bank import's rule "an entry without budget, cost centre and `enteredById` is a transfer leg" meets D3's lines when the author is deleted (`enteredById` SetNull).

## Design

(to be written by `/design plan 116 step 2`)
