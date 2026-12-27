// The double-counters Verb Frame (CR 701.10e): "double the number of <kind>
// counters on it" puts on the object as many counters of that kind as it
// already has — the `counters` Op sized by a `counters` value read off the
// same object. The object is the anaphor "it", the source, an
// announced target or a sweep.
//
//  1. GOLDEN — real Oracle cards compiled whole must produce exactly this
//     Compiled Definition (`sortKeys` equality), one per argument class.
//     The smoke generator does not seed the counter count a put is sized by,
//     so the forms it cannot scenario-ize are also `GOLDEN_FIXTURES` rows.
//  2. ENGINE — the compiled scripts, resolved through `resolveTopOfStack`,
//     read back through `projectPublicState`.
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
import { resolveTopOfStack } from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const BYRKE_TEXT =
    "Vigilance\nWhen Byrke enters, put a +1/+1 counter on each of up to two target creatures.\nWhenever a creature you control with a +1/+1 counter on it attacks, double the number of +1/+1 counters on it.";

const SEISMIC_TUTELAGE_TEXT =
    "Enchant creature\nWhen this Aura enters, put a +1/+1 counter on enchanted creature.\nWhenever enchanted creature attacks, double the number of +1/+1 counters on it.";

/** CR 701.10e — the doubling Ops on the attacking creature. */
const DOUBLE_ON_ATTACKER = [
    {
        op: "counters",
        action: "add",
        counter: "+1/+1",
        target: { ref: "$event.combatant" },
        count: {
            counters: { of: { ref: "$event.combatant" }, type: "+1/+1" },
        },
    },
];

describe("double-counters frame — golden (CR 701.10e)", () => {
    it("Byrke, Long Ear of the Law: an attacking creature you control doubles its own +1/+1 counters", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Byrke, Long Ear of the Law",
                manaCost: "{4}{G}{W}",
                typeLine: "Legendary Creature — Rabbit Soldier",
                oracleText: BYRKE_TEXT,
                power: "4",
                toughness: "4",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Byrke, Long Ear of the Law",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Rabbit", "Soldier"],
                manaCost: { X: 4, G: 1, W: 1 },
                power: 4,
                toughness: 4,
                oracleText: BYRKE_TEXT,
                staticAbilities: ["vigilance"],
                triggerDescriptors: [
                    {
                        id: "byrke-long-ear-of-the-law-trigger",
                        oracleText:
                            "When Byrke enters, put a +1/+1 counter on each of up to two target creatures.",
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: {
                            type: "Creature",
                            count: { min: 0, max: 2 },
                        },
                        effects: [
                            {
                                op: "forEach",
                                select: { set: "targets" },
                                effects: [
                                    {
                                        op: "counters",
                                        action: "add",
                                        counter: "+1/+1",
                                        target: { ref: "$each" },
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                    },
                    {
                        id: "byrke-long-ear-of-the-law-trigger-2",
                        oracleText:
                            "Whenever a creature you control with a +1/+1 counter on it attacks, double the number of +1/+1 counters on it.",
                        head: {
                            kind: "attacks",
                            scope: "yours",
                            withCounter: "+1/+1",
                        },
                        effects: DOUBLE_ON_ATTACKER,
                    },
                ],
            })
        );
    });

    it("Seismic Tutelage: the enchanted creature doubles its +1/+1 counters as it attacks", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Seismic Tutelage",
                manaCost: "{3}{G}",
                typeLine: "Enchantment — Aura",
                oracleText: SEISMIC_TUTELAGE_TEXT,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Seismic Tutelage",
                types: ["Enchantment"],
                subtypes: ["Aura"],
                manaCost: { X: 3, G: 1 },
                oracleText: SEISMIC_TUTELAGE_TEXT,
                targetRequirement: { type: "Creature", count: 1 },
                triggerDescriptors: [
                    {
                        id: "seismic-tutelage-trigger",
                        oracleText:
                            "When this Aura enters, put a +1/+1 counter on enchanted creature.",
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$host" },
                                count: 1,
                            },
                        ],
                    },
                    {
                        id: "seismic-tutelage-trigger-2",
                        oracleText:
                            "Whenever enchanted creature attacks, double the number of +1/+1 counters on it.",
                        head: { kind: "attacks", scope: "host" },
                        effects: DOUBLE_ON_ATTACKER,
                    },
                ],
            })
        );
    });
});

const MOSSBORN_TEXT =
    "Trample (This creature can deal excess combat damage to the player or planeswalker it's attacking.)\nThis creature enters with a +1/+1 counter on it.\nLandfall — Whenever a land you control enters, double the number of +1/+1 counters on this creature.";

