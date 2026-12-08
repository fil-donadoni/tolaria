// The remote Playbook end to end (ADR 0187 Decision 3, issue #11341): the
// Worker's question, the server's call to the service, the page's reply and
// the search reading it — with a service that answers, and with one that is
// down. Down is "absent": the move is the one the Bot plays without a
// Playbook, and the decision record and the DecisionTrace say it was absent.

import { afterEach, describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import { handleBrainRequest } from "@convex/gre/ai/brainRequest";
import {
    setRootDecisionSink,
    type RootDecisionRecord,
} from "@convex/gre/ai/decisionTelemetry";
import { playbookReferenceAnswer } from "@convex/gre/ai/playbook/contract";
import { playbookQuestionOf } from "@convex/gre/ai/playbook/question";
import type { PlaybookReply } from "@convex/gre/ai/playbook/remote";
import {
    entryProposing,
    rootMoves,
    THREE_CREATURES,
} from "@convex/gre/ai/playbook/__tests__/playbook.fixture";
import {
    askPlaybookService,
    type PlaybookFetch,
} from "@convex/playbookService";
import { askPlaybook } from "../playbook-ask";

const CONFIG = { url: "https://playbook.test", key: "k".repeat(40) };
const BEARS = entryProposing(THREE_CREATURES, {
    kind: "cast-spell",
    card: "Grizzly Bears",
});

/** A service holding the one entry, answering the reference answer — and,
 *  as a careless service might, the entry itself beside it. */
const answering: PlaybookFetch = async (_url, init) => ({
    ok: true,
    json: async () => ({
        ...playbookReferenceAnswer(JSON.parse(init.body), [BEARS]),
        entry: BEARS,
    }),
});

/** The same entry, as if every one of its candidates had been a may-pay:
 *  a store that holds no kind the question offers (issue #12049). */
const MAY_PAY_ONLY = {
    ...BEARS,
    id: `${BEARS.id}-may-pay`,
    candidates: BEARS.candidates.map((c) => ({
        ...c,
        key: JSON.stringify({ kind: "may-pay", accept: true }),
    })),
};

/** A service whose store holds only `MAY_PAY_ONLY`. */
const uncovering: PlaybookFetch = async (_url, init) => ({
    ok: true,
    json: async () =>
        playbookReferenceAnswer(JSON.parse(init.body), [MAY_PAY_ONLY]),
});

/** The service is stopped. */
const refused: PlaybookFetch = async () => {
    throw new TypeError("fetch failed: ECONNREFUSED");
};

afterEach(() => setRootDecisionSink(null));

function position() {
    const { state, botId } = rootMoves(THREE_CREATURES);
    return { state: projectPublicState(state, 1, botId), botId };
}

/** The page's whole ask, over `transport`. */
async function ask(transport: PlaybookFetch): Promise<PlaybookReply | null> {
    const { state, botId } = position();
    let t = 0;
    return askPlaybook(
        async () => playbookQuestionOf({ state, botId }),
        (request) => askPlaybookService(transport, CONFIG, request),
        () => (t += 10)
    );
}

function consult(reply?: PlaybookReply) {
    const { state, botId } = position();
    const records: RootDecisionRecord[] = [];
    setRootDecisionSink((r) => records.push(r));
    const response = handleBrainRequest({
        id: 1,
        state,
        botId,
        budget: { iterations: 300 },
        seed: 1,
        ...(reply ? { playbook: reply } : {}),
    });
    setRootDecisionSink(null);
    return { response, records };
}

describe("the remote Playbook, through the server", () => {
    it("the Worker's question names the search's candidates, as numbers", () => {
        const { state, botId } = position();
        const question = playbookQuestionOf({ state, botId });
        expect(question).not.toBeNull();
        expect(question!.keys.length).toBeGreaterThan(1);
        expect(question!.request.candidates).toHaveLength(
            question!.keys.length
        );
    });

    it("an answering service: the trace shows the proposal and its entry", async () => {
        const reply = await ask(answering);
        expect(reply?.answered).toBe(true);
        // What reached the page carries no entry.
        expect(JSON.stringify(reply)).not.toContain('"vectors"');
        const { response, records } = consult(reply!);
        expect(response.trace?.playbook).toMatchObject({
            kind: "remote",
            followed: expect.any(Boolean),
        });
        expect(response.trace?.playbook?.absence).toBeUndefined();
        expect(response.trace?.playbook?.proposal).toContain("Grizzly Bears");
        expect(response.trace?.playbook?.entries.map((e) => e.entryId)).toEqual(
            [BEARS.id]
        );
        expect(response.trace?.playbook?.ms).toBe(reply!.ms);
        expect(records[0].playbook?.absence).toBeUndefined();
        expect(records[0].playbook?.support).toBe(1);
    });

    it("a stopped service: absent, the move is today's, the record says so", async () => {
        const reply = await ask(refused);
        expect(reply).toMatchObject({ answered: false, absence: "failed" });
        const { response, records } = consult(reply!);
        const today = consult();
        expect(response.move).toEqual(today.response.move);
        expect(response.trace?.playbook).toMatchObject({
            kind: "remote",
            proposal: null,
            absence: "failed",
        });
        expect(records[0].playbook).toMatchObject({
            proposalKey: null,
            absence: "failed",
        });
        expect(today.response.trace?.playbook).toBeUndefined();
    });

    // Issue #12049 — a question at a kind the store never judged is answered
    // "uncovered": nothing is proposed, the move is today's, and the trace and
    // the record name the kinds — not as an absence.
    it("a store with no entry of the question's kinds: uncovered, named, not absent", async () => {
        const reply = await ask(uncovering);
        if (!reply?.answered) throw new Error("expected an answer");
        const kinds = [...new Set(reply.keys.map((k) => JSON.parse(k).kind))];
        expect(kinds).not.toContain("may-pay");
        expect(reply.answer.uncovered).toEqual([...kinds].sort());
        const { response, records } = consult(reply);
        const today = consult();
        expect(response.move).toEqual(today.response.move);
        expect(response.trace?.playbook).toMatchObject({
            kind: "remote",
            proposal: null,
            uncovered: [...kinds].sort(),
        });
        expect(response.trace?.playbook?.absence).toBeUndefined();
        expect(records[0].playbook).toMatchObject({
            proposalKey: null,
            uncovered: [...kinds].sort(),
        });
        expect(records[0].playbook?.absence).toBeUndefined();
    });

    it("an answer about other candidates is read as none (`mismatch`)", async () => {
        const reply = await ask(answering);
        if (!reply?.answered) throw new Error("expected an answer");
        const { response } = consult({
            ...reply,
            keys: [...reply.keys].reverse(),
        });
        expect(response.trace?.playbook).toMatchObject({
            proposal: null,
            absence: "mismatch",
        });
    });
});
