// The "the Ring tempts you" Verb Frame: CR 701.54's bare keyword action,
// lowered to the `ringTempts` Op for the controller.
//
//  1. GOLDENS — real corpus cards compiled whole and compared with `sortKeys`
//     equality: the action after another spell sentence (Claim the Precious)
//     and as an enters trigger's body (Uruk-hai Berserker).
//  2. REFUSALS — the neighbours the sentence must NOT read: a tempted
//     player other than "you", and a trailing rider on the sentence.
//
// The engine half is `convex/gre/__tests__/ringTempts.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

/** Claim the Precious's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const CLAIM_THE_PRECIOUS: OracleCard = {
    oracleId: "8b0a0991-2327-45ea-b47f-c31db367fa1d",
    name: "Claim the Precious",
    manaCost: "{1}{B}{B}",
    typeLine: "Sorcery",
    oracleText: "Destroy target creature. The Ring tempts you.",
    layout: "normal",
};

/** Uruk-hai Berserker's corpus row, verbatim. */
const URUK_HAI_BERSERKER: OracleCard = {
    oracleId: "0e353a41-b523-4c22-9bda-d10460ba99c7",
    name: "Uruk-hai Berserker",
    manaCost: "{2}{B}",
    typeLine: "Creature — Orc Berserker",
    oracleText: "When this creature enters, the Ring tempts you.",
    power: "3",
    toughness: "2",
    layout: "normal",
};

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const refused = (card: OracleCard) => compileCard(card).state === "unparsed";

const sorceryProbe = (oracleText: string) =>
    oracleCard({
        name: "Probe Sorcery",
        manaCost: "{1}{B}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });

describe("'The Ring tempts you' effect clause — goldens (CR 701.54)", () => {
    it("Claim the Precious: destroy, then the Ring tempts the controller", () => {
        expect(sortKeys(compiled(CLAIM_THE_PRECIOUS))).toEqual(
            sortKeys({
                name: "Claim the Precious",
                types: ["Sorcery"],
                manaCost: { X: 1, B: 2 },
                oracleText: CLAIM_THE_PRECIOUS.oracleText,
                effects: [
                    { op: "destroy", target: { target: 0 } },
                    { op: "ringTempts", player: "controller" },
                ],
                targetRequirement: { type: "Creature", count: 1 },
            })
        );
    });

    it("Uruk-hai Berserker: an enters trigger whose body is the temptation", () => {
        const def = compiled(URUK_HAI_BERSERKER);
        expect(def.triggerDescriptors?.map((t) => t.effects)).toEqual([
            [{ op: "ringTempts", player: "controller" }],
        ]);
    });
});

describe("'The Ring tempts you' effect clause — refusals (CR 701.54)", () => {
    it("refuses another tempted player", () => {
        expect(refused(sorceryProbe("The Ring tempts target opponent."))).toBe(
            true
        );
    });

    it("refuses a rider on the sentence", () => {
        expect(refused(sorceryProbe("The Ring tempts you twice."))).toBe(true);
    });
});
