// Spectacle is REACHABLE by the Bot (CR 702.137a, issue #10529): the search
// enumerates the spectacle cast — paid through the generic own-alternative-cost
// branch of `enumerateCastMoves` — exactly when an opponent lost life this
// turn, with the spell's own target group, and never before.
import { describe, it, expect } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { enumerateMoves, type Move } from "../moves";
import { emitLifeLost, type GameState } from "../state";
import type { CardDefinition } from "../../cards/types";

const MOUNTAIN = getCardByName("Mountain").id;

// Skewer the Critics' shape: {2}{R} sorcery, 3 damage to any target,
// Spectacle {R}.
const PROBE_ID = "test:spectacle-moves-probe";
const probe: CardDefinition = {
    id: PROBE_ID,
    rarity: "common",
    name: "Spectacle Moves Probe",
    manaCost: { X: 2, R: 1 },
    types: ["Sorcery"],
    targetRequirement: { type: "any", count: 1 },
    alternativeCosts: [
        {
            id: "spectacle",
            description: "Spectacle {R}",
            mana: { R: 1 },
            condition: { kind: "opponent-lost-life-this-turn" },
        },
    ],
    effects: [{ op: "dealDamage", amount: 3, to: { target: 0 } }],
};
registerTokenDefinition(probe);

/** p1 in its main phase with the probe and ONE untapped Mountain. */
function board(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(PROBE_ID, {
                        id: "probe",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    makeInstance(MOUNTAIN, { id: "m0", controllerId: "p1" }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

function probeCasts(state: GameState): Move[] {
    return enumerateMoves(state, "p1").filter(
        (m) => m.kind === "cast-spell" && m.cardInstanceId === "probe"
    );
}

describe("Spectacle — Bot reachability (CR 702.137a)", () => {
    it("one Mountain and no opponent life loss: no cast is enumerated", () => {
        expect(probeCasts(board())).toEqual([]);
    });

    it("after an opponent lost life, the spectacle cast is enumerated with its targets", () => {
        const state = board();
        emitLifeLost(state, "p2", 2, true);
        const casts = probeCasts(state);
        expect(casts.length).toBeGreaterThan(0);
        for (const m of casts) {
            if (m.kind !== "cast-spell") continue;
            expect(m.alternativeCostId).toBe("spectacle");
        }
        // The opponent's face is among the offered targets (CR 115.4).
        expect(
            casts.some(
                (m) =>
                    m.kind === "cast-spell" &&
                    JSON.stringify(m.targets).includes('"p2"')
            )
        ).toBe(true);
    });
});
