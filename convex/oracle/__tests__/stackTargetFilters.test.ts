// Narrowed stack targets and the flat counter tax (CR 701.6a, CR 118.12a,
// issue #4555).
//
// Three layers, each watching a different way this family can go wrong:
//
//  1. GOLDEN forms — a real corpus card compiled whole must produce exactly
//     the Compiled Definition below, one card per accepted form: the activated
//     or triggered ability target (Stifle), the card-type, colour and
//     conditional-colour spell targets (Annul, Gainsay, Red/Blue Elemental
//     Blast, Pyroblast, Hydroblast, Lifeforce), the mana-value limit and its
//     kicked replacement (Prohibit), the spell-or-ability target with the
//     "countered this way" rider (Teferi's Response) and the flat tax
//     (Mana Leak), and the one-type narrowings and the activated ability
//     (Remove Soul, Negate, Spell Pierce, Stronghold Biologist, Bind — issue
//     #4586).
//  2. REFUSALS — the neighbours these rules must NOT read: a colour no card
//     prints, a tax that is not a plain {N}, a rider behind a counter that can
//     never name an ability, a kicked limit with no base limit to replace.
//  3. CONTAINMENT — the narrowed stack phrases belong to the counter verb; no
//     other verb may read them.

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

/** Compile a card and return its definition, failing the test if refused. */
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

const PERMANENT_TYPES = [
    "Artifact",
    "Battle",
    "Creature",
    "Enchantment",
    "Land",
    "Planeswalker",
];

