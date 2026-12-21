// What the Verdict review surface reads (issue #3582, ADR 0128 §6): the store
// and the outbox merged into one corpus, contested and resolved positions with
// who gave each answer, a single verdict opened cold, and a resolution refused
// when the position changed under it.
//
// A `.bot.test.ts` because it derives ids through
// `convex/gre/ai/verdicts/identity`.

import { describe, expect, it } from "vitest";
import {
    positionKeyOf,
    verdictIdOf,
    type VerdictJudgement,
} from "../gre/ai/verdicts/identity";
import { putAttestation, putVerdict, readStoredCorpus } from "../verdictStore";
import { createMemoryVerdictStore } from "../verdictStoreMemory";
import {
    bothStandAgainst,
    concessionAgainst,
    localUserIdOf,
    openVerdictOf,
    resolutionAgainst,
    reviewSourcesOf,
    reviewVerdictsOf,
    verdictReviewOf,
} from "../verdictReview";
import type { OutboxRow, VerdictDeployment } from "../verdictsOutbox";
import type { ResolutionOutboxRow } from "../verdictResolutionsOutbox";

const HERE: VerdictDeployment = { name: "local-3210", kind: "local" };

const POSITION: Omit<VerdictJudgement, "answer"> = {
    spec: { cards: [{ name: "Mountain", owner: "me" }] },
    seat: "me",
    candidates: [
        { key: '{"kind":"pass"}', description: "pass" },
        { key: '{"kind":"cast-spell"}', description: "cast Lightning Bolt" },
        { key: '{"kind":"play-land"}', description: "play Mountain" },
    ],
};
const judging = (index: number): VerdictJudgement => ({
    ...POSITION,
    answer: { kind: "right", rightIndexes: [index] },
});
const PASS = judging(0);
const BOLT = judging(1);
const LAND = judging(2);
const KEY = positionKeyOf(PASS);

/** A fat outbox row, as `submit` writes it. */
const row = (
    id: string,
    judgement: VerdictJudgement,
    userId: string
): OutboxRow => ({
    _id: id,
    ...judgement,
    author: `nick-${userId}`,
    authorId: userId,
    attestationAuthor: `${HERE.name}:${userId}`,
    deployment: HERE.name,
    deploymentKind: "local",
    createdAt: 100,
    note: `note by ${userId}`,
    verdictHash: verdictIdOf(judgement),
    positionKey: KEY,
});

const NICKNAMES: Record<string, string> = { alice: "Alice", admin: "Ada" };
const nicknameOf = (author: string) => {
    const userId = localUserIdOf(author, HERE);
    return userId === null ? undefined : NICKNAMES[userId];
};

