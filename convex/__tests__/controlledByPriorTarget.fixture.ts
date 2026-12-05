// Shared board for the cross-slot controller directive (CR 601.2c, issue
// #11230): a two-group spell — "target player or planeswalker", then "target
// creature that player or that planeswalker's controller controls" — and a
// board where each player has a creature and p2 a planeswalker. Read by the
// GRE / game.ts test, the Bot enumerator test and the client full-path test.

import type { CardDefinition } from "../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import type { GameState } from "../gre/state";
import { getDefinition } from "../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

/** Sorin, Lord of Innistrad — any planeswalker serves. */
export const SORIN = "27bb371f-d49f-41bd-bbe0-d5e1e2067e36";

/** A Searing Blaze-shaped instant (its landfall rider left out). */
export const CROSS_SLOT_BLAZE: CardDefinition = {
    id: "test-cross-slot-blaze",
    rarity: "common",
    name: "Test Cross-Slot Blaze",
    oracleText:
        "Test Cross-Slot Blaze deals 1 damage to target player or planeswalker and 1 damage to target creature that player or that planeswalker's controller controls.",
    manaCost: { R: 1 },
    types: ["Instant"],
    targetRequirement: { type: ["player", "Planeswalker"], count: 1 },
    additionalTargetRequirements: [
        { type: "Creature", count: 1, controlledByPriorTarget: true },
    ],
    effects: [
        { op: "dealDamage", amount: 1, to: { target: 0 } },
        { op: "dealDamage", amount: 1, to: { target: 1 } },
    ],
};

/** p1 holds the spell and {R} and controls `my-bear`; p2 controls
 *  `their-bear` and the planeswalker `sorin`. */
export function crossSlotBlazeBoard(): GameState {
    const bear = grizzlyBears().id;
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(CROSS_SLOT_BLAZE.id, {
                        id: "blaze",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    makeInstance(bear, {
                        id: "my-bear",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
                manaPool: { W: 0, U: 0, B: 0, R: 1, G: 0, C: 0 },
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(bear, {
                        id: "their-bear",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                    makeInstance(SORIN, {
                        id: "sorin",
                        controllerId: "p2",
                        ownerId: "p2",
                        counters: { loyalty: 3 },
                    }),
                ],
            }),
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}
