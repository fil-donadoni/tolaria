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
    /** Mulligans the bot has taken (default: what the bottoming implies). */
    mulligansTaken?: number;
}): GameState {
    const bottoming = opts.bottomCount !== undefined;
    const mulligan: MulliganState = {
        mulligansTaken: [0, opts.mulligansTaken ?? opts.bottomCount ?? 0],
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
    for (const [bottomCount, mulligansTaken] of [
        [undefined, 0],
        [undefined, 2],
        [2, 2],
    ] as const) {
        const window = bottomCount === undefined ? "declaration" : "bottoming";
        it(`at the ${window} after ${mulligansTaken} mulligans: the live window, the entry and its rebuild read one spot and one vector`, () => {
            const state = liveWindow({
                botStarts: false,
                bottomCount,
                mulligansTaken,
            });
            const spot = mulliganSpotOfState(state, BOT, DECK_KNOWLEDGE);
            expect(spot).toEqual({
                hand: HAND,
                deck: DECK,
                onThePlay: false,
                bottomCount: bottomCount ?? 0,
                mulligansTaken,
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
            mulligansTaken: 0,
        });
        // Keep changes nothing; a mulligan changes the board.
        expect(decl.candidates[0]).toEqual(decl.position);
        expect(decl.candidates[1]).not.toEqual(decl.position);
        const bottoms = mulliganVectors({
            hand: HAND,
            deck: DECK,
            onThePlay: true,
            bottomCount: 1,
            mulligansTaken: 1,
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

describe("the other seat's list rides the spot, where the level grants it (issue #3610)", () => {
    // Twelve Urza lands: each waits for the other two (ADR 0192, Amendment
    // VI — the other seat's Deck Needs, read from its list).
    const OPP_DECK = [
        ...Array<string>(4).fill("Urza's Tower"),
        ...Array<string>(4).fill("Urza's Mine"),
        ...Array<string>(4).fill("Urza's Power Plant"),
    ];
    const BOTH = [
        ...DECK_KNOWLEDGE,
        {
            playerId: HUMAN,
            cardIds: OPP_DECK.map((name) => getCardByName(name).id),
        },
    ];

    it("the live window, the entry and its rebuild carry both lists and read the opp Needs", () => {
        const state = liveWindow({ botStarts: true });
        const spot = mulliganSpotOfState(state, BOT, BOTH);
        expect(spot?.opponentDeck).toEqual(OPP_DECK);
        if (!spot) throw new Error("unreachable");
        expect(mulliganPosition(spot).deckKnowledge).toEqual([
            { seat: "me", cards: DECK },
            { seat: "opp", cards: OPP_DECK },
        ]);

        const question = playbookQuestionOf({
            state: projectPublicState(state, 1, BOT),
            botId: BOT,
            deckKnowledge: BOTH,
        });
        if (!question) throw new Error("unreachable");
        const vectors = mulliganVectors(spot);
        expect(question.request.position).toEqual(vectors.position);
        expect(new Map(vectors.position).get("need.requirements.opp")).toBe(3);

        const lowered = playbookEntryOf(verdictOf(spot, 0), {
            source: { id: "owner", kind: "owner" },
            catalogueVersion: "test",
        });
        if (!("entry" in lowered)) throw new Error(lowered.refused);
        const { entry } = lowered;
        expect(
            mulliganSpotOf(
                entry.position,
                entry.candidates.map((c) => c.key)
            )
        ).toEqual(spot);
        expect(entry.vectors).toEqual(vectors);
        expect(rebuildEntryVectors(entry)).toEqual(vectors);
    });

    it("a level that grants only the Bot's own list records only its own", () => {
        const spot = mulliganSpotOfState(
            liveWindow({ botStarts: true }),
            BOT,
            DECK_KNOWLEDGE
        );
        if (!spot) throw new Error("unreachable");
        expect(spot.opponentDeck).toBeUndefined();
        expect(mulliganPosition(spot).deckKnowledge).toEqual([
            { seat: "me", cards: DECK },
        ]);
        expect(
            new Map(mulliganVectors(spot).position).get("need.requirements.opp")
        ).toBeUndefined();
    });
});

describe("likeness reads the situation of the hand, not the hand alone (issue #12138)", () => {
    const DECLARATION: MulliganSpot = {
        hand: HAND,
        deck: DECK,
        onThePlay: true,
        bottomCount: 0,
        mulligansTaken: 0,
    };
    const count = (
        vector: readonly (readonly [string, number])[],
        column: string
    ) => vector.find(([name]) => name === column)?.[1] ?? 0;

    it("one hand on the play and on the draw reads two position vectors (CR 103.1)", () => {
        const play = mulliganVectors(DECLARATION).position;
        const draw = mulliganVectors({
            ...DECLARATION,
            onThePlay: false,
        }).position;
        expect(draw).not.toEqual(play);
        const turnHolder = (vector: typeof play) =>
            vector
                .map(([name]) => name)
                .filter((name) => name.startsWith("step."))
                .map((name) => name.split(".").pop());
        expect(turnHolder(play)).toEqual(["self"]);
        expect(turnHolder(draw)).toEqual(["opp"]);
    });

    it("one hand after no, one and two mulligans reads three position vectors, and the position records the count (CR 103.5)", () => {
        const spots = [0, 1, 2].map((mulligansTaken) => ({
            ...DECLARATION,
            mulligansTaken,
        }));
        const vectors = spots.map((spot) => mulliganVectors(spot).position);
        expect(vectors.map((v) => count(v, "mulligans.self"))).toEqual([
            0, 1, 2,
        ]);
        // The count is the only thing that separates them.
        for (const vector of vectors) {
            expect(
                vector.filter(([name]) => name !== "mulligans.self")
            ).toEqual(vectors[0]);
        }
        expect(
            spots.map((spot) => mulliganPosition(spot).spec.mulligansTaken)
        ).toEqual([undefined, { me: 1 }, { me: 2 }]);
    });

    it("the mulligan candidate's after-state has taken one more; keeping takes none (CR 103.5)", () => {
        const { candidates } = mulliganVectors({
            ...DECLARATION,
            mulligansTaken: 1,
        });
        expect(candidates.map((v) => count(v, "mulligans.self"))).toEqual([
            1, 2,
        ]);
        // Bottoming settles the mulligans taken; it takes none.
        const bottoms = mulliganVectors({
            ...DECLARATION,
            bottomCount: 2,
            mulligansTaken: 2,
        }).candidates;
        for (const after of bottoms) {
            expect(count(after, "mulligans.self")).toBe(2);
        }
    });

    it("an entry stored before the count was recorded rebuilds: none taken at the declaration, the bottomed cards at the bottoming", () => {
        for (const bottomCount of [0, 2]) {
            const spot: MulliganSpot = {
                ...DECLARATION,
                bottomCount,
                mulligansTaken: bottomCount,
            };
            const lowered = playbookEntryOf(verdictOf(spot, 1), {
                source: { id: "owner", kind: "owner" },
                catalogueVersion: "test",
            });
            if (!("entry" in lowered)) throw new Error(lowered.refused);
            const { mulligansTaken: _, ...spec } = lowered.entry.position.spec;
            const stored = {
                ...lowered.entry,
                position: { ...lowered.entry.position, spec },
            };
            expect(rebuildEntryVectors(stored)).toEqual(mulliganVectors(spot));
        }
    });
});
