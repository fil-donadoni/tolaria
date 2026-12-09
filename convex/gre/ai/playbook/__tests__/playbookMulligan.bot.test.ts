// The opening hand as a Playbook question (ADR 0187, issue #12022): the
// position and its candidates are written by card NAME and seat, never by
// instance id, and one spot reads one vector whether the Bot asks it of a
// live window or an entry rebuilds it from its stored position.
//
// CR 103.1 — the starting player takes the first turn (on the play).
// CR 103.5 — the London mulligan: declare, then bottom one card per mulligan.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../../../gameProjections";
import type { Phase } from "../../../types";
import type { GameState, MulliganState } from "../../../state";
import { playbookEntryOf, rebuildEntryVectors } from "../entry";
import {
    mulliganPosition,
    mulliganSpotOf,
    mulliganSpotOfState,
    mulliganVectors,
    mulliganVerdictCandidates,
} from "../mulligan";
import {
    mulliganBottomIds,
    mulliganCandidateKey,
    mulliganCandidateOfKey,
    mulliganCandidates,
    type MulliganSpot,
} from "../mulliganCandidates";
import { playbookQuestionOf } from "../question";
import type { Verdict } from "../../verdicts/types";

const HUMAN = "u1-p1";
const BOT = "u1-p2";

const HAND = [
    "Forest",
    "Lightning Bolt",
    "Forest",
    "Grizzly Bears",
    "Mountain",
    "Lightning Bolt",
    "Llanowar Elves",
];
const DECK = [
    ...HAND,
    "Forest",
    "Mountain",
    "Grizzly Bears",
    "Llanowar Elves",
    "Mountain",
];

/** A live MULLIGAN window owed to the bot, its hand `HAND` with instance ids
 *  `bot-<i>`. `bottomCount` opens the bottoming window instead. */
function liveWindow(opts: {
    botStarts: boolean;
    bottomCount?: number;
}): GameState {
    const bottoming = opts.bottomCount !== undefined;
    const mulligan: MulliganState = {
        mulligansTaken: [0, opts.bottomCount ?? 0],
        declarations: [null, null],
        locked: [true, bottoming],
        declaringPlayerId: bottoming ? "" : BOT,
        bottoming,
    };
    const state = makeState({
        players: [
            makePlayer(HUMAN, { hand: [], library: [] }),
            makePlayer(BOT, {
                hand: HAND.map((name, i) =>
                    makeInstance(getCardByName(name).id, {
                        id: `bot-${i}`,
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "hand",
                    })
                ),
                library: [],
            }),
        ],
        phase: "MULLIGAN" as Phase,
        activePlayerId: opts.botStarts ? BOT : HUMAN,
        priorityPlayerId: BOT,
        mulligan,
    });
    if (bottoming) {
        state.pendingChoices = [
            {
                id: "mull-bottom",
                kind: "mulligan-bottom",
                playerId: BOT,
                count: opts.bottomCount,
            } as never,
        ];
    }
    return state;
}

const DECK_KNOWLEDGE = [
    { playerId: BOT, cardIds: DECK.map((name) => getCardByName(name).id) },
];

function verdictOf(spot: MulliganSpot, right: number): Verdict {
    return {
        id: "mulligan-test",
        ...mulliganPosition(spot),
        candidates: mulliganVerdictCandidates(spot),
        answer: { kind: "right", rightIndexes: [right] },
        author: "test",
        createdAt: "2026-12-09",
        source: "authored",
    };
}

describe("the mulligan candidates, by name (CR 103.5)", () => {
    it("offers keep then mulligan at the declaration — the real Moves' keys", () => {
        const keys = mulliganCandidates({ hand: HAND, bottomCount: 0 }).map(
            mulliganCandidateKey
        );
        expect(keys).toEqual([
            JSON.stringify({ kind: "mulligan", decision: "keep" }),
            JSON.stringify({ kind: "mulligan", decision: "mull" }),
        ]);
    });

    it("offers each distinct multiset of names at the bottoming, once", () => {
        const one = mulliganCandidates({ hand: HAND, bottomCount: 1 });
        // Five distinct names: two Forests are one way of bottoming a Forest.
        expect(one).toEqual([
            { kind: "mulligan-bottom", cards: ["Forest"] },
            { kind: "mulligan-bottom", cards: ["Grizzly Bears"] },
            { kind: "mulligan-bottom", cards: ["Lightning Bolt"] },
            { kind: "mulligan-bottom", cards: ["Llanowar Elves"] },
            { kind: "mulligan-bottom", cards: ["Mountain"] },
        ]);
        const two = mulliganCandidates({ hand: HAND, bottomCount: 2 });
        // 5 pairs of one name with itself where held twice (Forest, Bolt)
        // + C(5, 2) pairs of two names.
        expect(two).toHaveLength(2 + 10);
        expect(two).toContainEqual({
            kind: "mulligan-bottom",
            cards: ["Forest", "Forest"],
        });
        expect(two).not.toContainEqual({
            kind: "mulligan-bottom",
            cards: ["Mountain", "Mountain"],
        });
    });

    it("reads a key back, and lowers a bottoming by name to this hand's ids", () => {
        for (const candidate of mulliganCandidates({
            hand: HAND,
            bottomCount: 2,
        })) {
            expect(
                mulliganCandidateOfKey(mulliganCandidateKey(candidate))
            ).toEqual(candidate);
        }
        const hand = HAND.map((name, i) => ({ id: `bot-${i}`, name }));
        expect(mulliganBottomIds(hand, ["Forest", "Forest"])).toEqual([
            "bot-0",
            "bot-2",
        ]);
        expect(mulliganBottomIds(hand, ["Mountain", "Mountain"])).toBeNull();
    });
});

