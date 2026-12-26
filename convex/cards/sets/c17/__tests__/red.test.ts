// Kindred Charge — the first `createTokenCopy.bindAll` inside a `forEach`:
// every copy the sweep made is one list (CR 603.7a), read by the lasting haste
// grant and by the ONE delayed trigger that exiles them.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveTriggerOrder,
} from "../../../__tests__/setup.helper";
import { projectPublicState } from "../../../../gameProjections";
import { applyPendingChoiceSubmit } from "../../../../gre/pendingChoiceSubmit";
import { advancePhase } from "../../../../gre/phases";
import { resolveTopOfStack, type GameState } from "../../../../gre/state";

const KINDRED_CHARGE = "3e7dc7f0-ba05-4a13-b8e0-7f536fbf0f34";
const LLANOWAR_ELVES = "d4f1cc9e-4f99-4c26-ac1b-8ef069fa8ceb";
const GRIZZLY_BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

const on = (def: string, id: string, who: string) =>
    makeInstance(def, { id, controllerId: who, ownerId: who });

/** Kindred Charge resolved naming `subtype`, with two Elves and a Bear of
 *  p1's and an Elf of p2's on the battlefield. */
function charged(subtype: string): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    on(LLANOWAR_ELVES, "elf-a", "p1"),
                    on(LLANOWAR_ELVES, "elf-b", "p1"),
                    on(GRIZZLY_BEARS, "bear", "p1"),
                ],
            }),
            makePlayer("p2", {
                battlefield: [on(LLANOWAR_ELVES, "elf-c", "p2")],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    pushSpell(state, KINDRED_CHARGE, "p1", []);
    resolveTopOfStack(state);
    const head = state.pendingChoices![0];
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: [subtype],
    });
    return state;
}

const tokens = (state: GameState) =>
    state.players.flatMap((p) => p.battlefield.filter((c) => c.isToken));

describe("Kindred Charge (CR 707.2, CR 603.7a)", () => {
    it("copies each of its controller's creatures of the chosen type, once, with haste", () => {
        const state = charged("Elf");
        expect(tokens(state).map((t) => (t.card as { id: string }).id)).toEqual(
            [LLANOWAR_ELVES, LLANOWAR_ELVES]
        );
        expect(tokens(state).every((t) => t.controllerId === "p1")).toBe(true);
        const wire = projectPublicState(state, 1, "p2");
        const seen = wire.players[0].battlefield;
        expect(
            seen.map((c) => c.staticAbilities?.includes("haste") ?? false)
        ).toEqual(seen.map((c) => c.isToken === true));
    });

    it("one delayed trigger exiles every token at the next end step, and only them", () => {
        const state = charged("Elf");
        expect(state.delayedTriggers).toHaveLength(1);
        state.phase = "POSTCOMBAT_MAIN";
        advancePhase(state);
        resolveTriggerOrder(state);
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        expect(tokens(state)).toEqual([]);
        expect(state.players.map((p) => p.battlefield.length)).toEqual([3, 1]);
    });

    it("a type nobody has makes no token", () => {
        expect(tokens(charged("Goblin"))).toEqual([]);
    });
});
