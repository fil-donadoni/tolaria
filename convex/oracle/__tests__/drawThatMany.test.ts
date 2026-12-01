// "Draw that many cards" — the count-noun twin of "that much" (issue #11412,
// CR 120.3 / 121.1 / 510.1).
//
//  1. GOLDENS — every accepted form is a real corpus card, compiled whole and
//     compared with `sortKeys` equality: the self combat-damage head (Fear of
//     Failed Tests), the self "is dealt damage" head (Illusory Ambusher), the
//     "you may" form behind "a creature you control deals combat damage"
//     (Starwinder), and the "then discard a card" sequence (April). The
//     "you may" form under the self head, Cold-Eyed Selkie, is a
//     `GOLDEN_FIXTURES` row (`goldenFixtures.test.ts` compares it whole): under
//     the `mayPay` gate the canned smoke scenario reads `$event.amount` as a
//     runtime snapshot, so the fixture is what lets the form reach `ready`.
//  2. REFUSALS — "that many" behind a head that carries no amount: the
//     lowering site binds nothing, so the line stays `unparsed` rather than
//     drawing 0.
//  3. ENGINE PATH — the counters-put head names `COUNTER_ADDED.added` (CR
//     122.6): Terrasymbiosis compiled, resolved onto the engine trigger and
//     fired by the real counter mutator draws the counters that placement put
//     on. Its golden is a `GOLDEN_FIXTURES` row (the `mayPay` gate again).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import { getEventFieldRow } from "../../cards/eventFields";
import type { CardInstanceState, GameState } from "../../gre/state";
import {
    addCounterToCard,
    processPendingActionTriggers,
    resolveTopOfStack,
} from "../../gre/state";
import { applyMayPaySubmit } from "../../gre/pendingChoiceSubmit";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

