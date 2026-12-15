// The `attacker-blocked-only-by` trigger condition (ADR 0182 §3): "Whenever
// this creature blocks a creature, if at least one other Wall creature is
// blocking that creature and no non-Wall creatures are blocking that creature"
// — Wall of Caltrops.
//
// CR 603.4 — an intervening "if": checked as the block is declared and again as
// the ability resolves. Both halves read the live block graph, so each case
// drives the EXPANDED ability through the real path: the descriptor goes
// through `expandCompiledTriggers`, `emitBlockersConfirmedEvents` raises one
// BLOCKERS_CONFIRMED per pair and puts the firings on the stack, and
// `resolveTopOfStack` re-checks the condition.

import { describe, expect, it } from "vitest";
import { emitBlockersConfirmedEvents } from "../../gre/phases";
import {
    regeneratePermanent,
    removePermanentFromCombat,
    removePermanentTo,
    resolveTopOfStack,
    type GameState,
} from "../../gre/state";
import {
    expandCompiledTriggers,
    type TriggerCondition,
} from "../compiledTriggers";
import {
    getCardByName,
    getDefinition,
    withTemporaryDefinition,
} from "../index";
import type { CardDefinition } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const BEARS_ID = getCardByName("Grizzly Bears")!.id;
const WALL_ID = getCardByName("Wall of Light")!.id;
const CALTROPS_ID = getCardByName("Wall of Caltrops")!.id;
const PROBE_ID = "test-12814-co-block-probe";
const ABILITY_ID = "test-12814-co-block";

const ONLY_WALLS: TriggerCondition = {
    kind: "attacker-blocked-only-by",
    filter: { types: ["Creature"], subtypes: ["Wall"] },
    othersAtLeast: 1,
};

/** A Wall carrying ONE "blocks a creature" descriptor: gain 1 life. */
function probe(): CardDefinition {
    return expandCompiledTriggers({
        ...getDefinition(WALL_ID),
        id: PROBE_ID,
        name: "Co-Block Probe",
        triggerDescriptors: [
            {
                id: ABILITY_ID,
                oracleText: "test co-block condition",
                head: { kind: "blocks", perPair: true },
                condition: ONLY_WALLS,
                effects: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ],
    });
}

interface Block {
    /** blocker id → [card id, the attackers it blocks]. */
    readonly blockers: Readonly<Record<string, readonly [string, string[]]>>;
    readonly bands?: string[][];
}

/** p2 attacks with two Bears, `a` and `b`; p1 blocks as `block` says. */
function declared(block: Block): GameState {
    const attackers = ["a", "b"].map((id) =>
        makeInstance(BEARS_ID, {
            id,
            controllerId: "p2",
            ownerId: "p2",
            isAttacking: true,
        })
    );
    const blockers = Object.entries(block.blockers).map(([id, [cardId]]) =>
        makeInstance(cardId, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            isBlocking: true,
        })
    );
    const state = makeState({
        activePlayerId: "p2",
        players: [
            makePlayer("p1", { battlefield: blockers }),
            makePlayer("p2", { battlefield: attackers }),
        ],
        phase: "DECLARE_BLOCKERS",
        combat: {
            attackerIds: ["a", "b"],
            confirmed: true,
            blockerAssignments: Object.fromEntries(
                Object.entries(block.blockers).map(([id, [, ids]]) => [id, ids])
            ),
            blockersConfirmed: true,
            ...(block.bands !== undefined
                ? {
                      bands: block.bands.map((memberIds, i) => ({
                          bandId: `band-${i}`,
                          memberIds,
                      })),
                  }
                : {}),
        },
    });
    emitBlockersConfirmedEvents(state);
    return state;
}

/** Firings on the stack, and the life gained once `respond` has happened and
 *  every one of them has resolved. */
function play(block: Block, respond: (state: GameState) => void = () => {}) {
    return withTemporaryDefinition(probe(), () => {
        const state = declared(block);
        const fired = state.stack.filter(
            (item) => item.triggeredAbilityId === ABILITY_ID
        ).length;
        const before = state.players[0].life;
        respond(state);
        while (state.stack.length > 0) resolveTopOfStack(state);
        return { fired, gained: state.players[0].life - before };
    });
}

const TWO_WALLS: Block = {
    blockers: { src: [PROBE_ID, ["a"]], wall: [WALL_ID, ["a"]] },
};

