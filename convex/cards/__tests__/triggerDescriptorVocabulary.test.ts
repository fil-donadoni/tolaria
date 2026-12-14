// The Trigger Descriptor vocabulary a hand-written card needs to author its
// triggers as data (ADR 0182 §1, §3): the conditions decided from the source
// or the board, the `graveyard-entry` head's card types and batching, and the
// Bot's shadow script beside a declared `resolve` body.
//
// Every case drives the EXPANDED ability: the descriptor goes through
// `expandCompiledTriggers` (the one expansion seam) and the real trigger scan
// (`collectTriggers`) says how many times it fires. No case asserts a
// descriptor field.

import { describe, expect, it } from "vitest";
import { collectTriggers } from "../../gre/triggers";
import type {
    CardInstanceState,
    GameState,
    PlayerState,
} from "../../gre/state";
import {
    expandCompiledTriggers,
    type AuthoredTriggerDescriptor,
    type TriggerCondition,
    type TriggerHead,
} from "../compiledTriggers";
import {
    getCardByName,
    getDefinition,
    withTemporaryDefinition,
} from "../index";
import type { CardDefinition, CardType, GameEvent } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const BEARS_ID = getCardByName("Grizzly Bears")!.id;
const FOREST_ID = getCardByName("Forest")!.id;
const BOLT_ID = getCardByName("Lightning Bolt")!.id;
const WATCHER_ID = "test-12698-vocabulary-watcher";
const ABILITY_ID = "test-12698-vocabulary";
const SOURCE = "src";

const DRAW = [{ op: "draw" as const, player: "controller" as const, count: 1 }];

/** A descriptor's fields beside its id and Oracle text, per authored form. */
type Fields<T> = T extends unknown ? Omit<T, "id" | "oracleText"> : never;

/** One card carrying ONE descriptor, expanded through the seam. */
function watcher(
    descriptor: Fields<AuthoredTriggerDescriptor>,
    types: CardType[] = ["Creature"]
): CardDefinition {
    return expandCompiledTriggers({
        ...getDefinition(BEARS_ID),
        id: WATCHER_ID,
        name: "Vocabulary Watcher",
        types,
        triggerDescriptors: [
            {
                id: ABILITY_ID,
                oracleText: "test vocabulary",
                ...descriptor,
            } as AuthoredTriggerDescriptor,
        ],
    });
}

function firings(
    def: CardDefinition,
    state: () => GameState,
    events: GameEvent[]
): number {
    return withTemporaryDefinition(
        def,
        () =>
            collectTriggers(state(), events).filter(
                (item) => item.triggeredAbilityId === ABILITY_ID
            ).length
    );
}

function card(
    cardId: string,
    id: string,
    overrides: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        ...overrides,
    });
}

function board(
    p1: Partial<PlayerState>,
    p2: Partial<PlayerState> = {}
): GameState {
    return makeState({
        players: [makePlayer("p1", p1), makePlayer("p2", p2)],
    });
}

/** The watcher on p1's battlefield, carrying `source`. */
function onBattlefield(source: Partial<CardInstanceState>): GameState {
    return board({
        battlefield: [card(WATCHER_ID, SOURCE, source)],
    });
}

const enteredSelf: GameEvent = {
    type: "PERMANENT_ENTERED",
    instanceId: SOURCE,
    controllerId: "p1",
    types: ["Creature"],
};

const ENTERED_SELF: TriggerHead = { kind: "entered", scope: "self" };

function enteredWith(
    condition: TriggerCondition,
    source: Partial<CardInstanceState>
): number {
    return firings(
        watcher({ head: ENTERED_SELF, condition, effects: DRAW }),
        () => onBattlefield(source),
        [enteredSelf]
    );
}

describe("Trigger Descriptor conditions decided from the source (CR 603.4)", () => {
    it("evoked: fires only when the evoke cost was paid (CR 702.74a)", () => {
        expect(enteredWith({ kind: "evoked" }, { evoked: true })).toBe(1);
        expect(enteredWith({ kind: "evoked" }, {})).toBe(0);
    });

    it("mana-spent-to-cast: fires only when that much mana of the colour was spent (CR 601.2h)", () => {
        const twoRed: TriggerCondition = {
            kind: "mana-spent-to-cast",
            color: "R",
            atLeast: 2,
        };
        expect(
            enteredWith(twoRed, { notedManaSpentOnCast: { R: 2, G: 1 } })
        ).toBe(1);
        expect(
            enteredWith(twoRed, { notedManaSpentOnCast: { R: 1, G: 2 } })
        ).toBe(0);
        expect(enteredWith(twoRed, {})).toBe(0);
    });
});

