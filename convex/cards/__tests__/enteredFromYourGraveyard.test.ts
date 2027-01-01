// "Whenever a creature enters, if it entered from your graveyard or you cast it
// from your graveyard, return this card from your graveyard to the battlefield
// tapped at the beginning of the next end step." (Prized Amalgam).
//
// CR 603.4 — the intervening "if" reads the entry the firing event records:
// put onto the battlefield out of a graveyard, a card only ever sits in its
// owner's graveyard (CR 400.3), so "your graveyard" is the entering card's
// owner; cast, the caster is "you" and the zone is a graveyard. CR 113.6m —
// the ability functions from the graveyard. CR 603.7c — the delayed return
// does nothing to a card that left the graveyard, even one that came back
// (CR 400.7). Every case drives the EXPANDED descriptor through the real
// entry emitter, trigger scan, stack resolution and delayed-trigger firing.

import { describe, expect, it } from "vitest";
import { fireDelayedTriggers } from "../../gre/phases";
import {
    emitPermanentEntered,
    moveCard,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { expandCompiledTriggers } from "../compiledTriggers";
import { getDefinition, withTemporaryDefinition } from "../index";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

// Grizzly Bears, through the registry seam (ADR 0114).
const BEARS_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const AMALGAM_ID = "test-15371-your-graveyard-delayed-return";
const ABILITY_ID = "test-15371-entered-from-your-graveyard";
const SOURCE = "amalgam";
const ENTERING = "bear";

/** The descriptor the grammar compiles Prized Amalgam's line into. */
const AMALGAM = expandCompiledTriggers({
    ...getDefinition(BEARS_ID),
    id: AMALGAM_ID,
    name: "Your Graveyard Delayed Returner",
    triggerDescriptors: [
        {
            id: ABILITY_ID,
            oracleText:
                "Whenever a creature enters, if it entered from your graveyard or you cast it from your graveyard, return this card from your graveyard to the battlefield tapped at the beginning of the next end step.",
            head: {
                kind: "entered",
                scope: "any",
                filter: { types: ["Creature"] },
            },
            condition: {
                kind: "entered-or-cast-from-graveyard",
                graveyard: "yours",
            },
            zone: "graveyard",
            effects: [
                {
                    op: "delayedTrigger",
                    timing: "next-end-step",
                    oracleText:
                        "Return this card from your graveyard to the battlefield tapped at the beginning of the next end step.",
                    capture: { $self: { ref: "$source" } },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$self" },
                            from: "graveyard",
                            to: "battlefield",
                            tapped: true,
                        },
                    ],
                },
            ],
        },
    ],
});

/** p1 holds the Amalgam in its graveyard; a Bear owned by `owner` has just
 *  been put onto the battlefield under `controller`'s control. */
function board(owner: string, controller: string): GameState {
    const amalgam = makeInstance(AMALGAM_ID, {
        id: SOURCE,
        controllerId: "p1",
        ownerId: "p1",
        zone: "graveyard",
    });
    const bear = makeInstance(BEARS_ID, {
        id: ENTERING,
        controllerId: controller,
        ownerId: owner,
        zone: "battlefield",
    });
    const state = makeState({
        phase: "PRECOMBAT_MAIN",
        players: [makePlayer("p1", { graveyard: [amalgam] }), makePlayer("p2")],
    });
    state.players.find((p) => p.id === controller)!.battlefield.push(bear);
    return state;
}

/** The Bear's entry, as the real emitter records it. */
function enter(
    state: GameState,
    cast?: { casterId: string; ownerId: string }
): void {
    const bear = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === ENTERING)!;
    state.pendingEvents = [];
    emitPermanentEntered(state, bear, {
        enteredFromGraveyard: true,
        ...(cast !== undefined
            ? { cast: { ...cast, fromZone: "graveyard" as const } }
            : {}),
    });
}

function firings(state: GameState) {
    return collectTriggers(state, state.pendingEvents ?? []).filter(
        (item) => item.triggeredAbilityId === ABILITY_ID
    );
}

