// The life-gained Trigger Head through the expanded ability's answer to real
// life gains (CR 119.9, ADR 0182 §3).
//
// "Whenever [a player] gains life" is ONE kind with the shared player relation
// — `{ kind: "life-gained", scope: "your" | "opponents" | "each" }` — read
// against the source's controller. Each case registers a definition carrying
// ONE trigger descriptor, the form both the Oracle Compiler and a hand-written
// card author, so the registry's expansion seam builds the ability; it is
// driven through the real life-gain choke point (`gainLifeEmitting`), the real
// event drain, the real trigger scan and the real stack.
//
// The Oracle half (do the forms lower to these heads?) is
// `oracle/__tests__/lifeGainedPlayerHead.test.ts`.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { TriggerHead } from "../../cards/compiledTriggers";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveTriggerOrder,
} from "../../cards/__tests__/setup.helper";
import { getEffectivePower } from "../layers";
import {
    flushPendingEvents,
    gainLifeEmitting,
    resolveTopOfStack,
    type GameState,
} from "../state";
import { collectTriggers } from "../triggers";

/** "Put that many +1/+1 counters on this creature." */
const COUNTERS_THAT_MANY: EffectOp[] = [
    {
        op: "counters",
        action: "add",
        counter: "+1/+1",
        target: { ref: "$source" },
        count: { ref: "$event.amount" },
    },
];

let serial = 0;

/** A 2/2 whose one trigger is a life-gained head of `scope`. */
function watcher(scope: "your" | "opponents" | "each"): CardDefinition {
    serial += 1;
    const id = `test-9780-watcher-${serial}`;
    const head: TriggerHead = { kind: "life-gained", scope };
    const definition = {
        id,
        name: `Test Life Watcher ${serial}`,
        types: ["Creature"],
        subtypes: ["Kavu"],
        power: 2,
        toughness: 2,
        manaCost: { X: 2 },
        rarity: "common",
        oracleText: "test trigger",
        triggerDescriptors: [
            {
                id: `${id}-trigger`,
                oracleText: "test trigger",
                head,
                effects: COUNTERS_THAT_MANY,
            },
        ],
    } as unknown as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}

/** p1 and p2 at 20 life; `controller` controls the watcher "w". */
function board(
    definition: CardDefinition,
    controller: "p1" | "p2" = "p1"
): GameState {
    const w = makeInstance(definition.id, {
        id: "w",
        controllerId: controller,
        ownerId: controller,
    });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: controller === "p1" ? [w] : [] }),
            makePlayer("p2", { battlefield: controller === "p2" ? [w] : [] }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        rngSeed: 1,
    });
}

/** Each gain goes through the real choke point; the drained events are
 *  scanned and the triggers pushed. Returns how many fired. */
function gain(
    state: GameState,
    ...gains: readonly (readonly [string, number])[]
): number {
    for (const [playerId, amount] of gains)
        gainLifeEmitting(state, playerId, amount);
    const fired = collectTriggers(state, flushPendingEvents(state));
    state.stack.push(...fired);
    return fired.length;
}

function resolveAll(state: GameState): void {
    resolveTriggerOrder(state);
    let guard = 0;
    while (state.stack.length > 0 && guard++ < 10) resolveTopOfStack(state);
}

function watcherPower(state: GameState): number {
    const w = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === "w")!;
    return getEffectivePower(state, w);
}

describe("whenever an opponent gains life (CR 119.9, CR 102.2)", () => {
    it("CR 119.9 — an opponent's gain fires it, and 'that many' is the life gained", () => {
        const state = board(watcher("opponents"));
        expect(gain(state, ["p2", 3])).toBe(1);
        resolveAll(state);
        expect(watcherPower(state)).toBe(5);
    });

    it("CR 102.2 — the controller's own gain is not an opponent's", () => {
        const state = board(watcher("opponents"));
        expect(gain(state, ["p1", 3])).toBe(0);
    });

    it("CR 102.2 — the relation is to the controller, not to a seat", () => {
        const state = board(watcher("opponents"), "p2");
        expect(gain(state, ["p1", 2])).toBe(1);
        expect(gain(state, ["p2", 2])).toBe(0);
    });

    it("CR 119.9 — one firing per life-gain event", () => {
        const state = board(watcher("opponents"));
        expect(gain(state, ["p2", 1], ["p2", 2])).toBe(2);
        resolveAll(state);
        expect(watcherPower(state)).toBe(5);
    });

    it("CR 119.9 — a gain of 0 life is no life gain event", () => {
        const state = board(watcher("opponents"));
        expect(gain(state, ["p2", 0])).toBe(0);
    });
});

describe("whenever a player gains life (CR 119.9)", () => {
    it("CR 119.9 — either player's gain fires it", () => {
        const state = board(watcher("each"));
        expect(gain(state, ["p1", 1])).toBe(1);
        expect(gain(state, ["p2", 1])).toBe(1);
    });
});

describe("whenever you gain life (CR 119.9)", () => {
    it("CR 119.9 — only the controller's gain fires it", () => {
        const state = board(watcher("your"));
        expect(gain(state, ["p2", 4])).toBe(0);
        expect(gain(state, ["p1", 4])).toBe(1);
        resolveAll(state);
        expect(watcherPower(state)).toBe(6);
    });
});
