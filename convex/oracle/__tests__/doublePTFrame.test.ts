// The double-P/T Verb Frame (CR 701.10a-c): "double <object>'s power[ and
// toughness] until end of turn" gives the object +X/+0 (+0/+Y, +X/+Y), X its
// power as the ability resolves — a `pump` sized by the object's own stat.
//
//  1. GOLDEN — real Oracle cards compiled whole must produce exactly this
//     Compiled Definition (`sortKeys` equality), one per argument class: an
//     announced target, the source (power; power and toughness) and a sweep.
//     The smoke generator does not seed the stat the pump is sized by, so each
//     is also the `GOLDEN_FIXTURES` row clearing its form.
//  2. ENGINE — the compiled script, resolved through `resolveTopOfStack`,
//     doubles a positive power and a negative one (CR 701.10c), read back
//     through `projectPublicState`.
//  3. REFUSALS — the neighbours the frame does not read stay `unparsed`.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { getEffectivePT } from "../../gre/layers";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const MIGHTFORM_TEXT =
    "Landfall — Whenever a land you control enters, double the power of target creature you control until end of turn.\nWarp {2}{G} (You may cast this card from your hand for its warp cost. Exile this creature at the beginning of the next end step, then you may cast it from exile on a later turn.)";

const VALET_TEXT =
    "Trample, haste\nAlliance — Whenever another creature you control enters, double this creature's power until end of turn.";

const AMPLIMANCER_TEXT =
    "{4}{G}: Double this creature's power and toughness until end of turn.";

const DOUBLE_TROUBLE_TEXT =
    "Double the power of each creature you control until end of turn.";

const ROAR_TEXT =
    "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI, II — Create a 5/5 green Elephant creature token.\nIII — Double the power and toughness of each creature you control until end of turn.";

const UNTIL_EOT = { phase: "end-of-turn" } as const;

/** CR 701.10b — +X/+0 on the announced target, X its power at resolution. */
const DOUBLE_TARGET_POWER: EffectOp[] = [
    {
        op: "pump",
        target: { target: 0 },
        power: { ref: "$target0.power" },
        toughness: 0,
        duration: UNTIL_EOT,
    },
];

function compiled(card: Parameters<typeof oracleCard>[0]) {
    const outcome = compileCard(oracleCard(card));
    expect(outcome.state).toBe("ready");
    if (outcome.state === "unparsed") throw new Error("unparsed");
    return outcome.definition;
}

