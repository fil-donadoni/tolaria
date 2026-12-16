// The trigger-site "controls" count, the four clauses a first cut refused
// (issue #13045): a live supertype (CR 205.4a), every opponent at once
// (CR 102.2), a counter on the counted permanent (CR 122.1) and a second state
// joined by "and" (CR 402.1).
//
//  1. GOLDEN — the cards these clauses alone kept unread, compiled whole.
//  2. FORMS — the same clauses on the printed line of a card another line
//     still refuses: the condition the line lowers to.
//  3. REFUSALS — the neighbours that must stay unread.
//  4. ENGINE — each compiled line through the real trigger scan: the state is
//     false while a matching permanent is on the battlefield.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards/catalogue";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { collectStateTriggers, collectTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

/** "permanents" is every permanent type (CR 110.4). */
const PERMANENT_TYPES = [
    "Artifact",
    "Battle",
    "Creature",
    "Enchantment",
    "Land",
    "Planeswalker",
];

const KEZZERDRIX: OracleCard = {
    oracleId: "1523671c-0cf4-442c-a5f8-c74ae31016e6",
    name: "Kezzerdrix",
    manaCost: "{2}{B}{B}",
    typeLine: "Creature — Rabbit Beast",
    oracleText:
        "First strike\nAt the beginning of your upkeep, if your opponents control no creatures, this creature deals 4 damage to you.",
    power: "4",
    toughness: "4",
    layout: "normal",
};

const BARREN_GLORY: OracleCard = {
    oracleId: "e0523435-bf0b-4568-879c-cb5dce5e0bc1",
    name: "Barren Glory",
    manaCost: "{4}{W}{W}",
    typeLine: "Enchantment",
    oracleText:
        "At the beginning of your upkeep, if you control no permanents other than this enchantment and have no cards in hand, you win the game.",
    layout: "normal",
};

const THE_CHEESE_STANDS_ALONE: OracleCard = {
    oracleId: "f38b9fbc-1cb9-450a-93e8-a6b8139956ae",
    name: "The Cheese Stands Alone",
    manaCost: "{4}{W}{W}",
    typeLine: "Enchantment",
    oracleText:
        "When you control no permanents other than The Cheese Stands Alone and have no cards in hand, you win the game.",
    layout: "normal",
};

/** One printed line of a card whose OTHER line the compiler still refuses. */
function printedLine(name: string, oracleText: string): OracleCard {
    return oracleCard({ name, oracleText });
}

const RONOM_SERPENT = printedLine(
    "Ronom Serpent",
    "When you control no snow lands, sacrifice this creature."
);
const PENREGON_BESIEGED = printedLine(
    "Penregon Besieged",
    "When your opponents control no creatures, sacrifice this creature."
);
const PHYLACTERY_LICH = printedLine(
    "Phylactery Lich",
    "When you control no permanents with phylactery counters on them, sacrifice this creature."
);

function compiled(card: OracleCard): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    expect(outcome.state, card.name).toBe("ready");
    return outcome.definition as CardDefinition;
}

const BOTH_EMPTY = {
    kind: "all-of",
    conditions: [
        {
            kind: "controls",
            filter: { types: PERMANENT_TYPES, excludeSource: true },
            atMost: 0,
        },
        { kind: "hand-count", atMost: 0 },
    ],
};

const WIN = [{ op: "winGame", player: "controller" }];

