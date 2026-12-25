// Sentences whose effect is avoided, counted or repeated (issue #14046):
//   "Each opponent loses 4 life unless that player sacrifices a nonland
//    permanent of their choice or discards a card." (Rottenmouth Viper)
//   "Each opponent discards two cards unless they discard a nonland card." and
//   "Draw an additional card for each opponent who has one or fewer cards in
//    hand." (Bandit's Talent)
//   "Then discard a card unless there are seven or more cards in your
//    graveyard." (Shoreline Looter)
//   "Then for each blight counter on it, …" (Rottenmouth Viper)
//
//  1. READING — each form, as what it lowers to.
//  2. REFUSALS — the neighbours the rules do not read.
//  3. ENGINE — the compiled text on a board.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveTriggerOrder,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards/index";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import { finalizeTargetSelection } from "../../game";
import { applyMayPaySubmit } from "../../gre/pendingChoiceSubmit";
import {
    getPlayer,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type GameState,
} from "../../gre/state";
import { compileCard } from "../compile";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const sorcery = (...lines: string[]): OracleCard =>
    oracleCard({
        oracleId: "test-sorcery",
        name: "Test Sorcery",
        manaCost: "{2}{B}",
        typeLine: "Sorcery",
        oracleText: lines.join("\n"),
        power: undefined,
        toughness: undefined,
    });

const creature = (...lines: string[]): OracleCard =>
    oracleCard({
        oracleId: "test-creature",
        name: "Test Creature",
        manaCost: "{2}{B}",
        typeLine: "Creature — Snake",
        oracleText: lines.join("\n"),
        power: "2",
        toughness: "2",
    });

