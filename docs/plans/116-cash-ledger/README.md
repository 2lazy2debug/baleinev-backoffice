# 116 — Cash ledger

The cash vault (the `CASH` `MoneyAccount`) balance is wrong whenever a register is open: the float
left physically but the ledger doesn't know. This plan makes the vault true at all times and shows
the money in open registers as virtual balances.

All paths are relative to `app/` (where `package.json` lives) unless they start with `docs/` or
`deploy/`. Quote them in zsh: `(app)` is a glob.

## Target

- The vault balance is true at all times.
- `/cash` shows every open register's expected balance from the POS.
- Cash moves between vault and register in both directions during a register's life.
- Checkpoints are recorded counts.
- The dashboard shows each open register as a dashed virtual balance.
- Closing a register leaves nothing to book.

Out of scope: till and POS UI, per-denomination drawer stock, Twint and bank takings, live push,
rewriting registers already booked, journal column filters for empty / 0 values (user request 2026-11-29,
separate work).

## Situation

Live production data; no ledger loss is acceptable. The deploy pipeline takes a snapshot before each
tag and keeps 3 (`BACKUP_KEEP` in `deploy/self-update.sh`, confirmed).

## Steps

| # | Step | Deploy | Depends on |
|---|---|---|---|
| 0 | [Oracle](00-oracle.md) — read-only ledger check script | `no-deploy` | — |
| 1 | [Live status](01-live-status.md) — expected balance of open registers on `/cash` | `non-breaking` | 0 |
| 2 | [Immediate ledger](02-immediate-ledger.md) — vault lines at open and close | `requires-migration` | 0, 1 |
| 3 | [Dashboard](03-dashboard.md) — dashed card per open register | `non-breaking` | 2 |
| 4 | [Cash moves](04-cash-moves.md) — top-up, take-out, swap | `requires-migration` | 2 |
| 5 | [Checkpoints](05-checkpoints.md) — recorded counts, re-based balance | `requires-migration` | 2, 4 |

## Models

| Step | Design | Execute |
|---|---|---|
| 0 | sonnet | sonnet |
| 1 | sonnet | sonnet |
| 2 | opus high | opus high |
| 3 | sonnet | sonnet |
| 4 | opus | sonnet |
| 5 | opus | sonnet |

## Principles

- Additive migrations only.
- Roll forward after step 2: old code would book floats twice. Deploy step 2 with no register open.
- **Event hold**: while the event running on 2026-11-29 lasts, no step that migrates (2, 4, 5) is executed, committed or tagged. Design sessions are fine. The user lifts the hold, once the event's sessions and register are closed. Executing early is not safe even untagged: a hotfix tag from `main` would ship the code without its migration.
- A non-breaking tag never restores the snapshot, but it builds on the shared box and restarts the app: tag steps 0, 1 and 3 outside shifts.
- Integer rappen; one function per figure, shared by screen and action.
- Oracle: `scripts/check-cash-ledger` (step 0) plus the checks in `CLAUDE.md`.
- Rehearse migrations on a restored production snapshot, never on dev data alone.
- Machine limits from `docs/production.md` (2 vCPU, 4 GB RAM, box shared with LeadDesk).
- An execute session that finds the design doesn't hold stops and reports.

## Decisions

| ID | Decision | Reason |
|---|---|---|
| D1 | Registers are not money accounts | Short-lived; they would pollute carry-over and account lists |
| D2 | Each vault movement writes its journal line in the same transaction | A late line makes the balance false |
| D3 | Transfer lines have the budget `SANS EFFET`, the cost centre `INTERNE` (D19) and counterparty `SELF_COUNTERPARTY` (`lib/edition-summary.ts`) — the app's own-account transfer convention. They cannot be edited (label excepted, D14) or deleted; mistakes are fixed by an opposite move | Follow the existing convention |
| D4 | At close, R = negated sum of posted transfer lines. Write R as a transfer, cash sales S as takings with the budget, cumulative gap as a correction with the budget. R + S − gap = counted. R can be negative | Closes the register with no pending step |
| D5 | The same formula closes a register opened before step 2 (no posted float, R = 0). Registers closed but not booked before step 2 keep a Book action using it, with budget picked then | No rewriting of old registers |
| D6 | Budget required and cost centre optional at opening. Cash managers (`canManageMoneyAccounts`) close and book: no pending step | |
| D7 | A checkpoint is recorded in place (sheet, expected, gap, person, time), writes no journal line and re-bases the expected balance | The vault has not moved |
| D8 | A checkpoint is refused while a session on the register is OPEN; PAUSED is allowed | |
| D9 | Cash moves have an In and an Out denomination sheet: a coin swap is one move. One line for the net, none if zero. A net take-out above the expected balance is refused with a hint to checkpoint first | |
| D10 | Expected is visible on `/cash` and hidden in count dialogs until submitted | |
| D11 | Sale, move, checkpoint and close lock the register row and re-check status inside the transaction | Today the sale checks status before its transaction |
| D12 | The bank import never deletes entries with a `cashRegisterId`. Carry-over refuses while the source edition has an open register. Both ship in step 2 | |

