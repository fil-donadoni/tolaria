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
import { collectStateTriggers, collectTriggers } from "../../gre/triggers";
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
import type {
    ExpandedCardDefinition,
    CardType,
    GameEvent,
    PermanentLeftEvent,
} from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";
import { rampageTriggerDescriptor } from "../abilities/triggers/rampageTrigger";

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
): ExpandedCardDefinition {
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
    def: ExpandedCardDefinition,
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

    it("self-exiled-with-counter: the card in exile carries a counter of that kind (CR 122.1, CR 603.4)", () => {
        const def = watcher({
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            zone: "exile",
            condition: {
                kind: "self-exiled-with-counter",
                counterType: "scream",
            },
            effects: DRAW,
        });
        const ability = def.triggeredAbilities![0];
        const upkeep: GameEvent = {
            type: "PHASE_BEGIN",
            phase: "UPKEEP",
            activePlayerId: "p1",
        };
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE, { zone: "exile" });
            const exiledWith = (counters: Record<string, number>) =>
                board({ exile: [{ ...self, counters }] });
            // Checked as the ability triggers and again as it resolves.
            for (const check of [ability.matches, ability.interveningIf!]) {
                expect(check(upkeep, self, exiledWith({ scream: 2 }))).toBe(
                    true
                );
                expect(check(upkeep, self, exiledWith({ scream: 0 }))).toBe(
                    false
                );
                expect(check(upkeep, self, exiledWith({ time: 1 }))).toBe(
                    false
                );
                // Left exile: the graveyard copy carries the counter, and
                // the condition is false.
                expect(
                    check(
                        upkeep,
                        self,
                        board({
                            graveyard: [
                                {
                                    ...self,
                                    zone: "graveyard",
                                    counters: { scream: 1 },
                                },
                            ],
                        })
                    )
                ).toBe(false);
            }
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
        // The flag is the game's, any player's creature: an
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

describe("Trigger Descriptor vocabulary for batch 11 (issue #12706)", () => {
    const upkeep: GameEvent = {
        type: "PHASE_BEGIN",
        phase: "UPKEEP",
        activePlayerId: "p1",
    };
    const lives = (p1: number, p2: number) => () =>
        board(
            { battlefield: [card(WATCHER_ID, SOURCE)], life: p1 },
            { life: p2 }
        );

    it("life-more, any player than each other player: checked as it triggers and again as it resolves (CR 603.4)", () => {
        const def = watcher({
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            condition: {
                kind: "life-more",
                subject: { kind: "any-player" },
                than: "each-other-player",
            },
            effects: DRAW,
        });
        // A strict maximum holds whoever has it; a tie for the most fails.
        expect(firings(def, lives(20, 15), [upkeep])).toBe(1);
        expect(firings(def, lives(12, 15), [upkeep])).toBe(1);
        expect(firings(def, lives(15, 15), [upkeep])).toBe(0);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE);
            expect(ability.interveningIf!(upkeep, self, lives(9, 3)())).toBe(
                true
            );
            expect(ability.interveningIf!(upkeep, self, lives(3, 3)())).toBe(
                false
            );
        });
    });

    it("life-more, an opponent than you: strictly more life than the controller (CR 603.4)", () => {
        const def = watcher({
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            condition: {
                kind: "life-more",
                subject: { kind: "opponent" },
                than: "you",
            },
            effects: DRAW,
        });
        expect(firings(def, lives(10, 15), [upkeep])).toBe(1);
        expect(firings(def, lives(15, 15), [upkeep])).toBe(0);
        expect(firings(def, lives(20, 15), [upkeep])).toBe(0);
    });

    it("self-did-not-attack-this-turn: the source's own attack marker, checked as it triggers and again as it resolves (CR 603.4)", () => {
        const def = watcher({
            head: { kind: "phase", phase: "END_STEP", scope: "your" },
            condition: { kind: "self-did-not-attack-this-turn" },
            effects: DRAW,
        });
        const endStep: GameEvent = {
            type: "PHASE_BEGIN",
            phase: "END_STEP",
            activePlayerId: "p1",
        };
        expect(firings(def, () => onBattlefield({}), [endStep])).toBe(1);
        expect(
            firings(def, () => onBattlefield({ hasAttackedThisTurn: true }), [
                endStep,
            ])
        ).toBe(0);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const rested = card(WATCHER_ID, SOURCE);
            const attacked = card(WATCHER_ID, SOURCE, {
                hasAttackedThisTurn: true,
            });
            expect(
                ability.interveningIf!(endStep, rested, onBattlefield({}))
            ).toBe(true);
            expect(
                ability.interveningIf!(
                    endStep,
                    attacked,
                    onBattlefield({ hasAttackedThisTurn: true })
                )
            ).toBe(false);
        });
    });

    it("damage-dealt carries modes: the mode is announced as it goes on the stack (CR 700.2b)", () => {
        const modes = [
            {
                id: "draw",
                label: "Draw a card",
                oracleText: "Draw a card.",
                effects: DRAW,
            },
            {
                id: "gain",
                label: "Gain 1 life",
                oracleText: "You gain 1 life.",
                effects: [
                    {
                        op: "gainLife" as const,
                        player: "controller" as const,
                        amount: 1,
                    },
                ],
            },
        ];
        const def = watcher({
            head: { kind: "damage-dealt", source: "self", recipient: "any" },
            effects: [],
            modes,
        });
        const ability = def.triggeredAbilities![0];
        expect(ability.modes?.map((m) => m.id)).toEqual(["draw", "gain"]);
        expect(ability.effects).toBeUndefined();
        const dealt = (sourceInstanceId: string): GameEvent => ({
            type: "DAMAGE_DEALT",
            sourceInstanceId,
            sourceControllerId: "p1",
            target: { type: "player", id: "p2" },
            amount: 2,
            isCombat: false,
        });
        const state = () => onBattlefield({});
        expect(firings(def, state, [dealt(SOURCE)])).toBe(1);
        expect(firings(def, state, [dealt("other")])).toBe(0);
    });
});

