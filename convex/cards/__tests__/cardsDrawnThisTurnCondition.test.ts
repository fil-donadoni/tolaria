// The `cards-drawn-this-turn` trigger condition (ADR 0182 §3): "At the
// beginning of combat on your turn, if you've drawn more than one card this
// turn" — Proft's Eidetic Memory.
//
// CR 603.4 — an intervening "if": checked as the trigger event occurs and again
// as the ability resolves. It reads the ability controller's per-turn draw
// tally (`drawnThisTurn`, CR 121.1). Every case drives the EXPANDED ability
// through the real trigger scan and the real stack resolution.

import { describe, expect, it } from "vitest";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { expandCompiledTriggers } from "../compiledTriggers";
import {
    getCardByName,
    getDefinition,
    withTemporaryDefinition,
} from "../index";
import type { GameEvent } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const ABILITY_ID = "profts-eidetic-memory-combat";

const BEGIN_COMBAT: GameEvent = {
    type: "PHASE_BEGIN",
    phase: "BEGINNING_OF_COMBAT",
    activePlayerId: "p1",
};

/** p1's beginning of combat, with each player's draws this turn. */
function board(mine: string[], theirs: string[] = []): GameState {
    const mineOnBoard = { controllerId: "p1", ownerId: "p1" };
    return makeState({
        phase: "BEGINNING_OF_COMBAT",
        activePlayerId: "p1",
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(getCardByName("Proft's Eidetic Memory")!.id, {
                        id: "proft",
                        ...mineOnBoard,
                    }),
                    makeInstance(getCardByName("Grizzly Bears")!.id, {
                        id: "bear",
                        ...mineOnBoard,
                    }),
                ],
                drawnThisTurn: mine,
            }),
            makePlayer("p2", { drawnThisTurn: theirs }),
        ],
    });
}

const fired = (state: GameState) =>
    collectTriggers(state, [BEGIN_COMBAT]).filter(
        (item) => item.triggeredAbilityId === ABILITY_ID
    );

/** Fire on `state` and resolve; the Bears' +1/+1 counters. */
function countersAfter(state: GameState): number {
    const [item] = fired(state);
    state.stack.push({
        ...item!,
        targets: [{ type: "permanent", id: "bear" }],
    });
    resolveTopOfStack(state);
    const bear = state.players[0]!.battlefield.find((c) => c.id === "bear");
    return bear!.counters?.["+1/+1"] ?? 0;
}

describe("cards-drawn-this-turn condition at beginning of combat (CR 603.4)", () => {
    it("does not trigger with no card or one card drawn", () => {
        expect(fired(board([])).length).toBe(0);
        expect(fired(board(["d1"])).length).toBe(0);
    });

    it("triggers with two cards drawn and resolves", () => {
        const state = board(["d1", "d2"]);
        expect(fired(state).length).toBe(1);
        expect(countersAfter(state)).toBe(1);
    });

    it("counts the controller's draws only (CR 109.5)", () => {
        expect(fired(board(["d1"], ["e1", "e2", "e3"])).length).toBe(0);
    });

    it("checks the tally again as the ability resolves", () => {
        // The tally only grows within a turn, so no game reaches this: lowering
        // it by hand is what tells a re-check from a firing-time test alone. A
        // draw stands in for Proft's counters, whose X is 0 there either way.
        const probe = expandCompiledTriggers({
            ...getDefinition(getCardByName("Grizzly Bears")!.id),
            id: "test-12795-draw-tally-probe",
            name: "Draw Tally Probe",
            triggerDescriptors: [
                {
                    id: ABILITY_ID,
                    oracleText: "test draw tally",
                    head: {
                        kind: "phase",
                        phase: "BEGINNING_OF_COMBAT",
                        scope: "your",
                    },
                    condition: { kind: "cards-drawn-this-turn", atLeast: 2 },
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        });
        const handAfter = (tallyAtResolution: string[]) =>
            withTemporaryDefinition(probe, () => {
                const own = { controllerId: "p1", ownerId: "p1" };
                const state = makeState({
                    phase: "BEGINNING_OF_COMBAT",
                    activePlayerId: "p1",
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                makeInstance(probe.id, { id: "probe", ...own }),
                            ],
                            library: [
                                makeInstance(
                                    getCardByName("Grizzly Bears")!.id,
                                    { id: "top", zone: "library", ...own }
                                ),
                            ],
                            drawnThisTurn: ["d1", "d2"],
                        }),
                        makePlayer("p2"),
                    ],
                });
                state.stack.push(fired(state)[0]!);
                state.players[0]!.drawnThisTurn = tallyAtResolution;
                resolveTopOfStack(state);
                return state.players[0]!.hand.length;
            });
        expect(handAfter(["d1", "d2"])).toBe(1);
        expect(handAfter(["d1"])).toBe(0);
    });
});
