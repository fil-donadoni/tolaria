// The resolution outbox's table door (issue #3582, ADR 0128 §6): the REGISTERED
// `record` / `markResolutionStored` bindings driven through the shared stub ctx
// (`gameMutationHarness.fixture.ts`) — the path that is deployed, not an extracted
// helper.
//
// A `.bot.test.ts` because it derives ids through
// `convex/gre/ai/verdicts/identity`.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { positionKeyOf, verdictIdOf } from "../gre/ai/verdicts/identity";
import { resolutionIdOf } from "../gre/ai/verdicts/resolution";
import {
    markResolutionStored,
    record,
    recordBothStand,
    recordConcession,
    recordOwnerRuling,
} from "../verdictResolutions";
import {
    makeMutationCtx,
    runMutation,
    type Row,
} from "./gameMutationHarness.fixture";

const ADMIN: Row = {
    _id: "u-admin",
    __table: "users",
    nickname: "Ada",
    isAdmin: true,
};
const TESTER: Row = {
    _id: "u-tester",
    __table: "users",
    nickname: "Tessa",
    isTester: true,
};

const POSITION = {
    spec: { cards: [{ name: "Mountain", owner: "me" as const }] },
    seat: "me" as const,
    candidates: [
        { key: '{"kind":"pass"}', description: "pass" },
        { key: '{"kind":"cast-spell"}', description: "cast Lightning Bolt" },
    ],
};
const PASS = {
    ...POSITION,
    answer: { kind: "right" as const, rightIndexes: [0] },
};
const BOLT = {
    ...POSITION,
    answer: { kind: "right" as const, rightIndexes: [1] },
};

const ARGS = {
    positionKey: positionKeyOf(PASS),
    acceptedVerdictId: verdictIdOf(BOLT),
    rejected: [{ verdictId: verdictIdOf(PASS), reason: "  Bolt is lethal  " }],
    note: "  opponent at 3  ",
};

beforeEach(() => {
    vi.stubEnv("CONVEX_CLOUD_URL", "https://jovial-guineapig-250.convex.cloud");
});
afterEach(() => {
    vi.unstubAllEnvs();
});

describe("verdictResolutions.record", () => {
    it("refuses a caller who is not an admin — a tester judges, an admin resolves", async () => {
        const stub = makeMutationCtx("u-tester", [TESTER]);
        await expect(runMutation(record, stub.ctx, ARGS)).rejects.toThrow();
        expect(stub.writes).toEqual([]);
    });

    it("stamps the resolver from auth, trims the prose, and schedules the drain", async () => {
        const stub = makeMutationCtx("u-admin", [ADMIN]);
        const runAfter = vi.spyOn(stub.ctx.scheduler, "runAfter");
        const resolutionId = await runMutation<typeof ARGS, string>(
            record,
            stub.ctx,
            ARGS
        );
        const resolverAuthor = "jovial-guineapig-250:u-admin";
        const [write] = stub.writes;
        // The id covers the decision and the moment it was recorded.
        expect(resolutionId).toBe(
            resolutionIdOf({
                positionKey: ARGS.positionKey,
                acceptedVerdictId: ARGS.acceptedVerdictId,
                rejected: [
                    { verdictId: verdictIdOf(PASS), reason: "Bolt is lethal" },
                ],
                author: resolverAuthor,
                createdAt: stub.doc(write.id).createdAt as number,
            })
        );
        expect(write.table).toBe("verdictResolutions");
        expect(stub.doc(write.id)).toMatchObject({
            resolutionId,
            authorId: "u-admin",
            author: "Ada",
            resolverAuthor,
            rejected: [
                { verdictId: verdictIdOf(PASS), reason: "Bolt is lethal" },
            ],
            note: "opponent at 3",
            deployment: "jovial-guineapig-250",
            deploymentKind: "cloud",
        });
        expect(stub.doc(write.id).storedAt).toBeUndefined();
        expect(runAfter).toHaveBeenCalledTimes(1);
    });

    it("refuses a rejection without a reason, writing nothing", async () => {
        const stub = makeMutationCtx("u-admin", [ADMIN]);
        await expect(
            runMutation(record, stub.ctx, {
                ...ARGS,
                rejected: [{ verdictId: verdictIdOf(PASS), reason: "   " }],
            })
        ).rejects.toThrow(/rejected without a reason/);
        expect(stub.writes).toEqual([]);
    });
});

describe("verdictResolutions.markResolutionStored", () => {
    const ROW: Row = {
        _id: "r-1",
        __table: "verdictResolutions",
        resolutionId: "v1-" + "a".repeat(64),
    };

    it("marks the row it was told about", async () => {
        const stub = makeMutationCtx(null, [ROW]);
        await runMutation(markResolutionStored, stub.ctx, {
            rowId: "r-1",
            resolutionId: ROW.resolutionId,
            storedAt: 7,
        });
        expect(stub.doc("r-1").storedAt).toBe(7);
    });

    it("refuses a stored id the row did not record", async () => {
        const stub = makeMutationCtx(null, [ROW]);
        await expect(
            runMutation(markResolutionStored, stub.ctx, {
                rowId: "r-1",
                resolutionId: "v1-" + "b".repeat(64),
                storedAt: 7,
            })
        ).rejects.toThrow(/records/);
        expect(stub.doc("r-1").storedAt).toBeUndefined();
    });
});

const PROVENANCE = {
    modelMove: "cast Lightning Bolt",
    modelReasoning: "Bolt removes the only blocker.",
    model: "claude-opus-5-5",
    promptVersion: "judge-2",
};

