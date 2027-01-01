// The Trigger Head carries every argument its factory accepts (ADR 0182 §3).
//
// Each widened head parameter is driven once, table-driven, through the
// EXPANDED ability's answer to an event: the descriptor goes through
// `expandCompiledTriggers` (the one expansion seam), the card sits on the
// battlefield, and the real trigger scan (`collectTriggers`) says how many
// times it fires. No case asserts a descriptor field.

import { describe, expect, it } from "vitest";
import { collectTriggers } from "../../gre/triggers";
import type { CardInstanceState, GameState } from "../../gre/state";
import {
    expandCompiledTriggers,
    type TriggerCondition,
    type TriggerDescriptor,
    type TriggerHead,
} from "../compiledTriggers";
import { getDefinition, withTemporaryDefinition } from "../index";
import type {
    AbilityMode,
    CardDefinition,
    CardMilledEvent,
    CardType,
    DamageDealtEvent,
    GameEvent,
    PermanentLeftEvent,
    PermanentTappedEvent,
    SpellKickedEvent,
    TargetRequirement,
} from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

// Grizzly Bears, through the registry seam (ADR 0114).
const BEARS_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const WATCHER_ID = "test-9774-head-watcher";
const ABILITY_ID = "test-9774-head";
const SOURCE = "src";

interface Extra {
    readonly maxTriggersPerTurn?: number;
    readonly condition?: TriggerCondition;
    readonly zone?: "graveyard";
}

/** A Bears carrying ONE descriptor, expanded through the seam. */
function watcher(head: TriggerHead, extra: Extra): CardDefinition {
    return expandCompiledTriggers({
        ...getDefinition(BEARS_ID),
        id: WATCHER_ID,
        name: "Head Watcher",
        triggerDescriptors: [
            {
                id: ABILITY_ID,
                oracleText: "test head",
                head,
                ...extra,
                effects: [{ op: "draw", player: "controller", count: 1 }],
            },
        ],
    });
}

