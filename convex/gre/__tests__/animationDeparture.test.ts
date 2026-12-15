// CR 400.7 / 611.1 — an animated permanent that leaves the battlefield is a
// new object in its new zone, so the animation record and the type, subtype
// and P/T it wrote in place end with the old object. The hand/library
// departure reverts it in `resetBattlefieldTransientState`; the graveyard and
// exile departures must too, or a dead Mishra's Factory sits in the graveyard
// still carrying the record of an animation that ended with the object.
import { describe, it, expect } from "vitest";
import { animatePermanentAsCreature, removePermanentTo } from "../state";
import type { AnimateSpec } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { mishrasFactory } from "../../cards/sets/atq/colorless.cards";

const FACTORY_ANIMATION: AnimateSpec = {
    power: 2,
    toughness: 2,
    subtype: "Assembly-Worker",
    additionalTypes: ["Artifact"],
    duration: { phase: "end-of-turn" },
};

function animatedFactoryBoard() {
    const factory = makeInstance(mishrasFactory().id, {
        id: "factory-1",
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [factory] }),
            makePlayer("p2"),
        ],
    });
    const printed = {
        types: factory.types.slice(),
        subtypes: factory.subtypes.slice(),
        power: factory.power,
        toughness: factory.toughness,
    };
    animatePermanentAsCreature(state, factory, FACTORY_ANIMATION, "p1");
    return { state, printed };
}

describe("an animation ends on every battlefield departure (CR 400.7 / 611.1)", () => {
    it.each(["graveyard", "exile", "hand"] as const)(
        "the card put into %s shows its printed characteristics and no animation record",
        (toZone) => {
            const { state, printed } = animatedFactoryBoard();
            expect(state.players[0].battlefield[0].types).toContain("Creature");
            const moved = removePermanentTo(state, "factory-1", toZone);
            expect(moved?.zone).toBe(toZone);
            expect(moved!.animation).toBeUndefined();
            expect(moved!.types).toEqual(printed.types);
            expect(moved!.subtypes).toEqual(printed.subtypes);
            expect(moved!.power).toBe(printed.power);
            expect(moved!.toughness).toBe(printed.toughness);
        }
    );
});
