// The canned smoke scenario's cost-sacrifice snapshot: a script whose amount
// reads the permanent sacrificed to pay the host's cost (CR 608.2h) is planned
// at a host that pays one, with the snapshot seeded and the amount predicted
// from it; at a host that pays none it stays a skip. The catalogue sweep that
// runs every such card lives in
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp, EffectValue } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    FILLER_CARD_DEFINITION,
    planSmokeTest,
    SPELL_HOST,
    type SmokeHost,
} from "../scenarioGenerator";

registerTokenDefinition(FILLER_CARD_DEFINITION);

const PAYING_HOST: SmokeHost = { ...SPELL_HOST, paysSacrificeCost: true };

const ritual = (amount: EffectValue): EffectOp[] => [
    { op: "addMana", mana: { B: amount } },
];

const labelOf = (effects: EffectOp[], host: SmokeHost): string | undefined => {
    const plan = planSmokeTest(effects, host);
    if (plan.kind !== "run") return undefined;
    return plan.assertions.map((a) => a.label).join("|");
};

describe("cost-sacrifice snapshot (CR 601.2f / 608.2h)", () => {
    it("seeds distinct mana value, power and toughness at a paying host", () => {
        const plan = planSmokeTest(
            ritual({ sacrificed: { read: "manaValue" } }),
            PAYING_HOST
        );
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        const snap = plan.scenario.additionalSacrificeSnapshot;
        expect(snap).toBeDefined();
        expect(new Set([snap?.mv, snap?.power, snap?.toughness]).size).toBe(3);
    });

    it("predicts each characteristic, the plus offset and a halved power", () => {
        const snap = (() => {
            const plan = planSmokeTest(
                ritual({ sacrificed: { read: "manaValue" } }),
                PAYING_HOST
            );
            if (plan.kind !== "run") throw new Error("expected a run plan");
            return plan.scenario.additionalSacrificeSnapshot!;
        })();
        expect(
            labelOf(ritual({ sacrificed: { read: "manaValue" } }), PAYING_HOST)
        ).toContain(`${snap.mv}B`);
        expect(
            labelOf(ritual({ sacrificed: { read: "power" } }), PAYING_HOST)
        ).toContain(`${snap.power}B`);
        expect(
            labelOf(
                ritual({ sacrificed: { read: "toughness", plus: 2 } }),
                PAYING_HOST
            )
        ).toContain(`${snap.toughness + 2}B`);
        expect(
            labelOf(
                ritual({
                    divide: {
                        value: { sacrificed: { read: "power" } },
                        by: 2,
                        rounding: "down",
                    },
                }),
                PAYING_HOST
            )
        ).toContain(`${Math.floor(snap.power / 2)}B`);
    });

    it("skips at a host that pays no sacrifice cost", () => {
        expect(
            planSmokeTest(
                ritual({ sacrificed: { read: "manaValue" } }),
                SPELL_HOST
            ).kind
        ).toBe("skip");
    });

    it("skips the effect-time `of` form even at a paying host", () => {
        expect(
            planSmokeTest(
                ritual({
                    sacrificed: { read: "manaValue", of: { ref: "$sac" } },
                }),
                PAYING_HOST
            ).kind
        ).toBe("skip");
    });
});
