// CR 503.1a / 603.2b / 113.6b — a card whose own graveyard-zone ability returns
// it to its owner's hand at the beginning of that player's upkeep ("At the
// beginning of your upkeep, you may return this card from your graveyard to
// your hand") is a hand card that arrives late, never a card thrown away. The
// evaluator prices it as held: in full while the return lands before its
// owner's next main phase, one deployment turn late once that turn's upkeep
// has passed. The announcement-variant ranking of a multi-card discard cost
// reads the same margin, so it gives that card up before one that stays gone.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { buildBladeState } from "../ai/blade/build";
import { cloneGameState } from "../clone";
import { DEFAULT_EVAL_WEIGHTS } from "../ai/evalWeights";
import { evaluateBreakdown, materialMargin } from "../evaluate";
import { enumerateMoves, type Move } from "../moves";
import { applyMoveInSearch, settleStackForBreakdown } from "../search";
import type { CardInstanceState, GameState } from "../state";
import type { Phase } from "../types";
import { positionNamed } from "../ai/blade/__tests__/mechanismBoards.helper";

const RETURNER = getCardByName("Squee, Goblin Nabob").id;
const VANILLA = getCardByName("Grizzly Bears").id;
const W = DEFAULT_EVAL_WEIGHTS;

const ENTRY =
    "multi-card discard cost: Zombie Infestation discards Squee and a land, not two lands";

function card(id: string, zone: "hand" | "graveyard"): CardInstanceState {
    return makeInstance(id, {
        id: `${zone}-${id}`,
        controllerId: "p1",
        ownerId: "p1",
        zone,
    });
}

function board(
    zone: "hand" | "graveyard",
    cardId: string,
    phase: Phase,
    activePlayerId: "p1" | "p2"
): GameState {
    return makeState({
        phase,
        activePlayerId,
        priorityPlayerId: activePlayerId,
        players: [
            makePlayer(
                "p1",
                zone === "hand"
                    ? { hand: [card(cardId, "hand")] }
                    : { graveyard: [card(cardId, "graveyard")] }
            ),
            makePlayer("p2"),
        ],
    });
}

function terms(state: GameState) {
    const b = evaluateBreakdown(state, "p1", W);
    return { hand: b.self.hand, reach: b.self.graveyardReach };
}

describe("an upkeep self-return to hand is a held card (CR 503.1a / 603.2b)", () => {
    it("on the opponent's turn it is worth exactly its held worth", () => {
        const held = terms(board("hand", RETURNER, "END_STEP", "p2"));
        const returning = terms(board("graveyard", RETURNER, "END_STEP", "p2"));
        expect(held.hand).toBeGreaterThan(0);
        expect(returning.hand).toBeCloseTo(held.hand, 6);
    });

    it("on its owner's turn past the upkeep it is held one turn late", () => {
        const held = terms(board("hand", RETURNER, "POSTCOMBAT_MAIN", "p1"));
        const returning = terms(
            board("graveyard", RETURNER, "POSTCOMBAT_MAIN", "p1")
        );
        expect(returning.hand).toBeGreaterThan(0);
        expect(returning.hand).toBeLessThan(held.hand);
    });

    it("is not credited twice: the graveyard-reach term skips it", () => {
        expect(
            terms(board("graveyard", RETURNER, "END_STEP", "p2")).reach
        ).toBe(0);
    });

    it("a card with no such return stays out of the hand term", () => {
        expect(terms(board("graveyard", VANILLA, "END_STEP", "p2")).hand).toBe(
            0
        );
    });
});

describe("a multi-card discard cost gives up the returning card (CR 701.9a)", () => {
    it("the resolved margin ranks a returner + land above two lands", () => {
        const scenario = positionNamed(ENTRY);
        if (!scenario) throw new Error(`missing blade entry: ${ENTRY}`);
        const state = buildBladeState(scenario);
        const me = state.players[0];
        const nameOf = (id: string) =>
            me.hand.find((c) => c.id === id)!.card.id;
        const returner = me.hand.find((c) => c.card.id === RETURNER)!.id;
        const lands = me.hand
            .filter((c) =>
                (
                    ["Swamp", "Mountain"].map(
                        (n) => getCardByName(n).id
                    ) as string[]
                ).includes(c.card.id as string)
            )
            .map((c) => c.id);
        const discards = (m: Move) =>
            m.kind === "activate-ability"
                ? (m.costPicks?.discardIds ?? [])
                : [];
        const reading = (m: Move) => {
            const probe = cloneGameState(state);
            applyMoveInSearch(probe, me.id, m);
            const settled = settleStackForBreakdown(probe, me.id, W);
            return (
                materialMargin(settled, me.id, W) -
                materialMargin(state, me.id, W)
            );
        };
        const moves = enumerateMoves(state, me.id);
        const twoLands = moves.find(
            (m) =>
                discards(m).length === 2 &&
                discards(m).every((id) => lands.includes(id))
        );
        const returnerPairs = moves.filter(
            (m) =>
                discards(m).includes(returner) &&
                discards(m).some((id) => lands.includes(id))
        );
        expect(twoLands).toBeDefined();
        expect(returnerPairs.length).toBeGreaterThan(0);
        expect(nameOf(returner)).toBe(RETURNER);
        for (const pair of returnerPairs) {
            expect(reading(pair)).toBeGreaterThan(reading(twoLands!));
        }
    });
});
