// The server's half of the Playbook question (ADR 0187 Decision 3, issue
// #11341): what the deployment needs, what it sends, what reaches the
// browser, and that every failure is "absent".

import { afterEach, describe, expect, it, vi } from "vitest";
import {
    askPlaybookService,
    clientAnswerOf,
    playbookServiceConfig,
    playbookServiceRequestOf,
    PLAYBOOK_MAX_NEIGHBOURS,
    PLAYBOOK_SERVICE_TIMEOUT_MS,
    type PlaybookFetch,
} from "../playbookService";
import {
    PLAYBOOK_CONTRACT_VERSION,
    playbookRequestOf,
} from "../gre/ai/playbook/contract";

const CONFIG = { url: "https://playbook.test", key: "k".repeat(40) };
const REQUEST = playbookRequestOf(
    [
        ["a", 1],
        ["b", 2],
    ],
    [[["a", 2]], [["b", 3]]],
    5,
    ["pass", "cast-spell"]
);

/** What a service might send: the answer, plus fields that must never reach
 *  a browser — an entry's position, its candidates, its right move. */
const LEAKY = {
    contract: PLAYBOOK_CONTRACT_VERSION,
    candidates: [
        {
            index: 0,
            support: [
                {
                    entryId: "pb1-x",
                    source: { id: "owner", kind: "owner", email: "x@y" },
                    distance: 2,
                    moveDistance: 1,
                    position: { spec: { cards: ["SECRET-POSITION"] } },
                    candidates: ["SECRET-MOVE-LIST"],
                },
            ],
            entry: { vectors: { position: [["SECRET-VECTOR", 1]] } },
        },
        { index: 1, support: [] },
    ],
    proposal: 0,
    // Contract 3: the one supporter's vote, 1 / (1 + 2), times its direction
    // match, 1 − 1 / 2.
    confidence: (1 / 3) * (1 - 1 / 2),
    uncovered: null,
    curve: null,
    policy: null,
    entries: [{ position: "SECRET-POSITION", rightIndexes: [0] }],
};

/** What an answer is read against: `REQUEST`'s kinds and `k`. */
const KINDS = { kinds: REQUEST.kinds, k: REQUEST.k };

afterEach(() => vi.useRealTimers());

describe("playbookServiceConfig", () => {
    it("needs both the address and the key, and trims a trailing slash", () => {
        expect(playbookServiceConfig({})).toBeNull();
        expect(
            playbookServiceConfig({ PLAYBOOK_SERVICE_URL: "https://x" })
        ).toBeNull();
        expect(playbookServiceConfig({ PLAYBOOK_SERVICE_KEY: "k" })).toBeNull();
        expect(
            playbookServiceConfig({
                PLAYBOOK_SERVICE_URL: " https://x/ ",
                PLAYBOOK_SERVICE_KEY: " k ",
            })
        ).toEqual({ url: "https://x", key: "k" });
    });
});

describe("playbookServiceRequestOf", () => {
    it("rebuilds the contract's request and caps how many neighbours are read", () => {
        expect(
            playbookServiceRequestOf({
                position: REQUEST.position,
                candidates: REQUEST.candidates,
                k: 500,
                kinds: REQUEST.kinds,
            })
        ).toEqual({ ...REQUEST, k: PLAYBOOK_MAX_NEIGHBOURS });
    });

    it("refuses what the service would refuse", () => {
        const ask = (
            position: unknown,
            candidates: unknown,
            k: unknown = 5,
            kinds: unknown = REQUEST.kinds
        ) => playbookServiceRequestOf({ position, candidates, k, kinds });
        expect(
            ask(
                [
                    ["b", 1],
                    ["a", 1],
                ],
                REQUEST.candidates
            )
        ).toBeNull();
        expect(
            ask(
                [
                    ["a", 1],
                    ["a", 2],
                ],
                REQUEST.candidates
            )
        ).toBeNull();
        expect(ask([["a", 1.5]], REQUEST.candidates)).toBeNull();
        expect(ask([["a", 0]], REQUEST.candidates)).toBeNull();
        expect(ask(REQUEST.position, [])).toBeNull();
        expect(ask(REQUEST.position, REQUEST.candidates, 0)).toBeNull();
        expect(ask(REQUEST.position, REQUEST.candidates, 1.5)).toBeNull();
        // Contract 4: one kind per candidate, each one the engine has.
        expect(
            ask(REQUEST.position, REQUEST.candidates, 5, ["pass"])
        ).toBeNull();
        expect(
            ask(REQUEST.position, REQUEST.candidates, 5, ["pass", "dance"])
        ).toBeNull();
        expect(
            ask(REQUEST.position, REQUEST.candidates, 5, "pass,cast-spell")
        ).toBeNull();
    });
});

