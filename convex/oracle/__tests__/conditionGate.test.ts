// The condition of a later sentence (issue #14364), printed in front of its
// instruction or behind it:
//   "Then if it has two or more velocity counters on it, …" (Daredevil Dragster)
//   "Then destroy all other creatures if its power is exactly 20." (Amalia)
//   "Then if you have more life than an opponent, draw a card." (Survival Cache)
//
//  1. READING — each condition, as the predicate it lowers to.
//  2. POSITIONS — one reader behind the spell, trigger and activated slots.
//  3. REFUSALS — the neighbours the rule does not read.
//  4. ENGINE — the compiled text on a board, last known information included.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import { getCardByName } from "../../cards/index";
import type { ExpandedCardDefinition, GameEvent } from "../../cards/types";
import {
    getPlayer,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type PlayerState,
} from "../../gre/state";
import { checkGameOverSBA } from "../../gre/sba";
import { buildTriggerItem } from "../../gre/triggers";
import { compileCard } from "../compile";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const sorcery = (text: string): OracleCard =>
    oracleCard({
        oracleId: "test-sorcery",
        name: "Test Sorcery",
        manaCost: "{2}{G}",
        typeLine: "Sorcery",
        oracleText: text,
        power: undefined,
        toughness: undefined,
    });

const creature = (text: string): OracleCard =>
    oracleCard({
        oracleId: "test-creature",
        name: "Test Creature",
        manaCost: "{2}{G}",
        typeLine: "Creature — Rabbit",
        oracleText: text,
        power: "2",
        toughness: "2",
    });

function compiled(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`${card.oracleText}: ${JSON.stringify(outcome.gaps)}`);
    // The script is one the engine accepts, whatever else holds the card.
    expect(
        outcome.state === "quarantine"
            ? outcome.reasons.filter((r) => r.kind === "validate-effect-script")
            : []
    ).toEqual([]);
    return outcome.definition;
}

const spellOps = (text: string) => compiled(sorcery(text)).effects;
const triggerOps = (text: string) =>
    compiled(creature(text)).triggerDescriptors?.[0]?.effects;
const abilityOps = (text: string) =>
    compiled(creature(text)).activatedAbilities?.[0]?.effects;

const DRAW = { op: "draw", player: "controller", count: 1 };
const SOURCE = { ref: "$source" };
const when = (predicate: object, then: object[] = [DRAW]) => ({
    op: "if",
    predicate,
    then,
});
const zone = (name: string, controller: string, filter?: object) => ({
    count: {
        zone: name,
        controller,
        ...(filter === undefined ? {} : { filter }),
    },
});
const life = (of: string) => ({ lifeTotal: { of } });

/** The gate behind "At the beginning of your upkeep, you gain 1 life. Then if
 *  <condition>, draw a card." */
const leading = (condition: string) =>
    triggerOps(
        `At the beginning of your upkeep, you gain 1 life. Then if ${condition}, draw a card.`
    )?.[1];
const trailing = (condition: string) =>
    triggerOps(
        `At the beginning of your upkeep, you gain 1 life. Then draw a card if ${condition}.`
    )?.[1];

