// The `departed-not-sacrificed` trigger condition (ADR 0182 §3): "Whenever an
// artifact you control is put into a graveyard from the battlefield, if it
// wasn't sacrificed" — Urza's Miter.
//
// CR 603.4 — an intervening "if": checked as the trigger event occurs and again
// as the ability resolves. It reads the departure's cause
// (`PERMANENT_LEFT.cause`), which the event fixes as the permanent leaves
// (CR 603.10a), so the resolution re-check reads the same answer. Each case
// drives the EXPANDED ability: the descriptor goes through
// `expandCompiledTriggers`, the real departure path raises the event, and
// `resolveTopOfStack` re-checks the condition.

import { describe, expect, it } from "vitest";
import {
    destroyWithReplacements,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type GameState,
} from "../../gre/state";
import { expandCompiledTriggers } from "../compiledTriggers";
import {
    getCardByName,
    getDefinition,
    withTemporaryDefinition,
} from "../index";
import type {
    ExpandedCardDefinition,
    GameEvent,
    PermanentView,
} from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const MOX_ID = getCardByName("Mox Pearl")!.id;
const WATCHER_ID = "test-12737-not-sacrificed-watcher";
const ABILITY_ID = "test-12737-not-sacrificed";

/** An artifact carrying ONE gated departure descriptor: gain 1 life. */
function watcher(): ExpandedCardDefinition {
    return expandCompiledTriggers({
        ...getDefinition(MOX_ID),
        id: WATCHER_ID,
        name: "Not-Sacrificed Watcher",
        triggerDescriptors: [
            {
                id: ABILITY_ID,
                oracleText: "test not-sacrificed condition",
                head: {
                    kind: "left-to-graveyard",
                    scope: "yours",
                    filter: { types: ["Artifact"] },
                },
                condition: { kind: "departed-not-sacrificed" },
                effects: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ],
    });
}

/** Firings on the stack once `leave` has happened, and the life gained once
 *  every one of them has resolved. */
function play(leave: (state: GameState) => void) {
    return withTemporaryDefinition(watcher(), () => {
        const mine = { controllerId: "p1", ownerId: "p1" };
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(WATCHER_ID, { id: "src", ...mine }),
                        makeInstance(MOX_ID, { id: "art", ...mine }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        const before = state.players[0].life;
        leave(state);
        processPendingActionTriggers(state);
        const fired = state.stack.filter(
            (item) => item.triggeredAbilityId === ABILITY_ID
        ).length;
        while (state.stack.length > 0) resolveTopOfStack(state);
        return { fired, gained: state.players[0].life - before };
    });
}

describe("departed-not-sacrificed condition (CR 603.4)", () => {
    it("fires and resolves when the artifact was destroyed (CR 701.8a)", () => {
        expect(play((state) => destroyWithReplacements(state, "art"))).toEqual({
            fired: 1,
            gained: 1,
        });
    });

    it("fires and resolves when a state-based action or an effect put it there", () => {
        expect(
            play((state) => removePermanentTo(state, "art", "graveyard"))
        ).toEqual({ fired: 1, gained: 1 });
    });

    it("does not fire when the artifact was sacrificed (CR 701.21a)", () => {
        expect(
            play((state) =>
                removePermanentTo(state, "art", "graveyard", "sacrifice")
            )
        ).toEqual({ fired: 0, gained: 0 });
    });

    it("reads the source's own departure the same way (CR 603.10a)", () => {
        expect(
            play((state) => destroyWithReplacements(state, "src")).fired
        ).toBe(1);
        expect(
            play((state) =>
                removePermanentTo(state, "src", "graveyard", "sacrifice")
            ).fired
        ).toBe(0);
    });

    it("re-checks the same event as the ability resolves, and fails closed on any other", () => {
        const ability = watcher().triggeredAbilities!.find(
            (a) => a.id === ABILITY_ID
        )!;
        const self = { id: "src", controllerId: "p1" } as PermanentView;
        const left = (cause?: "sacrifice" | "destroy"): GameEvent => ({
            type: "PERMANENT_LEFT",
            instanceId: "art",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Artifact"],
            wasAura: false,
            toZone: "graveyard",
            ...(cause !== undefined ? { cause } : {}),
        });
        expect(ability.interveningIf).toBeDefined();
        expect(ability.interveningIf!(left(), self)).toBe(true);
        expect(ability.interveningIf!(left("destroy"), self)).toBe(true);
        expect(ability.interveningIf!(left("sacrifice"), self)).toBe(false);

        // The entry head names no departure, so the condition has none to read.
        const misplaced = expandCompiledTriggers({
            ...getDefinition(MOX_ID),
            id: WATCHER_ID,
            triggerDescriptors: [
                {
                    id: ABILITY_ID,
                    oracleText: "test misplaced not-sacrificed condition",
                    head: { kind: "entered", scope: "yours" },
                    condition: { kind: "departed-not-sacrificed" },
                    effects: [
                        { op: "gainLife", player: "controller", amount: 1 },
                    ],
                },
            ],
        }).triggeredAbilities!.find((a) => a.id === ABILITY_ID)!;
        expect(
            misplaced.matches(
                {
                    type: "PERMANENT_ENTERED",
                    instanceId: "art",
                    controllerId: "p1",
                    types: ["Artifact"],
                },
                self
            )
        ).toBe(false);
    });
});