describe("what reaches the browser (issue #11341)", () => {
    it("is only the support and the identities: no entry's position or move list", () => {
        const answer = clientAnswerOf(LEAKY, KINDS);
        expect(answer).toEqual({
            contract: PLAYBOOK_CONTRACT_VERSION,
            candidates: [
                {
                    index: 0,
                    support: [
                        {
                            entryId: "pb1-x",
                            source: { id: "owner", kind: "owner" },
                            distance: 2,
                            moveDistance: 1,
                        },
                    ],
                },
                { index: 1, support: [] },
            ],
            proposal: 0,
            confidence: (1 / 3) * (1 - 1 / 2),
            uncovered: null,
            curve: null,
            policy: null,
        });
        const wire = JSON.stringify(answer);
        expect(wire).not.toMatch(/SECRET|position|rightIndexes|email/);
    });

    it("is nothing when the JSON is not an answer to this request", () => {
        expect(clientAnswerOf(null, KINDS)).toBeNull();
        expect(
            clientAnswerOf(
                { ...LEAKY, contract: PLAYBOOK_CONTRACT_VERSION + 1 },
                KINDS
            )
        ).toBeNull();
        expect(
            clientAnswerOf(LEAKY, {
                ...KINDS,
                kinds: [...KINDS.kinds, "pass"],
            })
        ).toBeNull();
        expect(clientAnswerOf({ ...LEAKY, proposal: 2 }, KINDS)).toBeNull();
        const badKind = structuredClone(LEAKY);
        badKind.candidates[0].support[0].source.kind = "stranger";
        expect(clientAnswerOf(badKind, KINDS)).toBeNull();
    });

    // Issue #12048 — the confidence is checked against the support the
    // answer carries, never trusted: a service that inflates it is no answer.
    it("is nothing when the confidence is not the support's", () => {
        expect(
            clientAnswerOf(
                { ...LEAKY, confidence: LEAKY.confidence * 2 },
                KINDS
            )
        ).toBeNull();
        expect(
            clientAnswerOf({ ...LEAKY, confidence: null }, KINDS)
        ).toBeNull();
        expect(
            clientAnswerOf(
                {
                    ...LEAKY,
                    proposal: null,
                    confidence: null,
                    candidates: [
                        { index: 0, support: [] },
                        { index: 1, support: [] },
                    ],
                },
                KINDS
            )
        ).not.toBeNull();
    });
});

// Issue #12049 — an uncovered answer (contract 4) names only kinds asked
// about, sorted, and reads no entry.
describe("an uncovered answer", () => {
    const UNCOVERED = {
        contract: PLAYBOOK_CONTRACT_VERSION,
        candidates: [
            { index: 0, support: [] },
            { index: 1, support: [] },
        ],
        proposal: null,
        confidence: null,
        uncovered: ["cast-spell", "pass"],
        curve: null,
        policy: null,
    };

    it("reaches the browser as it is", () => {
        expect(clientAnswerOf(UNCOVERED, KINDS)).toEqual(UNCOVERED);
    });

    it("is nothing when it names a kind not asked, unsorted, or with support", () => {
        expect(
            clientAnswerOf({ ...UNCOVERED, uncovered: ["may-pay"] }, KINDS)
        ).toBeNull();
        expect(
            clientAnswerOf(
                { ...UNCOVERED, uncovered: ["pass", "cast-spell"] },
                KINDS
            )
        ).toBeNull();
        expect(
            clientAnswerOf({ ...UNCOVERED, uncovered: 1 }, KINDS)
        ).toBeNull();
        expect(
            clientAnswerOf({ ...LEAKY, uncovered: ["pass"] }, KINDS)
        ).toBeNull();
        const noField: Record<string, unknown> = { ...UNCOVERED };
        delete noField.uncovered;
        expect(clientAnswerOf(noField, KINDS)).toBeNull();
    });
});

