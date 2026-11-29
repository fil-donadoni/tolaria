// The decomposition queue's table doors (PRD issue #10083): the REGISTERED
// `propose` / `decide` / `listFactors` bindings driven through the shared stub
// ctx (`gameMutationHarness.fixture.ts`) — the path that is deployed.
//
// A `.bot.test.ts` because it derives ids through `convex/gre/ai/verdicts/`.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    decompositionIdOf,
    type DecompositionDecision,
} from "../gre/ai/verdicts/decomposition";
import type { DecompositionReading } from "../gre/ai/verdicts/types";
import {
    decide,
    listFactors,
    pendingDecompositions,
    propose,
} from "../rationaleDecompositions";
import {
    decompositionOfRow,
    type DecompositionOutboxRow,
} from "../rationaleDecompositionsOutbox";
import {
    makeMutationCtx,
    runMutation,
    type Row,
} from "./gameMutationHarness.fixture";

const DEPLOYMENT = "jovial-guineapig-250";
const VERDICT = `v1-${"c".repeat(64)}`;
const JUDGE: Row = {
    _id: "u-judge",
    __table: "users",
    nickname: "Jude",
    isTester: true,
};
const OTHER: Row = {
    _id: "u-other",
    __table: "users",
    nickname: "Otto",
    isTester: true,
    isAdmin: true,
};
const JUDGE_AUTHOR = `${DEPLOYMENT}:u-judge`;

const PROPOSAL: DecompositionReading = {
    factors: [{ name: "exposure", dependsOnDeckNeeds: false }],
    dominant: "exposure",
    condition: { kind: "step", detail: "before their combat step" },
};
const CORRECTION: DecompositionReading = {
    factors: [{ name: "delay cost", dependsOnDeckNeeds: true }],
    dominant: "delay cost",
    condition: { kind: "other", detail: "while I am ahead on board" },
};

const proposeArgs = (rationale?: string) => ({
    attestation: {
        verdictId: VERDICT,
        author: JUDGE_AUTHOR,
        ...(rationale === undefined ? {} : { rationale }),
    },
    proposer: "claude-opus-5-5",
    proposal: PROPOSAL,
});

beforeEach(() => {
    vi.stubEnv("CONVEX_CLOUD_URL", `https://${DEPLOYMENT}.convex.cloud`);
});
afterEach(() => {
    vi.unstubAllEnvs();
});

async function proposed() {
    const stub = makeMutationCtx("u-judge", [JUDGE, OTHER]);
    const rowId = await runMutation<ReturnType<typeof proposeArgs>, string>(
        propose,
        stub.ctx,
        proposeArgs("hold the counter, they reanimate next turn")
    );
    return { stub, rowId };
}

const decideAs = (
    stub: ReturnType<typeof makeMutationCtx>,
    who: string,
    rowId: string,
    decision: DecompositionDecision
) =>
    runMutation<{ rowId: string; decision: DecompositionDecision }, string>(
        decide,
        stub.asUser(who),
        { rowId, decision }
    );

describe("rationaleDecompositions.propose", () => {
    it("refuses an attestation that carries no Rationale, writing nothing", async () => {
        const stub = makeMutationCtx("u-judge", [JUDGE]);
        await expect(
            runMutation(propose, stub.ctx, proposeArgs())
        ).rejects.toThrow(/no Rationale/);
        await expect(
            runMutation(propose, stub.ctx, proposeArgs("   "))
        ).rejects.toThrow(/no Rationale/);
        expect(stub.writes).toEqual([]);
    });

    it("queues a proposal, and refuses a second while it is open", async () => {
        const { stub, rowId } = await proposed();
        expect(stub.doc(rowId)).toMatchObject({
            verdictId: VERDICT,
            attestationAuthor: JUDGE_AUTHOR,
            state: "proposed",
            deployment: DEPLOYMENT,
            deploymentKind: "cloud",
        });
        expect(stub.doc(rowId).decompositionId).toBeUndefined();
        await expect(
            runMutation(propose, stub.ctx, proposeArgs("again"))
        ).rejects.toThrow(/already has a proposed decomposition/);
    });
});

