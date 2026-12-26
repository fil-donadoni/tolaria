// Per-card behavior test for SOS colorless cards
// (`convex/cards/sets/sos/colorless.cards.ts`).
// Together as One: Converge (CR 207.2c) — X = distinct colors of mana spent
// (CR 105.1); two target groups (CR 601.2c); draw, damage, life gain.

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import { resolveTopOfStack, type GameState } from "../../../../gre/state";
import { checkStateBasedActions } from "../../../../gre/sba";
import { getDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { togetherAsOne as togetherAsOneCard } from "../colorless.cards";

preloadDefinitions([togetherAsOneCard()]);

const togetherAsOne = getDefinition("ac2a8a66-e38c-42ab-83e1-d2d99ee48861");
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

function lib(owner: string, n: number) {
    return Array.from({ length: n }, (_, i) =>
        makeInstance(grizzlyBears.id, {
            id: `${owner}-lib-${i}`,
            controllerId: owner,
            ownerId: owner,
            zone: "library",
        })
    );
}

function makeBoard(): GameState {
    return makeState({
        players: [
            makePlayer("p1", { library: lib("p1", 6) }),
            makePlayer("p2", {
                library: lib("p2", 6),
                battlefield: [
                    makeInstance(grizzlyBears.id, {
                        id: "victim",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

describe("Together as One (CR 207.2c Converge, CR 105.1)", () => {
    it("X = colors spent: target player draws X, X damage to any target, you gain X", () => {
        const state = makeBoard();
        const item = pushSpell(state, togetherAsOne.id, "p1", [
            { type: "player", id: "p2" },
            { type: "player", id: "p1" },
        ]);
        // {W}{W}{U}{C}{C}{C}: W and U are two colours.
        item.notedManaSpent = { W: 2, U: 1, C: 3 };
        resolveTopOfStack(state);
        const [p1, p2] = state.players;
        expect(p2.hand.length).toBe(2);
        expect(p1.life).toBe(20 - 2 + 2);
        expect(p1.hand.length).toBe(0);
    });

    it("damage may hit a creature: X = 3 kills the 2/2 while p1 still gains", () => {
        const state = makeBoard();
        const item = pushSpell(state, togetherAsOne.id, "p1", [
            { type: "player", id: "p1" },
            { type: "permanent", id: "victim" },
        ]);
        item.notedManaSpent = { W: 1, U: 1, B: 1 };
        resolveTopOfStack(state);
        checkStateBasedActions(state); // CR 704.5g
        expect(
            state.players[1].battlefield.some((c) => c.id === "victim")
        ).toBe(false);
        expect(state.players[0].hand.length).toBe(3);
        expect(state.players[0].life).toBe(23);
    });

    it("colorless-only payment reads 0: nothing drawn, no damage, no life", () => {
        const state = makeBoard();
        const item = pushSpell(state, togetherAsOne.id, "p1", [
            { type: "player", id: "p2" },
            { type: "player", id: "p2" },
        ]);
        item.notedManaSpent = { C: 6 };
        resolveTopOfStack(state);
        expect(state.players[1].hand.length).toBe(0);
        expect(state.players[1].life).toBe(20);
        expect(state.players[0].life).toBe(20);
    });
});
