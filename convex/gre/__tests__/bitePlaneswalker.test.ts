// The one-sided bite on a planeswalker (issue #14371), driven through the
// compiled Hard-Hitting Question.
//
//   CR 120.3c — "Damage dealt to a planeswalker causes that many loyalty
//   counters to be removed from that planeswalker."

import { describe, expect, it } from "vitest";
import { getPlayer, resolveTopOfStack } from "../state";
import { getDefinition } from "../../cards";
import { lilianaOfTheVeil } from "../../cards/sets/isd/black.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";

const question = getDefinition("8ad807c2-14a7-4464-bf57-c323fb3c0bd0");
const bears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const liliana = lilianaOfTheVeil();

describe("Hard-Hitting Question on a planeswalker (CR 120.3c)", () => {
    it("removes loyalty equal to the dealer's power, unreturned", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(bears.id, {
                            id: "bear",
                            controllerId: "p1",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(liliana.id, {
                            id: "walker",
                            controllerId: "p2",
                            counters: { loyalty: 3 },
                        }),
                    ],
                }),
            ],
        });
        pushSpell(state, question.id, "p1", [
            { type: "permanent", id: "bear" },
            { type: "permanent", id: "walker" },
        ]);
        resolveTopOfStack(state);
        const walker = getPlayer(state, "p2").battlefield.find(
            (c) => c.id === "walker"
        )!;
        expect(walker.counters?.loyalty).toBe(1);
        const bear = getPlayer(state, "p1").battlefield.find(
            (c) => c.id === "bear"
        )!;
        expect(bear.damageMarked ?? 0).toBe(0);
    });
});
