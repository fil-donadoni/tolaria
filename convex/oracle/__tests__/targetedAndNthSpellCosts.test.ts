// Spell costs that depend on the targets or on the turn, and a land type kept
// by a counter (issue #14045):
//   "This spell costs {1} less to cast if it targets an attacking or tapped
//    creature." (Dire Downdraft)
//   "… target attacking, blocking, or tapped creature. You gain 3 life if you
//    control a Bat." (Sonar Strike)
//   "It's an Island in addition to its other types for as long as it has a
//    flood counter on it." and "The first instant or sorcery spell you cast
//    each turn costs {U} less to cast for each land you control with a flood
//    counter on it." (Eluge, the Shoreless Sea)
//
//  1. READING — each sentence, as what it lowers to.
//  2. REFUSALS — the neighbours the rules do not read.
//  3. ENGINE — the compiled card on a board.

import { describe, expect, it } from "vitest";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardType } from "../../cards/types";
import { getCardByName } from "../../cards/index";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import {
    getLegalTargets,
    maxAffordableX,
    NO_TARGETING_SOURCE,
} from "../../gre/rules";
import {
    applyCostModifiers,
    getCostModifiers,
    normalizeManaCost,
    recomputeContinuousEffects,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { compileCard } from "../compile";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function instant(...lines: string[]): OracleCard {
    return oracleCard({
        oracleId: "test-instant",
        name: "Test Instant",
        manaCost: "{3}{U}",
        typeLine: "Instant",
        oracleText: lines.join("\n"),
        power: undefined,
        toughness: undefined,
    });
}

function enchantment(...lines: string[]): OracleCard {
    return oracleCard({
        oracleId: "test-enchantment",
        name: "Test Enchantment",
        manaCost: "{1}{U}",
        typeLine: "Enchantment",
        oracleText: lines.join("\n"),
        power: undefined,
        toughness: undefined,
    });
}

function ready(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(
            `${card.name}: ${outcome.state} ${JSON.stringify(outcome)}`
        );
    return outcome.definition;
}

const costsLess = (what: string, amount = "{2}") =>
    instant(
        `This spell costs ${amount} less to cast if it targets ${what}.`,
        "Destroy target creature."
    );

const ELUGE = oracleCard({
    oracleId: "test-eluge",
    name: "Eluge, the Shoreless Sea",
    manaCost: "{1}{U}{U}{U}",
    typeLine: "Legendary Creature — Elemental Fish",
    oracleText: [
        "Eluge's power and toughness are each equal to the number of Islands you control.",
        "Whenever Eluge enters or attacks, put a flood counter on target land. It's an Island in addition to its other types for as long as it has a flood counter on it.",
        "The first instant or sorcery spell you cast each turn costs {U} (or {1}) less to cast for each land you control with a flood counter on it.",
    ].join("\n"),
    power: "*",
    toughness: "*",
});

describe("a reduction owed if the spell targets something (CR 601.2c, CR 601.2f)", () => {
    it.each([
        [
            "an attacking or tapped creature",
            { type: "Creature", combatRoleFilter: ["attacking", "tapped"] },
        ],
        ["a tapped creature", { type: "Creature", tappedFilter: "tapped" }],
        [
            "a permanent you control",
            {
                type: [
                    "Artifact",
                    "Battle",
                    "Creature",
                    "Enchantment",
                    "Land",
                    "Planeswalker",
                ],
                controller: "you",
            },
        ],
        ["a blue spell", { type: "spell", colorFilter: "U" }],
        [
            "an instant or sorcery spell",
            { type: "spell", spellTypeFilter: ["Instant", "Sorcery"] },
        ],
    ])("%s", (what, requirement) => {
        const { selfCostReduction } = ready(costsLess(what));
        expect(selfCostReduction?.costReduction).toEqual({ X: 2 });
        const read = selfCostReduction!.ifTargets!;
        expect({
            ...read,
            ...(Array.isArray(read.type)
                ? { type: [...read.type].sort() }
                : {}),
        }).toEqual({ count: 1, ...requirement });
    });

    it("a coloured amount is carried as mana (CR 118.7c)", () => {
        expect(
            ready(costsLess("a tapped creature", "{1}{U}")).selfCostReduction
                ?.costReduction
        ).toEqual({ X: 1, U: 1 });
    });

    it.each([
        "a spell or ability that targets a creature you control",
        "a creature whose controller has eight or more cards in their graveyard",
        "two or more creatures",
        "a player",
        "an opponent",
        "a creature with mana value X or less",
        "a tapped or attacking creature",
    ])("refuses %s", (what) => {
        expect(compileCard(costsLess(what)).state).toBe("unparsed");
    });

    it.each(["{X}", "{U/P}", "{W/U}"])("refuses a %s reduction", (amount) => {
        expect(compileCard(costsLess("a tapped creature", amount)).state).toBe(
            "unparsed"
        );
    });
});

describe("a role disjunction holding the tapped state (CR 508.1, CR 509.1, CR 110.5)", () => {
    const STRIKE = instant(
        "Test Instant deals 4 damage to target attacking, blocking, or tapped creature. You gain 3 life if you control a Bat."
    );

    it("is one OR filter, and the trailing condition gates its own sentence", () => {
        const { targetRequirement, effects } = ready(STRIKE);
        expect(targetRequirement).toEqual({
            type: "Creature",
            count: 1,
            combatRoleFilter: ["attacking", "blocking", "tapped"],
        });
        expect(effects).toEqual([
            { op: "dealDamage", amount: 4, to: { target: 0 } },
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { subtype: "Bat" },
                        },
                    },
                    op: "ge",
                    right: 1,
                },
                then: [{ op: "gainLife", player: "controller", amount: 3 }],
            },
        ]);
    });

    it("offers exactly the creatures in one of the three states", () => {
        const { targetRequirement } = ready(STRIKE);
        const creature = (id: string, extra = {}) =>
            makeInstance(getCardByName("Grizzly Bears").id, {
                id,
                controllerId: "p2",
                ownerId: "p2",
                ...extra,
            });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", {
                    battlefield: [
                        creature("idle"),
                        creature("tapped", { isTapped: true }),
                        creature("attacker", { isAttacking: true }),
                        creature("blocker", { isBlocking: true }),
                    ],
                }),
            ],
        });
        expect(
            getLegalTargets(
                state,
                targetRequirement!,
                NO_TARGETING_SOURCE,
                "p1"
            ).map((t) => t.id)
        ).toEqual(["tapped", "attacker", "blocker"]);
    });

    it.each([
        "You gain 3 life instead if you control a Bat.",
        "You may draw a card if you control a Bat.",
    ])("refuses the trailing condition of %s", (line) => {
        expect(compileCard(instant(`Draw a card. ${line}`)).state).toBe(
            "unparsed"
        );
    });
});

