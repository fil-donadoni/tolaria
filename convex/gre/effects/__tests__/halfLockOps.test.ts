// The `unlockHalf` / `lockHalf` Effect Script Ops (CR 709.5f / 709.5g): the
// chooser picks among the LOCKED halves to unlock, among the UNLOCKED ones to
// lock; one candidate is taken without a prompt, two raise an option-pick.
// The permanent Op test (ADR 0045 per-Op regime), with its wire assertion
// through `projectPublicState`.
import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import {
    registerTestRoom,
    TEST_ROOM,
} from "../../../cards/__tests__/permanentSplitCard.fixture";
import {
    lockStateDefinitionId,
    type SplitHalfSide,
} from "../../../cards/splitCard";
import type { EffectOp } from "../../../cards/types";
import { projectPublicState } from "../../../gameProjections";
import { applyPendingChoiceSubmit } from "../../pendingChoiceSubmit";
import { resolveTopOfStack, type GameState } from "../../state";

registerTestRoom();
const P = TEST_ROOM.id;

function registerScript(id: string, effects: EffectOp[]): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Sorcery"],
        effects,
    });
    return id;
}

const UNLOCK = registerScript("test-unlock-half-op", [
    { op: "unlockHalf", target: { target: 0 } },
]);
const LOCK = registerScript("test-lock-half-op", [
    { op: "lockHalf", target: { target: 0 } },
]);

const idOf = (c: { card: unknown }): string | undefined =>
    (c.card as { id?: string }).id;

function withRoom(unlocked: SplitHalfSide[]): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(lockStateDefinitionId(P, unlocked), {
                        id: "room",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

function cast(state: GameState, spell: string): void {
    pushSpell(state, spell, "p1", [{ type: "permanent", id: "room" }]);
    resolveTopOfStack(state);
}

function pick(state: GameState, side: SplitHalfSide): void {
    const head = state.pendingChoices![0];
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: [side],
    });
}

const roomOf = (state: GameState) =>
    state.players[0].battlefield.find((c) => c.id === "room")!;

describe("Effect Script Op: unlockHalf (CR 709.5f)", () => {
    it("unlocks the only locked half without a prompt", () => {
        const state = withRoom(["left"]);
        cast(state, UNLOCK);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(idOf(roomOf(state))).toBe(P);
        // Wire: the client reads the printed card with both doors' keywords.
        const seen = projectPublicState(state, 1, "p1").players[0]
            .battlefield[0];
        expect((seen.card as { id: string }).id).toBe(P);
    });

    it("offers a choice among the LOCKED halves only, and unlocks the one picked", () => {
        const state = withRoom([]);
        cast(state, UNLOCK);
        const choice = state.pendingChoices![0];
        expect(choice.playerId).toBe("p1");
        expect(
            (choice as { options?: { id: string; label: string }[] }).options
        ).toEqual([
            { id: "left", label: "Test Vestibule" },
            { id: "right", label: "Test Archive" },
        ]);
        pick(state, "right");
        expect(idOf(roomOf(state))).toBe(lockStateDefinitionId(P, ["right"]));
        expect(roomOf(state).staticAbilities).toEqual(["indestructible"]);
    });

    it("does nothing to a Room with no locked half", () => {
        const state = withRoom(["left", "right"]);
        cast(state, UNLOCK);
        expect(idOf(roomOf(state))).toBe(P);
    });

    it("skips a permanent that is not a permanent split card", () => {
        const state = withRoom([]);
        const bears = makeInstance(getCardByName("Grizzly Bears").id, {
            id: "bears",
        });
        state.players[0].battlefield.push(bears);
        pushSpell(state, UNLOCK, "p1", [{ type: "permanent", id: "bears" }]);
        resolveTopOfStack(state);
        expect(idOf(bears)).toBe(getCardByName("Grizzly Bears").id);
    });
});

describe("Effect Script Op: lockHalf (CR 709.5g)", () => {
    it("locks the only unlocked half without a prompt", () => {
        const state = withRoom(["left"]);
        cast(state, LOCK);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(idOf(roomOf(state))).toBe(lockStateDefinitionId(P, []));
        expect(roomOf(state).staticAbilities).toEqual([]);
    });

    it("offers a choice among the UNLOCKED halves, and locks the one picked", () => {
        const state = withRoom(["left", "right"]);
        cast(state, LOCK);
        pick(state, "left");
        expect(idOf(roomOf(state))).toBe(lockStateDefinitionId(P, ["right"]));
    });

    it("does nothing to a Room with no unlocked half", () => {
        const state = withRoom([]);
        cast(state, LOCK);
        expect(idOf(roomOf(state))).toBe(lockStateDefinitionId(P, []));
    });
});
