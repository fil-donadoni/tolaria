// The Sideboarding Plan (PRD issue #12020): the contract fixture both
// repositories test against, the validation a plan passes before it touches
// a deck, approval, and the in-memory and service implementations answering
// alike. Every deck and card is an opaque placeholder (ADR 0102, ADR 0187).
//
// A deliberate change to the plan, the request or the answer rewrites it:
//   SIDEBOARDING_PLAN_CONTRACT_WRITE=1 bunx vitest run <this file>
// and the private repository copies the new file.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
    askSideboardingPlanService,
    remoteSideboardingPlans,
    type PlaybookFetch,
} from "../../../../playbookService";
import {
    inMemorySideboardingPlans,
    sideboardingPlanContractText,
    sideboardingPlanFitProblem,
    sideboardingPlanReferenceAnswer,
    sideboardingPlanRequestOf,
    sideboardingPlanShapeProblem,
    sideboardingPlanStoreProblem,
    sideboardingSubmissionOf,
    type SideboardingPlan,
    type SideboardingPlanContractFixture,
    type SideboardingPlanRecord,
} from "../sideboardingPlan";

const FIXTURE_PATH = fileURLToPath(
    new URL("../sideboarding-plan-contract.jsonl", import.meta.url)
);

const CONFIG = { url: "https://playbook.test", key: "k".repeat(40) };

const APPROVED: SideboardingPlanRecord = {
    schema: 1,
    deck: "deck-a",
    opponentDeck: "deck-b",
    out: [
        { cardId: "card-1", count: 2 },
        { cardId: "card-2", count: 1 },
    ],
    in: [{ cardId: "card-9", count: 3 }],
    approved: true,
};

const UNAPPROVED: SideboardingPlanRecord = {
    schema: 1,
    deck: "deck-a",
    opponentDeck: "deck-c",
    out: [{ cardId: "card-1", count: 1 }],
    in: [{ cardId: "card-8", count: 1 }],
    approved: false,
};

const RECORDS = [APPROVED, UNAPPROVED];

/** Known pair; unapproved pair; unknown pair; the known pair reversed. */
const REQUESTS = [
    sideboardingPlanRequestOf("deck-a", "deck-b"),
    sideboardingPlanRequestOf("deck-a", "deck-c"),
    sideboardingPlanRequestOf("deck-a", "deck-z"),
    sideboardingPlanRequestOf("deck-b", "deck-a"),
];

function buildFixture(): SideboardingPlanContractFixture {
    return {
        records: RECORDS,
        exchanges: REQUESTS.map((request) => ({
            request,
            answer: sideboardingPlanReferenceAnswer(request, RECORDS),
        })),
    };
}

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

/** A Match deck copy: four card-1, two card-2, filler; three card-9 and two
 *  card-8 in the Sideboard. */
function matchDeck() {
    const card = (cardId: string, n: number) =>
        Array.from({ length: n }, () => ({ cardId, cardName: cardId }));
    return {
        maindeck: [
            ...card("card-1", 4),
            ...card("card-2", 2),
            ...card("filler", 54),
        ],
        sideboard: [
            ...card("card-9", 3),
            ...card("card-8", 2),
            ...card("side", 10),
        ],
    };
}

function plan(
    out: SideboardingPlan["out"],
    into: SideboardingPlan["in"]
): SideboardingPlan {
    return { deck: "deck-a", opponentDeck: "deck-b", out, in: into };
}

function counts(cards: readonly { cardId: string }[]): Record<string, number> {
    const m: Record<string, number> = {};
    for (const c of cards) m[c.cardId] = (m[c.cardId] ?? 0) + 1;
    return m;
}

describe("sideboarding plan contract fixture", () => {
    it("Tolaria's side reproduces the committed plans, requests and answers byte for byte", () => {
        const text = sideboardingPlanContractText(buildFixture());
        if (ENV.SIDEBOARDING_PLAN_CONTRACT_WRITE === "1") {
            writeFileSync(FIXTURE_PATH, text);
        }
        expect(text).toBe(readFileSync(FIXTURE_PATH, "utf8"));
    });

    it("serves the approved plan for its pair, and none for an unapproved, unknown or reversed pair", () => {
        const plans = buildFixture().exchanges.map((e) => e.answer.plan);
        expect(plans[0]).toEqual({
            deck: "deck-a",
            opponentDeck: "deck-b",
            out: APPROVED.out,
            in: APPROVED.in,
        });
        expect(plans.slice(1)).toEqual([null, null, null]);
    });
});