describe("Trigger Descriptor vocabulary for batch 05 (issue #12700)", () => {
    it("controls-other-than-entering: counts the matches other than the permanent that entered, as it triggers and as it resolves (CR 603.4)", () => {
        const def = watcher(
            {
                head: {
                    kind: "entered",
                    scope: "yours",
                    filter: { subtypes: "Forest" },
                },
                condition: {
                    kind: "controls-other-than-entering",
                    filter: { subtypes: "Forest" },
                    atLeast: 5,
                },
                effects: DRAW,
            },
            ["Land"]
        );
        const forests = (n: number) =>
            Array.from({ length: n }, (_, i) => card(FOREST_ID, `forest-${i}`));
        const entering = card(FOREST_ID, "entering");
        const entered: GameEvent = {
            type: "PERMANENT_ENTERED",
            instanceId: "entering",
            controllerId: "p1",
            types: ["Land"],
            subtypes: ["Forest"],
        };
        const withOthers =
            (n: number, present = true) =>
            () =>
                board({
                    battlefield: [
                        card(WATCHER_ID, SOURCE),
                        ...(present ? [entering] : []),
                        ...forests(n),
                    ],
                });
        // The Forest that entered is not one of the five "other" Forests.
        expect(firings(def, withOthers(5), [entered])).toBe(1);
        expect(firings(def, withOthers(4), [entered])).toBe(0);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE);
            // As it resolves: an entered Forest gone by then still is not
            // counted, and five others still satisfy the "if".
            expect(
                ability.interveningIf!(entered, self, withOthers(5, false)())
            ).toBe(true);
            expect(ability.interveningIf!(entered, self, withOthers(4)())).toBe(
                false
            );
        });
    });
});

describe("Trigger Descriptor vocabulary for batch 17 (issue #12712)", () => {
    const PLAINS_ID = getCardByName("Plains")!.id;
    const ISLAND_ID = getCardByName("Island")!.id;

    it("creature-died-this-turn: checked as it triggers and again as it resolves (CR 603.4, CR 700.4)", () => {
        const def = watcher(
            {
                head: { kind: "phase", phase: "END_STEP", scope: "each" },
                condition: { kind: "creature-died-this-turn" },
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
        const died = () => ({ ...quiet(), deathsThisTurn: 1 });
        expect(firings(def, quiet, [endStep])).toBe(0);
        expect(firings(def, died, [endStep])).toBe(1);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE);
            expect(ability.interveningIf!(endStep, self, died())).toBe(true);
            expect(ability.interveningIf!(endStep, self, quiet())).toBe(false);
        });
    });

    it("self-started-turn-untapped: the source's own marker, at both checks (CR 603.4)", () => {
        const def = watcher({
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            condition: { kind: "self-started-turn-untapped" },
            effects: DRAW,
        });
        const upkeep: GameEvent = {
            type: "PHASE_BEGIN",
            phase: "UPKEEP",
            activePlayerId: "p1",
        };
        expect(
            firings(def, () => onBattlefield({ startedTurnUntapped: true }), [
                upkeep,
            ])
        ).toBe(1);
        expect(firings(def, () => onBattlefield({}), [upkeep])).toBe(0);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const state = onBattlefield({});
            const untapped = card(WATCHER_ID, SOURCE, {
                startedTurnUntapped: true,
            });
            expect(ability.interveningIf!(upkeep, untapped, state)).toBe(true);
            expect(
                ability.interveningIf!(upkeep, card(WATCHER_ID, SOURCE), state)
            ).toBe(false);
        });
    });

    it("event-player-controls: the count reads the player the event names, not the controller (CR 603.4)", () => {
        const def = watcher(
            {
                head: { kind: "phase", phase: "UPKEEP", scope: "each" },
                condition: {
                    kind: "event-player-controls",
                    player: { eventField: "activePlayerId" },
                    filter: { subtypes: "Plains" },
                    atLeast: 1,
                },
                effects: DRAW,
            },
            ["Enchantment"]
        );
        const upkeepOf = (activePlayerId: string): GameEvent => ({
            type: "PHASE_BEGIN",
            phase: "UPKEEP",
            activePlayerId,
        });
        const plainsFor = (owner: string) =>
            makeInstance(PLAINS_ID, {
                id: `plains-${owner}`,
                controllerId: owner,
                ownerId: owner,
            });
        // The watcher's controller holds the Plains; p2's upkeep reads p2.
        const p1Plains = () =>
            board({ battlefield: [card(WATCHER_ID, SOURCE), plainsFor("p1")] });
        const p2Plains = () =>
            board(
                { battlefield: [card(WATCHER_ID, SOURCE)] },
                { battlefield: [plainsFor("p2")] }
            );
        expect(firings(def, p1Plains, [upkeepOf("p2")])).toBe(0);
        expect(firings(def, p2Plains, [upkeepOf("p2")])).toBe(1);
        expect(firings(def, p1Plains, [upkeepOf("p1")])).toBe(1);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE);
            expect(
                ability.interveningIf!(upkeepOf("p2"), self, p2Plains())
            ).toBe(true);
            expect(
                ability.interveningIf!(upkeepOf("p2"), self, p1Plains())
            ).toBe(false);
        });
    });

    it("tapped-for-mana: an `any` scope narrowed by a filter (CR 106.12a)", () => {
        const def = watcher(
            {
                head: {
                    kind: "tapped-for-mana",
                    scope: "any",
                    filter: { subtypes: "Island" },
                },
                effects: DRAW,
            },
            ["Enchantment"]
        );
        const tapped = (
            subtypes: string[],
            forMana: boolean,
            controllerId = "p2"
        ): GameEvent => ({
            type: "PERMANENT_TAPPED",
            permanentId: "land",
            controllerId,
            permanentTypes: ["Land"],
            permanentSubtypes: subtypes,
            forMana,
        });
        const state = () =>
            board(
                { battlefield: [card(WATCHER_ID, SOURCE)] },
                {
                    battlefield: [
                        makeInstance(ISLAND_ID, {
                            id: "land",
                            controllerId: "p2",
                            ownerId: "p2",
                        }),
                    ],
                }
            );
        expect(firings(def, state, [tapped(["Island"], true)])).toBe(1);
        expect(firings(def, state, [tapped(["Forest"], true)])).toBe(0);
        expect(firings(def, state, [tapped(["Island"], false)])).toBe(0);
    });

    it("rampageTriggerDescriptor: once per becoming blocked, never per blocker (CR 702.23a, CR 509.3c)", () => {
        const def = expandCompiledTriggers({
            ...getDefinition(BEARS_ID),
            id: WATCHER_ID,
            name: "Vocabulary Watcher",
            triggerDescriptors: [rampageTriggerDescriptor(2)],
        });
        const blocked = (attackerId: string): GameEvent => ({
            type: "ATTACKER_BLOCKED",
            attackerId,
            attackerControllerId: "p1",
            attackerTypes: ["Creature"],
            attackerSubtypes: [],
        });
        const pair = (blockerId: string): GameEvent => ({
            type: "BLOCKERS_CONFIRMED",
            attackerId: SOURCE,
            attackerControllerId: "p1",
            attackerTypes: ["Creature"],
            attackerSubtypes: [],
            blockerId,
            blockerControllerId: "p2",
            blockerTypes: ["Creature"],
            blockerSubtypes: [],
        });
        const count = (events: GameEvent[]) =>
            withTemporaryDefinition(
                def,
                () =>
                    collectTriggers(
                        board({ battlefield: [card(WATCHER_ID, SOURCE)] }),
                        events
                    ).filter((item) => item.triggeredAbilityId === "rampage-2")
                        .length
            );
        // Two blockers: two pair events, one becomes-blocked event.
        expect(count([pair("b1"), pair("b2"), blocked(SOURCE)])).toBe(1);
        expect(count([blocked("another-attacker")])).toBe(0);
    });
});

