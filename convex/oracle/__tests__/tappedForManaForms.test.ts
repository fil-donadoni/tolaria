// "<A permanent> is tapped for mana" heads read through ONE shared subject
// (CR 106.12), and the mana the body adds as its argument (CR 605.1b).
//
//  1. GOLDENS — real corpus cards compiled whole, `sortKeys` equality, one per
//     accepted form ("one mana of any color" is Verdant Haven's row in
//     `grammar/fixtures.ts`).
//  2. SHARED — the same subject word read in every position that takes it.
//  3. REFUSALS — the neighbours these rules must NOT read.

import { describe, expect, it } from "vitest";
import { colorChoiceModes } from "../../cards/abilities/chooseColor";
import type { EffectOp } from "../../cards/types";
import { compileCard } from "../compile";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import { sortKeys } from "../gates";
import { oracleCard, parseContext } from "./oracle.fixture";

type Overrides = Parameters<typeof oracleCard>[0];

const nonCreature = (overrides: Overrides) =>
    oracleCard({ power: undefined, toughness: undefined, ...overrides });

const enchantment = (body: string) =>
    nonCreature({ name: "Probe", typeLine: "Enchantment", oracleText: body });

const aura = (body: string) =>
    nonCreature({
        name: "Probe Aura",
        typeLine: "Enchantment — Aura",
        oracleText: `Enchant land\n${body}`,
    });

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const TAPPER = { ref: "$event.controllerId" } as const;

/** "One mana of any color" to `player`: the colour is picked on resolution. */
const anyColor = (name: string): EffectOp => ({
    op: "optionChoice",
    player: TAPPER,
    prompt: `${name}: add mana of which color?`,
    modes: colorChoiceModes((color) => [
        { op: "addMana", mana: { [color]: 1 }, player: TAPPER },
    ]),
});

const FESTIVAL =
    "Whenever enchanted land is tapped for mana, its controller adds an additional two mana in any combination of colors.";
const GUIDANCE =
    "Whenever enchanted land is tapped for mana, its controller adds an additional {G} for each Elf on the battlefield.";
const SPRAWL =
    "Whenever enchanted Forest is tapped for mana, its controller adds an additional one mana of the chosen color.";
const ORCHARD =
    "Whenever you tap this land for mana, target opponent creates a 1/1 colorless Spirit creature token.";
const DRUID =
    "Whenever you tap this creature for mana, it deals 1 damage to each opponent.";
const REVENANT = "Whenever you tap a Swamp for mana, add an additional {B}.";
const LEYLINE = "Whenever you tap a creature for mana, add an additional {G}.";
const BLOOM =
    "Whenever a Forest is tapped for mana, its controller adds an additional {G}.";
const LEAPER =
    "Whenever a player taps a basic land for mana, that player adds one mana of any type that land produced.";
const KEEPER =
    "Whenever a player taps a Mountain, Forest, or Plains for mana, that player adds one mana of any type that land produced.";
const EARTH =
    "Whenever a player taps a nonbasic land for mana, this enchantment deals 1 damage to that player.";
const OVERABUNDANCE =
    "Whenever a player taps a land for mana, that player adds one mana of any type that land produced, and this enchantment deals 1 damage to the player.";