describe("the review corpus — store and outbox merged", () => {
    it("shows a contested position from outbox rows alone, answers side by side with their authors", () => {
        const sources = reviewSourcesOf({
            stored: null,
            verdictRows: [row("v1", PASS, "alice"), row("v2", BOLT, "bob")],
            resolutionRows: [],
            here: HERE,
        });
        const review = verdictReviewOf(sources, nicknameOf, false);
        expect(review.storeRead).toBe(false);
        expect(review.positions).toHaveLength(1);
        const [position] = review.positions;
        expect(position.status).toBe("contested");
        expect(position.verdicts.map((v) => v.verdictId).sort()).toEqual(
            [verdictIdOf(PASS), verdictIdOf(BOLT)].sort()
        );
        const pass = position.verdicts.find(
            (v) => v.verdictId === verdictIdOf(PASS)
        )!;
        expect(pass.attestations).toEqual([
            {
                author: "local-3210:alice",
                nickname: "Alice",
                createdAt: 100,
                note: "note by alice",
                deploymentKind: "local",
            },
        ]);
        // bob is not an account this resolver knows: shown by author only.
        const bolt = position.verdicts.find(
            (v) => v.verdictId === verdictIdOf(BOLT)
        )!;
        expect(bolt.attestations[0].nickname).toBeUndefined();
        // The spec travels whole — the surface rebuilds the board from it.
        expect(pass.judgement.spec).toEqual(POSITION.spec);
    });

    it("never reads a retired verdict or its attestations (issue #13839)", async () => {
        const store = createMemoryVerdictStore();
        for (const judgement of [PASS, BOLT]) {
            await putVerdict(store, judgement);
            await putAttestation(store, {
                verdictId: verdictIdOf(judgement),
                author: "prod-a:alice",
                sourceAxis: "explicit",
                createdAt: 100,
            });
        }
        const corpus = await readStoredCorpus(
            store,
            new Map([[verdictIdOf(PASS), "spec is not the answered position"]])
        );
        expect(corpus.verdicts.map(verdictIdOf)).toEqual([verdictIdOf(BOLT)]);
        expect(corpus.attestations.map((a) => a.verdictId)).toEqual([
            verdictIdOf(BOLT),
        ]);
    });

    it("never reads a retired verdict from an outbox row either (issue #13839)", () => {
        const sources = reviewSourcesOf({
            stored: null,
            verdictRows: [row("v1", PASS, "alice"), row("v2", BOLT, "bob")],
            resolutionRows: [],
            here: HERE,
            retired: new Map([
                [verdictIdOf(PASS), "spec is not the answered position"],
            ]),
        });
        expect(sources.verdicts.map(verdictIdOf)).toEqual([verdictIdOf(BOLT)]);
        expect(sources.attestations.map((a) => a.verdictId)).toEqual([
            verdictIdOf(BOLT),
        ]);
    });

    it("collapses a judgement present in both the store and a row not yet slimmed", async () => {
        const store = createMemoryVerdictStore();
        await putVerdict(store, PASS);
        await putAttestation(store, {
            verdictId: verdictIdOf(PASS),
            author: "local-3210:alice",
            sourceAxis: "explicit",
            createdAt: 100,
        });
        const sources = reviewSourcesOf({
            stored: await readStoredCorpus(store),
            verdictRows: [row("v1", PASS, "alice"), row("v2", BOLT, "bob")],
            resolutionRows: [],
            here: HERE,
        });
        const [position] = verdictReviewOf(sources, nicknameOf, true).positions;
        expect(position.verdicts).toHaveLength(2);
        expect(
            position.verdicts.find((v) => v.verdictId === verdictIdOf(PASS))!
                .attestations
        ).toHaveLength(1);
    });

    it("shows a resolved position with the rejected answer still in it", () => {
        const resolution: ResolutionOutboxRow = {
            _id: "r1",
            positionKey: KEY,
            resolutionId: "unused-by-the-read",
            acceptedVerdictId: verdictIdOf(BOLT),
            rejected: [{ verdictId: verdictIdOf(PASS), reason: "lethal" }],
            resolverAuthor: "local-3210:admin",
            createdAt: 200,
            deployment: HERE.name,
            deploymentKind: "local",
        };
        const sources = reviewSourcesOf({
            stored: null,
            verdictRows: [row("v1", PASS, "alice"), row("v2", BOLT, "bob")],
            resolutionRows: [resolution],
            here: HERE,
        });
        const review = verdictReviewOf(sources, nicknameOf, false);
        expect(review.promotable).toBe(1);
        const [position] = review.positions;
        expect(position.status).toBe("resolved");
        expect(position.verdicts).toHaveLength(2);
        expect(position.resolution).toMatchObject({
            author: "local-3210:admin",
            nickname: "Ada",
            acceptedVerdictId: verdictIdOf(BOLT),
            rejected: [{ verdictId: verdictIdOf(PASS), reason: "lethal" }],
        });
    });

    it("opens any single verdict for cold judging, contested or not", () => {
        const sources = reviewSourcesOf({
            stored: null,
            verdictRows: [row("v3", LAND, "alice")],
            resolutionRows: [],
            here: HERE,
        });
        expect(
            openVerdictOf(sources, verdictIdOf(LAND), nicknameOf)
        ).toMatchObject({
            verdictId: verdictIdOf(LAND),
            positionKey: KEY,
            judgement: { answer: LAND.answer },
        });
        expect(
            openVerdictOf(sources, verdictIdOf(PASS), nicknameOf)
        ).toBeNull();
    });
});

describe("a resolution checked against the position it decides", () => {
    const twoAnswers = reviewSourcesOf({
        stored: null,
        verdictRows: [row("v1", PASS, "alice"), row("v2", BOLT, "bob")],
        resolutionRows: [],
        here: HERE,
    });
    const draft = {
        positionKey: KEY,
        acceptedVerdictId: verdictIdOf(BOLT),
        rejected: [{ verdictId: verdictIdOf(PASS), reason: "lethal" }],
    };

    it("is accepted when it decides over exactly the verdicts held", () => {
        expect(resolutionAgainst(twoAnswers, draft)).toBeNull();
    });

    it("is refused when a third answer arrived after the position was opened", () => {
        const threeAnswers = reviewSourcesOf({
            stored: null,
            verdictRows: [
                row("v1", PASS, "alice"),
                row("v2", BOLT, "bob"),
                row("v3", LAND, "carol"),
            ],
            resolutionRows: [],
            here: HERE,
        });
        expect(resolutionAgainst(threeAnswers, draft)).toMatch(
            /changed since the list was loaded/
        );
    });

    it("is refused for a position nobody contests", () => {
        const agreed = reviewSourcesOf({
            stored: null,
            verdictRows: [row("v1", PASS, "alice")],
            resolutionRows: [],
            here: HERE,
        });
        expect(resolutionAgainst(agreed, draft)).toMatch(
            /no contested position/
        );
    });
});

