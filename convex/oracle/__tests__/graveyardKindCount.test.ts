// The cards of one kind in your graveyard (issue #15070), read by the one
// graveyard count every condition position shares (`graveyardCountRule`):
//   "if there are three or more creature cards in your graveyard" (trigger)
//   "as long as there are four or more permanent cards in your graveyard"
//   "Then if there is an Elf card in your graveyard, …" (a later sentence)
//
//  1. GOLDENS — a real corpus card per accepted form, whole definition.
//  2. REFUSALS — the kinds and ability words the rule does not read.
//  3. ENGINE — each position counts only the cards of its kind.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import { getCardByName } from "../../cards/index";
import type {
    CardType,
    ExpandedCardDefinition,
    GameEvent,
} from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { getEffectivePower } from "../../gre/layers";
import {
    getPlayer,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { minimalManaGateView } from "../../gre/constants";
import { advancePhase } from "../../gre/phases";
import { buildTriggerItem } from "../../gre/triggers";
import { compileCard } from "../compile";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";
import { sortKeys } from "../gates";

const GIXIAN_SKULLFLAYER = oracleCard({
    oracleId: "0b2a59a3-cf87-48fe-99e2-4c2063119b55",
    name: "Gixian Skullflayer",
    manaCost: "{2}{B}",
    typeLine: "Creature — Phyrexian Human Assassin",
    oracleText:
        "At the beginning of your upkeep, if there are three or more creature cards in your graveyard, put a +1/+1 counter on this creature.",
    power: "2",
    toughness: "3",
});

const BASKING_CAPYBARA = oracleCard({
    oracleId: "0ce678fa-6495-4857-b178-231c283b4514",
    name: "Basking Capybara",
    manaCost: "{1}{G}",
    typeLine: "Creature — Capybara",
    oracleText:
        "Descend 4 — This creature gets +3/+0 as long as there are four or more permanent cards in your graveyard.",
    power: "1",
    toughness: "3",
});

const GHITU_LAVARUNNER = oracleCard({
    oracleId: "8e3f4987-6f31-4bc5-8bcd-6adb0440ee7c",
    name: "Ghitu Lavarunner",
    manaCost: "{R}",
    typeLine: "Creature — Human Wizard",
    oracleText:
        "As long as there are two or more instant and/or sorcery cards in your graveyard, this creature gets +1/+0 and has haste. (It can attack and {T} as soon as it comes under your control.)",
    power: "1",
    toughness: "2",
});

const RAMUNAP_HYDRA = oracleCard({
    oracleId: "a2dadaf5-eaa1-4c43-9e21-bb2334ceb918",
    name: "Ramunap Hydra",
    manaCost: "{3}{G}",
    typeLine: "Creature — Snake Hydra",
    oracleText:
        "Reach, vigilance, trample\nThis creature gets +1/+1 as long as you control a Desert.\nThis creature gets +1/+1 as long as there is a Desert card in your graveyard.",
    power: "3",
    toughness: "3",
});

const DAWNHAND_EULOGIST = oracleCard({
    oracleId: "57bbd80b-290f-461e-8dc6-26ba4d673fa9",
    name: "Dawnhand Eulogist",
    manaCost: "{3}{B}",
    typeLine: "Creature — Elf Warlock",
    oracleText:
        "Menace (This creature can't be blocked except by two or more creatures.)\nWhen this creature enters, mill three cards. Then if there is an Elf card in your graveyard, each opponent loses 2 life and you gain 2 life. (To mill three cards, put the top three cards of your library into your graveyard.)",
    power: "3",
    toughness: "3",
});

function compiled(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`${card.oracleText}: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

const PERMANENT: readonly CardType[] = [
    "Artifact",
    "Battle",
    "Creature",
    "Enchantment",
    "Land",
    "Planeswalker",
];

describe("goldens — a kind of card in your graveyard (CR 404.1)", () => {
    it('"N or more creature cards", an intervening "if" (CR 603.4)', () => {
        expect(sortKeys(compiled(GIXIAN_SKULLFLAYER))).toEqual(
            sortKeys({
                name: "Gixian Skullflayer",
                types: ["Creature"],
                subtypes: ["Phyrexian", "Human", "Assassin"],
                manaCost: { X: 2, B: 1 },
                power: 2,
                toughness: 3,
                oracleText: GIXIAN_SKULLFLAYER.oracleText,
                triggerDescriptors: [
                    {
                        id: "gixian-skullflayer-trigger",
                        oracleText: GIXIAN_SKULLFLAYER.oracleText,
                        head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                        condition: {
                            kind: "graveyard-count",
                            atLeast: 3,
                            types: ["Creature"],
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it('"N or more permanent cards" behind Descend 4, a trailing "as long as" (CR 110.4a)', () => {
        expect(sortKeys(compiled(BASKING_CAPYBARA))).toEqual(
            sortKeys({
                name: "Basking Capybara",
                types: ["Creature"],
                subtypes: ["Capybara"],
                manaCost: { X: 1, G: 1 },
                power: 1,
                toughness: 3,
                oracleText: BASKING_CAPYBARA.oracleText,
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        appliesTo: "self",
                        power: 3,
                        toughness: 0,
                        condition: {
                            kind: "graveyard-count",
                            atLeast: 4,
                            types: PERMANENT,
                        },
                    },
                ],
            })
        );
    });

    it('"N or more instant and/or sorcery cards", a leading "as long as" (CR 611.3a)', () => {
        const condition = {
            kind: "graveyard-count",
            atLeast: 2,
            types: ["Instant", "Sorcery"],
        };
        expect(sortKeys(compiled(GHITU_LAVARUNNER))).toEqual(
            sortKeys({
                name: "Ghitu Lavarunner",
                types: ["Creature"],
                subtypes: ["Human", "Wizard"],
                manaCost: { R: 1 },
                power: 1,
                toughness: 2,
                oracleText: GHITU_LAVARUNNER.oracleText,
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        appliesTo: "self",
                        power: 1,
                        toughness: 0,
                        condition,
                    },
                    {
                        kind: "keyword-grant",
                        appliesTo: "self",
                        keyword: "haste",
                        condition,
                    },
                ],
            })
        );
    });

    it('"there is a Desert card", a count of one by subtype (CR 205.3)', () => {
        expect(sortKeys(compiled(RAMUNAP_HYDRA))).toEqual(
            sortKeys({
                name: "Ramunap Hydra",
                types: ["Creature"],
                subtypes: ["Snake", "Hydra"],
                manaCost: { X: 3, G: 1 },
                power: 3,
                toughness: 3,
                oracleText: RAMUNAP_HYDRA.oracleText,
                staticAbilities: ["reach", "vigilance", "trample"],
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        appliesTo: "self",
                        power: 1,
                        toughness: 1,
                        condition: {
                            kind: "controls",
                            filter: { subtypes: ["Desert"] },
                            atLeast: 1,
                        },
                    },
                    {
                        kind: "pt-buff",
                        appliesTo: "self",
                        power: 1,
                        toughness: 1,
                        condition: {
                            kind: "graveyard-count",
                            atLeast: 1,
                            subtypes: ["Desert"],
                        },
                    },
                ],
            })
        );
    });

    it('"Then if there is an Elf card", the condition of a later sentence (CR 608.2c)', () => {
        const trigger = compiled(DAWNHAND_EULOGIST).triggerDescriptors?.[0];
        expect(sortKeys(trigger?.effects)).toEqual(
            sortKeys([
                { op: "mill", player: "controller", count: 3 },
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: "graveyard",
                                controller: "controller",
                                filter: { subtype: ["Elf"] },
                            },
                        },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        { op: "loseLife", player: "opponent", amount: 2 },
                        { op: "gainLife", player: "controller", amount: 2 },
                    ],
                },
            ])
        );
    });

    it('"unless there are N or more Lesson cards", a spell type (CR 205.3k)', () => {
        const card = oracleCard({
            name: "Test Sorcery",
            manaCost: "{1}{U}",
            typeLine: "Sorcery",
            oracleText:
                "Draw two cards. Then discard a card unless there are three or more Lesson cards in your graveyard.",
            power: undefined,
            toughness: undefined,
        });
        const gate = compiled(card).effects?.[1];
        expect(gate).toMatchObject({
            op: "if",
            predicate: {
                left: {
                    count: {
                        zone: "graveyard",
                        controller: "controller",
                        filter: { subtype: ["Lesson"] },
                    },
                },
                op: "lt",
                right: 3,
            },
        });
    });
});

describe("refusals — the kinds the count does not read", () => {
    const creature = (text: string): OracleCard =>
        oracleCard({
            name: "Test Creature",
            manaCost: "{2}{G}",
            typeLine: "Creature — Rabbit",
            oracleText: text,
            power: "2",
            toughness: "2",
        });

    it.each([
        // Havi, the All-Father: "historic" is a set of kinds, no card type.
        [
            "historic",
            "This creature has indestructible as long as there are four or more historic cards in your graveyard.",
        ],
        // A colour beside the type: a filter the count does not carry.
        [
            "a colour",
            "This creature gets +2/+2 as long as there are two or more colorless creature cards in your graveyard.",
        ],
        // A type and a subtype joined: two filters the consumers would AND.
        [
            "a mixed and/or pair",
            "This creature gets +2/+2 as long as there are two or more Dragon and/or Lesson cards in your graveyard.",
        ],
        // Each side of "and/or" is one card type, not a set of them.
        [
            "an and/or pair over a set of types",
            "This creature gets +2/+2 as long as there are two or more permanent and/or instant cards in your graveyard.",
        ],
        // Flow State: two kinds, each counted once — another form.
        [
            "two kinds at once",
            "This creature gets +2/+2 as long as there is an instant card and a sorcery card in your graveyard.",
        ],
        // "There is a card": the bare count of one is a form nobody prints.
        [
            "no kind at one",
            "This creature gets +2/+2 as long as there is a card in your graveyard.",
        ],
        // "One or more" is printed as "there is a".
        [
            "one or more",
            "This creature gets +2/+2 as long as there are one or more creature cards in your graveyard.",
        ],
        // Threshold names the plain count, never a kind (CR 207.2c).
        [
            "Threshold over a kind",
            "Threshold — This creature gets +2/+2 as long as there are seven or more creature cards in your graveyard.",
        ],
        // Descend 4 names four permanent cards, not eight.
        [
            "Descend over another count",
            "Descend 4 — This creature gets +2/+2 as long as there are eight or more permanent cards in your graveyard.",
        ],
        // Descend names permanent cards, not creature cards.
        [
            "Descend over another kind",
            "Descend 4 — This creature gets +2/+2 as long as there are four or more creature cards in your graveyard.",
        ],
    ])("refuses %s", (_label, text) => {
        expect(compileCard(creature(text)).state).toBe("unparsed");
    });
});

// ── Engine ─────────────────────────────────────────────────────────────────

const BEARS = getCardByName("Grizzly Bears").id;
const ELVES = getCardByName("Llanowar Elves").id;
const FOREST = getCardByName("Forest").id;
const DESERT = getCardByName("Desert").id;
const BOLT = getCardByName("Lightning Bolt").id;
const SOL_RING = getCardByName("Sol Ring").id;
const PACIFISM = getCardByName("Pacifism").id;

const definitionOf = (card: OracleCard, id: string): ExpandedCardDefinition =>
    expandDefinition({ ...compiled(card), id, rarity: "common" });

/** A real catalogue card in p1's graveyard. */
const graveCard = (cardId: string, id: string): CardInstanceState =>
    makeInstance(cardId, { id, zone: "graveyard" });

/** Into p1's upkeep with `def` on the battlefield and `graveyard`: the
 *  +1/+1 counters its upkeep trigger put on it. */
function upkeepCounters(
    def: ExpandedCardDefinition,
    graveyard: CardInstanceState[]
): number {
    const source = makeInstance(def.id, { id: "source" });
    const state = makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "UNTAP",
        players: [
            makePlayer("p1", { battlefield: [source], graveyard }),
            makePlayer("p2"),
        ],
    });
    advancePhase(state);
    expect(state.phase).toBe("UPKEEP");
    if (state.stack.length > 0) resolveTopOfStack(state);
    return source.counters?.["+1/+1"] ?? 0;
}

describe("engine — each position counts only its kind", () => {
    it("the intervening if counts creature cards, not lands (CR 603.4)", () => {
        const def = definitionOf(GIXIAN_SKULLFLAYER, "gy-kind-trigger");
        withTemporaryDefinition(def, () => {
            const two = [graveCard(BEARS, "c1"), graveCard(ELVES, "c2")];
            expect(upkeepCounters(def, [...two, graveCard(BEARS, "c3")])).toBe(
                1
            );
            expect(upkeepCounters(def, [...two, graveCard(FOREST, "l1")])).toBe(
                0
            );
        });
    });

    it("the intervening if counts an Elf card by subtype (CR 603.4, CR 205.3)", () => {
        const def = definitionOf(
            oracleCard({
                name: "Test Creature",
                manaCost: "{2}{G}",
                typeLine: "Creature — Rabbit",
                oracleText:
                    "At the beginning of your upkeep, if there is an Elf card in your graveyard, put a +1/+1 counter on this creature.",
                power: "2",
                toughness: "2",
            }),
            "gy-kind-trigger-subtype"
        );
        withTemporaryDefinition(def, () => {
            expect(upkeepCounters(def, [graveCard(ELVES, "e")])).toBe(1);
            expect(upkeepCounters(def, [graveCard(BEARS, "b")])).toBe(0);
            // The built view (mana gates, the client's hints) carries the
            // subtypes the live state does.
            const source = makeInstance(def.id, { id: "source" });
            const holds = (card: CardInstanceState): boolean =>
                def.triggeredAbilities![0]!.interveningIf!(
                    {
                        type: "PHASE_BEGIN",
                        phase: "UPKEEP",
                        activePlayerId: "p1",
                    } as GameEvent,
                    source,
                    minimalManaGateView([
                        {
                            playerId: "p1",
                            battlefield: [source],
                            graveyard: [card],
                        },
                    ])
                );
            expect(holds(graveCard(ELVES, "e"))).toBe(true);
            expect(holds(graveCard(BEARS, "b"))).toBe(false);
        });
    });

    it("the static counts permanent cards, not an instant, on the wire too (CR 611.3a)", () => {
        const def = definitionOf(BASKING_CAPYBARA, "gy-kind-static");
        withTemporaryDefinition(def, () => {
            const power = (fourth: CardInstanceState): [number, number] => {
                const source = makeInstance(def.id, { id: "source" });
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [source],
                            graveyard: [
                                graveCard(FOREST, "g1"),
                                graveCard(SOL_RING, "g2"),
                                graveCard(PACIFISM, "g3"),
                                fourth,
                            ],
                        }),
                        makePlayer("p2"),
                    ],
                });
                const projected = projectPublicState(state, 1, "p1");
                const slim = projected.players[0]!.battlefield.find(
                    (c) => c.id === "source"
                )!;
                return [
                    getEffectivePower(state, source),
                    getEffectivePower(projected, slim),
                ];
            };
            expect(power(graveCard(BEARS, "g4"))).toEqual([4, 4]);
            expect(power(graveCard(BOLT, "g4"))).toEqual([1, 1]);
        });
    });

    it("the static counts a Desert card by subtype, on the wire too (CR 205.3)", () => {
        const def = definitionOf(RAMUNAP_HYDRA, "gy-kind-subtype");
        withTemporaryDefinition(def, () => {
            const power = (card: CardInstanceState): [number, number] => {
                const source = makeInstance(def.id, { id: "source" });
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [source],
                            graveyard: [card],
                        }),
                        makePlayer("p2"),
                    ],
                });
                const projected = projectPublicState(state, 1, "p1");
                const slim = projected.players[0]!.battlefield.find(
                    (c) => c.id === "source"
                )!;
                return [
                    getEffectivePower(state, source),
                    getEffectivePower(projected, slim),
                ];
            };
            expect(power(graveCard(DESERT, "d"))).toEqual([4, 4]);
            expect(power(graveCard(FOREST, "d"))).toEqual([3, 3]);
        });
    });

    it("the later sentence counts the Elf card the mill put there (CR 608.2c)", () => {
        const def = definitionOf(DAWNHAND_EULOGIST, "gy-kind-gate");
        withTemporaryDefinition(def, () => {
            const opponentLife = (third: string): number => {
                const source = makeInstance(def.id, { id: "source" });
                const library = [BEARS, BEARS, third].map((cardId, i) =>
                    makeInstance(cardId, { id: `l${i}`, zone: "library" })
                );
                const state: GameState = makeState({
                    players: [
                        makePlayer("p1", { battlefield: [source], library }),
                        makePlayer("p2"),
                    ],
                });
                state.stack.push(
                    buildTriggerItem(
                        state,
                        source,
                        def.triggeredAbilities![0]!.id,
                        [
                            {
                                type: "PERMANENT_ENTERED",
                                instanceId: "source",
                                controllerId: "p1",
                            } as GameEvent,
                        ]
                    )
                );
                resolveTopOfStack(state);
                expect(getPlayer(state, "p1").graveyard).toHaveLength(3);
                return getPlayer(state, "p2").life;
            };
            expect(opponentLife(ELVES)).toBe(18);
            expect(opponentLife(BEARS)).toBe(20);
        });
    });
});
