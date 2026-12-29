// The three facets of a token description (CR 111.3, issue #14411): it is
// created tapped, it has a name of its own, and its power and toughness are a
// quoted count.
//
//  1. GOLDENS — a real corpus card compiled whole, one per accepted form, over
//     the triggered, activated and spell slots.
//  2. REFUSALS — the printed neighbours of each form.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import type { EffectOp, EffectTokenSpec } from "../../cards/types";
import { ptCountKey } from "../../cards/tokenStaticEffects";
import { oracleCard } from "./oracle.fixture";

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const spell = (
    name: string,
    manaCost: string,
    oracleText: string,
    typeLine = "Sorcery"
) =>
    oracleCard({
        name,
        manaCost,
        oracleText,
        typeLine,
        power: undefined,
        toughness: undefined,
    });

const creates = (
    token: EffectTokenSpec,
    count?: Extract<EffectOp, { op: "createToken" }>["count"]
): EffectOp => ({
    op: "createToken",
    token,
    controller: "controller",
    ...(count === undefined ? {} : { count }),
});

const creature = (
    name: string,
    subtypes: string[],
    [power, toughness]: [number, number],
    colors: EffectTokenSpec["colors"],
    rest: Partial<EffectTokenSpec> = {}
): EffectTokenSpec => ({
    name,
    types: ["Creature"],
    subtypes,
    power,
    toughness,
    colors,
    ...rest,
});

describe("a token created tapped (CR 111.3)", () => {
    it("two of them, from a spell: Shadow Summoning", () => {
        const text =
            "Create two tapped 1/1 white Spirit creature tokens with flying.";
        expect(compiled(spell("Shadow Summoning", "{W}{B}", text))).toEqual({
            name: "Shadow Summoning",
            types: ["Sorcery"],
            manaCost: { W: 1, B: 1 },
            oracleText: text,
            effects: [
                creates(
                    creature("Spirit", ["Spirit"], [1, 1], ["W"], {
                        staticAbilities: ["flying"],
                        entersTapped: true,
                    }),
                    2
                ),
            ],
        });
    });

    it("the announced X of them (CR 107.3): Empty the Pits", () => {
        const def = compiled(
            spell(
                "Empty the Pits",
                "{X}{X}{B}{B}{B}{B}",
                "Delve (Each card you exile from your graveyard while casting this spell pays for {1}.)\nCreate X tapped 2/2 black Zombie creature tokens.",
                "Instant"
            )
        );
        expect(def.effects).toEqual([
            creates(
                creature("Zombie", ["Zombie"], [2, 2], ["B"], {
                    entersTapped: true,
                }),
                { X: true }
            ),
        ]);
    });

    it("an artifact creature, from an activated ability: Melded Moxite", () => {
        const text =
            "{3}, Sacrifice this artifact: Create a tapped 2/2 colorless Robot artifact creature token.";
        const def = compiled(
            spell(
                "Melded Moxite",
                "{1}{R}",
                `When this artifact enters, you may discard a card. If you do, draw two cards.\n${text}`,
                "Artifact"
            )
        );
        expect(def.activatedAbilities).toEqual([
            {
                id: "melded-moxite-ability",
                oracleText: text,
                cost: { mana: { X: 3 }, sacrifice: true },
                useStack: true,
                effects: [
                    creates({
                        name: "Robot",
                        types: ["Artifact", "Creature"],
                        subtypes: ["Robot"],
                        power: 2,
                        toughness: 2,
                        colors: [],
                        entersTapped: true,
                    }),
                ],
            },
        ]);
    });

    it("one for each member of a set (CR 608.2h): Rise from the Tides", () => {
        const def = compiled(
            spell(
                "Rise from the Tides",
                "{5}{U}",
                "Create a tapped 2/2 black Zombie creature token for each instant and sorcery card in your graveyard."
            )
        );
        const [op] = def.effects!;
        expect(op).toMatchObject({
            op: "createToken",
            token: creature("Zombie", ["Zombie"], [2, 2], ["B"], {
                entersTapped: true,
            }),
        });
    });
});