describe("a plan's shape", () => {
    it("accepts equal counts", () => {
        expect(sideboardingPlanShapeProblem(APPROVED)).toBeNull();
    });

    it("refuses unequal counts out and in", () => {
        expect(
            sideboardingPlanShapeProblem(
                plan(
                    [{ cardId: "card-1", count: 2 }],
                    [{ cardId: "card-9", count: 3 }]
                )
            )
        ).toBe("unequal counts: 2 out, 3 in");
    });

    it("refuses a plan exchanging nothing, a count below one, a card named twice", () => {
        expect(sideboardingPlanShapeProblem(plan([], []))).toBe(
            "the plan exchanges nothing"
        );
        expect(
            sideboardingPlanShapeProblem(
                plan([{ cardId: "card-1", count: 0 }], [])
            )
        ).toMatch(/not a positive whole number/);
        expect(
            sideboardingPlanShapeProblem(
                plan(
                    [
                        { cardId: "card-1", count: 1 },
                        { cardId: "card-1", count: 1 },
                    ],
                    [{ cardId: "card-9", count: 2 }]
                )
            )
        ).toBe("out: card-1 is named twice");
    });
});

describe("a plan against the Match deck copy", () => {
    it("refuses a card out that is absent from the Maindeck", () => {
        expect(
            sideboardingPlanFitProblem(
                plan(
                    [{ cardId: "card-9", count: 1 }],
                    [{ cardId: "card-8", count: 1 }]
                ),
                matchDeck()
            )
        ).toBe("out: card-9 is not in the Maindeck");
    });

    it("refuses a card in that is absent from the Sideboard", () => {
        expect(
            sideboardingPlanFitProblem(
                plan(
                    [{ cardId: "card-1", count: 1 }],
                    [{ cardId: "card-2", count: 1 }]
                ),
                matchDeck()
            )
        ).toBe("in: card-2 is not in the Sideboard");
    });

    it("refuses more copies than the deck holds, out or in", () => {
        expect(
            sideboardingPlanFitProblem(
                plan(
                    [{ cardId: "card-2", count: 3 }],
                    [{ cardId: "card-9", count: 3 }]
                ),
                matchDeck()
            )
        ).toBe("out: 3 × card-2, the Maindeck holds 2");
        expect(
            sideboardingPlanFitProblem(
                plan(
                    [{ cardId: "card-1", count: 3 }],
                    [{ cardId: "card-8", count: 3 }]
                ),
                matchDeck()
            )
        ).toBe("in: 3 × card-8, the Sideboard holds 2");
    });

    it("an ill-fitting plan is refused whole: no submission", () => {
        const refused = sideboardingSubmissionOf(
            plan(
                [
                    { cardId: "card-1", count: 1 },
                    { cardId: "card-2", count: 3 },
                ],
                [{ cardId: "card-9", count: 4 }]
            ),
            matchDeck()
        );
        expect(refused).toEqual({
            refused: "out: 3 × card-2, the Maindeck holds 2",
        });
    });

    it("a fitting plan exchanges exactly its cards: Maindeck size and pool unchanged", () => {
        const deck = matchDeck();
        const before = structuredClone(deck);
        const next = sideboardingSubmissionOf(APPROVED, deck);
        if ("refused" in next) throw new Error(next.refused);
        expect(next.maindeck).toHaveLength(deck.maindeck.length);
        expect(counts(next.maindeck)).toEqual({
            "card-1": 2,
            "card-2": 1,
            "card-9": 3,
            filler: 54,
        });
        expect(counts(next.sideboard)).toEqual({
            "card-1": 2,
            "card-2": 1,
            "card-8": 2,
            side: 10,
        });
        expect(counts([...next.maindeck, ...next.sideboard])).toEqual(
            counts([...deck.maindeck, ...deck.sideboard])
        );
        expect(deck).toEqual(before);
    });
});