describe("the Nth spell of the turn (CR 601.2i, CR 601.2f)", () => {
    const modifier = (line: string) => {
        const [effect] = ready(enchantment(line)).compiledStaticEffects!;
        return effect;
    };

    it("Eluge: a coloured amount per land with a flood counter", () => {
        const statics = ready(ELUGE).compiledStaticEffects!;
        expect(statics[statics.length - 1]).toEqual({
            kind: "cost-modifier",
            spells: { types: ["Instant", "Sorcery"], controller: "you" },
            onlyAnnouncersNthSpellThisTurn: {
                nth: 1,
                types: ["Instant", "Sorcery"],
            },
            reduction: { U: 1 },
            count: {
                kind: "controlled-permanents",
                filter: { types: ["Land"], hasCounter: { type: "flood" } },
            },
        });
    });

    it.each([
        [
            "The second spell you cast each turn costs {1} less to cast.",
            { controller: "you" },
            { nth: 2 },
        ],
        [
            "The first creature spell you cast each turn costs {1} less to cast.",
            { types: ["Creature"], controller: "you" },
            { nth: 1, types: ["Creature"] },
        ],
    ])("%s", (line, spells, nth) => {
        expect(modifier(line)).toEqual({
            kind: "cost-modifier",
            spells,
            onlyAnnouncersNthSpellThisTurn: nth,
            reduction: 1,
        });
    });

    it.each([
        "The first kicked spell you cast each turn costs {1} less to cast.",
        "The first face-down creature spell you cast each turn costs {3} less to cast.",
        "The first Goblin spell you cast each turn costs {1} less to cast.",
        "The second instant or sorcery spell you cast each turn costs {1} less to cast.",
        "The third spell you cast each turn costs {1} less to cast.",
        "The first spell you cast each turn costs {1} more to cast.",
        "The first spell your opponents cast each turn costs {1} less to cast.",
        "The first spell you cast each turn costs {1} less to cast for each creature.",
        "The first spell you cast each turn costs {1} less to cast for each land you control with two counters on it.",
    ])("refuses %s", (line) => {
        expect(compileCard(enchantment(line)).state).toBe("unparsed");
    });
});