describe("Trigger Descriptor vocabulary for batch 07 (issue #12702)", () => {
    const targeted = (id: string): GameEvent => ({
        type: "BECAME_TARGET",
        target: { type: "permanent", id },
        sourceKind: "spell",
        targetControllerId: "p1",
        sourceControllerId: "p2",
        sourceInstanceId: "p2-spell",
    });

    it("a headless descriptor folds one event batch into one firing (CR 603.2c)", () => {
        const def = watcher({
            event: "BECAME_TARGET",
            matches: (event) => event.type === "BECAME_TARGET",
            oncePerEventBatch: true,
            effects: DRAW,
        });
        const state = () =>
            board({
                battlefield: [
                    card(WATCHER_ID, SOURCE),
                    card(BEARS_ID, "p1-bear"),
                ],
            });
        expect(
            firings(def, state, [targeted(SOURCE), targeted("p1-bear")])
        ).toBe(1);
    });

    it("a headless descriptor functions from the graveyard it names (CR 113.6b)", () => {
        const def = watcher({
            event: "CARD_MILLED",
            matches: (event, self) =>
                event.type === "CARD_MILLED" &&
                event.cardInstanceId === self.id,
            zone: "graveyard",
            effects: DRAW,
        });
        const state = () =>
            board({
                graveyard: [card(WATCHER_ID, SOURCE, { zone: "graveyard" })],
            });
        const milled: GameEvent = {
            type: "CARD_MILLED",
            ownerId: "p1",
            cardInstanceId: SOURCE,
        };
        expect(firings(def, state, [milled])).toBe(1);
    });

    it("nth-spell-of-type-this-turn: checked as it triggers and again as it resolves (CR 603.4)", () => {
        const def = watcher({
            head: { kind: "spell-cast", scope: "you" },
            condition: {
                kind: "nth-spell-of-type-this-turn",
                n: 2,
                type: "Creature",
            },
            effects: DRAW,
        });
        const state = () => board({ battlefield: [card(WATCHER_ID, SOURCE)] });
        const cast = (
            spellTypes: CardType[],
            creaturesBefore: number
        ): GameEvent => ({
            type: "SPELL_CAST",
            casterId: "p1",
            spellInstanceId: "p1-spell",
            spellCardId: BEARS_ID,
            spellTypes,
            spellSubtypes: [],
            spellColors: ["G"],
            casterSpellTypeCountsThisTurn: { Creature: creaturesBefore },
        });
        expect(firings(def, state, [cast(["Creature"], 0)])).toBe(0);
        expect(firings(def, state, [cast(["Creature"], 1)])).toBe(1);
        expect(firings(def, state, [cast(["Creature"], 2)])).toBe(0);
        expect(firings(def, state, [cast(["Instant"], 1)])).toBe(0);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE);
            expect(
                ability.interveningIf!(cast(["Creature"], 1), self, state())
            ).toBe(true);
            expect(
                ability.interveningIf!(cast(["Creature"], 0), self, state())
            ).toBe(false);
        });
    });

    it("a spell-cast head functions from the graveyard it names (CR 113.6b)", () => {
        const def = watcher({
            head: { kind: "spell-cast", scope: "you" },
            zone: "graveyard",
            effects: DRAW,
        });
        const state = () =>
            board({
                graveyard: [card(WATCHER_ID, SOURCE, { zone: "graveyard" })],
            });
        const cast: GameEvent = {
            type: "SPELL_CAST",
            casterId: "p1",
            spellInstanceId: "p1-spell",
            spellCardId: BEARS_ID,
            spellTypes: ["Creature"],
            spellSubtypes: ["Bear"],
            spellColors: ["G"],
        };
        expect(firings(def, state, [cast])).toBe(1);
    });
});

