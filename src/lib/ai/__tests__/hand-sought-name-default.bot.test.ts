/**
 * Issue #9551 — the live Brain's view of a hand-sought name window (Cabal
 * Therapy: "Target player reveals their hand and discards all cards with that
 * name", CR 701.20a / 701.9), through the REAL projection: the window is a
 * search node, and the no-worker default names a card the bot knows is in
 * that hand rather than a registry-order name.
 */

import { describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import { buildBladeState, findBladeScenario } from "@convex/gre/ai/blade";
import { buildPositionFromSpec } from "@convex/gre/ai/blade/build";
import { seatPlayerId } from "@convex/gre/ai/blade/matcher";
import { soleMoveBoard } from "@convex/gre/ai/__tests__/soleMoveBoards.helper";
import type { GameState } from "@convex/gre/state";
import { buildBotView } from "../bot-view";

const REVEALED =
    "Hand-sought name: Cabal Therapy names a card from the hand a reveal showed";
const DECKLIST =
    "Hand-sought name: Cabal Therapy names a nonland card of the known decklist";

function revealed(): GameState {
    const entry = findBladeScenario(REVEALED);
    if (!entry) throw new Error(`No blade entry "${REVEALED}"`);
    return buildBladeState(entry);
}

function unrevealed(): GameState {
    const { spec, setup } = soleMoveBoard(DECKLIST);
    return buildPositionFromSpec(spec, setup, DECKLIST);
}

function viewOf(state: GameState) {
    const bot = seatPlayerId(state, "me");
    return buildBotView(projectPublicState(state, 1, bot), bot).owedChoice;
}

describe("hand-sought name window in the bot view (issue #9551)", () => {
    it("is a search node on the projected state", () => {
        expect(viewOf(revealed())?.searchable).toBe(true);
    });

    it("defaults to a nonland card the reveal showed in the target's hand", () => {
        expect(["Counterspell", "Lightning Bolt"]).toContain(
            viewOf(revealed())?.nameCardDefault
        );
    });

    it("never reads an unrevealed hand: the default is not the hidden card", () => {
        expect(viewOf(unrevealed())?.nameCardDefault).not.toBe(
            "Lightning Bolt"
        );
    });
});