function board(source: Partial<CardInstanceState>): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(WATCHER_ID, {
                        id: SOURCE,
                        controllerId: "p1",
                        ...source,
                    }),
                    makeInstance(BEARS_ID, {
                        id: "my-bear",
                        controllerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(BEARS_ID, {
                        id: "opp-bear",
                        controllerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

function firings(
    head: TriggerHead,
    events: GameEvent[],
    extra: Extra = {},
    source: Partial<CardInstanceState> = {}
): number {
    return withTemporaryDefinition(
        watcher(head, extra),
        () =>
            collectTriggers(board(source), events).filter(
                (item) => item.triggeredAbilityId === ABILITY_ID
            ).length
    );
}

const tapped = (
    permanentId: string,
    controllerId: string,
    types: CardType[]
): PermanentTappedEvent => ({
    type: "PERMANENT_TAPPED",
    permanentId,
    controllerId,
    permanentTypes: types,
    permanentSubtypes: [],
    forMana: false,
});

const kicked = (
    casterId: string,
    spellTypes: CardType[] = ["Creature"]
): SpellKickedEvent => ({
    type: "SPELL_KICKED",
    casterId,
    spellInstanceId: `spell-${casterId}`,
    spellCardId: "kicked-spell",
    kickerId: "kicker",
    spellTypes,
    spellSubtypes: [],
    spellColors: ["G"],
});

const milled = (
    ownerId: string,
    types: CardType[] = ["Creature"],
    cardInstanceId = `milled-${ownerId}-${types.join("")}`
): CardMilledEvent => ({
    type: "CARD_MILLED",
    ownerId,
    cardInstanceId,
    types,
});

const left = (
    controllerId: string,
    toZone: PermanentLeftEvent["toZone"],
    cause?: PermanentLeftEvent["cause"]
): PermanentLeftEvent => ({
    type: "PERMANENT_LEFT",
    instanceId: `gone-${controllerId}`,
    controllerId,
    ownerId: controllerId,
    types: ["Creature"],
    wasAura: false,
    toZone,
    ...(cause !== undefined ? { cause } : {}),
});

const damage = (
    sourceControllerId: string,
    target: DamageDealtEvent["target"],
    isCombat = false
): DamageDealtEvent => ({
    type: "DAMAGE_DEALT",
    sourceInstanceId: `dealer-${sourceControllerId}`,
    sourceControllerId,
    target,
    amount: 2,
    isCombat,
    sourceColors: ["R"],
    sourceTypes: ["Creature"],
    sourceSubtypes: [],
    sourceStaticAbilities: [],
});

const died = (id: string): GameEvent => ({
    type: "CREATURE_DIED",
    creatureInstanceId: id,
    creatureControllerId: "p2",
    creatureOwnerId: "p2",
    creatureTypes: ["Creature"],
    damagedBySources: [],
    creaturePower: 2,
    creatureToughness: 2,
});

const drawn = (playerId: string): GameEvent => ({
    type: "CARD_DRAWN",
    playerId,
    count: 1,
    isTurnBasedDrawStepDraw: false,
});

/** CR 504.1 — the draw step's turn-based draw. */
const drawStepDrawn = (playerId: string): GameEvent => ({
    type: "CARD_DRAWN",
    playerId,
    count: 1,
    isTurnBasedDrawStepDraw: true,
});

const discarded = (playerId: string, cardInstanceId: string): GameEvent => ({
    type: "CARD_DISCARDED",
    playerId,
    cardInstanceId,
});

const lifeLost = (playerId: string): GameEvent => ({
    type: "LIFE_LOST",
    playerId,
    amount: 1,
    fromDamage: false,
});

const untapped = (
    permanentId: string,
    controllerId: string,
    types: CardType[]
): GameEvent => ({
    type: "PERMANENT_UNTAPPED",
    permanentId,
    controllerId,
    permanentTypes: types,
    permanentSubtypes: [],
});

const tokens = (controllerId: string, types: CardType[]): GameEvent => ({
    type: "TOKENS_CREATED",
    controllerId,
    count: 1,
    types,
    subtypes: [],
});

const exiled = (
    ownerId: string,
    fromZone: "library" | "graveyard" | "hand"
): GameEvent => ({
    type: "CARDS_EXILED",
    cards: [{ cardInstanceId: `x-${ownerId}`, fromZone, ownerId }],
});

const intoLibrary = (ownerId: string): GameEvent => ({
    type: "CARDS_PUT_INTO_LIBRARY",
    cards: [{ cardInstanceId: `l-${ownerId}`, fromZone: "hand", ownerId }],
});

const leftGraveyard = (ownerId: string, types: CardType[]): GameEvent => ({
    type: "CARD_LEFT_GRAVEYARD",
    ownerId,
    cardInstanceId: `g-${ownerId}`,
    toZone: "exile",
    types,
});

const activated = (
    permanentId: string,
    controllerId: string,
    types: CardType[],
    loyaltyAbility = false
): GameEvent => ({
    type: "ABILITY_ACTIVATED",
    permanentId,
    controllerId,
    permanentTypes: types,
    permanentSubtypes: [],
    abilityId: "a",
    loyaltyAbility,
});

const counterAdded = (
    instanceId: string,
    controllerId: string,
    counterType: string,
    types: CardType[],
    placedBy?: string,
    placement: {
        readonly added?: number;
        readonly total?: number;
        readonly byTriggeredAbilityId?: string;
    } = {}
): GameEvent => ({
    type: "COUNTER_ADDED",
    instanceId,
    controllerId,
    counterType,
    added: placement.added ?? 1,
    total: placement.total ?? 1,
    types,
    subtypes: [],
    ...(placedBy !== undefined ? { placedBy } : {}),
    ...(placement.byTriggeredAbilityId !== undefined
        ? { byTriggeredAbilityId: placement.byTriggeredAbilityId }
        : {}),
});

const STATE_CHECK: GameEvent = { type: "STATE_CHECK" };

/** One BLOCKERS_CONFIRMED per blocking creature (CR 509.3d: "once for each
 *  creature that blocks"): `blockerId` blocks the source. */
const blockedBy = (blockerId: string): GameEvent => ({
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

/** CR 115.1 — one BECAME_TARGET per target, by an opponent's spell. */
const targetedByOpponent = (id: string): GameEvent => ({
    type: "BECAME_TARGET",
    sourceKind: "spell",
    target: { type: "permanent", id },
    targetControllerId: "p1",
    sourceControllerId: "p2",
    sourceInstanceId: "opp-spell",
});

/** CR 115.1 — one BECAME_TARGET naming `id`, announced by a `sourceKind`
 *  stack object `sourceControllerId` controls, `targetControllerId` the
 *  targeted permanent's controller. */
const targeted = (
    id: string,
    sourceKind:
        | "spell"
        | "activated-ability"
        | "triggered-ability"
        | "spell-new-target",
    targetControllerId = "p1",
    sourceControllerId = "p2"
): GameEvent => ({
    type: "BECAME_TARGET",
    sourceKind,
    target: { type: "permanent", id },
    targetControllerId,
    sourceControllerId,
    sourceInstanceId: "stack-obj",
});

/** CR 115.1 — a player named as a target, by `sourceControllerId`'s spell. */
const playerTargeted = (
    playerId: string,
    sourceControllerId = "p2"
): GameEvent => ({
    type: "BECAME_TARGET",
    sourceKind: "spell",
    target: { type: "player", id: playerId },
    targetControllerId: playerId,
    sourceControllerId,
    sourceInstanceId: "stack-obj",
});

const entered = (id: string): GameEvent => ({
    type: "PERMANENT_ENTERED",
    instanceId: id,
    controllerId: "p1",
    types: ["Creature"],
});

/** CR 305.1 — a land entering under p1: played as the special action, or put
 *  onto the battlefield by an effect. */
const landEntered = (id: string, played: boolean): GameEvent => ({
    type: "PERMANENT_ENTERED",
    instanceId: id,
    controllerId: "p1",
    types: ["Land"],
    ...(played ? { wasPlayed: true } : {}),
});

/** CR 400.3 — `id` entering under p1, from a graveyard or not; `cast` is a
 *  permanent spell cast from there (CR 601.2a), which enters from the stack. */
const enteredFrom = (
    id: string,
    fromGraveyard: boolean,
    cast = false
): GameEvent => ({
    type: "PERMANENT_ENTERED",
    instanceId: id,
    controllerId: "p1",
    types: ["Creature"],
    ...(fromGraveyard ? { enteredFromGraveyard: true } : {}),
    ...(cast ? { wasCast: true } : {}),
});

/** CR 208.1 — a creature entering under p1 with this effective P/T. */
const enteredSized = (
    id: string,
    power: number,
    toughness: number
): GameEvent => ({
    type: "PERMANENT_ENTERED",
    instanceId: id,
    controllerId: "p1",
    types: ["Creature"],
    power,
    toughness,
});

/** CR 701.37a — `id` became monstrous under `controllerId`. */
const monstrous = (id: string, controllerId = "p1"): GameEvent => ({
    type: "PERMANENT_BECAME_MONSTROUS",
    instanceId: id,
    controllerId,
    count: 3,
    types: ["Creature"],
    subtypes: [],
});

interface Case {
    readonly name: string;
    readonly head: TriggerHead;
    readonly extra?: Extra;
    readonly source?: Partial<CardInstanceState>;
    /** [events, firings] pairs: what fires, and what the widening excludes. */
    readonly answers: ReadonlyArray<readonly [GameEvent[], number]>;
}

const CASES: readonly Case[] = [
    {
        name: "tapped: an opponents scope and a Land filter (CR 701.26a)",
        head: { kind: "tapped", scope: "opponents", filter: { types: "Land" } },
        answers: [
            [[tapped("opp-land", "p2", ["Land"])], 1],
            [[tapped("my-land", "p1", ["Land"])], 0],
            [[tapped("opp-bear", "p2", ["Creature"])], 0],
        ],
    },
    {
        name: "left: an opponents scope with no zone (CR 603.6c)",
        head: {
            kind: "left",
            scope: "opponents",
            filter: { types: "Creature" },
        },
        answers: [
            [[left("p2", "exile")], 1],
            [[left("p1", "exile")], 0],
        ],
    },
    {
        name: "left: any scope narrowed to the hand (CR 603.6c)",
        head: { kind: "left", scope: "any", toZone: ["hand"] },
        answers: [
            [[left("p1", "hand")], 1],
            [[left("p2", "graveyard")], 0],
        ],
    },
    {
        name: "sacrificed: an opponents scope (CR 701.21a)",
        head: { kind: "sacrificed", scope: "opponents" },
        answers: [
            [[left("p2", "graveyard", "sacrifice")], 1],
            [[left("p2", "graveyard", "destroy")], 0],
            [[left("p1", "graveyard", "sacrifice")], 0],
        ],
    },
    {
        name: "damage-taken: a permanent recipient by filter (CR 120.3)",
        head: {
            kind: "damage-taken",
            scope: "permanent",
            filter: { types: "Creature", controllerRelation: "opponents" },
        },
        answers: [
            [[damage("p1", { type: "permanent", id: "opp-bear" })], 1],
            [[damage("p1", { type: "permanent", id: "my-bear" })], 0],
        ],
    },
    {
        name: "damage-taken: a player recipient (CR 120.3)",
        head: {
            kind: "damage-taken",
            scope: "player",
            player: { relation: "you" },
        },
        answers: [
            [[damage("p2", { type: "player", id: "p1" })], 1],
            [[damage("p1", { type: "player", id: "p2" })], 0],
        ],
    },
    {
        name: "damage-taken: any recipient, combat damage from an opponent's source (CR 510.2)",
        head: {
            kind: "damage-taken",
            scope: "any",
            source: "opponents",
            combat: true,
        },
        answers: [
            [[damage("p2", { type: "player", id: "p1" }, true)], 1],
            [[damage("p2", { type: "player", id: "p1" }, false)], 0],
            [[damage("p1", { type: "player", id: "p2" }, true)], 0],
        ],
    },
    {
        name: "damage-taken: a dealer filtered by colour (CR 120.3)",
        head: {
            kind: "damage-taken",
            scope: "any",
            sourceFilter: { colors: "G" },
        },
        answers: [[[damage("p2", { type: "player", id: "p1" })], 0]],
    },
    {
        name: "damage-taken: a dealer of the filtered colour (CR 120.3)",
        head: {
            kind: "damage-taken",
            scope: "any",
            sourceFilter: { colors: "R" },
        },
        answers: [[[damage("p2", { type: "player", id: "p1" })], 1]],
    },
    {
        name: "damage-dealt: a source an opponent controls (CR 120.3)",
        head: {
            kind: "damage-dealt",
            source: "opponents",
            recipient: "player",
        },
        answers: [
            [[damage("p2", { type: "player", id: "p1" })], 1],
            [[damage("p1", { type: "player", id: "p2" })], 0],
        ],
    },
    {
        name: "library-searched: you search (CR 701.23a)",
        head: { kind: "library-searched", scope: "you" },
        answers: [
            [
                [
                    {
                        type: "LIBRARY_SEARCHED",
                        playerId: "p1",
                        libraryOwnerId: "p1",
                    },
                ],
                1,
            ],
            [
                [
                    {
                        type: "LIBRARY_SEARCHED",
                        playerId: "p2",
                        libraryOwnerId: "p2",
                    },
                ],
                0,
            ],
        ],
    },
    {
        name: "gift-given: an opponent gives a gift (CR 702.174c)",
        head: { kind: "gift-given", scope: "opponents" },
        answers: [
            [[{ type: "GIFT_GIVEN", playerId: "p2" }], 1],
            [[{ type: "GIFT_GIVEN", playerId: "p1" }], 0],
        ],
    },
    {
        name: "spell-kicked: any player's kick fires it, one firing per kick (CR 702.33d)",
        head: { kind: "spell-kicked", scope: "any" },
        answers: [
            [[kicked("p1")], 1],
            [[kicked("p2")], 1],
            // CR 702.33d — Multikicker: three kicks, three events, three firings.
            [[kicked("p1"), kicked("p1"), kicked("p1")], 3],
            [
                [
                    {
                        type: "SPELL_CAST",
                        casterId: "p1",
                    } as unknown as GameEvent,
                ],
                0,
            ],
        ],
    },
    {
        name: "spell-kicked: you kick (CR 702.33d + CR 109.5)",
        head: { kind: "spell-kicked", scope: "you" },
        answers: [
            [[kicked("p1")], 1],
            [[kicked("p2")], 0],
        ],
    },
    {
        name: "spell-kicked: an opponent kicks (CR 702.33d + CR 109.5)",
        head: { kind: "spell-kicked", scope: "opponents" },
        answers: [
            [[kicked("p2")], 1],
            [[kicked("p1")], 0],
        ],
    },
    {
        name: "spell-kicked: the shared spell filter narrows the kicked spell (CR 702.33d)",
        head: {
            kind: "spell-kicked",
            scope: "any",
            filter: { types: "Creature" },
        },
        answers: [
            [[kicked("p1", ["Creature"])], 1],
            [[kicked("p2", ["Sorcery"])], 0],
        ],
    },
    {
        name: "card-milled: any player's mill fires it, one firing per card (CR 701.17a)",
        head: { kind: "card-milled", scope: "any" },
        answers: [
            [[milled("p1")], 1],
            [[milled("p2")], 1],
            [[milled("p1", ["Creature"]), milled("p1", ["Land"])], 2],
            [
                [
                    {
                        type: "CARD_DISCARDED",
                        playerId: "p1",
                        cardInstanceId: "d1",
                    } as unknown as GameEvent,
                ],
                0,
            ],
        ],
    },
    {
        name: "card-milled: you mill — the milled card's owner is the miller (CR 701.17a + CR 109.5)",
        head: { kind: "card-milled", scope: "yours" },
        answers: [
            [[milled("p1")], 1],
            [[milled("p2")], 0],
        ],
    },
    {
        name: "card-milled: an opponent mills (CR 701.17a + CR 109.5)",
        head: { kind: "card-milled", scope: "opponents" },
        answers: [
            [[milled("p2")], 1],
            [[milled("p1")], 0],
        ],
    },
    {
        name: "card-milled: the type filter narrows the milled card (CR 205.2a)",
        head: {
            kind: "card-milled",
            scope: "any",
            filter: { excludeTypes: ["Land"] },
        },
        answers: [
            [[milled("p2", ["Creature"])], 1],
            [[milled("p2", ["Land"])], 0],
        ],
    },
    {
        name: "card-milled: one or more milled is one firing per batch (CR 603.2c)",
        head: {
            kind: "card-milled",
            scope: "any",
            filter: { types: ["Creature"] },
            oncePerEventBatch: true,
        },
        answers: [
            [[milled("p1"), milled("p2")], 1],
            [[milled("p1", ["Land"]), milled("p2", ["Land"])], 0],
        ],
    },
    {
        name: "became-attached: no host type is any host (CR 701.3a)",
        head: { kind: "became-attached" },
        answers: [
            [
                [
                    {
                        type: "PERMANENT_ATTACHED",
                        attachmentId: SOURCE,
                        controllerId: "p1",
                        host: { type: "permanent", id: "my-land" },
                        hostTypes: ["Land"],
                    },
                ],
                1,
            ],
        ],
    },
    {
        name: "became-attached: a host type narrows the host (CR 701.3a)",
        head: { kind: "became-attached", hostType: "Creature" },
        answers: [
            [
                [
                    {
                        type: "PERMANENT_ATTACHED",
                        attachmentId: SOURCE,
                        controllerId: "p1",
                        host: { type: "permanent", id: "my-land" },
                        hostTypes: ["Land"],
                    },
                ],
                0,
            ],
        ],
    },
    {
        name: "died: one or more die is one firing per batch (CR 603.2c)",
        head: { kind: "died", scope: "opponents", oncePerEventBatch: true },
        answers: [[[died("a"), died("b")], 1]],
    },
    {
        name: "died: without the batch flag each death fires (CR 603.2c)",
        head: { kind: "died", scope: "opponents" },
        answers: [[[died("a"), died("b")], 2]],
    },
    {
        name: "died: a per-turn cap stops it at the cap (CR 603.2)",
        head: { kind: "died", scope: "opponents", oncePerEventBatch: true },
        extra: { maxTriggersPerTurn: 1 },
        source: { triggersThisTurn: { [ABILITY_ID]: 1 } },
        answers: [[[died("a")], 0]],
    },
    {
        name: "died: under the cap it fires (CR 603.2)",
        head: { kind: "died", scope: "opponents", oncePerEventBatch: true },
        extra: { maxTriggersPerTurn: 2 },
        source: { triggersThisTurn: { [ABILITY_ID]: 1 } },
        answers: [[[died("a")], 1]],
    },
    {
        name: "left: one or more leave is one firing per batch (CR 603.2c)",
        head: {
            kind: "left",
            scope: "opponents",
            toZone: ["exile", "hand", "library"],
            oncePerEventBatch: true,
        },
        answers: [
            [
                [
                    { ...left("p2", "exile"), instanceId: "gone-a" },
                    { ...left("p2", "hand"), instanceId: "gone-b" },
                ],
                1,
            ],
            [[left("p2", "graveyard")], 0],
        ],
    },
    {
        name: "left: without the batch flag each departure fires (CR 603.2c)",
        head: {
            kind: "left",
            scope: "opponents",
            toZone: ["exile", "hand", "library"],
        },
        answers: [
            [
                [
                    { ...left("p2", "exile"), instanceId: "gone-a" },
                    { ...left("p2", "hand"), instanceId: "gone-b" },
                ],
                2,
            ],
        ],
    },
    {
        name: "blocks-or-becomes-blocked: by one or more creatures is one firing per batch (CR 603.2c)",
        head: {
            kind: "blocks-or-becomes-blocked",
            perPair: true,
            oncePerEventBatch: true,
        },
        answers: [[[blockedBy("b1"), blockedBy("b2")], 1]],
    },
    {
        name: "blocks-or-becomes-blocked: without the batch flag each pair fires (CR 509.3d)",
        head: { kind: "blocks-or-becomes-blocked", perPair: true },
        answers: [[[blockedBy("b1"), blockedBy("b2")], 2]],
    },
    {
        name: "became-target: one or more of yours targeted is one firing per batch (CR 603.2c)",
        head: {
            kind: "became-target",
            scope: "yours",
            by: "opponent",
            oncePerEventBatch: true,
        },
        answers: [
            [[targetedByOpponent(SOURCE), targetedByOpponent("my-bear")], 1],
        ],
    },
    {
        name: "became-target: a spell only, never an ability (CR 603.2, CR 115.1)",
        head: { kind: "became-target", sourceKind: "spell" },
        answers: [
            [[targeted(SOURCE, "spell")], 1],
            [[targeted(SOURCE, "spell-new-target")], 1],
            [[targeted(SOURCE, "activated-ability")], 0],
            [[targeted(SOURCE, "triggered-ability")], 0],
            [[targeted("my-bear", "spell")], 0],
        ],
    },
    {
        name: "became-target: another permanent you control, by an opponent (CR 109.4, CR 603.2)",
        head: { kind: "became-target", scope: "another-yours", by: "opponent" },
        answers: [
            [[targeted("my-land", "activated-ability")], 1],
            [[targeted("my-bear", "spell")], 1],
            [[targeted(SOURCE, "spell")], 0],
            [[targeted("opp-bear", "spell", "p2")], 0],
            [[targeted("my-bear", "spell", "p1", "p1")], 0],
        ],
    },
    {
        name: "became-target: you or a permanent you control, by an opponent (CR 115.1, CR 109.5, CR 603.2c)",
        head: { kind: "became-target", scope: "you-or-yours", by: "opponent" },
        answers: [
            [[playerTargeted("p1")], 1],
            [[targeted(SOURCE, "spell")], 1],
            [[targeted("my-land", "activated-ability")], 1],
            [[playerTargeted("p2")], 0],
            [[targeted("opp-bear", "spell", "p2")], 0],
            [[playerTargeted("p1", "p1")], 0],
            [[targeted("my-bear", "spell", "p1", "p1")], 0],
            // One spell naming the player and two of their permanents.
            [
                [
                    playerTargeted("p1"),
                    targeted("my-bear", "spell"),
                    targeted("my-land", "spell"),
                    targeted("opp-bear", "spell", "p2"),
                ],
                3,
            ],
        ],
    },
    {
        name: "became-target: no other scope takes a player target (CR 115.1)",
        head: { kind: "became-target", scope: "another-yours" },
        answers: [[[playerTargeted("p1")], 0]],
    },
    {
        name: "became-target: without the batch flag each target fires (CR 603.2)",
        head: { kind: "became-target", scope: "yours", by: "opponent" },
        answers: [
            [[targetedByOpponent(SOURCE), targetedByOpponent("my-bear")], 2],
        ],
    },
    {
        name: "spell-cast: a copy fires it too (CR 707.10)",
        head: { kind: "spell-cast", scope: "you", alsoOnCopy: true },
        answers: [
            [
                [
                    {
                        type: "SPELL_COPIED",
                        copierId: "p1",
                        spellInstanceId: "copy",
                        originalSpellInstanceId: "orig",
                        spellCardId: BEARS_ID,
                        spellTypes: ["Instant"],
                        spellSubtypes: [],
                        spellColors: ["R"],
                        fromCastCopyTrigger: false,
                    },
                ],
                1,
            ],
        ],
    },
    {
        name: "spell-cast: under the cap it fires (CR 603.2)",
        head: { kind: "spell-cast", scope: "you" },
        extra: { maxTriggersPerTurn: 2 },
        source: { triggersThisTurn: { [ABILITY_ID]: 1 } },
        answers: [
            [
                [
                    {
                        type: "SPELL_CAST",
                        casterId: "p1",
                        spellInstanceId: "cast",
                        spellCardId: BEARS_ID,
                        spellTypes: ["Creature"],
                        spellSubtypes: ["Bear"],
                        spellColors: ["G"],
                    } as unknown as GameEvent,
                ],
                1,
            ],
        ],
    },
    {
        name: "spell-cast: a per-turn cap stops it at the cap (CR 603.2)",
        head: { kind: "spell-cast", scope: "you" },
        extra: { maxTriggersPerTurn: 1 },
        source: { triggersThisTurn: { [ABILITY_ID]: 1 } },
        answers: [
            [
                [
                    {
                        type: "SPELL_CAST",
                        casterId: "p1",
                        spellInstanceId: "cast",
                        spellCardId: BEARS_ID,
                        spellTypes: ["Creature"],
                        spellSubtypes: ["Bear"],
                        spellColors: ["G"],
                    } as unknown as GameEvent,
                ],
                0,
            ],
        ],
    },
    {
        name: "entered: a per-turn cap stops it at the cap (CR 603.2)",
        head: { kind: "entered", scope: "another-yours" },
        extra: { maxTriggersPerTurn: 1 },
        source: { triggersThisTurn: { [ABILITY_ID]: 1 } },
        answers: [[[entered("new")], 0]],
    },
    {
        name: "entered: under the cap it fires (CR 603.2)",
        head: { kind: "entered", scope: "another-yours" },
        extra: { maxTriggersPerTurn: 2 },
        source: { triggersThisTurn: { [ABILITY_ID]: 1 } },
        answers: [[[entered("new")], 1]],
    },
    {
        name: "entered: played — a land played, never one an effect puts there (CR 305.1)",
        head: {
            kind: "entered",
            scope: "another-yours",
            filter: { types: "Land" },
            played: true,
        },
        answers: [
            [[landEntered("new-land", true)], 1],
            [[landEntered("new-land", false)], 0],
        ],
    },
    {
        name: "entered: from your graveyard — straight out of one, not cast from it (CR 400.3, CR 601.2a)",
        head: { kind: "entered", scope: "self", fromGraveyard: "yours" },
        answers: [
            [[enteredFrom(SOURCE, true)], 1],
            [[enteredFrom(SOURCE, false)], 0],
            [[enteredFrom(SOURCE, true, true)], 0],
        ],
    },
    {
        name: "entered: from your graveyard — a card you do not own came from another's (CR 400.3)",
        head: { kind: "entered", scope: "self", fromGraveyard: "yours" },
        source: { ownerId: "p2" },
        answers: [[[enteredFrom(SOURCE, true)], 0]],
    },
    {
        name: "entered: a toughness ceiling in the filter — a 1/1, not a 1/2 (CR 208.1)",
        head: {
            kind: "entered",
            scope: "yours",
            filter: {
                types: "Creature",
                powerAtLeast: 1,
                powerAtMost: 1,
                toughnessAtLeast: 1,
                toughnessAtMost: 1,
            },
        },
        answers: [
            [[enteredSized("new", 1, 1)], 1],
            [[enteredSized("new", 1, 2)], 0],
            [[enteredSized("new", 2, 1)], 0],
        ],
    },
    {
        name: "attacks: under the cap it fires (CR 603.2)",
        head: { kind: "attacks", scope: "self" },
        extra: { maxTriggersPerTurn: 2 },
        source: { triggersThisTurn: { [ABILITY_ID]: 1 } },
        answers: [
            [
                [
                    {
                        type: "ATTACKERS_DECLARED",
                        attackingPlayerId: "p1",
                        attackerIds: [SOURCE],
                    },
                ],
                1,
            ],
        ],
    },
    {
        name: "attacks: a per-turn cap stops it at the cap (CR 603.2)",
        head: { kind: "attacks", scope: "self" },
        extra: { maxTriggersPerTurn: 1 },
        source: { triggersThisTurn: { [ABILITY_ID]: 1 } },
        answers: [
            [
                [
                    {
                        type: "ATTACKERS_DECLARED",
                        attackingPlayerId: "p1",
                        attackerIds: [SOURCE],
                    },
                ],
                0,
            ],
        ],
    },
    {
        name: "card-drawn: an opponent draws, once per card (CR 121.1)",
        head: { kind: "card-drawn", scope: "opponents" },
        answers: [
            [[drawn("p2"), drawn("p2")], 2],
            [[drawn("p1")], 0],
        ],
    },
    {
        name: "card-drawn: the draw step's turn-based draw is excepted (CR 504.1)",
        head: {
            kind: "card-drawn",
            scope: "opponents",
            exceptTurnBasedDraw: true,
        },
        answers: [
            [[drawStepDrawn("p2")], 0],
            [[drawStepDrawn("p2"), drawn("p2")], 1],
            [[drawn("p1")], 0],
        ],
    },
    {
        name: "card-discarded: you discard, once per card (CR 701.9)",
        head: { kind: "card-discarded", scope: "your" },
        answers: [
            [[discarded("p1", "a"), discarded("p1", "b")], 2],
            [[discarded("p2", "a")], 0],
        ],
    },
    {
        name: "card-discarded: one or more cards is one firing per batch (CR 603.2c)",
        head: {
            kind: "card-discarded",
            scope: "your",
            oncePerEventBatch: true,
        },
        answers: [[[discarded("p1", "a"), discarded("p1", "b")], 1]],
    },
    {
        name: "life-lost: an opponent loses life (CR 119.3)",
        head: { kind: "life-lost", scope: "opponents" },
        answers: [
            [[lifeLost("p2")], 1],
            [[lifeLost("p1")], 0],
        ],
    },
    {
        name: "untapped: a land you control untaps (CR 701.26b)",
        head: { kind: "untapped", scope: "yours", filter: { types: "Land" } },
        answers: [
            [[untapped("my-land", "p1", ["Land"])], 1],
            [[untapped("opp-land", "p2", ["Land"])], 0],
            [[untapped("my-bear", "p1", ["Creature"])], 0],
        ],
    },
    {
        name: "tokens-created: an opponent creates a creature token (CR 111.1)",
        head: {
            kind: "tokens-created",
            scope: "opponents",
            filter: { types: "Creature" },
        },
        answers: [
            [[tokens("p2", ["Creature"])], 1],
            [[tokens("p2", ["Artifact"])], 0],
            [[tokens("p1", ["Creature"])], 0],
        ],
    },
    {
        name: "cards-exiled: cards you own exiled from your graveyard (CR 406.2)",
        head: { kind: "cards-exiled", scope: "you", fromZones: ["graveyard"] },
        answers: [
            [[exiled("p1", "graveyard")], 1],
            [[exiled("p1", "library")], 0],
            [[exiled("p2", "graveyard")], 0],
        ],
    },
    {
        name: "cards-put-into-library: an opponent's library (CR 401.4)",
        head: { kind: "cards-put-into-library", scope: "opponents" },
        answers: [
            [[intoLibrary("p2")], 1],
            [[intoLibrary("p1")], 0],
        ],
    },
    {
        name: "card-left-graveyard: a creature card leaves your graveyard (CR 404.1)",
        head: {
            kind: "card-left-graveyard",
            graveyard: "yours",
            cardTypes: ["Creature"],
        },
        answers: [
            [[leftGraveyard("p1", ["Creature"])], 1],
            [[leftGraveyard("p1", ["Land"])], 0],
            [[leftGraveyard("p2", ["Creature"])], 0],
        ],
    },
    {
        name: "ability-activated: an artifact an opponent controls (CR 602.2)",
        head: {
            kind: "ability-activated",
            scope: "opponents",
            filter: { types: "Artifact" },
        },
        answers: [
            [[activated("opp-rock", "p2", ["Artifact"])], 1],
            [[activated("opp-bear", "p2", ["Creature"])], 0],
            [[activated("my-rock", "p1", ["Artifact"])], 0],
        ],
    },
    {
        name: "ability-activated: loyalty abilities only (CR 606.2)",
        head: { kind: "ability-activated", scope: "any", loyaltyAbility: true },
        answers: [
            [[activated("pw", "p2", ["Planeswalker"], true)], 1],
            [[activated("pw", "p2", ["Planeswalker"], false)], 0],
        ],
    },
    {
        name: "counter-added: any counter on an opponent's creature, whoever puts it (CR 122.1)",
        head: {
            kind: "counter-added",
            scope: "opponents",
            filter: { types: "Creature" },
        },
        answers: [
            [[counterAdded("opp-bear", "p2", "-1/-1", ["Creature"])], 1],
            [[counterAdded("opp-bear", "p2", "+1/+1", ["Creature"], "p1")], 1],
            [[counterAdded("opp-land", "p2", "+1/+1", ["Land"])], 0],
            [[counterAdded("my-bear", "p1", "+1/+1", ["Creature"])], 0],
        ],
    },
    {
        name: "counter-added: a counter type you put (CR 122.6)",
        head: {
            kind: "counter-added",
            scope: "any",
            counterType: "+1/+1",
            placedBy: "you",
        },
        answers: [
            [[counterAdded("opp-bear", "p2", "+1/+1", ["Creature"], "p1")], 1],
            [[counterAdded("opp-bear", "p2", "+1/+1", ["Creature"], "p2")], 0],
            [[counterAdded("opp-bear", "p2", "-1/-1", ["Creature"], "p1")], 0],
        ],
    },
    {
        name: "counter-added: the placement crosses a listed count (CR 715.2b)",
        head: {
            kind: "counter-added",
            scope: "self",
            counterType: "lore",
            crosses: [2, 4],
        },
        answers: [
            // 1 → 2 crosses 2; 0 → 3 crosses 2; 3 → 4 crosses 4.
            [
                [
                    counterAdded(SOURCE, "p1", "lore", ["Enchantment"], "p1", {
                        added: 1,
                        total: 2,
                    }),
                ],
                1,
            ],
            [
                [
                    counterAdded(SOURCE, "p1", "lore", ["Enchantment"], "p1", {
                        added: 3,
                        total: 3,
                    }),
                ],
                1,
            ],
            [
                [
                    counterAdded(SOURCE, "p1", "lore", ["Enchantment"], "p1", {
                        added: 1,
                        total: 4,
                    }),
                ],
                1,
            ],
            // 2 → 3 crosses neither; 0 → 1 is below both; 4 → 5 is past both.
            [
                [
                    counterAdded(SOURCE, "p1", "lore", ["Enchantment"], "p1", {
                        added: 1,
                        total: 3,
                    }),
                ],
                0,
            ],
            [
                [
                    counterAdded(SOURCE, "p1", "lore", ["Enchantment"], "p1", {
                        added: 1,
                        total: 1,
                    }),
                ],
                0,
            ],
            [
                [
                    counterAdded(SOURCE, "p1", "lore", ["Enchantment"], "p1", {
                        added: 1,
                        total: 5,
                    }),
                ],
                0,
            ],
        ],
    },
    {
        name: "counter-added: put on by a named triggered ability resolving (CR 702.100b)",
        head: {
            kind: "counter-added",
            scope: "self",
            counterType: "+1/+1",
            placedByAbility: "evolve",
        },
        answers: [
            [
                [
                    counterAdded(SOURCE, "p1", "+1/+1", ["Creature"], "p1", {
                        byTriggeredAbilityId: "evolve",
                    }),
                ],
                1,
            ],
            [
                [
                    counterAdded(SOURCE, "p1", "+1/+1", ["Creature"], "p1", {
                        byTriggeredAbilityId: "other",
                    }),
                ],
                0,
            ],
            [[counterAdded(SOURCE, "p1", "+1/+1", ["Creature"], "p1")], 0],
        ],
    },
    {
        name: "state: the descriptor's condition is the state (CR 603.8)",
        head: { kind: "state" },
        extra: { condition: { kind: "has-counters", object: "self" } },
        source: { counters: { ice: 1 } },
        answers: [[[STATE_CHECK], 1]],
    },
    {
        name: "state: out of the state it does not trigger (CR 603.8)",
        head: { kind: "state" },
        extra: { condition: { kind: "has-counters", object: "self" } },
        answers: [[[STATE_CHECK], 0]],
    },
    {
        name: "damage-dealt: to a player or planeswalker (CR 120.3)",
        head: {
            kind: "damage-dealt",
            source: "opponents",
            recipient: "player-or-planeswalker",
        },
        answers: [
            [[damage("p2", { type: "player", id: "p1" })], 1],
            [[damage("p2", { type: "permanent", id: "my-bear" })], 0],
        ],
    },
    {
        name: "damage-dealt: to a permanent matching a filter (CR 120.3)",
        head: {
            kind: "damage-dealt",
            source: "opponents",
            recipient: "permanent",
            recipientFilter: { controllerRelation: "you" },
        },
        answers: [
            [[damage("p2", { type: "permanent", id: "my-bear" })], 1],
            [[damage("p2", { type: "permanent", id: "opp-bear" })], 0],
            [[damage("p2", { type: "player", id: "p1" })], 0],
        ],
    },
    {
        name: "became-monstrous: the source itself, the transition once (CR 701.37a)",
        head: { kind: "became-monstrous", scope: "self" },
        answers: [
            [[monstrous(SOURCE)], 1],
            [[monstrous("my-bear")], 0],
            [[entered(SOURCE)], 0],
        ],
    },
    {
        name: "became-monstrous: the shared permanent scope reads the monstrous permanent's controller (CR 701.37a + CR 109.5)",
        head: { kind: "became-monstrous", scope: "opponents" },
        answers: [
            [[monstrous("opp-bear", "p2")], 1],
            [[monstrous("my-bear")], 0],
        ],
    },
    {
        name: "union: enters or becomes monstrous is one ability over both events (CR 603.2)",
        head: {
            kind: "union",
            heads: [
                { kind: "entered", scope: "self" },
                { kind: "became-monstrous", scope: "self" },
            ],
        },
        answers: [
            [[entered(SOURCE)], 1],
            [[monstrous(SOURCE)], 1],
            [[monstrous("my-bear")], 0],
            [[entered("my-bear")], 0],
        ],
    },
];

describe("Trigger Head widening — every head carries its factory's arguments (ADR 0182 §3)", () => {
    it.each(CASES)("$name", ({ head, extra, source, answers }) => {
        const got = answers.map(([events]) =>
            firings(head, events, extra, source)
        );
        expect(got).toEqual(answers.map(([, n]) => n));
    });
});

/** Firings with the watcher in p1's GRAVEYARD — where a milled card is. */
function graveyardFirings(
    head: TriggerHead,
    events: GameEvent[],
    extra: Extra = {}
): number {
    return withTemporaryDefinition(watcher(head, extra), () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    graveyard: [
                        makeInstance(WATCHER_ID, {
                            id: SOURCE,
                            controllerId: "p1",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        return collectTriggers(state, events).filter(
            (item) => item.triggeredAbilityId === ABILITY_ID
        ).length;
    });
}

describe("card-milled head from the graveyard (CR 701.17a + CR 113.6k)", () => {
    it("self: the card's own mill fires it from the graveyard it reached (CR 113.6k)", () => {
        const head: TriggerHead = { kind: "card-milled", scope: "self" };
        expect(
            graveyardFirings(head, [milled("p1", ["Sorcery"], SOURCE)])
        ).toBe(1);
        expect(graveyardFirings(head, [milled("p1", ["Sorcery"], "c1")])).toBe(
            0
        );
    });

    it("a graveyard zone carries a non-self head there (CR 113.6b)", () => {
        const head: TriggerHead = { kind: "card-milled", scope: "opponents" };
        expect(
            graveyardFirings(head, [milled("p2")], { zone: "graveyard" })
        ).toBe(1);
        expect(graveyardFirings(head, [milled("p2")])).toBe(0);
    });
});

const TARGET_CREATURE: TargetRequirement = { type: "Creature", count: 1 };
const TARGET_PLAYER: TargetRequirement = { type: "player", count: 1 };

const MODE: AbilityMode = {
    id: "m1",
    label: "Draw a card.",
    oracleText: "Draw a card.",
    effects: [{ op: "draw", player: "controller", count: 1 }],
};

/** The ability the seam expands ONE descriptor into. */
function expandOne(descriptor: Omit<TriggerDescriptor, "id" | "oracleText">) {
    const def = expandCompiledTriggers({
        ...getDefinition(BEARS_ID),
        id: WATCHER_ID,
        name: "Head Watcher",
        triggerDescriptors: [
            { id: ABILITY_ID, oracleText: "test head", ...descriptor },
        ],
    } as CardDefinition);
    return def.triggeredAbilities![0];
}

describe("Trigger Head widening — what the expanded ability announces (CR 603.3d / 700.2b)", () => {
    it("entered: further target requirements beside the first (CR 603.3d)", () => {
        const ability = expandOne({
            head: { kind: "entered", scope: "self" },
            targetRequirement: TARGET_CREATURE,
            additionalTargetRequirements: [TARGET_PLAYER],
            effects: [],
        });
        expect(ability.additionalTargetRequirements).toEqual([TARGET_PLAYER]);
    });

    it("card-drawn: the target the draw trigger announces (CR 603.3d)", () => {
        const ability = expandOne({
            head: { kind: "card-drawn", scope: "opponents" },
            targetRequirement: TARGET_CREATURE,
            effects: [],
        });
        expect(ability.targetRequirement).toEqual(TARGET_CREATURE);
    });

    it.each([
        ["attacks", { kind: "attacks", scope: "self" }],
        ["tapped", { kind: "tapped", scope: "self" }],
        ["died", { kind: "died", scope: "self" }],
        ["spell-cast", { kind: "spell-cast", scope: "you" }],
        [
            "phase",
            { kind: "phase", phase: "BEGINNING_OF_COMBAT", scope: "your" },
        ],
    ] as const)(
        "%s: a modal trigger carries its modes (CR 700.2b)",
        (_name, head) => {
            const ability = expandOne({ head, modes: [MODE], effects: [] });
            expect(ability.modes).toEqual([MODE]);
            expect(ability.effects).toBeUndefined();
        }
    );

    it.each([
        [
            "modes on a head whose ability is never announced (CR 603.3c)",
            { head: { kind: "state" }, modes: [MODE] },
        ],
        [
            "modes on a power-reached head, a state trigger (CR 603.3c)",
            { head: { kind: "power-reached", atLeast: 4 }, modes: [MODE] },
        ],
        [
            "modes on a mana ability's head (CR 605.4a)",
            {
                head: { kind: "tapped-for-mana", scope: "self" },
                modes: [MODE],
            },
        ],
        [
            "further targets on a head whose factory takes none",
            {
                head: { kind: "died", scope: "self" },
                additionalTargetRequirements: [TARGET_PLAYER],
            },
        ],
        [
            "a target on a head whose factory announces none",
            {
                head: { kind: "card-discarded", scope: "your" },
                targetRequirement: TARGET_CREATURE,
            },
        ],
        [
            "a condition a factory never re-checks (CR 603.4)",
            {
                head: { kind: "cards-put-into-library", scope: "you" },
                condition: { kind: "you-are-monarch" },
            },
        ],
        [
            "a target on a spell-kicked head (CR 603.3d)",
            {
                head: { kind: "spell-kicked", scope: "any" },
                targetRequirement: TARGET_CREATURE,
            },
        ],
        [
            "a condition on a spell-kicked head (CR 603.4)",
            {
                head: { kind: "spell-kicked", scope: "any" },
                condition: { kind: "you-are-monarch" },
            },
        ],
        [
            "a target on a card-milled head (CR 603.3d)",
            {
                head: { kind: "card-milled", scope: "any" },
                targetRequirement: TARGET_CREATURE,
            },
        ],
        [
            "a filter a milled card's event cannot answer (CR 205.2a)",
            {
                head: {
                    kind: "card-milled",
                    scope: "any",
                    filter: { colors: ["G"] },
                },
            },
        ],
        [
            "one or more on a card-milled head functioning from a graveyard (CR 603.2c)",
            {
                head: {
                    kind: "card-milled",
                    scope: "opponents",
                    oncePerEventBatch: true,
                },
                zone: "graveyard",
            },
        ],
        [
            "a non-graveyard zone on a self card-milled head (CR 113.6k)",
            {
                head: { kind: "card-milled", scope: "self" },
                zone: "exile",
            },
        ],
        ["a state head with no state (CR 603.8)", { head: { kind: "state" } }],
        [
            "a recipient filter on a non-permanent recipient",
            {
                head: {
                    kind: "damage-dealt",
                    source: "self",
                    recipient: "player",
                    recipientFilter: { types: "Creature" },
                },
            },
        ],
    ] as const)("refuses %s", (_name, descriptor) => {
        expect(() =>
            expandOne({
                effects: [],
                ...(descriptor as Omit<
                    TriggerDescriptor,
                    "id" | "oracleText" | "effects"
                >),
            })
        ).toThrow();
    });
});

describe("Trigger Head widening — a script is the body of the newly scriptable factories (ADR 0045)", () => {
    const SCRIPT = [{ op: "draw", player: "controller", count: 1 }] as const;
    it.each([
        [
            "card-discarded (CR 701.9)",
            { kind: "card-discarded", scope: "your" },
        ],
        ["life-lost (CR 119.3)", { kind: "life-lost", scope: "opponents" }],
    ] as const)(
        "%s: the expanded ability carries the script",
        (_name, head) => {
            const ability = expandOne({ head, effects: [...SCRIPT] });
            expect(ability.effects).toEqual(SCRIPT);
            expect(ability.resolve).toBeUndefined();
        }
    );
});