function definitionOf(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const refused = (card: ReturnType<typeof oracleCard>) =>
    compileCard(card).state === "unparsed";

const DRAW_EVENT_AMOUNT = {
    op: "draw",
    player: "controller",
    count: { ref: "$event.amount" },
};

describe("draw that many cards — goldens (issue #11412)", () => {
    it("Fear of Failed Tests: behind the self combat-damage head, 'that many' is the damage dealt", () => {
        const oracleText =
            "Whenever this creature deals combat damage to a player, draw that many cards.";
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "Fear of Failed Tests",
                        manaCost: "{4}{U}",
                        typeLine: "Enchantment Creature — Nightmare",
                        oracleText,
                        power: "2",
                        toughness: "7",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Fear of Failed Tests",
                types: ["Enchantment", "Creature"],
                subtypes: ["Nightmare"],
                manaCost: { X: 4, U: 1 },
                power: 2,
                toughness: 7,
                oracleText,
                compiledTriggeredAbilities: [
                    {
                        id: "fear-of-failed-tests-trigger",
                        oracleText,
                        head: { kind: "combat-damage-to-player" },
                        effects: [DRAW_EVENT_AMOUNT],
                    },
                ],
            })
        );
    });

    it("Illusory Ambusher: behind 'is dealt damage', 'that many' is the damage taken", () => {
        const trigger =
            "Whenever this creature is dealt damage, draw that many cards.";
        const oracleText = `Flash (You may cast this spell any time you could cast an instant.)\n${trigger}`;
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "Illusory Ambusher",
                        manaCost: "{4}{U}",
                        typeLine: "Creature — Cat Illusion",
                        oracleText,
                        power: "4",
                        toughness: "1",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Illusory Ambusher",
                types: ["Creature"],
                subtypes: ["Cat", "Illusion"],
                manaCost: { X: 4, U: 1 },
                power: 4,
                toughness: 1,
                oracleText,
                staticAbilities: ["flash"],
                compiledTriggeredAbilities: [
                    {
                        id: "illusory-ambusher-trigger",
                        oracleText: trigger,
                        head: { kind: "damage-taken", scope: "self" },
                        effects: [DRAW_EVENT_AMOUNT],
                    },
                ],
            })
        );
    });

    it("Starwinder: 'you may draw that many cards' gates the draw behind a may, each creature's damage its own amount", () => {
        const trigger =
            "Whenever a creature you control deals combat damage to a player, you may draw that many cards.";
        const oracleText = `${trigger}\nWarp {2}{U}{U} (You may cast this card from your hand for its warp cost. Exile this creature at the beginning of the next end step, then you may cast it from exile on a later turn.)`;
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "Starwinder",
                        manaCost: "{5}{U}{U}",
                        typeLine: "Creature — Leviathan",
                        oracleText,
                        power: "7",
                        toughness: "7",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Starwinder",
                types: ["Creature"],
                subtypes: ["Leviathan"],
                manaCost: { X: 5, U: 2 },
                power: 7,
                toughness: 7,
                oracleText,
                staticAbilities: ["warp"],
                warp: {
                    id: "warp",
                    description: "Warp {2}{U}{U}",
                    mana: { X: 2, U: 2 },
                },
                compiledTriggeredAbilities: [
                    {
                        id: "starwinder-trigger",
                        oracleText: trigger,
                        head: {
                            kind: "damage-dealt",
                            source: "yours",
                            sourceFilter: { types: ["Creature"] },
                            recipient: "player",
                            combat: true,
                        },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                prompt: "Draw that many cards?",
                                bind: "$may1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$may1" },
                                then: [DRAW_EVENT_AMOUNT],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("April, Reporter of the Weird: 'draw that many cards, then discard a card' reads the amount in the sequence's first half", () => {
        const oracleText =
            "Whenever April deals combat damage to a player, draw that many cards, then discard a card.";
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "April, Reporter of the Weird",
                        manaCost: "{2}{U}",
                        typeLine: "Legendary Creature — Human Detective",
                        oracleText,
                        power: "2",
                        toughness: "2",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "April, Reporter of the Weird",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Human", "Detective"],
                manaCost: { X: 2, U: 1 },
                power: 2,
                toughness: 2,
                oracleText,
                compiledTriggeredAbilities: [
                    {
                        id: "april-reporter-of-the-weird-trigger",
                        oracleText,
                        head: { kind: "combat-damage-to-player" },
                        effects: [
                            DRAW_EVENT_AMOUNT,
                            {
                                op: "choice",
                                kind: "choose-hand-card",
                                player: "controller",
                                zone: "hand",
                                count: 1,
                                prompt: "Discard a card.",
                                bind: "$discard1",
                            },
                            {
                                op: "discard",
                                player: "controller",
                                cards: { ref: "$discard1" },
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("draw that many cards — refusals (issue #11412)", () => {
    it("refuses 'that many' behind a head that carries no amount", () => {
        expect(
            refused(
                oracleCard({
                    name: "Amountless Attacker",
                    oracleText:
                        "Whenever this creature attacks, draw that many cards.",
                })
            )
        ).toBe(true);
    });
});

describe("draw that many cards — the counters-put head (CR 122.6, CR 603.2h)", () => {
    const TERRASYMBIOSIS = GOLDEN_FIXTURES.find(
        (row) => row.card.name === "Terrasymbiosis"
    )!;
    const SOURCE_ID = "test-counters-put-draw-that-many";
    const compiled = compileCard(TERRASYMBIOSIS.card);
    if (compiled.state !== "ready")
        throw new Error(`Terrasymbiosis compiled ${compiled.state}`);
    registerTokenDefinition({
        id: SOURCE_ID,
        name: SOURCE_ID,
        rarity: "common",
        manaCost: { X: 2, G: 1 },
        types: ["Enchantment"],
        triggeredAbilities: (
            compiled.definition.compiledTriggeredAbilities ?? []
        ).map(resolveCompiledTrigger),
    });
    const CREATURE_ID = "test-counters-put-vanilla-creature";
    registerTokenDefinition({
        id: CREATURE_ID,
        name: CREATURE_ID,
        rarity: "common",
        manaCost: { X: 1, G: 1 },
        types: ["Creature"],
        subtypes: ["Bear"],
        power: 2,
        toughness: 2,
    });

    function setup(): { state: GameState; bear: CardInstanceState } {
        const library = Array.from({ length: 6 }, (_, i) =>
            makeInstance(SOURCE_ID, {
                id: `lib-${i}`,
                controllerId: "p1",
                ownerId: "p1",
                zone: "library",
            })
        );
        const bear = makeInstance(CREATURE_ID, {
            id: "bear",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library,
                    battlefield: [
                        makeInstance(SOURCE_ID, {
                            id: "terrasymbiosis",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                        bear,
                    ],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        return { state, bear };
    }

    function putAndResolve(
        state: GameState,
        bear: CardInstanceState,
        count: number
    ): void {
        addCounterToCard(state, bear, "+1/+1", count, "p1");
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
    }

    it("Terrasymbiosis: three counters put on one creature draw three cards", () => {
        const { state, bear } = setup();
        putAndResolve(state, bear, 3);
        expect(state.players[0].hand).toHaveLength(3);
    });

    it("Terrasymbiosis: once the draw is taken, a second placement that turn does not trigger", () => {
        const { state, bear } = setup();
        putAndResolve(state, bear, 2);
        addCounterToCard(state, bear, "+1/+1", 1, "p1");
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(2);
    });

    it("the `COUNTER_ADDED.added` field is a censused number", () => {
        const row = getEventFieldRow("COUNTER_ADDED", "added");
        expect(row?.family).toBe("number");
    });
});