describe("a token with a name of its own (CR 111.4)", () => {
    it("several named tokens, from a trigger: Koma, World-Eater", () => {
        const text =
            "Whenever Koma deals combat damage to a player, create four 3/3 blue Serpent creature tokens named Koma's Coil.";
        const def = compiled(
            oracleCard({
                name: "Koma, World-Eater",
                manaCost: "{3}{G}{G}{U}{U}",
                typeLine: "Legendary Creature — Serpent",
                oracleText: `This spell can't be countered.\nTrample, ward {4}\n${text}`,
                power: "8",
                toughness: "12",
            })
        );
        expect(def.triggerDescriptors!.map((t) => t.effects)).toContainEqual([
            creates(creature("Koma's Coil", ["Serpent"], [3, 3], ["U"]), 4),
        ]);
    });

    it("a legendary token whose name leads (CR 205.4d): Tolsimir Wolfblood", () => {
        const def = compiled(
            oracleCard({
                name: "Tolsimir Wolfblood",
                manaCost: "{4}{G}{W}",
                typeLine: "Legendary Creature — Elf Warrior",
                oracleText:
                    "Other green creatures you control get +1/+1.\nOther white creatures you control get +1/+1.\n{T}: Create Voja, a legendary 2/2 green and white Wolf creature token.",
                power: "3",
                toughness: "4",
            })
        );
        expect(def.activatedAbilities![0]!.effects).toEqual([
            creates(
                creature("Voja", ["Wolf"], [2, 2], ["G", "W"], {
                    supertypes: ["Legendary"],
                })
            ),
        ]);
    });

    it("a name that contains the card's own: Kher Keep", () => {
        const def = compiled(
            spell(
                "Kher Keep",
                "",
                "{T}: Add {C}.\n{1}{R}, {T}: Create a 0/1 red Kobold creature token named Kobolds of Kher Keep.",
                "Legendary Land"
            )
        );
        expect(def.activatedAbilities![1]!.effects).toEqual([
            creates(
                creature("Kobolds of Kher Keep", ["Kobold"], [0, 1], ["R"])
            ),
        ]);
    });

    it('keywords and a quote in the sentence after ("It has flying and "…""): Cloudseeder', () => {
        const def = compiled(
            oracleCard({
                name: "Cloudseeder",
                manaCost: "{1}{U}",
                typeLine: "Creature — Faerie Spellshaper",
                oracleText:
                    'Flying\n{U}, {T}, Discard a card: Create a 1/1 blue Faerie creature token named Cloud Sprite. It has flying and "This token can block only creatures with flying."',
                power: "1",
                toughness: "1",
            })
        );
        expect(def.activatedAbilities![0]!.effects).toEqual([
            creates(
                creature("Cloud Sprite", ["Faerie"], [1, 1], ["U"], {
                    staticAbilities: ["flying"],
                    staticEffectKeys: ["can-block-only-flying-self"],
                })
            ),
        ]);
    });

    it("a land and an artifact that are no creature (CR 111.3): New Planet, Etherium Cell", () => {
        const def = compiled(
            spell(
                "Stable Wormhole",
                "{2}{G}",
                'Whenever you attack, create a tapped Planet land token named New Planet with "{T}: Add one mana of any color."',
                "Enchantment"
            )
        );
        const [op] = def.triggerDescriptors![0]!.effects!;
        if (op!.op !== "createToken") throw new Error(op!.op);
        const { activatedAbilities, ...rest } = op!.token;
        expect(rest).toEqual({
            name: "New Planet",
            types: ["Land"],
            subtypes: ["Planet"],
            colors: [],
            entersTapped: true,
        });
        expect(activatedAbilities).toHaveLength(1);
        expect(activatedAbilities![0]!.cost).toEqual({ tap: true });

        const cell = compiled(
            oracleCard({
                name: "Tezzeret the Schemer",
                manaCost: "{2}{U}{B}",
                typeLine: "Legendary Planeswalker — Tezzeret",
                oracleText:
                    '+1: Create a colorless artifact token named Etherium Cell with "{T}, Sacrifice this token: Add one mana of any color."',
                power: undefined,
                toughness: undefined,
                loyalty: "5",
            })
        ).activatedAbilities![0]!.effects![0];
        expect(cell).toMatchObject({
            token: { name: "Etherium Cell", types: ["Artifact"], colors: [] },
        });
    });

    it("the token's own name inside its quote is the token (CR 201.5): Bonny Pall, Clearcutter", () => {
        const def = compiled(
            oracleCard({
                name: "Bonny Probe",
                typeLine: "Creature — Giant",
                oracleText:
                    'When this creature enters, create Beau, a legendary blue Ox creature token with "Beau\'s power and toughness are each equal to the number of lands you control."',
            })
        );
        expect(def.triggerDescriptors![0]!.effects).toEqual([
            creates(
                creature("Beau", ["Ox"], [0, 0], ["U"], {
                    supertypes: ["Legendary"],
                    staticEffectKeys: [
                        ptCountKey(
                            {
                                kind: "controlled-permanents",
                                filter: {
                                    types: ["Land"],
                                    controllerRelation: "you",
                                },
                            },
                            "Beau's power and toughness are each equal to the number of lands you control."
                        ),
                    ],
                })
            ),
        ]);
    });
});