describe("Trigger Descriptor vocabulary for batch 06 (issue #12701)", () => {
    it("was-cast: an entering permanent that was cast, checked again as it resolves (CR 603.4)", () => {
        const def = watcher({
            head: ENTERED_SELF,
            condition: { kind: "was-cast" },
            effects: DRAW,
        });
        const cast: GameEvent = { ...enteredSelf, wasCast: true };
        const put: GameEvent = { ...enteredSelf, wasCast: false };
        const state = () => onBattlefield({});
        expect(firings(def, state, [cast])).toBe(1);
        expect(firings(def, state, [put])).toBe(0);
        expect(firings(def, state, [enteredSelf])).toBe(0);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE);
            expect(ability.interveningIf!(cast, self, state())).toBe(true);
            expect(ability.interveningIf!(put, self, state())).toBe(false);
        });
    });

    it("spells-cast-this-turn: the controller's live tally, checked as it triggers and again as it resolves (CR 601.2i)", () => {
        const def = watcher({
            head: { kind: "spell-cast", scope: "self" },
            condition: { kind: "spells-cast-this-turn", atLeast: 2 },
            effects: DRAW,
        });
        const ability = def.triggeredAbilities![0];
        const castSelf: GameEvent = {
            type: "SPELL_CAST",
            casterId: "p1",
            spellInstanceId: SOURCE,
            spellCardId: WATCHER_ID,
            spellTypes: ["Creature"],
            spellSubtypes: [],
            spellColors: [],
        };
        const tally = (p1: number, p2 = 0) =>
            board({ spellsCastThisTurn: p1 }, { spellsCastThisTurn: p2 });
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE, { zone: "stack" });
            expect(ability.matches(castSelf, self, tally(2))).toBe(true);
            // The tally already counts this spell: one is no other spell.
            expect(ability.matches(castSelf, self, tally(1))).toBe(false);
            // CR 109.5 — "you": the opponent's spells are not counted.
            expect(ability.matches(castSelf, self, tally(1, 3))).toBe(false);
            expect(ability.interveningIf!(castSelf, self, tally(2))).toBe(true);
            expect(ability.interveningIf!(castSelf, self, tally(1))).toBe(
                false
            );
        });
    });

    it("a resolve body on a tapped-for-mana head is a mana ability when declared one (CR 605.1b)", () => {
        const bonus = {
            appliesTo: { filter: { types: "Land" as const } },
            amount: { kind: "perProducedColor" as const, count: 1 },
        };
        const declared = watcher({
            head: { kind: "tapped-for-mana", scope: "any" },
            resolve: () => {},
            manaAbility: true,
            manaBonusForPotential: bonus,
        }).triggeredAbilities![0];
        expect(declared.manaAbility).toBe(true);
        expect(declared.manaBonusForPotential).toEqual(bonus);
        // A rider that adds no mana uses the stack.
        const rider = watcher({
            head: { kind: "tapped-for-mana", scope: "any" },
            resolve: () => {},
        }).triggeredAbilities![0];
        expect(rider.manaAbility).toBeUndefined();
        // Only a head that triggers from a mana ability can be one.
        expect(() =>
            watcher({
                head: { kind: "tapped", scope: "any" },
                resolve: () => {},
                manaAbility: true,
            })
        ).toThrow(/tapped-for-mana head/);
    });
});

describe("Trigger Descriptor vocabulary for batch 13 (issue #12708)", () => {
    it("has-counters with a counter type and a threshold: a state trigger fires at that many counters of that kind, and re-checks as it resolves (CR 122.1, CR 603.8)", () => {
        const def = watcher({
            head: { kind: "state" },
            condition: {
                kind: "has-counters",
                object: "self",
                counterType: "tide",
                atLeast: 4,
            },
            effects: DRAW,
        });
        const withCounters = (counters: Record<string, number>) => () =>
            onBattlefield({ counters });
        const stateCheck: GameEvent = { type: "STATE_CHECK" };
        expect(firings(def, withCounters({ tide: 4 }), [stateCheck])).toBe(1);
        expect(firings(def, withCounters({ tide: 5 }), [stateCheck])).toBe(1);
        expect(firings(def, withCounters({ tide: 3 }), [stateCheck])).toBe(0);
        // Four counters of another kind are not four tide counters.
        expect(
            firings(def, withCounters({ spore: 4, tide: 1 }), [stateCheck])
        ).toBe(0);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE, { counters: { tide: 4 } });
            expect(
                ability.interveningIf!(
                    stateCheck,
                    self,
                    withCounters({ tide: 4 })()
                )
            ).toBe(true);
            const shed = card(WATCHER_ID, SOURCE, { counters: { tide: 0 } });
            expect(
                ability.interveningIf!(
                    stateCheck,
                    shed,
                    withCounters({ tide: 0 })()
                )
            ).toBe(false);
        });
    });

    it("has-counters without a counter type keeps its reading: any counter of any kind (CR 122.1)", () => {
        const def = watcher({
            head: { kind: "state" },
            condition: { kind: "has-counters", object: "self" },
            effects: DRAW,
        });
        const stateCheck: GameEvent = { type: "STATE_CHECK" };
        expect(
            firings(def, () => onBattlefield({ counters: { spore: 1 } }), [
                stateCheck,
            ])
        ).toBe(1);
        expect(
            firings(def, () => onBattlefield({ counters: {} }), [stateCheck])
        ).toBe(0);
    });
});

describe("Trigger Descriptor vocabulary for batch 09 (issue #12704)", () => {
    it("self-counters: a state head over the source's own counters of one kind (CR 603.8, CR 122.1)", () => {
        const def = watcher({
            head: { kind: "state" },
            condition: { kind: "self-counters", counterType: "ice", atMost: 0 },
            effects: DRAW,
        });
        const fires = (source: Partial<CardInstanceState>) =>
            withTemporaryDefinition(
                def,
                () =>
                    collectStateTriggers(onBattlefield(source)).filter(
                        (item) => item.triggeredAbilityId === ABILITY_ID
                    ).length
            );
        expect(fires({ counters: { ice: 1 } })).toBe(0);
        expect(fires({})).toBe(1);
        expect(fires({ counters: { ice: 0, charge: 2 } })).toBe(1);
    });
});

