// A held card's conditional clause (`if`) is checked when its instruction is
// followed, in the order written (CR 608.2c); in hand it is read on the board
// it is held against: the hand term (`cardValue` under `handLatentLens`, the
// lens `evaluate` prices a hand card with) asks the predicate of that board,
// with the held card moved where casting it puts it — onto its caster's
// battlefield for a permanent, off the hand either way. A condition false on
// the board prices its `then` branch at nothing; without a board the reading
// is the context-free one, the `then` branch at full value.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../../cards/registry";
import type { CardDefinition, EffectOp } from "../../../cards/types";
import { cardValue, handLatentLens } from "../../evaluate";
import type { CardInstanceState, GameState } from "../../state";

const BEARS: CardDefinition = {
    id: "held-condition-test:bears",
    name: "Held Condition Bears",
    rarity: "common",
    types: ["Creature"],
    subtypes: ["Bear"],
    manaCost: { G: 2 },
    power: 2,
    toughness: 2,
};

const LAND: CardDefinition = {
    id: "held-condition-test:land",
    name: "Held Condition Land",
    rarity: "common",
    types: ["Land"],
    subtypes: ["Desert"],
};

const FILLER: CardDefinition = {
    ...BEARS,
    id: "held-condition-test:filler",
    name: "Held Condition Filler",
};

const twoTokens: EffectOp = {
    op: "createToken",
    token: {
        name: "Fish",
        types: ["Creature"],
        subtypes: ["Fish"],
        power: 1,
        toughness: 1,
    },
    controller: "controller",
    count: 2,
};

/** "When this enters, create two 1/1 tokens if an opponent controls more
 *  creatures than you." */
const CREATURE_GATED: CardDefinition = {
    id: "held-condition-test:creature-gated",
    name: "Held Condition Creature",
    rarity: "common",
    types: ["Creature"],
    manaCost: { W: 2, X: 2 },
    power: 4,
    toughness: 5,
    triggerDescriptors: [
        {
            id: "held-condition-test:creature-gated-etb",
            oracleText: "When this enters, create two tokens if …",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: "battlefield",
                                controller: "opponent",
                                filter: { type: ["Creature"] },
                            },
                        },
                        op: "gt",
                        right: {
                            count: {
                                zone: "battlefield",
                                controller: "controller",
                                filter: { type: ["Creature"] },
                            },
                        },
                    },
                    then: [twoTokens],
                },
            ],
        },
    ],
} as CardDefinition;

/** "When this enters, draw a card if an opponent has more cards in hand
 *  than you." */
const HAND_GATED: CardDefinition = {
    ...CREATURE_GATED,
    id: "held-condition-test:hand-gated",
    name: "Held Condition Hand",
    triggerDescriptors: [
        {
            id: "held-condition-test:hand-gated-etb",
            oracleText: "When this enters, draw a card if …",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: { zone: "hand", controller: "opponent" },
                        },
                        op: "gt",
                        right: {
                            count: { zone: "hand", controller: "controller" },
                        },
                    },
                    then: [{ op: "draw", player: "controller", count: 3 }],
                },
            ],
        },
    ],
} as CardDefinition;

/** "Then if you control three or more Deserts, create two 1/1 tokens." */
const SORCERY_GATED: CardDefinition = {
    id: "held-condition-test:sorcery-gated",
    name: "Held Condition Sorcery",
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { G: 1, X: 4 },
    effects: [
        {
            op: "if",
            predicate: {
                left: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { subtype: "Desert" },
                    },
                },
                op: "ge",
                right: 3,
            },
            then: [twoTokens],
        },
    ],
};

const DEFS = [BEARS, LAND, FILLER, CREATURE_GATED, HAND_GATED, SORCERY_GATED];

function withDefs<T>(fn: () => T): T {
    return DEFS.reduceRight<() => T>(
        (inner, def) => () => withTemporaryDefinition(def, inner),
        fn
    )();
}

