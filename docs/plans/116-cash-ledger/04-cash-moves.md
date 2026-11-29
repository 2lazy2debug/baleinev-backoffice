# Step 4 — Cash moves

`requires-migration`. On hold until the user lifts it (README, Event hold). Top-up, take-out and swap, with history on the register.

## Scope

- Moves between vault and register, both ways, with In and Out denomination sheets (D9): a coin swap is one move.
- One journal line for the net, none if zero; same transaction as the move (D2); transfer line per D3.
- A net take-out above the expected balance is refused with a hint to checkpoint first.
- Moves are refused after close (register lock, D11).
- History of moves on the register, in `/cash`.

Out of scope: checkpoints (step 5), any ledger line for a swap with zero net.

## Open questions

- Q4.1 C2: once the event hold is lifted, is a register open at deploy acceptable here?
- Q4.2 Who may move cash: cash managers only, as for open and close?
- Q4.3 Can a mistaken move be deleted, or only corrected by an opposite move (D3 says the latter for transfer lines)?

## Gates

- Oracle clean; invariants hold with take-outs and top-ups on a snapshot.
- Two concurrent moves on one register serialise; the second sees the updated expected.

## Manual pass

- Top up, take out, swap: vault and register figures move as expected; a swap leaves the vault unchanged.
- Take-out above expected: refused with the hint.
- Move on a closed register: refused.
- History rows on the register after three moves.

## Code map

- New table(s) for moves and their sheets: `prisma/schema.prisma > CashCount` is unique on `(registerId, kind, denomination)`, so it cannot hold repeated sheets (C11)
- `app/(app)/cash/actions.ts > parseCounts`, `sheetTotal`, `requireCashManager` — parsing and guard pattern
- `app/(app)/cash/client.tsx > CashRegistersClient`, `Sheet`; `denomination-counter.tsx > DenominationCounter`; `close-register-modal.tsx > CloseRegisterModal` — dialog and sheet pattern
- `lib/cash-register.ts > registerFigures`; `lib/cash.ts > countTotal`, `toRappen`, `fromRappen`
- `lib/edition-summary.ts > SELF_COUNTERPARTY`
- `app/(app)/pos/session-actions.ts > recordPosSaleAction` — lock the register row (D11)
- `components/ui/`: `Modal` (`mobileFullScreen`), `Field`, `Input`, `Button`, `CardletList`, `Badge`; `components/use-close-on-success.ts > useCloseOnSuccess`; `components/form-error.tsx > FormError`; `components/edition-read-only.tsx > WritableEditionOnly`
- `lib/i18n-dictionaries.ts > dictionaries.*.cash`
- Tests: `app/(app)/cash/actions.test.ts`, `lib/cash-register.test.ts`
- Docs: `docs/business-processes.md` §12, `docs/database.md`

## Evidence

- The change sheet of a sale (`PosSaleChange`, `makeChange`) is advice, not a drawer count: nothing tracks the drawer per denomination (out of scope).
- Postgres enum values are added in Prisma migrations; `CashCountKind` has only OPENING and CLOSING.

## Corrections

- C2 applies: this step migrates and must not lose writes on a failed deploy.

## Design

(to be written by `/design plan 116 step 4`)
