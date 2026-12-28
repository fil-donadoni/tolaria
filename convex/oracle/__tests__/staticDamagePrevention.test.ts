// "Prevent all [combat | noncombat] damage that would be dealt [to] [and dealt
// by] <whom>." — the static prevention (CR 615.1a, CR 611.3a), with the kind
// of damage, the direction and the parties as arguments.
//
//  1. GOLDEN — one real Oracle row per accepted form, compiled whole.
//  2. REFUSALS — neighbours stay unparsed.
//  3. ENGINE — the rebuilt prevention through the real damage funnel.

import { describe, expect, it } from "vitest";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    runDamageReplacement,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { applyAllCombatDamage } from "../../gre/phases";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(
            `${card.name} ${outcome.state}: ${JSON.stringify(outcome)}`
        );
    return outcome.definition;
}

const enchantment = {
    typeLine: "Enchantment",
    power: undefined,
    toughness: undefined,
};

const CRYSTAL_BARRICADE = oracleCard({
    oracleId: "291c7abf-9d64-4ba0-ae21-e3459edc9a95",
    name: "Crystal Barricade",
    manaCost: "{1}{W}",
    typeLine: "Artifact Creature — Wall",
    oracleText:
        "Defender (This creature can't attack.)\nYou have hexproof. (You can't be the target of spells or abilities your opponents control.)\nPrevent all noncombat damage that would be dealt to other creatures you control.",
    power: "0",
    toughness: "4",
});
const CHO_MANNO = oracleCard({
    oracleId: "91af5e35-b3b8-43ce-b1ea-997ed74e4ad2",
    name: "Cho-Manno, Revolutionary",
    manaCost: "{2}{W}{W}",
    typeLine: "Legendary Creature — Human Rebel",
    oracleText: "Prevent all damage that would be dealt to Cho-Manno.",
});
const INVIOLABILITY = oracleCard({
    ...enchantment,
    oracleId: "3f336198-2425-447a-88b4-9be21ef7e90a",
    name: "Inviolability",
    manaCost: "{1}{W}",
    typeLine: "Enchantment — Aura",
    oracleText:
        "Enchant creature\nPrevent all damage that would be dealt to enchanted creature.",
});
const DOLMEN_GATE = oracleCard({
    ...enchantment,
    oracleId: "d53d000f-c92f-4d70-ae60-8be3791da8a2",
    name: "Dolmen Gate",
    manaCost: "{2}",
    typeLine: "Artifact",
    oracleText:
        "Prevent all combat damage that would be dealt to attacking creatures you control.",
});
const DEMONIC_TORMENT = oracleCard({
    ...enchantment,
    oracleId: "2172b724-9004-488e-88d3-a5fc48c50e41",
    name: "Demonic Torment",
    manaCost: "{2}{B}",
    typeLine: "Enchantment — Aura",
    oracleText:
        "Enchant creature\nEnchanted creature can't attack.\nPrevent all combat damage that would be dealt by enchanted creature.",
});
const STATECRAFT = oracleCard({
    ...enchantment,
    oracleId: "854ef7c2-52e9-486a-aab6-7e3b3a6185ea",
    name: "Statecraft",
    manaCost: "{3}{U}",
    oracleText:
        "Prevent all combat damage that would be dealt to and dealt by creatures you control.",
});
const SOLITARY_CONFINEMENT = oracleCard({
    ...enchantment,
    name: "Solitary Confinement",
    manaCost: "{2}{W}",
    oracleText:
        "Skip your draw step.\nYou have shroud. (You can't be the target of spells or abilities.)\nPrevent all damage that would be dealt to you.",
});

