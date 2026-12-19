// Learn end to end (CR 701.48a): "You may discard a card. If you do, draw a
// card. If you didn't discard a card, you may reveal a Lesson card you own
// from outside the game and put it into your hand."
//
//   GRE     — a `learnOps` spell resolves and suspends on the discard may-pay;
//   game.ts — the REGISTERED `submitMayPay` declines it and saves the state,
//             now suspended on the Lesson pick;
//   WIRE/UI — the REAL `OutsideGameCardPick`, fed from `projectPublicState`
//             over that SAVED state, offers the Lesson and not the other
//             sideboard instant;
//   game.ts — the REGISTERED `submitResolutionChoice` brings the Lesson in,
//             and the opponent's projection names it (the reveal).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import { getCardByName } from "@convex/cards";
import { withTemporaryDefinitionAsync } from "@convex/cards/registry";
import type { CardDefinition } from "@convex/cards/types";
import { learnOps } from "@convex/cards/abilities/learn";
import { submitMayPay, submitResolutionChoice } from "@convex/game";
import { projectPublicState } from "@convex/gameProjections";
import {
    getPlayer,
    resolveTopOfStack,
    type GameState,
} from "@convex/gre/state";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import type { CardInstance, Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import { MinimizedChoiceContext } from "~/hooks/useMinimizedChoice";
import { PendingChoiceBufferContext } from "~/hooks/usePendingChoiceBuffer";
import {
    noopMinimizedChoice,
    noopPendingChoiceBuffer,
} from "~/lib/testing/board-context";

const cardsPileSpy = vi.fn();
vi.mock("../cards-pile", () => ({
    default: (props: { cards: CardInstance[] }) => {
        cardsPileSpy(props);
        return <div data-testid="cards-pile" />;
    },
}));

import OutsideGameCardPick from "../outside-game-card-pick";

const LESSON = getCardByName("Firebending Lesson").id; // Instant — Lesson
const BOLT = getCardByName("Lightning Bolt").id; // Instant, no Lesson
const MOUNTAIN = getCardByName("Mountain").id;
const GAME_ID = "game-1";

const LEARN_SPELL: CardDefinition = {
    id: "t11558-fullpath-learn",
    name: "t11558-fullpath-learn",
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    effects: learnOps("$learned1"),
};

const card = (defId: string, id: string, zone: "hand" | "exile") =>
    makeInstance(defId, { id, controllerId: "p1", ownerId: "p1", zone });

/** p1 resolved the Learn spell holding a Mountain, owning a Lesson and a
 *  non-Lesson instant outside the game: the discard may-pay is pending. */
function learning(): GameState {
    const state = makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                hand: [card(MOUNTAIN, "h-mountain", "hand")],
                outsideGame: [
                    card(BOLT, "sb-bolt", "exile"),
                    card(LESSON, "sb-lesson", "exile"),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    pushSpell(state, LEARN_SPELL.id, "p1");
    resolveTopOfStack(state);
    return state;
}

function renderPick(state: GameState) {
    const view = projectPublicState(state, 1, "p1");
    const ctx = {
        gameId: GAME_ID,
        playerId: "p1",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: view.stack.length,
        stackItems: view.stack,
        allPlayers: view.players as unknown as Player[],
        pendingChoices: view.pendingChoices,
    } as unknown as React.ContextType<typeof GameContext>;
    render(
        <GameContext value={ctx}>
            <PendingChoiceBufferContext value={noopPendingChoiceBuffer}>
                <MinimizedChoiceContext value={noopMinimizedChoice}>
                    <OutsideGameCardPick />
                </MinimizedChoiceContext>
            </PendingChoiceBufferContext>
        </GameContext>
    );
}

afterEach(() => {
    cleanup();
    cardsPileSpy.mockClear();
});

describe("Learn — GRE → game.ts → wire → pick (CR 701.48a)", () => {
    it("a declined discard offers the Lesson on the client, and the pick brings it in revealed", async () => {
        await withTemporaryDefinitionAsync(LEARN_SPELL, async () => {
            const state = learning();
            expect(state.pendingChoices![0]!.kind).toBe("may-pay");

            // Decline the discard through the registered mutation.
            const payStub = makeMutationCtx("p1", [gameStateSeed(state)]);
            await runMutation(
                submitMayPay as unknown as Handler<
                    { gameId: string; playerId: string; accept: boolean },
                    void
                >,
                payStub.ctx,
                { gameId: GAME_ID, playerId: "p1", accept: false }
            );
            const saved = payStub.state();
            const head = saved.pendingChoices![0]!;
            expect(head.kind).toBe("choose-outside-game-card");

            // The client's pick, read off the saved state's projection.
            renderPick(saved);
            const shown = cardsPileSpy.mock.calls.at(-1)?.[0].cards as
                | CardInstance[]
                | undefined;
            expect(shown?.map((c) => (c.card as { id: string }).id)).toEqual([
                LESSON,
            ]);

            // The pick, through the registered mutation.
            const pickStub = makeMutationCtx("p1", [
                gameStateSeed(saved),
                { _id: GAME_ID, __table: "games", cardIds: [] },
            ]);
            await runMutation(
                submitResolutionChoice as unknown as Handler<
                    Record<string, unknown>,
                    void
                >,
                pickStub.ctx,
                {
                    gameId: GAME_ID,
                    playerId: "p1",
                    stackItemId: head.stackItemId,
                    step: head.step,
                    choiceId: head.choiceId,
                    cardInstanceIds: ["sb-lesson"],
                }
            );
            const after = pickStub.state();
            expect(getPlayer(after, "p1").hand.map((c) => c.id)).toEqual([
                "h-mountain",
                "sb-lesson",
            ]);
            // CR 701.20a — revealed: the opponent's wire names the Lesson.
            const oppHand = projectPublicState(after, 2, "p2").players.find(
                (p) => p.id === "p1"
            )!.hand;
            expect(oppHand.map((c) => c?.card.id ?? null)).toEqual([
                null,
                LESSON,
            ]);
        });
    });
});