Added in the 2026-11-29 review:

| ID | Decision | Settles |
|---|---|---|
| D13 | `JournalEntry` gets a nullable marker column saying what a register line is (transfer, takings, correction); null on every other entry. R sums the lines marked transfer | C4, Q2.1 |
| D14 | On a transfer line every field is locked but the label, in the single, inline and bulk edit paths | C5, Q2.6 |
| D15 | Closing an edition is refused while one of its registers is open | C9, Q2.3 |
| D16 | Deleting a budget or cost centre attached to an open register is refused by a check in the delete action (no FK change) | C13, Q2.5 |
| D17 | A money account's type cannot change while it has registers | C8, Q2.7 |
| D18 | Migrating steps wait for the end of the event (principle "Event hold") | C2, Q2.4 |
| D19 | Transfer lines carry `SANS EFFET` / `INTERNE`, found by name in the register's edition; takings and corrections keep the budget picked at opening. Opening a register is refused with a message naming what is missing. The close line R reuses the float line's budget and cost centre, and D16 protects both while the register is open. Consequence accepted: an open float shows as spending in `SANS EFFET` until close | Q2.2a, Q2.2c |
| D20 | The unassigned query in `lib/edition-summary.ts > loadEditionSummary` counts entries with a null counterparty. Already booked register lines reappear, so the cost-centre split rises once | C10, Q2.2b |
| D21 | While the source edition has an open register, `refreshCarryOver` does not rewrite opening entries; the bank import spares register lines whose author was deleted; `import-workbook --force` refuses an edition with register lines | C7, Q2.8 |

## Invariants (oracle)

- Transfer lines of a register closed under the new flow sum to zero.
- Its takings equal its CASH sales.
- Its net ledger effect equals counted + take-outs − float − top-ups.
- Registers booked before step 2, and unrelated account balances, are unchanged by a migration.

## Evidence (mapping pass, 2026-11-29; whole plan)

| On | Finding |
|---|---|
| D1 | `lib/edition-carry-over.ts > carryOverEdition` copies every `MoneyAccount` — registers as accounts would carry over |
| D2 | The existing booking (`app/(app)/cash/actions.ts > journalCashRegisterAction`) already allocates sequence numbers under `pg_advisory_xact_lock(hashtext(editionId))` in one transaction |
| D3 | `scripts/import-bank-statement.ts > planEntries` writes both legs of a transfer with counterparty `BLV`; `lib/edition-summary.ts > loadEditionSummary` drops `BLV` from the unassigned splits |
| D4 | R = F − T and expected = F + S − T give R + S − gap = counted; net ledger effect = counted + take-outs − float − top-ups. Arithmetic checks out |
| D7 | `PosSale.soldAt` is `@default(now())`, not commit order. Re-base from stored checkpoint gaps, not by comparing `soldAt` to the checkpoint time |
| D8 | `app/(app)/cash/actions.ts > closeCashRegisterAction` refuses both OPEN and PAUSED |
| D10 | No count dialog shows expected today; `/cash` shows none for open registers. The closed-unbooked figures are sent to every cash manager in the page payload but rendered for admins only |
| D11 | Confirmed: `app/(app)/pos/session-actions.ts > recordPosSaleAction` reads status before `$transaction`; it never reads the register's `closedAt` |
| D12 | Confirmed: `scripts/import-bank-statement.ts > main` deletes by account and by null budget/cost centre/`enteredById` only, ignoring `cashRegisterId`. `lib/edition-carry-over.ts` has no register check |
| Vault balance | Opening balance plus all entries of the account, in every reader; no filter excludes register lines |
| Snapshot | `deploy/self-update.sh > make_backup`; `BACKUP_KEEP` defaults to 3; `restore_backup` runs only when the tag migrated |
| Dashboard | `/` is redirected away for DEPARTMENT users (`proxy.ts`), so only admins see it |
| Oracle target | Dev DB has 702 non-opening entries, 3 with null counterparty, all register lines |

