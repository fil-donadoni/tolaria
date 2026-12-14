// Bot reachability for the per-card graveyard play grant covering lands
// (CR 305.1 / 116.2a — "Mill a card. You may play that card this turn."):
// `enumerateMoves` offers a `play-land` Move for the granted graveyard land and
// for no other graveyard land, and the search sandbox executor
// (`applyMoveForSearch`, through `resolvePlayLandSourceZone`) plays it.

import { describe, expect, it } from "vitest";
import { enumerateMoves } from "../moves";
import { applyMoveForSearch } from "../applyMove";
import type { GameState } from "../state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";

const MOUNTAIN = getCardByName("Mountain").id;
const FOREST = getCardByName("Forest").id;

/** A Mountain milled this turn under a land-inclusive play grant, beside a
 *  Forest that sits in the same graveyard ungranted. */
function grantedBoard(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                graveyard: [
                    makeInstance(MOUNTAIN, {
                        id: "granted",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "graveyard",
                        castableFromGraveyardBy: "p1",
                        castableFromGraveyardUntilTurn: 1,
                        castableFromGraveyardIncludesLand: true,
                    }),
                    makeInstance(FOREST, {
                        id: "ungranted",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "graveyard",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

describe("per-card graveyard land play grant — Bot reachability (CR 305.1)", () => {
    it("enumerateMoves offers play-land for the granted land only", () => {
        const plays = enumerateMoves(grantedBoard(), "p1").filter(
            (m) => m.kind === "play-land"
        );
        expect(plays).toEqual([
            { kind: "play-land", cardInstanceId: "granted" },
        ]);
    });

    it("applyMoveForSearch plays the granted land out of the graveyard", () => {
        const next = applyMoveForSearch(grantedBoard(), "p1", {
            kind: "play-land",
            cardInstanceId: "granted",
        });
        const p1 = next.players[0];
        expect(p1.battlefield.map((c) => c.id)).toEqual(["granted"]);
        expect(p1.graveyard.map((c) => c.id)).toEqual(["ungranted"]);
        expect(p1.landsPlayedThisTurn).toBe(1);
    });
});