// Issue #12062 — the store's curve (contract 5) is rebuilt field by field,
// and only one fitted at the request's k answers it.
describe("the answer's curve", () => {
    const CURVE = { k: 5, intercept: 1.5, slope: 0.25, candidatesSlope: -0.5 };

    it("reaches the browser as four numbers, nothing else", () => {
        const answer = clientAnswerOf(
            {
                ...LEAKY,
                curve: { ...CURVE, entriesSha256: "SECRET", fit: [1] },
            },
            KINDS
        );
        expect(answer?.curve).toEqual(CURVE);
        expect(JSON.stringify(answer)).not.toMatch(/SECRET|entriesSha256|fit/);
    });

    it("is no answer when fitted at another k, not finite, or missing", () => {
        expect(
            clientAnswerOf({ ...LEAKY, curve: { ...CURVE, k: 4 } }, KINDS)
        ).toBeNull();
        expect(
            clientAnswerOf({ ...LEAKY, curve: { ...CURVE, slope: "1" } }, KINDS)
        ).toBeNull();
        expect(
            clientAnswerOf(
                { ...LEAKY, curve: { ...CURVE, intercept: Number.NaN } },
                KINDS
            )
        ).toBeNull();
        expect(clientAnswerOf({ ...LEAKY, curve: 1 }, KINDS)).toBeNull();
        const noField: Record<string, unknown> = { ...LEAKY };
        delete noField.curve;
        expect(clientAnswerOf(noField, KINDS)).toBeNull();
    });
});

// Issue #13808 — the Policy's reading (contract 7) is rebuilt field by
// field: one finite score per candidate, the proposal the scores make, the
// margin curve's three numbers, and nothing of the model.
describe("the answer's Policy reading", () => {
    const POLICY = {
        scores: [0.25, 1.5],
        proposal: 1,
        curve: { intercept: -0.5, slope: 1.25, candidatesSlope: -0.75 },
    };

    it("reaches the browser as the scores, the proposal and the curve, nothing else", () => {
        const answer = clientAnswerOf(
            {
                ...LEAKY,
                policy: {
                    ...POLICY,
                    curve: { ...POLICY.curve, modelSha256: "SECRET" },
                    trees: [{ leaf_value: ["SECRET-TREE"] }],
                },
            },
            KINDS
        );
        expect(answer?.policy).toEqual(POLICY);
        expect(JSON.stringify(answer)).not.toMatch(/SECRET|trees|modelSha256/);
    });

    it("the proposal is the top score, ties to the lower index", () => {
        const tied = { ...POLICY, scores: [1.5, 1.5], proposal: 0 };
        expect(
            clientAnswerOf({ ...LEAKY, policy: tied }, KINDS)?.policy
        ).toEqual(tied);
        expect(
            clientAnswerOf(
                { ...LEAKY, policy: { ...tied, proposal: 1 } },
                KINDS
            )
        ).toBeNull();
        expect(
            clientAnswerOf(
                { ...LEAKY, policy: { ...POLICY, proposal: 0 } },
                KINDS
            )
        ).toBeNull();
    });

    it("is no answer when a score is missing, not finite, or the curve is not three finite numbers", () => {
        const bad = [
            // One score short, one too many: each still makes a proposal
            // the answer states, so only the count refuses them.
            { ...POLICY, scores: [1.5], proposal: 0 },
            { ...POLICY, scores: [0.25, 1.5, 1] },
            { ...POLICY, scores: [0.25, Number.NaN] },
            { ...POLICY, scores: [0.25, "1.5"] },
            { ...POLICY, curve: { ...POLICY.curve, slope: Infinity } },
            { ...POLICY, curve: null },
            1,
        ];
        for (const policy of bad) {
            expect(clientAnswerOf({ ...LEAKY, policy }, KINDS)).toBeNull();
        }
        const noField: Record<string, unknown> = { ...LEAKY };
        delete noField.policy;
        expect(clientAnswerOf(noField, KINDS)).toBeNull();
    });

    it("an uncovered answer carries no Policy reading", () => {
        expect(
            clientAnswerOf(
                {
                    ...LEAKY,
                    candidates: [
                        { index: 0, support: [] },
                        { index: 1, support: [] },
                    ],
                    proposal: null,
                    confidence: null,
                    uncovered: ["pass"],
                    policy: POLICY,
                },
                KINDS
            )
        ).toBeNull();
    });

    it("an answer under an older contract is no answer: the Bot reads the Playbook as absent", () => {
        expect(
            clientAnswerOf(
                { ...LEAKY, contract: PLAYBOOK_CONTRACT_VERSION - 1 },
                KINDS
            )
        ).toBeNull();
        // A contract 6 service's answer, well-formed in every other field:
        // refused only by the bump to 7.
        expect(clientAnswerOf({ ...LEAKY, contract: 6 }, KINDS)).toBeNull();
    });
});

