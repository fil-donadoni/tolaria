// The `self-attacked-or-blocked-this-combat` trigger condition (ADR 0182 §3):
// "At end of combat, if this creature attacked or blocked this combat, remove
// a +1/+0 counter from it" — Clockwork Beast, Clockwork Avian.
//
// CR 603.4 — an intervening "if": checked as the trigger event occurs and again
// as the ability resolves. It reads the source's own attacked / blocked
// markers. Every case drives the card's EXPANDED ability through the real
// trigger scan and the real stack resolution.

import { describe, expect, it } from "vitest";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { getCardByName } from "../index";
import type { GameEvent } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const END_OF_COMBAT: GameEvent = {
    type: "PHASE_BEGIN",
    phase: "END_OF_COMBAT",
    activePlayerId: "p1",
};

type Role = "attacked" | "blocked" | "neither";

/** p1's end of combat, with p2's Clockwork Beast (seven counters) and p1's
 *  Clockwork Avian (four), each having taken `role` this combat. */
function board(beast: Role, avian: Role): GameState {
    const marks = (role: Role): Partial<CardInstanceState> =>
        role === "attacked"
            ? { hasAttackedThisTurn: true }
            : role === "blocked"
              ? { hasBlockedThisTurn: true }
              : {};
    return makeState({
        phase: "END_OF_COMBAT",
        activePlayerId: "p1",
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(getCardByName("Clockwork Avian")!.id, {
                        id: "avian",
                        controllerId: "p1",
                        ownerId: "p1",
                        counters: { "+1/+0": 4 },
                        ...marks(avian),
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(getCardByName("Clockwork Beast")!.id, {
                        id: "beast",
                        controllerId: "p2",
                        ownerId: "p2",
                        counters: { "+1/+0": 7 },
                        ...marks(beast),
                    }),
                ],
            }),
        ],
    });
}

/** The ids of the sources whose decay fired at end of combat. */
const fired = (state: GameState) =>
    collectTriggers(state, [END_OF_COMBAT]).map((item) => item.triggerSourceId);

/** Every firing put on the stack and resolved; each source's +1/+0 counters. */
function countersAfter(state: GameState, between?: () => void) {
    state.stack.push(...collectTriggers(state, [END_OF_COMBAT]));
    between?.();
    while (state.stack.length > 0) resolveTopOfStack(state);
    const counters = (id: string) =>
        state.players.flatMap((p) => p.battlefield).find((c) => c.id === id)!
            .counters?.["+1/+0"] ?? 0;
    return { avian: counters("avian"), beast: counters("beast") };
}

describe("self-attacked-or-blocked-this-combat condition at end of combat (CR 603.4)", () => {
    it("does not trigger for a creature that neither attacked nor blocked", () => {
        expect(fired(board("neither", "neither"))).toEqual([]);
        expect(countersAfter(board("neither", "neither"))).toEqual({
            avian: 4,
            beast: 7,
        });
    });

    it("triggers for the creature that attacked and resolves (CR 508.1)", () => {
        expect(fired(board("neither", "attacked"))).toEqual(["avian"]);
        expect(countersAfter(board("neither", "attacked"))).toEqual({
            avian: 3,
            beast: 7,
        });
    });

    it("triggers for the creature that blocked and resolves (CR 509.1)", () => {
        expect(fired(board("blocked", "neither"))).toEqual(["beast"]);
        expect(countersAfter(board("blocked", "attacked"))).toEqual({
            avian: 3,
            beast: 6,
        });
    });

    it("checks the markers again as the ability resolves", () => {
        // The markers only stand within a turn, so no game clears them between
        // the trigger and its resolution: clearing them by hand is what tells a
        // re-check from a firing-time test alone.
        const state = board("blocked", "attacked");
        const avian = state.players[0]!.battlefield[0]!;
        expect(
            countersAfter(state, () => {
                avian.hasAttackedThisTurn = undefined;
            })
        ).toEqual({ avian: 4, beast: 6 });
    });
});