describe("the mulligan position round-trips through the question and the entry (issue #12022)", () => {
    for (const bottomCount of [undefined, 2]) {
        const window = bottomCount === undefined ? "declaration" : "bottoming";
        it(`at the ${window}: the live window, the entry and its rebuild read one spot and one vector`, () => {
            const state = liveWindow({ botStarts: false, bottomCount });
            const spot = mulliganSpotOfState(state, BOT, DECK_KNOWLEDGE);
            expect(spot).toEqual({
                hand: HAND,
                deck: DECK,
                onThePlay: false,
                bottomCount: bottomCount ?? 0,
            });
            if (!spot) throw new Error("unreachable");

            // The question the Brain Worker asks, through the real wire
            // projection.
            const question = playbookQuestionOf({
                state: projectPublicState(state, 1, BOT),
                botId: BOT,
                deckKnowledge: DECK_KNOWLEDGE,
            });
            expect(question).not.toBeNull();
            if (!question) throw new Error("unreachable");
            const candidates = mulliganVerdictCandidates(spot);
            expect(question.keys).toEqual(candidates.map((c) => c.key));
            expect(question.request.kinds).toEqual(
                candidates.map(() =>
                    bottomCount === undefined ? "mulligan" : "mulligan-bottom"
                )
            );

            // The entry holding a judgement of that spot.
            const lowered = playbookEntryOf(verdictOf(spot, 1), {
                source: { id: "owner", kind: "owner" },
                catalogueVersion: "test",
            });
            if (!("entry" in lowered)) throw new Error(lowered.refused);
            const { entry } = lowered;
            expect(entry.decisionClass).toBe("mulligan");

            // By name and seat, never by instance id.
            expect(JSON.stringify(entry)).not.toMatch(/bot-\d/);
            expect(JSON.stringify(question.keys)).not.toMatch(/bot-\d/);
            expect(entry.position.seat).toBe("me");
            expect(
                mulliganSpotOf(
                    entry.position,
                    entry.candidates.map((c) => c.key)
                )
            ).toEqual(spot);

            // One spot, one vector: asked live, stored, and rebuilt.
            const vectors = mulliganVectors(spot);
            expect(question.request.position).toEqual(vectors.position);
            expect(question.request.candidates).toEqual(vectors.candidates);
            expect(entry.vectors).toEqual(vectors);
            expect(rebuildEntryVectors(entry)).toEqual(vectors);
        });
    }

    it("each candidate's after-state differs: keep leaves the hand, the others send cards away", () => {
        const decl = mulliganVectors({
            hand: HAND,
            deck: DECK,
            onThePlay: true,
            bottomCount: 0,
        });
        // Keep changes nothing; a mulligan changes the board.
        expect(decl.candidates[0]).toEqual(decl.position);
        expect(decl.candidates[1]).not.toEqual(decl.position);
        const bottoms = mulliganVectors({
            hand: HAND,
            deck: DECK,
            onThePlay: true,
            bottomCount: 1,
        });
        // Every bottoming sends a card away. (Two may read alike: the vector
        // reads a card's characteristics, and two basic lands can share
        // them — then the direction mapping ties to the lower index.)
        for (const after of bottoms.candidates) {
            expect(after).not.toEqual(bottoms.position);
        }
        const distinct = new Set(
            bottoms.candidates.map((v) => JSON.stringify(v))
        );
        expect(distinct.size).toBeGreaterThan(1);
    });

    it("asks nothing for a window the bot does not owe", () => {
        const state = liveWindow({ botStarts: true });
        state.mulligan!.declaringPlayerId = HUMAN;
        expect(mulliganSpotOfState(state, BOT, DECK_KNOWLEDGE)).toBeNull();
        expect(
            playbookQuestionOf({
                state: projectPublicState(state, 1, BOT),
                botId: BOT,
                deckKnowledge: DECK_KNOWLEDGE,
            })
        ).toBeNull();
    });
});