describe("Trigger Descriptor vocabulary for batch 04 (issue #12699)", () => {
    const drawStep = (activePlayerId: string): GameEvent => ({
        type: "PHASE_BEGIN",
        phase: "DRAW",
        activePlayerId,
    });

    it("self-tap-state: the source's tapped state, as it triggers and again as it resolves (CR 603.4)", () => {
        const def = watcher(
            {
                head: { kind: "phase", phase: "DRAW", scope: "each" },
                condition: { kind: "self-tap-state", state: "untapped" },
                effects: DRAW,
            },
            ["Artifact"]
        );
        const untapped = () => onBattlefield({});
        const tapped = () => onBattlefield({ isTapped: true });
        expect(firings(def, untapped, [drawStep("p2")])).toBe(1);
        expect(firings(def, tapped, [drawStep("p2")])).toBe(0);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE);
            const selfTapped = { ...self, isTapped: true };
            expect(
                ability.interveningIf!(drawStep("p1"), self, untapped())
            ).toBe(true);
            expect(
                ability.interveningIf!(drawStep("p1"), selfTapped, tapped())
            ).toBe(false);
        });
        // The Bot decides the gate off the source's future tapped state on
        // that player's step, never an opaque predicate.
        expect(ability.sourceTapCondition).toBe("untapped");
        expect(ability.gate).toBeUndefined();
    });

    it("self-tap-state, tapped: the reverse reading (CR 603.4)", () => {
        const def = watcher(
            {
                head: { kind: "phase", phase: "DRAW", scope: "your" },
                condition: { kind: "self-tap-state", state: "tapped" },
                effects: DRAW,
            },
            ["Artifact"]
        );
        expect(
            firings(def, () => onBattlefield({ isTapped: true }), [
                drawStep("p1"),
            ])
        ).toBe(1);
        expect(firings(def, () => onBattlefield({}), [drawStep("p1")])).toBe(0);
    });

    it("lands-played-this-turn: the land played is not the first one this turn (CR 305.2)", () => {
        const def = watcher(
            {
                head: {
                    kind: "entered",
                    scope: "yours",
                    filter: { types: "Land" },
                    played: true,
                },
                condition: { kind: "lands-played-this-turn", atLeast: 2 },
                effects: DRAW,
            },
            ["Enchantment"]
        );
        const playedLand: GameEvent = {
            type: "PERMANENT_ENTERED",
            instanceId: "forest",
            controllerId: "p1",
            types: ["Land"],
            wasPlayed: true,
        };
        const played = (n: number) => () =>
            board({
                battlefield: [
                    card(WATCHER_ID, SOURCE),
                    card(FOREST_ID, "forest"),
                ],
                landsPlayedThisTurn: n,
            });
        expect(firings(def, played(2), [playedLand])).toBe(1);
        expect(firings(def, played(1), [playedLand])).toBe(0);
    });

    it("tapped-for-mana, any: a filter narrows every land a player taps for mana (CR 605.1b)", () => {
        const ability = watcher(
            {
                head: {
                    kind: "tapped-for-mana",
                    scope: "any",
                    filter: { subtypes: "Mountain" },
                },
                effects: [
                    {
                        op: "addMana",
                        mana: { R: 1 },
                        player: { ref: "$event.controllerId" },
                    },
                ],
            },
            ["Artifact"]
        ).triggeredAbilities![0];
        const self = card(BEARS_ID, SOURCE);
        const tapped = (controllerId: string, subtype: string): GameEvent => ({
            type: "PERMANENT_TAPPED",
            permanentId: "tapped",
            controllerId,
            permanentTypes: ["Land"],
            permanentSubtypes: [subtype],
            forMana: true,
        });
        const state = board({ battlefield: [self] });
        const fires = (event: GameEvent) => ability.matches(event, self, state);
        expect(fires(tapped("p1", "Mountain"))).toBe(true);
        expect(fires(tapped("p2", "Mountain"))).toBe(true);
        expect(fires(tapped("p2", "Forest"))).toBe(false);
        // CR 605.4 — the filtered bonus is declared to the potential-mana
        // models.
        expect(ability.manaAbility).toBe(true);
        expect(ability.manaBonusForPotential).toEqual({
            appliesTo: { filter: { subtypes: "Mountain" } },
            amount: { kind: "fixed", mana: { R: 1 } },
        });
    });

    it("retainedThroughCopy: the ability survives the source becoming a copy (CR 707.9b)", () => {
        const def = watcher({
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            retainedThroughCopy: true,
            effects: DRAW,
        });
        const upkeep: GameEvent = {
            type: "PHASE_BEGIN",
            phase: "UPKEEP",
            activePlayerId: "p1",
        };
        // The source now presents as a copy of Grizzly Bears.
        const copied = () =>
            board({
                battlefield: [
                    card(BEARS_ID, SOURCE, { copiedFrom: WATCHER_ID }),
                ],
            });
        expect(firings(def, copied, [upkeep])).toBe(1);
        const plain = watcher({
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            effects: DRAW,
        });
        expect(firings(plain, copied, [upkeep])).toBe(0);
    });
});

