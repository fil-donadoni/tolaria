// CR 702.88a / 608.2g — the Bot takes the free recast of a SORCERY with
// rebound in its upkeep window. The window's cast branch is emitted only when
// `getLegalActions` offers the cast (`castWindowCandidates`), so a sorcery
// the timing gate refused there left the Bot with the decline alone.
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { resolveTopOfStack, type GameState } from "../state";
import { advancePhase } from "../phases";
import { searchWithTrace, type SearchBudget } from "../search";
import { enumerateMoves } from "../moves";
import { withTemporaryDefinition } from "../../cards/index";
import type { CardDefinition } from "../../cards/types";

const SORCERY_ID = "rebound-sorcery-bot-test";
const reboundDraw: CardDefinition = {
    id: SORCERY_ID,
    name: "Rebound Draw",
    rarity: "common",
    oracleText: "Draw two cards. Rebound.",
    manaCost: { U: 1, generic: 3 },
    types: ["Sorcery"],
    staticAbilities: ["rebound"],
    effects: [{ op: "draw", player: "controller", count: 2 }],
};

/** Past the evaluator's decking horizon (`deckingHorizon`, 12), so drawing
 *  two is not priced as decking oneself (issue #15598). */
const LIBRARY_SIZE = 40;

/** A hand-cast rebound sorcery resolves, the caster's next upkeep fires its
 *  delayed trigger, and resolving that opens the window. */
function openWindow(): { state: GameState; id: string } {
    const library = Array.from({ length: LIBRARY_SIZE }, (_, i) =>
        makeInstance(SORCERY_ID, {
            id: `lib-${i}`,
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        })
    );
    const oppLibrary = Array.from({ length: LIBRARY_SIZE }, (_, i) =>
        makeInstance(SORCERY_ID, {
            id: `opp-lib-${i}`,
            controllerId: "p2",
            ownerId: "p2",
            zone: "library",
        })
    );
    const state = makeState({
        players: [
            makePlayer("p1", { library }),
            makePlayer("p2", { library: oppLibrary }),
        ],
    });
    const item = pushSpell(state, SORCERY_ID, "p1");
    item.reboundFromHand = true;
    resolveTopOfStack(state);
    for (let i = 0; i < 40; i++) {
        if (state.phase === "UPKEEP" && state.activePlayerId === "p1") break;
        advancePhase(state);
    }
    resolveTopOfStack(state); // the reflexive trigger: opens the window
    expect(state.phase).toBe("UPKEEP");
    expect(state.pendingChoices?.[0]?.kind).toBe("rebound-cast");
    return { state, id: item.id };
}

describe("Bot: a sorcery with rebound in its upkeep window (CR 702.88a)", () => {
    it("the window offers the exile cast beside the decline", () => {
        withTemporaryDefinition(reboundDraw, () => {
            const { state, id } = openWindow();
            const moves = enumerateMoves(state, "p1");
            expect(moves).toContainEqual(
                expect.objectContaining({
                    kind: "cast-spell",
                    cardInstanceId: id,
                    castFromZone: "exile",
                })
            );
            expect(moves.map((m) => m.kind)).toContain("rebound-decline");
        });
    });

    it("the search casts it rather than declining", () => {
        withTemporaryDefinition(reboundDraw, () => {
            const { state, id } = openWindow();
            const budget: SearchBudget = { iterations: 200, timeMs: 100_000 };
            const { move } = searchWithTrace(state, "p1", budget, 0xc0ffee);
            expect(move).toMatchObject({
                kind: "cast-spell",
                cardInstanceId: id,
            });
        });
    });
});
