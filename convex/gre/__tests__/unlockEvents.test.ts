// CR 709.5h / 709.5i — the unlock-a-door and fully-unlock events, queued
// from ONE site: the designation grant (ADR 0123 §5). Three ways a door is
// unlocked — the CR 709.5d entry, the CR 709.5e special action, a CR 709.5f
// unlock effect — and one emitter under all three; CR 709.5g's lock emits
// nothing.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    registerTestRoom,
    TEST_ROOM,
} from "../../cards/__tests__/permanentSplitCard.fixture";
import {
    lockStateDefinitionId,
    type SplitHalfSide,
} from "../../cards/splitCard";
import type { GameEvent, TriggeredAbility } from "../../cards/types";
import { applyCastModeCharacteristics } from "../castMode";
import { NO_BOARD_LAYER_VIEW } from "../layers";
import { splitCastAltCostId } from "../splitCast";
import {
    processPendingActionTriggers,
    resolveTopOfStack,
    type GameState,
    type StackItem,
} from "../state";
import { applyUnlockHalf, lockHalfOf } from "../unlock";

registerTestRoom();
const P = TEST_ROOM.id;
const ISLAND = getCardByName("Island").id;
const PLAINS = getCardByName("Plains").id;

registerTokenDefinition({
    id: "test-unlock-events-op",
    name: "test-unlock-events-op",
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    effects: [{ op: "unlockHalf", target: { target: 0 } }],
});

type UnlockEvent = Extract<
    GameEvent,
    { type: "PERMANENT_HALF_UNLOCKED" | "PERMANENT_FULLY_UNLOCKED" }
>;
type UnlockEventType = UnlockEvent["type"];

/** A watcher enchantment hearing every `type` event. p1 controls the door
 *  watcher and p2 the fully-unlock one, so a grant firing both puts each on
 *  the stack in APNAP order (CR 603.3b) with no ordering prompt. */
function watcher(type: UnlockEventType): string {
    const id = `test-unlock-watcher-${type}`;
    const ability: TriggeredAbility = {
        id: `${id}-t`,
        oracleText: `Whenever ${type}, nothing.`,
        event: type,
        matches: (event) => event.type === type,
        effects: [],
    };
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        types: ["Enchantment"],
        triggeredAbilities: [ability],
    });
    return id;
}
const HALF_WATCHER = watcher("PERMANENT_HALF_UNLOCKED");
const FULLY_WATCHER = watcher("PERMANENT_FULLY_UNLOCKED");

/** Both watchers, on their controllers' battlefields. */
function addWatchers(state: GameState): void {
    state.players[0].battlefield.push(
        makeInstance(HALF_WATCHER, { id: "w-half", controllerId: "p1" })
    );
    state.players[1].battlefield.push(
        makeInstance(FULLY_WATCHER, {
            id: "w-fully",
            controllerId: "p2",
            ownerId: "p2",
        })
    );
}

/** The unlock events the watchers triggered on, after the engine's own
 *  post-action flush (CR 603.2): read off the triggers' stack items, sorted
 *  door-first. */
function unlockEvents(state: GameState): UnlockEvent[] {
    processPendingActionTriggers(state);
    return state.stack
        .filter(
            (item) =>
                item.triggerSourceId === "w-half" ||
                item.triggerSourceId === "w-fully"
        )
        .map((item) => item.triggerEvent as UnlockEvent)
        .sort((a, b) => a.type.localeCompare(b.type) * -1);
}

/** p1 controls the test Room presenting `unlocked`, four Islands and two
 *  Plains — enough for either door's unlock cost. */
function withRoom(unlocked: SplitHalfSide[]): GameState {
    const land = (id: string, n: number) =>
        makeInstance(id, { id: `${id}-${n}`, controllerId: "p1" });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(lockStateDefinitionId(P, unlocked), {
                        id: "room",
                        controllerId: "p1",
                    }),
                    ...[0, 1, 2, 3].map((n) => land(ISLAND, n)),
                    ...[0, 1].map((n) => land(PLAINS, n)),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    addWatchers(state);
    return state;
}

/** p1 casts one door of the test Room from hand (the stack twin). */
function castDoor(side: SplitHalfSide): GameState {
    const state = makeState({
        players: [makePlayer("p1"), makePlayer("p2")],
    });
    const item: StackItem = {
        ...makeInstance(P, { id: "room", controllerId: "p1", zone: "stack" }),
        castById: "p1",
        targets: [],
    };
    applyCastModeCharacteristics(
        NO_BOARD_LAYER_VIEW,
        item,
        splitCastAltCostId(TEST_ROOM, side)
    );
    addWatchers(state);
    state.stack.push(item);
    return state;
}

const half = (side: SplitHalfSide) => ({
    type: "PERMANENT_HALF_UNLOCKED",
    permanentId: "room",
    controllerId: "p1",
    side,
});
const fully = {
    type: "PERMANENT_FULLY_UNLOCKED",
    permanentId: "room",
    controllerId: "p1",
};

describe("CR 709.5h — the unlock-a-door event, from the designation grant", () => {
    it("fires on the CR 709.5d entry grant: a cast door enters unlocked", () => {
        const state = castDoor("right");
        resolveTopOfStack(state);
        expect(unlockEvents(state)).toEqual([half("right")]);
    });

    it("fires on the CR 709.5e special action", () => {
        const state = withRoom(["left"]);
        applyUnlockHalf(state, "p1", "room", "right");
        expect(unlockEvents(state)).toEqual([half("right"), fully]);
    });

    it("fires on a CR 709.5f unlock effect", () => {
        const fromLeft = withRoom(["left"]);
        pushSpell(fromLeft, "test-unlock-events-op", "p1", [
            { type: "permanent", id: "room" },
        ]);
        resolveTopOfStack(fromLeft);
        expect(unlockEvents(fromLeft)).toEqual([half("right"), fully]);
    });
});

describe("CR 709.5i — the fully-unlock event, on the designation that completes the pair", () => {
    it("fires exactly once when the second door is unlocked", () => {
        const state = withRoom(["left"]);
        applyUnlockHalf(state, "p1", "room", "right");
        expect(
            unlockEvents(state).filter(
                (e) => JSON.stringify(e) === JSON.stringify(fully)
            )
        ).toHaveLength(1);
    });

    it("does not fire when the first of two locked doors is unlocked", () => {
        const state = withRoom([]);
        applyUnlockHalf(state, "p1", "room", "left");
        expect(unlockEvents(state)).toEqual([half("left")]);
    });

    it("does not fire when a permanent enters with one door unlocked", () => {
        const state = castDoor("left");
        resolveTopOfStack(state);
        expect(unlockEvents(state)).toEqual([half("left")]);
    });
});

describe("CR 709.5g — locking a door emits neither event", () => {
    it("queues nothing", () => {
        const state = withRoom(["left", "right"]);
        const room = state.players[0].battlefield[0];
        expect(lockHalfOf(state, room, "right")).toBe(true);
        expect(unlockEvents(state)).toEqual([]);
    });
});
