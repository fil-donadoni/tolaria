// CR 601.2c — "any number of target spells": an open-ended spell group may be
// announced with any subset of the legal spells, so the Bot's Move enumerator
// offers every size from the minimum up to the spells on the stack, each
// closed with a `confirmTargets` (no maximum is ever reached). Enumerating the
// minimum alone offered only the empty announcement, which dominance then
// pruned as a no-op: the card was never cast (issue #14431).
import { describe, it, expect } from "vitest";
import { enumerateMoves } from "../moves";
import { isDominatedNoOpMove } from "../ai/dominance";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";

const EXILER_ID = "test:open-ended-spell-targets";
const FILLER_ID = "test:open-ended-spell-targets-filler";
registerTokenDefinition({
    id: EXILER_ID,
    rarity: "rare",
    name: "Open-Ended Spell Targets Probe",
    manaCost: { X: 2, U: 2 },
    types: ["Instant"],
    targetRequirement: { type: "spell", count: { min: 0 } },
    effects: [
        {
            op: "forEach",
            select: { set: "targets", zone: "stack" },
            effects: [
                {
                    op: "moveSpellFromStack",
                    target: { ref: "$each" },
                    destination: "exile",
                },
            ],
        },
    ],
} satisfies CardDefinition);
registerTokenDefinition({
    id: FILLER_ID,
    rarity: "common",
    name: "Open-Ended Spell Targets Filler",
    manaCost: { U: 1 },
    types: ["Instant"],
    effects: [{ op: "draw", player: "controller", count: 1 }],
} satisfies CardDefinition);

function board(spellsOnStack: number) {
    const exiler = makeInstance(EXILER_ID, {
        id: "exiler",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const state = makeState({
        players: [makePlayer("p1", { hand: [exiler] }), makePlayer("p2")],
        activePlayerId: "p2",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    state.players[0].manaPool.U = 4;
    for (let i = 0; i < spellsOnStack; i++) pushSpell(state, FILLER_ID, "p2");
    return state;
}

function castMoves(spellsOnStack: number) {
    const state = board(spellsOnStack);
    const moves = enumerateMoves(state, "p1").flatMap((m) =>
        m.kind === "cast-spell" && m.cardInstanceId === "exiler" ? [m] : []
    );
    return { state, moves };
}

describe("an open-ended spell group is enumerated at every size (CR 601.2c)", () => {
    it("offers zero, one and both spells, each closed with a confirm", () => {
        const { moves } = castMoves(2);
        const sizes = moves.map((m) => m.targets.length).sort();
        expect(sizes).toEqual([0, 1, 1, 2]);
        expect(moves.every((m) => m.confirmTargets)).toBe(true);
    });

    it("a non-empty announcement is not pruned as a no-op", () => {
        const { state, moves } = castMoves(1);
        const aimed = moves.filter((m) => m.targets.length === 1);
        expect(aimed).toHaveLength(1);
        expect(isDominatedNoOpMove(state, "p1", aimed[0]!)).toBe(false);
    });
});