describe("Trigger Descriptor vocabulary for batch 02 (issue #12697)", () => {
    const died = (types: CardType[]): GameEvent => ({
        type: "CREATURE_DIED",
        creatureInstanceId: SOURCE,
        creatureControllerId: "p1",
        creatureOwnerId: "p1",
        creatureTypes: types,
        damagedBySources: [],
        creaturePower: 2,
        creatureToughness: 2,
    });

    // CR 603.4 + CR 603.10a — "if it was a creature" reads the type line the
    // departed object left with, at trigger time and again on resolution.
    it("departed-had-type: reads the departure's last-known types (CR 603.10a)", () => {
        const def = watcher({
            head: { kind: "died", scope: "self" },
            condition: { kind: "departed-had-type", type: "Creature" },
            effects: DRAW,
        });
        const dead = () =>
            board({
                graveyard: [card(WATCHER_ID, SOURCE, { zone: "graveyard" })],
            });
        expect(firings(def, dead, [died(["Creature"])])).toBe(1);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE);
            expect(
                ability.interveningIf!(
                    died(["Enchantment", "Creature"]),
                    self,
                    dead()
                )
            ).toBe(true);
            expect(
                ability.interveningIf!(died(["Enchantment"]), self, dead())
            ).toBe(false);
        });
    });

    // CR 603.4 + CR 207.2c — Delirium: four or more card types among cards in
    // the controller's graveyard, checked as it triggers and as it resolves.
    it("graveyard-card-types: counts distinct card types in your graveyard (CR 207.2c)", () => {
        const def = watcher({
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            condition: { kind: "graveyard-card-types", atLeast: 2 },
            effects: DRAW,
        });
        const upkeep: GameEvent = {
            type: "PHASE_BEGIN",
            phase: "UPKEEP",
            activePlayerId: "p1",
        };
        const withGraveyard = (ids: string[]) => () =>
            board({
                battlefield: [card(WATCHER_ID, SOURCE)],
                graveyard: ids.map((cardId, i) =>
                    card(cardId, `g${i}`, { zone: "graveyard" })
                ),
            });
        // A creature and a land: two types.
        expect(
            firings(def, withGraveyard([BEARS_ID, FOREST_ID]), [upkeep])
        ).toBe(1);
        // Two creatures: one type, however many cards.
        expect(
            firings(def, withGraveyard([BEARS_ID, BEARS_ID]), [upkeep])
        ).toBe(0);
        const ability = def.triggeredAbilities![0];
        withTemporaryDefinition(def, () => {
            const self = card(WATCHER_ID, SOURCE);
            expect(
                ability.interveningIf!(
                    upkeep,
                    self,
                    withGraveyard([BEARS_ID, BOLT_ID])()
                )
            ).toBe(true);
            expect(
                ability.interveningIf!(upkeep, self, withGraveyard([BOLT_ID])())
            ).toBe(false);
        });
    });

    // CR 121.2 — "when you draw your third card in a turn": only the drawing
    // player's third draw fires it.
    it("card-drawn nthDrawThisTurn: only the Nth draw this turn fires it (CR 121.2)", () => {
        const def = watcher({
            head: { kind: "card-drawn", scope: "your", nthDrawThisTurn: 3 },
            effects: DRAW,
        });
        const draw = (drawIndexThisTurn: number): GameEvent => ({
            type: "CARD_DRAWN",
            playerId: "p1",
            count: 1,
            drawIndexThisTurn,
            isTurnBasedDrawStepDraw: false,
        });
        const here = () => onBattlefield({});
        expect(firings(def, here, [draw(2)])).toBe(1);
        expect(firings(def, here, [draw(1)])).toBe(0);
        expect(firings(def, here, [draw(3)])).toBe(0);
    });

    // CR 603.2 — "whenever you cast … during your turn": the caster's spell
    // fires it only while the controller is the active player.
    it("spell-cast duringYourTurn: only a spell cast on your turn fires it (CR 603.2)", () => {
        const def = watcher({
            head: {
                kind: "spell-cast",
                scope: "you",
                filter: { types: ["Instant", "Sorcery"] },
                duringYourTurn: true,
            },
            effects: DRAW,
        });
        const cast: GameEvent = {
            type: "SPELL_CAST",
            casterId: "p1",
            spellInstanceId: "bolt",
            spellCardId: BOLT_ID,
            spellTypes: ["Instant"],
            spellSubtypes: [],
            spellColors: ["R"],
        };
        const turnOf = (activePlayerId: string) => () => ({
            ...onBattlefield({}),
            activePlayerId,
        });
        expect(firings(def, turnOf("p1"), [cast])).toBe(1);
        expect(firings(def, turnOf("p2"), [cast])).toBe(0);
    });

    // CR 601.2a — "whenever you cast a spell from exile": the zone the spell
    // was cast from is a fact of the cast, tested as the spell is cast.
    it("spell-cast castFromZone: only a spell cast from that zone fires it (CR 601.2a)", () => {
        const def = watcher({
            head: { kind: "spell-cast", scope: "you", castFromZone: "exile" },
            effects: DRAW,
        });
        const cast = (spellCastFromZone?: "exile" | "hand"): GameEvent => ({
            type: "SPELL_CAST",
            casterId: "p1",
            spellInstanceId: "bolt",
            spellCardId: BOLT_ID,
            spellTypes: ["Instant"],
            spellSubtypes: [],
            spellColors: ["R"],
            ...(spellCastFromZone !== undefined ? { spellCastFromZone } : {}),
        });
        const here = () => onBattlefield({});
        expect(firings(def, here, [cast("exile")])).toBe(1);
        expect(firings(def, here, [cast("hand")])).toBe(0);
        // An event with no zone (a copy is never cast) fails closed.
        expect(firings(def, here, [cast()])).toBe(0);
        // The trigger event, not an intervening "if" (CR 603.4).
        expect(def.triggeredAbilities![0].interveningIf).toBeUndefined();
    });

    // CR 603.2 + 202.3e — "whenever a player casts a spell with mana value
    // equal to the number of charge counters on this artifact" (issue #12798):
    // the spell's stack mana value against the source's own tally, tested once
    // as the spell is cast.
    it("spell-cast manaValueEqualsSourceCounters: only a spell whose mana value equals the counters fires it (CR 603.2, 202.3e)", () => {
        const def = watcher({
            head: {
                kind: "spell-cast",
                scope: "any",
                manaValueEqualsSourceCounters: "charge",
            },
            effects: DRAW,
        });
        const cast = (spellManaValue?: number): GameEvent => ({
            type: "SPELL_CAST",
            casterId: "p2",
            spellInstanceId: "bolt",
            spellCardId: BOLT_ID,
            spellTypes: ["Instant"],
            spellSubtypes: [],
            spellColors: ["R"],
            ...(spellManaValue !== undefined ? { spellManaValue } : {}),
        });
        const withCharge = (charge?: number) => () =>
            onBattlefield(charge === undefined ? {} : { counters: { charge } });
        expect(firings(def, withCharge(2), [cast(2)])).toBe(1);
        expect(firings(def, withCharge(2), [cast(1)])).toBe(0);
        // An absent tally is zero: a mana value 0 spell matches (X = 0).
        expect(firings(def, withCharge(), [cast(0)])).toBe(1);
        expect(firings(def, withCharge(), [cast(2)])).toBe(0);
        // Another kind of counter is not the named tally.
        expect(
            firings(def, () => onBattlefield({ counters: { time: 2 } }), [
                cast(2),
            ])
        ).toBe(0);
        // An event that cannot supply its mana value fails closed.
        expect(firings(def, withCharge(), [cast()])).toBe(0);
        // The trigger event, not an intervening "if" (CR 603.4).
        expect(def.triggeredAbilities![0].interveningIf).toBeUndefined();
    });

    // CR 603.2 — "whenever one or more cards are put into exile from
    // graveyards and/or the battlefield during your turn" (issue #12793).
    it("cards-exiled duringYourTurn: only an exile on your turn fires it (CR 603.2)", () => {
        const def = watcher({
            head: {
                kind: "cards-exiled",
                scope: "any",
                fromZones: ["graveyard", "battlefield"],
                duringYourTurn: true,
            },
            effects: DRAW,
        });
        const exiled = (
            fromZone: "graveyard" | "battlefield" | "hand"
        ): GameEvent => ({
            type: "CARDS_EXILED",
            cards: [{ cardInstanceId: "gone", fromZone, ownerId: "p2" }],
        });
        const turnOf = (activePlayerId: string) => () => ({
            ...onBattlefield({}),
            activePlayerId,
        });
        expect(firings(def, turnOf("p1"), [exiled("graveyard")])).toBe(1);
        expect(firings(def, turnOf("p1"), [exiled("battlefield")])).toBe(1);
        expect(firings(def, turnOf("p1"), [exiled("hand")])).toBe(0);
        expect(firings(def, turnOf("p2"), [exiled("graveyard")])).toBe(0);
        // It is the trigger event, not an intervening "if": nothing is
        // re-checked at resolution (CR 603.4 does not apply).
        expect(def.triggeredAbilities![0].interveningIf).toBeUndefined();
    });
});