function where(state: GameState): {
    zone: string;
    card: CardInstanceState;
} | null {
    for (const zone of ["graveyard", "battlefield", "exile"] as const) {
        const card = state.players[0]![zone].find((c) => c.id === SOURCE);
        if (card !== undefined) return { zone, card };
    }
    return null;
}

/** Fires, resolves the trigger, then the delayed return at the end step. */
function resolveThroughEndStep(
    state: GameState,
    between?: (state: GameState) => void
): void {
    const [item] = firings(state);
    state.stack.push(item!);
    resolveTopOfStack(state);
    between?.(state);
    state.phase = "END_STEP";
    fireDelayedTriggers(state, "next-end-step");
    while (state.stack.length > 0) resolveTopOfStack(state);
}

describe("entered from YOUR graveyard or cast from it (CR 603.4 + CR 400.3)", () => {
    it("a creature reanimated out of your graveyard fires it", () => {
        withTemporaryDefinition(AMALGAM, () => {
            const state = board("p1", "p1");
            enter(state);
            expect(firings(state).length).toBe(1);
        });
    });

    it("your card reanimated by an opponent still entered from your graveyard", () => {
        withTemporaryDefinition(AMALGAM, () => {
            const state = board("p1", "p2");
            enter(state);
            expect(firings(state).length).toBe(1);
        });
    });

    it("a creature out of an opponent's graveyard does not, under your control or theirs", () => {
        withTemporaryDefinition(AMALGAM, () => {
            const mine = board("p2", "p1");
            enter(mine);
            expect(firings(mine).length).toBe(0);
            const theirs = board("p2", "p2");
            enter(theirs);
            expect(firings(theirs).length).toBe(0);
        });
    });

    it("your cast from your graveyard fires it", () => {
        withTemporaryDefinition(AMALGAM, () => {
            const state = board("p1", "p1");
            enter(state, { casterId: "p1", ownerId: "p1" });
            expect(firings(state).length).toBe(1);
        });
    });

    it("an opponent's cast of your card from your graveyard does not", () => {
        withTemporaryDefinition(AMALGAM, () => {
            const state = board("p1", "p2");
            enter(state, { casterId: "p2", ownerId: "p1" });
            expect(firings(state).length).toBe(0);
        });
    });

    it("a creature that did not come from a graveyard does not", () => {
        withTemporaryDefinition(AMALGAM, () => {
            const state = board("p1", "p1");
            state.pendingEvents = [];
            emitPermanentEntered(
                state,
                state.players[0]!.battlefield.find((c) => c.id === ENTERING)!
            );
            expect(firings(state).length).toBe(0);
        });
    });
});

describe("the delayed return from the graveyard (CR 603.7c + CR 113.6m)", () => {
    it("returns the card to the battlefield tapped at the next end step", () => {
        withTemporaryDefinition(AMALGAM, () => {
            const state = board("p1", "p1");
            enter(state);
            resolveThroughEndStep(state, (s) => {
                // Scheduled, not done: the card waits in the graveyard.
                expect(where(s)?.zone).toBe("graveyard");
            });
            const now = where(state);
            expect(now?.zone).toBe("battlefield");
            expect(now?.card.isTapped).toBe(true);
        });
    });

    it("a card that left the graveyard before the end step stays where it went", () => {
        withTemporaryDefinition(AMALGAM, () => {
            const state = board("p1", "p1");
            enter(state);
            resolveThroughEndStep(state, (s) => {
                moveCard(s.players[0]!, SOURCE, "graveyard", "exile", s);
            });
            expect(where(state)?.zone).toBe("exile");
        });
    });

    it("a card that left and came back is a new object, left in the graveyard (CR 400.7)", () => {
        withTemporaryDefinition(AMALGAM, () => {
            const state = board("p1", "p1");
            enter(state);
            resolveThroughEndStep(state, (s) => {
                const p1 = s.players[0]!;
                moveCard(p1, SOURCE, "graveyard", "hand", s);
                moveCard(p1, SOURCE, "hand", "graveyard", s);
            });
            expect(where(state)?.zone).toBe("graveyard");
        });
    });
});
