// CR 603.7a / 603.7b — "Sacrifice it when you lose control of this creature."
// The reanimating delayed trigger of Krovikan Vampire and Seraph creates a
// second delayed trigger watching the SOURCE: it fires the next time the
// trigger's controller stops controlling the source, by a control change or by
// the source leaving the battlefield, and sacrifices the returned creature.
import { describe, it, expect } from "vitest";
import {
    applyControlChange,
    removePermanentTo,
    resolveTopOfStack,
    revertControlChange,
} from "../state";
import { collectTriggers } from "../triggers";
import { fireDelayedTriggers } from "../phases";
import { projectPublicState } from "../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardInstanceState, GameState } from "../state";
import type { CardType } from "../../cards/types";

const SOURCES = [
    { name: "Krovikan Vampire", id: "717c5dda-8e38-4c76-b241-685198402284" },
    { name: "Seraph", id: "ab675291-3189-43f3-b11b-0724eca8b941" },
];

function victim(): CardInstanceState {
    return {
        id: "dead",
        card: { id: "fake-dead" },
        types: ["Creature"] as CardType[],
        subtypes: [],
        staticAbilities: [],
        power: 2,
        toughness: 2,
        controllerId: "p2",
        ownerId: "p2",
        zone: "battlefield",
        isTapped: false,
        damagedBySources: ["src"],
    };
}

/** Puts every trigger the pending events produced on the stack and resolves
 *  the stack down — the real collection pipeline, not a hand-built item. */
function drain(state: GameState): void {
    const events = state.pendingEvents ?? [];
    state.pendingEvents = undefined;
    state.stack.push(...collectTriggers(state, events));
    while (state.stack.length > 0) {
        resolveTopOfStack(state);
        const more = state.pendingEvents ?? [];
        state.pendingEvents = undefined;
        state.stack.push(...collectTriggers(state, more));
    }
}

/** The source kills the victim and returns it under p1's control at the end
 *  step: the board every case below starts from. */
function reanimated(sourceDefId: string): GameState {
    const src = makeInstance(sourceDefId, {
        id: "src",
        controllerId: "p1",
        ownerId: "p1",
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [src] }),
            makePlayer("p2", { battlefield: [victim()] }),
        ],
    });
    removePermanentTo(state, "dead", "graveyard");
    drain(state);
    return state;
}

function endStep(state: GameState): void {
    fireDelayedTriggers(state, "next-end-step");
    drain(state);
}

const onP1Battlefield = (state: GameState, id: string) =>
    state.players[0].battlefield.some((c) => c.id === id);
const inOwnersGraveyard = (state: GameState) =>
    state.players[1].graveyard.some((c) => c.id === "dead");

describe.each(SOURCES)(
    "$name — sacrifice it when you lose control of this creature (CR 603.7a)",
    ({ id }) => {
        it("returns the creature and arms a control-lost watch on the source", () => {
            const state = reanimated(id);
            endStep(state);
            expect(onP1Battlefield(state, "dead")).toBe(true);
            const watch = (state.delayedTriggers ?? []).find(
                (t) => t.timing === "control-lost"
            );
            expect(watch?.watchInstanceId).toBe("src");
            expect(watch?.controller).toBe("p1");
            // The armed watch crosses the wire (the stack view names it once
            // it fires; the pending instance rides the projected state).
            const projected = projectPublicState(state, 1, "p1");
            expect(
                (projected.delayedTriggers ?? []).some(
                    (t) => t.timing === "control-lost"
                )
            ).toBe(true);
        });

        it("sacrifices the returned creature when the source is stolen", () => {
            const state = reanimated(id);
            endStep(state);
            applyControlChange(state, "src", "p2", "thief");
            drain(state);
            expect(onP1Battlefield(state, "dead")).toBe(false);
            expect(inOwnersGraveyard(state)).toBe(true);
            // CR 603.7b — fired once, then gone.
            expect(
                (state.delayedTriggers ?? []).some(
                    (t) => t.timing === "control-lost"
                )
            ).toBe(false);
        });

        it("sacrifices the returned creature when the source leaves the battlefield", () => {
            const state = reanimated(id);
            endStep(state);
            removePermanentTo(state, "src", "graveyard");
            drain(state);
            expect(onP1Battlefield(state, "dead")).toBe(false);
            expect(inOwnersGraveyard(state)).toBe(true);
        });

        it("does not fire when another permanent changes control", () => {
            const state = reanimated(id);
            endStep(state);
            applyControlChange(state, "dead", "p2", "thief");
            drain(state);
            expect(
                state.players[1].battlefield.some((c) => c.id === "dead")
            ).toBe(true);
            expect(
                (state.delayedTriggers ?? []).some(
                    (t) => t.timing === "control-lost"
                )
            ).toBe(true);
        });

        it("a source already stolen when the creature returns waits for p1 to regain and lose it again", () => {
            const state = reanimated(id);
            applyControlChange(state, "src", "p2", "thief");
            drain(state);
            endStep(state);
            // The returned card stays: p1 did not control the source to lose.
            expect(onP1Battlefield(state, "dead")).toBe(true);
            revertControlChange(state, "src", "thief");
            drain(state);
            expect(onP1Battlefield(state, "dead")).toBe(true);
            applyControlChange(state, "src", "p2", "thief2");
            drain(state);
            expect(onP1Battlefield(state, "dead")).toBe(false);
            expect(inOwnersGraveyard(state)).toBe(true);
        });

        it("a source that leaves under another controller ends the watch unfired (CR 400.7)", () => {
            const state = reanimated(id);
            applyControlChange(state, "src", "p2", "thief");
            drain(state);
            endStep(state);
            removePermanentTo(state, "src", "graveyard");
            drain(state);
            expect(onP1Battlefield(state, "dead")).toBe(true);
            expect(
                (state.delayedTriggers ?? []).some(
                    (t) => t.timing === "control-lost"
                )
            ).toBe(false);
        });

        it("a source gone before the creature returns never makes p1 sacrifice it", () => {
            const state = reanimated(id);
            removePermanentTo(state, "src", "graveyard");
            drain(state);
            endStep(state);
            expect(onP1Battlefield(state, "dead")).toBe(true);
            expect(
                (state.delayedTriggers ?? []).some(
                    (t) => t.timing === "control-lost"
                )
            ).toBe(false);
        });
    }
);

describe("Seraph dying with the creature it damaged", () => {
    it("still returns the card, and no watch is armed (the source left first)", () => {
        const src = makeInstance("ab675291-3189-43f3-b11b-0724eca8b941", {
            id: "src",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [src] }),
                makePlayer("p2", { battlefield: [victim()] }),
            ],
        });
        removePermanentTo(state, "dead", "graveyard");
        removePermanentTo(state, "src", "graveyard");
        drain(state);
        endStep(state);
        expect(onP1Battlefield(state, "dead")).toBe(true);
        expect(
            (state.delayedTriggers ?? []).some(
                (t) => t.timing === "control-lost"
            )
        ).toBe(false);
    });
});
