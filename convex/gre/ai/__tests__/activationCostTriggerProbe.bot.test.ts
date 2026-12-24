// The 1-ply probe on an activation whose COST triggers something
// (issue #14556).
//
// CR 602.2b applies CR 601.2i to an activation: once its costs are paid the
// ability is activated, and an ability that triggered while they were paid (a
// "dies" trigger of the creature sacrificed to pay the cost) goes on the stack
// the next time a player would receive priority, ABOVE the ability (CR 603.3).
// `policyProbeState` used to read the top as the move's
// announcement, resolve that one item — the trigger — and stop: the probe
// scored the cost and never the effect.
//
// Pinned through the REAL probe (`applyMoveInSearch` → the activation, then
// `policyProbeState`), against the settled state: the ability's damage dealt.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import type { GameState } from "../../state";
import { cloneGameState } from "../../clone";
import { enumerateMoves, type Move } from "../../moves";
import {
    applyMoveInSearch,
    passResolvedItemId,
    policyProbeState,
} from "../../search";
import { buildPositionFromSpec } from "../blade/build";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";

type SpecCard = ScenarioSpec["cards"][number];

const bombardment: SpecCard = {
    name: "Goblin Bombardment",
    owner: "me",
    zone: "battlefield",
};

function position(fodder: string): GameState {
    return buildPositionFromSpec({
        cards: [
            bombardment,
            { name: fodder, owner: "me", zone: "battlefield" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        landCount: 4,
        libraryCount: 20,
    });
}

function cardIdNamed(state: GameState, name: string): string {
    const id = getCardByName(name).id;
    const card = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => (c.card as { id?: string }).id === id);
    if (!card) throw new Error(`${name} is not on the battlefield`);
    return card.id;
}

/** Goblin Bombardment's activation aimed at the opponent's face. */
function bombardFace(state: GameState, pid: string): Move {
    const opp = state.players.find((p) => p.id !== pid)!.id;
    const source = cardIdNamed(state, "Goblin Bombardment");
    const move = enumerateMoves(state, pid).find(
        (m) =>
            m.kind === "activate-ability" &&
            m.cardInstanceId === source &&
            m.targets.some((t) => t.type === "player" && t.id === opp)
    );
    if (!move) throw new Error("Goblin Bombardment is not activatable here");
    return move;
}

function oppLife(state: GameState, pid: string): number {
    return state.players.find((p) => p.id !== pid)!.life;
}

function probeBombard(state: GameState): {
    move: Move;
    probe: GameState;
    settled: GameState;
} {
    const me = state.priorityPlayerId;
    const move = bombardFace(state, me);
    const passResolved = passResolvedItemId(state, me);
    const probe = cloneGameState(state);
    applyMoveInSearch(probe, me, move);
    const applied = cloneGameState(probe);
    const settled = policyProbeState(
        probe,
        move,
        DEFAULT_EVAL_WEIGHTS,
        me,
        false,
        undefined,
        passResolved
    );
    return { move, probe: applied, settled };
}

describe("policyProbeState — a trigger raised by an activation's cost (CR 602.2b, CR 603.3)", () => {
    it("control: a cost that triggers nothing deals the damage", () => {
        const s = position("Grizzly Bears");
        const me = s.priorityPlayerId;
        const { probe, settled } = probeBombard(s);
        expect(
            probe.stack.map((i) => i.triggeredAbilityId ?? "ability")
        ).toEqual(["ability"]);
        expect(settled.stack).toHaveLength(0);
        expect(oppLife(settled, me)).toBe(oppLife(s, me) - 1);
    });

    it("a dies trigger above the ability: the ability resolves too (Spirit token made)", () => {
        const s = position("Doomed Traveler");
        const me = s.priorityPlayerId;
        const { probe, settled } = probeBombard(s);
        // The precondition: the sacrifice's dies trigger sits above the ability.
        expect(probe.stack).toHaveLength(2);
        expect(probe.stack[0].triggeredAbilityId).toBeUndefined();
        expect(probe.stack[1].triggeredAbilityId).toBeDefined();
        expect(settled.stack).toHaveLength(0);
        expect(oppLife(settled, me)).toBe(oppLife(s, me) - 1);
        const mine = settled.players.find((p) => p.id === me)!;
        expect(mine.battlefield.some((c) => c.isToken)).toBe(true);
    });

    it("a persist trigger above the ability: the ability resolves too (the creature returns)", () => {
        const s = position("Kitchen Finks");
        const me = s.priorityPlayerId;
        const { probe, settled } = probeBombard(s);
        expect(probe.stack).toHaveLength(2);
        expect(settled.stack).toHaveLength(0);
        expect(oppLife(settled, me)).toBe(oppLife(s, me) - 1);
    });

    it("a response: settles down to the ability, never the item under it", () => {
        const s = position("Doomed Traveler");
        const me = s.priorityPlayerId;
        const opp = s.players.find((p) => p.id !== me)!.id;
        // An opponent's item already waits below; `me` holds priority with
        // no pass banked, so passing would not resolve it.
        const below = structuredClone(
            s.players.find((p) => p.id === me)!.battlefield[0]
        ) as GameState["stack"][number];
        below.id = "opp-item-below";
        below.controllerId = opp;
        below.zone = "stack";
        s.stack.push(below);
        s.passCount = 0;
        const { probe, settled } = probeBombard(s);
        expect(probe.stack).toHaveLength(3);
        expect(settled.stack.map((i) => i.id)).toEqual(["opp-item-below"]);
        expect(oppLife(settled, me)).toBe(oppLife(s, me) - 1);
    });

    it("control: a response with nothing triggered settles down to the ability only", () => {
        const s = position("Grizzly Bears");
        const me = s.priorityPlayerId;
        const opp = s.players.find((p) => p.id !== me)!.id;
        const below = structuredClone(
            s.players.find((p) => p.id === me)!.battlefield[0]
        ) as GameState["stack"][number];
        below.id = "opp-item-below";
        below.controllerId = opp;
        below.zone = "stack";
        s.stack.push(below);
        s.passCount = 0;
        const { settled } = probeBombard(s);
        expect(settled.stack.map((i) => i.id)).toEqual(["opp-item-below"]);
        expect(oppLife(settled, me)).toBe(oppLife(s, me) - 1);
    });
});
