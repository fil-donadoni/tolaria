// Spectacle (CR 702.137a, issue #10529): "You may pay [cost] rather than pay
// this spell's mana cost if an opponent lost life this turn." An alternative
// cost (CR 118.9) gated by the `opponent-lost-life-this-turn` cast condition,
// which reads the CR 119.3 per-turn `lifeLostThisTurn` tally. A synthetic
// probe — the shape the "Spectacle [cost]" grammar line lowers to — keeps the
// test independent of the compiled catalogue.
import { describe, it, expect } from "vitest";
import { emitLifeLost, payLifeCost } from "../state";
import {
    affordableAlternativeCosts,
    alternativeCostConditionMet,
} from "../alternativeCost";
import { getLegalActions } from "../rules";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";

const SPECTACLE_PROBE_ID = "test:spectacle-probe";
const spectacleProbe: CardDefinition = {
    id: SPECTACLE_PROBE_ID,
    rarity: "common",
    name: "Spectacle Probe",
    manaCost: { X: 2, R: 1 },
    types: ["Sorcery"],
    alternativeCosts: [
        {
            id: "spectacle",
            description: "Spectacle {R}",
            mana: { R: 1 },
            condition: { kind: "opponent-lost-life-this-turn" },
        },
    ],
    effects: [{ op: "draw", player: "controller", count: 1 }],
};
registerTokenDefinition(spectacleProbe);

const SPECTACLE = { kind: "opponent-lost-life-this-turn" } as const;

function board() {
    const probe = makeInstance(SPECTACLE_PROBE_ID, {
        id: "probe",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const state = makeState({
        players: [makePlayer("p1", { hand: [probe] }), makePlayer("p2")],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    // Exactly the spectacle cost floating — nowhere near the printed {2}{R}.
    state.players[0].manaPool.R = 1;
    return { state, probe };
}

describe("Spectacle — the cast condition (CR 702.137a)", () => {
    it("fails while no player has lost life this turn", () => {
        const { state } = board();
        expect(alternativeCostConditionMet(state, "p1", SPECTACLE)).toBe(false);
    });

    it("holds once an opponent lost life to damage (CR 120.3a)", () => {
        const { state } = board();
        emitLifeLost(state, "p2", 2, true);
        expect(alternativeCostConditionMet(state, "p1", SPECTACLE)).toBe(true);
    });

    it("holds once an opponent paid life (CR 119.4 — paying life is losing it)", () => {
        const { state } = board();
        payLifeCost(state, state.players[1], 1);
        expect(alternativeCostConditionMet(state, "p1", SPECTACLE)).toBe(true);
    });

    it("an OPPONENT must have lost it — the caster's own loss does not count", () => {
        const { state } = board();
        emitLifeLost(state, "p1", 3, false);
        expect(alternativeCostConditionMet(state, "p1", SPECTACLE)).toBe(false);
        // The same loss, seen from p2: p1 is p2's opponent.
        expect(alternativeCostConditionMet(state, "p2", SPECTACLE)).toBe(true);
    });

    it("a fully prevented loss (amount 0) is no life loss (CR 119.3)", () => {
        const { state } = board();
        emitLifeLost(state, "p2", 0, true);
        expect(alternativeCostConditionMet(state, "p1", SPECTACLE)).toBe(false);
    });
});

describe("Spectacle — the cast option and its legality (CR 118.9 / 601.2b)", () => {
    it("the spectacle cost is not offered before an opponent lost life", () => {
        const { state, probe } = board();
        expect(
            affordableAlternativeCosts(state, state.players[0], probe).map(
                (a) => a.id
            )
        ).not.toContain("spectacle");
        // {R} cannot pay the printed {2}{R}, and the spectacle cost is shut.
        expect(getLegalActions(state, state.players[0], probe)).not.toContain(
            "cast"
        );
    });

    it("after an opponent lost life, the {R} spectacle cost makes the spell castable", () => {
        const { state, probe } = board();
        emitLifeLost(state, "p2", 3, true);
        expect(
            affordableAlternativeCosts(state, state.players[0], probe).map(
                (a) => a.id
            )
        ).toContain("spectacle");
        expect(getLegalActions(state, state.players[0], probe)).toContain(
            "cast"
        );
    });
});