function inst(def: CardDefinition, owner: string, id: string) {
    return makeInstance(def.id, {
        id,
        ownerId: owner,
        controllerId: owner,
        zone: "battlefield",
    });
}

function many(def: CardDefinition, owner: string, n: number) {
    return Array.from({ length: n }, (_, i) =>
        inst(def, owner, `${owner}-${def.id}-${i}`)
    );
}

interface Board {
    myBattlefield?: CardInstanceState[];
    oppBattlefield?: CardInstanceState[];
    myHandExtra?: number;
    oppHand?: number;
}

/** The held card's hand-term worth on `board`, or context-free with no
 *  board when `board` is `undefined`. */
function heldWorth(def: CardDefinition, board: Board | undefined): number {
    const held: CardInstanceState = {
        ...makeInstance(def.id, {
            id: "held",
            ownerId: "p1",
            controllerId: "p1",
        }),
        zone: "hand",
    };
    const hand = (owner: string, n: number) =>
        Array.from({ length: n }, (_, i) => ({
            ...inst(FILLER, owner, `${owner}-hand-${i}`),
            zone: "hand" as const,
        }));
    const state: GameState = makeState({
        players: [
            makePlayer("p1", {
                hand: [held, ...hand("p1", board?.myHandExtra ?? 0)],
                battlefield: board?.myBattlefield ?? [],
            }),
            makePlayer("p2", {
                hand: hand("p2", board?.oppHand ?? 0),
                battlefield: board?.oppBattlefield ?? [],
            }),
        ],
    });
    const lens = board ? handLatentLens(state, "p1", held) : undefined;
    return cardValue(state, held, lens);
}

describe("a held card's `if`, checked when its instruction is followed (CR 608.2c), reads the board it is held against", () => {
    it("a sorcery's gated clause is worth less on a board where its condition is false", () => {
        withDefs(() => {
            const holds = heldWorth(SORCERY_GATED, {
                myBattlefield: many(LAND, "p1", 3),
            });
            const fails = heldWorth(SORCERY_GATED, {
                myBattlefield: many(LAND, "p1", 2),
            });
            expect(fails).toBeLessThan(holds);
        });
    });

    it("a creature's gated enters trigger is worth less when the condition is false", () => {
        withDefs(() => {
            const holds = heldWorth(CREATURE_GATED, {
                oppBattlefield: many(BEARS, "p2", 2),
            });
            const fails = heldWorth(CREATURE_GATED, {
                oppBattlefield: [],
            });
            expect(fails).toBeLessThan(holds);
        });
    });

    it("the held permanent counts on its own side: one opposing creature does not outnumber it once it enters", () => {
        withDefs(() => {
            const one = heldWorth(CREATURE_GATED, {
                oppBattlefield: many(BEARS, "p2", 1),
            });
            const none = heldWorth(CREATURE_GATED, { oppBattlefield: [] });
            const two = heldWorth(CREATURE_GATED, {
                oppBattlefield: many(BEARS, "p2", 2),
            });
            expect(one).toBeCloseTo(none, 6);
            expect(one).toBeLessThan(two);
        });
    });

    it("the held card has left its hand when the condition is checked", () => {
        withDefs(() => {
            // p1 holds only the card itself; p2 holds one card. Once cast,
            // p1's hand is empty and 1 > 0 holds.
            const holds = heldWorth(HAND_GATED, { oppHand: 1 });
            const fails = heldWorth(HAND_GATED, { oppHand: 1, myHandExtra: 1 });
            expect(fails).toBeLessThan(holds);
        });
    });

    it("with no board, the condition keeps its context-free reading: the gated clause at full value", () => {
        withDefs(() => {
            const free = heldWorth(SORCERY_GATED, undefined);
            const fails = heldWorth(SORCERY_GATED, {
                myBattlefield: many(LAND, "p1", 2),
            });
            expect(free).toBeGreaterThan(fails);
        });
    });
});