describe("reading — the state a later sentence asks about (CR 608.2c)", () => {
    const PLAYER_STATES: readonly [string, object][] = [
        [
            "you have 10 or less life",
            { left: life("controller"), op: "le", right: 10 },
        ],
        [
            "your life total is 0 or less",
            { left: life("controller"), op: "lt", right: 1 },
        ],
        [
            "you have more life than an opponent",
            { left: life("controller"), op: "gt", right: life("opponent") },
        ],
        [
            "an opponent has more life than you",
            { left: life("opponent"), op: "gt", right: life("controller") },
        ],
        [
            "you have nine or more cards in hand",
            { left: zone("hand", "controller"), op: "ge", right: 9 },
        ],
        [
            "you have no cards in hand",
            { left: zone("hand", "controller"), op: "lt", right: 1 },
        ],
        [
            "an opponent has more cards in hand than you",
            {
                left: zone("hand", "opponent"),
                op: "gt",
                right: zone("hand", "controller"),
            },
        ],
        [
            "an opponent controls more creatures than you",
            {
                left: zone("battlefield", "opponent", { type: ["Creature"] }),
                op: "gt",
                right: zone("battlefield", "controller", {
                    type: ["Creature"],
                }),
            },
        ],
        [
            "your library has no cards in it",
            { left: zone("library", "controller"), op: "lt", right: 1 },
        ],
        [
            "there are twenty or more cards in your graveyard",
            { left: zone("graveyard", "controller"), op: "ge", right: 20 },
        ],
        [
            "you control a creature with power 4 or greater",
            {
                left: zone("battlefield", "controller", {
                    type: ["Creature"],
                    powerAtLeast: 4,
                }),
                op: "ge",
                right: 1,
            },
        ],
        [
            "you control three or more artifacts",
            {
                left: zone("battlefield", "controller", {
                    type: ["Artifact"],
                }),
                op: "ge",
                right: 3,
            },
        ],
    ];

    it.each(PLAYER_STATES)("%s — in front and behind", (text, predicate) => {
        expect(leading(text)).toEqual(when(predicate));
        expect(trailing(text)).toEqual(when(predicate));
    });

    const SOURCE_STATES: readonly [string, object][] = [
        [
            "this creature has two or more oil counters on it",
            {
                left: { counters: { of: SOURCE, type: "oil" } },
                op: "ge",
                right: 2,
            },
        ],
        [
            "this creature has no oil counters on it",
            {
                left: { counters: { of: SOURCE, type: "oil" } },
                op: "lt",
                right: 1,
            },
        ],
        [
            "there are three or more +1/+1 counters on this creature",
            {
                left: { counters: { of: SOURCE, type: "+1/+1" } },
                op: "ge",
                right: 3,
            },
        ],
        [
            "this creature has power 7 or greater",
            {
                objectMatchesFilter: SOURCE,
                filter: { powerAtLeast: 7 },
                lastKnown: true,
            },
        ],
        [
            "this creature's power is exactly 20",
            {
                objectMatchesFilter: SOURCE,
                filter: { powerAtLeast: 20, powerAtMost: 20 },
                lastKnown: true,
            },
        ],
    ];

    it.each(SOURCE_STATES)("%s — in front and behind", (text, predicate) => {
        expect(leading(text)).toEqual(when(predicate));
        expect(trailing(text)).toEqual(when(predicate));
    });

    it('reads "it" as the source the sentence before acted on', () => {
        expect(
            triggerOps(
                "At the beginning of your upkeep, put an oil counter on this creature. Then if it has two or more oil counters on it, sacrifice it."
            )?.[1]
        ).toEqual(
            when(
                {
                    left: { counters: { of: SOURCE, type: "oil" } },
                    op: "ge",
                    right: 2,
                },
                [{ op: "sacrifice", target: SOURCE }]
            )
        );
        expect(
            triggerOps(
                "Whenever you gain life, this creature explores. Then destroy all other creatures if its power is exactly 20."
            )?.[1]
        ).toMatchObject({
            op: "if",
            predicate: {
                objectMatchesFilter: SOURCE,
                filter: { powerAtLeast: 20, powerAtMost: 20 },
                lastKnown: true,
            },
        });
    });

    it('reads "that creature has power N or greater" as "its power is"', () => {
        const gate = (condition: string) =>
            triggerOps(
                `When this creature enters, target creature gets +1/+1 until end of turn. Then if ${condition}, draw a card.`
            )?.[1];
        expect(gate("that creature has power 4 or greater")).toEqual(
            gate("that creature's power is 4 or greater")
        );
    });
});

describe("positions — one reader behind every slot (CR 113.3)", () => {
    const LIFE = {
        left: life("controller"),
        op: "gt",
        right: life("opponent"),
    };

    it("reads the same condition on a spell, a trigger and an activation", () => {
        const text =
            "Then if you have more life than an opponent, draw a card.";
        expect(spellOps(`You gain 2 life. ${text}`)?.[1]).toEqual(when(LIFE));
        expect(
            triggerOps(
                `When this creature enters, you gain 2 life. ${text}`
            )?.[1]
        ).toEqual(when(LIFE));
        expect(abilityOps(`{T}: You gain 2 life. ${text}`)?.[1]).toEqual(
            when(LIFE)
        );
    });

    it("reads a trailing condition on the only sentence of an ability", () => {
        expect(
            triggerOps(
                "At the beginning of your upkeep, draw a card if you control three or more artifacts."
            )
        ).toEqual([
            when({
                left: zone("battlefield", "controller", {
                    type: ["Artifact"],
                }),
                op: "ge",
                right: 3,
            }),
        ]);
    });
});

describe("a life change and a draw in one sentence (CR 608.2c)", () => {
    it.each([
        ["gain", "gainLife"],
        ["lose", "loseLife"],
    ])("You %s 3 life and draw a card", (verb, op) => {
        const ops = [{ op, player: "controller", amount: 3 }, DRAW];
        expect(spellOps(`You ${verb} 3 life and draw a card.`)).toEqual(ops);
        expect(
            triggerOps(
                `When this creature enters, you ${verb} 3 life and draw a card.`
            )
        ).toEqual(ops);
    });
});

