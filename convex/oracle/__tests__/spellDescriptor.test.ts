// The spell descriptor of a stack target: "target [<types>] spell [with mana
// value <bound>]" (CR 205.2a, CR 202.3, CR 115.2; `spellDescriptorRequirement`
// in `grammar/shared/targetFilter.ts`).
//
//  1. GOLDEN forms — a real corpus card compiled whole, one card per accepted
//     form: one card type (Envelop), its negation (Revolutionary Rebuff), the
//     exact mana value (Mental Misstep), "N or greater" (Disdainful Stroke),
//     the announced X (Spell Blast).
//  2. POSITIONS — the one reading behind the spell, modal-spell and
//     activated-ability slots (Envelop, Steel Sabotage, Arenson's Aura) and
//     with both facets at once (Horribly Awry's descriptor).
//  3. REFUSALS — the neighbours the descriptor must NOT read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function card(
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string
) {
    return oracleCard({
        name,
        manaCost,
        oracleText,
        typeLine,
        power: undefined,
        toughness: undefined,
    });
}

function instant(name: string, manaCost: string, oracleText: string) {
    return card(name, manaCost, "Instant", oracleText);
}

function compiled(c: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(c);
    if (outcome.state === "unparsed")
        throw new Error(`${c.name} unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

/** WHERE the compiler gave up on a card it refuses (exactly one gap). */
function refusedAt(c: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(c);
    if (outcome.state !== "unparsed")
        throw new Error(`${c.name} parsed, but should not have`);
    if (outcome.gaps.length !== 1)
        throw new Error(
            `${c.name}: expected one gap, got ${JSON.stringify(outcome.gaps)}`
        );
    const gap = outcome.gaps[0]!;
    return gap.attribution === undefined
        ? gap.reason
        : `${gap.attribution.path.join(" > ")}: ${gap.attribution.span}`;
}

const COUNTER = [{ op: "counter", target: { target: 0 } }];

describe("the type facet of a spell target (CR 205.2a)", () => {
    it("reads one card type — Envelop", () => {
        expect(
            sortKeys(
                compiled(
                    instant("Envelop", "{U}", "Counter target sorcery spell.")
                )
            )
        ).toEqual(
            sortKeys({
                name: "Envelop",
                types: ["Instant"],
                manaCost: { U: 1 },
                oracleText: "Counter target sorcery spell.",
                effects: COUNTER,
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    spellTypeFilter: "Sorcery",
                },
            })
        );
    });

    it("reads a negated card type ahead of a tax — Revolutionary Rebuff", () => {
        const text =
            "Counter target nonartifact spell unless its controller pays {2}.";
        expect(
            sortKeys(compiled(instant("Revolutionary Rebuff", "{1}{U}", text)))
        ).toEqual(
            sortKeys({
                name: "Revolutionary Rebuff",
                types: ["Instant"],
                manaCost: { X: 1, U: 1 },
                oracleText: text,
                effects: [
                    {
                        op: "mayPay",
                        player: { controllerOf: { target: 0 } },
                        cost: { X: 2 },
                        prompt: "Pay {2} to prevent your spell from being countered?",
                        bind: "$may1",
                    },
                    {
                        op: "if",
                        predicate: { not: { binding: "$may1" } },
                        then: COUNTER,
                    },
                ],
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    spellExcludeTypeFilter: "Artifact",
                },
            })
        );
    });
});

describe("the mana value facet of a spell target (CR 202.3)", () => {
    it("reads an exact mana value — Mental Misstep", () => {
        const text =
            "({U/P} can be paid with either {U} or 2 life.)\nCounter target spell with mana value 1.";
        expect(
            sortKeys(compiled(instant("Mental Misstep", "{U/P}", text)))
        ).toEqual(
            sortKeys({
                name: "Mental Misstep",
                types: ["Instant"],
                manaCost: { phyrexian: { U: 1 } },
                oracleText: text,
                effects: COUNTER,
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    mvFilter: { equals: 1 },
                },
            })
        );
    });

    it("reads 'N or greater' — Disdainful Stroke", () => {
        const text = "Counter target spell with mana value 4 or greater.";
        expect(
            sortKeys(compiled(instant("Disdainful Stroke", "{1}{U}", text)))
        ).toEqual(
            sortKeys({
                name: "Disdainful Stroke",
                types: ["Instant"],
                manaCost: { X: 1, U: 1 },
                oracleText: text,
                effects: COUNTER,
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    mvFilter: { min: 4 },
                },
            })
        );
    });

    // CR 202.3e — on the stack, the countered spell's X is the number chosen
    // for it; the bound is the X this spell announced (CR 107.3a).
    it("reads the announced X — Spell Blast", () => {
        const text =
            "Counter target spell with mana value X. (For example, if that spell's mana cost is {3}{U}{U}, X is 5.)";
        expect(
            sortKeys(compiled(instant("Spell Blast", "{X}{U}", text)))
        ).toEqual(
            sortKeys({
                name: "Spell Blast",
                types: ["Instant"],
                manaCost: { X: "X", U: 1 },
                oracleText: text,
                effects: COUNTER,
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    mvFilter: { equals: "X" },
                },
            })
        );
    });
});

describe("one descriptor behind every position that counters", () => {
    it("reads a modal spell's mode — Steel Sabotage", () => {
        const definition = compiled(
            instant(
                "Steel Sabotage",
                "{U}",
                "Choose one —\n• Counter target artifact spell.\n• Return target artifact to its owner's hand."
            )
        );
        expect(definition.modes?.map((mode) => mode.targetRequirement)).toEqual(
            [
                { type: "spell", count: 1, spellTypeFilter: "Artifact" },
                { type: "Artifact", count: 1 },
            ]
        );
    });

    it("reads an activated ability's target — Arenson's Aura", () => {
        const definition = compiled(
            card(
                "Arenson's Aura",
                "{2}{W}",
                "Enchantment",
                "{W}, Sacrifice an enchantment: Destroy target enchantment.\n{3}{U}{U}: Counter target enchantment spell."
            )
        );
        expect(definition.activatedAbilities?.[1]?.targetRequirement).toEqual({
            type: "spell",
            count: 1,
            spellTypeFilter: "Enchantment",
        });
        expect(definition.activatedAbilities?.[1]?.effects).toEqual(COUNTER);
    });

    it("reads a triggered ability's target", () => {
        const definition = compiled(
            oracleCard({
                name: "Probe Sprite",
                manaCost: "{1}{U}",
                typeLine: "Creature — Faerie",
                oracleText:
                    "When this creature enters, counter target instant spell with mana value 2 or less.",
                power: "1",
                toughness: "1",
            })
        );
        expect(definition.triggerDescriptors?.[0]?.targetRequirement).toEqual({
            type: "spell",
            count: 1,
            spellTypeFilter: "Instant",
            mvFilter: { max: 2 },
        });
    });

    // Both facets at once: the line's refusal sits past the descriptor, on
    // the "exile it instead" rider, which is another rule's.
    it("reads both facets together — Horribly Awry's descriptor", () => {
        expect(
            refusedAt(
                card(
                    "Horribly Awry",
                    "{1}{U}",
                    "Instant",
                    "Devoid (This card has no color.)\nCounter target creature spell with mana value 4 or less. If that spell is countered this way, exile it instead of putting it into its owner's graveyard."
                )
            )
        ).toBe(
            "effect clause: If that spell is countered this way, exile it instead of putting it into its owner's graveyard"
        );
    });
});

describe("the neighbours the descriptor refuses (fail-closed, ADR 0105 § 2)", () => {
    it.each([
        ["a subtype", "Counter target Aura spell.", "Aura spell"],
        ["a supertype", "Counter target legendary spell.", "legendary spell"],
        [
            "a colour beside a type",
            "Counter target blue instant spell.",
            "blue instant spell",
        ],
        [
            "a negation inside a list",
            "Counter target nonartifact or creature spell.",
            "nonartifact or creature spell",
        ],
        [
            "a type named twice",
            "Counter target artifact or artifact spell.",
            "artifact or artifact spell",
        ],
        [
            "a computed bound with no X",
            "Counter target spell with mana value less than or equal to the number of cards in its controller's graveyard.",
            "spell with mana value less than or equal to the number of cards in its controller's graveyard",
        ],
        [
            "an X with a direction",
            "Counter target spell with mana value X or less.",
            "spell with mana value X or less",
        ],
    ])("refuses %s", (_neighbour, text, span) => {
        expect(refusedAt(instant("Probe", "{X}{U}", text))).toBe(
            `effect clause > target filter > object descriptor: ${span}`
        );
    });

    // CR 107.3 — with no {X} to announce, X would silently read 0.
    it("refuses the announced X on a source with no {X}", () => {
        expect(
            refusedAt(
                instant(
                    "Probe",
                    "{U}",
                    "Counter target spell with mana value X."
                )
            )
        ).toBe(
            "a target filter reads X but its source announces no {X} (CR 107.3)"
        );
    });

    // The descriptor is the counter verb's: a bounce of a stack object keeps
    // reading only the bare "target spell".
    it("lends no other verb the narrowing", () => {
        expect(
            refusedAt(
                instant(
                    "Probe",
                    "{1}{W}",
                    "Return target artifact spell to its owner's hand."
                )
            )
        ).toMatch(/artifact spell/);
    });
});
