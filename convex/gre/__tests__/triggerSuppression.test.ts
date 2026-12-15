// Trigger suppression — "<objects> entering [or dying] don't cause abilities
// to trigger" (the Torpor Orb family). CR 603.2: an ability triggers when an
// event matches its trigger event; the suppressed events never reach the scan.
// Timing is the triggers' own — entering looks forward (CR 603.6a), dying
// looks back (CR 603.10a) — and the object is read as it exists on the
// battlefield (CR 611.3c). Replacement effects and `entersWith` are not
// triggers (CR 603.6d) and are untouched.
//
// Every row drives the engine's real entry and departure funnels
// (`putHandCardOntoBattlefield`, `removePermanentTo`) and the real trigger
// scan (`processPendingActionTriggers` → `collectTriggers`).

import { describe, expect, it } from "vitest";
import {
    buildSpellContext,
    getPlayer,
    processPendingActionTriggers,
    putHandCardOntoBattlefield,
    removePermanentTo,
    type GameState,
    type StackItem,
} from "../state";
import { checkStateBasedActions } from "../sba";
import { INLINE_DELAYED_TRIGGER_ID } from "../effects/interpreter";
import { findOnBattlefield } from "../lookup";
import { registerTokenDefinition, tryGetDefinition } from "../../cards";
import { projectPublicState } from "../../gameProjections";
import { lifeAndLimb } from "../../cards/sets/plc/green.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type {
    ExpandedCardDefinition,
    GameEvent,
    TriggeredAbility,
} from "../../cards/types";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const forest = () => getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");

// ─── Fixtures ────────────────────────────────────────────────────────────────

const gain = (amount: number) =>
    [{ op: "gainLife", player: "controller", amount }] as const;

function watcher(
    id: string,
    oracleText: string,
    event: TriggeredAbility["event"],
    matches: (event: GameEvent) => boolean,
    extra: Partial<TriggeredAbility> = {}
): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { W: 1 },
        types: ["Enchantment"],
        triggeredAbilities: [
            {
                id: `${id}-trigger`,
                oracleText,
                event,
                matches,
                effects: [...gain(1)],
                ...extra,
            } as TriggeredAbility,
        ],
    } satisfies ExpandedCardDefinition);
    return id;
}

/** "Creatures entering don't cause abilities to trigger." (Torpor Orb) */
const ORB = "test-11397-orb";
registerTokenDefinition({
    id: ORB,
    name: "Test Orb",
    rarity: "rare",
    manaCost: { X: 2 },
    types: ["Artifact"],
    staticEffects: [
        {
            kind: "trigger-suppression",
            id: "test-11397-orb-suppression",
            events: ["PERMANENT_ENTERED"],
            filter: { types: "Creature" },
            oracleText: "Creatures entering don't cause abilities to trigger.",
        },
    ],
} satisfies ExpandedCardDefinition);

/** "Creatures entering or dying don't cause abilities to trigger."
 *  (Hushbringer — a 1/2 creature itself.) */
const HUSH = "test-11397-hush";
registerTokenDefinition({
    id: HUSH,
    name: "Test Hush",
    rarity: "rare",
    manaCost: { W: 1, X: 1 },
    types: ["Creature"],
    subtypes: ["Faerie"],
    power: 1,
    toughness: 2,
    staticEffects: [
        {
            kind: "trigger-suppression",
            id: "test-11397-hush-suppression",
            events: ["PERMANENT_ENTERED", "CREATURE_DIED"],
            filter: { types: "Creature" },
            oracleText:
                "Creatures entering or dying don't cause abilities to trigger.",
        },
    ],
} satisfies ExpandedCardDefinition);

/** A vanilla 2/2. */
const BEAR = "test-11397-bear";
registerTokenDefinition({
    id: BEAR,
    name: "Test Bear",
    rarity: "common",
    manaCost: { G: 2 },
    types: ["Creature"],
    power: 2,
    toughness: 2,
} satisfies ExpandedCardDefinition);

/** A noncreature artifact. */
const ROCK = "test-11397-rock";
registerTokenDefinition({
    id: ROCK,
    name: "Test Rock",
    rarity: "common",
    manaCost: { X: 1 },
    types: ["Artifact"],
} satisfies ExpandedCardDefinition);