describe("Trigger Descriptor vocabulary for batch 12 (issue #12707)", () => {
    it("tapped-for-mana, self: the source's own tap for mana fires a rider that uses the stack (CR 605.1b)", () => {
        const ability = watcher({
            head: { kind: "tapped-for-mana", scope: "self" },
            effects: [
                { op: "dealDamage", amount: 1, to: { player: "controller" } },
            ],
        }).triggeredAbilities![0];
        const self = card(BEARS_ID, SOURCE);
        const tapped = (permanentId: string, forMana: boolean): GameEvent => ({
            type: "PERMANENT_TAPPED",
            permanentId,
            controllerId: "p1",
            permanentTypes: ["Creature"],
            permanentSubtypes: [],
            forMana,
        });
        const state = board({ battlefield: [self, card(BEARS_ID, "other")] });
        const fires = (event: GameEvent) => ability.matches(event, self, state);
        expect(fires(tapped(SOURCE, true))).toBe(true);
        expect(fires(tapped(SOURCE, false))).toBe(false);
        expect(fires(tapped("other", true))).toBe(false);
        // CR 605.1b — a body that adds no mana is no mana ability.
        expect(ability.manaAbility).toBeUndefined();
    });
});

describe("Trigger Descriptor vocabulary for batch 14 (issue #12709)", () => {
    const unblocked = (controllerId: string): GameEvent => ({
        type: "ATTACKER_UNBLOCKED",
        attackerId: "atk",
        attackerControllerId: controllerId,
        attackerTypes: ["Creature"],
        attackerSubtypes: [],
    });

    it("attacks-unblocked from a graveyard: the card watches its controller's unblocked attackers from there (CR 113.6b)", () => {
        const def = watcher(
            {
                head: { kind: "attacks-unblocked", scope: "yours" },
                zone: "graveyard",
                effects: DRAW,
            },
            ["Sorcery"]
        );
        const inGraveyard = () =>
            board({
                graveyard: [card(WATCHER_ID, SOURCE, { zone: "graveyard" })],
            });
        expect(firings(def, inGraveyard, [unblocked("p1")])).toBe(1);
        expect(firings(def, inGraveyard, [unblocked("p2")])).toBe(0);
    });

    it("attacks-unblocked from a graveyard folds no batch: 'one or more' there is refused, never fired per attacker (CR 603.2c)", () => {
        expect(() =>
            watcher(
                {
                    head: {
                        kind: "attacks-unblocked",
                        scope: "yours",
                        oncePerEventBatch: true,
                    },
                    zone: "graveyard",
                    effects: DRAW,
                },
                ["Sorcery"]
            )
        ).toThrow(/folds no batch/);
    });

    it("a zone on a head whose factory functions from the battlefield only is refused, never dropped (CR 113.6b)", () => {
        expect(() =>
            watcher({
                head: { kind: "tapped", scope: "self" },
                zone: "graveyard",
                effects: DRAW,
            })
        ).toThrow(/functions from the battlefield only/);
    });
});