describe("static damage prevention — goldens (CR 615.1a)", () => {
    it("Crystal Barricade: noncombat, to a group without the source, beside the player's hexproof", () => {
        expect(sortKeys(compiled(CRYSTAL_BARRICADE))).toEqual(
            sortKeys({
                name: "Crystal Barricade",
                types: ["Artifact", "Creature"],
                subtypes: ["Wall"],
                manaCost: { X: 1, W: 1 },
                power: 0,
                toughness: 4,
                oracleText: CRYSTAL_BARRICADE.oracleText,
                staticAbilities: ["defender"],
                compiledStaticEffects: [
                    {
                        kind: "player-guard",
                        id: "crystal-barricade-player-hexproof",
                        hexproof: true,
                    },
                ],
                compiledReplacements: [
                    {
                        kind: "damage-prevention",
                        id: "crystal-barricade-damage-prevention",
                        oracleText:
                            "Prevent all noncombat damage that would be dealt to other creatures you control.",
                        damage: "noncombat",
                        to: [
                            {
                                kind: "permanents",
                                filter: {
                                    types: ["Creature"],
                                    controllerRelation: "you",
                                    excludeSource: true,
                                },
                            },
                        ],
                    },
                ],
            })
        );
    });

    const PREVENTIONS: readonly [
        string,
        ReturnType<typeof oracleCard>,
        unknown,
    ][] = [
        ["to the permanent itself", CHO_MANNO, { to: [{ kind: "self" }] }],
        ["to the Aura's host", INVIOLABILITY, { to: [{ kind: "host" }] }],
        [
            "combat only, to an attacking group",
            DOLMEN_GATE,
            {
                damage: "combat",
                to: [
                    {
                        kind: "permanents",
                        filter: {
                            types: ["Creature"],
                            controllerRelation: "you",
                            isAttacking: true,
                        },
                    },
                ],
            },
        ],
        [
            "by the Aura's host",
            DEMONIC_TORMENT,
            { damage: "combat", by: [{ kind: "host" }] },
        ],
        [
            "to and by a group",
            STATECRAFT,
            {
                damage: "combat",
                to: [
                    {
                        kind: "permanents",
                        filter: {
                            types: ["Creature"],
                            controllerRelation: "you",
                        },
                    },
                ],
                by: [
                    {
                        kind: "permanents",
                        filter: {
                            types: ["Creature"],
                            controllerRelation: "you",
                        },
                    },
                ],
            },
        ],
        ["to you", SOLITARY_CONFINEMENT, { to: [{ kind: "you" }] }],
    ];
    for (const [form, card, expected] of PREVENTIONS)
        it(`${card.name}: ${form}`, () => {
            const slug = card.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
            const [prevention, ...rest] =
                compiled(card).compiledReplacements ?? [];
            expect(rest).toEqual([]);
            const { oracleText, ...declared } = prevention as unknown as Record<
                string,
                unknown
            >;
            expect(oracleText).toMatch(/^Prevent all /);
            expect(sortKeys(declared)).toEqual(
                sortKeys({
                    kind: "damage-prevention",
                    id: `${slug}-damage-prevention`,
                    ...(expected as object),
                })
            );
        });

    it("Blessed Sanctuary's line: you AND a group are two recipients of one prevention", () => {
        const parsed = staticSlot.run(
            "Prevent all noncombat damage that would be dealt to you and creatures you control.",
            parseContext()
        );
        expect(parsed.ok && parsed.value).toEqual({
            kind: "static",
            clause: {
                kind: "damage-prevention",
                damage: "noncombat",
                to: [
                    { kind: "you" },
                    {
                        kind: "permanents",
                        filter: {
                            types: ["Creature"],
                            controllerRelation: "you",
                        },
                    },
                ],
            },
        });
    });
});

describe("static damage prevention — refusals (fail-closed neighbours)", () => {
    const refused: readonly [string, string][] = [
        ["a duration", "dealt to you this turn"],
        ["a duration on a group", "dealt to creatures you control this turn"],
        ["a source filter on you", "dealt to you by sources you don't control"],
        ["a source filter on itself", "dealt to this creature by creatures"],
        ["a target", "dealt to target creature"],
        ["a singular group", "dealt to creature you control"],
        ["you as the source", "dealt by you"],
        ["a group's noncombat damage", "dealt by creatures you control"],
        ["spells as the source", "dealt by instant and sorcery spells"],
        ["a tapped group", "dealt to tapped creatures you control"],
        ["a host with no enchant line", "dealt to enchanted creature"],
        ["a host off an Equipment", "dealt to equipped creature"],
        ["a pronoun", "dealt to it"],
    ];
    const run = (tail: string, head = "Prevent all damage that would be") =>
        compileCard(
            oracleCard({ name: "Test Card", oracleText: `${head} ${tail}.` })
        ).state;

    it("control: the accepted sentences compile ready", () => {
        expect(run("dealt to you")).toBe("ready");
        expect(run("dealt to this creature")).toBe("ready");
        expect(run("dealt to creatures you control")).toBe("ready");
    });
    for (const [why, tail] of refused)
        it(`refuses ${why}`, () => {
            expect(run(tail)).toBe("unparsed");
        });
    it("refuses a partial prevention", () => {
        expect(
            run("dealt to you", "Prevent 1 of the damage that would be")
        ).toBe("unparsed");
    });
    it("refuses a condition the prevention has no slot for", () => {
        expect(
            run(
                "dealt to you",
                "As long as you control an artifact, prevent all damage that would be"
            )
        ).toBe("unparsed");
    });
});

