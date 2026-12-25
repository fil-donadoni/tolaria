// Statics over what a player controls — "as long as you control a token",
// "creatures you control get +2/+2 as long as you control ten or more lands",
// "gets +1/+0 for each other Rat you control" (CR 611.3a, CR 613.4c) — and the
// entry "tapped if it's not your turn" (CR 614.1d). Issue #14042.

import { describe, expect, it } from "vitest";
import { expandCompiledStatics } from "../../cards/compiledStatics";
import { withTemporaryDefinition } from "../../cards/registry";
import { getCardByName } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getEffectivePower, getEffectiveToughness } from "../layers";
import {
    beginApplyingStaticEffects,
    createTokenPermanents,
    getPlayer,
    recomputeContinuousEffects,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

const RAT = {
    name: "Test Rat",
    types: ["Creature"],
    subtypes: ["Rat"],
    power: 2,
    toughness: 3,
    manaCost: { B: 1 },
};
const define = (id: string, over: object): CardDefinition =>
    expandCompiledStatics({ ...RAT, id, ...over } as unknown as CardDefinition);

const FOREST = getCardByName("Forest").id;
const BEARS = getCardByName("Grizzly Bears").id;

const rat = (defId: string, id: string, controllerId = "p1") =>
    makeInstance(defId, {
        id,
        controllerId,
        ownerId: controllerId,
        types: ["Creature"],
        subtypes: ["Rat"],
        power: 2,
        toughness: 3,
    });

function board(
    source: CardInstanceState,
    mine: CardInstanceState[] = [],
    theirs: CardInstanceState[] = []
): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [source, ...mine] }),
            makePlayer("p2", { battlefield: theirs }),
        ],
    });
    beginApplyingStaticEffects(state, source);
    return state;
}

const find = (state: GameState, id: string) =>
    state.players.flatMap((p) => p.battlefield).find((c) => c.id === id)!;
const size = (state: GameState, id: string) => {
    recomputeContinuousEffects(state);
    const card = find(state, id);
    return [getEffectivePower(state, card), getEffectiveToughness(state, card)];
};

describe("'as long as you control a token' (CR 611.3a, CR 111.1)", () => {
    const condition = {
        kind: "controls",
        filter: { isToken: true },
        atLeast: 1,
    };
    const DRUID = define("test-14042-token", {
        compiledStaticEffects: [
            {
                kind: "pt-buff",
                appliesTo: "self",
                power: 2,
                toughness: 0,
                condition,
            },
            {
                kind: "keyword-grant",
                appliesTo: "self",
                keyword: "trample",
                condition,
            },
        ],
    });
    const token = (state: GameState, controllerId: string) =>
        createTokenPermanents(
            state,
            {
                name: "Soldier",
                types: ["Creature"],
                subtypes: ["Soldier"],
                colors: ["W"],
                power: 1,
                toughness: 1,
            },
            controllerId
        );
    const tramples = (state: GameState) => {
        recomputeContinuousEffects(state);
        return find(state, "druid").staticAbilities.includes("trample");
    };

    it("turns on with its controller's token, never the opponent's, and off with it", () => {
        withTemporaryDefinition(DRUID, () => {
            // A nontoken creature beside it is no token.
            const state = board(rat(DRUID.id, "druid"), [
                makeInstance(BEARS, { id: "bears" }),
            ]);
            expect([size(state, "druid"), tramples(state)]).toEqual([
                [2, 3],
                false,
            ]);
            token(state, "p2");
            expect(tramples(state)).toBe(false);
            token(state, "p1");
            expect([size(state, "druid"), tramples(state)]).toEqual([
                [4, 3],
                true,
            ]);
            const p1 = getPlayer(state, "p1");
            p1.battlefield = p1.battlefield.filter((c) => c.isToken !== true);
            expect([size(state, "druid"), tramples(state)]).toEqual([
                [2, 3],
                false,
            ]);
        });
    });
});

