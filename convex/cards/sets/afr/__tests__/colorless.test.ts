// Per-card behaviour tests for `convex/cards/sets/afr/colorless.cards.ts`
// (AFR colorless/lands, ADR 0043). Hall of Storm Giants, issue #11585.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveActivated,
} from "../../../__tests__/setup.helper";
import { applyPlayLand } from "../../../../gre/playLand";
import { effectiveTriggeredAbilities } from "../../../../gre/copy";
import {
    getEffectivePower,
    getEffectiveToughness,
} from "../../../../gre/layers";
import { getDefinition, preloadDefinitions } from "../../../index";
import { hallOfStormGiants as hallCard } from "../colorless.cards";

// A new hand-written card is not in the clean-tree registry: preload it.
preloadDefinitions([hallCard()]);
const hall = getDefinition("bf8f052d-8840-4905-a807-9a305f4fd8f7");
const FOREST = "b1623d57-4729-4796-b3f7-f1837a05c6ed";

function playHallWithOtherLands(others: number) {
    const lands = Array.from({ length: others }, (_, i) =>
        makeInstance(FOREST, {
            id: `land-${i}`,
            controllerId: "p1",
            ownerId: "p1",
        })
    );
    const inHand = makeInstance(hall.id, { zone: "hand" });
    const player = makePlayer("p1", { hand: [inHand], battlefield: lands });
    const state = makeState({ players: [player, makePlayer("p2")] });
    return applyPlayLand(state, player, inHand.id)!;
}

describe("Hall of Storm Giants (CR 614.1d enters tapped, CR 611.2a animate until end of turn)", () => {
    it.each([
        [0, false],
        [1, false],
        [2, true],
        [3, true],
    ])(
        "with %i other land(s) it enters tapped: %s (CR 614.1d)",
        (others, tapped) => {
            expect(playHallWithOtherLands(others).isTapped).toBe(tapped);
        }
    );

    it("animates into a 7/7 blue Giant creature with ward {3} until end of turn", () => {
        const land = makeInstance(hall.id, {
            id: "hall",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [makePlayer("p1", { battlefield: [land] })],
        });
        resolveActivated(state, land, "hall-of-storm-giants-animate");

        const live = state.players[0].battlefield.find((c) => c.id === "hall")!;
        expect(live.types).toEqual(
            expect.arrayContaining(["Land", "Creature"])
        );
        expect(live.subtypes).toContain("Giant");
        expect(getEffectivePower(state, live)).toBe(7);
        expect(getEffectiveToughness(state, live)).toBe(7);
        expect(live.staticAbilities).toContain("ward {3}");
        // CR 702.21a — the ward trigger itself, not just the keyword string.
        expect(effectiveTriggeredAbilities(live).map((a) => a.id)).toContain(
            "hall-of-storm-giants-ward"
        );
    });
});
