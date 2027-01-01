// Keyword lines with a type parameter: "[Type]cycling [cost]" (CR 702.29e)
// and "Affinity for [text]" (CR 702.41a). One shared reader
// (`readTypeParameter`) reads the noun for both: one card type, one subtype,
// or "basic land".
//
//  1. GOLDEN — a real corpus card compiled whole lands its parameter in the
//     field the engine reads: the library search filter of the catalogue's
//     own `typecyclingAbility`, the count filter of the `affinity` factory.
//  2. REFUSALS — the neighbours each rule must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { readTypeParameter } from "../grammar/shared/typeParameter";
import {
    affinityRule,
    cyclingRule,
    typecyclingRule,
} from "../grammar/slots/keywordLine";
import { oracleCard, parseContext } from "./oracle.fixture";

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const ASH_BARRENS_TEXT =
    "{T}: Add {C}.\nBasic landcycling {1} ({1}, Discard this card: Search your library for a basic land card, reveal it, put it into your hand, then shuffle.)";

describe("the type parameter reader", () => {
    it.each([
        ["artifacts", "plural", { type: "Artifact" }],
        ["creatures", "plural", { type: "Creature" }],
        ["Frogs", "plural", { subtype: "Frog" }],
        ["Plains", "singular", { subtype: "Plains" }],
        ["Wizard", "singular", { subtype: "Wizard" }],
        ["Basic land", "singular", { type: "Land", supertype: "Basic" }],
    ] as const)("%s (%s)", (noun, number, parameter) => {
        const read = readTypeParameter(noun, number, parseContext());
        expect(read.ok && read.value).toEqual(parameter);
    });

    it.each([
        ["artifact", "plural"],
        ["Islands", "singular"],
        ["snow lands", "plural"],
        ["tokens", "plural"],
        ["Frogs you control", "plural"],
        ["artifact creatures", "plural"],
        ["Affinity", "singular"],
    ] as const)("REFUSES %s (%s)", (noun, number) => {
        expect(readTypeParameter(noun, number, parseContext()).ok).toBe(false);
    });
});

describe("[Type]cycling [cost] (CR 702.29e)", () => {
    it("Ash Barrens: basic landcycling searches for a basic land card", () => {
        expect(
            compiled(
                oracleCard({
                    name: "Ash Barrens",
                    manaCost: "",
                    typeLine: "Land",
                    power: undefined,
                    toughness: undefined,
                    oracleText: ASH_BARRENS_TEXT,
                })
            )
        ).toEqual({
            name: "Ash Barrens",
            types: ["Land"],
            oracleText: ASH_BARRENS_TEXT,
            activatedAbilities: [
                {
                    id: "ash-barrens-mana",
                    oracleText: "{T}: Add {C}.",
                    cost: { tap: true },
                    useStack: false,
                    manaProduced: { C: 1 },
                },
                {
                    id: "cycling",
                    oracleText:
                        "Basic landcycling {1} ({1}, Discard this card: Search your library for a basic land card, reveal it, put it into your hand, then shuffle.)",
                    cost: {
                        mana: { generic: 1 },
                        discardThis: true,
                        cyclingCost: true,
                    },
                    activateFromHand: true,
                    useStack: true,
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            filter: { type: "Land", supertype: "Basic" },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a basic land card (or none).",
                            bind: "$typecycled",
                        },
                        {
                            op: "reveal",
                            player: "controller",
                            cards: { ref: "$typecycled" },
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$typecycled" },
                            player: "controller",
                            from: "library",
                            to: "hand",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "controller",
                        },
                    ],
                },
            ],
        });
    });

    it.each([
        ["Islandcycling {2}", { subtype: "Island" }],
        ["Plainscycling {1}", { subtype: "Plains" }],
        ["Wizardcycling {3}", { subtype: "Wizard" }],
        ["Basic landcycling {1}{G}", { type: "Land", supertype: "Basic" }],
    ])("%s reads its type parameter", (line, parameter) => {
        const read = typecyclingRule.run(line, parseContext());
        expect(read.ok && read.value.kind === "typecycling").toBe(true);
        expect(
            read.ok && read.value.kind === "typecycling" && read.value.parameter
        ).toEqual(parameter);
    });

    it("the compiled search reads a subtype the way the catalogue writes it", () => {
        const ability = compiled(
            oracleCard({
                name: "Wirewood Guardian",
                manaCost: "{5}{G}{G}",
                typeLine: "Creature — Elf Mutant",
                power: "6",
                toughness: "6",
                oracleText:
                    "Forestcycling {2} ({2}, Discard this card: Search your library for a Forest card, reveal it, put it into your hand, then shuffle.)",
            })
        ).activatedAbilities![0]!;
        expect(ability.oracleText).toBe(
            "Forestcycling {2} ({2}, Discard this card: Search your library for a Forest card, reveal it, put it into your hand, then shuffle.)"
        );
        expect(ability.effects![0]).toMatchObject({
            kind: "search-library",
            filter: { subtype: "Forest" },
        });
    });

    it.each([
        // Two card types: an intersection the search filter cannot say.
        "Artifact landcycling {2}",
        // Not a type.
        "Affinitycycling {2}",
        // Two typecycling abilities: one cycling ability id per card.
        "Plainscycling {2}, islandcycling {2}",
        // The word is singular.
        "Islandscycling {2}",
        // Every cost the cycling cost reader refuses.
        "Swampcycling {X}",
        "Swampcycling—Pay 2 life.",
    ])("REFUSES %s", (line) => {
        expect(typecyclingRule.run(line, parseContext()).ok).toBe(false);
    });

    it("plain cycling stays its own rule: a typecycling line is not a draw", () => {
        expect(cyclingRule.run("Plainscycling {1}", parseContext()).ok).toBe(
            false
        );
        expect(typecyclingRule.run("Cycling {1}", parseContext()).ok).toBe(
            false
        );
    });

    it("REFUSES a card declaring typecycling beside cycling (one ability id per card)", () => {
        expect(
            compileCard(
                oracleCard({
                    name: "Double Cycler",
                    oracleText: "Cycling {1}\nSwampcycling {2}",
                })
            ).state
        ).toBe("unparsed");
    });
});

describe("Affinity for [type] (CR 702.41a)", () => {
    it("Myr Enforcer: affinity for artifacts counts artifacts you control", () => {
        const def = compiled(
            oracleCard({
                name: "Myr Enforcer",
                manaCost: "{7}",
                typeLine: "Artifact Creature — Myr",
                power: "4",
                toughness: "4",
                oracleText:
                    "Affinity for artifacts (This spell costs {1} less to cast for each artifact you control.)",
            })
        );
        expect(def.staticAbilities).toEqual(["affinity for artifacts"]);
        expect(def.selfCostReduction).toEqual({
            costReduction: {
                perCount: { X: 1 },
                countFilter: { types: "Artifact" },
            },
        });
    });

    it.each([
        ["Affinity for artifacts", "artifacts", { type: "Artifact" }],
        ["Affinity for creatures", "creatures", { type: "Creature" }],
        ["Affinity for Frogs", "Frogs", { subtype: "Frog" }],
    ])("%s", (line, quality, parameter) => {
        const read = affinityRule.run(line, parseContext());
        expect(read.ok && read.value).toEqual({
            kind: "affinity",
            quality,
            parameter,
        });
    });
});
