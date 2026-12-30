// The "<effect> unless this creature entered this turn" gate (Moon-Circuit
// Hacker): an `if` on the ability's own source, `{ enteredThisTurn: false }`,
// with the last-known-information opt-in.
//
// CR 608.2h — the source's entry stamp is read as the ability resolves: off
// the permanent while it is on the battlefield, and off its last known
// information once it has left. Every case drives the EXPANDED descriptor
// through the real trigger scan (`collectTriggers`) and the real stack
// resolution, and the departure through `removePermanentTo`.

import { describe, expect, it } from "vitest";
import {
    removePermanentTo,
    resolveTopOfStack,
    type GameState,
} from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { expandCompiledTriggers } from "../compiledTriggers";
import { getDefinition, withTemporaryDefinition } from "../index";
import type { GameEvent } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

// Grizzly Bears, through the registry seam (ADR 0114).
const BEARS_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const HOST_ID = "test-14438-entered-this-turn-gate";
const ABILITY_ID = "test-14438-unless-entered";
const SOURCE = "host";
const TURN = 5;

/** The gate the grammar lowers "unless this creature entered this turn" to,
 *  around a life gain that shows whether the gated effect ran. */
const HOST = expandCompiledTriggers({
    ...getDefinition(BEARS_ID),
    id: HOST_ID,
    name: "Entry Gate Host",
    triggerDescriptors: [
        {
            id: ABILITY_ID,
            oracleText:
                "At the beginning of your end step, you gain 1 life unless this creature entered this turn.",
            head: { kind: "phase", phase: "END_STEP", scope: "your" },
            effects: [
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { ref: "$source" },
                        filter: { enteredThisTurn: false },
                        lastKnown: true,
                    },
                    then: [{ op: "gainLife", player: "controller", amount: 1 }],
                },
            ],
        },
    ],
});

const endStep: GameEvent = {
    type: "PHASE_BEGIN",
    phase: "END_STEP",
    activePlayerId: "p1",
};

/** p1 controls the host, stamped as entering on `enteredOnTurn`. */
function board(enteredOnTurn: number): GameState {
    return makeState({
        turn: TURN,
        phase: "END_STEP",
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(HOST_ID, {
                        id: SOURCE,
                        controllerId: "p1",
                        ownerId: "p1",
                        enteredOnTurn,
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

/** Stacks the trigger, optionally removes the host, resolves; p1's life. */
function resolveWith(state: GameState, removeSource: boolean): number {
    const [item] = collectTriggers(state, [endStep]).filter(
        (i) => i.triggeredAbilityId === ABILITY_ID
    );
    state.stack.push(item!);
    if (removeSource) removePermanentTo(state, SOURCE, "graveyard", "destroy");
    resolveTopOfStack(state);
    return state.players[0]!.life;
}

describe("unless the source entered this turn (CR 608.2h)", () => {
    it("a permanent that entered on an earlier turn performs the effect", () => {
        withTemporaryDefinition(HOST, () => {
            expect(resolveWith(board(TURN - 1), false)).toBe(21);
        });
    });

    it("a permanent that entered this turn does not", () => {
        withTemporaryDefinition(HOST, () => {
            expect(resolveWith(board(TURN), false)).toBe(20);
        });
    });

    it("once the source has left, its last known entry stamp answers", () => {
        withTemporaryDefinition(HOST, () => {
            expect(resolveWith(board(TURN), true)).toBe(20);
            expect(resolveWith(board(TURN - 1), true)).toBe(21);
        });
    });
});
