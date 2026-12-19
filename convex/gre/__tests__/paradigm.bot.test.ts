// Paradigm's Bot reachability (CR 702.192a): the card is an ordinary cast from
// hand, and the free cast of the copy is a decision the Bot can answer —
// `enumerateMoves` at the parked offer holds both answers, and the cast one
// applies in the search sandbox, putting the copy on the stack.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { enumerateMoves } from "../moves";
import { advancePhase } from "../phases";
import { applyMoveInSearch } from "../search";
import { resolveTopOfStack, type GameState } from "../state";

const LESSON = "test:paradigm-bot-lesson";
registerTokenDefinition({
    id: LESSON,
    rarity: "rare",
    name: "Test Paradigm Bot Lesson",
    manaCost: { X: 1, G: 1 },
    types: ["Sorcery"],
    subtypes: ["Lesson"],
    staticAbilities: ["paradigm"],
    effects: [{ op: "gainLife", amount: 3, player: "controller" }],
});

function library(owner: string) {
    return Array.from({ length: 10 }, (_, i) =>
        makeInstance(LESSON, {
            id: `${owner}-lib-${i}`,
            ownerId: owner,
            controllerId: owner,
            zone: "library",
        })
    );
}

function board(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", { library: library("p1") }),
            makePlayer("p2", { library: library("p2") }),
        ],
    });
}

/** p1's paradigm spell has resolved, and its trigger is resolving at p1's next
 *  precombat main phase: the cast offer is parked. */
function atTheOffer(): GameState {
    const state = board();
    pushSpell(state, LESSON, "p1");
    resolveTopOfStack(state);
    for (let i = 0; i < 60; i++) {
        advancePhase(state);
        if (state.phase === "PRECOMBAT_MAIN" && state.activePlayerId === "p1")
            break;
        state.stack = [];
    }
    resolveTopOfStack(state);
    return state;
}

describe("Paradigm: Bot reachability (CR 702.192a)", () => {
    it("the card in hand is a cast move", () => {
        const state = board();
        const p1 = state.players[0];
        p1.hand = [
            makeInstance(LESSON, {
                id: "lesson",
                ownerId: "p1",
                controllerId: "p1",
                zone: "hand",
            }),
        ];
        p1.manaPool = { ...p1.manaPool, G: 2 };
        expect(
            enumerateMoves(state, "p1").some(
                (m) => m.kind === "cast-spell" && m.cardInstanceId === "lesson"
            )
        ).toBe(true);
    });

    it("the offer is a decision with both answers, and casting applies in the sandbox", () => {
        const state = atTheOffer();
        expect(state.pendingChoices?.[0]?.playerId).toBe("p1");
        const answers = enumerateMoves(state, "p1").flatMap((m) =>
            m.kind === "resolution-choice" ? [m] : []
        );
        expect(answers.map((m) => m.cardInstanceIds)).toEqual([
            ["cast"],
            ["decline"],
        ]);
        const sandbox = structuredClone(state);
        applyMoveInSearch(sandbox, "p1", answers[0]);
        const spell = sandbox.stack[sandbox.stack.length - 1];
        expect(spell?.isCopy).toBe(true);
        expect((spell!.card as { id?: string }).id).toBe(LESSON);
    });
});