describe("attacker-blocked-only-by condition, as the block is declared (CR 603.4)", () => {
    it("fires and resolves when two Walls block the attacker", () => {
        expect(play(TWO_WALLS)).toEqual({ fired: 1, gained: 1 });
    });

    it("does not fire when the source blocks alone", () => {
        expect(play({ blockers: { src: [PROBE_ID, ["a"]] } }).fired).toBe(0);
    });

    it("does not fire when a non-Wall blocks beside the two Walls", () => {
        expect(
            play({
                blockers: {
                    ...TWO_WALLS.blockers,
                    bear: [BEARS_ID, ["a"]],
                },
            }).fired
        ).toBe(0);
    });

    it("reads only the creatures blocking the attacker this firing names (CR 509.3b)", () => {
        // The other Wall is on the other attacker.
        expect(
            play({
                blockers: { src: [PROBE_ID, ["a"]], wall: [WALL_ID, ["b"]] },
            }).fired
        ).toBe(0);
        // The non-Wall is.
        expect(
            play({
                blockers: {
                    ...TWO_WALLS.blockers,
                    bear: [BEARS_ID, ["b"]],
                },
            }).fired
        ).toBe(1);
        // The source blocks both; only `a` is co-blocked by Walls alone.
        expect(
            play({
                blockers: {
                    src: [PROBE_ID, ["a", "b"]],
                    wall: [WALL_ID, ["a", "b"]],
                    bear: [BEARS_ID, ["b"]],
                },
            }).fired
        ).toBe(1);
    });

    it("counts a creature blocking another member of the attacker's band (CR 702.22h)", () => {
        const bands = [["a", "b"]];
        expect(
            play({
                blockers: { src: [PROBE_ID, ["a"]], wall: [WALL_ID, ["b"]] },
                bands,
            })
        ).toEqual({ fired: 1, gained: 1 });
        expect(
            play({
                blockers: { ...TWO_WALLS.blockers, bear: [BEARS_ID, ["b"]] },
                bands,
            }).fired
        ).toBe(0);
    });
});

describe("attacker-blocked-only-by condition, again as it resolves (CR 603.4)", () => {
    it("does nothing once the other Wall has left the battlefield (CR 506.4)", () => {
        expect(
            play(TWO_WALLS, (state) => {
                removePermanentTo(state, "wall", "graveyard");
            })
        ).toEqual({ fired: 1, gained: 0 });
    });

    it("does nothing once the other Wall is removed from combat (CR 506.4)", () => {
        expect(
            play(TWO_WALLS, (state) => removePermanentFromCombat(state, "wall"))
        ).toEqual({ fired: 1, gained: 0 });
    });

    it("does nothing once the attacker has regenerated: nothing blocks it any more (CR 506.4)", () => {
        expect(
            play(TWO_WALLS, (state) =>
                regeneratePermanent(
                    state,
                    state.players[1].battlefield.find((c) => c.id === "a")!,
                    false
                )
            )
        ).toEqual({ fired: 1, gained: 0 });
    });

    it("does nothing once the other blocker is no longer a Wall", () => {
        expect(
            play(TWO_WALLS, (state) => {
                state.players[0].battlefield.find(
                    (c) => c.id === "wall"
                )!.subtypes = ["Bear"];
            })
        ).toEqual({ fired: 1, gained: 0 });
    });

    it("leaves out a blocker that is no longer a creature (CR 506.4)", () => {
        const threeWalls: Block = {
            blockers: { ...TWO_WALLS.blockers, third: [WALL_ID, ["a"]] },
        };
        const stopBeingCreature = (id: string) => (state: GameState) => {
            const card = state.players[0].battlefield.find((c) => c.id === id)!;
            card.types = ["Artifact"];
            card.subtypes = [];
        };
        expect(play(threeWalls, stopBeingCreature("third"))).toEqual({
            fired: 1,
            gained: 1,
        });
        expect(play(TWO_WALLS, stopBeingCreature("wall"))).toEqual({
            fired: 1,
            gained: 0,
        });
    });
});

describe("Wall of Caltrops", () => {
    /** Its banding after the block, when `respond` happens with the trigger on
     *  the stack. */
    const bands = (respond: (state: GameState) => void = () => {}) => {
        const state = declared({
            blockers: { src: [CALTROPS_ID, ["a"]], wall: [WALL_ID, ["a"]] },
        });
        expect(state.stack.length).toBe(1);
        respond(state);
        while (state.stack.length > 0) resolveTopOfStack(state);
        return state.players[0].battlefield
            .find((c) => c.id === "src")!
            .staticAbilities.includes("banding");
    };

    it("gains banding, unless the other Wall leaves before the trigger resolves", () => {
        expect(bands()).toBe(true);
        expect(
            bands((state) => {
                removePermanentTo(state, "wall", "graveyard");
            })
        ).toBe(false);
    });
});