function compiled(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`${card.oracleText}: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

const spellOps = (text: string) => compiled(sorcery(text)).effects;
const triggerOps = (text: string) =>
    compiled(creature(text)).triggerDescriptors?.[0]?.effects;

/** "they may <cost>; if they don't, <ops>" as the script writes it. */
const unlessPaid = (
    player: unknown,
    cost: unknown,
    bind: string,
    then: unknown
) => [
    expect.objectContaining({ op: "mayPay", player, cost, bind }),
    { op: "if", predicate: { not: { binding: bind } }, then },
];

const DISCARD_ONE = (filter: object) => ({
    hand: { action: "discard", requirements: [{ filter, count: 1 }] },
});
const SACRIFICE_ONE = (filter: object) => ({
    permanent: {
        action: "sacrifice",
        filter: expect.objectContaining(filter),
        count: 1,
    },
});

describe('"<effect> unless they <payment>" (CR 118.12a)', () => {
    it("offers two payments in printed order, the second only once the first is declined", () => {
        expect(
            spellOps(
                "Each opponent loses 4 life unless that player sacrifices a nonland permanent of their choice or discards a card."
            )
        ).toEqual(
            unlessPaid(
                "opponent",
                SACRIFICE_ONE({ excludeTypes: ["Land"] }),
                "$may1",
                unlessPaid("opponent", DISCARD_ONE({}), "$may2", [
                    { op: "loseLife", player: "opponent", amount: 4 },
                ])
            )
        );
    });

    it("the payer is the announced target, whichever pronoun names them", () => {
        const they = spellOps(
            "Target opponent loses 3 life unless they discard a card."
        );
        const thatPlayer = spellOps(
            "Target opponent loses 3 life unless that player discards a card."
        );
        expect(they).toEqual(
            unlessPaid({ target: 0 }, DISCARD_ONE({}), "$may1", [
                { op: "loseLife", player: { target: 0 }, amount: 3 },
            ])
        );
        expect(thatPlayer).toEqual(they);
    });

    it('under "each player" each of them is offered their own payment', () => {
        expect(
            spellOps(
                "Each player loses 2 life unless they sacrifice a creature of their choice."
            )
        ).toEqual([
            {
                op: "forEach",
                select: { set: "players" },
                effects: unlessPaid(
                    { ref: "$each" },
                    SACRIFICE_ONE({ types: ["Creature"] }),
                    "$may1",
                    [{ op: "loseLife", player: { ref: "$each" }, amount: 2 }]
                ),
            },
        ]);
    });

    it("the payer of a damage sentence is the player dealt the damage", () => {
        expect(
            triggerOps(
                "When this creature enters, it deals 5 damage to target opponent unless that player sacrifices a creature of their choice."
            )
        ).toEqual(
            unlessPaid(
                { target: 0 },
                SACRIFICE_ONE({ types: ["Creature"] }),
                "$may1",
                [
                    {
                        op: "dealDamage",
                        amount: 5,
                        to: { player: { target: 0 } },
                    },
                ]
            )
        );
    });

    it.each([
        ["a nonland card", { excludeType: "Land" }],
        ["an artifact card", { type: "Artifact" }],
        ["a basic land card", { type: "Land", supertype: "Basic" }],
        ["an instant or sorcery card", { type: ["Instant", "Sorcery"] }],
    ])("the discarded card may be %s", (object, filter) => {
        expect(
            spellOps(
                `Each opponent discards two cards unless they discard ${object}.`
            )?.[0]
        ).toMatchObject({ cost: DISCARD_ONE(filter) });
    });

    it("the prompt names the payment and the effect it avoids", () => {
        expect(
            triggerOps(
                "When this creature enters, it deals 5 damage to target opponent unless that player sacrifices a creature of their choice."
            )?.[0]
        ).toMatchObject({
            prompt: 'Sacrifice a creature to avoid "it deals 5 damage to target opponent"?',
        });
    });
});

describe('"<effect> unless <condition>" (CR 608.2c)', () => {
    it("happens while the graveyard is below the count", () => {
        expect(
            spellOps(
                "You lose 2 life unless there are seven or more cards in your graveyard."
            )
        ).toEqual([
            {
                op: "if",
                predicate: {
                    left: {
                        count: { zone: "graveyard", controller: "controller" },
                    },
                    op: "lt",
                    right: 7,
                },
                then: [{ op: "loseLife", player: "controller", amount: 2 }],
            },
        ]);
    });

    it("happens while you control none", () => {
        expect(
            spellOps("You lose 2 life unless you control a Lizard.")
        ).toEqual([
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { subtype: "Lizard" },
                        },
                    },
                    op: "lt",
                    right: 1,
                },
                then: [{ op: "loseLife", player: "controller", amount: 2 }],
            },
        ]);
    });
});

const CREATURES = (controller: string) => ({
    count: {
        zone: "battlefield",
        controller,
        filter: { type: "Creature" },
    },
});
const HAND = (controller: string) => ({ count: { zone: "hand", controller } });

describe('"<effect> for each opponent who <state>" (CR 102.2)', () => {
    it.each([
        [
            "has one or fewer cards in hand",
            { left: HAND("opponent"), op: "le", right: 1 },
        ],
        [
            "has no cards in hand",
            { left: HAND("opponent"), op: "le", right: 0 },
        ],
        [
            "has more cards in hand than you",
            { left: HAND("opponent"), op: "gt", right: HAND("controller") },
        ],
        [
            "controls fewer creatures than you",
            {
                left: CREATURES("opponent"),
                op: "lt",
                right: CREATURES("controller"),
            },
        ],
        [
            "lost life this turn",
            {
                left: { lifeLostThisTurn: { of: "opponent" } },
                op: "ge",
                right: 1,
            },
        ],
    ])("%s", (state, predicate) => {
        expect(spellOps(`Draw a card for each opponent who ${state}.`)).toEqual(
            [
                {
                    op: "if",
                    predicate,
                    then: [{ op: "draw", player: "controller", count: 1 }],
                },
            ]
        );
    });

    it("an additional card is one card, in your own draw step only (CR 504.1)", () => {
        const draw =
            "draw an additional card for each opponent who has one or fewer cards in hand.";
        expect(
            triggerOps(`At the beginning of your draw step, ${draw}`)
        ).toMatchObject([
            {
                op: "if",
                then: [{ op: "draw", player: "controller", count: 1 }],
            },
        ]);
        expect(
            compileCard(creature(`At the beginning of your upkeep, ${draw}`))
                .state
        ).toBe("unparsed");
    });
});

describe('"for each <kind> counter on it, <effect>" (CR 122.1)', () => {
    it("repeats the effect once per counter on the source", () => {
        expect(
            triggerOps(
                "Whenever this creature attacks, put a blight counter on it. Then for each blight counter on it, each opponent loses 4 life."
            )
        ).toEqual([
            {
                op: "counters",
                action: "add",
                counter: "blight",
                target: { ref: "$source" },
                count: 1,
            },
            {
                op: "forEach",
                select: {
                    set: "times",
                    count: {
                        counters: { of: { ref: "$source" }, type: "blight" },
                    },
                },
                effects: [{ op: "loseLife", player: "opponent", amount: 4 }],
            },
        ]);
    });
});

describe("refusals", () => {
    it.each([
        [
            "the controller is no other player",
            "You lose 2 life unless they discard a card.",
        ],
        [
            "an effect that acts on two players",
            "Each opponent loses 2 life and you draw a card unless they discard a card.",
        ],
        [
            "a verb that disagrees with its subject",
            "Each opponent loses 3 life unless that player sacrifice a creature.",
        ],
        [
            "another object, relative to one nobody named",
            "Each opponent loses 3 life unless they sacrifice another creature.",
        ],
        [
            "two cards for one payment",
            "Each opponent loses 6 life unless they discard two cards.",
        ],
        [
            "a card of a subtype",
            "Each opponent loses 6 life unless they discard a Pirate card.",
        ],
        [
            "a condition no gate reads",
            "You lose 2 life unless you attacked this turn.",
        ],
        [
            "a state of an opponent no gate reads",
            "Draw a card for each opponent who has the initiative.",
        ],
    ])("%s", (_name, text) => {
        expect(compileCard(sorcery(text)).state).toBe("unparsed");
    });

    it.each([
        [
            "counters of a kind the sentence before did not put there",
            "Whenever this creature attacks, put a charge counter on it. Then for each blight counter on it, each opponent loses 4 life.",
        ],
        [
            '"it" once another object is nearer',
            "Whenever this creature attacks, put a blight counter on target creature. Then for each blight counter on it, each opponent loses 4 life.",
        ],
        [
            "a target announced once per counter (CR 603.3d)",
            "When this creature enters, for each isolation counter on it, tap target creature.",
        ],
    ])("%s", (_name, text) => {
        expect(compileCard(creature(text)).state).toBe("unparsed");
    });
});

// ── 3. ENGINE ──────────────────────────────────────────────────────────────

const BEARS = getCardByName("Grizzly Bears").id;
const SWAMP = getCardByName("Swamp").id;

interface Seat {
    readonly hand?: readonly string[];
    readonly battlefield?: readonly string[];
    readonly graveyard?: number;
}

function run<T>(
    card: OracleCard,
    seats: { p1?: Seat; p2?: Seat },
    fn: (state: GameState) => T
): T {
    const definition = expandDefinition({
        ...compiled(card),
        id: `test:${card.name}`,
        rarity: "common",
    });
    const seat = (id: "p1" | "p2", { hand, battlefield, graveyard }: Seat) => {
        const own = { controllerId: id, ownerId: id };
        return makePlayer(id, {
            hand: (hand ?? []).map((def, i) =>
                makeInstance(def, { id: `${id}-h${i}`, ...own, zone: "hand" })
            ),
            battlefield: (battlefield ?? []).map((def, i) =>
                makeInstance(def, { id: `${id}-b${i}`, ...own })
            ),
            graveyard: Array.from({ length: graveyard ?? 0 }, (_, i) =>
                makeInstance(BEARS, {
                    id: `${id}-g${i}`,
                    ...own,
                    zone: "graveyard",
                })
            ),
            library: Array.from({ length: 5 }, (_, i) =>
                makeInstance(BEARS, {
                    id: `${id}-l${i}`,
                    ...own,
                    zone: "library",
                })
            ),
        });
    };
    return withTemporaryDefinition(definition, () => {
        const state = makeState({
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [seat("p1", seats.p1 ?? {}), seat("p2", seats.p2 ?? {})],
        });
        pushSpell(state, definition.id, "p1");
        settle(state);
        return fn(state);
    });
}

/** Resolves the stack until somebody has to choose. */
function settle(state: GameState): void {
    for (let guard = 0; guard < 16; guard++) {
        processPendingActionTriggers(state);
        resolveTriggerOrder(state);
        if ((state.pendingChoices ?? []).length > 0) return;
        if (state.stack.length === 0) return;
        resolveTopOfStack(state);
    }
}

function answer(
    state: GameState,
    playerId: string,
    pay: { sacrificeIds?: string[]; discardIds?: string[] } | null
): void {
    applyMayPaySubmit(state, { playerId, accept: pay !== null, ...pay });
    settle(state);
}

const lost = (state: GameState, id: string) => 20 - getPlayer(state, id).life;
const asked = (state: GameState) => state.pendingChoices?.[0]?.playerId;

describe("the avoided effect on a board (CR 118.12a)", () => {
    const PUNISH = sorcery(
        "Each opponent loses 4 life unless that player sacrifices a nonland permanent of their choice or discards a card."
    );

    it("declining both payments takes the effect", () => {
        run(PUNISH, { p2: { hand: [BEARS], battlefield: [BEARS] } }, (s) => {
            expect(asked(s)).toBe("p2");
            answer(s, "p2", null);
            answer(s, "p2", null);
            expect(lost(s, "p2")).toBe(4);
        });
    });

    it("the first payment ends the clause, with no second offer", () => {
        run(PUNISH, { p2: { hand: [BEARS], battlefield: [BEARS] } }, (s) => {
            answer(s, "p2", { sacrificeIds: ["p2-b0"] });
            expect(s.pendingChoices ?? []).toHaveLength(0);
            expect(lost(s, "p2")).toBe(0);
            expect(getPlayer(s, "p2").hand).toHaveLength(1);
        });
    });

    it("a payment they can't make is not offered", () => {
        run(PUNISH, { p2: { battlefield: [SWAMP] } }, (s) => {
            expect(s.pendingChoices ?? []).toHaveLength(0);
            expect(lost(s, "p2")).toBe(4);
        });
    });

    it("a nonland card saves the second discard; a land does not pay", () => {
        const text = sorcery(
            "Each opponent discards two cards unless they discard a nonland card."
        );
        run(text, { p2: { hand: [SWAMP, BEARS, BEARS] } }, (s) => {
            expect(() =>
                applyMayPaySubmit(s, {
                    playerId: "p2",
                    accept: true,
                    discardIds: ["p2-h0"],
                })
            ).toThrow(/Illegal discard/);
            answer(s, "p2", { discardIds: ["p2-h1"] });
            expect(getPlayer(s, "p2").hand).toHaveLength(2);
        });
        run(text, { p2: { hand: [SWAMP, SWAMP, SWAMP] } }, (s) => {
            submitChoice(s, ["p2-h0", "p2-h1"]);
            settle(s);
            expect(getPlayer(s, "p2").hand).toHaveLength(1);
        });
    });

    it("each player answers for themselves", () => {
        const text = sorcery(
            "Each player loses 2 life unless they sacrifice a creature of their choice."
        );
        run(
            text,
            { p1: { battlefield: [BEARS] }, p2: { battlefield: [BEARS] } },
            (s) => {
                expect(asked(s)).toBe("p1");
                answer(s, "p1", { sacrificeIds: ["p1-b0"] });
                expect(asked(s)).toBe("p2");
                answer(s, "p2", null);
                expect([lost(s, "p1"), lost(s, "p2")]).toEqual([0, 2]);
            }
        );
    });
});

describe("the payer named by the trigger's event (CR 118.12a)", () => {
    it("the player who cast the spell pays, or loses the life", () => {
        const definition = expandDefinition({
            ...compiled(
                creature(
                    "Whenever an opponent casts a spell, that player loses 5 life unless they discard a card."
                )
            ),
            id: "test:quandary",
            rarity: "common",
        });
        const own = {
            controllerId: "p2",
            ownerId: "p2",
            zone: "hand" as const,
        };
        withTemporaryDefinition(definition, () => {
            const state = makeState({
                activePlayerId: "p2",
                priorityPlayerId: "p2",
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(definition.id, {
                                id: "quandary",
                                controllerId: "p1",
                                ownerId: "p1",
                            }),
                        ],
                    }),
                    makePlayer("p2", {
                        hand: [
                            makeInstance(BEARS, { id: "cast", ...own }),
                            makeInstance(BEARS, { id: "kept", ...own }),
                        ],
                        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 2, C: 0 },
                    }),
                ],
            });
            finalizeTargetSelection(
                state,
                {
                    playerId: "p2",
                    cardInstanceId: "cast",
                    targetType: "any",
                    count: 0,
                    selected: [],
                },
                "p2"
            );
            settle(state);
            expect(asked(state)).toBe("p2");
            answer(state, "p2", null);
            expect([lost(state, "p1"), lost(state, "p2")]).toEqual([0, 5]);
        });
    });
});

describe("the gated effects on a board (CR 608.2h)", () => {
    it.each([
        [6, 2],
        [7, 0],
    ])("with %i cards in the graveyard the loss is %i", (graveyard, loss) => {
        run(
            sorcery(
                "You lose 2 life unless there are seven or more cards in your graveyard."
            ),
            { p1: { graveyard } },
            (s) => expect(lost(s, "p1")).toBe(loss)
        );
    });

    it.each([
        [0, 1],
        [1, 1],
        [2, 0],
    ])("an opponent with %i cards in hand draws you %i", (held, drawn) => {
        run(
            sorcery(
                "Draw a card for each opponent who has one or fewer cards in hand."
            ),
            { p2: { hand: Array.from({ length: held }, () => BEARS) } },
            (s) => expect(getPlayer(s, "p1").hand).toHaveLength(drawn)
        );
    });
});

describe("the repeated effect on a board (CR 122.1, CR 608.2h)", () => {
    const VIPER = creature(
        "This creature enters with two +1/+1 counters on it.",
        "When this creature enters, put a +1/+1 counter on it. Then for each +1/+1 counter on it, each opponent loses 1 life unless that player discards a card."
    );

    it("counts the counter just put there, and asks once per repetition", () => {
        run(VIPER, { p2: { hand: [BEARS, BEARS, BEARS] } }, (s) => {
            answer(s, "p2", { discardIds: ["p2-h0"] });
            answer(s, "p2", null);
            answer(s, "p2", { discardIds: ["p2-h1"] });
            expect(s.pendingChoices ?? []).toHaveLength(0);
            expect(lost(s, "p2")).toBe(1);
            expect(getPlayer(s, "p2").hand).toHaveLength(1);
        });
    });

    it("reads the last known counters of a source that has left (CR 608.2h)", () => {
        const definition = expandDefinition({
            ...compiled(VIPER),
            id: "test:viper",
            rarity: "common",
        });
        withTemporaryDefinition(definition, () => {
            const state = makeState({
                activePlayerId: "p1",
                priorityPlayerId: "p1",
                players: [makePlayer("p1"), makePlayer("p2")],
            });
            const spell = pushSpell(state, definition.id, "p1");
            resolveTopOfStack(state);
            processPendingActionTriggers(state);
            resolveTriggerOrder(state);
            removePermanentTo(state, spell.id, "graveyard");
            settle(state);
            expect(lost(state, "p2")).toBe(2);
        });
    });
});