const CREATURE: CardDefinition = {
    id: "test-prevention-creature",
    name: "Prevention Creature",
    rarity: "common",
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 3,
    toughness: 5,
};

/** A board with the compiled `card` as p1's "shield", a creature on each side
 *  and one more creature of p1's attacking. */
function onBoard<T>(
    card: ReturnType<typeof oracleCard>,
    act: (state: GameState) => T,
    shield: Partial<CardInstanceState> = {}
): T {
    const def: CardDefinition = {
        ...compiled(card),
        id: "test-static-prevention",
        rarity: "rare",
    };
    const bear = (id: string, seat: string) =>
        makeInstance(CREATURE.id, { id, controllerId: seat, ownerId: seat });
    return withTemporaryDefinition(CREATURE, () =>
        withTemporaryDefinition(def, () =>
            act(
                makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                makeInstance(def.id, {
                                    id: "shield",
                                    controllerId: "p1",
                                    ownerId: "p1",
                                    ...shield,
                                }),
                                bear("mine", "p1"),
                                bear("attacker", "p1"),
                            ],
                        }),
                        makePlayer("p2", {
                            battlefield: [bear("theirs", "p2")],
                        }),
                    ],
                    combat: {
                        attackerIds: ["attacker"],
                        blockerAssignments: {},
                    } as unknown as GameState["combat"],
                })
            )
        )
    );
}

/** The damage left of 3 that `source` would deal `target`. */
function dealt(
    state: GameState,
    target: string,
    { source = "theirs", combat = false, unpreventable = false } = {}
): number {
    const isPlayer = target === "p1" || target === "p2";
    const out = runDamageReplacement(
        state,
        source,
        source === "theirs" ? "p2" : "p1",
        { type: isPlayer ? "player" : "permanent", id: target },
        3,
        combat,
        unpreventable
    );
    return out?.amount ?? 0;
}

