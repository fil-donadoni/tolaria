// "Any time you could mulligan" — exile the hand, draw that many (CR 103.5b).
//
// Driven through the real London mulligan (`recordDeclaration`). The fixture is
// a synthetic variant served through `withTemporaryDefinition`: the mechanic is
// an engine shape, not a card.

import { describe, expect, it } from "vitest";
import { preloadDefinitions, withTemporaryDefinition } from "../../cards";
import { serumPowder } from "../../cards/sets/dst/colorless.cards";
import type { ExpandedCardDefinition } from "../../cards/types";
import {
    canExileHandAtMulligan,
    exileHandAndRedraw,
    makeMulliganState,
    recordDeclaration,
} from "../mulligan";
import type { GameState } from "../state";
import type { Phase } from "../types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";

const POWDER: ExpandedCardDefinition = {
    id: "test-14436-powder",
    name: "Test Mulligan Powder",
    rarity: "rare",
    oracleText:
        "Any time you could mulligan and this card is in your hand, you may exile all the cards from your hand, then draw that many cards.",
    manaCost: { generic: 3 },
    types: ["Artifact"],
    mulliganAction: "exile-hand-redraw",
};
const FILLER = "5b6ddce7-b9c5-431d-a0b0-46d4aa93cbcb";

function makeGame(powderInHand: boolean, powderId = POWDER.id): GameState {
    const build = (id: string, powder: boolean) => {
        const library = Array.from({ length: 60 }, (_, i) =>
            makeInstance(FILLER, {
                id: `${id}-card-${i}`,
                controllerId: id,
                ownerId: id,
                zone: "library",
            })
        );
        const hand = library.splice(0, 7).map((c) => ({
            ...c,
            zone: "hand" as const,
        }));
        if (powder)
            hand[0] = {
                ...makeInstance(powderId, {
                    id: `${id}-powder`,
                    controllerId: id,
                    ownerId: id,
                }),
                zone: "hand" as const,
            };
        return makePlayer(id, { hand, library });
    };
    const state = makeState({
        players: [build("p1", powderInHand), build("p2", false)],
        phase: "MULLIGAN" as Phase,
        rngSeed: 3,
        rngCounter: 0,
        priorityPlayerId: "p1",
    });
    state.mulligan = makeMulliganState(state);
    return state;
}

describe("exile the hand at a mulligan (CR 103.5b)", () => {
    it("exiles the whole hand, the card included, and draws that many", () => {
        withTemporaryDefinition(POWDER, () => {
            const state = makeGame(true);
            const before = state.players[0].hand.map((c) => c.id);
            exileHandAndRedraw(state, "p1");
            const p = state.players[0];
            expect(p.hand).toHaveLength(7);
            expect(p.exile.map((c) => c.id).sort()).toEqual([...before].sort());
            expect(p.library).toHaveLength(46);
            // Exile is a public zone: the opponent sees the exiled cards.
            expect(p.exile.every((c) => c.zone === "exile")).toBe(true);
        });
    });

    it("is not a mulligan: no bottom count, and the player still declares", () => {
        withTemporaryDefinition(POWDER, () => {
            const state = makeGame(true);
            exileHandAndRedraw(state, "p1");
            expect(state.mulligan?.mulligansTaken).toEqual([0, 0]);
            expect(state.mulligan?.declaringPlayerId).toBe("p1");
            expect(state.mulligan?.declarations[0]).toBeNull();
            recordDeclaration(state, "p1", "keep");
            expect(state.mulligan?.declarations[0]).toBe("keep");
        });
    });

    it("is refused without the card in hand, out of turn or after bottoming", () => {
        withTemporaryDefinition(POWDER, () => {
            const none = makeGame(false);
            expect(canExileHandAtMulligan(none, "p1")).toBe(false);
            expect(() => exileHandAndRedraw(none, "p1")).toThrow();
            const state = makeGame(true);
            expect(canExileHandAtMulligan(state, "p1")).toBe(true);
            expect(canExileHandAtMulligan(state, "p2")).toBe(false);
            state.mulligan!.bottoming = true;
            expect(canExileHandAtMulligan(state, "p1")).toBe(false);
        });
    });
});

describe("Serum Powder (CR 103.5b)", () => {
    it("the printed card exiles the hand and redraws", () => {
        const card = serumPowder();
        preloadDefinitions([card]);
        const state = makeGame(true, card.id);
        expect(canExileHandAtMulligan(state, "p1")).toBe(true);
        exileHandAndRedraw(state, "p1");
        expect(state.players[0].exile.map((c) => c.id)).toContain("p1-powder");
        expect(state.players[0].hand).toHaveLength(7);
    });
});
