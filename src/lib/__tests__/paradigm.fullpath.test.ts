// Paradigm end to end (CR 702.192a): the GRE schedules the trigger on the first
// resolution and fires it at the controller's precombat main phase; the trigger
// crosses the projection and the client's one stack-text resolver prints it; the
// cast offer crosses with the copy beside the card in exile; the answer the
// client sends (the `submitResolutionChoice` seam) puts the copy on the stack.
import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "@convex/cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "@convex/cards/registry";
import type { CardDefinition } from "@convex/cards/types";
import { projectPublicState } from "@convex/gameProjections";
import { PARADIGM_TRIGGER_TEXT } from "@convex/gre/paradigm";
import { advancePhase } from "@convex/gre/phases";
import { resolveTopOfStack, type GameState } from "@convex/gre/state";
import { getStackAbilityOracleText, stackAbilityKindOf } from "../card-utils";

const LESSON: CardDefinition = {
    id: "paradigm-fullpath-lesson",
    name: "Paradigm Full Path",
    rarity: "rare",
    manaCost: { X: 3, W: 2 },
    types: ["Sorcery"],
    subtypes: ["Lesson"],
    staticAbilities: ["paradigm"],
    effects: [{ op: "gainLife", amount: 3, player: "controller" }],
};

function atNextPrecombatMain(): GameState {
    const library = (owner: string) =>
        Array.from({ length: 10 }, (_, i) =>
            makeInstance(LESSON.id, {
                id: `${owner}-lib-${i}`,
                ownerId: owner,
                controllerId: owner,
                zone: "library",
            })
        );
    const state = makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", { library: library("p1") }),
            makePlayer("p2", { library: library("p2") }),
        ],
    });
    pushSpell(state, LESSON.id, "p1");
    resolveTopOfStack(state);
    for (let i = 0; i < 60; i++) {
        advancePhase(state);
        if (state.phase === "PRECOMBAT_MAIN" && state.activePlayerId === "p1")
            return state;
        state.stack = [];
    }
    throw new Error("never reached p1's next precombat main phase");
}

describe("Paradigm, GRE to projection to client (CR 702.192a)", () => {
    it("the trigger on the stack prints its text through the client resolver", () => {
        withTemporaryDefinition(LESSON, () => {
            const wire = projectPublicState(atNextPrecombatMain(), 1, "p2");
            const item = wire.stack[wire.stack.length - 1];
            expect(stackAbilityKindOf(item)).toBe("delayed");
            expect(getStackAbilityOracleText(item)).toBe(PARADIGM_TRIGGER_TEXT);
        });
    });

    it("the offer reaches the client with the copy in exile, and casting puts the copy on the stack", () => {
        withTemporaryDefinition(LESSON, () => {
            const state = atNextPrecombatMain();
            resolveTopOfStack(state);
            const wire = projectPublicState(state, 1, "p1");
            const offer = wire.pendingChoices?.[0];
            expect(offer?.playerId).toBe("p1");
            expect(offer?.subjectCardId).toBe(LESSON.id);
            expect(offer?.options?.map((o) => o.id)).toEqual([
                "cast",
                "decline",
            ]);
            expect(
                wire.players[0].exile.filter((c) => c.castCopyOfCard)
            ).toHaveLength(1);

            const lifeBefore = state.players[0].life;
            submitChoice(state, ["cast"]);
            const after = projectPublicState(state, 1, "p1");
            const spell = after.stack[after.stack.length - 1];
            expect(spell.isCopy).toBe(true);
            expect(spell.card).toEqual({ id: LESSON.id });
            resolveTopOfStack(state);
            expect(state.players[0].life).toBe(lifeBefore + 3);
        });
    });
});
