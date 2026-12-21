// The Playbook question shares the Bot's per-decision time cap (ADR 0187
// Decision 3, issue #11341): the time it takes — or its timeout — comes out of
// the search's budget, and the consult's own timeout runs from the consult's
// start, so a consult that asks never ends later than one that does not (PRD
// issue #10017 measured the cap binding in the field).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicGameState } from "@convex/gameProjections";
import type { BrainRequest } from "@convex/gre/ai/brainRequest";
import { DIFFICULTY_BUDGETS } from "@convex/gre/difficulty";
import type { PlaybookAskResult } from "@convex/playbookService";
import {
    PLAYBOOK_CONTRACT_VERSION,
    PLAYBOOK_REFERENCE_METRIC,
} from "@convex/gre/ai/playbook/contract";
import {
    BRAIN_CONSULT_TIMEOUT_MS,
    consultBrain,
    disposeBrain,
} from "../brain-client";
import { PLAYBOOK_ASK_TIMEOUT_MS, type PlaybookAsker } from "../playbook-ask";

// A snapshot, never a live alias: the code under test receives its own copy,
// so an in-place mutation of the budget cannot make `toEqual(EXPERT)` vacuous.
const EXPERT = structuredClone(DIFFICULTY_BUDGETS.expert);
const QUESTION = {
    request: {
        contract: PLAYBOOK_CONTRACT_VERSION,
        metric: PLAYBOOK_REFERENCE_METRIC,
        k: 5,
        position: [["a", 1]] as [string, number][],
        candidates: [[["a", 2]], [["a", 3]]] as [string, number][][],
        kinds: ["pass", "cast-spell"],
    },
    keys: ["pass", "cast:x"],
};
const ANSWER: PlaybookAskResult = {
    answered: true,
    answer: {
        contract: PLAYBOOK_CONTRACT_VERSION,
        candidates: [
            { index: 0, support: [] },
            { index: 1, support: [] },
        ],
        proposal: null,
        confidence: null,
        uncovered: null,
        curve: null,
        policy: null,
    },
};

/** The consults that reached the Worker, and the questions it was asked. */
let consults: BrainRequest[] = [];
let questions = 0;
/** Whether the Worker answers a consult (else it is wedged). */
let answersConsults = true;

class PlaybookWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: unknown = null;
    postMessage(message: { kind?: string; id: number }) {
        if (message.kind === "playbook-question") {
            questions += 1;
            this.onmessage?.({
                data: {
                    kind: "playbook-question",
                    id: message.id,
                    question: QUESTION,
                },
            });
            return;
        }
        if (message.kind !== undefined) return;
        consults.push(message as unknown as BrainRequest);
        if (answersConsults) {
            this.onmessage?.({
                data: { id: message.id, move: null, trace: null },
            });
        }
    }
    terminate() {}
}

const originalWorker = globalThis.Worker;

beforeEach(() => {
    vi.useFakeTimers();
    consults = [];
    questions = 0;
    answersConsults = true;
    (globalThis as { Worker?: unknown }).Worker =
        PlaybookWorker as unknown as typeof Worker;
});

afterEach(() => {
    disposeBrain();
    (globalThis as { Worker?: unknown }).Worker = originalWorker;
    vi.useRealTimers();
});

/** A server that answers `result` after `ms`, or never. */
function serverAfter(ms: number | null, result = ANSWER): PlaybookAsker {
    return () =>
        new Promise((resolve) => {
            if (ms !== null) setTimeout(() => resolve(result), ms);
        });
}

function consult(asker: PlaybookAsker) {
    return consultBrain(
        {} as unknown as PublicGameState,
        "u1-p2",
        structuredClone(EXPERT),
        undefined,
        undefined,
        undefined,
        asker
    );
}

describe("the Playbook question and the search share one time cap", () => {
    it("an answer after 300 ms leaves the search 300 ms less, and rides on the consult", async () => {
        const done = consult(serverAfter(300));
        await vi.advanceTimersByTimeAsync(300);
        await done;
        expect(consults).toHaveLength(1);
        expect(consults[0].budget).toEqual({
            ...EXPERT,
            timeMs: EXPERT.timeMs! - 300,
        });
        expect(consults[0].playbook).toEqual({
            answered: true,
            keys: QUESTION.keys,
            answer: (ANSWER as { answer: unknown }).answer,
            ms: 300,
        });
    });

    it("a silent server costs the timeout, the consult carries `timeout`", async () => {
        const done = consult(serverAfter(null));
        await vi.advanceTimersByTimeAsync(PLAYBOOK_ASK_TIMEOUT_MS);
        await done;
        expect(consults[0].budget?.timeMs).toBe(
            EXPERT.timeMs! - PLAYBOOK_ASK_TIMEOUT_MS
        );
        expect(consults[0].playbook).toEqual({
            answered: false,
            absence: "timeout",
            ms: PLAYBOOK_ASK_TIMEOUT_MS,
        });
    });

    it("a consult that asked settles by the same deadline as one that did not", async () => {
        answersConsults = false;
        let settledAt: number | null = null;
        const startedAt = Date.now();
        void consult(serverAfter(null)).then(() => {
            settledAt = Date.now() - startedAt;
        });
        await vi.advanceTimersByTimeAsync(BRAIN_CONSULT_TIMEOUT_MS - 1);
        expect(settledAt).toBeNull();
        await vi.advanceTimersByTimeAsync(1);
        expect(settledAt).toBe(BRAIN_CONSULT_TIMEOUT_MS);
    });

    it("a deployment with no service is not asked again for a while", async () => {
        const unconfigured = serverAfter(5, {
            answered: false,
            absence: "unconfigured",
        });
        const first = consult(unconfigured);
        await vi.advanceTimersByTimeAsync(5);
        await first;
        await consult(unconfigured);
        expect(questions).toBe(1);
        expect(consults[1].playbook).toBeUndefined();
        expect(consults[1].budget).toEqual(EXPERT);
    });

    it("without an asker nothing is asked and the budget is untouched", async () => {
        await consultBrain(
            {} as unknown as PublicGameState,
            "u1-p2",
            structuredClone(EXPERT)
        );
        expect(questions).toBe(0);
        expect(consults[0].budget).toEqual(EXPERT);
        expect(consults[0].playbook).toBeUndefined();
    });
});
