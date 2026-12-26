// Surface test for Gleaming Bastion's gated {W}/{U} mana ability (CR 602.5b,
// CR 400.7 "entered this turn"): the SAME board read by the server's mana
// gate and, after `projectPublicState`, by the client's `withManaLayers`
// reducer. The client twin must carry the engine turn, or the entry-stamp
// gate fails closed on the one turn it matters.

import { describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import { preloadDefinitions } from "@convex/cards/registry";
import { resolveCardExport } from "@convex/cards/defineCard";
import { gleamingBastion } from "@convex/cards/sets/msh/colorless.cards";
import { makeInstance, makeState } from "@convex/cards/__tests__/setup.helper";
import {
    getManaTapOptionsDetailed,
    manaGateBattlefields,
} from "@convex/gre/constants";
import { toManaBattlefields, withManaLayers } from "../card-utils";

preloadDefinitions([resolveCardExport(gleamingBastion)!]);

const BASTION = "c9131bf5-17e3-4aa6-97ed-ed6426b247d0";
const TURN = 5;

function serverSees(entered: number): boolean {
    const land = makeInstance(BASTION, {
        controllerId: "p1",
        enteredOnTurn: entered,
    });
    const state = makeState();
    state.turn = TURN;
    state.players[0].battlefield = [land];
    return getManaTapOptionsDetailed(
        land,
        "p1",
        manaGateBattlefields(state)
    ).some((o) => JSON.stringify(o).includes('"W"'));
}

function clientSees(entered: number): boolean {
    const land = makeInstance(BASTION, {
        controllerId: "p1",
        enteredOnTurn: entered,
    });
    const state = makeState();
    state.turn = TURN;
    state.players[0].battlefield = [land];
    const projected = projectPublicState(state, 1, "p1");
    const players = projected.players as unknown as Parameters<
        typeof withManaLayers
    >[0];
    const card = projected.players[0].battlefield[0]!;
    const manaPlayers = withManaLayers(
        players,
        projected.activePlayerId,
        undefined,
        undefined,
        projected.turn
    );
    return getManaTapOptionsDetailed(
        card as never,
        "p1",
        toManaBattlefields(manaPlayers as never)
    ).some((o) => JSON.stringify(o).includes('"W"'));
}

describe("Gleaming Bastion mana gate, server and client", () => {
    it("both offer {W} the turn the land entered", () => {
        expect(serverSees(TURN)).toBe(true);
        expect(clientSees(TURN)).toBe(true);
    });

    it("both withhold {W} on a later turn with no basic land", () => {
        expect(serverSees(TURN - 1)).toBe(false);
        expect(clientSees(TURN - 1)).toBe(false);
    });
});