describe("rationaleDecompositions.decide", () => {
    it("refuses anyone but the attestation's author — an admin included", async () => {
        const { stub, rowId } = await proposed();
        await expect(
            decideAs(stub, "u-other", rowId, { kind: "confirm" })
        ).rejects.toThrow(/only the attestation's author/);
        expect(stub.doc(rowId).state).toBe("proposed");
    });

    it("confirms: the row is decided and named by the decided record's id", async () => {
        const { stub, rowId } = await proposed();
        const id = await decideAs(stub, "u-judge", rowId, { kind: "confirm" });
        const row = stub.doc(rowId);
        expect(row.state).toBe("confirmed");
        expect(row.decompositionId).toBe(id);
        expect(
            decompositionIdOf(
                decompositionOfRow(row as unknown as DecompositionOutboxRow)
            )
        ).toBe(id);
    });

    it("schedules the drain once it settles a row, and not when it refuses (issue #11212)", async () => {
        const { stub, rowId } = await proposed();
        await expect(
            decideAs(stub, "u-other", rowId, { kind: "confirm" })
        ).rejects.toThrow(/only the attestation's author/);
        expect(stub.scheduled).toEqual([]);

        await decideAs(stub, "u-judge", rowId, { kind: "confirm" });
        expect(stub.scheduled).toEqual([
            { delayMs: 0, name: "verdictsDrain:drain", args: {} },
        ]);
    });

    it("corrects: the proposal stays beside the correction", async () => {
        const { stub, rowId } = await proposed();
        await decideAs(stub, "u-judge", rowId, {
            kind: "correct",
            correction: CORRECTION,
        });
        const row = stub.doc(rowId);
        expect(row.state).toBe("corrected");
        expect(row.proposal).toEqual(PROPOSAL);
        expect(row.correction).toEqual(CORRECTION);
    });

    it("never decides a row twice", async () => {
        const { stub, rowId } = await proposed();
        await decideAs(stub, "u-judge", rowId, { kind: "reject" });
        await expect(
            decideAs(stub, "u-judge", rowId, { kind: "confirm" })
        ).rejects.toThrow(/already rejected/);
    });

    it("a rejected proposal may be proposed again", async () => {
        const { stub, rowId } = await proposed();
        await decideAs(stub, "u-judge", rowId, { kind: "reject" });
        await expect(
            runMutation(propose, stub.ctx, proposeArgs("second try"))
        ).resolves.toBeTruthy();
    });
});

describe("pendingDecompositions and listFactors", () => {
    it("the drain reads decided rows only; the vocabulary holds only counted Factors", async () => {
        const { stub, rowId } = await proposed();
        // Untouched proposal: nothing to drain, no Factor in use.
        expect(
            await runMutation<Record<string, never>, Row[]>(
                pendingDecompositions,
                stub.ctx,
                {}
            )
        ).toEqual([]);
        expect(await runMutation(listFactors, stub.ctx, {})).toEqual([]);

        await decideAs(stub, "u-judge", rowId, {
            kind: "correct",
            correction: CORRECTION,
        });
        const pending = await runMutation<Record<string, never>, Row[]>(
            pendingDecompositions,
            stub.ctx,
            {}
        );
        expect(pending.map((r) => r._id)).toEqual([rowId]);
        expect(await runMutation(listFactors, stub.ctx, {})).toEqual([
            { name: "delay cost", dependsOnDeckNeeds: true, uses: 1 },
        ]);
    });

    it("a rejected proposal adds no Factor", async () => {
        const { stub, rowId } = await proposed();
        await decideAs(stub, "u-judge", rowId, { kind: "reject" });
        expect(await runMutation(listFactors, stub.ctx, {})).toEqual([]);
    });
});