describe("Trigger Descriptor conditions read off the board (CR 603.4)", () => {
    const upkeep: GameEvent = {
        type: "PHASE_BEGIN",
        phase: "UPKEEP",
        activePlayerId: "p1",
    };

    it("graveyard-creature-cards-above: counts every creature card above the source (CR 404.2)", () => {
        const def = watcher({
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            zone: "graveyard",
            condition: { kind: "graveyard-creature-cards-above", atLeast: 3 },
            effects: DRAW,
        });
        const pile = (above: () => CardInstanceState[]) => () =>
            board({
                graveyard: [
                    card(WATCHER_ID, SOURCE, { zone: "graveyard" }),
                    ...above(),
                ],
            });
        const creature = (id: string) =>
            card(BEARS_ID, id, { zone: "graveyard" });
        const land = (id: string) => card(FOREST_ID, id, { zone: "graveyard" });
        expect(
            firings(
                def,
                pile(() => [
                    creature("c1"),
                    land("l1"),
                    creature("c2"),
                    creature("c3"),
                ]),
                [upkeep]
            )
        ).toBe(1);
        expect(
            firings(
                def,
                pile(() => [creature("c1"), land("l1"), creature("c2")]),
                [upkeep]
            )
        ).toBe(0);
    });

    it("controls, each player: no creatures on the battlefield (CR 603.4)", () => {
        const def = watcher(
            {
                head: { kind: "phase", phase: "END_STEP", scope: "each" },
                condition: {
                    kind: "controls",
                    player: "each-player",
                    filter: { types: ["Creature"] },
                    atMost: 0,
                },
                effects: DRAW,
            },
            ["Enchantment"]
        );
        const endStep: GameEvent = {
            type: "PHASE_BEGIN",
            phase: "END_STEP",
            activePlayerId: "p2",
        };
        const empty = () => board({ battlefield: [card(WATCHER_ID, SOURCE)] });
        const theirs = () =>
            board(
                { battlefield: [card(WATCHER_ID, SOURCE)] },
                {
                    battlefield: [
                        card(BEARS_ID, "opp-bear", {
                            controllerId: "p2",
                            ownerId: "p2",
                        }),
                    ],
                }
            );
        expect(firings(def, empty, [endStep])).toBe(1);
        const mine = () =>
            board({
                battlefield: [
                    card(WATCHER_ID, SOURCE),
                    card(BEARS_ID, "my-bear"),
                ],
            });
        expect(firings(def, theirs, [endStep])).toBe(0);
        expect(firings(def, mine, [endStep])).toBe(0);
    });
});

describe("graveyard-entry head: card types and one firing per batch (CR 603.2c)", () => {
    const milled = (cardInstanceId: string): GameEvent => ({
        type: "CARD_MILLED",
        ownerId: "p1",
        cardInstanceId,
    });
    const def = watcher({
        head: {
            kind: "graveyard-entry",
            graveyard: "yours",
            cardTypes: ["Artifact", "Creature", "Enchantment", "Land"],
            oncePerEventBatch: true,
        },
        effects: DRAW,
    });
    const state = () =>
        board({
            battlefield: [card(WATCHER_ID, SOURCE)],
            graveyard: [
                card(BEARS_ID, "gy-bear", { zone: "graveyard" }),
                card(FOREST_ID, "gy-forest", { zone: "graveyard" }),
                card(BOLT_ID, "gy-bolt", { zone: "graveyard" }),
            ],
        });

    it("a card of a listed type fires it; another does not", () => {
        expect(firings(def, state, [milled("gy-bear")])).toBe(1);
        expect(firings(def, state, [milled("gy-bolt")])).toBe(0);
    });

    it("several matching cards put there at once fire it once", () => {
        expect(
            firings(def, state, [milled("gy-bear"), milled("gy-forest")])
        ).toBe(1);
    });
});

