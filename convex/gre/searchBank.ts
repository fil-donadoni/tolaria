// The time bank (issue #11994, owner's ruling of 2026-12-07): the wall-clock
// time a Bot's search leaves unused under its preset's cap is credited to the
// game, and a later search still contested at its cap may draw on it and go
// on, up to the preset's ceiling (`searchCeilingMs`, 16.6 s at `expert`).
//
// Pure arithmetic, no clock: the caller (the vs-Bot driver, which keeps one
// bank per game and Bot seat for the life of the page) asks what to lend
// before a consult and says what the decision spent after it. The search
// reads the loan as `SearchBudget.loanMs` and draws on it only past its cap,
// so a search that settles before the cap leaves the credit where it is and
// the credit accumulates across simple decisions until a complex one needs
// it.
//
// THE INVARIANT. The bank starts empty, never goes below zero, and is
// credited only with time a decision did not use under its cap. Every loan
// comes out of that credit, so a game's decisions together never spend more
// than their caps alone allow, beyond the overrun a capped search already has
// today (the iteration in flight when its cap passes), which the bank is
// charged for when it can pay and never lends against. An untimed budget (the
// blade suite, every fixed-iteration test) is never lent to and never
// credited.

import { searchCeilingMs } from "./difficulty";
import type { SearchBudget } from "./search";

/** One game's and one Bot seat's credit, in milliseconds. */
export type SearchBank = { readonly creditMs: number };

/** A game's bank at its first decision, and after a reload. */
export const EMPTY_SEARCH_BANK: SearchBank = { creditMs: 0 };

/** What the bank lends a consult under `budget` (its preset's): the whole
 *  credit, bounded by what lifts the cap to the preset's ceiling. 0 for an
 *  untimed budget and an empty bank. */
export function bankLoanMs(bank: SearchBank, budget: SearchBudget): number {
    const ceiling = searchCeilingMs(budget);
    if (budget.timeMs === undefined || ceiling === undefined) return 0;
    return Math.max(0, Math.min(bank.creditMs, ceiling - budget.timeMs));
}

/** `budget` with the bank's loan on it (`SearchBudget.loanMs`); `budget`
 *  itself, unchanged, when there is nothing to lend. */
export function lendFromBank(
    bank: SearchBank,
    budget: SearchBudget
): SearchBudget {
    const loanMs = bankLoanMs(bank, budget);
    return loanMs > 0 ? { ...budget, loanMs } : budget;
}

/** What one decision did to the bank. */
export type BankEntry = {
    /** Credited: the time the decision left unused under its cap. */
    earnedMs: number;
    /** Debited: the time it ran past its cap that the credit paid for. */
    spentMs: number;
    /** Time past the cap the credit could not pay for: the overrun of a
     *  search the bank had no credit left for, the same a capped search has
     *  without a bank. */
    unfundedMs: number;
    /** The decision was lent credit and ran past its cap on it. */
    extended: boolean;
};

/** Settle one decision: `budget` is its preset's (no loan), `loanMs` what
 *  the bank lent it, `spentMs` the time it charged against its cap — the
 *  search and the Playbook question the cap also paid for. Under the cap the
 *  difference is credited; past it the credit pays what it can and never
 *  goes below zero. An untimed budget leaves the bank as it is. */
export function settleBank(
    bank: SearchBank,
    budget: SearchBudget,
    loanMs: number,
    spentMs: number
): { bank: SearchBank; entry: BankEntry } {
    const capMs = budget.timeMs;
    if (capMs === undefined || !Number.isFinite(spentMs) || spentMs < 0) {
        return {
            bank,
            entry: { earnedMs: 0, spentMs: 0, unfundedMs: 0, extended: false },
        };
    }
    if (spentMs <= capMs) {
        const earnedMs = capMs - spentMs;
        return {
            bank: { creditMs: bank.creditMs + earnedMs },
            entry: { earnedMs, spentMs: 0, unfundedMs: 0, extended: false },
        };
    }
    const overMs = spentMs - capMs;
    const paidMs = Math.min(bank.creditMs, overMs);
    return {
        bank: { creditMs: bank.creditMs - paidMs },
        entry: {
            earnedMs: 0,
            spentMs: paidMs,
            unfundedMs: overMs - paidMs,
            extended: loanMs > 0,
        },
    };
}