describe("refusals — the neighbours stay unread", () => {
    const REFUSED: readonly [string, OracleCard][] = [
        [
            "a leading condition right behind the event is an intervening if (CR 603.4)",
            creature(
                "At the beginning of your upkeep, if you have more life than an opponent, draw a card."
            ),
        ],
        [
            '"it" behind an announced target is not the source (CR 608.2h)',
            creature(
                "When this creature enters, destroy target creature if it has power 4 or greater."
            ),
        ],
        [
            '"it" behind an instruction that brings in an object of its own',
            creature(
                "When this creature enters, create a 1/1 white Soldier creature token if it has power 4 or greater."
            ),
        ],
        [
            "a spell has no counters or power of its own to read",
            sorcery(
                "Draw a card. Then if Test Sorcery has two or more oil counters on it, draw a card."
            ),
        ],
        [
            "another permanent than a spell, which is none",
            sorcery(
                "Draw a card. Then draw a card if you control another Elf."
            ),
        ],
        [
            "a word that is no kind of counter",
            creature(
                "At the beginning of your upkeep, you gain 1 life. Then if this creature has two or more such counters on it, draw a card."
            ),
        ],
        [
            "an option, whose choice comes first",
            creature(
                "At the beginning of your upkeep, you gain 1 life. Then you may draw a card if you have more life than an opponent."
            ),
        ],
        [
            "a condition of a designation the engine's scripts do not ask about",
            creature(
                "At the beginning of your upkeep, you gain 1 life. Then if you're the monarch, draw a card."
            ),
        ],
        [
            "a count from below the hand's printed bound words",
            creature(
                "At the beginning of your upkeep, you gain 1 life. Then if you have about three cards in hand, draw a card."
            ),
        ],
        [
            "a chain of two instructions: the condition gates the last (CR 608.2c)",
            sorcery(
                "Draw two cards, then discard a card if you have seven or more cards in hand."
            ),
        ],
        [
            "the same chain in front of a controls clause",
            sorcery(
                "Draw two cards, then discard a card if you control an artifact."
            ),
        ],
        [
            "every way of losing at once, not the one for 0 life",
            creature("You can't lose the game."),
        ],
        [
            "the loss for poison",
            creature(
                "You don't lose the game for having ten or more poison counters."
            ),
        ],
        [
            "a second static joined to the exemption",
            creature(
                "You have no maximum hand size and don't lose the game for having 0 or less life."
            ),
        ],
        [
            "a draw that is not one, behind a life change",
            sorcery("You lose 3 life and target player draws a card."),
        ],
    ];

    it.each(REFUSED)("%s", (_why, card) => {
        expect(compileCard(card).state).toBe("unparsed");
    });
});

// ── Engine ──────────────────────────────────────────────────────────────────

const definitionOf = (card: OracleCard, id: string): ExpandedCardDefinition =>
    expandDefinition({ ...compiled(card), id, rarity: "common" });

const BEARS = getCardByName("Grizzly Bears").id;

/** Resolves `card`'s sentences as a spell of p1 on `state`. */
function resolveSpell(state: GameState, card: OracleCard): void {
    const def = definitionOf(card, "condition-gate-spell");
    withTemporaryDefinition(def, () => {
        pushSpell(state, def.id, "p1");
        resolveTopOfStack(state);
    });
}

describe("engine — the condition is read after the sentence before it", () => {
    const board = (mine: number, theirs: number): GameState =>
        makeState({
            players: [
                makePlayer("p1", {
                    life: mine,
                    library: [
                        makeInstance(BEARS, { id: "top", zone: "library" }),
                    ],
                }),
                makePlayer("p2", { life: theirs }),
            ],
        });
    const card = sorcery(
        "You gain 2 life. Then if you have more life than an opponent, draw a card."
    );

    it("counts the life the first sentence gained", () => {
        const ahead = board(19, 20);
        resolveSpell(ahead, card);
        expect(getPlayer(ahead, "p1").hand).toHaveLength(1);

        const level = board(18, 20);
        resolveSpell(level, card);
        expect(getPlayer(level, "p1").life).toBe(20);
        expect(getPlayer(level, "p1").hand).toHaveLength(0);
    });
});

/** Puts the first trigger of p1's permanent `source` on the stack. */
function pushTrigger(
    state: GameState,
    source: CardInstanceState,
    def: ExpandedCardDefinition,
    event: GameEvent
): void {
    const id = def.triggeredAbilities![0]!.id;
    state.stack.push(buildTriggerItem(state, source, id, [event]));
}

