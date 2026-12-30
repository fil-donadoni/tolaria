// A spell target bounded by a count of the controller's permanents (issue
// #15326): "When this creature enters, counter target spell with mana value X
// or less, where X is the number of Faeries you control" (Spellstutter
// Sprite). The count is read as the triggered ability's target is chosen
// (CR 603.3d), the source counting itself, and again as it resolves
// (CR 608.2b).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { finalizeTargetSelection } from "../../game";
import { projectPublicState } from "../../gameProjections";
import { resolveTopOfStack, type GameState } from "../state";

const SPRITE_ID = "test-15326-sprite";
const ORACLE =
    "When this creature enters, counter target spell with mana value X or less, where X is the number of Faeries you control.";

const SPRITE: CardDefinition = {
    id: SPRITE_ID,
    name: "Stutter Faerie",
    rarity: "common",
    manaCost: { X: 1, U: 1 },
    types: ["Creature"],
    subtypes: ["Faerie", "Wizard"],
    power: 1,
    toughness: 1,
    triggerDescriptors: [
        {
            id: "stutter-faerie-trigger",
            oracleText: ORACLE,
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: "spell",
                count: 1,
                mvFilter: {
                    max: { controlledCount: { subtypes: ["Faerie"] } },
                },
            },
            effects: [{ op: "counter", target: { target: 0 } }],
        },
    ],
};

const sorcery = (id: string, generic: number) => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { X: generic, R: 1 },
        types: ["Sorcery"],
    });
    return id;
};
const MV1 = sorcery("test-15326-mv1", 0);
const MV2 = sorcery("test-15326-mv2", 1);
const MV3 = sorcery("test-15326-mv3", 2);

const FAERIE = "test-15326-faerie";
registerTokenDefinition({
    id: FAERIE,
    name: FAERIE,
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Creature"],
    subtypes: ["Faerie"],
    power: 1,
    toughness: 1,
});

/** Opponent spells MV1, MV2, MV3 on the stack, one other Faerie under p1's
 *  control, and the Sprite resolving on top: its trigger is then choosing a
 *  target, with two Faeries (itself and the other) on p1's battlefield. */
function enter(): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(FAERIE, { id: "pal", controllerId: "p1" }),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    for (const [def, id] of [
        [MV1, "one"],
        [MV2, "two"],
        [MV3, "three"],
    ] as const) {
        pushSpell(state, def, "p2").id = id;
    }
    pushSpell(state, SPRITE_ID, "p1").id = "sprite";
    resolveTopOfStack(state);
    return state;
}

function choose(state: GameState, id: string): void {
    state.pendingTarget!.selected = [{ type: "spell", id } as never];
    finalizeTargetSelection(
        state,
        state.pendingTarget!,
        state.pendingTarget!.playerId
    );
}

const onStack = (state: GameState, id: string) =>
    state.stack.some((s) => s.id === id);

describe("a mana value bounded by the permanents its controller controls (CR 603.3d, CR 608.2b, issue #15326)", () => {
    it("counts the Faeries as the target is chosen, the source included", () => {
        withTemporaryDefinition(SPRITE, () => {
            const state = enter();
            expect(state.pendingTarget?.mvFilter).toEqual({ max: 2 });
            // The client reads the bound as a plain number.
            expect(
                projectPublicState(state, 1, "p1").pendingTarget?.mvFilter
            ).toEqual({ max: 2 });
        });
    });

    it("a spell within the count is countered", () => {
        withTemporaryDefinition(SPRITE, () => {
            const state = enter();
            choose(state, "two");
            resolveTopOfStack(state);
            expect(onStack(state, "two")).toBe(false);
            expect(state.players[1]!.graveyard.map((c) => c.id)).toContain(
                "two"
            );
        });
    });

    it("a Faerie that leaves before resolution makes the target illegal (CR 608.2b)", () => {
        withTemporaryDefinition(SPRITE, () => {
            const state = enter();
            choose(state, "two");
            const p1 = state.players[0]!;
            p1.battlefield = p1.battlefield.filter((c) => c.id !== "pal");
            resolveTopOfStack(state);
            expect(onStack(state, "two")).toBe(true);
        });
    });
});