describe("golden fixtures", () => {
    it("every opponent at once, behind an intervening if (CR 603.4, CR 102.2) — Kezzerdrix", () => {
        expect(sortKeys(compiled(KEZZERDRIX))).toEqual(
            sortKeys({
                name: "Kezzerdrix",
                types: ["Creature"],
                subtypes: ["Rabbit", "Beast"],
                manaCost: { X: 2, B: 2 },
                power: 4,
                toughness: 4,
                oracleText: KEZZERDRIX.oracleText,
                staticAbilities: ["first strike"],
                triggerDescriptors: [
                    {
                        id: "kezzerdrix-trigger",
                        oracleText: KEZZERDRIX.oracleText.split("\n")[1],
                        head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                        condition: {
                            kind: "controls",
                            player: "each-opponent",
                            filter: { types: ["Creature"] },
                            atMost: 0,
                        },
                        effects: [
                            {
                                op: "dealDamage",
                                amount: 4,
                                to: { player: "controller" },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("two joined states, behind an intervening if (CR 603.4, CR 402.1) — Barren Glory", () => {
        expect(sortKeys(compiled(BARREN_GLORY))).toEqual(
            sortKeys({
                name: "Barren Glory",
                types: ["Enchantment"],
                manaCost: { X: 4, W: 2 },
                oracleText: BARREN_GLORY.oracleText,
                triggerDescriptors: [
                    {
                        id: "barren-glory-trigger",
                        oracleText: BARREN_GLORY.oracleText,
                        head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                        condition: BOTH_EMPTY,
                        effects: WIN,
                    },
                ],
            })
        );
    });

    it("two joined states as the state itself (CR 603.8) — The Cheese Stands Alone", () => {
        expect(sortKeys(compiled(THE_CHEESE_STANDS_ALONE))).toEqual(
            sortKeys({
                name: "The Cheese Stands Alone",
                types: ["Enchantment"],
                manaCost: { X: 4, W: 2 },
                oracleText: THE_CHEESE_STANDS_ALONE.oracleText,
                triggerDescriptors: [
                    {
                        id: "the-cheese-stands-alone-trigger",
                        oracleText: THE_CHEESE_STANDS_ALONE.oracleText,
                        head: { kind: "state" },
                        condition: BOTH_EMPTY,
                        effects: WIN,
                    },
                ],
            })
        );
    });
});

describe("the clause on a line whose card is refused elsewhere", () => {
    it.each([
        [
            RONOM_SERPENT,
            { filter: { types: ["Land"], supertypes: ["Snow"] }, atMost: 0 },
        ],
        [
            PENREGON_BESIEGED,
            {
                player: "each-opponent",
                filter: { types: ["Creature"] },
                atMost: 0,
            },
        ],
        [
            PHYLACTERY_LICH,
            {
                filter: {
                    types: PERMANENT_TYPES,
                    hasCounter: { type: "phylactery" },
                },
                atMost: 0,
            },
        ],
    ])("$name", (card, expected) => {
        const [trigger] = compiled(card).triggerDescriptors!;
        expect(trigger!.head).toEqual({ kind: "state" });
        expect(trigger!.condition).toEqual({ kind: "controls", ...expected });
    });

    it.each([
        // Brotherhood Spy
        [
            "if you control a legendary Assassin",
            {
                filter: { subtypes: ["Assassin"], supertypes: ["Legendary"] },
                atLeast: 1,
            },
        ],
        // Chevill, Bane of Monsters
        [
            "if your opponents control no permanents with bounty counters on them",
            {
                player: "your-opponents",
                filter: {
                    types: PERMANENT_TYPES,
                    hasCounter: { type: "bounty" },
                },
                atMost: 0,
            },
        ],
        // Thopter Assembly
        [
            "if you control no Thopters other than {self}",
            {
                player: "you",
                filter: { subtypes: ["Thopter"], excludeSource: true },
                atMost: 0,
            },
        ],
    ])("%s", (span, expected) => {
        const read = conditionRule.run(
            span.replace("{self}", "this creature"),
            parseContext()
        );
        expect(read.ok && read.value).toEqual({
            kind: "controls",
            ...expected,
        });
    });

    it("if you control ten or more snow permanents — Marit Lage's Slumber", () => {
        const read = conditionRule.run(
            "if you control ten or more snow permanents",
            parseContext()
        );
        expect(read.ok && read.value).toEqual({
            kind: "controls-at-least",
            player: "you",
            filter: { types: PERMANENT_TYPES, supertypes: ["Snow"] },
            atLeast: 10,
        });
    });
});

describe("refused neighbours", () => {
    it.each([
        ["one opponent of several", "When an opponent controls no creatures"],
        [
            "a verb that does not agree",
            "When your opponents controls no creatures",
        ],
        [
            '"other" of every opponent: the source is none of theirs',
            "When your opponents control no other creatures",
        ],
        [
            "a counter of no named kind",
            "When you control no permanents with counters on them",
        ],
        [
            "the absence of a counter",
            "When you control no permanents with no counters on them",
        ],
        [
            "a determiner in the kind's place",
            "When you control no permanents with more counters on them",
        ],
        [
            "a number of counters of no named kind",
            "When you control no permanents with two counters on them",
        ],
        [
            "a counter clause in the singular",
            "When you control no permanents with a phylactery counter on it",
        ],
        [
            "a counter clause that is not a count's",
            "When you control no permanents without phylactery counters on them",
        ],
        [
            "a hand that is not empty",
            "When you control no permanents other than this creature and have one card in hand",
        ],
        [
            "another player's hand",
            "When your opponents control no creatures and have no cards in hand",
        ],
        [
            "a third state",
            "When you control no lands and have no cards in hand and have no cards in hand",
        ],
        [
            "the two states joined by or",
            "When you control no lands or have no cards in hand",
        ],
        [
            "a colour no line chooses, inside the pair",
            "When you control no permanents of the chosen color and have no cards in hand",
        ],
    ])("%s", (_what, head) => {
        expect(
            compileCard(
                oracleCard({ oracleText: `${head}, sacrifice this creature.` })
            ).state
        ).toBe("unparsed");
    });

    it('a bare "other" behind an intervening "if" stays ambiguous', () => {
        expect(
            conditionRule.run(
                "if you control no other creatures",
                parseContext()
            ).ok
        ).toBe(false);
    });
});

const id = (name: string) => getCardByName(name)!.id;
const BEARS = id("Grizzly Bears");
const FOREST = id("Forest");
const SNOW_FOREST = id("Snow-Covered Forest");

type Permanent = [string, Partial<CardInstanceState>?];

/** The compiled card on p1's side beside `mine`, `theirs` on p2's. */
function boardOf(
    definitionId: string,
    mine: readonly Permanent[],
    theirs: readonly Permanent[],
    hand: readonly string[]
): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(definitionId, { id: "source" }),
                    ...mine.map(([card, over], i) =>
                        makeInstance(card, { id: `mine${i}`, ...over })
                    ),
                ],
                hand: hand.map((card, i) =>
                    makeInstance(card, { id: `hand${i}` })
                ),
            }),
            makePlayer("p2", {
                battlefield: theirs.map(([card, over], i) =>
                    makeInstance(card, {
                        id: `theirs${i}`,
                        controllerId: "p2",
                        ownerId: "p2",
                        ...over,
                    })
                ),
            }),
        ],
    });
}

function withCompiled<T>(card: OracleCard, run: (defId: string) => T): T {
    const definition = {
        ...compiled(card),
        id: `compiled-13045-${card.name.toLowerCase().replace(/\W+/g, "-")}`,
        rarity: "common" as const,
    } as CardDefinition;
    return withTemporaryDefinition(definition, () => run(definition.id));
}

/** How many state triggers one scan of the board finds. */
function stateFires(
    card: OracleCard,
    mine: readonly Permanent[],
    theirs: readonly Permanent[] = [],
    hand: readonly string[] = []
): number {
    return withCompiled(
        card,
        (defId) =>
            collectStateTriggers(boardOf(defId, mine, theirs, hand)).length
    );
}

describe("the compiled state through the trigger scan (CR 603.8)", () => {
    it("no snow lands: a snow land holds it off, a nonsnow one does not (CR 205.4a)", () => {
        expect(stateFires(RONOM_SERPENT, [[SNOW_FOREST]])).toBe(0);
        expect(stateFires(RONOM_SERPENT, [[FOREST]])).toBe(1);
        expect(stateFires(RONOM_SERPENT, [], [[SNOW_FOREST]])).toBe(1);
    });

    it("no snow lands: the supertype read is the LIVE one, granted or removed", () => {
        const snow = [{ supertype: "Snow", sourceId: "x" }] as never;
        expect(
            stateFires(RONOM_SERPENT, [[FOREST, { grantedSupertypes: snow }]])
        ).toBe(0);
        expect(
            stateFires(RONOM_SERPENT, [
                [SNOW_FOREST, { removedSupertypes: snow }],
            ])
        ).toBe(1);
    });

    it("your opponents control no creatures: theirs hold it off, yours do not", () => {
        expect(stateFires(PENREGON_BESIEGED, [], [[BEARS]])).toBe(0);
        expect(stateFires(PENREGON_BESIEGED, [[BEARS]], [[FOREST]])).toBe(1);
    });

    it("your opponents control no creatures: ONE opponent with a creature is enough (CR 102.2)", () => {
        withCompiled(PENREGON_BESIEGED, (defId) => {
            const state = boardOf(defId, [], [], []);
            const third = makePlayer("p3", {
                battlefield: [
                    makeInstance(BEARS, {
                        id: "third",
                        controllerId: "p3",
                        ownerId: "p3",
                    }),
                ],
            });
            expect(collectStateTriggers(state)).toHaveLength(1);
            state.players.push(third);
            expect(collectStateTriggers(state)).toHaveLength(0);
        });
    });

    it("no permanents with phylactery counters: only that kind, on your side (CR 122.1)", () => {
        const marked = { counters: { phylactery: 1 } };
        expect(stateFires(PHYLACTERY_LICH, [[BEARS, marked]])).toBe(0);
        expect(
            stateFires(PHYLACTERY_LICH, [[BEARS, { counters: { charge: 1 } }]])
        ).toBe(1);
        expect(
            stateFires(PHYLACTERY_LICH, [
                [BEARS, { counters: { phylactery: 0 } }],
            ])
        ).toBe(1);
        expect(stateFires(PHYLACTERY_LICH, [], [[BEARS, marked]])).toBe(1);
    });

    it("both states, and each alone is not enough (CR 402.1)", () => {
        expect(stateFires(THE_CHEESE_STANDS_ALONE, [])).toBe(1);
        expect(stateFires(THE_CHEESE_STANDS_ALONE, [[FOREST]])).toBe(0);
        expect(stateFires(THE_CHEESE_STANDS_ALONE, [], [], [FOREST])).toBe(0);
        expect(stateFires(THE_CHEESE_STANDS_ALONE, [], [[FOREST]])).toBe(1);
    });

    it("the pair's ability resolves into the win", () => {
        withCompiled(THE_CHEESE_STANDS_ALONE, (defId) => {
            const state = boardOf(defId, [], [], []);
            state.stack.push(...collectStateTriggers(state));
            resolveTopOfStack(state);
            expect(state.gameOver?.winnerId).toBe("p1");
        });
    });
});

describe("the intervening if, at the trigger and again at resolution (CR 603.4)", () => {
    const UPKEEP = {
        type: "PHASE_BEGIN",
        phase: "UPKEEP",
        activePlayerId: "p1",
    } as never;

    it("Barren Glory: a card drawn in response stops the win", () => {
        withCompiled(BARREN_GLORY, (defId) => {
            const won = boardOf(defId, [], [], []);
            won.stack.push(...collectTriggers(won, [UPKEEP]));
            expect(won.stack).toHaveLength(1);
            const stopped = structuredClone(won);
            resolveTopOfStack(won);
            expect(won.gameOver?.winnerId).toBe("p1");
            stopped.players[0].hand.push(makeInstance(FOREST, { id: "drawn" }));
            resolveTopOfStack(stopped);
            expect(stopped.gameOver).toBeUndefined();
        });
    });

    it("Kezzerdrix: an opponent's creature spares its controller", () => {
        withCompiled(KEZZERDRIX, (defId) => {
            expect(
                collectTriggers(boardOf(defId, [[BEARS]], [], []), [UPKEEP])
            ).toHaveLength(1);
            expect(
                collectTriggers(boardOf(defId, [], [[BEARS]], []), [UPKEEP])
            ).toHaveLength(0);
        });
    });
});
