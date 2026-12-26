// Per-card behavior tests for `convex/cards/sets/msh/colorless.cards.ts`.
// Fixtures from convex/cards/__tests__/setup.helper.ts.

import { describe, it, expect } from "vitest";
import { makeInstance, makeState } from "../../../__tests__/setup.helper";
import {
    getManaTapOptionsDetailed,
    manaGateBattlefields,
} from "../../../../gre/constants";
import type { GameState, CardInstanceState } from "../../../../gre/state";
import { getDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { resolveCardExport } from "../../../defineCard";
import { gleamingBastion as gleamingBastionExport } from "../colorless.cards";

// The PR head carries no definition-index row for the card (derived state is
// regenerated post-merge), so register the module's own definition.
preloadDefinitions([resolveCardExport(gleamingBastionExport)!]);

const BASTION = "c9131bf5-17e3-4aa6-97ed-ed6426b247d0";
const PLAINS = getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed").id;
const TURN = 5;

function produced(state: GameState, land: CardInstanceState): string[] {
    return getManaTapOptionsDetailed(
        land,
        "p1",
        manaGateBattlefields(state)
    ).flatMap((o) => Object.keys(o.mana ?? o));
}

function board(entered: number | undefined, withBasic: boolean) {
    const land = makeInstance(BASTION, {
        controllerId: "p1",
        ...(entered !== undefined ? { enteredOnTurn: entered } : {}),
    });
    const state = makeState();
    state.turn = TURN;
    state.players[0].battlefield = [
        land,
        ...(withBasic ? [makeInstance(PLAINS, { controllerId: "p1" })] : []),
    ];
    return { state, land };
}

describe("Gleaming Bastion (CR 605.1a mana ability; CR 602.5b restriction)", () => {
    it("offers W and U the turn it entered, with no basic land", () => {
        const { state, land } = board(TURN, false);
        expect(produced(state, land)).toEqual(
            expect.arrayContaining(["W", "U"])
        );
    });

    it("offers W and U on a later turn while a basic land is controlled", () => {
        const { state, land } = board(TURN - 1, true);
        expect(produced(state, land)).toEqual(
            expect.arrayContaining(["W", "U"])
        );
    });

    it("offers only {C} on a later turn with no basic land", () => {
        const { state, land } = board(TURN - 1, false);
        const out = produced(state, land);
        expect(out).toContain("C");
        expect(out).not.toContain("W");
        expect(out).not.toContain("U");
    });

    it("an unknown entry stamp is not 'entered this turn'", () => {
        const { state, land } = board(undefined, false);
        expect(produced(state, land)).not.toContain("W");
    });
});
