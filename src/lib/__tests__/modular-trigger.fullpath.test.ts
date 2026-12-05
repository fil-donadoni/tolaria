// Modular's dies trigger (CR 702.43a, issue #10527), GRE → game.ts → UI with
// the REAL compiled Arcbound cards: the engine raises the target announcement
// (CR 603.3d), the wire projection carries the `requireTypes` filter the
// client's highlight reads (CR 205.2b — "target artifact creature"), the
// `game.ts` target commit puts the trigger on the stack, the "may" reaches the
// client as a prompt, and the moved counters reach the projected board.
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveTriggerOrder,
} from "../../../convex/cards/__tests__/setup.helper";
import { finalizeTargetSelection } from "../../../convex/game";
import { projectPublicState } from "../../../convex/gameProjections";
import { applyMayPaySubmit } from "../../../convex/gre/pendingChoiceSubmit";
import {
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type PendingTarget,
} from "../../../convex/gre/state";
import {
    getTriggeredAbilityOracleText,
    matchesPermanentTargetFilters,
} from "../card-utils";
import { getDefinition } from "../../../convex/cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const ARCBOUND_WORKER = "75561093-8892-4b51-813a-c933a06d8cbd";
const ARCBOUND_RAVAGER = "72c1a731-7854-42b1-8719-ac3c2a269c1f";

function permanent(
    defId: string,
    id: string,
    controllerId: string,
    extra: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(defId, {
        id,
        controllerId,
        ownerId: controllerId,
        zone: "battlefield",
        isSummoningSick: false,
        ...extra,
    });
}

function board(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                battlefield: [
                    permanent(ARCBOUND_WORKER, "worker", "p1", {
                        counters: { "+1/+1": 3 },
                    }),
                    permanent(ARCBOUND_RAVAGER, "ravager", "p1", {
                        counters: { "+1/+1": 1 },
                    }),
                    permanent(grizzlyBears().id, "bear", "p1"),
                ],
            }),
            makePlayer("p2", {
                battlefield: [permanent(ARCBOUND_WORKER, "theirs", "p2")],
            }),
        ],
    });
}

function projectedCard(state: GameState, id: string) {
    const projected = projectPublicState(state, 1, "p1");
    for (const p of projected.players) {
        const found = p.battlefield.find((c) => c.id === id);
        if (found) return { projected, card: found };
    }
    throw new Error(`${id} not projected`);
}

describe("Modular's dies trigger — GRE → game.ts → UI (CR 702.43a)", () => {
    it("highlights only artifact creatures, commits the pick, asks the may, and moves every counter", () => {
        const state = board();
        removePermanentTo(state, "worker", "graveyard", "destroy");
        processPendingActionTriggers(state);
        resolveTriggerOrder(state);

        // The announcement reaches the client with its filter intact.
        const projected = projectPublicState(state, 1, "p1");
        const pending = projected.pendingTarget as PendingTarget;
        expect(pending.playerId).toBe("p1");
        expect(pending.requireTypes).toEqual(["Artifact"]);
        const clickable = (id: string) => {
            const { card } = projectedCard(state, id);
            return matchesPermanentTargetFilters(
                card,
                pending,
                projected.players,
                projected.activePlayerId,
                undefined
            );
        };
        expect(clickable("ravager")).toBe(true);
        expect(clickable("theirs")).toBe(true);
        expect(clickable("bear")).toBe(false);

        // game.ts commits the client's pick and puts the trigger on the stack.
        state.pendingTarget!.selected = [{ type: "permanent", id: "ravager" }];
        finalizeTargetSelection(state, state.pendingTarget!, "p1");
        expect(state.stack.at(-1)?.triggeredAbilityId).toBe("modular");
        expect(state.stack.at(-1)?.targets).toEqual([
            { type: "permanent", id: "ravager" },
        ]);
        // The stack row reads the trigger's text off the projected item.
        const onStack = projectPublicState(state, 1, "p1").stack.at(-1)!;
        expect(
            getTriggeredAbilityOracleText(
                (onStack.card as { id: string }).id,
                onStack.triggeredAbilityId!
            )
        ).toMatch(/^Modular \(When this permanent is put into a graveyard/);

        // The "may" is a prompt the controller sees.
        resolveTopOfStack(state);
        const asked = projectPublicState(state, 1, "p1").pendingChoices ?? [];
        expect(asked[0]?.kind).toBe("may-pay");
        expect(asked[0]?.playerId).toBe("p1");

        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        expect(projectedCard(state, "ravager").card.counters).toEqual({
            "+1/+1": 4,
        });
    });
});