describe("a token sized by a quoted count (CR 604.3)", () => {
    const quote =
        "This token's power and toughness are each equal to the number of instant and sorcery cards in your graveyard plus the number of cards with flashback you own in exile.";

    it("a sum over two zones: Seize the Storm", () => {
        const def = compiled(
            spell(
                "Seize the Storm",
                "{4}{R}",
                `Create a red Elemental creature token with trample and "${quote}"\nFlashback {6}{R} (You may cast this card from your graveyard for its flashback cost. Then exile it.)`
            )
        );
        expect(def.effects).toEqual([
            creates(
                creature("Elemental", ["Elemental"], [0, 0], ["R"], {
                    staticAbilities: ["trample"],
                    staticEffectKeys: [
                        ptCountKey(
                            {
                                kind: "sum",
                                of: [
                                    {
                                        kind: "controller-graveyard-cards",
                                        types: ["Instant", "Sorcery"],
                                    },
                                    { kind: "owned-exile-flashback-cards" },
                                ],
                            },
                            quote
                        ),
                    ],
                })
            ),
        ]);
    });

    it("permanents you control, beside the card's own: Kalonian Twingrove", () => {
        const def = compiled(
            oracleCard({
                name: "Kalonian Twingrove",
                manaCost: "{5}{G}",
                typeLine: "Creature — Treefolk Warrior",
                oracleText:
                    "Kalonian Twingrove's power and toughness are each equal to the number of Forests you control.\nWhen this creature enters, create a green Treefolk Warrior creature token with \"This token's power and toughness are each equal to the number of Forests you control.\"",
                power: "*",
                toughness: "*",
            })
        );
        const own = def.compiledStaticEffects![0]!;
        if (own.kind !== "pt-cda") throw new Error(own.kind);
        expect(def.triggerDescriptors![0]!.effects).toEqual([
            creates(
                creature(
                    "Treefolk Warrior",
                    ["Treefolk", "Warrior"],
                    [0, 0],
                    ["G"],
                    {
                        staticEffectKeys: [
                            ptCountKey(
                                own.count,
                                "This token's power and toughness are each equal to the number of Forests you control."
                            ),
                        ],
                    }
                )
            ),
        ]);
    });

    it("the same count on a printed card: Boneyard Wurm", () => {
        const def = compiled(
            oracleCard({
                name: "Boneyard Wurm",
                manaCost: "{1}{G}",
                typeLine: "Creature — Wurm",
                oracleText:
                    "Boneyard Wurm's power and toughness are each equal to the number of creature cards in your graveyard.",
                power: "*",
                toughness: "*",
            })
        );
        expect(def.compiledStaticEffects).toEqual([
            {
                kind: "pt-cda",
                appliesTo: "self",
                count: {
                    kind: "controller-graveyard-cards",
                    types: ["Creature"],
                },
            },
        ]);
    });
});

describe("refused neighbours", () => {
    const refused = (sentence: string) =>
        compileCard(spell("Probe", "{1}{R}", sentence)).state;

    it.each([
        // The combat rider is read behind the token, not in front of it.
        "Create a tapped and attacking 1/1 red Devil creature token.",
        // The state is printed once.
        "Create a tapped 1/1 red Devil creature token that's tapped and attacking.",
        // Number agreement holds behind the facet.
        "Create two tapped 1/1 red Devil creature token.",
        // Words after the name are not part of it.
        "Create a tapped colorless land token named Everywhere that is every basic land type.",
        "Create a 4/4 Dragon creature token named Reliquary Dragon that's all colors.",
        // One name.
        "Create Voja, a legendary 2/2 green Wolf creature token named Fang.",
        // A creature with no size at all, and one with two.
        "Create a red Elemental creature token with trample.",
        'Create a 1/1 red Elemental creature token with "This token\'s power and toughness are each equal to the number of lands you control."',
        // Counts no token key carries.
        'Create a white Avatar creature token with "This token\'s power and toughness are each equal to your life total."',
        'Create a blue Dog creature token with "This token\'s power and toughness are each equal to twice the number of cards in your hand."',
        // An unnamed noncreature token has no definition to look up.
        'Create a colorless artifact token with "{T}: Add {C}."',
        // A subtype that belongs to another card type.
        'Create a Goblin land token named New Planet with "{T}: Add {C}."',
    ])("%s", (sentence) => {
        expect(refused(sentence)).toBe("unparsed");
    });
});