describe("askPlaybookService", () => {
    it("asks the service with the key, and returns the cleaned answer", async () => {
        const seen: { url: string; auth: string; body: unknown }[] = [];
        const transport: PlaybookFetch = async (url, init) => {
            seen.push({
                url,
                auth: init.headers.authorization,
                body: JSON.parse(init.body),
            });
            return { ok: true, json: async () => LEAKY };
        };
        const result = await askPlaybookService(transport, CONFIG, REQUEST);
        expect(seen).toEqual([
            {
                url: "https://playbook.test/v1/propose",
                auth: `Bearer ${CONFIG.key}`,
                body: REQUEST,
            },
        ]);
        expect(result).toEqual({
            answered: true,
            answer: clientAnswerOf(LEAKY, KINDS),
        });
    });

    it("a failing transport is `failed`, never a throw", async () => {
        const refused: PlaybookFetch = async () => {
            throw new TypeError("fetch failed: ECONNREFUSED");
        };
        await expect(
            askPlaybookService(refused, CONFIG, REQUEST)
        ).resolves.toEqual({ answered: false, absence: "failed" });
        const unauthorized: PlaybookFetch = async () => ({
            ok: false,
            json: async () => ({ error: "unauthorized" }),
        });
        await expect(
            askPlaybookService(unauthorized, CONFIG, REQUEST)
        ).resolves.toEqual({ answered: false, absence: "failed" });
        const garbage: PlaybookFetch = async () => ({
            ok: true,
            json: async () => "<html>",
        });
        await expect(
            askPlaybookService(garbage, CONFIG, REQUEST)
        ).resolves.toEqual({ answered: false, absence: "failed" });
    });

    it("a service that never answers is `timeout` at the stated bound", async () => {
        vi.useFakeTimers();
        let aborted = false;
        const silent: PlaybookFetch = (_url, init) =>
            new Promise(() => {
                init.signal.addEventListener("abort", () => (aborted = true));
            });
        let result: unknown = null;
        void askPlaybookService(silent, CONFIG, REQUEST).then(
            (r) => (result = r)
        );
        await vi.advanceTimersByTimeAsync(PLAYBOOK_SERVICE_TIMEOUT_MS - 1);
        expect(result).toBeNull();
        await vi.advanceTimersByTimeAsync(1);
        expect(result).toEqual({ answered: false, absence: "timeout" });
        expect(aborted).toBe(true);
    });
});