## Corrections (the code contradicts or exceeds the plan; settled by D13–D21 where named there)

- C1 `how-to-plans.md` names `npm run pilot`, `CLAUDE.md > Pilot` and `plans/closed`. None exist in this repo: no `pilot` script, no Pilot section in `CLAUDE.md`, no `docs/plans/closed`. Closed plans live in `docs/plans/done/`. `.claude/commands/execute.md` also calls `npm run pilot -- verify create`.
- C2 A `requires-migration` deploy that fails restores the pre-deploy snapshot, dropping sales and ledger lines written during the build window (the old app keeps serving until the restart). The "no register open" principle covers step 2 only; steps 4 and 5 migrate too.
- C3 D4's identity R + S − gap = counted fails for a D5 register: with R = 0 it gives counted − float. Net ledger effect is still right. The identity needs "counted minus any float never posted".
- C4 `JournalEntry` has no field that marks a transfer line. D4 needs one: "posted transfer lines" today means cashRegisterId set, no budget, counterparty `BLV`, which an edit can break (C5).
- C5 D3: `updateJournalEntryAction` and the inline row both require a budget, so a transfer line cannot be edited through them; the guard must refuse budget changes explicitly. Counterparty and cost centre are still editable on register entries. `bulkUpdateJournalEntriesAction` accepts a blank budget. The journal UI shows no register lock at all.
- C6 D11 misses: `openPosSessionAction` (checks the register is open before its transaction), `setPosSessionStatusAction` (a resume can slip between a checkpoint's D8 check and its write), `deletePosSessionAction` (checks the sale count before its delete, so a concurrent sale is cascade-deleted). A session without CASH has no register to lock.
- C7 D12: the bank import also runs `refreshCarryOver`, which rewrites the next edition's opening entries from current balances and bypasses the carry-over guard. Deleting a user sets `enteredById` null, so a transfer line can match the import's null triple. `scripts/import-workbook.ts` with `--force` deletes every entry of an edition and upserts by sequence number.
- C8 `updateMoneyAccountAction` can change a `CASH` account's type with registers on it, after which the bank import could delete its entries.
- C9 `closeEditionAction` and `deleteEditionAction` check no register. A closed edition blocks closing the register (`resolveWritableEditionId`).
- C10 The unassigned filter `counterparty: { not: "BLV" }` drops null counterparties: 702 entries, 699 returned, on the dev DB. Register takings and corrections carry no counterparty, so those without a cost centre vanish from the cost-centre split and the export. Today's booked lines already do.
- C11 `CashCount` is unique on `(registerId, kind, denomination)`: it cannot hold several checkpoint or In/Out sheets per register. Steps 4 and 5 need new tables.
- C12 The vault balance is summed separately in `lib/edition-summary.ts`, `lib/edition-carry-over.ts`, the money-accounts page, the journal page and `scripts/import-bank-statement.ts`. "One function per figure" does not hold for it today.
- C13 `deleteBudgetAction` and `deleteCostCenterAction` count entries, not registers, so the budget or cost centre of an open register (D6) can be deleted.
- C14 The three-line booking guard (`assertBudgetInEdition`, `journaledAt`, live session) runs before its transaction; a double press is not stopped inside it.
- C15 Docs: `docs/business-processes.md` §3, §8, §12 and `docs/auth.md` describe admin-only booking; D6 changes them.

## Current state

Not started. Gate baseline: run step 0's oracle on a restored production snapshot before step 1.

## Verification kit

- Checks from `app/`: `npm run build`, `npm run lint`, `npm run check:design`, `npm run check:i18n`, `npm test`.
- Oracle: `scripts/check-cash-ledger` (step 0).
- Migration rehearsal: restore the newest `backups/pre-*.zip` into a scratch database, run the migration there, then `prisma migrate diff --exit-code` (see `docs/production.md` > Failure modes).
- Dev DB: `SEED_DEV_FIXTURES=1 npm run db:seed` (no cash or POS fixture exists).

## Deferred

None yet.
