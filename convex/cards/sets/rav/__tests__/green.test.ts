// rav — green behavior tests (ADR 0043 colour split).
//
// Life from the Loam: "Return up to three target land cards from your
// graveyard to your hand" (CR 400.7 zone change, CR 601.2c "up to" targets).
import { describe, expect, it } from "vitest";
import { preloadDefinitions } from "../../../registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import { resolveTopOfStack } from "../../../../gre/state";
import { getLegalTargets, NO_TARGETING_SOURCE } from "../../../../gre/rules";
import { lifeFromTheLoam } from "../green.cards";

preloadDefinitions([lifeFromTheLoam()]);
const loam = lifeFromTheLoam();
const FOREST = "412ceddd-2b9a-4551-a6bf-ae2830a2010a";
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

function inGraveyard(id: string, cardId: string, owner: string) {
    return makeInstance(cardId, {
        id,
        controllerId: owner,
        ownerId: owner,
        zone: "graveyard",
    });
}

function cast(targetCount: number) {
    const lands = ["l1", "l2", "l3"].map((id) => inGraveyard(id, FOREST, "p1"));
    const state = makeState({
        players: [makePlayer("p1", { graveyard: lands }), makePlayer("p2")],
    });
    pushSpell(
        state,
        loam.id,
        "p1",
        lands
            .slice(0, targetCount)
            .map((c) => ({ type: "graveyard-card", id: c.id, playerId: "p1" }))
    );
    resolveTopOfStack(state);
    return state;
}

describe("Life from the Loam (CR 400.7, up to three targets)", () => {
    for (const n of [0, 1, 2, 3]) {
        it(`returns exactly ${n} targeted land card(s) to hand`, () => {
            const state = cast(n);
            const hand = state.players[0].hand.map((c) => c.id).sort();
            expect(hand).toEqual(["l1", "l2", "l3"].slice(0, n));
            const gy = state.players[0].graveyard.map((c) => c.id);
            for (const id of ["l1", "l2", "l3"].slice(n)) {
                expect(gy).toContain(id);
            }
        });
    }

    it("targets only land cards in your own graveyard", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    graveyard: [
                        inGraveyard("my-land", FOREST, "p1"),
                        inGraveyard("my-bear", BEARS, "p1"),
                    ],
                }),
                makePlayer("p2", {
                    graveyard: [inGraveyard("opp-land", FOREST, "p2")],
                }),
            ],
        });
        const req = loam.targetRequirement;
        if (!req) throw new Error("requirement missing");
        const ids = getLegalTargets(state, req, NO_TARGETING_SOURCE, "p1").map(
            (t) => t.id
        );
        expect(ids).toEqual(["my-land"]);
    });
});