describe("double-P/T frame — golden (CR 701.10a-c)", () => {
    it("Mightform Harmonizer: landfall doubles the power of target creature you control", () => {
        const definition = compiled({
            oracleId: "8e025cda-71c5-4d06-8436-decd408667af",
            name: "Mightform Harmonizer",
            manaCost: "{2}{G}{G}",
            typeLine: "Creature — Insect Druid",
            oracleText: MIGHTFORM_TEXT,
            power: "4",
            toughness: "4",
        });
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Mightform Harmonizer",
                types: ["Creature"],
                subtypes: ["Insect", "Druid"],
                manaCost: { X: 2, G: 2 },
                power: 4,
                toughness: 4,
                oracleText: MIGHTFORM_TEXT,
                staticAbilities: ["warp"],
                warp: {
                    id: "warp",
                    description: "Warp {2}{G}",
                    mana: { X: 2, G: 1 },
                },
                triggerDescriptors: [
                    {
                        id: "mightform-harmonizer-trigger",
                        oracleText:
                            "Landfall — Whenever a land you control enters, double the power of target creature you control until end of turn.",
                        head: {
                            kind: "entered",
                            scope: "yours",
                            filter: { types: ["Land"] },
                        },
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            controller: "you",
                        },
                        effects: DOUBLE_TARGET_POWER,
                    },
                ],
            })
        );
    });

    it("Mr. Orfeo, the Boulder: the possessive form doubles target creature's power", () => {
        const text =
            "Whenever you attack, double target creature's power until end of turn.";
        const definition = compiled({
            name: "Mr. Orfeo, the Boulder",
            manaCost: "{1}{B}{R}{G}",
            typeLine: "Legendary Creature — Rhino Warrior",
            oracleText: text,
            power: "2",
            toughness: "4",
        });
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Mr. Orfeo, the Boulder",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Rhino", "Warrior"],
                manaCost: { X: 1, B: 1, R: 1, G: 1 },
                power: 2,
                toughness: 4,
                oracleText: text,
                triggerDescriptors: [
                    {
                        id: "mr-orfeo-the-boulder-trigger",
                        oracleText: text,
                        head: {
                            kind: "attacks",
                            scope: "yours",
                            oncePerEventBatch: true,
                        },
                        targetRequirement: { type: "Creature", count: 1 },
                        effects: DOUBLE_TARGET_POWER,
                    },
                ],
            })
        );
    });

    it("Grunn, the Lonely King: the anaphor 'its' names the attacking source", () => {
        const definition = compiled({
            name: "Grunn, the Lonely King",
            manaCost: "{4}{G}{G}",
            typeLine: "Legendary Creature — Ape Warrior",
            oracleText:
                "Kicker {3} (You may pay an additional {3} as you cast this spell.)\nIf Grunn was kicked, it enters with five +1/+1 counters on it.\nWhenever Grunn attacks alone, double its power and toughness until end of turn.",
            power: "5",
            toughness: "5",
        });
        // The kicker and entry-counter lines are other rules' forms; only the
        // doubling trigger is this frame's.
        expect(sortKeys(definition.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "grunn-the-lonely-king-trigger",
                    oracleText:
                        "Whenever Grunn attacks alone, double its power and toughness until end of turn.",
                    head: { kind: "attacks", alone: true },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$source" },
                            power: { ref: "$source.power" },
                            toughness: { ref: "$source.toughness" },
                            duration: UNTIL_EOT,
                        },
                    ],
                },
            ])
        );
    });

    it("Devilish Valet: alliance doubles the source's own power", () => {
        const definition = compiled({
            name: "Devilish Valet",
            manaCost: "{2}{R}",
            typeLine: "Creature — Devil Warrior",
            oracleText: VALET_TEXT,
            power: "1",
            toughness: "3",
        });
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Devilish Valet",
                types: ["Creature"],
                subtypes: ["Devil", "Warrior"],
                manaCost: { X: 2, R: 1 },
                power: 1,
                toughness: 3,
                oracleText: VALET_TEXT,
                staticAbilities: ["trample", "haste"],
                triggerDescriptors: [
                    {
                        id: "devilish-valet-trigger",
                        oracleText:
                            "Alliance — Whenever another creature you control enters, double this creature's power until end of turn.",
                        head: {
                            kind: "entered",
                            scope: "another-yours",
                            filter: { types: ["Creature"] },
                        },
                        effects: [
                            {
                                op: "pump",
                                target: { ref: "$source" },
                                power: { ref: "$source.power" },
                                toughness: 0,
                                duration: UNTIL_EOT,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Reckless Amplimancer: an activated ability doubles the source's power and toughness", () => {
        const definition = compiled({
            name: "Reckless Amplimancer",
            manaCost: "{1}{G}",
            typeLine: "Creature — Elf Druid",
            oracleText: AMPLIMANCER_TEXT,
            power: "2",
            toughness: "2",
        });
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Reckless Amplimancer",
                types: ["Creature"],
                subtypes: ["Elf", "Druid"],
                manaCost: { X: 1, G: 1 },
                power: 2,
                toughness: 2,
                oracleText: AMPLIMANCER_TEXT,
                activatedAbilities: [
                    {
                        id: "reckless-amplimancer-ability",
                        oracleText: AMPLIMANCER_TEXT,
                        cost: { mana: { X: 4, G: 1 } },
                        useStack: true,
                        effects: [
                            {
                                op: "pump",
                                target: { ref: "$source" },
                                power: { ref: "$source.power" },
                                toughness: { ref: "$source.toughness" },
                                duration: UNTIL_EOT,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Double Trouble: a sweep doubles each creature by its own power", () => {
        const definition = compiled({
            name: "Double Trouble",
            manaCost: "{4}{R}",
            typeLine: "Instant",
            oracleText: DOUBLE_TROUBLE_TEXT,
            power: undefined,
            toughness: undefined,
        });
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Double Trouble",
                types: ["Instant"],
                manaCost: { X: 4, R: 1 },
                oracleText: DOUBLE_TROUBLE_TEXT,
                effects: [
                    {
                        op: "forEach",
                        select: {
                            set: "permanents",
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: "Creature" },
                        },
                        effects: [
                            {
                                op: "pump",
                                target: { ref: "$each" },
                                power: { ref: "$each.power" },
                                toughness: 0,
                                duration: UNTIL_EOT,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Roar of Endless Song: chapter III doubles each creature's power and toughness", () => {
        const definition = compiled({
            name: "Roar of Endless Song",
            manaCost: "{2}{G}{U}{R}",
            typeLine: "Enchantment — Saga",
            oracleText: ROAR_TEXT,
            power: undefined,
            toughness: undefined,
            layout: "saga",
        });
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                chapterAbilities: [
                    {
                        chapters: [1, 2],
                        effects: [
                            {
                                controller: "controller",
                                op: "createToken",
                                token: {
                                    colors: ["G"],
                                    name: "Elephant",
                                    power: 5,
                                    subtypes: ["Elephant"],
                                    toughness: 5,
                                    types: ["Creature"],
                                },
                            },
                        ],
                        oracleText:
                            "I, II — Create a 5/5 green Elephant creature token.",
                    },
                    {
                        chapters: [3],
                        effects: [
                            {
                                effects: [
                                    {
                                        duration: {
                                            phase: "end-of-turn",
                                        },
                                        op: "pump",
                                        power: {
                                            ref: "$each.power",
                                        },
                                        target: {
                                            ref: "$each",
                                        },
                                        toughness: {
                                            ref: "$each.toughness",
                                        },
                                    },
                                ],
                                op: "forEach",
                                select: {
                                    controller: "controller",
                                    filter: {
                                        type: "Creature",
                                    },
                                    set: "permanents",
                                    zone: "battlefield",
                                },
                            },
                        ],
                        oracleText:
                            "III — Double the power and toughness of each creature you control until end of turn.",
                    },
                ],
                manaCost: {
                    G: 1,
                    R: 1,
                    U: 1,
                    X: 2,
                },
                name: "Roar of Endless Song",
                oracleText:
                    "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI, II — Create a 5/5 green Elephant creature token.\nIII — Double the power and toughness of each creature you control until end of turn.",
                subtypes: ["Saga"],
                types: ["Enchantment"],
            })
        );
    });
});

/** A 3/3, and a -2/4 (CR 701.10c — a power below 0 when it is doubled). */
const BEAR: CardDefinition = {
    id: "test-double-pt-bear",
    name: "Double Probe Bear",
    rarity: "common",
    oracleText: "",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 3,
    toughness: 3,
} as CardDefinition;

const SHRUNK: CardDefinition = {
    ...BEAR,
    id: "test-double-pt-shrunk",
    name: "Double Probe Shrunk",
    power: -2,
    toughness: 4,
} as CardDefinition;

/** The landfall trigger's compiled script, carried by a spell so the real
 *  stack resolution (and its CR 608.2b legality gate) runs it. */
function doublingSpell(): CardDefinition {
    const definition = compiled({
        name: "Mightform Harmonizer",
        manaCost: "{2}{G}{G}",
        typeLine: "Creature — Insect Druid",
        oracleText: MIGHTFORM_TEXT,
        power: "4",
        toughness: "4",
    });
    const trigger = definition.triggerDescriptors![0]!;
    return {
        id: "test-double-pt-spell",
        name: "Double Probe",
        rarity: "common",
        oracleText: "",
        manaCost: { G: 1 },
        types: ["Instant"],
        targetRequirement: trigger.targetRequirement,
        effects: trigger.effects,
    } as CardDefinition;
}

function resolveOn(
    targetId: string,
    spell: CardDefinition = doublingSpell()
): GameState {
    let state!: GameState;
    withTemporaryDefinition(BEAR, () =>
        withTemporaryDefinition(SHRUNK, () =>
            withTemporaryDefinition(spell, () => {
                state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                makeInstance(BEAR.id, { id: "bear" }),
                                makeInstance(SHRUNK.id, { id: "shrunk" }),
                            ],
                        }),
                        makePlayer("p2"),
                    ],
                });
                pushSpell(state, spell.id, "p1", [
                    { type: "permanent", id: targetId },
                ]);
                resolveTopOfStack(state);
            })
        )
    );
    return state;
}

