// CR 508.3a / 603.7b — "Whenever you attack this turn, …" (Dalkovan Encampment):
// a repeating delayed trigger that fires once per declaration its controller
// makes and is gone after the turn.
import { describe, it, expect } from "vitest";
import { convexToJson, jsonToConvex, type Value } from "convex/values";
import { getCardByName, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { validateAbilityEffectScript } from "../effects/validate";
import {
    emitAttackersDeclaredEvents,
    finalizeCleanup,
    fireDelayedTriggers,
} from "../phases";
import { resolveTopOfStack } from "../state";
import type { GameState } from "../state";
import { expandState, splitCompactState } from "../serialize";
import { projectedToGameState } from "../ai/stateAdapter";

const land = () => getCardByName("Dalkovan Encampment");
const ability = () =>
    land().activatedAbilities!.find((a) => a.id.endsWith("-warriors"))!;

function openWindow(state: GameState, controllerId: string): void {
    const id = `test-you-attack-${controllerId}`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        effects: ability().effects,
    });
    pushSpell(state, id, controllerId);
    resolveTopOfStack(state);
}

function board(): GameState {
    const bear = getCardByName("Grizzly Bears");
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(bear.id, {
                        id: "a",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(bear.id, {
                        id: "x",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

function declare(
    state: GameState,
    activePlayerId: string,
    attackerIds: string[]
): void {
    state.activePlayerId = activePlayerId;
    state.phase = "DECLARE_ATTACKERS";
    state.combat = {
        attackerIds,
        confirmed: true,
        blockerAssignments: {},
        blockersConfirmed: false,
    };
    emitAttackersDeclaredEvents(state);
    while (state.stack.some((s) => s.delayedTriggerId !== undefined)) {
        resolveTopOfStack(state);
    }
}

/** The state as `saveGameState` writes it and the loader reads it back:
 *  every document through Convex's own value check (`convexToJson`, what a
 *  `ctx.db.patch` runs), which refuses a field name that starts with `$`. */
function persisted(state: GameState): GameState {
    const { hot, libraries, outsideGame, cardIds } = splitCompactState(state);
    const stored = jsonToConvex(
        convexToJson({ hot, libraries, outsideGame } as unknown as Value)
    ) as unknown as {
        hot: Record<string, unknown>;
        libraries: Parameters<typeof expandState>[1];
        outsideGame: NonNullable<
            Parameters<typeof expandState>[2]
        >["outsideGame"];
    };
    return expandState(stored.hot, stored.libraries, {
        cardIds,
        outsideGame: stored.outsideGame,
    });
}

/** The capture record of the nested "next end step" trigger, wherever the
 *  inline body that holds it sits. */
function nestedCaptureKeys(body: unknown): string[] {
    const outer = body as { op: string; effects?: unknown[] }[] | undefined;
    const inner = outer?.find((op) => op.op === "delayedTrigger") as
        | { capture?: Record<string, unknown> }
        | undefined;
    return Object.keys(inner?.capture ?? {});
}

const warriors = (state: GameState, owner: string) =>
    state.players
        .find((p) => p.id === owner)!
        .battlefield.filter((c) => c.subtypes.includes("Warrior"));

describe("this-turn-you-attack (CR 508.3a / 603.7b)", () => {
    it("validates as a delayed trigger body", () => {
        expect(
            validateAbilityEffectScript(ability(), "Dalkovan Encampment")
        ).toEqual([]);
    });

    it("fires once per own declaration: two tapped, attacking Warriors", () => {
        const state = board();
        openWindow(state, "p1");
        expect(state.delayedTriggers).toHaveLength(1);
        declare(state, "p1", ["a"]);
        const made = warriors(state, "p1");
        expect(made).toHaveLength(2);
        expect(made.every((c) => c.isTapped)).toBe(true);
        expect(state.combat!.attackerIds).toEqual(
            expect.arrayContaining(made.map((c) => c.id))
        );
        // Tokens entering attacking declare nothing: no second firing (CR 508.3a).
        expect(
            state.delayedTriggers!.some(
                (t) => t.timing === "this-turn-you-attack"
            )
        ).toBe(true);
    });

    it("repeats on an extra combat, and an opponent's declaration does not fire it", () => {
        const state = board();
        openWindow(state, "p1");
        declare(state, "p2", ["x"]);
        expect(warriors(state, "p1")).toHaveLength(0);
        declare(state, "p1", ["a"]);
        declare(state, "p1", ["a"]);
        expect(warriors(state, "p1")).toHaveLength(4);
    });

    it("survives projection to the client", () => {
        const state = board();
        openWindow(state, "p1");
        declare(state, "p1", ["a"]);
        const view = projectPublicState(state, 1, "p1");
        expect(
            view.players
                .find((p) => p.id === "p1")!
                .battlefield.filter((c) => c.subtypes.includes("Warrior"))
        ).toHaveLength(2);
    });

    it("sacrifices exactly the Warriors it made at the next end step", () => {
        const state = board();
        openWindow(state, "p1");
        declare(state, "p1", ["a"]);
        expect(warriors(state, "p1")).toHaveLength(2);
        fireDelayedTriggers(state, "next-end-step");
        while (state.stack.length > 0) resolveTopOfStack(state);
        expect(warriors(state, "p1")).toHaveLength(0);
        expect(state.players[0].battlefield.some((c) => c.id === "a")).toBe(
            true
        );
    });

    it("persists at every stable point: activate, attack, sacrifice at the next end step", () => {
        // The nested trigger's `capture: { $warriors: … }` rides in the state
        // inside the inline body, and Convex refuses a `$`-led field name.
        let state = board();
        openWindow(state, "p1");
        state = persisted(state);
        expect(nestedCaptureKeys(state.delayedTriggers![0].effects)).toEqual([
            "$warriors",
        ]);
        state.activePlayerId = "p1";
        state.phase = "DECLARE_ATTACKERS";
        state.combat = {
            attackerIds: ["a"],
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: false,
        };
        emitAttackersDeclaredEvents(state);
        state = persisted(state);
        const fired = state.stack.find((s) => s.delayedEffects !== undefined);
        expect(nestedCaptureKeys(fired?.delayedEffects)).toEqual(["$warriors"]);
        while (state.stack.length > 0) {
            resolveTopOfStack(state);
            state = persisted(state);
        }
        expect(warriors(state, "p1")).toHaveLength(2);
        fireDelayedTriggers(state, "next-end-step");
        state = persisted(state);
        while (state.stack.length > 0) {
            resolveTopOfStack(state);
            state = persisted(state);
        }
        expect(warriors(state, "p1")).toHaveLength(0);
    });

    it("crosses the wire and reads back for the Brain with its binding names", () => {
        const state = board();
        openWindow(state, "p1");
        const view = projectPublicState(state, 1, "p1");
        const wire = jsonToConvex(
            convexToJson(view as unknown as Value)
        ) as unknown as typeof view;
        const engine = projectedToGameState(wire);
        expect(nestedCaptureKeys(engine.delayedTriggers![0].effects)).toEqual([
            "$warriors",
        ]);
    });

    it("is gone after cleanup: a later declaration makes nothing", () => {
        const state = board();
        openWindow(state, "p1");
        finalizeCleanup(state);
        expect(state.delayedTriggers).toBeUndefined();
        declare(state, "p1", ["a"]);
        expect(warriors(state, "p1")).toHaveLength(0);
    });
});
