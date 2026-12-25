// Statics over a GROUP of permanents, and two replacements (issue #14043):
//   "Permanents you control with counters on them have ward {1}."
//   "Creatures your opponents control have base toughness 1."
//   "If a Lizard, Mouse, Otter, or Raccoon you control would deal damage to a
//    permanent or player, it deals that much damage plus 1 instead."
//   "If you would put one or more counters on a permanent or player, put twice
//    that many …" (printed in a Class section, CR 717.2a)
//   "Whenever that creature deals combat damage this turn, you may exile it. If
//    you do, return it to the battlefield under its owner's control."
//
//  1. GOLDENS — real corpus rows, the whole Compiled Definition. Long River
//     Lurker is a `GOLDEN_FIXTURES` row.
//  2. FORMS — the neighbours the same frames read.
//  3. REFUSALS — the neighbours they do not.
//  4. ENGINE — the compiled card on a board, through the real grant,
//     characteristic, damage and trigger seams.
//
// Who puts the counters is `gre/__tests__/counterPlacerReplacement.test.ts`.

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
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import { applyMayPaySubmit } from "../../gre/pendingChoiceSubmit";
import { applyAllCombatDamage } from "../../gre/phases";
import {
    addCounterToCard,
    beginApplyingStaticEffects,
    buildSpellContext,
    emitBecameTargetEvents,
    processPendingActionTriggers,
    recomputeContinuousEffects,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const TWICE =
    "If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.";
const COMBAT_COUNTER =
    "At the beginning of combat on your turn, put a +1/+1 counter on target creature you control.";
const PLUS_ONE_DAMAGE =
    "If a Lizard, Mouse, Otter, or Raccoon you control would deal damage to a permanent or player, it deals that much damage plus 1 instead.";

const INNKEEPERS_TALENT = oracleCard({
    oracleId: "915b75d1-b5e3-4aca-a54c-beaccef0a2e4",
    name: "Innkeeper's Talent",
    manaCost: "{1}{G}",
    typeLine: "Enchantment — Class",
    oracleText: `(Gain the next level as a sorcery to add its ability.)\n${COMBAT_COUNTER}\n{G}: Level 2\nPermanents you control with counters on them have ward {1}.\n{3}{G}: Level 3\n${TWICE}`,
    layout: "class",
    power: undefined,
    toughness: undefined,
});
const MAHA = oracleCard({
    oracleId: "129476ae-9dab-4e04-8e8e-f249afd56ff9",
    name: "Maha, Its Feathers Night",
    manaCost: "{3}{B}{B}",
    typeLine: "Legendary Creature — Elemental Bird",
    oracleText:
        "Flying, trample\nWard—Discard a card.\nCreatures your opponents control have base toughness 1.",
    power: "6",
    toughness: "5",
});
const VALLEY_FLAMECALLER = oracleCard({
    oracleId: "60654004-7d9a-47ac-a70d-b246dd1728d3",
    name: "Valley Flamecaller",
    manaCost: "{2}{R}",
    typeLine: "Creature — Lizard Warlock",
    oracleText: PLUS_ONE_DAMAGE,
    power: "3",
    toughness: "3",
});
const LONG_RIVER_LURKER = GOLDEN_FIXTURES.find(
    (f) => f.card.name === "Long River Lurker"
)!.card;

/** CR 110.4 — every permanent type, what "permanents" names. */
const PERMANENTS = [
    "Artifact",
    "Battle",
    "Creature",
    "Enchantment",
    "Land",
    "Planeswalker",
] as const;

function ready(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name}: ${JSON.stringify(outcome)}`);
    return outcome.definition;
}

function enchantment(oracleText: string): OracleCard {
    return oracleCard({
        name: "Group Static Probe",
        manaCost: "{1}{G}",
        typeLine: "Enchantment",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

describe("group statics — goldens", () => {
    it("Innkeeper's Talent: a counter-gated ward and a doubled placement, each in its section", () => {
        expect(sortKeys(ready(INNKEEPERS_TALENT))).toEqual(
            sortKeys({
                name: "Innkeeper's Talent",
                types: ["Enchantment"],
                subtypes: ["Class"],
                manaCost: { X: 1, G: 1 },
                oracleText: INNKEEPERS_TALENT.oracleText,
                triggerDescriptors: [
                    {
                        id: "innkeeper-s-talent-trigger",
                        oracleText: COMBAT_COUNTER,
                        head: {
                            kind: "phase",
                            phase: "BEGINNING_OF_COMBAT",
                            scope: "your",
                        },
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            controller: "you",
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { target: 0 },
                                count: 1,
                            },
                        ],
                    },
                ],
                classLevelBars: [
                    {
                        level: 2,
                        cost: { G: 1 },
                        costLabel: "{G}",
                        compiledStaticEffects: [
                            {
                                kind: "keyword-grant",
                                filter: {
                                    types: PERMANENTS,
                                    controllerRelation: "you",
                                    hasCounter: {},
                                },
                                keyword: "ward {1}",
                            },
                        ],
                    },
                    {
                        level: 3,
                        cost: { X: 3, G: 1 },
                        costLabel: "{3}{G}",
                        compiledReplacements: [
                            {
                                kind: "counter-count-you-put",
                                id: "innkeeper-s-talent-counter-count-level-3",
                                oracleText: TWICE,
                                outcome: { kind: "multiply-count", factor: 2 },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Maha, Its Feathers Night: base toughness alone, on the opponents' creatures", () => {
        expect(sortKeys(ready(MAHA))).toEqual(
            sortKeys({
                name: "Maha, Its Feathers Night",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Elemental", "Bird"],
                manaCost: { X: 3, B: 2 },
                power: 6,
                toughness: 5,
                oracleText: MAHA.oracleText,
                staticAbilities: ["flying", "trample", "ward—discard a card"],
                compiledStaticEffects: [
                    {
                        kind: "pt-set",
                        filter: {
                            types: ["Creature"],
                            controllerRelation: "opponents",
                        },
                        toughness: 1,
                    },
                ],
            })
        );
    });

    it("Valley Flamecaller: a bonus by source subtype, to either side", () => {
        expect(sortKeys(ready(VALLEY_FLAMECALLER))).toEqual(
            sortKeys({
                name: "Valley Flamecaller",
                types: ["Creature"],
                subtypes: ["Lizard", "Warlock"],
                manaCost: { X: 2, R: 1 },
                power: 3,
                toughness: 3,
                oracleText: PLUS_ONE_DAMAGE,
                compiledReplacements: [
                    {
                        kind: "damage-bonus",
                        id: "valley-flamecaller-damage-bonus",
                        oracleText: PLUS_ONE_DAMAGE,
                        amount: 1,
                        source: {
                            subtypes: ["Lizard", "Mouse", "Otter", "Raccoon"],
                        },
                        recipient: "any",
                    },
                ],
            })
        );
    });
});

describe("group statics — the forms the same frames read", () => {
    const CREATURES_YOU = { types: ["Creature"], controllerRelation: "you" };
    const grant = (filter: object, keyword: string) => ({
        kind: "keyword-grant",
        filter,
        keyword,
    });
    const FORMS: readonly [string, readonly object[]][] = [
        // Training Regimen, Bushmaster, That Which Was Taken: the plural and
        // the "each … it" wording name the same set.
        [
            "Creatures you control with +1/+1 counters on them have trample.",
            [
                grant(
                    { ...CREATURES_YOU, hasCounter: { type: "+1/+1" } },
                    "trample"
                ),
            ],
        ],
        [
            "Each other creature you control with a +1/+1 counter on it has deathtouch.",
            [
                grant(
                    {
                        ...CREATURES_YOU,
                        excludeSource: true,
                        hasCounter: { type: "+1/+1" },
                    },
                    "deathtouch"
                ),
            ],
        ],
        [
            "Each permanent with a divinity counter on it has indestructible.",
            [
                grant(
                    { types: PERMANENTS, hasCounter: { type: "divinity" } },
                    "indestructible"
                ),
            ],
        ],
        // The anthem reads the same counter clause.
        [
            "Creatures you control with counters on them get +1/+1.",
            [
                {
                    kind: "pt-buff",
                    filter: { ...CREATURES_YOU, hasCounter: {} },
                    power: 1,
                    toughness: 1,
                },
            ],
        ],
        // True Conviction, Akroma's Memorial: a keyword list, one row each.
        [
            "Creatures you control have flying, haste, and protection from black and from red.",
            [
                grant(CREATURES_YOU, "flying"),
                grant(CREATURES_YOU, "haste"),
                grant(CREATURES_YOU, "protection from black"),
                grant(CREATURES_YOU, "protection from red"),
            ],
        ],
        // CR 205.3 — an "and" list of subtypes is a union.
        [
            "Goblins and Orcs you control have ward {2}.",
            [
                grant(
                    { ...CREATURES_YOU, subtypes: ["Goblin", "Orc"] },
                    "ward {2}"
                ),
            ],
        ],
        // Godhead of Awe.
        [
            "Other creatures have base power and toughness 1/1.",
            [
                {
                    kind: "pt-set",
                    filter: { types: ["Creature"], excludeSource: true },
                    power: 1,
                    toughness: 1,
                },
            ],
        ],
    ];
    for (const [text, effects] of FORMS)
        it(text, () => {
            expect(ready(enchantment(text)).compiledStaticEffects).toEqual(
                effects
            );
        });
});

describe("group statics — refusals (fail-closed neighbours)", () => {
    const CANT_BE_BLOCKED =
        "When this creature enters, target creature you control can't be blocked this turn.";
    const RETURN =
        "If you do, return it to the battlefield under its owner's control.";
    const creature = (oracleText: string) =>
        oracleCard({
            name: "Watch Probe",
            typeLine: "Creature — Frog",
            oracleText,
            power: "2",
            toughness: "2",
        });
    const REFUSED: readonly [string, OracleCard][] = [
        [
            "the absence of counters",
            enchantment(
                "Creatures you control with no counters on them have trample."
            ),
        ],
        [
            "a counted number of counters",
            enchantment(
                "Creatures you control with two or more counters on them have trample."
            ),
        ],
        [
            "a number word where a kind of counter goes",
            enchantment(
                "Creatures you control with two counters on them have trample."
            ),
        ],
        [
            '"each" behind a plural verb',
            enchantment(
                "Each creature you control with a +1/+1 counter on it have trample."
            ),
        ],
        [
            "a base toughness that lasts a turn",
            enchantment(
                "Creatures your opponents control have base toughness 1 until end of turn."
            ),
        ],
        [
            "a base P/T with another effect behind it",
            enchantment(
                "Other creatures have base power and toughness 1/1 and lose all abilities."
            ),
        ],
        [
            "a source named by one subtype and a colour",
            enchantment(
                "If a red Lizard you control would deal damage to a permanent or player, it deals that much damage plus 1 instead."
            ),
        ],
        [
            "a multiplied amount of damage",
            enchantment(
                "If a Lizard or Mouse you control would deal damage to a permanent or player, it deals double that damage instead."
            ),
        ],
        [
            "counters put on a creature you control only",
            enchantment(
                "If you would put one or more counters on a creature you control, put twice that many of each of those kinds of counters on that creature instead."
            ),
        ],
        [
            "counters an opponent would put",
            enchantment(
                "If an opponent would put one or more counters on a permanent or player, they put half that many of each of those kinds of counters on that permanent or player instead, rounded down."
            ),
        ],
        [
            "a combat-damage watch with no return behind it",
            creature(
                `${CANT_BE_BLOCKED} Whenever that creature deals combat damage this turn, you may exile it.`
            ),
        ],
        [
            "a combat-damage watch narrowed to a player",
            creature(
                `${CANT_BE_BLOCKED} Whenever that creature deals combat damage to a player this turn, you may exile it. ${RETURN}`
            ),
        ],
        [
            "a combat-damage watch on no targeted creature",
            creature(
                `When this creature enters, draw a card. Whenever that creature deals combat damage this turn, you may exile it. ${RETURN}`
            ),
        ],
    ];
    for (const [why, card] of REFUSED)
        it(`refuses ${why}`, () => {
            expect(compileCard(card).state).toBe("unparsed");
        });
});

describe("ward behind a condition (CR 702.21a)", () => {
    // The expander puts the trigger beside an unconditional static grant only:
    // under a condition the string would be shown and nothing would trigger.
    it.each([
        "As long as you control a Forest, creatures you control have ward {1}.",
        "Max speed — Creatures you control have ward {1}.",
    ])("is quarantined, never ready: %s", (text) => {
        const outcome = compileCard(enchantment(text));
        expect(outcome.state).toBe("quarantine");
        if (outcome.state !== "quarantine") return;
        expect(outcome.reasons.map((r) => r.kind)).toContain(
            "ungrantable-keyword"
        );
    });
});

// ── Engine ─────────────────────────────────────────────────────────────────

const REMOVAL: CardDefinition = {
    id: "test-group-static-removal",
    name: "Test Group Static Removal",
    rarity: "common",
    manaCost: { B: 1 },
    types: ["Instant"],
    targetRequirement: { type: "Creature", count: 1 },
    effects: [{ op: "destroy", target: { target: 0 } }],
};

function definitionOf(card: OracleCard): CardDefinition {
    return {
        ...ready(card),
        id: `test-${card.name.toLowerCase().replace(/[^a-z]+/g, "-")}`,
        rarity: "rare",
    } as CardDefinition;
}

function body(name: string, subtype: string): CardDefinition {
    return {
        id: `test-group-static-${name}`,
        name: `Test Group Static ${name}`,
        rarity: "common",
        types: ["Creature"],
        subtypes: [subtype],
        power: 3,
        toughness: 3,
    };
}
const FROG = body("frog", "Frog");
const MOUSE = body("mouse", "Mouse");
const BEAR = body("bear", "Bear");

/** `card` as "source" with a Frog, a Mouse and a Bear beside it for p1, and
 *  the same three ("their-…") for p2, with the source's statics applied. */
function onBoard(
    card: OracleCard,
    run: (state: GameState, id: string) => void,
    source: Partial<CardInstanceState> = {}
): void {
    const def = definitionOf(card);
    const bodies = (prefix: string, controllerId: string) =>
        [FROG, MOUSE, BEAR].map((b) =>
            makeInstance(b.id, {
                id: `${prefix}${b.subtypes![0]!.toLowerCase()}`,
                controllerId,
            })
        );
    const start = () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(def.id, { id: "source", ...source }),
                        ...bodies("", "p1"),
                    ],
                }),
                makePlayer("p2", { battlefield: bodies("their-", "p2") }),
            ],
        });
        beginApplyingStaticEffects(state, permanent(state, "source"));
        run(state, def.id);
    };
    [def, REMOVAL, FROG, MOUSE, BEAR].reduceRight<() => void>(
        (inner, d) => () => withTemporaryDefinition(expandDefinition(d), inner),
        start
    )();
}

function permanent(state: GameState, id: string): CardInstanceState {
    const found = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === id);
    if (found === undefined) throw new Error(`no ${id}`);
    return found;
}

/** p2 targets `id` with a removal spell; the abilities that went on the stack
 *  above it. */
function targetedByOpponent(state: GameState, id: string): StackItem[] {
    state.stack = [];
    const spell = pushSpell(state, REMOVAL.id, "p2", [
        { type: "permanent", id },
    ]);
    emitBecameTargetEvents(state, spell.targets!, "p2", spell.id, "spell");
    processPendingActionTriggers(state);
    return state.stack.slice(1);
}

describe("ward granted to a group (CR 702.21a, 613.1f)", () => {
    it("reaches the other Frogs only, and counters the spell its caster does not pay for", () => {
        onBoard(LONG_RIVER_LURKER, (state) => {
            expect(targetedByOpponent(state, "bear")).toHaveLength(0);
            expect(targetedByOpponent(state, "their-frog")).toHaveLength(0);
            // The source's own printed ward, once: "other Frogs" excludes it.
            expect(targetedByOpponent(state, "source")).toHaveLength(1);

            const [ward] = targetedByOpponent(state, "frog");
            expect(ward?.triggerSourceId).toBe("frog");
            expect(resolveTopOfStack(state)).toBeNull();
            expect(state.pendingChoices?.[0]?.playerId).toBe("p2");
            applyMayPaySubmit(state, { playerId: "p2", accept: false });
            expect(state.stack).toHaveLength(0);
            expect(permanent(state, "frog").zone).toBe("battlefield");
        });
    });

    it("follows the counters: on with the first, off with the last (CR 611.3a)", () => {
        onBoard(
            INNKEEPERS_TALENT,
            (state) => {
                const wards = (id: string) => {
                    recomputeContinuousEffects(state);
                    return targetedByOpponent(state, id).length;
                };
                expect(wards("bear")).toBe(0);
                addCounterToCard(
                    state,
                    permanent(state, "bear"),
                    "charge",
                    1,
                    "p1"
                );
                addCounterToCard(
                    state,
                    permanent(state, "their-bear"),
                    "charge",
                    1,
                    "p2"
                );
                expect(wards("bear")).toBe(1);
                expect(wards("their-bear")).toBe(0);
                expect(
                    projectPublicState(
                        state,
                        1,
                        "p2"
                    ).players[0].battlefield.find((c) => c.id === "bear")!
                        .staticAbilities
                ).toContain("ward {1}");
                permanent(state, "bear").counters = {};
                expect(wards("bear")).toBe(0);
            },
            { classLevel: 2 }
        );
    });

    it("the Class grants nothing below its second level (CR 717.2a)", () => {
        onBoard(INNKEEPERS_TALENT, (state) => {
            permanent(state, "bear").counters = { charge: 1 };
            recomputeContinuousEffects(state);
            expect(targetedByOpponent(state, "bear")).toHaveLength(0);
        });
    });
});

describe("base toughness set, power untouched (CR 613.4b)", () => {
    it("applies under counters, to the opponents' creatures only, and on the wire", () => {
        onBoard(MAHA, (state) => {
            const stats = (view: GameState, id: string) => {
                const card = permanent(view, id);
                return [
                    getEffectivePower(view, card),
                    getEffectiveToughness(view, card),
                ];
            };
            permanent(state, "their-bear").counters = { "+1/+1": 2 };
            // CR 613.4c — counters apply on top of the base value.
            expect(stats(state, "their-bear")).toEqual([5, 3]);
            expect(stats(state, "their-frog")).toEqual([3, 1]);
            expect(stats(state, "bear")).toEqual([3, 3]);
            const wire = projectPublicState(state, 1, "p2") as never;
            expect(stats(wire, "their-frog")).toEqual([3, 1]);
        });
    });
});

describe("a damage bonus by source subtype (CR 614.1a)", () => {
    const dealt = (state: GameState, attackerId: string, targetId: string) => {
        const attacker = permanent(state, attackerId);
        state.phase = "COMBAT_DAMAGE";
        state.activePlayerId = attacker.controllerId;
        state.combat = {
            confirmed: true,
            attackerIds: [attackerId],
            blockerAssignments: {},
            blockersConfirmed: true,
            damageConfirmed: false,
        } as unknown as GameState["combat"];
        const victim = state.players.find((p) => p.id === targetId)!;
        const before = victim.life;
        applyAllCombatDamage(state, { [attackerId]: { [targetId]: 3 } });
        return before - victim.life;
    };

    it("raises a listed source's combat damage, not another's nor an opponent's", () => {
        onBoard(VALLEY_FLAMECALLER, (state) => {
            expect(dealt(state, "source", "p2")).toBe(4);
            expect(dealt(state, "mouse", "p2")).toBe(4);
            expect(dealt(state, "bear", "p2")).toBe(3);
            expect(dealt(state, "their-mouse", "p1")).toBe(3);
        });
    });

    it('applies to my own permanents and to me ("a permanent or player")', () => {
        onBoard(VALLEY_FLAMECALLER, (state) => {
            const ctx = buildSpellContext(state, {
                ...permanent(state, "mouse"),
                zone: "stack",
                castById: "p1",
                triggerSourceId: "mouse",
                targets: [],
            } as unknown as StackItem);
            ctx.dealDamage({ type: "permanent", id: "bear" }, 1);
            ctx.dealDamage({ type: "player", id: "p1" }, 2);
            expect(permanent(state, "bear").damageMarked).toBe(2);
            expect(state.players[0].life).toBe(17);
        });
    });
});

describe("Long River Lurker's watch on the targeted creature (CR 603.7a, 603.7b)", () => {
    function enter(state: GameState, targetId: string): void {
        const trigger = definitionOf(LONG_RIVER_LURKER).triggerDescriptors![0]!;
        state.stack.push({
            ...permanent(state, "source"),
            zone: "stack",
            castById: "p1",
            triggerSourceId: "source",
            triggeredAbilityId: trigger.id,
            triggerEvent: {
                type: "PERMANENT_ENTERED",
                instanceId: "source",
                controllerId: "p1",
                types: ["Creature"],
            },
            targets: [{ type: "permanent", id: targetId }],
        } as unknown as StackItem);
        resolveTopOfStack(state);
    }
    function hit(state: GameState, attackerId: string): void {
        state.phase = "COMBAT_DAMAGE";
        state.combat = {
            confirmed: true,
            attackerIds: [attackerId],
            blockerAssignments: {},
            blockersConfirmed: true,
            damageConfirmed: false,
        } as unknown as GameState["combat"];
        applyAllCombatDamage(state, { [attackerId]: { p2: 3 } });
        processPendingActionTriggers(state);
    }

    it("yes: the creature is exiled and returns as a new object (CR 400.7)", () => {
        onBoard(LONG_RIVER_LURKER, (state) => {
            enter(state, "bear");
            permanent(state, "bear").counters = { "+1/+1": 1 };
            permanent(state, "bear").isTapped = true;
            hit(state, "bear");
            expect(state.stack).toHaveLength(1);
            resolveTopOfStack(state);
            expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
            applyMayPaySubmit(state, { playerId: "p1", accept: true });
            const back = state.players[0].battlefield.find(
                (c) => (c.card as { id: string }).id === BEAR.id
            )!;
            expect(back.counters ?? {}).toEqual({});
            expect(back.isTapped).toBe(false);
            expect(state.players[0].exile).toHaveLength(0);
        });
    });

    it("no: it stays as it was, and the watch fires again", () => {
        onBoard(LONG_RIVER_LURKER, (state) => {
            enter(state, "bear");
            permanent(state, "bear").counters = { "+1/+1": 1 };
            hit(state, "bear");
            resolveTopOfStack(state);
            applyMayPaySubmit(state, { playerId: "p1", accept: false });
            expect(permanent(state, "bear").counters).toEqual({ "+1/+1": 1 });
            hit(state, "bear");
            expect(state.stack).toHaveLength(1);
        });
    });

    it("another creature's combat damage fires nothing", () => {
        onBoard(LONG_RIVER_LURKER, (state) => {
            enter(state, "bear");
            hit(state, "mouse");
            expect(state.stack).toHaveLength(0);
        });
    });
});
