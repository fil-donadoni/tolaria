// Learn (CR 701.48) — the keyword action's permanent test, `learnOps`.
//
//   CR 701.48a  "Learn" means "You may discard a card. If you do, draw a card.
//               If you didn't discard a card, you may reveal a Lesson card you
//               own from outside the game and put it into your hand."
//
// Driven through the real interpreter (`resolveTopOfStack`) and the real submit
// paths (`applyMayPaySubmit`, `applyPendingChoiceSubmit`); the reveal is read
// through `projectPublicState` for the opponent.
import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { getCardByName } from "../../cards";
import { learnOps } from "../../cards/abilities/learn";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
} from "../pendingChoiceSubmit";
import { getPlayer, resolveTopOfStack, type GameState } from "../state";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../effects/validate";

const LESSON = getCardByName("Firebending Lesson").id; // Instant — Lesson
const BOLT = getCardByName("Lightning Bolt").id; // Instant, no Lesson
const MOUNTAIN = getCardByName("Mountain").id;
const CRAW_WURM = getCardByName("Craw Wurm").id;

const LEARN_SPELL: CardDefinition = {
    id: "t11558-learn",
    name: "t11558-learn",
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    effects: learnOps("$learned1"),
};

const card = (defId: string, id: string, zone: "hand" | "library" | "exile") =>
    makeInstance(defId, { id, controllerId: "p1", ownerId: "p1", zone });

/** p1 holds `hand`, draws a Craw Wurm next, and owns a Lesson and a
 *  non-Lesson instant outside the game. */
function board(hand: string[]): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                hand: hand.map((id) => card(MOUNTAIN, id, "hand")),
                library: [card(CRAW_WURM, "lib-wurm", "library")],
                outsideGame: [
                    card(BOLT, "sb-bolt", "exile"),
                    card(LESSON, "sb-lesson", "exile"),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

function learn(state: GameState) {
    pushSpell(state, LEARN_SPELL.id, "p1");
    return resolveTopOfStack(state);
}

const handIds = (state: GameState) =>
    getPlayer(state, "p1").hand.map((c) => c.id);
const outsideIds = (state: GameState) =>
    (getPlayer(state, "p1").outsideGame ?? []).map((c) => c.id);

describe("Learn (CR 701.48a)", () => {
    it("validates as a script", () => {
        expect(validateEffectScript(LEARN_SPELL)).toEqual([]);
    });

    it("first asks whether to discard a card", () => {
        withTemporaryDefinition(LEARN_SPELL, () => {
            const state = board(["h-mountain"]);
            learn(state);
            const head = state.pendingChoices![0]!;
            expect(head.kind).toBe("may-pay");
            expect(head.playerId).toBe("p1");
        });
    });

    it("a discard draws a card and brings no Lesson in", () => {
        withTemporaryDefinition(LEARN_SPELL, () => {
            const state = board(["h-mountain"]);
            learn(state);
            applyMayPaySubmit(state, {
                playerId: "p1",
                accept: true,
                discardIds: ["h-mountain"],
            });
            expect(state.pendingChoices ?? []).toEqual([]);
            expect(handIds(state)).toEqual(["lib-wurm"]);
            expect(getPlayer(state, "p1").graveyard.map((c) => c.id)).toContain(
                "h-mountain"
            );
            expect(outsideIds(state)).toEqual(["sb-bolt", "sb-lesson"]);
        });
    });

    it("no discard: the pick offers only the Lessons owned outside the game, and the pick is revealed into hand", () => {
        withTemporaryDefinition(LEARN_SPELL, () => {
            const state = board(["h-mountain"]);
            learn(state);
            applyMayPaySubmit(state, { playerId: "p1", accept: false });
            const head = state.pendingChoices![0]!;
            expect(head.kind).toBe("choose-outside-game-card");
            expect(head.count).toEqual({ min: 0, max: 1 });
            expect(head.candidateIds).toEqual(["sb-lesson"]);
            applyPendingChoiceSubmit(state, {
                playerId: "p1",
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: ["sb-lesson"],
            });
            expect(handIds(state)).toEqual(["h-mountain", "sb-lesson"]);
            expect(outsideIds(state)).toEqual(["sb-bolt"]);
            // No card was drawn: the library still holds its one card.
            expect(getPlayer(state, "p1").library).toHaveLength(1);
            // CR 701.20a — the reveal: the opponent's view names the Lesson.
            const oppView = projectPublicState(state, 1, "p2").players.find(
                (p) => p.id === "p1"
            )!.hand;
            expect(oppView.map((c) => c?.card.id ?? null)).toEqual([
                null,
                LESSON,
            ]);
        });
    });

    it("declining both does nothing", () => {
        withTemporaryDefinition(LEARN_SPELL, () => {
            const state = board(["h-mountain"]);
            learn(state);
            applyMayPaySubmit(state, { playerId: "p1", accept: false });
            const head = state.pendingChoices![0]!;
            applyPendingChoiceSubmit(state, {
                playerId: "p1",
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: [],
            });
            expect(state.pendingChoices ?? []).toEqual([]);
            expect(handIds(state)).toEqual(["h-mountain"]);
            expect(outsideIds(state)).toEqual(["sb-bolt", "sb-lesson"]);
            expect(getPlayer(state, "p1").library).toHaveLength(1);
        });
    });

    it("an empty hand cannot discard, so the Lesson pick is the one offered", () => {
        withTemporaryDefinition(LEARN_SPELL, () => {
            const state = board([]);
            learn(state);
            // No discard prompt: the unpayable may-pay answers "no" itself.
            expect(state.pendingChoices).toHaveLength(1);
            const head = state.pendingChoices![0]!;
            expect(head.kind).toBe("choose-outside-game-card");
            expect(head.candidateIds).toEqual(["sb-lesson"]);
        });
    });
});