describe("tapped-for-mana forms — goldens", () => {
    it("Market Festival: two mana in any combination are two picks", () => {
        const text = `Enchant land\n${FESTIVAL}`;
        expect(
            sortKeys(
                compiled(
                    nonCreature({
                        name: "Market Festival",
                        manaCost: "{3}{G}",
                        typeLine: "Enchantment — Aura",
                        oracleText: text,
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Market Festival",
                types: ["Enchantment"],
                subtypes: ["Aura"],
                manaCost: { X: 3, G: 1 },
                oracleText: text,
                targetRequirement: { type: "Land", count: 1 },
                triggerDescriptors: [
                    {
                        id: "market-festival-trigger",
                        oracleText: FESTIVAL,
                        head: { kind: "tapped-for-mana", scope: "host" },
                        effects: [
                            anyColor("Market Festival"),
                            anyColor("Market Festival"),
                        ],
                    },
                ],
            })
        );
    });

    it("Elvish Guidance: a pip per member of a counted set (CR 107.1)", () => {
        const text = `Enchant land\n${GUIDANCE}`;
        expect(
            sortKeys(
                compiled(
                    nonCreature({
                        name: "Elvish Guidance",
                        manaCost: "{2}{G}",
                        typeLine: "Enchantment — Aura",
                        oracleText: text,
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Elvish Guidance",
                types: ["Enchantment"],
                subtypes: ["Aura"],
                manaCost: { X: 2, G: 1 },
                oracleText: text,
                targetRequirement: { type: "Land", count: 1 },
                triggerDescriptors: [
                    {
                        id: "elvish-guidance-trigger",
                        oracleText: GUIDANCE,
                        head: { kind: "tapped-for-mana", scope: "host" },
                        effects: [
                            {
                                op: "addMana",
                                mana: {
                                    G: {
                                        count: {
                                            acrossAllPlayers: true,
                                            zone: "battlefield",
                                            filter: { subtype: "Elf" },
                                        },
                                    },
                                },
                                player: TAPPER,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Utopia Sprawl: the enchanted Forest, and the chosen color (CR 607.2d)", () => {
        const text = `Enchant Forest\nAs this Aura enters, choose a color.\n${SPRAWL}`;
        const definition = compiled(
            nonCreature({
                name: "Utopia Sprawl",
                manaCost: "{G}",
                typeLine: "Enchantment — Aura",
                oracleText: text,
            })
        );
        expect(definition.modes?.map((mode) => mode.id)).toEqual([
            "W",
            "U",
            "B",
            "R",
            "G",
        ]);
        const { modes: _modes, ...rest } = definition;
        expect(sortKeys(rest)).toEqual(
            sortKeys({
                name: "Utopia Sprawl",
                types: ["Enchantment"],
                subtypes: ["Aura"],
                manaCost: { G: 1 },
                oracleText: text,
                targetRequirement: {
                    type: "Land",
                    count: 1,
                    subtypeFilter: ["Forest"],
                },
                entersWith: { asEnters: [{ kind: "mode" }] },
                triggerDescriptors: [
                    {
                        id: "utopia-sprawl-trigger",
                        oracleText: SPRAWL,
                        head: {
                            kind: "tapped-for-mana",
                            scope: "host",
                            filter: { subtypes: "Forest" },
                        },
                        effects: [
                            {
                                op: "addMana",
                                mana: { chosen: 1 },
                                player: TAPPER,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Forbidden Orchard: the source itself, with a target (CR 605.5a)", () => {
        const [ability] = compiled(
            nonCreature({
                name: "Forbidden Orchard",
                manaCost: "",
                typeLine: "Land",
                oracleText: `{T}: Add one mana of any color.\n${ORCHARD}`,
            })
        ).triggerDescriptors!;
        expect(ability!.head).toEqual({
            kind: "tapped-for-mana",
            scope: "self",
        });
        expect(ability!.targetRequirement).toEqual({
            type: "player",
            count: 1,
            controller: "opponent",
        });
        expect(ability!.effects).toMatchObject([
            {
                op: "createToken",
                controller: { target: 0 },
                token: { name: "Spirit", power: 1, toughness: 1 },
            },
        ]);
    });

    it("Zhur-Taa Druid: 'it' behind the source's own tap is the source", () => {
        const text = `{T}: Add {G}.\n${DRUID}`;
        const definition = compiled(
            oracleCard({
                name: "Zhur-Taa Druid",
                manaCost: "{R}{G}",
                typeLine: "Creature — Human Druid",
                oracleText: text,
                power: "1",
                toughness: "1",
            })
        );
        expect(sortKeys(definition.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "zhur-taa-druid-trigger",
                    oracleText: DRUID,
                    head: { kind: "tapped-for-mana", scope: "self" },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: 1,
                            to: { player: "opponent" },
                        },
                    ],
                },
            ])
        );
    });

    it.each([
        [
            "you tap a Swamp (Nirkana Revenant)",
            REVENANT,
            { scope: "yours", filter: { subtypes: "Swamp" } },
            [{ op: "addMana", mana: { B: 1 } }],
        ],
        [
            "you tap a creature (Leyline of Abundance)",
            LEYLINE,
            { scope: "yours", filter: { types: "Creature" } },
            [{ op: "addMana", mana: { G: 1 } }],
        ],
        [
            "a Forest is tapped (Vernal Bloom)",
            BLOOM,
            { scope: "any", filter: { subtypes: "Forest" } },
            [{ op: "addMana", mana: { G: 1 }, player: TAPPER }],
        ],
        [
            "a player taps a basic land (Lavaleaper, CR 205.4a)",
            LEAPER,
            { scope: "any", filter: { types: "Land", supertypes: "Basic" } },
            [{ op: "addManaOfProducedType", player: TAPPER }],
        ],
        [
            "a player taps one of three land types (Keeper of Progenitus)",
            KEEPER,
            {
                scope: "any",
                filter: { subtypes: ["Mountain", "Forest", "Plains"] },
            },
            [{ op: "addManaOfProducedType", player: TAPPER }],
        ],
        [
            "a player taps a nonbasic land (Burning Earth)",
            EARTH,
            {
                scope: "any",
                filter: { types: "Land", excludeSupertypes: "Basic" },
            },
            [{ op: "dealDamage", amount: 1, to: { player: TAPPER } }],
        ],
        [
            "mana and damage to the same player (Overabundance)",
            OVERABUNDANCE,
            { scope: "any" },
            [
                { op: "addManaOfProducedType", player: TAPPER },
                { op: "dealDamage", amount: 1, to: { player: TAPPER } },
            ],
        ],
    ])("%s", (_form, text, head, effects) => {
        expect(sortKeys(compiled(enchantment(text)))).toEqual(
            sortKeys({
                name: "Probe",
                types: ["Enchantment"],
                manaCost: { X: 1, G: 1 },
                oracleText: text,
                triggerDescriptors: [
                    {
                        id: "probe-trigger",
                        oracleText: text,
                        head: { kind: "tapped-for-mana", ...head },
                        effects,
                    },
                ],
            })
        );
    });
});

describe("tapped-for-mana — one subject, four positions (CR 106.12)", () => {
    const subject = (span: string) => {
        const head = triggerHeadRule.run(span, parseContext());
        if (!head.ok || head.value.kind !== "tapped-for-mana") return null;
        return [head.value.scope, head.value.tapped?.filter];
    };

    it.each([
        ["Whenever enchanted Forest is tapped for mana", "host"],
        ["Whenever a Forest is tapped for mana", "any"],
        ["Whenever a player taps a Forest for mana", "any"],
        ["Whenever you tap a Forest for mana", "yours"],
    ])("%s", (span, scope) => {
        expect(subject(span)).toEqual([scope, { subtypes: "Forest" }]);
    });
});

describe("tapped-for-mana forms — refusals", () => {
    const refused = (card: ReturnType<typeof oracleCard>) =>
        compileCard(card).state === "unparsed";

    it.each([
        // Read by no fixture: each is named `past cap` on the ticket.
        [
            "an opponent taps",
            "Whenever an opponent taps a Mountain for mana, you gain 1 life.",
        ],
        [
            "a snow land",
            "Whenever a player taps a snow land for mana, you gain 1 life.",
        ],
        [
            "a land creature",
            "Whenever you tap a land creature for mana, add an additional {G}.",
        ],
        [
            "an artifact token",
            "Whenever you tap an artifact token for mana, you gain 1 life.",
        ],
        [
            "a mana color in the head",
            "Whenever a basic land is tapped for mana of the chosen color, you gain 1 life.",
        ],
        [
            "a creature a player taps",
            "Whenever a player taps a creature for mana, you gain 1 life.",
        ],
        [
            "a creature subtype",
            "Whenever you tap an Elf for mana, add an additional {G}.",
        ],
        [
            "a rider in the head",
            "Whenever you tap a land for mana while you're the monarch, you gain 1 life.",
        ],
        // A recipient the head does not name.
        [
            "'its controller' behind an active 'a player taps'",
            "Whenever a player taps a Forest for mana, its controller adds an additional {G}.",
        ],
        [
            "'that player' behind a passive head",
            "Whenever a Forest is tapped for mana, that player adds {G}.",
        ],
        [
            "'add an additional' behind a head any player fires",
            "Whenever a Forest is tapped for mana, add an additional {G}.",
        ],
        [
            "'an additional' behind a head that tapped nothing",
            "At the beginning of your upkeep, add an additional {G}.",
        ],
        // "that land produced" needs a head that tapped a land.
        [
            "'that land' behind a creature",
            "Whenever you tap a creature for mana, add one mana of any type that land produced.",
        ],
        // Amounts with no fixture.
        [
            "three mana in any combination",
            "Whenever a Forest is tapped for mana, its controller adds an additional three mana in any combination of colors.",
        ],
        [
            "two mana of any color",
            "Whenever a Forest is tapped for mana, its controller adds an additional two mana of any color.",
        ],
        [
            "damage to another player beside the mana",
            "Whenever a player taps a land for mana, that player adds one mana of any type that land produced, and this enchantment deals 1 damage to each opponent.",
        ],
    ])("%s", (_form, text) => {
        expect(refused(enchantment(text))).toBe(true);
    });

    // CR 607.2d — "the chosen color" is a choice THIS object's own line made.
    it("the chosen color on a card that chooses none", () => {
        expect(
            refused(
                aura(
                    "Whenever enchanted land is tapped for mana, its controller adds an additional one mana of the chosen color."
                )
            )
        ).toBe(true);
    });

    it("an enchanted permanent that is no land", () => {
        expect(
            refused(
                aura(
                    "Whenever enchanted artifact is tapped for mana, its controller adds an additional {G}."
                )
            )
        ).toBe(true);
    });
});

describe("target opponent creates tokens (CR 111.2)", () => {
    const enters = (clause: string) =>
        enchantment(`When this enchantment enters, ${clause}`);

    it("a fixed number of defined tokens under their control (Hunted Troll)", () => {
        const [ability] = compiled(
            enters(
                "target opponent creates four 1/1 blue Faerie creature tokens with flying."
            )
        ).triggerDescriptors!;
        expect(ability!.targetRequirement).toEqual({
            type: "player",
            count: 1,
            controller: "opponent",
        });
        expect(sortKeys(ability!.effects)).toEqual(
            sortKeys([
                {
                    op: "createToken",
                    count: 4,
                    controller: { target: 0 },
                    token: {
                        name: "Faerie",
                        types: ["Creature"],
                        subtypes: ["Faerie"],
                        power: 1,
                        toughness: 1,
                        colors: ["U"],
                        staticAbilities: ["flying"],
                    },
                },
            ])
        );
    });

    it.each([
        "target opponent creates X Treasure tokens, where X is the number of cards in your hand.",
        "target opponent creates a tapped Treasure token.",
        "target opponent creates a 1/1 white Bird creature token that's tapped and attacking.",
        "each opponent creates a 1/1 white Bird creature token.",
    ])("refuses %s", (clause) => {
        expect(compileCard(enters(clause)).state).toBe("unparsed");
    });
});