describe("a disagreement with the model (PRD issue #11330)", () => {
    const sourcesOf = (...rows: OutboxRow[]) =>
        reviewSourcesOf({
            stored: null,
            verdictRows: rows,
            resolutionRows: [],
            here: HERE,
        });

    it("opens the asked Verdicts in order, leaving out an id nobody holds", () => {
        const sources = sourcesOf(
            row("v1", PASS, "alice"),
            row("v2", LAND, "admin")
        );
        const opened = reviewVerdictsOf(
            sources,
            [verdictIdOf(LAND), "v1-unknown", verdictIdOf(PASS)],
            nicknameOf
        );
        expect(opened.map((v) => v.verdictId)).toEqual([
            verdictIdOf(LAND),
            verdictIdOf(PASS),
        ]);
    });

    it("concedes to the model's move: a corrected Verdict, the old one rejected with the reason", () => {
        const sources = sourcesOf(row("v1", PASS, "alice"));
        const concession = concessionAgainst(sources, {
            verdictId: verdictIdOf(PASS),
            rightIndexes: [1],
            reason: "  Bolt kills the blocker first  ",
        });
        if (typeof concession === "string") throw new Error(concession);
        expect(concession.corrected.answer).toEqual({
            kind: "right",
            rightIndexes: [1],
        });
        expect(concession.correctedId).toBe(verdictIdOf(BOLT));
        expect(concession.positionKey).toBe(KEY);
        expect(concession.rejected).toEqual([
            {
                verdictId: verdictIdOf(PASS),
                reason: "Bolt kills the blocker first",
            },
        ]);
    });

    it("decides over every explicit Verdict at the position, and accepts one already given", () => {
        const sources = sourcesOf(
            row("v1", PASS, "alice"),
            row("v2", BOLT, "bob"),
            row("v3", LAND, "carol")
        );
        const concession = concessionAgainst(sources, {
            verdictId: verdictIdOf(PASS),
            rightIndexes: [1],
            reason: "r",
        });
        if (typeof concession === "string") throw new Error(concession);
        expect(concession.rejected.map((r) => r.verdictId)).toEqual(
            [verdictIdOf(PASS), verdictIdOf(LAND)].sort()
        );
    });

    it("at a resolved position, rejects the accepted Verdict once, not twice", () => {
        const resolution: ResolutionOutboxRow = {
            _id: "r1",
            positionKey: KEY,
            resolutionId: "unused-by-the-read",
            acceptedVerdictId: verdictIdOf(PASS),
            rejected: [{ verdictId: verdictIdOf(LAND), reason: "slow" }],
            resolverAuthor: "local-3210:admin",
            createdAt: 200,
            deployment: HERE.name,
            deploymentKind: "local",
        };
        const sources = reviewSourcesOf({
            stored: null,
            verdictRows: [row("v1", PASS, "alice"), row("v2", LAND, "bob")],
            resolutionRows: [resolution],
            here: HERE,
        });
        const concession = concessionAgainst(sources, {
            verdictId: verdictIdOf(PASS),
            rightIndexes: [1],
            reason: "r",
        });
        if (typeof concession === "string") throw new Error(concession);
        expect(concession.rejected.map((r) => r.verdictId)).toEqual(
            [verdictIdOf(PASS), verdictIdOf(LAND)].sort()
        );
    });

    it("refuses no reason, a move off the list, the same answer, and an unknown Verdict", () => {
        const sources = sourcesOf(row("v1", PASS, "alice"));
        const draft = {
            verdictId: verdictIdOf(PASS),
            rightIndexes: [1],
            reason: "r",
        };
        expect(concessionAgainst(sources, { ...draft, reason: " " })).toMatch(
            /Say why/
        );
        expect(
            concessionAgainst(sources, { ...draft, rightIndexes: [3] })
        ).toMatch(/not one of the position's 3 candidates/);
        expect(
            concessionAgainst(sources, { ...draft, rightIndexes: [0] })
        ).toMatch(/already names the model's move/);
        expect(
            concessionAgainst(sources, { ...draft, verdictId: "v1-x" })
        ).toMatch(/no explicit Verdict/);
    });

    it("refuses a Minimal Pair member", () => {
        const anchor: VerdictJudgement = {
            ...POSITION,
            answer: { kind: "forbidden", forbiddenIndexes: [1] },
            classification: {
                kind: "conditional",
                discriminant: { kind: "step", detail: "end step" },
            },
        };
        const half: VerdictJudgement = {
            ...POSITION,
            spec: { ...POSITION.spec, turn: 2 },
            answer: { kind: "right", rightIndexes: [1] },
            pairOf: {
                anchorId: verdictIdOf(anchor),
                discriminant: { kind: "step", detail: "end step" },
            },
        };
        const sources = sourcesOf(row("v1", anchor, "alice"), {
            ...row("v2", half, "alice"),
            positionKey: positionKeyOf(half),
        });
        for (const verdictId of [verdictIdOf(anchor), verdictIdOf(half)]) {
            expect(
                concessionAgainst(sources, {
                    verdictId,
                    rightIndexes: [2],
                    reason: "r",
                })
            ).toMatch(/Minimal Pair member/);
        }
    });
});

describe('"both stand" against the Verdict on record (PRD issue #11330 story 5)', () => {
    const sourcesOf = (...rows: OutboxRow[]) =>
        reviewSourcesOf({
            stored: null,
            verdictRows: rows,
            resolutionRows: [],
            here: HERE,
        });

    it("attests the same judgement, so the same id, with the model's move accepted", () => {
        const sources = sourcesOf(row("v1", PASS, "alice"));
        const stand = bothStandAgainst(sources, {
            verdictId: verdictIdOf(PASS),
            acceptedIndexes: [2, 1, 2],
        });
        if (typeof stand === "string") throw new Error(stand);
        expect(verdictIdOf(stand.judgement)).toBe(verdictIdOf(PASS));
        expect(stand.positionKey).toBe(KEY);
        expect(stand.acceptedIndexes).toEqual([1, 2]);
        expect(stand.reading).toEqual({
            grade: "preferred",
            acceptedIndexes: [1, 2],
        });
    });

    it("reads Indifferent when the answer forbids exactly the model's move: every move stands", () => {
        const forbidding: VerdictJudgement = {
            ...POSITION,
            answer: { kind: "forbidden", forbiddenIndexes: [0] },
        };
        const sources = sourcesOf(row("v2", forbidding, "alice"));
        const stand = bothStandAgainst(sources, {
            verdictId: verdictIdOf(forbidding),
            acceptedIndexes: [0],
        });
        if (typeof stand === "string") throw new Error(stand);
        expect(verdictIdOf(stand.judgement)).toBe(verdictIdOf(forbidding));
        expect(stand.reading).toEqual({ grade: "indifferent" });
    });

    it("refuses the move on record, a move off the list, a forbidden move other than the model's and an unknown Verdict", () => {
        const forbidding: VerdictJudgement = {
            ...POSITION,
            answer: { kind: "forbidden", forbiddenIndexes: [0] },
        };
        const sources = sourcesOf(
            row("v1", PASS, "alice"),
            row("v2", forbidding, "alice")
        );
        const draft = { verdictId: verdictIdOf(PASS), acceptedIndexes: [1] };
        expect(
            bothStandAgainst(sources, { ...draft, acceptedIndexes: [0] })
        ).toMatch(/the preferred move itself/);
        expect(
            bothStandAgainst(sources, { ...draft, acceptedIndexes: [3] })
        ).toMatch(/not one of the position's 3 candidates/);
        expect(
            bothStandAgainst(sources, { ...draft, acceptedIndexes: [] })
        ).toMatch(/not one of the position's 3 candidates/);
        expect(
            bothStandAgainst(sources, {
                ...draft,
                verdictId: verdictIdOf(forbidding),
            })
        ).toMatch(/every move it names wrong/);
        // Two moves forbidden, one accepted: no grade says "this wrong move is
        // fine, that one is not".
        const forbiddingTwo: VerdictJudgement = {
            ...POSITION,
            answer: { kind: "forbidden", forbiddenIndexes: [0, 1] },
        };
        expect(
            bothStandAgainst(sourcesOf(row("v3", forbiddingTwo, "alice")), {
                verdictId: verdictIdOf(forbiddingTwo),
                acceptedIndexes: [0],
            })
        ).toMatch(/every move it names wrong/);
        expect(
            bothStandAgainst(sources, { ...draft, verdictId: "v1-x" })
        ).toMatch(/no explicit Verdict/);
    });
});