describe("a declared resolve body keeps the Bot's shadow script (ADR 0182 §4)", () => {
    it("the expanded ability carries the descriptor's aiEffects beside its resolve", () => {
        const shadow = [
            { op: "sacrifice" as const, target: { ref: "$source" } },
        ];
        const ability = watcher({
            head: { kind: "left", scope: "self" },
            resolve: () => {},
            aiEffects: shadow,
        }).triggeredAbilities![0];
        expect(ability.resolve).toBeTypeOf("function");
        expect(ability.aiEffects).toEqual(shadow);
    });
});

describe("Trigger Descriptor vocabulary for batch 01 (issue #12696)", () => {
    it("dashed: fires only when the dash cost was paid (CR 702.109a)", () => {
        expect(enteredWith({ kind: "dashed" }, { dashed: true })).toBe(1);
        expect(enteredWith({ kind: "dashed" }, {})).toBe(0);
    });

    it("self-in-graveyard: re-checked as the ability resolves (CR 603.4)", () => {
        const def = watcher({
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            zone: "graveyard",
            condition: { kind: "self-in-graveyard" },
            effects: DRAW,
        });
        const ability = def.triggeredAbilities![0];
        const upkeep: GameEvent = {
            type: "PHASE_BEGIN",
            phase: "UPKEEP",
            activePlayerId: "p1",
        };
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE, { zone: "graveyard" });
            const inGraveyard = board({ graveyard: [self] });
            const exiled = board({ exile: [{ ...self, zone: "exile" }] });
            expect(ability.interveningIf!(upkeep, self, inGraveyard)).toBe(
                true
            );
            expect(ability.interveningIf!(upkeep, self, exiled)).toBe(false);
        });
    });

    it("tapped-for-mana, yours: a creature you control tapped for mana (CR 605.1b)", () => {
        const ability = watcher({
            head: {
                kind: "tapped-for-mana",
                scope: "yours",
                filter: { types: "Creature" },
            },
            effects: [{ op: "addMana", mana: { G: 1 } }],
        }).triggeredAbilities![0];
        const self = card(BEARS_ID, SOURCE);
        const tapped = (
            controllerId: string,
            types: CardType[],
            forMana = true
        ): GameEvent => ({
            type: "PERMANENT_TAPPED",
            permanentId: "tapped",
            controllerId,
            permanentTypes: types,
            permanentSubtypes: [],
            forMana,
        });
        const state = board({ battlefield: [self] });
        const fires = (event: GameEvent) => ability.matches(event, self, state);
        expect(fires(tapped("p1", ["Creature"]))).toBe(true);
        expect(fires(tapped("p1", ["Land"]))).toBe(false);
        expect(fires(tapped("p2", ["Creature"]))).toBe(false);
        expect(fires(tapped("p1", ["Creature"], false))).toBe(false);
        // CR 605.1b / 605.4 — a lone addMana body is a mana ability, and its
        // fixed extra mana is declared to the potential-mana models.
        expect(ability.manaAbility).toBe(true);
        expect(ability.manaBonusForPotential).toEqual({
            appliesTo: { filter: { types: "Creature" } },
            amount: { kind: "fixed", mana: { G: 1 } },
        });
    });
});

describe("Trigger Descriptor vocabulary for batch 15 (issue #12710)", () => {
    it("no-creature-attacked-this-turn: checked as it triggers and again as it resolves (CR 603.4)", () => {
        const def = watcher(
            {
                head: { kind: "phase", phase: "END_STEP", scope: "each" },
                condition: { kind: "no-creature-attacked-this-turn" },
                effects: DRAW,
            },
            ["Enchantment"]
        );
        const endStep: GameEvent = {
            type: "PHASE_BEGIN",
            phase: "END_STEP",
            activePlayerId: "p2",
        };
        const quiet = () => board({ battlefield: [card(WATCHER_ID, SOURCE)] });
        // CR 506.4 — the flag is the game's, any player's creature: an
        // attacker removed from combat or dead still "attacked".
        const attacked = () => ({ ...quiet(), creatureAttackedThisTurn: true });
        expect(firings(def, quiet, [endStep])).toBe(1);
        expect(firings(def, attacked, [endStep])).toBe(0);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE);
            expect(ability.interveningIf!(endStep, self, quiet())).toBe(true);
            expect(ability.interveningIf!(endStep, self, attacked())).toBe(
                false
            );
        });
    });
});