describe("a land type kept by a counter (CR 611.2b, CR 205.3d)", () => {
    const flood = (sentence: string) =>
        instant(`Put a flood counter on target land. ${sentence}`);

    it.each(["It's", "That land is"])(
        "%s an Island for as long as it has the counter",
        (subject) => {
            expect(
                ready(
                    flood(
                        `${subject} an Island in addition to its other types for as long as it has a flood counter on it.`
                    )
                ).effects
            ).toEqual([
                {
                    op: "counters",
                    action: "add",
                    counter: "flood",
                    target: { target: 0 },
                    count: 1,
                },
                {
                    op: "addSubtype",
                    target: { target: 0 },
                    subtype: "Island",
                    whileCounter: "flood",
                },
            ]);
        }
    );

    it.each([
        "It's a Zombie in addition to its other types for as long as it has a flood counter on it.",
        "It's an Island for as long as it has a flood counter on it.",
        "It's an Island in addition to its other types for as long as it has two flood counters on it.",
    ])("refuses %s", (sentence) => {
        expect(compileCard(flood(sentence)).state).toBe("unparsed");
    });

    it("refuses a land type on a creature (CR 205.3d)", () => {
        expect(
            compileCard(
                instant(
                    "Put a flood counter on target creature. It's an Island in addition to its other types for as long as it has a flood counter on it."
                )
            ).state
        ).toBe("unparsed");
    });
});

// ── Engine ─────────────────────────────────────────────────────────────────

const seat = { controllerId: "p1", ownerId: "p1" };
const land = (id: string, extra: Partial<CardInstanceState> = {}) =>
    makeInstance(getCardByName("Forest").id, { id, ...seat, ...extra });
const flooded = (id: string) => land(id, { counters: { flood: 1 } });

/** `card` as the registry serves it. */
const playable = (card: OracleCard) =>
    expandDefinition({
        ...ready(card),
        id: card.oracleId,
        rarity: "common",
    });

/** p1's total for a {cost} spell of `types`, the turn's tallies as given. */
function priced(
    state: GameState,
    cost: Record<string, number>,
    types: CardType[] = ["Instant"]
): Record<string, number> {
    const spell = makeInstance(getCardByName("Counterspell").id, {
        id: "priced",
        ...seat,
        zone: "hand",
        types,
    });
    const total = normalizeManaCost(cost);
    applyCostModifiers(
        total,
        getCostModifiers(state, spell, "spell", undefined, "p1")
    );
    return total;
}

/** `definition` on p1's battlefield beside `lands`. */
function withSource<T>(
    card: OracleCard,
    lands: CardInstanceState[],
    run: (state: GameState) => T,
    cast: Partial<Record<CardType, number>> = {}
): T {
    const definition = playable(card);
    return withTemporaryDefinition(definition, () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(definition.id, { id: "source", ...seat }),
                        ...lands,
                    ],
                    spellsCastThisTurn: Object.values(cast).reduce(
                        (sum, n) => sum + n,
                        0
                    ),
                    spellTypesCastThisTurn: cast,
                }),
                makePlayer("p2"),
            ],
        });
        return run(state);
    });
}

