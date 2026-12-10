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
import { expandCompiledTriggers, type TriggerHead } from "../compiledTriggers";
import { getDefinition, withTemporaryDefinition } from "../index";
import type {
    CardDefinition,
    CardType,
    DamageDealtEvent,
    GameEvent,
    PermanentLeftEvent,
    PermanentTappedEvent,
} from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

// Grizzly Bears, through the registry seam (ADR 0114).
const BEARS_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const WATCHER_ID = "test-9774-head-watcher";
const ABILITY_ID = "test-9774-head";
const SOURCE = "src";

interface Extra {
    readonly maxTriggersPerTurn?: number;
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

const entered = (id: string): GameEvent => ({
    type: "PERMANENT_ENTERED",
    instanceId: id,
    controllerId: "p1",
    types: ["Creature"],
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
];

describe("Trigger Head widening — every head carries its factory's arguments (ADR 0182 §3)", () => {
    it.each(CASES)("$name", ({ head, extra, source, answers }) => {
        const got = answers.map(([events]) =>
            firings(head, events, extra, source)
        );
        expect(got).toEqual(answers.map(([, n]) => n));
    });
});
