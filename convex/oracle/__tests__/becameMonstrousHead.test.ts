// The "becomes monstrous" trigger head: "when this creature becomes
// monstrous" (CR 701.37a), over the engine's `PERMANENT_BECAME_MONSTROUS`
// event, alone and as the second half of "enters or becomes monstrous"
// (CR 603.2 — one Oracle line, one ability over either event).
//
// The engine half (does the expanded ability FIRE on the transition?) is
// `convex/cards/__tests__/triggerHeadWidening.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

/** Arbor Colossus's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const ARBOR_COLOSSUS: OracleCard = {
    oracleId: "bec585af-0c59-46a7-838f-d747c80a9e97",
    name: "Arbor Colossus",
    manaCost: "{2}{G}{G}{G}",
    typeLine: "Creature — Giant",
    oracleText:
        "Reach\n{3}{G}{G}{G}: Monstrosity 3. (If this creature isn't monstrous, put three +1/+1 counters on it and it becomes monstrous.)\nWhen this creature becomes monstrous, destroy target creature with flying an opponent controls.",
    power: "6",
    toughness: "6",
    layout: "normal",
};

/** Alpha Deathclaw's corpus row, verbatim. */
const ALPHA_DEATHCLAW: OracleCard = {
    oracleId: "0a7d0d1f-a5ac-4db9-860c-9fcbe3fd9e71",
    name: "Alpha Deathclaw",
    manaCost: "{4}{B}{G}",
    typeLine: "Creature — Lizard Mutant",
    oracleText:
        "Menace, trample\nWhen this creature enters or becomes monstrous, destroy target permanent.\n{5}{B}{G}: Monstrosity 4. (If this creature isn't monstrous, put four +1/+1 counters on it and it becomes monstrous.)",
    power: "6",
    toughness: "6",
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

const probe = (line: string): OracleCard =>
    oracleCard({
        name: "Probe Monster",
        manaCost: "{2}{G}",
        typeLine: "Creature — Beast",
        oracleText: `{5}{G}: Monstrosity 3.\n${line}`,
    });

/** The trigger heads the card compiles to, or the gaps that refused it. */
function heads(card: OracleCard): unknown {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed") return outcome.gaps;
    return (outcome.definition.triggerDescriptors ?? []).map((d) => d.head);
}

describe("'becomes monstrous' trigger head — goldens (CR 701.37a)", () => {
    it("Arbor Colossus: the source becoming monstrous, with a targeted body", () => {
        expect(sortKeys(compiled(ARBOR_COLOSSUS))).toEqual(
            sortKeys({
                name: "Arbor Colossus",
                types: ["Creature"],
                subtypes: ["Giant"],
                manaCost: { X: 2, G: 3 },
                power: 6,
                toughness: 6,
                oracleText: ARBOR_COLOSSUS.oracleText,
                staticAbilities: ["reach"],
                activatedAbilities: [
                    {
                        id: "arbor-colossus-ability",
                        oracleText: "{3}{G}{G}{G}: Monstrosity 3.",
                        cost: { mana: { X: 3, G: 3 } },
                        useStack: true,
                        effects: [
                            {
                                op: "monstrosity",
                                target: { ref: "$source" },
                                count: 3,
                            },
                        ],
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "arbor-colossus-trigger",
                        oracleText:
                            "When this creature becomes monstrous, destroy target creature with flying an opponent controls.",
                        head: { kind: "became-monstrous", scope: "self" },
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            requireAbility: "flying",
                            controller: "opponent",
                        },
                        effects: [{ op: "destroy", target: { target: 0 } }],
                    },
                ],
            })
        );
    });

    it("Alpha Deathclaw: 'enters or becomes monstrous' is ONE union descriptor (CR 603.2)", () => {
        expect(sortKeys(compiled(ALPHA_DEATHCLAW))).toEqual(
            sortKeys({
                name: "Alpha Deathclaw",
                types: ["Creature"],
                subtypes: ["Lizard", "Mutant"],
                manaCost: { X: 4, B: 1, G: 1 },
                power: 6,
                toughness: 6,
                oracleText: ALPHA_DEATHCLAW.oracleText,
                staticAbilities: ["menace", "trample"],
                activatedAbilities: [
                    {
                        id: "alpha-deathclaw-ability",
                        oracleText: "{5}{B}{G}: Monstrosity 4.",
                        cost: { mana: { X: 5, B: 1, G: 1 } },
                        useStack: true,
                        effects: [
                            {
                                op: "monstrosity",
                                target: { ref: "$source" },
                                count: 4,
                            },
                        ],
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "alpha-deathclaw-trigger",
                        oracleText:
                            "When this creature enters or becomes monstrous, destroy target permanent.",
                        head: {
                            kind: "union",
                            heads: [
                                { kind: "entered", scope: "self" },
                                { kind: "became-monstrous", scope: "self" },
                            ],
                        },
                        targetRequirement: {
                            type: [
                                "Artifact",
                                "Battle",
                                "Creature",
                                "Enchantment",
                                "Land",
                                "Planeswalker",
                            ],
                            count: 1,
                        },
                        effects: [{ op: "destroy", target: { target: 0 } }],
                    },
                ],
            })
        );
    });
});

describe("'becomes monstrous' trigger head (CR 701.37a)", () => {
    it("reads the source becoming monstrous", () => {
        expect(
            heads(probe("When this creature becomes monstrous, draw a card."))
        ).toEqual([{ kind: "became-monstrous", scope: "self" }]);
    });

    it("reads 'enters or becomes monstrous' as ONE union head (CR 603.2)", () => {
        expect(
            heads(
                probe(
                    "When this creature enters or becomes monstrous, destroy target permanent."
                )
            )
        ).toEqual([
            {
                kind: "union",
                heads: [
                    { kind: "entered", scope: "self" },
                    { kind: "became-monstrous", scope: "self" },
                ],
            },
        ]);
    });

    it("refuses a monstrous permanent other than the source: no subject is read", () => {
        const outcome = compileCard(
            probe(
                "Whenever a creature you control becomes monstrous, draw a card."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});
