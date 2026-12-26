// otj (Outlaws of Thunder Junction) — white behavior tests (ADR 0043 colour
// split).
//
// Nurturing Pixie (issue #14323): "When this creature enters, return up to one
// target non-Faerie, nonland permanent you control to its owner's hand. If a
// permanent was returned this way, put a +1/+1 counter on this creature."
// CR 603.3d (target on the stack), CR 608.2c ("returned this way"), CR 122.1.

import { describe, it, expect } from "vitest";
import { resolveTopOfStack } from "../../../../gre/state";
import { collectTriggers } from "../../../../gre/triggers";
import { getLegalTargets, NO_TARGETING_SOURCE } from "../../../../gre/rules";
import { projectPublicState } from "../../../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import type { GameState, StackItem } from "../../../../gre/state";
import { getDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { nurturingPixie } from "../white.cards";

preloadDefinitions([nurturingPixie()]);

const PIXIE_ID = "0fe155f6-888b-41a0-a9a0-be7bea998718";
const swamp = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8");
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

function board() {
    const pixie = makeInstance(PIXIE_ID, {
        id: "pixie",
        controllerId: "p1",
        ownerId: "p1",
    });
    const bear = makeInstance(grizzlyBears.id, {
        id: "bear",
        controllerId: "p1",
        ownerId: "p1",
    });
    const land = makeInstance(swamp.id, { id: "land1", controllerId: "p1" });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [pixie, bear, land] }),
            makePlayer("p2"),
        ],
    });
    return state;
}

function etbOnStack(state: GameState): StackItem {
    const triggers = collectTriggers(state, [
        {
            type: "PERMANENT_ENTERED" as const,
            instanceId: "pixie",
            controllerId: "p1",
            cardId: PIXIE_ID,
            types: ["Creature"] as const,
        },
    ]);
    expect(triggers).toHaveLength(1);
    state.stack.push(...triggers);
    return triggers[0];
}

const pixieOf = (s: GameState) =>
    s.players[0].battlefield.find((c) => c.id === "pixie")!;

describe("Nurturing Pixie — ETB bounce then conditional counter", () => {
    it("returns the chosen permanent to hand and puts a +1/+1 counter on itself", () => {
        const state = board();
        const trig = etbOnStack(state);
        trig.targets = [{ type: "permanent", id: "bear" }];

        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.players[0].battlefield.some((c) => c.id === "bear")).toBe(
            false
        );
        expect(state.players[0].hand.some((c) => c.id === "bear")).toBe(true);
        expect(pixieOf(state).counters?.["+1/+1"]).toBe(1);

        // Wire format: the counter reaches the client view.
        const view = projectPublicState(state, 1, "p1");
        const shown = view.players[0].battlefield.find((c) => c.id === "pixie");
        expect(shown?.counters?.["+1/+1"]).toBe(1);
    });

    it("up to one: no target chosen returns nothing and puts no counter", () => {
        const state = board();
        const trig = etbOnStack(state);
        trig.targets = [];

        resolveTopOfStack(state);
        expect(state.players[0].battlefield.some((c) => c.id === "bear")).toBe(
            true
        );
        expect(pixieOf(state).counters?.["+1/+1"] ?? 0).toBe(0);
    });

    it("targets exclude lands and Faeries (CR 205.3, nonland)", () => {
        const state = board();
        const requirement =
            nurturingPixie().triggerDescriptors![0].targetRequirement!;
        const ids = getLegalTargets(
            state,
            requirement,
            NO_TARGETING_SOURCE,
            "p1"
        ).map((t) => t.id);
        expect(ids).toContain("bear");
        expect(ids).not.toContain("land1");
        expect(ids).not.toContain("pixie");
    });
});
