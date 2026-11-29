# Step 5 — Checkpoints

`requires-migration`. On hold until the user lifts it (README, Event hold). Record, re-base, history, cumulative gap at close.

## Scope

- A checkpoint records a count on the register: sheet, expected, gap, person, time (D7). No journal line.
- Expected is re-based by the checkpoint.
- Refused while a session on the register is OPEN; PAUSED allowed (D8).
- Cumulative gap at close = sum of checkpoint gaps plus the last one; D4 unchanged.
- History on the register.

Out of scope: any ledger line for a checkpoint.

## Open questions

- Q5.1 C6: a session can resume (PAUSED to OPEN) between the D8 check and the write. Lock the register row in `setPosSessionStatusAction` too?
- Q5.2 Is the cumulative gap shown on `/cash` while open, or only at close (D10 hides expected in count dialogs, so showing the gap right after a checkpoint reveals it)?

## Gates

- Expected after a checkpoint equals counted, then rises only with later sales and moves.
- Cumulative gap at close equals expected without any checkpoint minus counted.

## Manual pass

- Pause a session, checkpoint, resume, sell, close: correction equals the cumulative gap.
- Checkpoint with a session OPEN: refused. With none running: accepted.
- Checkpoint dialog: no expected before submitting.

## Code map

- New table for checkpoints and their sheets (C11): `prisma/schema.prisma > CashRegister`, `CashCount`, enum `CashCountKind`
- `lib/cash-register.ts > registerFigures` — extend: expected minus the sum of checkpoint gaps
- `lib/cash.ts > countTotal`, `toRappen`
- `app/(app)/cash/actions.ts > closeCashRegisterAction`, `requireCashManager`, `parseCounts`
- `app/(app)/cash/client.tsx > CashRegistersClient`, `Sheet`; `close-register-modal.tsx`, `denomination-counter.tsx`
- `app/(app)/pos/session-actions.ts > setPosSessionStatusAction`, `recordPosSaleAction` — status and lock checks
- `lib/i18n-dictionaries.ts > dictionaries.*.cash`
- Tests: `lib/cash-register.test.ts`, `app/(app)/cash/actions.test.ts`, `app/(app)/pos/session-actions.test.ts`
- Docs: `docs/business-processes.md` §12

## Evidence

- `closeCashRegisterAction` refuses OPEN and PAUSED today; D8 only refuses OPEN for a checkpoint.
- `PosSale.soldAt` has no commit-order guarantee: re-base from stored gaps, never by comparing times (README).

## Corrections

- C6 applies: the resume race.

## Design

(to be written by `/design plan 116 step 5`)