/** Nylea's Colossus: both stats of an announced target. */
const COLOSSUS_TEXT =
    "Constellation — Whenever this creature or another enchantment you control enters, double target creature's power and toughness until end of turn.";

function doublingBothSpell(): CardDefinition {
    const trigger = compiled({
        name: "Nylea's Colossus",
        manaCost: "{6}{G}",
        typeLine: "Enchantment Creature — Giant",
        oracleText: COLOSSUS_TEXT,
        power: "6",
        toughness: "6",
    }).triggerDescriptors![0]!;
    return {
        ...doublingSpell(),
        id: "test-double-both-spell",
        targetRequirement: trigger.targetRequirement,
        effects: trigger.effects,
    } as CardDefinition;
}

/** The P/T the opponent's client computes from the projected board. */
function projectedPT(state: GameState, id: string) {
    const projected = projectPublicState(state, 1, "p2");
    const card = projected.players[0]!.battlefield.find((c) => c.id === id)!;
    const { power, toughness } = getEffectivePT(
        projected as never,
        card as never
    );
    return [power, toughness];
}

describe("double-P/T frame — engine (CR 701.10b-c)", () => {
    it("CR 701.10b: a 3/3 gets +3/+0 and is a 6/3 until end of turn", () => {
        expect(projectedPT(resolveOn("bear"), "bear")).toEqual([6, 3]);
    });

    it("CR 701.10c: a -2/4 gets -2/-0 and is a -4/4", () => {
        expect(projectedPT(resolveOn("shrunk"), "shrunk")).toEqual([-4, 4]);
    });

    it("CR 701.10b: power AND toughness, each by its own value: a -2/4 is a -4/8", () => {
        expect(
            projectedPT(resolveOn("shrunk", doublingBothSpell()), "shrunk")
        ).toEqual([-4, 8]);
    });
});

describe("double-P/T frame — refusals", () => {
    it("Exponential Growth: a leading duration and a repeat count are another form", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Exponential Growth",
                manaCost: "{X}{X}{G}",
                typeLine: "Sorcery",
                oracleText:
                    "Until end of turn, double target creature's power X times.",
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("Wolverine, Claws Out: an attacking creature named by the head is not read", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Wolverine, Claws Out",
                manaCost: "{2}{R}{G}",
                typeLine: "Legendary Creature — Mutant Berserker Hero",
                oracleText:
                    "Whenever a Mutant you control attacks, double its power until end of turn.",
                power: "4",
                toughness: "4",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
