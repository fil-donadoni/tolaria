// CR 608.2c — "Destroy those creatures.": the Bot prices the set a sweep named
// as the sweep that made it (`ai/namedSweep.ts`, issue #14325). Without it the
// second instruction had no readable victims, the harness posed no creature
// to take, and the Bot never cast Day of Black Sun.

import { describe, expect, it } from "vitest";
import { getDefinition } from "../../../cards";
import { withTemporaryDefinition } from "../../../cards/registry";
import type { CardDefinition, EffectOp } from "../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import { evaluateBreakdown } from "../../evaluate";
import { playBotReach } from "../botReach";
import { sweepReachesOf } from "../capabilities/rules/removal";

const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const EACH = { ref: "$each" } as const;
const CREATURES = {
    set: "permanents",
    zone: "battlefield",
    filter: { type: "Creature" },
} as const;

const sorcery = (id: string, effects: EffectOp[], X: "X" | number = 2) =>
    ({
        id,
        name: id,
        rarity: "rare",
        types: ["Sorcery"],
        manaCost: { X, B: 2 },
        effects,
    }) as CardDefinition;

/** "<each creature> gains nothing. Destroy those creatures.": the first
 *  sweep is worth zero to the Bot (`setColor`), the second is the wrath. */
const named = sorcery("named-sweep", [
    {
        op: "forEach",
        select: CREATURES,
        effects: [{ op: "setColor", target: EACH, colors: ["B"] }],
        bindAll: "$group1",
    },
    {
        op: "forEach",
        select: { set: "bound", ref: "$group1" },
        effects: [{ op: "destroy", target: EACH }],
    },
]);
const direct = sorcery("direct-sweep", [
    {
        op: "forEach",
        select: CREATURES,
        effects: [{ op: "setColor", target: EACH, colors: ["B"] }],
    },
    {
        op: "forEach",
        select: CREATURES,
        effects: [{ op: "destroy", target: EACH }],
    },
]);
const dayOfBlackSun = sorcery(
    "day-of-black-sun-probe",
    [
        {
            op: "forEach",
            select: {
                ...CREATURES,
                filter: { type: "Creature", manaValueAtMost: { X: true } },
            },
            effects: [
                {
                    op: "loseAllAbilities",
                    target: EACH,
                    duration: { phase: "end-of-turn" },
                },
            ],
            bindAll: "$group1",
        },
        {
            op: "forEach",
            select: { set: "bound", ref: "$group1" },
            effects: [{ op: "destroy", target: EACH }],
        },
    ],
    "X"
);

/** The `hand` term of `def` held by p1 against `count` opposing 2/2s. */
function heldAgainst(def: CardDefinition, count: number): number {
    return withTemporaryDefinition(def, () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [
                        makeInstance(def.id, {
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "hand",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: Array.from({ length: count }, () =>
                        makeInstance(getDefinition(BEARS).id, {
                            controllerId: "p2",
                            ownerId: "p2",
                        })
                    ),
                }),
            ],
        });
        return evaluateBreakdown(state, "p1").self.hand;
    });
}

describe("a set named back is priced as its sweep (CR 608.2c)", () => {
    it("reads the board through the name, exactly as the sweep written out", () => {
        for (const count of [1, 3])
            expect(heldAgainst(named, count)).toBe(heldAgainst(direct, count));
        expect(heldAgainst(named, 3)).toBeGreaterThan(heldAgainst(named, 1));
    });

    it("the capability census sees a sweep of creatures", () => {
        expect(
            withTemporaryDefinition(dayOfBlackSun, () =>
                sweepReachesOf(getDefinition(dayOfBlackSun.id))
            )
        ).toEqual([
            { filter: { type: "Creature", manaValueAtMost: { X: true } } },
        ]);
    });

    it("the Bot casts it", () => {
        expect(
            withTemporaryDefinition(dayOfBlackSun, () =>
                playBotReach(dayOfBlackSun)
            )
        ).toEqual({ outcome: "played" });
    });
});