describe("Eluge's reduction (CR 118.7b/c, CR 601.2i)", () => {
    it.each([
        ["takes {U} first", { X: 1, U: 1 }, 1, { X: 1 }],
        ["then generic for the excess", { X: 2, U: 1 }, 2, { X: 1 }],
        [
            "generic alone with no {U} to take",
            { X: 3, R: 1 },
            2,
            { X: 1, R: 1 },
        ],
        ["a hybrid {U} pip before generic", { X: 1, "W/U": 1 }, 1, { X: 1 }],
        ["never below nothing", { U: 1 }, 3, {}],
        ["another colour is left alone", { R: 2 }, 2, { R: 2 }],
    ])("%s", (_what, cost, lands, total) => {
        withSource(
            ELUGE,
            Array.from({ length: lands }, (_, i) => flooded(`land-${i}`)),
            (state) =>
                expect(
                    priced(state, cost as unknown as Record<string, number>)
                ).toEqual(total)
        );
    });

    it("lets a coloured excess pay for a colour-bound X (CR 107.4b)", () => {
        const drain = makeInstance(getCardByName("Drain Life").id, {
            id: "drain",
            ...seat,
            zone: "hand",
        });
        const swamps = ["s1", "s2", "s3"].map((id) =>
            makeInstance(getCardByName("Swamp").id, { id, ...seat })
        );
        withSource(ELUGE, swamps, (state) =>
            expect(maxAffordableX(state.players[0], drain, state)).toBe(1)
        );
        withSource(
            ELUGE,
            [
                ...swamps,
                ...["a", "b", "c"].map((id) => ({
                    ...flooded(id),
                    isTapped: true,
                })),
            ],
            (state) =>
                expect(maxAffordableX(state.players[0], drain, state)).toBe(4)
        );
    });

    it("counts only the flooded lands", () => {
        withSource(ELUGE, [flooded("a"), land("b")], (state) =>
            expect(priced(state, { X: 2, U: 1 })).toEqual({ X: 2 })
        );
    });

    it("counts by controller, wherever the land sits (CR 110.2)", () => {
        withSource(ELUGE, [flooded("a")], (state) => {
            state.players[1].battlefield.push(
                flooded("taken"),
                land("theirs", { controllerId: "p2", counters: { flood: 1 } })
            );
            expect(priced(state, { X: 3, U: 1 })).toEqual({ X: 2 });
        });
    });

    it.each([
        ["a creature spell cast before does not count", { Creature: 2 }, true],
        ["an instant does", { Instant: 1 }, false],
        ["a sorcery does", { Sorcery: 1 }, false],
    ])("%s", (_what, cast, reduced) => {
        withSource(
            ELUGE,
            [flooded("a")],
            (state) =>
                expect(priced(state, { X: 1, U: 1 })).toEqual(
                    reduced ? { X: 1 } : { X: 1, U: 1 }
                ),
            cast
        );
    });

    it("leaves a creature spell alone", () => {
        withSource(ELUGE, [flooded("a")], (state) =>
            expect(priced(state, { X: 1, U: 1 }, ["Creature"])).toEqual({
                X: 1,
                U: 1,
            })
        );
    });
});

describe("the second spell of the turn", () => {
    const BELL = enchantment(
        "The second spell you cast each turn costs {1} less to cast."
    );
    it.each([
        ["the first", {}, { X: 2 }],
        ["the second", { Creature: 1 }, { X: 1 }],
        ["the third", { Creature: 1, Instant: 1 }, { X: 2 }],
    ])("%s", (_what, cast, total) => {
        withSource(
            BELL,
            [],
            (state) => expect(priced(state, { X: 2 })).toEqual(total),
            cast
        );
    });
});

describe("the flooded land (CR 611.2b, CR 613.1d)", () => {
    const FLOOD = instant(
        "Put a flood counter on target land. It's an Island in addition to its other types for as long as it has a flood counter on it."
    );
    /** Resolves FLOOD on `wood`, `times` times. */
    function flood<T>(times: number, run: (state: GameState) => T): T {
        const definition = playable(FLOOD);
        return withTemporaryDefinition(definition, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [land("wood")] }),
                    makePlayer("p2"),
                ],
            });
            for (let i = 0; i < times; i++) {
                const item = pushSpell(state, definition.id, "p1");
                item.id = `flood-${i}`;
                item.targets = [{ type: "permanent", id: "wood" }];
                resolveTopOfStack(state);
            }
            return run(state);
        });
    }
    const wood = (state: GameState) => state.players[0].battlefield[0];

    it("is an Island too, and the client sees it", () => {
        flood(1, (state) => {
            expect(wood(state).subtypes).toEqual(["Forest", "Island"]);
            expect(
                projectPublicState(state, 1, "p2").players.find(
                    (p) => p.id === "p1"
                )!.battlefield[0].subtypes
            ).toEqual(["Forest", "Island"]);
        });
    });

    it("stops with its last counter, and a later counter does not bring it back", () => {
        flood(2, (state) => {
            expect(state.continuousEffects).toHaveLength(1);
            wood(state).counters = { flood: 1 };
            recomputeContinuousEffects(state);
            expect(wood(state).subtypes).toEqual(["Forest", "Island"]);
            wood(state).counters = {};
            recomputeContinuousEffects(state);
            expect(wood(state).subtypes).toEqual(["Forest"]);
            wood(state).counters = { flood: 1 };
            recomputeContinuousEffects(state);
            expect(wood(state).subtypes).toEqual(["Forest"]);
        });
    });
});
