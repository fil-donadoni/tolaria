// The dies head's damage-history narrowing — "Whenever a creature dealt
// damage by this creature this turn dies" (ADR 0182 §3).
//
// CR 603.2 + CR 120.1 — that THIS creature dealt the dying creature damage
// this turn is part of the trigger event, so the head reads it as the compiled
// `died` head's `damagedBySourceThisTurn`, which the engine tests once against
// `CreatureDiedEvent.damagedBySources` as the creature dies. "A creature"
// names any creature, the source included (CR 603.10a — a death trigger looks
// back, so the source dying beside it still sees it).
//
//  1. GOLDEN — Sengir Vampire compiled whole and compared with `sortKeys`
//     equality.
//  2. THE HEAD IS NO LONGER A GAP — Seraph stops on another line.
//  3. REFUSALS — the neighbours this head must NOT read.
//
// The engine half (a death this source did / did not damage through the
// expanded ability) is `cards/__tests__/diedHeadDamagedBySource.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const HEAD_SPAN =
    "Whenever a creature dealt damage by this creature this turn dies";
const SENGIR_TRIGGER = `${HEAD_SPAN}, put a +1/+1 counter on this creature.`;

const SENGIR_VAMPIRE: OracleCard = {
    oracleId: "749141aa-f6c4-4ad8-b146-406e68ae9b0b",
    name: "Sengir Vampire",
    manaCost: "{3}{B}{B}",
    typeLine: "Creature — Vampire",
    oracleText: `Flying (This creature can't be blocked except by creatures with flying or reach.)\n${SENGIR_TRIGGER}`,
    power: "4",
    toughness: "4",
    layout: "normal",
};

const SERAPH: OracleCard = {
    oracleId: "a1c50bd1-120d-44ac-af20-13a90fc991e6",
    name: "Seraph",
    manaCost: "{6}{W}",
    typeLine: "Creature — Angel",
    oracleText: `Flying\n${HEAD_SPAN}, put that card onto the battlefield under your control at the beginning of the next end step. Sacrifice the creature when you lose control of this creature.`,
    power: "4",
    toughness: "4",
    layout: "normal",
};

const DAMAGED_BY_SOURCE_HEAD = {
    kind: "died",
    scope: "any",
    damagedBySourceThisTurn: true,
} as const;

/** The head a span compiles to, or `null` when the head rule refuses it. */
function head(span: string) {
    const parsed = triggerHeadRule.run(span, parseContext());
    return parsed.ok ? parsed.value : null;
}

describe("dies head, dealt damage by this creature this turn — golden (CR 603.2 + CR 120.1)", () => {
    it("Sengir Vampire — a +1/+1 counter on the source", () => {
        const outcome = compileCard(SENGIR_VAMPIRE);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Sengir Vampire",
                types: ["Creature"],
                subtypes: ["Vampire"],
                manaCost: { X: 3, B: 2 },
                power: 4,
                toughness: 4,
                oracleText: SENGIR_VAMPIRE.oracleText,
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "sengir-vampire-trigger",
                        oracleText: SENGIR_TRIGGER,
                        head: DAMAGED_BY_SOURCE_HEAD,
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("the head rule reads the span as the damage-history head over any creature", () => {
        expect(head(HEAD_SPAN)).toEqual({
            kind: "dies",
            scope: "any",
            damagedBySourceThisTurn: true,
        });
    });
});

describe("dies head, dealt damage by this creature this turn — the head is no longer a gap", () => {
    it("Seraph stops on another line, never its trigger head", () => {
        const outcome = compileCard(SERAPH);
        const gaps = outcome.state === "unparsed" ? outcome.gaps : [];
        expect(
            gaps.filter((gap) => gap.attribution?.path.includes("trigger head"))
        ).toEqual([]);
    });
});

describe("dies head, dealt damage by this creature this turn — refused neighbours (ADR 0105 § 2)", () => {
    it.each([
        // "another creature" is a different scope, never printed with it here.
        [
            "another creature",
            "Whenever another creature dealt damage by this creature this turn dies",
        ],
        // The damage window is printed: "this turn" is part of the event.
        [
            "no turn window",
            "Whenever a creature dealt damage by this creature dies",
        ],
        // Combat damage alone is a narrower event the head cannot carry.
        [
            "combat damage only",
            "Whenever a creature dealt combat damage by this creature this turn dies",
        ],
        // The past tense is the end-step condition's form, not a head.
        [
            "past tense",
            "Whenever a creature dealt damage by this creature this turn died",
        ],
    ])("%s: %s", (_form, span) => {
        expect(head(span)).toBeNull();
        expect(
            compileCard(oracleCard({ oracleText: `${span}, you gain 1 life.` }))
                .state
        ).toBe("unparsed");
    });
});
