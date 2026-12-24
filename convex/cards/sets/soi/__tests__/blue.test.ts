// soi/__tests__/blue.test.ts — Thing in the Ice // Awoken Horror
// (CR 122.6 enters with counters, CR 701.27 transform, CR 603.2 triggers).

import { describe, it, expect } from "vitest";
import { getDefinition, preloadDefinitions } from "../../../index";
import { thingInTheIce } from "../blue.cards";
import { resolveTopOfStack } from "../../../../gre/state";
import { collectTriggers } from "../../../../gre/triggers";
import type { CardType } from "../../../types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";

preloadDefinitions([thingInTheIce()]);

const THING_ID = "359d1b13-6156-43b0-a9a7-6bfff36c1a91";
const BEAR_ID = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8").id;

const castOf = (casterId: string, types: CardType[]) => ({
    type: "SPELL_CAST" as const,
    casterId,
    spellInstanceId: "spell",
    spellCardId: "spell-card",
    spellTypes: types,
    spellSubtypes: [],
    spellColors: [],
});

function setup(iceCounters: number) {
    const thing = makeInstance(THING_ID, {
        id: "thing",
        controllerId: "p1",
        ownerId: "p1",
        counters: { ice: iceCounters },
    });
    const horror = makeInstance(BEAR_ID, {
        id: "other-horror",
        subtypes: ["Horror"],
        types: ["Creature"],
        controllerId: "p2",
        ownerId: "p2",
    });
    const bear = makeInstance(BEAR_ID, {
        id: "bystander",
        controllerId: "p2",
        ownerId: "p2",
        types: ["Creature"],
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [thing] }),
            makePlayer("p2", { battlefield: [horror, bear] }),
        ],
    });
    return state;
}

function cast(state: ReturnType<typeof setup>, casterId: string, t: CardType) {
    const triggers = collectTriggers(state, [castOf(casterId, [t])]);
    state.stack.push(...triggers);
    return triggers.length;
}

describe("Thing in the Ice (CR 603.2, CR 701.27)", () => {
    it("removes one ice counter per instant or sorcery you cast, no flip yet", () => {
        const state = setup(4);
        expect(cast(state, "p1", "Instant")).toBe(1);
        resolveTopOfStack(state);
        const thing = state.players[0].battlefield.find(
            (c) => c.id === "thing"
        )!;
        expect(thing.counters?.ice).toBe(3);
        expect(thing.transformed).toBeFalsy();
    });

    it("ignores creature spells and an opponent's instants", () => {
        const state = setup(4);
        expect(cast(state, "p1", "Creature")).toBe(0);
        expect(cast(state, "p2", "Instant")).toBe(0);
    });

    it("removing the last counter transforms it and Awoken Horror bounces every non-Horror creature (CR 701.27f)", () => {
        const state = setup(1);
        cast(state, "p1", "Sorcery");
        resolveTopOfStack(state);
        const thing = state.players[0].battlefield.find(
            (c) => c.id === "thing"
        )!;
        expect(thing.transformed).toBe(true);
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        expect(state.players[1].hand.map((c) => c.id)).toEqual(["bystander"]);
        const left = state.players.flatMap((p) =>
            p.battlefield.map((c) => c.id)
        );
        expect(left).toContain("thing");
        expect(left).toContain("other-horror");
        expect(left).not.toContain("bystander");
    });
});
