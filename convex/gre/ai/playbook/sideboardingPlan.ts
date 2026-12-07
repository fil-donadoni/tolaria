// The Sideboarding Plan (PRD issue #12020): which cards the Bot's deck takes
// out of its Maindeck and brings in from its Sideboard against one recognised
// opponent deck, and the one question Tolaria asks the Playbook service about
// it — "the plan for this pair, or none". Written once, here, for the service
// and the Bot's side alike, the way `./contract` is for the position question.
//
// DATA, NOT CODE. Plans live in the private Playbook repository beside the
// Primers (`docs/guides/playbook-repo.md` § Sideboarding Plans), each marked
// approved by the owner before it is served. This repository holds the
// contract, its validation and an in-memory implementation for tests — never
// a plan, a deck name or a card name (ADR 0102, ADR 0187): the contract
// fixture `sideboarding-plan-contract.jsonl` names opaque placeholders.
//
// THE KEY is two opaque strings: `deck`, the Bot's deck's id, and
// `opponentDeck`, the id of the registered list the Bot recognised. The
// service compares them as strings and knows no Magic.
//
// TWO VALIDATIONS. `sideboardingPlanShapeProblem` needs nothing but the plan
// (whole positive counts, a card named once per side, out and in in equal
// counts, not empty): the service never serves a plan that fails it.
// `sideboardingPlanFitProblem` needs the Match deck copy (every card out
// stands in the Maindeck, every card in in the Sideboard, never more copies
// than the deck holds): the Bot's side checks it at the Sideboarding step,
// and a plan that does not fit is refused WHOLE (`sideboardingSubmissionOf`).
//
// APPROVAL. A stored plan carries `approved`; only the owner sets it, and the
// reference answer serves an approved plan only. The served plan drops the
// flag: everything served is approved.

import { playbookJsonLines } from "./contract";

/** The layout of a plan, a request and an answer. Bumped on any change. */
export const SIDEBOARDING_PLAN_CONTRACT_VERSION = 1;

/** The layout of a stored plan in the private repository. */
export const SIDEBOARDING_PLAN_SCHEMA = 1;

/** The longest deck id a request may carry. */
export const SIDEBOARDING_PLAN_MAX_ID_LENGTH = 128;

/** Copies of one card leaving or entering. */
export type SideboardingPlanCard = { cardId: string; count: number };

/** A plan as the service serves it: approved, keyed by the pair. */
export type SideboardingPlan = {
    /** The Bot's deck's id. */
    deck: string;
    /** The recognised opponent deck's id. */
    opponentDeck: string;
    /** Leave the Maindeck for the Sideboard. */
    out: SideboardingPlanCard[];
    /** Enter the Maindeck from the Sideboard. */
    in: SideboardingPlanCard[];
};

/** A plan as the private repository stores it. */
export type SideboardingPlanRecord = SideboardingPlan & {
    schema: typeof SIDEBOARDING_PLAN_SCHEMA;
    /** Set by the owner only; an unapproved plan is never served. */
    approved: boolean;
};

/** The one question: the plan for this pair. */
export type SideboardingPlanRequest = {
    contract: typeof SIDEBOARDING_PLAN_CONTRACT_VERSION;
    deck: string;
    opponentDeck: string;
};

/** The answer: the approved plan for the pair, or `null` for none. */
export type SideboardingPlanAnswer = {
    contract: typeof SIDEBOARDING_PLAN_CONTRACT_VERSION;
    plan: SideboardingPlan | null;
};

/** Why there is no answer at all (not "no plan": that is an answer). */
export type SideboardingPlanAbsence = "unconfigured" | "timeout" | "failed";

/** What asking yields. */
export type SideboardingPlanAskResult =
    | { answered: true; answer: SideboardingPlanAnswer }
    | { answered: false; absence: SideboardingPlanAbsence };

/** Where plans are asked: in memory (tests) or the service. Never throws. */
export type SideboardingPlanSource = {
    kind: "in-memory" | "remote";
    ask(request: SideboardingPlanRequest): Promise<SideboardingPlanAskResult>;
};