const KALONIAN_TEXT =
    "Trample\nThis creature enters with four +1/+1 counters on it.\nWhenever this creature attacks, double the number of +1/+1 counters on each creature you control.";

const TUMBLEWAGG_TEXT =
    "At the beginning of combat on your turn, put a +1/+1 counter on target creature.\nWhenever this creature attacks while saddled, double the number of +1/+1 counters on target creature.\nSaddle 2 (Tap any number of other creatures you control with total power 2 or more: This Mount becomes saddled until end of turn. Saddle only as a sorcery.)";

const HYDRAS_GROWTH_TEXT =
    "Enchant creature\nWhen this Aura enters, put a +1/+1 counter on enchanted creature.\nAt the beginning of your upkeep, double the number of +1/+1 counters on enchanted creature.";

/** CR 701.10e — as many +1/+1 counters as the object already has. */
function doubleOn(target: { ref: string } | { target: number }) {
    return {
        op: "counters",
        action: "add",
        counter: "+1/+1",
        target,
        count: { counters: { of: target, type: "+1/+1" } },
    } as EffectOp;
}

function compiled(card: Parameters<typeof oracleCard>[0]) {
    const outcome = compileCard(oracleCard(card));
    expect(outcome.state).not.toBe("unparsed");
    if (outcome.state === "unparsed") throw new Error("unparsed");
    return outcome.definition;
}

const mossborn = () =>
    compiled({
        name: "Mossborn Hydra",
        manaCost: "{2}{G}",
        typeLine: "Creature — Elemental Hydra",
        oracleText: MOSSBORN_TEXT,
        power: "0",
        toughness: "0",
    });

const kalonian = () =>
    compiled({
        name: "Kalonian Hydra",
        manaCost: "{3}{G}{G}",
        typeLine: "Creature — Hydra",
        oracleText: KALONIAN_TEXT,
        power: "0",
        toughness: "0",
    });

const tumblewagg = () =>
    compiled({
        name: "Ornery Tumblewagg",
        manaCost: "{2}{G}",
        typeLine: "Creature — Brushwagg Mount",
        oracleText: TUMBLEWAGG_TEXT,
        power: "2",
        toughness: "2",
    });

