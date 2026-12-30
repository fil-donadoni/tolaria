// A draw head that functions from the graveyard — "When you draw your third
// card in a turn, return this card from your graveyard to the battlefield
// tapped." (Sneaky Snacker).
//
// CR 113.6m — an ability whose effect moves its object out of a zone
// functions only in that zone: the graveyard scan watches the draw, so the
// third card must be drawn while the card is already there. CR 121.2 — cards
// are drawn one at a time; the ordinal is the drawing player's own tally this
// turn. Every case drives the EXPANDED descriptor through the real trigger
// scan (`collectTriggers`) and the real stack resolution.

import { describe, expect, it } from "vitest";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { expandCompiledTriggers } from "../compiledTriggers";
import { getDefinition, withTemporaryDefinition } from "../index";
import type { GameEvent } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

// Grizzly Bears, through the registry seam (ADR 0114).
const BEARS_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const SNACKER_ID = "test-14428-graveyard-draw-watcher";
const ABILITY_ID = "test-14428-third-draw";
const SOURCE = "snacker";

/** The descriptor the grammar compiles Sneaky Snacker's line into. */
const SNACKER = expandCompiledTriggers({
    ...getDefinition(BEARS_ID),
    id: SNACKER_ID,
    name: "Graveyard Draw Watcher",
    triggerDescriptors: [
        {
            id: ABILITY_ID,
            oracleText:
                "When you draw your third card in a turn, return this card from your graveyard to the battlefield tapped.",
            head: { kind: "card-drawn", scope: "your", nthDrawThisTurn: 3 },
            zone: "graveyard",
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$source" },
                    to: "battlefield",
                    tapped: true,
                },
            ],
        },
    ],
});

/** CR 121.2 — the drawing player's draw of 0-based index `index` this turn. */
const drawn = (playerId: string, index: number): GameEvent => ({
    type: "CARD_DRAWN",
    playerId,
    count: 1,
    drawIndexThisTurn: index,
    isTurnBasedDrawStepDraw: false,
});

/** p1 holds the watcher in `zone`. */
function board(zone: "graveyard" | "battlefield"): GameState {
    const card = makeInstance(SNACKER_ID, {
        id: SOURCE,
        controllerId: "p1",
        ownerId: "p1",
    });
    return makeState({
        players: [makePlayer("p1", { [zone]: [card] }), makePlayer("p2")],
    });
}

function firings(state: GameState, events: GameEvent[]) {
    return collectTriggers(state, events).filter(
        (item) => item.triggeredAbilityId === ABILITY_ID
    );
}

function where(state: GameState): {
    zone: string;
    card: CardInstanceState;
} | null {
    for (const zone of ["graveyard", "battlefield", "exile"] as const) {
        const card = state.players[0]![zone].find((c) => c.id === SOURCE);
        if (card !== undefined) return { zone, card };
    }
    return null;
}

describe("draw head from the graveyard (CR 113.6m + CR 121.2)", () => {
    it("the controller's third draw of the turn fires it from the graveyard", () => {
        withTemporaryDefinition(SNACKER, () => {
            expect(firings(board("graveyard"), [drawn("p1", 2)]).length).toBe(
                1
            );
        });
    });

    it("any other ordinal, or an opponent's third draw, does not", () => {
        withTemporaryDefinition(SNACKER, () => {
            expect(
                firings(board("graveyard"), [
                    drawn("p1", 0),
                    drawn("p1", 1),
                    drawn("p1", 3),
                    drawn("p2", 2),
                ]).length
            ).toBe(0);
        });
    });

    it("the card on the battlefield watches no draw (CR 113.6b)", () => {
        withTemporaryDefinition(SNACKER, () => {
            expect(firings(board("battlefield"), [drawn("p1", 2)]).length).toBe(
                0
            );
        });
    });

    it("resolves by returning the card to the battlefield tapped", () => {
        withTemporaryDefinition(SNACKER, () => {
            const state = board("graveyard");
            const [item] = firings(state, [drawn("p1", 2)]);
            state.stack.push(item!);
            resolveTopOfStack(state);
            const now = where(state);
            expect(now?.zone).toBe("battlefield");
            expect(now?.card.isTapped).toBe(true);
        });
    });

    it("does nothing when the card has left the graveyard by resolution (CR 400.7)", () => {
        withTemporaryDefinition(SNACKER, () => {
            const state = board("graveyard");
            const [item] = firings(state, [drawn("p1", 2)]);
            state.stack.push(item!);
            const p1 = state.players[0]!;
            const card = p1.graveyard.splice(0, 1)[0]!;
            p1.exile.push(card);
            resolveTopOfStack(state);
            expect(where(state)?.zone).toBe("exile");
        });
    });
});
