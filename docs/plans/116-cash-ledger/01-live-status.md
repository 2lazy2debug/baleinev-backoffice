# Step 1 — Live status

`non-breaking`. `/cash` shows the expected balance of every open register. No schema change.

## Scope

- Expected = float + CASH sales of the register's sessions (moves and checkpoints come in steps 4 and 5).
- One function gives the figure, shared by the screen and the actions: extend or reuse `registerFigures`, no second implementation.
- Hidden in the open, close and count dialogs (D10).

Out of scope: any change to when the ledger is written; live push; the dashboard (step 3).

## Open questions

- Q1.1 Show expected to every cash manager, or admins only? The page already shows counts and float to every cash manager.

## Gates

- Expected on `/cash` equals the figure in the close preview for the same register (one function, checked by a test).
- No open register shows a figure in any count dialog.

## Manual pass

- `/cash` with one open register: expected equals float plus its CASH sales, after a sale and after a negative sale.
- `/cash` with two open registers: each row shows its own figure.
- Close dialog: no expected figure before submitting.

## Code map

- `lib/cash-register.ts > registerFigures` — computes float, cashTaken, expected, actual, gap, sessionCount
- `lib/cash-register.ts > plannedEntries` — unchanged
- `app/(app)/cash/page.tsx > CashPage` — loads registers; `booking` figures for closed and unbooked only
- `app/(app)/cash/client.tsx > CashRegistersClient`, `Sheet`, types `CashRegisterRow`, `CountRow` — table and cardlets
- `app/(app)/cash/close-register-modal.tsx > CloseRegisterModal`, `open-register-modal.tsx > OpenRegisterModal`, `denomination-counter.tsx > DenominationCounter` — count dialogs (D10 hides)
- `app/(app)/cash/journal-register-modal.tsx > JournalRegisterModal` — shows expected today, admin only
- `app/(app)/pos/session-actions.ts > recordPosSaleAction` — the sale action; revalidates `/pos`, `/stock`, `/stock/history`, not `/cash`
- `lib/cash.ts > toRappen`, `fromRappen`, `countTotal`
- `lib/i18n-dictionaries.ts > dictionaries.en.cash`, `dictionaries.fr.cash` (check `npm run check:i18n`)
- Tests: `lib/cash-register.test.ts`, `app/(app)/cash/page.test.ts`, `app/(app)/cash/actions.test.ts`
- `components/ui/`: `Badge`, `Table`, `Cardlet*`, `Panel`

## Evidence

- `registerFigures` is not called for open registers today; it already returns `expected` for them.
- The sale does not revalidate `/cash`: an open `/cash` tab shows the figure from its last load.
- D10 holds today: no count dialog shows expected.

## Corrections

- `app/(app)/cash/page.tsx` sends the closed-register figures to every cash manager, not only admins; keep or narrow (Q1.1).

## Design

(to be written by `/design plan 116 step 1`)