/** A deck id the contract accepts: a non-empty string of bounded length. */
export function isSideboardingDeckId(value: unknown): value is string {
    return (
        typeof value === "string" &&
        value.length > 0 &&
        value.length <= SIDEBOARDING_PLAN_MAX_ID_LENGTH
    );
}

/** The request for a pair. */
export function sideboardingPlanRequestOf(
    deck: string,
    opponentDeck: string
): SideboardingPlanRequest {
    if (!isSideboardingDeckId(deck) || !isSideboardingDeckId(opponentDeck)) {
        throw new Error(
            "sideboarding plan request: deck ids must be non-empty strings"
        );
    }
    return {
        contract: SIDEBOARDING_PLAN_CONTRACT_VERSION,
        deck,
        opponentDeck,
    };
}

function sideProblem(
    side: "out" | "in",
    cards: readonly SideboardingPlanCard[]
): string | null {
    const seen = new Set<string>();
    for (let i = 0; i < cards.length; i++) {
        const { cardId, count } = cards[i];
        if (typeof cardId !== "string" || cardId.length === 0) {
            return `${side}: a card without an id`;
        }
        if (!Number.isSafeInteger(count) || count < 1) {
            return `${side}: ${cardId} has count ${count}, not a positive whole number`;
        }
        if (seen.has(cardId)) return `${side}: ${cardId} is named twice`;
        seen.add(cardId);
    }
    return null;
}

function total(cards: readonly SideboardingPlanCard[]): number {
    let sum = 0;
    for (let i = 0; i < cards.length; i++) sum += cards[i].count;
    return sum;
}

/** Why `plan` is not a plan on its own terms, or `null`. */
export function sideboardingPlanShapeProblem(
    plan: SideboardingPlan
): string | null {
    if (!isSideboardingDeckId(plan.deck)) return "deck: not a deck id";
    if (!isSideboardingDeckId(plan.opponentDeck)) {
        return "opponentDeck: not a deck id";
    }
    const side = sideProblem("out", plan.out) ?? sideProblem("in", plan.in);
    if (side) return side;
    const out = total(plan.out);
    const into = total(plan.in);
    if (out === 0) return "the plan exchanges nothing";
    if (out !== into) {
        return `unequal counts: ${out} out, ${into} in`;
    }
    return null;
}

/** The part of a Match deck copy a plan is checked against. */
export type SideboardingDeck<C extends { cardId: string }> = {
    maindeck: readonly C[];
    sideboard: readonly C[];
};

function copies(cards: readonly { cardId: string }[]): Map<string, number> {
    const m = new Map<string, number>();
    for (let i = 0; i < cards.length; i++) {
        const id = cards[i].cardId;
        m.set(id, (m.get(id) ?? 0) + 1);
    }
    return m;
}

function fitProblem(
    side: "out" | "in",
    zone: "Maindeck" | "Sideboard",
    wanted: readonly SideboardingPlanCard[],
    held: Map<string, number>
): string | null {
    for (let w = 0; w < wanted.length; w++) {
        const { cardId, count } = wanted[w];
        const have = held.get(cardId) ?? 0;
        if (have === 0) return `${side}: ${cardId} is not in the ${zone}`;
        if (count > have) {
            return `${side}: ${count} × ${cardId}, the ${zone} holds ${have}`;
        }
    }
    return null;
}

/** Why `plan` does not fit `deck`, or `null`: its shape first, then every
 *  card out in the Maindeck and every card in in the Sideboard, never more
 *  copies than the deck holds. */
export function sideboardingPlanFitProblem(
    plan: SideboardingPlan,
    deck: SideboardingDeck<{ cardId: string }>
): string | null {
    return (
        sideboardingPlanShapeProblem(plan) ??
        fitProblem("out", "Maindeck", plan.out, copies(deck.maindeck)) ??
        fitProblem("in", "Sideboard", plan.in, copies(deck.sideboard))
    );
}

/** Move `wanted` copies out of `from` (its last copies first) into `to`. */
function moveCopies<C extends { cardId: string }>(
    from: C[],
    to: C[],
    wanted: readonly SideboardingPlanCard[]
): void {
    for (let w = 0; w < wanted.length; w++) {
        const { cardId, count } = wanted[w];
        let left = count;
        for (let i = from.length - 1; i >= 0 && left > 0; i--) {
            if (from[i].cardId !== cardId) continue;
            to.push(from[i]);
            from.splice(i, 1);
            left--;
        }
    }
}

