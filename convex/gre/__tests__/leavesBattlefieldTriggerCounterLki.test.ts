// A leaves-the-battlefield trigger that counts counters on its departed
// source reads them as last-known information (issue #10584).
//
// CR 603.10a: leaves-the-battlefield abilities look back in time.
// CR 608.2h: an effect needing information from its source, which is no
// longer in the zone it was expected in, uses the source's last-known
// information.
//
// The trigger's stack item snapshots the departed source, `countersAtLeave`
// included, but is keyed by `triggerSourceId` — its own `id` is a fresh stack
// id. `getCounterCount` used to match the departure snapshot only on
// `item.id`, so a dies trigger saw zero counters. Hangarback Walker is the
// carrier: "When this creature dies, create a 1/1 colorless Thopter artifact
// creature token with flying for each +1/+1 counter on this creature."

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    removePermanentTo,
    processPendingActionTriggers,
    resolveTopOfStack,
} from "../state";
import { checkStateBasedActions } from "../sba";
import { getDefinition } from "../../cards/index";
import { projectPublicState } from "../../gameProjections";
import type { GameState } from "../types";

const hangarbackWalker = getDefinition("791c21fb-fc78-4106-9a42-abc73f41ab8b");

function setup(plusOne: number, damageMarked = 0): GameState {
    const walker = makeInstance(hangarbackWalker.id, {
        id: "walker",
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        ...(plusOne > 0 ? { counters: { "+1/+1": plusOne } } : {}),
        ...(damageMarked > 0 ? { damageMarked } : {}),
    });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [walker] }),
            makePlayer("p2"),
        ],
    });
}

function drainStack(state: GameState): void {
    let guard = 0;
    while (state.stack.length > 0 && guard++ < 10) resolveTopOfStack(state);
}

function thopters(state: GameState) {
    return state.players[0].battlefield.filter((c) => c.isToken);
}

describe("leaves-the-battlefield trigger counts its source's counters as LKI (CR 603.10a, CR 608.2h)", () => {
    it("dies with three +1/+1 counters → three 1/1 flying Thopters", () => {
        const state = setup(3);
        removePermanentTo(state, "walker", "graveyard");
        processPendingActionTriggers(state);
        drainStack(state);

        const tokens = thopters(state);
        expect(tokens).toHaveLength(3);
        for (const token of tokens) {
            expect(token.power).toBe(1);
            expect(token.toughness).toBe(1);
            expect(token.staticAbilities).toContain("flying");
            expect(token.subtypes).toContain("Thopter");
        }
    });

    it("dies to lethal damage (CR 704.5g) with two counters → two Thopters", () => {
        const state = setup(2, 2);
        checkStateBasedActions(state);
        processPendingActionTriggers(state);
        drainStack(state);

        expect(state.players[0].graveyard.some((c) => c.id === "walker")).toBe(
            true
        );
        expect(thopters(state)).toHaveLength(2);
    });

    it("dies with no counters → no Thopters", () => {
        const state = setup(0);
        removePermanentTo(state, "walker", "graveyard");
        processPendingActionTriggers(state);
        drainStack(state);

        expect(thopters(state)).toHaveLength(0);
    });

    it("wire format: the Thopters survive projectPublicState", () => {
        const state = setup(2);
        removePermanentTo(state, "walker", "graveyard");
        processPendingActionTriggers(state);
        drainStack(state);

        const projected = projectPublicState(state, 1, "p1");
        const tokens = projected.players[0].battlefield.filter(
            (c) => c.id !== "walker"
        );
        expect(tokens).toHaveLength(2);
        for (const token of tokens) {
            expect(token.staticAbilities).toContain("flying");
        }
    });
});
