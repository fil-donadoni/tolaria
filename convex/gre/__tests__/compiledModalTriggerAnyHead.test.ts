// A compiled modal triggered ability behind a head whose factory takes no
// `modes` of its own — "Whenever you cast a spell, choose up to one —" — reaches
// the engine as a REAL modal trigger (CR 700.2b / 603.3c).
//
// The grammar test (`oracle/__tests__/modalTriggerHeads.test.ts`) proves the
// Oracle text lowers to the right descriptor. It cannot prove the rebuilt
// ability carries its modes through the cast head's factory, that "up to one"
// offers no mode as an answer, or that no mode removes the ability. So the
// card is compiled from its real Oracle row and driven through a real
// SPELL_CAST, the real announcement and the real resolution.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { darkRitual } from "../../cards/sets/lea/black.cards";
import { lightningBolt } from "../../cards/sets/lea/red.cards";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { legalActions } from "../legalActions";
import {
    emitSpellCastEvent,
    processPendingActionTriggers,
    resolveTopOfStack,
    type GameState,
} from "../state";

function register(
    id: string,
    card: ReturnType<typeof oracleCard>
): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name} is ${outcome.state}`);
    const definition = {
        ...outcome.definition,
        id,
        rarity: "rare" as const,
    } as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}

const HULLBREAKER_HORROR = register(
    "test-14447-hullbreaker-horror",
    oracleCard({
        oracleId: "d4a84e78-d9b9-4c67-8a4b-4329e65f0f15",
        name: "Hullbreaker Horror",
        manaCost: "{5}{U}{U}",
        typeLine: "Creature — Kraken Horror",
        oracleText:
            "Flash\nThis spell can't be countered.\nWhenever you cast a spell, choose up to one —\n• Return target spell you don't control to its owner's hand.\n• Return target nonland permanent to its owner's hand.",
        power: "7",
        toughness: "8",
    })
);

/** P2's Lightning Bolt is on the stack; P1, who controls the Horror, casts
 *  Dark Ritual over it. Returns the board once the trigger is put on the
 *  stack and its mode announcement is raised. */
function castOverOpponentSpell(): GameState {
    const state: GameState = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(HULLBREAKER_HORROR.id, {
                        id: "horror",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2", {}),
        ],
    });
    pushSpell(state, lightningBolt().id, "p2").id = "bolt";
    const ritual = pushSpell(state, darkRitual().id, "p1");
    ritual.id = "ritual";
    emitSpellCastEvent(state, ritual);
    processPendingActionTriggers(state);
    return state;
}

function announce(state: GameState, ids: string[]): void {
    const head = state.pendingChoices![0];
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: ids,
    });
}

const MODE_SPELL = "hullbreaker-horror-trigger-mode-1";
const MODE_PERMANENT = "hullbreaker-horror-trigger-mode-2";

describe("a modal trigger behind a cast head: choose up to one (CR 700.2b)", () => {
    it("the cast puts the ability on the stack and raises its mode announcement", () => {
        const state = castOverOpponentSpell();
        expect(state.stack.map((s) => s.id).slice(0, 2)).toEqual([
            "bolt",
            "ritual",
        ]);
        expect(state.stack).toHaveLength(3);
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("trigger-mode");
        expect(head.count).toEqual({ min: 0, max: 1 });
        expect(head.options?.map((o) => o.id)).toEqual([
            MODE_SPELL,
            MODE_PERMANENT,
        ]);
    });

    it("no mode is a legal answer: one more legal action than modes", () => {
        const state = castOverOpponentSpell();
        expect(legalActions(state)).toHaveLength(3);
    });

    it("choosing no mode removes the ability from the stack (CR 603.3c)", () => {
        const state = castOverOpponentSpell();
        announce(state, []);
        expect(state.stack.map((s) => s.id)).toEqual(["bolt", "ritual"]);
        expect(state.pendingChoices ?? []).toHaveLength(0);
    });

    it("the spell mode returns the opponent's spell to its owner's hand", () => {
        const state = castOverOpponentSpell();
        announce(state, [MODE_SPELL]);
        // CR 115.1 — the one spell P1 does not control is the sole target.
        const trigger = state.stack[state.stack.length - 1];
        expect(trigger.chosenModeIds).toEqual([MODE_SPELL]);
        expect(trigger.targets?.map((t) => t.id)).toEqual(["bolt"]);
        resolveTopOfStack(state);
        expect(state.stack.map((s) => s.id)).toEqual(["ritual"]);
        expect(state.players[1].hand.map((c) => c.card.id)).toEqual([
            lightningBolt().id,
        ]);
    });
});