describe("verdictResolutions.recordConcession (PRD issue #11330)", () => {
    const CONCESSION = {
        verdictId: verdictIdOf(PASS),
        positionKey: positionKeyOf(PASS),
        corrected: BOLT,
        correctedId: verdictIdOf(BOLT),
        rejected: [{ verdictId: verdictIdOf(PASS), reason: "Bolt is lethal" }],
        reason: "  Bolt is lethal  ",
        ...PROVENANCE,
    };

    it("writes the corrected Verdict, the resolution accepting it and the ruling, in one act", async () => {
        const stub = makeMutationCtx("u-admin", [ADMIN]);
        const out = await runMutation<
            typeof CONCESSION,
            { correctedVerdictId: string; resolutionId: string }
        >(recordConcession, stub.ctx, CONCESSION);
        expect(stub.writes.map((w) => w.table)).toEqual([
            "verdicts",
            "verdictResolutions",
            "verdictJudgeRulings",
        ]);
        const [verdict, resolution, ruling] = stub.writes.map((w) =>
            stub.doc(w.id)
        );
        expect(verdict).toMatchObject({
            answer: BOLT.answer,
            verdictHash: verdictIdOf(BOLT),
            positionKey: positionKeyOf(PASS),
            authorId: "u-admin",
            attestationAuthor: "jovial-guineapig-250:u-admin",
        });
        expect(resolution).toMatchObject({
            resolutionId: out.resolutionId,
            acceptedVerdictId: verdictIdOf(BOLT),
            rejected: CONCESSION.rejected,
        });
        expect(ruling).toMatchObject({
            verdictId: verdictIdOf(PASS),
            ruling: "model",
            note: "Bolt is lethal",
            correctedVerdictId: verdictIdOf(BOLT),
            resolutionId: out.resolutionId,
            ...PROVENANCE,
        });
    });

    it("refuses a corrected Verdict sent under another name, writing nothing", async () => {
        const stub = makeMutationCtx("u-admin", [ADMIN]);
        await expect(
            runMutation(recordConcession, stub.ctx, {
                ...CONCESSION,
                correctedId: verdictIdOf(PASS),
            })
        ).rejects.toThrow(/does not hash/);
        expect(stub.writes).toEqual([]);
    });

    it("refuses a tester", async () => {
        const stub = makeMutationCtx("u-tester", [TESTER]);
        await expect(
            runMutation(recordConcession, stub.ctx, CONCESSION)
        ).rejects.toThrow();
        expect(stub.writes).toEqual([]);
    });
});

describe("verdictResolutions.recordOwnerRuling (PRD issue #11330)", () => {
    it('records "I was right" with its note and leaves the Verdict alone', async () => {
        const stub = makeMutationCtx("u-admin", [ADMIN]);
        await runMutation(recordOwnerRuling, stub.ctx, {
            verdictId: verdictIdOf(PASS),
            note: "  holding Bolt for the flier  ",
            ...PROVENANCE,
        });
        expect(stub.writes.map((w) => w.table)).toEqual([
            "verdictJudgeRulings",
        ]);
        expect(stub.doc(stub.writes[0].id)).toMatchObject({
            verdictId: verdictIdOf(PASS),
            ruling: "owner",
            note: "holding Bolt for the flier",
            authorId: "u-admin",
        });
    });
});

describe("verdictResolutions.recordBothStand (PRD issue #11330 story 5)", () => {
    const BOTH = {
        verdictId: verdictIdOf(PASS),
        positionKey: positionKeyOf(PASS),
        judgement: PASS,
        acceptedIndexes: [1],
        note: "  both win the race  ",
        ...PROVENANCE,
    };

    it("attests the same Verdict again, Preferred with the model's move accepted, and keeps the ruling", async () => {
        const stub = makeMutationCtx("u-admin", [ADMIN]);
        await runMutation(recordBothStand, stub.ctx, BOTH);
        expect(stub.writes.map((w) => w.table)).toEqual([
            "verdicts",
            "verdictJudgeRulings",
        ]);
        const [attestation, ruling] = stub.writes.map((w) => stub.doc(w.id));
        expect(attestation).toMatchObject({
            answer: PASS.answer,
            verdictHash: verdictIdOf(PASS),
            positionKey: positionKeyOf(PASS),
            grade: "preferred",
            acceptedIndexes: [1],
            authorId: "u-admin",
            attestationAuthor: "jovial-guineapig-250:u-admin",
        });
        expect(ruling).toMatchObject({
            verdictId: verdictIdOf(PASS),
            ruling: "both",
            note: "both win the race",
            ...PROVENANCE,
        });
    });

    it("refuses a judgement sent under another name, and a reading that accepts the move on record, writing nothing", async () => {
        const stub = makeMutationCtx("u-admin", [ADMIN]);
        await expect(
            runMutation(recordBothStand, stub.ctx, {
                ...BOTH,
                verdictId: verdictIdOf(BOLT),
            })
        ).rejects.toThrow(/does not hash/);
        await expect(
            runMutation(recordBothStand, stub.ctx, {
                ...BOTH,
                acceptedIndexes: [0],
            })
        ).rejects.toThrow(/the preferred move itself/);
        expect(stub.writes).toEqual([]);
    });

    it("refuses a tester", async () => {
        const stub = makeMutationCtx("u-tester", [TESTER]);
        await expect(
            runMutation(recordBothStand, stub.ctx, BOTH)
        ).rejects.toThrow();
        expect(stub.writes).toEqual([]);
    });
});