describe("narrowed stack targets of a counter (CR 701.6a, CR 115.2)", () => {
    it("reads 'target activated or triggered ability' — Stifle", () => {
        expect(
            sortKeys(
                compiled(
                    instant(
                        "Stifle",
                        "{U}",
                        "Counter target activated or triggered ability."
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Stifle",
                types: ["Instant"],
                manaCost: { U: 1 },
                oracleText: "Counter target activated or triggered ability.",
                effects: [{ op: "counter", target: { target: 0 } }],
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    spellStackKind: "ability",
                },
            })
        );
    });

    it("reads 'target artifact or enchantment spell' — Annul", () => {
        expect(
            sortKeys(
                compiled(
                    instant(
                        "Annul",
                        "{U}",
                        "Counter target artifact or enchantment spell."
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Annul",
                types: ["Instant"],
                manaCost: { U: 1 },
                oracleText: "Counter target artifact or enchantment spell.",
                effects: [{ op: "counter", target: { target: 0 } }],
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    spellTypeFilter: ["Artifact", "Enchantment"],
                },
            })
        );
    });

    it("reads 'target creature spell' — Remove Soul", () => {
        expect(
            sortKeys(
                compiled(
                    instant(
                        "Remove Soul",
                        "{1}{U}",
                        "Counter target creature spell."
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Remove Soul",
                types: ["Instant"],
                manaCost: { X: 1, U: 1 },
                oracleText: "Counter target creature spell.",
                effects: [{ op: "counter", target: { target: 0 } }],
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    spellTypeFilter: "Creature",
                },
            })
        );
    });

    it("reads 'target noncreature spell' — Negate", () => {
        expect(
            sortKeys(
                compiled(
                    instant(
                        "Negate",
                        "{1}{U}",
                        "Counter target noncreature spell."
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Negate",
                types: ["Instant"],
                manaCost: { X: 1, U: 1 },
                oracleText: "Counter target noncreature spell.",
                effects: [{ op: "counter", target: { target: 0 } }],
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    spellExcludeTypeFilter: "Creature",
                },
            })
        );
    });

    it("reads the narrowing ahead of a flat tax — Spell Pierce", () => {
        expect(
            sortKeys(
                compiled(
                    instant(
                        "Spell Pierce",
                        "{U}",
                        "Counter target noncreature spell unless its controller pays {2}."
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Spell Pierce",
                types: ["Instant"],
                manaCost: { U: 1 },
                oracleText:
                    "Counter target noncreature spell unless its controller pays {2}.",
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
                        then: [{ op: "counter", target: { target: 0 } }],
                    },
                ],
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    spellExcludeTypeFilter: "Creature",
                },
            })
        );
    });

    it("reads 'target activated ability' behind its reminder — Bind", () => {
        expect(
            sortKeys(
                compiled(
                    instant(
                        "Bind",
                        "{1}{G}",
                        "Counter target activated ability. (Mana abilities can't be targeted.)\nDraw a card."
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Bind",
                types: ["Instant"],
                manaCost: { X: 1, G: 1 },
                oracleText:
                    "Counter target activated ability. (Mana abilities can't be targeted.)\nDraw a card.",
                effects: [
                    { op: "counter", target: { target: 0 } },
                    { op: "draw", player: "controller", count: 1 },
                ],
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    spellStackKind: "activated-ability",
                },
            })
        );
    });

    it("reads a one-type narrowing as an activated ability's target — Stronghold Biologist", () => {
        const definition = compiled(
            oracleCard({
                name: "Stronghold Biologist",
                manaCost: "{2}{U}",
                oracleText:
                    "{U}{U}, {T}, Discard a card: Counter target creature spell.",
                typeLine: "Creature — Human Wizard",
                power: "1",
                toughness: "1",
            })
        );
        const ability = definition.activatedAbilities?.[0];
        expect(ability?.targetRequirement).toEqual({
            type: "spell",
            count: 1,
            spellTypeFilter: "Creature",
        });
        expect(ability?.effects).toEqual([
            { op: "counter", target: { target: 0 } },
        ]);
    });

    it("reads 'target blue spell' — Gainsay", () => {
        expect(
            sortKeys(
                compiled(
                    instant("Gainsay", "{1}{U}", "Counter target blue spell.")
                )
            )
        ).toEqual(
            sortKeys({
                name: "Gainsay",
                types: ["Instant"],
                manaCost: { X: 1, U: 1 },
                oracleText: "Counter target blue spell.",
                effects: [{ op: "counter", target: { target: 0 } }],
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    colorFilter: "U",
                },
            })
        );
    });

    it("reads 'target red spell' beside a blue permanent mode — Blue Elemental Blast", () => {
        expect(
            sortKeys(
                compiled(
                    instant(
                        "Blue Elemental Blast",
                        "{U}",
                        "Choose one —\n• Counter target red spell.\n• Destroy target red permanent."
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Blue Elemental Blast",
                types: ["Instant"],
                manaCost: { U: 1 },
                oracleText:
                    "Choose one —\n• Counter target red spell.\n• Destroy target red permanent.",
                modes: [
                    {
                        id: "blue-elemental-blast-mode-1",
                        label: "Counter target red spell",
                        oracleText: "Counter target red spell.",
                        effects: [{ op: "counter", target: { target: 0 } }],
                        targetRequirement: {
                            type: "spell",
                            count: 1,
                            colorFilter: "R",
                        },
                    },
                    {
                        id: "blue-elemental-blast-mode-2",
                        label: "Destroy target red permanent",
                        oracleText: "Destroy target red permanent.",
                        effects: [{ op: "destroy", target: { target: 0 } }],
                        targetRequirement: {
                            type: PERMANENT_TYPES,
                            count: 1,
                            colorFilter: "R",
                        },
                    },
                ],
            })
        );
    });

    it("reads 'target blue spell' as an activated ability's target — Lifeforce", () => {
        expect(
            sortKeys(
                compiled(
                    card(
                        "Lifeforce",
                        "{G}{G}",
                        "Enchantment",
                        "{G}{G}: Counter target black spell."
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Lifeforce",
                types: ["Enchantment"],
                manaCost: { G: 2 },
                oracleText: "{G}{G}: Counter target black spell.",
                activatedAbilities: [
                    {
                        id: "lifeforce-ability",
                        oracleText: "{G}{G}: Counter target black spell.",
                        cost: { mana: { G: 2 } },
                        useStack: true,
                        effects: [{ op: "counter", target: { target: 0 } }],
                        targetRequirement: {
                            type: "spell",
                            count: 1,
                            colorFilter: "B",
                        },
                    },
                ],
            })
        );
    });

    it("reads 'target spell if it's blue' and 'target permanent if it's blue' — Pyroblast", () => {
        expect(
            sortKeys(
                compiled(
                    instant(
                        "Pyroblast",
                        "{R}",
                        "Choose one —\n• Counter target spell if it's blue.\n• Destroy target permanent if it's blue."
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Pyroblast",
                types: ["Instant"],
                manaCost: { R: 1 },
                oracleText:
                    "Choose one —\n• Counter target spell if it's blue.\n• Destroy target permanent if it's blue.",
                modes: [
                    {
                        id: "pyroblast-mode-1",
                        label: "Counter target spell if it's blue",
                        oracleText: "Counter target spell if it's blue.",
                        effects: [{ op: "counter", target: { target: 0 } }],
                        targetRequirement: {
                            type: "spell",
                            count: 1,
                            colorFilter: "U",
                        },
                    },
                    {
                        id: "pyroblast-mode-2",
                        label: "Destroy target permanent if it's blue",
                        oracleText: "Destroy target permanent if it's blue.",
                        effects: [{ op: "destroy", target: { target: 0 } }],
                        targetRequirement: {
                            type: PERMANENT_TYPES,
                            count: 1,
                            colorFilter: "U",
                        },
                    },
                ],
            })
        );
    });

    it("reads the conditional spelling at the other colour — Hydroblast", () => {
        const definition = compiled(
            instant(
                "Hydroblast",
                "{U}",
                "Choose one —\n• Counter target spell if it's red.\n• Destroy target permanent if it's red."
            )
        );
        expect(definition.modes?.map((mode) => mode.targetRequirement)).toEqual(
            [
                { type: "spell", count: 1, colorFilter: "R" },
                { type: PERMANENT_TYPES, count: 1, colorFilter: "R" },
            ]
        );
    });

    // CR 202.3 + CR 702.33g — the limit is the printed digits, and the kicked
    // sentence swaps the announced requirement (it announces no second target).
    it("reads the mana-value limit and its kicked replacement — Prohibit", () => {
        expect(
            sortKeys(
                compiled(
                    instant(
                        "Prohibit",
                        "{1}{U}",
                        "Kicker {2} (You may pay an additional {2} as you cast this spell.)\nCounter target spell if its mana value is 2 or less. If this spell was kicked, counter that spell if its mana value is 4 or less instead."
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Prohibit",
                types: ["Instant"],
                manaCost: { X: 1, U: 1 },
                oracleText:
                    "Kicker {2} (You may pay an additional {2} as you cast this spell.)\nCounter target spell if its mana value is 2 or less. If this spell was kicked, counter that spell if its mana value is 4 or less instead.",
                kickers: [
                    {
                        id: "kicker",
                        description: "Kicker {2}",
                        mana: { X: 2 },
                    },
                ],
                effects: [{ op: "counter", target: { target: 0 } }],
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    mvFilter: { max: 2 },
                },
                kickedTargetRequirement: {
                    type: "spell",
                    count: 1,
                    mvFilter: { max: 4 },
                },
            })
        );
    });

    // CR 115.1 + CR 701.6a + CR 113.7a — a spell OR ability, and the rider
    // that acts on the SOURCE of a countered ability.
    it("reads the spell-or-ability target and its rider — Teferi's Response", () => {
        const definition = compiled(
            instant(
                "Teferi's Response",
                "{1}{U}",
                "Counter target spell or ability an opponent controls that targets a land you control. If a permanent's ability is countered this way, destroy that permanent.\nDraw two cards."
            )
        );
        expect(definition.targetRequirement).toEqual({
            type: "spell",
            count: 1,
            controller: "opponent",
            spellStackKind: "any",
            spellTargetsPermanentFilter: { types: "Land", controller: "you" },
        });
        expect(definition.effects).toEqual([
            { op: "counter", target: { target: 0 }, bindSource: "$source1" },
            { op: "destroy", target: { ref: "$source1" } },
            { op: "draw", player: "controller", count: 2 },
        ]);
    });
});

describe("the flat counter tax (CR 118.12a)", () => {
    it("lowers 'unless its controller pays {N}' to mayPay + if-not — Mana Leak", () => {
        expect(
            sortKeys(
                compiled(
                    instant(
                        "Mana Leak",
                        "{1}{U}",
                        "Counter target spell unless its controller pays {3}."
                    )
                )
            )
        ).toEqual(
            sortKeys({
                name: "Mana Leak",
                types: ["Instant"],
                manaCost: { X: 1, U: 1 },
                oracleText:
                    "Counter target spell unless its controller pays {3}.",
                effects: [
                    {
                        op: "mayPay",
                        player: { controllerOf: { target: 0 } },
                        cost: { X: 3 },
                        prompt: "Pay {3} to prevent your spell from being countered?",
                        bind: "$may1",
                    },
                    {
                        op: "if",
                        predicate: { not: { binding: "$may1" } },
                        then: [{ op: "counter", target: { target: 0 } }],
                    },
                ],
                targetRequirement: { type: "spell", count: 1 },
            })
        );
    });
});

describe("the announced-X counter tax (CR 118.12a, CR 107.3a)", () => {
    it("lowers 'unless its controller pays {X}' to a generic X mayPay — Logic Knot", () => {
        const oracleText =
            "Counter target spell unless its controller pays {X}.";
        expect(
            sortKeys(compiled(instant("Logic Knot", "{X}{U}{U}", oracleText)))
        ).toEqual(
            sortKeys({
                name: "Logic Knot",
                types: ["Instant"],
                manaCost: { X: "X", U: 2 },
                oracleText,
                effects: [
                    {
                        op: "mayPay",
                        player: { controllerOf: { target: 0 } },
                        cost: { genericEqualTo: { X: true } },
                        prompt: "Pay {X} to prevent your spell from being countered?",
                        bind: "$may1",
                    },
                    {
                        op: "if",
                        predicate: { not: { binding: "$may1" } },
                        then: [{ op: "counter", target: { target: 0 } }],
                    },
                ],
                targetRequirement: { type: "spell", count: 1 },
            })
        );
    });

    it("reads the same price ahead of a rider sentence — Condescend", () => {
        const def = compiled(
            instant(
                "Condescend",
                "{X}{U}",
                "Counter target spell unless its controller pays {X}. Scry 2."
            )
        );
        expect(def.effects?.[0]).toMatchObject({
            op: "mayPay",
            cost: { genericEqualTo: { X: true } },
        });
        expect(def.effects?.some((e) => e.op === "scryReorder")).toBe(true);
    });
});

describe("the neighbours these rules refuse (fail-closed, ADR 0105 § 2)", () => {
    // A half-mana symbol: the engine has no half-mana payment, so Flaccify's
    // price is refused rather than rounded.
    it("refuses a half-mana tax — Flaccify", () => {
        expect(
            refusedAt(
                instant(
                    "Flaccify",
                    "{3}{U}",
                    "Counter target spell unless its controller pays {3}{½}."
                )
            )
        ).toBe(
            "effect clause: Counter target spell unless its controller pays {3}{½}"
        );
    });

    // CR 107.3a — "where X is …" defines X by text, so it is not the
    // announced-X price; it stays under its own gap key.
    it("refuses a text-defined X tax — Busted!", () => {
        expect(
            refusedAt(
                instant(
                    "Busted!",
                    "{U}",
                    "Counter target spell unless its controller pays {X}, where X is the number of words in the name with the most words among permanents you control."
                )
            )
        ).toBe(
            "effect clause > number of set > object descriptor: words in the name with the most words among permanents you control"
        );
    });

    // A zero tax would lower to a counterspell that never counters.
    it("refuses a zero tax", () => {
        expect(
            refusedAt(
                instant(
                    "Probe",
                    "{U}",
                    "Counter target spell unless its controller pays {0}."
                )
            )
        ).toBe(
            "effect clause: Counter target spell unless its controller pays {0}"
        );
    });

    // A tax with a rider after it is a different price (Dazzling Denial's
    // "instead" branch), not a Mana Leak with extra words.
    it("refuses a tax with a trailing 'plus an additional' price", () => {
        expect(
            refusedAt(
                instant(
                    "Probe",
                    "{U}",
                    "Counter target spell unless its controller pays {1} plus an additional {1} for each Faerie you control."
                )
            )
        ).toBe(
            "effect clause: Counter target spell unless its controller pays {1} plus an additional {1} for each Faerie you control"
        );
    });

    // Only the colours a printed counter names have a fixture.
    it("refuses a colour no card here prints", () => {
        expect(
            refusedAt(instant("Probe", "{U}", "Counter target green spell."))
        ).toBe(
            "effect clause > target filter > object descriptor: green spell"
        );
    });

    it("refuses a conditional colour past the Blast cycle's two", () => {
        expect(
            refusedAt(
                instant("Probe", "{U}", "Counter target spell if it's green.")
            )
        ).toBe(
            "effect clause > target filter > object descriptor: spell if it's green"
        );
    });

    it("refuses a mana-value limit that is not 'N or less'", () => {
        expect(
            refusedAt(
                instant(
                    "Probe",
                    "{U}",
                    "Counter target spell if its mana value is 2 or greater."
                )
            )
        ).toBe(
            "effect clause > target filter > object descriptor: spell if its mana value is 2 or greater"
        );
    });

    // Trickbind prints the same lead-in with a different consequence; the
    // rider this grammar reads is "destroy that permanent", whole.
    it("refuses a different consequence of a countered ability — Trickbind", () => {
        expect(
            refusedAt(
                instant(
                    "Trickbind",
                    "{1}{U}",
                    "Counter target activated or triggered ability. If a permanent's ability is countered this way, activated abilities of that permanent can't be activated this turn."
                )
            )
        ).toBe(
            "effect clause: If a permanent's ability is countered this way, activated abilities of that permanent can't be activated this turn"
        );
    });

    // A rider behind a counter that can only ever name a spell could never
    // fire; reading it would be accepting a sentence that does nothing.
    it("refuses the rider behind a spell-only counter", () => {
        expect(
            refusedAt(
                instant(
                    "Probe",
                    "{U}",
                    "Counter target spell. If a permanent's ability is countered this way, destroy that permanent."
                )
            )
        ).toBe(
            "sentence assembly: Counter target spell. If a permanent's ability is countered this way, destroy that permanent"
        );
    });

    // The kicked limit replaces a limit; a base counter without one has
    // nothing for the kicker to widen.
    it("refuses a further limit on a one-type narrowing — Exclude's neighbours", () => {
        expect(
            refusedAt(
                instant(
                    "Probe",
                    "{U}",
                    "Counter target creature spell with power 3 or less."
                )
            )
        ).toMatch(/creature spell with power 3 or less/);
    });

    it("refuses an activated ability narrowed by its source — Rust", () => {
        expect(
            refusedAt(
                instant(
                    "Rust",
                    "{G}",
                    "Counter target activated ability from an artifact source."
                )
            )
        ).toMatch(/activated ability from an artifact source/);
    });

    it("refuses a kicked limit with no base limit to replace", () => {
        expect(
            refusedAt(
                card(
                    "Probe",
                    "{1}{U}",
                    "Instant",
                    "Kicker {2}\nCounter target spell. If this spell was kicked, counter that spell if its mana value is 4 or less instead."
                )
            )
        ).toBe(
            "a kicked mana-value limit replaces the limit of the one spell target (CR 702.33g)"
        );
    });

    // The "instead" half is a kicker gate's replacement; standing alone it
    // replaces nothing.
    it("refuses the 'instead' limit outside a kicker gate", () => {
        expect(
            refusedAt(
                instant(
                    "Probe",
                    "{U}",
                    "Counter target spell if its mana value is 2 or less. Counter that spell if its mana value is 4 or less instead."
                )
            )
        ).toBe(
            'a counter limit "instead" is a kicker gate\'s replacement (CR 702.33g)'
        );
    });
});

describe("the narrowed stack phrases are the counter verb's own", () => {
    it("lets no other verb read an activated or triggered ability target", () => {
        expect(
            refusedAt(
                instant(
                    "Probe",
                    "{U}",
                    "Copy target activated or triggered ability."
                )
            )
        ).toMatch(/activated or triggered ability/);
    });

    it("lets no other verb read a colour-narrowed spell target", () => {
        expect(
            refusedAt(
                instant(
                    "Probe",
                    "{U}",
                    "Target blue spell becomes the color of your choice until end of turn."
                )
            )
        ).toMatch(/blue spell/);
    });

    // Reprieve's verb reads the bare "target spell", so it is the verb a
    // narrowing leaked into the shared target filter would reach at once.
    it.each([
        "target creature spell",
        "target noncreature spell",
        "target activated ability",
    ])("lets the bounce verb read no '%s'", (phrase) => {
        expect(
            compileCard(
                instant(
                    "Reprieve",
                    "{1}{W}",
                    "Return target spell to its owner's hand."
                )
            ).state
        ).not.toBe("unparsed");
        expect(
            refusedAt(
                instant(
                    "Probe",
                    "{1}{W}",
                    `Return ${phrase} to its owner's hand.`
                )
            )
        ).toMatch(phrase.slice("target ".length));
    });

    it("lets no other verb read 'permanent if it's <colour>'", () => {
        expect(
            refusedAt(
                instant("Probe", "{U}", "Exile target permanent if it's blue.")
            )
        ).toMatch(/permanent if it's blue/);
    });
});

describe("the unconditional mana-value bound on a stack target (CR 202.3, CR 115.2)", () => {
    it("reads a plain bound — Minor Misstep", () => {
        expect(
            compiled(
                instant(
                    "Minor Misstep",
                    "{U}",
                    "Counter target spell with mana value 1 or less."
                )
            ).effects
        ).toEqual([{ op: "counter", target: { target: 0 } }]);
        expect(
            compiled(
                instant(
                    "Minor Misstep",
                    "{U}",
                    "Counter target spell with mana value 1 or less."
                )
            ).targetRequirement
        ).toEqual({ type: "spell", count: 1, mvFilter: { max: 1 } });
    });

    // CR 105.1 — "red or green" is an OR over the two colours.
    it("reads a two-colour bounded mode — Change the Equation", () => {
        const definition = compiled(
            instant(
                "Change the Equation",
                "{1}{U}",
                "Choose one —\n• Counter target spell with mana value 2 or less.\n• Counter target red or green spell with mana value 6 or less."
            )
        );
        expect(definition.modes?.map((mode) => mode.targetRequirement)).toEqual(
            [
                { type: "spell", count: 1, mvFilter: { max: 2 } },
                {
                    type: "spell",
                    count: 1,
                    colorFilterAny: ["R", "G"],
                    mvFilter: { max: 6 },
                },
            ]
        );
    });

    it("refuses the neighbours: other colour pairs and a colour pair's lower bound", () => {
        expect(
            refusedAt(
                instant(
                    "X",
                    "{U}",
                    "Counter target white or blue spell with mana value 6 or less."
                )
            )
        ).toMatch(/white or blue spell with mana value 6 or less/);
        expect(
            refusedAt(
                instant(
                    "X",
                    "{U}",
                    "Counter target red or green spell with mana value 6 or greater."
                )
            )
        ).toMatch(/red or green spell with mana value 6 or greater/);
    });
});