/** "This creature enters with a +1/+1 counter on it. When this creature
 *  enters, you gain 2 life. When this creature leaves the battlefield, you
 *  gain 3 life." — its own ETB, its replacement, and its own LTB. */
const SELFISH = "test-11397-selfish";
registerTokenDefinition({
    id: SELFISH,
    name: "Test Selfish",
    rarity: "common",
    manaCost: { G: 2 },
    types: ["Creature"],
    power: 1,
    toughness: 1,
    entersWith: { counters: [{ type: "+1/+1", count: 1 }] },
    triggeredAbilities: [
        {
            id: "test-11397-selfish-etb",
            oracleText: "When this creature enters, you gain 2 life.",
            event: "PERMANENT_ENTERED",
            matches: (event, self) =>
                event.type === "PERMANENT_ENTERED" &&
                event.instanceId === self.id,
            effects: [...gain(2)],
        },
        {
            id: "test-11397-selfish-ltb",
            oracleText:
                "When this creature leaves the battlefield, you gain 3 life.",
            event: "PERMANENT_LEFT",
            matches: (event, self) =>
                event.type === "PERMANENT_LEFT" && event.instanceId === self.id,
            effects: [...gain(3)],
        },
    ],
} satisfies ExpandedCardDefinition);

/** "Artifacts lose all abilities." (CR 613.1f, layer 6) */
const NULLIFIER = "test-11397-nullifier";
registerTokenDefinition({
    id: NULLIFIER,
    name: "Test Nullifier",
    rarity: "rare",
    manaCost: { U: 2 },
    types: ["Enchantment"],
    staticEffects: [
        {
            kind: "ability-loss",
            applies: (target) => target.types.includes("Artifact"),
        },
    ],
} satisfies ExpandedCardDefinition);

/** "Whenever this creature is dealt damage, you gain 1 life." — a trigger of
 *  the dying creature on an event that is NOT its death. */
const SPONGE = "test-11397-sponge";
registerTokenDefinition({
    id: SPONGE,
    name: "Test Sponge",
    rarity: "common",
    manaCost: { G: 2 },
    types: ["Creature"],
    power: 2,
    toughness: 2,
    triggeredAbilities: [
        {
            id: "test-11397-sponge-damaged",
            oracleText:
                "Whenever this creature is dealt damage, you gain 1 life.",
            event: "DAMAGE_DEALT",
            matches: (event, self) =>
                event.type === "DAMAGE_DEALT" &&
                event.target.type === "permanent" &&
                event.target.id === self.id,
            effects: [...gain(1)],
        },
    ],
} satisfies ExpandedCardDefinition);

const CREATURE_ENTERS = watcher(
    "test-11397-creature-enters",
    "Whenever a creature enters, you gain 1 life.",
    "PERMANENT_ENTERED",
    (e) => e.type === "PERMANENT_ENTERED" && e.types.includes("Creature")
);
const ARTIFACT_ENTERS = watcher(
    "test-11397-artifact-enters",
    "Whenever an artifact enters, you gain 1 life.",
    "PERMANENT_ENTERED",
    (e) => e.type === "PERMANENT_ENTERED" && e.types.includes("Artifact")
);
const LAND_ENTERS = watcher(
    "test-11397-land-enters",
    "Whenever a land enters, you gain 1 life.",
    "PERMANENT_ENTERED",
    (e) => e.type === "PERMANENT_ENTERED" && e.types.includes("Land")
);
const ONE_OR_MORE_ENTER = watcher(
    "test-11397-one-or-more",
    "Whenever one or more permanents enter, you gain 1 life.",
    "PERMANENT_ENTERED",
    (e) => e.type === "PERMANENT_ENTERED",
    { oncePerEventBatch: true }
);
const CREATURE_DIES = watcher(
    "test-11397-creature-dies",
    "Whenever a creature dies, you gain 1 life.",
    "CREATURE_DIED",
    (e) => e.type === "CREATURE_DIED"
);

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** p1 controls `battlefield` and holds `hand`; every instance id is its def id
 *  plus an index. */
function board(battlefield: string[], hand: string[] = []): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: battlefield.map((id, i) =>
                    makeInstance(id, {
                        id: `bf-${i}-${id}`,
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                ),
                hand: hand.map((id, i) =>
                    makeInstance(id, {
                        id: `hand-${i}-${id}`,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    })
                ),
            }),
            makePlayer("p2"),
        ],
    });
}