describe("static damage prevention — the engine (CR 615.1, CR 120.2)", () => {
    it("Crystal Barricade: noncombat damage to my OTHER creatures alone", () => {
        onBoard(CRYSTAL_BARRICADE, (state) => {
            expect(dealt(state, "mine")).toBe(0);
            expect(dealt(state, "mine", { combat: true })).toBe(3);
            expect(dealt(state, "shield")).toBe(3);
            expect(dealt(state, "theirs", { source: "mine" })).toBe(3);
            expect(dealt(state, "p1")).toBe(3);
        });
    });

    it("damage that can't be prevented goes through (CR 615.12)", () => {
        onBoard(CRYSTAL_BARRICADE, (state) => {
            expect(dealt(state, "mine", { unpreventable: true })).toBe(3);
        });
    });

    it("Cho-Manno: every damage to itself, none to another", () => {
        onBoard(CHO_MANNO, (state) => {
            expect(dealt(state, "shield")).toBe(0);
            expect(dealt(state, "shield", { combat: true })).toBe(0);
            expect(dealt(state, "mine")).toBe(3);
        });
    });

    it("Inviolability: the host, and nothing once it has none", () => {
        onBoard(
            INVIOLABILITY,
            (state) => {
                expect(dealt(state, "theirs", { source: "mine" })).toBe(0);
                expect(dealt(state, "mine")).toBe(3);
            },
            { attachedTo: "theirs" }
        );
        onBoard(INVIOLABILITY, (state) => {
            expect(dealt(state, "theirs", { source: "mine" })).toBe(3);
        });
    });

    it("Dolmen Gate: read live off the combat, the attacker and not the rest", () => {
        onBoard(DOLMEN_GATE, (state) => {
            expect(dealt(state, "attacker", { combat: true })).toBe(0);
            expect(dealt(state, "attacker")).toBe(3);
            expect(dealt(state, "mine", { combat: true })).toBe(3);
        });
    });

    it("Demonic Torment: what the host deals, not what it is dealt", () => {
        onBoard(
            DEMONIC_TORMENT,
            (state) => {
                expect(dealt(state, "p1", { combat: true })).toBe(0);
                expect(dealt(state, "p1")).toBe(3);
                expect(
                    dealt(state, "theirs", { source: "mine", combat: true })
                ).toBe(3);
            },
            { attachedTo: "theirs" }
        );
    });

    it("Statecraft: both directions, combat damage only", () => {
        onBoard(STATECRAFT, (state) => {
            expect(dealt(state, "mine", { combat: true })).toBe(0);
            expect(dealt(state, "p2", { source: "mine", combat: true })).toBe(
                0
            );
            expect(dealt(state, "p2", { source: "mine" })).toBe(3);
            expect(dealt(state, "p1", { combat: true })).toBe(3);
        });
    });

    it("Gaseous Form: the combat damage step, unblocked and blocked (CR 510.2)", () => {
        const form = oracleCard({
            ...enchantment,
            oracleId: "896af9a9-12a2-4dd6-957c-e52150b5f3a2",
            name: "Gaseous Form",
            manaCost: "{2}{U}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nPrevent all combat damage that would be dealt to and dealt by enchanted creature.",
        });
        const fight = (host: string, blocked: boolean) =>
            onBoard(
                form,
                (state) => {
                    state.activePlayerId = "p1";
                    state.phase = "COMBAT_DAMAGE";
                    state.players[0].battlefield.find(
                        (c) => c.id === "attacker"
                    )!.isAttacking = true;
                    state.combat = {
                        attackerIds: ["attacker"],
                        confirmed: true,
                        blockerAssignments: blocked
                            ? { theirs: ["attacker"] }
                            : {},
                        blockersConfirmed: true,
                    } as unknown as GameState["combat"];
                    applyAllCombatDamage(
                        state,
                        blocked ? { attacker: { theirs: 3 } } : {}
                    );
                    const marked = (seat: number, id: string) =>
                        state.players[seat].battlefield.find((c) => c.id === id)
                            ?.damageMarked ?? 0;
                    return {
                        life: state.players[1].life,
                        attacker: marked(0, "attacker"),
                        blocker: marked(1, "theirs"),
                    };
                },
                { attachedTo: host }
            );
        // The Aura on a bystander: the control.
        expect(fight("mine", false)).toEqual({
            life: 17,
            attacker: 0,
            blocker: 0,
        });
        expect(fight("mine", true)).toEqual({
            life: 20,
            attacker: 3,
            blocker: 3,
        });
        expect(fight("attacker", false).life).toBe(20);
        expect(fight("attacker", true)).toEqual({
            life: 20,
            attacker: 0,
            blocker: 0,
        });
    });

    it("a triggered ability's damage is dealt by its permanent (CR 113.7)", () => {
        const defang = oracleCard({
            ...enchantment,
            name: "Defang",
            manaCost: "{1}{W}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nPrevent all damage that would be dealt by enchanted creature.",
        });
        onBoard(
            defang,
            (state) => {
                const trigger = (id: string, triggerSourceId: string) =>
                    ({
                        ...makeInstance(CREATURE.id, {
                            id,
                            controllerId: "p2",
                            ownerId: "p2",
                        }),
                        zone: "stack",
                        triggeredAbilityId: "ping",
                        triggerSourceId,
                    }) as unknown as GameState["stack"][number];
                state.stack.push(
                    trigger("ping-1", "theirs"),
                    trigger("ping-2", "elsewhere")
                );
                expect(dealt(state, "p1", { source: "ping-1" })).toBe(0);
                expect(dealt(state, "p1", { source: "ping-2" })).toBe(3);
            },
            { attachedTo: "theirs" }
        );
    });

    it("Solitary Confinement: the controller, never the opponent", () => {
        onBoard(SOLITARY_CONFINEMENT, (state) => {
            expect(dealt(state, "p1")).toBe(0);
            expect(dealt(state, "p2", { source: "mine" })).toBe(3);
        });
    });

    it("rebuilds into one prevention entry and removes the descriptor", () => {
        const expanded = expandDefinition({
            ...compiled(STATECRAFT),
            id: "test-statecraft",
            rarity: "rare",
        });
        expect(expanded.compiledReplacements).toBeUndefined();
        expect(
            expanded.replacementEffects!.map((r) => [r.id, r.damageEffectKind])
        ).toEqual([["statecraft-damage-prevention", "prevention"]]);
    });
});