describe("Trigger Descriptor vocabulary for batch 19 (issue #12714)", () => {
    it("a spell-cast filter's mana-value ceiling: fires at or under it, never over it or on an unknown value (CR 202.3e)", () => {
        const def = watcher({
            head: {
                kind: "spell-cast",
                scope: "any",
                filter: { manaValueAtMost: 3 },
            },
            effects: DRAW,
        });
        const state = () => board({ battlefield: [card(WATCHER_ID, SOURCE)] });
        const cast = (spellManaValue: number | undefined): GameEvent => ({
            type: "SPELL_CAST",
            casterId: "p2",
            spellInstanceId: "p2-spell",
            spellCardId: BOLT_ID,
            spellTypes: ["Instant"],
            spellSubtypes: [],
            spellColors: ["R"],
            ...(spellManaValue !== undefined ? { spellManaValue } : {}),
        });
        expect(firings(def, state, [cast(1)])).toBe(1);
        expect(firings(def, state, [cast(3)])).toBe(1);
        expect(firings(def, state, [cast(4)])).toBe(0);
        expect(firings(def, state, [cast(undefined)])).toBe(0);
    });

    it("a tapped-for-mana script choosing one colour of mana to add is a mana ability with an any-colour bonus (CR 605.1b, CR 605.4)", () => {
        const toTapper = { ref: "$event.controllerId" } as const;
        const oneOf = (colors: readonly ("W" | "U" | "B" | "R" | "G")[]) => [
            {
                op: "optionChoice" as const,
                player: toTapper,
                prompt: "Add one mana of which color?",
                modes: colors.map((color) => ({
                    id: color,
                    label: color,
                    effects: [
                        {
                            op: "addMana" as const,
                            mana: { [color]: 1 },
                            player: toTapper,
                        },
                    ],
                })),
            },
        ];
        const anyColor = watcher({
            head: { kind: "tapped-for-mana", scope: "host" },
            effects: oneOf(["W", "U", "B", "R", "G"]),
        }).triggeredAbilities![0];
        expect(anyColor.manaAbility).toBe(true);
        expect(anyColor.manaBonusForPotential).toEqual({
            appliesTo: "host",
            amount: { kind: "anyColor", count: 1 },
        });
        // Two colours are not any colour: still a mana ability, but the
        // predictive models are not told of a bonus they would overstate.
        const twoColors = watcher({
            head: { kind: "tapped-for-mana", scope: "host" },
            effects: oneOf(["R", "G"]),
        }).triggeredAbilities![0];
        expect(twoColors.manaAbility).toBe(true);
        expect(twoColors.manaBonusForPotential).toBeUndefined();
        // A choice whose modes do something other than add mana uses the stack.
        const rider = watcher({
            head: { kind: "tapped-for-mana", scope: "host" },
            effects: [
                {
                    op: "optionChoice",
                    player: toTapper,
                    prompt: "Draw?",
                    modes: [{ id: "draw", label: "Draw", effects: DRAW }],
                },
            ],
        }).triggeredAbilities![0];
        expect(rider.manaAbility).toBeUndefined();
    });
});

describe("Trigger Descriptor vocabulary for batch 20 (issue #12824)", () => {
    const THREE_MODES = ["a", "b", "c"].map((id) => ({
        id,
        label: id,
        oracleText: id,
        effects: DRAW,
    }));

    it("enters-or-attacks carries modes and how many are announced (CR 700.2b, CR 700.2)", () => {
        const def = watcher({
            head: { kind: "enters-or-attacks" },
            effects: [],
            modes: THREE_MODES,
            modeSelection: { min: 3, max: 3 },
        });
        const ability = def.triggeredAbilities![0];
        expect(ability.modes?.map((m) => m.id)).toEqual(["a", "b", "c"]);
        expect(ability.modeSelection).toEqual({ min: 3, max: 3 });
        expect(ability.effects).toBeUndefined();
        const attacked: GameEvent = {
            type: "ATTACKERS_DECLARED",
            attackingPlayerId: "p1",
            attackerIds: [SOURCE],
        };
        const state = () => onBattlefield({});
        expect(firings(def, state, [enteredSelf])).toBe(1);
        expect(firings(def, state, [attacked])).toBe(1);
    });

    it("union: halves gated differently fire through their own gate, and the union restates it as undecidable (CR 603.2)", () => {
        const def = watcher({
            head: {
                kind: "union",
                heads: [
                    {
                        kind: "spell-cast",
                        scope: "you",
                        filter: { excludeTypes: ["Creature"] },
                    },
                    { kind: "card-drawn", scope: "your", nthDrawThisTurn: 3 },
                ],
            },
            effects: DRAW,
        });
        expect(def.triggeredAbilities![0].gate).toEqual({ undecidable: true });
        const cast = (spellTypes: CardType[]): GameEvent => ({
            type: "SPELL_CAST",
            casterId: "p1",
            spellInstanceId: "spell",
            spellCardId: BOLT_ID,
            spellTypes,
            spellSubtypes: [],
            spellColors: ["R"],
        });
        const drawn = (drawIndexThisTurn: number): GameEvent => ({
            type: "CARD_DRAWN",
            playerId: "p1",
            count: 1,
            drawIndexThisTurn,
            isTurnBasedDrawStepDraw: false,
        });
        const state = () => onBattlefield({});
        expect(firings(def, state, [cast(["Instant"])])).toBe(1);
        expect(firings(def, state, [cast(["Creature"])])).toBe(0);
        expect(firings(def, state, [drawn(2)])).toBe(1);
        expect(firings(def, state, [drawn(1)])).toBe(0);
    });

    // CR 701.8a — "whenever a spell or ability an opponent controls destroys a
    // noncreature permanent you control" (issue #12815).
    it("left destroyedBy: only a destruction an opponent's spell or ability caused fires it (CR 701.8a)", () => {
        const def = watcher(
            {
                head: {
                    kind: "left",
                    scope: "yours",
                    filter: { excludeTypes: ["Creature"] },
                    destroyedBy: "opponent",
                },
                effects: DRAW,
            },
            ["Enchantment"]
        );
        const state = () => onBattlefield({});
        const gone = (
            how: Pick<PermanentLeftEvent, "cause" | "causerControllerId">
        ): GameEvent => ({
            type: "PERMANENT_LEFT",
            instanceId: "gone",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Artifact"],
            wasAura: false,
            toZone: "graveyard",
            ...how,
        });
        const by = (
            cause: PermanentLeftEvent["cause"],
            causerControllerId?: string
        ) => firings(def, state, [gone({ cause, causerControllerId })]);
        expect(by("destroy", "p2")).toBe(1);
        // Not by an opponent: the controller's own spell, or no spell or
        // ability at all (CR 704.5g, the state-based destruction).
        expect(by("destroy", "p1")).toBe(0);
        expect(by("destroy")).toBe(0);
        // CR 701.8b — an opponent's spell that did not destroy it.
        expect(by("sacrifice", "p2")).toBe(0);
        expect(by(undefined, "p2")).toBe(0);
    });

    it("refuses a mode count with no modes to count (CR 700.2)", () => {
        expect(() =>
            watcher({
                head: { kind: "entered", scope: "self" },
                effects: DRAW,
                modeSelection: { min: 2, max: 2 },
            })
        ).toThrow(/modeSelection/);
    });
});