describe("a team buff behind a count of lands (CR 611.3a)", () => {
    const TURTLE = define("test-14042-lands", {
        compiledStaticEffects: [
            {
                kind: "pt-buff",
                filter: { types: ["Creature"], controllerRelation: "you" },
                power: 2,
                toughness: 2,
                condition: {
                    kind: "controls",
                    filter: { types: ["Land"] },
                    atLeast: 10,
                },
            },
        ],
    });
    const lands = (count: number) =>
        Array.from({ length: count }, (_, i) =>
            makeInstance(FOREST, { id: `land${i}` })
        );

    it("is off at nine lands and on at ten, for its controller's creatures alone", () => {
        withTemporaryDefinition(TURTLE, () => {
            const build = (count: number) =>
                board(
                    rat(TURTLE.id, "turtle"),
                    [makeInstance(BEARS, { id: "bears" }), ...lands(count)],
                    [
                        makeInstance(BEARS, {
                            id: "theirs",
                            controllerId: "p2",
                            ownerId: "p2",
                        }),
                    ]
                );
            const nine = build(9);
            expect(size(nine, "turtle")).toEqual([2, 3]);
            expect(size(nine, "bears")).toEqual([2, 2]);
            const ten = build(10);
            expect(size(ten, "turtle")).toEqual([4, 5]);
            expect(size(ten, "bears")).toEqual([4, 4]);
            expect(size(ten, "theirs")).toEqual([2, 2]);
        });
    });
});

describe("'gets +1/+0 for each other Rat you control' (CR 613.4c)", () => {
    const STALKER = define("test-14042-count", {
        compiledStaticEffects: [
            {
                kind: "pt-buff",
                appliesTo: "self",
                power: 1,
                toughness: 0,
                count: {
                    kind: "controlled-permanents",
                    filter: {
                        subtypes: ["Rat"],
                        excludeSource: true,
                        controllerRelation: "you",
                    },
                },
            },
        ],
    });
    const PLAIN = define("test-14042-plain-rat", {});

    it("counts the other Rats its controller controls, and reads the controller, not the owner", () => {
        withTemporaryDefinition(STALKER, () =>
            withTemporaryDefinition(PLAIN, () => {
                const alone = board(
                    rat(STALKER.id, "stalker"),
                    [makeInstance(BEARS, { id: "bears" })],
                    [rat(PLAIN.id, "theirs", "p2")]
                );
                expect(size(alone, "stalker")).toEqual([2, 3]);

                const pack = board(rat(STALKER.id, "stalker"), [
                    rat(PLAIN.id, "r1"),
                    rat(PLAIN.id, "r2"),
                ]);
                expect(size(pack, "stalker")).toEqual([4, 3]);
                // CR 109.5 — "you" is the source's controller, not its owner.
                const stolen = rat(STALKER.id, "stalker", "p2");
                stolen.ownerId = "p1";
                const taken = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                rat(PLAIN.id, "r1"),
                                rat(PLAIN.id, "r2"),
                            ],
                        }),
                        makePlayer("p2", {
                            battlefield: [stolen, rat(PLAIN.id, "r3", "p2")],
                        }),
                    ],
                });
                beginApplyingStaticEffects(taken, stolen);
                expect(size(taken, "stalker")).toEqual([3, 3]);
            })
        );
    });
});

describe("'enters tapped if it's not your turn' (CR 614.1d)", () => {
    const CRAB = define("test-14042-crab", {
        entersTappedUnlessYourTurn: true,
    });

    it.each([
        ["p1", false],
        ["p2", true],
    ])("active player %s: tapped %s", (activePlayerId, tapped) => {
        withTemporaryDefinition(CRAB, () => {
            const state = makeState({ activePlayerId });
            pushSpell(state, CRAB.id, "p1");
            resolveTopOfStack(state);
            const [crab] = getPlayer(state, "p1").battlefield;
            expect(crab?.isTapped).toBe(tapped);
        });
    });
});