const handId = (state: GameState, defId: string) =>
    getPlayer(state, "p1").hand.find((c) => c.card.id === defId)!.id;
const bfId = (state: GameState, defId: string) =>
    getPlayer(state, "p1").battlefield.find((c) => c.card.id === defId)!.id;

function enter(state: GameState, defId: string): string {
    const id = handId(state, defId);
    expect(putHandCardOntoBattlefield(state, "p1", id)).toBe(true);
    return id;
}

/** The triggered-ability ids the real scan put on the stack. */
function stacked(state: GameState): string[] {
    processPendingActionTriggers(state);
    return state.stack
        .map((s) => s.triggeredAbilityId)
        .filter((x): x is string => x !== undefined)
        .sort();
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("trigger suppression — entering (CR 603.2 / 603.6a)", () => {
    it("a creature entering under the suppressor triggers nothing", () => {
        const state = board([ORB, CREATURE_ENTERS], [BEAR]);
        enter(state, BEAR);
        expect(stacked(state)).toEqual([]);
    });

    it("without the suppressor, the same entry triggers (control)", () => {
        const state = board([CREATURE_ENTERS], [BEAR]);
        enter(state, BEAR);
        expect(stacked(state)).toEqual(["test-11397-creature-enters-trigger"]);
    });

    it("a noncreature entering still triggers: the filter reads the object", () => {
        const state = board([ORB, ARTIFACT_ENTERS], [ROCK]);
        enter(state, ROCK);
        expect(stacked(state)).toEqual(["test-11397-artifact-enters-trigger"]);
    });

    it("a 'one or more' trigger still fires off the events that remain", () => {
        const state = board([ORB, ONE_OR_MORE_ENTER], [BEAR, ROCK]);
        enter(state, BEAR);
        enter(state, ROCK);
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(1);
        const batch = state.stack[0].triggerEventBatch ?? [
            state.stack[0].triggerEvent,
        ];
        expect(
            batch.map((e) => e?.type === "PERMANENT_ENTERED" && e.instanceId)
        ).toEqual(["hand-1-test-11397-rock"]);
    });

    it("the entering permanent's own ETB trigger is suppressed", () => {
        const state = board([ORB], [SELFISH]);
        enter(state, SELFISH);
        expect(stacked(state)).toEqual([]);
    });

    it("entersWith (a replacement, CR 603.6d) is not suppressed", () => {
        const state = board([ORB], [SELFISH]);
        const id = enter(state, SELFISH);
        expect(findOnBattlefield(state, id)!.card.counters?.["+1/+1"]).toBe(1);
    });

    it("a suppressor entering at the same time suppresses (look-forward)", () => {
        const state = board([CREATURE_ENTERS], [ORB, BEAR]);
        enter(state, ORB);
        enter(state, BEAR);
        expect(stacked(state)).toEqual([]);
    });

    it("a suppressor that is itself a creature suppresses its own entry", () => {
        const state = board([CREATURE_ENTERS], [HUSH]);
        enter(state, HUSH);
        expect(stacked(state)).toEqual([]);
    });

    it("a suppressor leaving at the same time does not suppress", () => {
        const state = board([ORB, CREATURE_ENTERS], [BEAR]);
        removePermanentTo(state, bfId(state, ORB), "graveyard");
        enter(state, BEAR);
        expect(stacked(state)).toEqual(["test-11397-creature-enters-trigger"]);
    });

    it("the type is read off the permanent on the battlefield (CR 611.3c)", () => {
        // Life and Limb: "All Forests … are 1/1 green Saproling creatures …"
        // — a Forest enters as a creature, so its entry is suppressed.
        const animated = board(
            [ORB, LAND_ENTERS, lifeAndLimb().id],
            [forest().id]
        );
        enter(animated, forest().id);
        expect(stacked(animated)).toEqual([]);

        const plain = board([ORB, LAND_ENTERS], [forest().id]);
        enter(plain, forest().id);
        expect(stacked(plain)).toEqual(["test-11397-land-enters-trigger"]);
    });

    it("a suppressor that lost its abilities suppresses nothing (CR 613.1f)", () => {
        // The nullifier ENTERS, so its layer-6 effect starts applying.
        const state = board([ORB, CREATURE_ENTERS], [NULLIFIER, BEAR]);
        enter(state, NULLIFIER);
        expect(stacked(state)).toEqual([]);
        enter(state, BEAR);
        expect(stacked(state)).toEqual(["test-11397-creature-enters-trigger"]);
    });
});

describe("trigger suppression — dying (CR 603.2 / 603.10a)", () => {
    it("a creature dying under the suppressor triggers nothing", () => {
        const state = board([HUSH, CREATURE_DIES, BEAR]);
        removePermanentTo(state, bfId(state, BEAR), "graveyard");
        expect(stacked(state)).toEqual([]);
    });

    it("an entering-only suppressor leaves death triggers alone", () => {
        const state = board([ORB, CREATURE_DIES, BEAR]);
        removePermanentTo(state, bfId(state, BEAR), "graveyard");
        expect(stacked(state)).toEqual(["test-11397-creature-dies-trigger"]);
    });

    it("a suppressor dying at the same time suppresses, its own death too (look-back)", () => {
        const state = board([HUSH, CREATURE_DIES, BEAR]);
        removePermanentTo(state, bfId(state, HUSH), "graveyard");
        removePermanentTo(state, bfId(state, BEAR), "graveyard");
        expect(stacked(state)).toEqual([]);
    });

    it("a 'leaves the battlefield' trigger does not fire off a death", () => {
        const state = board([HUSH, SELFISH]);
        removePermanentTo(state, bfId(state, SELFISH), "graveyard");
        expect(stacked(state)).toEqual([]);
    });

    it("leaving by another route still triggers 'leaves the battlefield'", () => {
        const state = board([HUSH, SELFISH]);
        removePermanentTo(state, bfId(state, SELFISH), "exile");
        expect(stacked(state)).toEqual(["test-11397-selfish-ltb"]);
    });
});

describe("trigger suppression — delayed and same-batch triggers", () => {
    function watchDeath(state: GameState, watched: string): void {
        state.delayedTriggers = [
            {
                id: "delayed-1",
                sourceCardId: BEAR,
                triggerId: INLINE_DELAYED_TRIGGER_ID,
                controller: "p1",
                timing: "dies",
                payload: {},
                effects: [...gain(1)],
                oracleText:
                    "When that creature dies this turn, you gain 1 life.",
                watchInstanceId: watched,
            },
        ];
    }

    it("a delayed 'when that creature dies' trigger does not fire off a suppressed death", () => {
        const state = board([HUSH, BEAR]);
        const bear = bfId(state, BEAR);
        watchDeath(state, bear);
        removePermanentTo(state, bear, "graveyard");
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(0);
    });

    it("without the suppressor the delayed death trigger fires (control)", () => {
        const state = board([BEAR]);
        const bear = bfId(state, BEAR);
        watchDeath(state, bear);
        removePermanentTo(state, bear, "graveyard");
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(1);
    });

    it("the dying creature's damage trigger in the same batch still fires", () => {
        // CR 603.10 — the creature is found in its graveyard by its (raw)
        // death; only the death itself is suppressed.
        const state = board([HUSH, SPONGE]);
        const sponge = bfId(state, SPONGE);
        const spell = {
            ...makeInstance(BEAR, {
                id: "spell",
                controllerId: "p1",
                ownerId: "p1",
                zone: "stack",
            }),
            castById: "p1",
            targets: [],
        } as StackItem;
        buildSpellContext(state, spell).dealDamage(
            { type: "permanent", id: sponge },
            2
        );
        checkStateBasedActions(state);
        expect(getPlayer(state, "p1").graveyard.map((c) => c.id)).toContain(
            sponge
        );
        expect(stacked(state)).toEqual(["test-11397-sponge-damaged"]);
    });
});

describe("trigger suppression — wire format", () => {
    it("the suppressor's static survives projection for both seats", () => {
        const state = board([ORB]);
        for (const viewer of ["p1", "p2"]) {
            const row = projectPublicState(state, 1, viewer).players[0]
                .battlefield[0]!;
            const statics = tryGetDefinition(
                (row.card as { id: string }).id
            )?.staticEffects;
            expect(statics?.map((e) => e.kind)).toEqual([
                "trigger-suppression",
            ]);
        }
    });
});