describe("approval and the store", () => {
    it("an unapproved plan is never served, from memory or by the reference", async () => {
        const request = sideboardingPlanRequestOf("deck-a", "deck-c");
        expect(
            sideboardingPlanReferenceAnswer(request, RECORDS).plan
        ).toBeNull();
        const approved = { ...UNAPPROVED, approved: true };
        expect(
            sideboardingPlanReferenceAnswer(request, [approved]).plan
        ).not.toBeNull();
        expect(await inMemorySideboardingPlans(RECORDS).ask(request)).toEqual({
            answered: true,
            answer: { contract: 1, plan: null },
        });
    });

    it("an approved plan of a bad shape is never served", () => {
        const bad = { ...APPROVED, in: [{ cardId: "card-9", count: 1 }] };
        expect(
            sideboardingPlanReferenceAnswer(REQUESTS[0], [bad]).plan
        ).toBeNull();
    });

    it("refuses two plans for one pair", () => {
        expect(
            sideboardingPlanStoreProblem([
                APPROVED,
                { ...APPROVED, approved: false },
            ])
        ).toBe("two plans for deck-a against deck-b");
        expect(() => inMemorySideboardingPlans([APPROVED, APPROVED])).toThrow(
            /two plans/
        );
    });
});

/** A service answering by the reference over `records`, with fields a
 *  service might add that must never reach the Bot. */
function serviceOf(records: SideboardingPlanRecord[]): {
    transport: PlaybookFetch;
    calls: { url: string; headers: Record<string, string> }[];
} {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const transport: PlaybookFetch = async (url, init) => {
        calls.push({ url, headers: init.headers });
        const request = JSON.parse(init.body);
        const answer = sideboardingPlanReferenceAnswer(request, records);
        return {
            ok: true,
            json: async () =>
                answer.plan
                    ? {
                          ...answer,
                          plan: {
                              ...answer.plan,
                              approved: true,
                              primerSection: "SECRET-PRIMER-TEXT",
                          },
                      }
                    : answer,
        };
    };
    return { transport, calls };
}

describe("the service's answer", () => {
    it("the remote source reproduces the in-memory one: the plan for a known pair, none for an unknown", async () => {
        const { transport, calls } = serviceOf(RECORDS);
        const remote = remoteSideboardingPlans(transport, CONFIG);
        const memory = inMemorySideboardingPlans(RECORDS);
        for (const request of REQUESTS) {
            expect(await remote.ask(request)).toEqual(
                await memory.ask(request)
            );
        }
        expect(calls[0].url).toBe("https://playbook.test/v1/sideboarding-plan");
        expect(calls[0].headers.authorization).toBe(`Bearer ${CONFIG.key}`);
    });

    it("a plan for another pair, or of a bad shape, is no answer", async () => {
        const reply =
            (plan: unknown): PlaybookFetch =>
            async () => ({
                ok: true,
                json: async () => ({ contract: 1, plan }),
            });
        const request = REQUESTS[0];
        const other = { ...APPROVED, opponentDeck: "deck-z" };
        expect(
            await askSideboardingPlanService(reply(other), CONFIG, request)
        ).toEqual({ answered: false, absence: "failed" });
        const unequal = { ...APPROVED, in: [{ cardId: "card-9", count: 2 }] };
        expect(
            await askSideboardingPlanService(reply(unequal), CONFIG, request)
        ).toEqual({ answered: false, absence: "failed" });
    });

    it("no configuration, a failing transport: absent, never a throw", async () => {
        const request = REQUESTS[0];
        expect(
            await remoteSideboardingPlans(
                serviceOf(RECORDS).transport,
                null
            ).ask(request)
        ).toEqual({ answered: false, absence: "unconfigured" });
        const failing: PlaybookFetch = async () => {
            throw new Error("connection refused");
        };
        expect(
            await askSideboardingPlanService(failing, CONFIG, request)
        ).toEqual({ answered: false, absence: "failed" });
        const refused: PlaybookFetch = async () => ({
            ok: false,
            json: async () => ({}),
        });
        expect(
            await askSideboardingPlanService(refused, CONFIG, request)
        ).toEqual({ answered: false, absence: "failed" });
    });
});