describe("engine — the source's own power (CR 208.1, CR 608.2h)", () => {
    const card = creature(
        "Whenever you gain life, this creature explores. Then destroy all other creatures if its power is exactly 20."
    );
    const def = definitionOf(card, "condition-gate-power");

    /** The source with `counters` +1/+1 counters (a 2/2), its trigger on the
     *  stack, a nonland card on top to explore into, a Bears on each side. */
    function board(counters: number): GameState {
        const source = makeInstance(def.id, {
            id: "source",
            counters: { "+1/+1": counters },
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [source, makeInstance(BEARS, { id: "mine" })],
                    library: [makeInstance(BEARS, { id: "top" })],
                }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(BEARS, {
                            id: "theirs",
                            controllerId: "p2",
                        }),
                    ],
                }),
            ],
        });
        pushTrigger(state, source, def, {
            type: "LIFE_GAINED",
            playerId: "p1",
            amount: 1,
        });
        return state;
    }
    /** Resolves the trigger, the explored card kept on top (CR 701.44a). */
    function resolveExplore(state: GameState): void {
        resolveTopOfStack(state);
        while ((state.pendingChoices ?? []).length > 0)
            submitChoice(state, ["top"]);
        expect(state.stack).toEqual([]);
    }
    const creatures = (state: GameState): string[] =>
        state.players.flatMap((p) => p.battlefield.map((c) => c.id));

    it("reads the counter the explore just put on it: 19 becomes 20", () => {
        withTemporaryDefinition(def, () => {
            const state = board(17);
            resolveExplore(state);
            expect(creatures(state)).toEqual(["source"]);
        });
    });

    it.each([16, 18])("leaves the board alone at 2 + %i + 1 power", (n) => {
        withTemporaryDefinition(def, () => {
            const state = board(n);
            resolveExplore(state);
            expect(creatures(state)).toEqual(["source", "mine", "theirs"]);
        });
    });

    it.each([
        [18, []],
        [17, ["mine", "theirs"]],
    ])(
        "a source gone with 2 + %i power answers as it last existed",
        (n, left) => {
            withTemporaryDefinition(def, () => {
                const state = board(n);
                removePermanentTo(state, "source", "hand");
                resolveExplore(state);
                expect(creatures(state)).toEqual(left);
            });
        }
    );
});

describe("engine — a power bound among the permanents you control (CR 613.4)", () => {
    const card = sorcery(
        "Draw a card if you control a creature with power 4 or greater."
    );
    it.each([
        [1, 0],
        [2, 1],
    ])("a 2/2 with %i +1/+1 counters draws %i", (n, drawn) => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(BEARS, { counters: { "+1/+1": n } }),
                    ],
                    library: [makeInstance(BEARS, { zone: "library" })],
                }),
                makePlayer("p2"),
            ],
        });
        resolveSpell(state, card);
        expect(getPlayer(state, "p1").hand).toHaveLength(drawn);
    });
});

describe("engine — life at 0 or less, and no loss for it (CR 104.3b)", () => {
    const def = definitionOf(
        creature(
            "You don't lose the game for having 0 or less life.\nAt the beginning of your end step, you lose 3 life and draw a card. Then if your life total is 0 or less, create ten 1/1 red Officer creature tokens."
        ),
        "condition-gate-exemption"
    );

    function resolveEndStep(mine: Partial<PlayerState>): GameState {
        const source = makeInstance(def.id, { id: "source" });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [source],
                    library: [makeInstance(BEARS, { zone: "library" })],
                    ...mine,
                }),
                makePlayer("p2"),
            ],
        });
        pushTrigger(state, source, def, {
            type: "PHASE_BEGIN",
            phase: "END_STEP",
            activePlayerId: "p1",
        });
        resolveTopOfStack(state);
        checkGameOverSBA(state);
        return state;
    }

    it.each([
        [4, 0],
        [3, 10],
        [-2, 10],
    ])("from %i life: %i tokens, and the game goes on", (life, tokens) => {
        withTemporaryDefinition(def, () => {
            const state = resolveEndStep({ life });
            const me = getPlayer(state, "p1");
            expect(me.life).toBe(life - 3);
            expect(me.hand).toHaveLength(1);
            expect(me.battlefield).toHaveLength(1 + tokens);
            expect(state.gameOver).toBeUndefined();
        });
    });

    it("a draw from an empty library still loses (CR 704.5b)", () => {
        withTemporaryDefinition(def, () => {
            const state = resolveEndStep({ life: 3, library: [] });
            expect(state.gameOver).toMatchObject({
                loserId: "p1",
                reason: "decked",
            });
        });
    });
});