describe("double-counters frame — argument classes (CR 701.10e)", () => {
    it("Mossborn Hydra: landfall doubles the source's own +1/+1 counters", () => {
        expect(sortKeys(mossborn())).toEqual(
            sortKeys({
                name: "Mossborn Hydra",
                types: ["Creature"],
                subtypes: ["Elemental", "Hydra"],
                manaCost: { X: 2, G: 1 },
                power: 0,
                toughness: 0,
                oracleText: MOSSBORN_TEXT,
                staticAbilities: ["trample"],
                entersWith: { counters: [{ type: "+1/+1", count: 1 }] },
                triggerDescriptors: [
                    {
                        id: "mossborn-hydra-trigger",
                        oracleText:
                            "Landfall — Whenever a land you control enters, double the number of +1/+1 counters on this creature.",
                        head: {
                            kind: "entered",
                            scope: "yours",
                            filter: { types: ["Land"] },
                        },
                        effects: [doubleOn({ ref: "$source" })],
                    },
                ],
            })
        );
    });

    it("Kalonian Hydra: attacking doubles each creature you control by its own count", () => {
        expect(sortKeys(kalonian())).toEqual(
            sortKeys({
                name: "Kalonian Hydra",
                types: ["Creature"],
                subtypes: ["Hydra"],
                manaCost: { X: 3, G: 2 },
                power: 0,
                toughness: 0,
                oracleText: KALONIAN_TEXT,
                staticAbilities: ["trample"],
                entersWith: { counters: [{ type: "+1/+1", count: 4 }] },
                triggerDescriptors: [
                    {
                        id: "kalonian-hydra-trigger",
                        oracleText:
                            "Whenever this creature attacks, double the number of +1/+1 counters on each creature you control.",
                        head: { kind: "attacks" },
                        effects: [
                            {
                                op: "forEach",
                                select: {
                                    set: "permanents",
                                    zone: "battlefield",
                                    controller: "controller",
                                    filter: { type: "Creature" },
                                },
                                effects: [doubleOn({ ref: "$each" })],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Ornery Tumblewagg: the announced target creature doubles", () => {
        const trigger = tumblewagg().triggerDescriptors!.slice(-1)[0]!;
        expect(trigger.targetRequirement).toEqual({
            type: "Creature",
            count: 1,
        });
        expect(trigger.effects).toEqual([doubleOn({ target: 0 })]);
    });
});

const BEAR = {
    id: "test-double-counters-bear",
    name: "Double Probe Bear",
    rarity: "common",
    oracleText: "",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 2,
    toughness: 2,
} as CardDefinition;

/** The compiled script carried by a spell, so the real stack resolution runs
 *  it; the +1/+1 counter counts the opponent's client then sees. */
function countersAfter(
    script: {
        effects: readonly EffectOp[];
        targetRequirement?: CardDefinition["targetRequirement"];
    },
    targets: { type: "permanent"; id: string }[] = []
) {
    const spell = {
        ...BEAR,
        id: "test-double-counters-spell",
        types: ["Instant"],
        subtypes: [],
        power: undefined,
        toughness: undefined,
        ...script,
    } as unknown as CardDefinition;
    return withTemporaryDefinition(BEAR, () =>
        withTemporaryDefinition(spell, () => {
            const bear = (id: string, count: number) =>
                makeInstance(BEAR.id, {
                    id,
                    counters: count > 0 ? { "+1/+1": count } : {},
                });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            bear("one", 1),
                            bear("three", 3),
                            bear("none", 0),
                        ],
                    }),
                    makePlayer("p2", { battlefield: [bear("theirs", 2)] }),
                ],
            });
            pushSpell(state, spell.id, "p1", targets);
            resolveTopOfStack(state);
            const view = projectPublicState(state, 1, "p2");
            return Object.fromEntries(
                view.players
                    .flatMap((player) => player.battlefield)
                    .map((card) => [card.id, card.counters?.["+1/+1"] ?? 0])
            );
        })
    );
}

describe("double-counters frame — engine (CR 701.10e)", () => {
    it("a sweep gives each creature you control as many as it already has", () => {
        const { effects } = kalonian().triggerDescriptors![0]!;
        expect(countersAfter({ effects })).toEqual({
            one: 2,
            three: 6,
            none: 0,
            theirs: 2,
        });
    });

    it("an announced target doubles alone", () => {
        const { effects, targetRequirement } =
            tumblewagg().triggerDescriptors!.slice(-1)[0]!;
        expect(
            countersAfter({ effects, targetRequirement }, [
                { type: "permanent", id: "three" },
            ])
        ).toEqual({ one: 1, three: 6, none: 0, theirs: 2 });
    });

    it("Mossborn Hydra: two landfalls take three counters to six, then twelve", () => {
        const hydra = {
            ...mossborn(),
            id: "test-double-counters-hydra",
            rarity: "rare",
        } as CardDefinition;
        const land = {
            ...BEAR,
            id: "test-double-counters-land",
            types: ["Land"],
            subtypes: [],
            power: undefined,
            toughness: undefined,
        } as CardDefinition;
        withTemporaryDefinition(hydra, () =>
            withTemporaryDefinition(land, () => {
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                makeInstance(hydra.id, {
                                    id: "hydra",
                                    counters: { "+1/+1": 3 },
                                }),
                                makeInstance(land.id, { id: "land" }),
                            ],
                        }),
                        makePlayer("p2"),
                    ],
                });
                const landfall = () => {
                    const triggers = collectTriggers(state, [
                        {
                            type: "PERMANENT_ENTERED",
                            instanceId: "land",
                            controllerId: "p1",
                            cardId: land.id,
                            types: ["Land"],
                        },
                    ]);
                    expect(triggers).toHaveLength(1);
                    state.stack.push(...triggers);
                    resolveTopOfStack(state);
                    return projectPublicState(
                        state,
                        1,
                        "p2"
                    ).players[0]!.battlefield.find((c) => c.id === "hydra")!
                        .counters?.["+1/+1"];
                };
                expect([landfall(), landfall()]).toEqual([6, 12]);
            })
        );
    });
});

describe("double-counters frame — refusals", () => {
    function creatureLine(oracleText: string) {
        return compileCard(
            oracleCard({ oracleText, typeLine: "Creature — Hydra" })
        );
    }

    it('refuses "each kind of counter" — every kind is not one named kind', () => {
        expect(
            creatureLine(
                "Whenever a modified creature you control attacks, double the number of each kind of counter on it."
            ).state
        ).toBe("unparsed");
    });

    it("Hydra's Growth: the enchanted permanent is read at other sites only", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Hydra's Growth",
                manaCost: "{2}{G}",
                typeLine: "Enchantment — Aura",
                oracleText: HYDRAS_GROWTH_TEXT,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
