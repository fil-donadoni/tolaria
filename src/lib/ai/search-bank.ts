// The page's time banks (issue #11994): one per game and Bot seat, kept here,
// outside the vs-Bot driver, so a driver that unmounts and mounts again on
// the same game keeps the credit it left (as `acquireBotSearchReport` keeps
// the report). Lost with the page: a reload starts every bank empty.
//
// The arithmetic is the engine's (`convex/gre/searchBank.ts`); this module
// only holds the balance between consults.

import {
    EMPTY_SEARCH_BANK,
    bankLoanMs,
    lendFromBank,
    settleBank,
    type BankEntry,
    type DecisionTrace,
    type SearchBank,
    type SearchBudget,
} from "@convex/gre";

const banks = new Map<string, SearchBank>();

const keyOf = (gameId: string, botId: string) => `${gameId}\u0000${botId}`;

/** What one consult was lent, and the budget carrying the loan. */
export type BankLoan = { budget: SearchBudget; loanMs: number };

/** Lend from the game's bank to a consult under its preset's `budget`. */
export function lendForConsult(
    gameId: string,
    botId: string,
    budget: SearchBudget
): BankLoan {
    const bank = banks.get(keyOf(gameId, botId)) ?? EMPTY_SEARCH_BANK;
    return {
        budget: lendFromBank(bank, budget),
        loanMs: bankLoanMs(bank, budget),
    };
}

/** The time a decision charged against its cap: the search, plus the
 *  Playbook question the cap also paid for (`budgetAfterPlaybook`). With no
 *  trace (a consult that failed or timed out) the consult's own wall-clock
 *  time, so a lost consult is charged for everything it may have spent. */
export function decisionSpendMs(
    trace: Pick<DecisionTrace, "elapsedMs" | "playbook"> | null,
    consultMs: number
): number {
    if (!trace) return consultMs;
    return trace.elapsedMs + (trace.playbook?.ms ?? 0);
}

/** Settle a consult with the game's bank: `budget` is the preset's (no
 *  loan), `loanMs` what {@link lendForConsult} lent it. */
export function settleConsult(
    gameId: string,
    botId: string,
    budget: SearchBudget,
    loanMs: number,
    spentMs: number
): BankEntry {
    const key = keyOf(gameId, botId);
    const { bank, entry } = settleBank(
        banks.get(key) ?? EMPTY_SEARCH_BANK,
        budget,
        loanMs,
        spentMs
    );
    banks.set(key, bank);
    return entry;
}

/** The game's credit now, for a test. */
export function bankCreditMs(gameId: string, botId: string): number {
    return (banks.get(keyOf(gameId, botId)) ?? EMPTY_SEARCH_BANK).creditMs;
}

/** Drop every bank — a test's fresh page. */
export function resetSearchBanks(): void {
    banks.clear();
}