/** The Maindeck and Sideboard after `plan`, or why it is refused whole. The
 *  pool is conserved and the Maindeck keeps its size: the submission the
 *  Sideboarding step's own validation accepts. */
export function sideboardingSubmissionOf<C extends { cardId: string }>(
    plan: SideboardingPlan,
    deck: SideboardingDeck<C>
): { maindeck: C[]; sideboard: C[] } | { refused: string } {
    const problem = sideboardingPlanFitProblem(plan, deck);
    if (problem) return { refused: problem };
    const maindeck = deck.maindeck.map((c) => ({ ...c }));
    const sideboard = deck.sideboard.map((c) => ({ ...c }));
    const leaving: C[] = [];
    const entering: C[] = [];
    moveCopies(maindeck, leaving, plan.out);
    moveCopies(sideboard, entering, plan.in);
    return {
        maindeck: [...maindeck, ...entering],
        sideboard: [...sideboard, ...leaving],
    };
}

/** Why a set of stored plans is not a store, or `null`: one plan per pair,
 *  approved or not, so a pair never has two answers. */
export function sideboardingPlanStoreProblem(
    records: readonly SideboardingPlanRecord[]
): string | null {
    const pairs = new Set<string>();
    for (let i = 0; i < records.length; i++) {
        const r = records[i];
        const pair = JSON.stringify([r.deck, r.opponentDeck]);
        if (pairs.has(pair)) {
            return `two plans for ${r.deck} against ${r.opponentDeck}`;
        }
        pairs.add(pair);
    }
    return null;
}

/** The served copy of a stored plan: the pair and the cards, nothing else. */
export function servedSideboardingPlan(
    record: SideboardingPlan
): SideboardingPlan {
    return {
        deck: record.deck,
        opponentDeck: record.opponentDeck,
        out: record.out.map(({ cardId, count }) => ({ cardId, count })),
        in: record.in.map(({ cardId, count }) => ({ cardId, count })),
    };
}

/** The exact reference answer: the approved, well-shaped plan for the
 *  request's pair, or `null`. */
export function sideboardingPlanReferenceAnswer(
    request: SideboardingPlanRequest,
    records: readonly SideboardingPlanRecord[]
): SideboardingPlanAnswer {
    const found = records.find(
        (r) =>
            r.approved === true &&
            r.deck === request.deck &&
            r.opponentDeck === request.opponentDeck &&
            sideboardingPlanShapeProblem(r) === null
    );
    return {
        contract: SIDEBOARDING_PLAN_CONTRACT_VERSION,
        plan: found ? servedSideboardingPlan(found) : null,
    };
}

/** Plans answered from memory through the reference answer: the tests'
 *  source, and what the service must reproduce on the same plans. */
export function inMemorySideboardingPlans(
    records: readonly SideboardingPlanRecord[]
): SideboardingPlanSource {
    const problem = sideboardingPlanStoreProblem(records);
    if (problem) throw new Error(`sideboarding plans: ${problem}`);
    const held = records.slice();
    return {
        kind: "in-memory",
        ask: (request) =>
            Promise.resolve({
                answered: true,
                answer: sideboardingPlanReferenceAnswer(request, held),
            }),
    };
}

/** The contract fixture both repositories test against: the stored plans
 *  and, per request, the reference answer. */
export type SideboardingPlanContractFixture = {
    records: SideboardingPlanRecord[];
    exchanges: {
        request: SideboardingPlanRequest;
        answer: SideboardingPlanAnswer;
    }[];
};

/** The fixture's committed text: a `plan` line per stored plan, then a
 *  `request` and an `answer` line per exchange. */
export function sideboardingPlanContractText(
    fixture: SideboardingPlanContractFixture
): string {
    return playbookJsonLines([
        ...fixture.records.map((plan) => ({ kind: "plan", plan })),
        ...fixture.exchanges.flatMap(({ request, answer }) => [
            { kind: "request", request },
            { kind: "answer", answer },
        ]),
    ]);
}
