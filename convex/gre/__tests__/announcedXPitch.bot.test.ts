// Bot reachability for an alternative cost whose hand pitch names the spell's
// announced X (CR 118.9 / 107.3a — the Shoal cycle's "exile a black card with
// mana value X from your hand"). With no land, the pitch is the only cast.
//
// Seam: `enumerateCastMoves` → `searchPayableOwnAlternativeCosts` → the X
// axis (`announceableXForHandLeg`): one Move per mana value the hand can pitch,
// never X = 0 (no black card of mana value 0) and never an X no card matches.
// The search applier then charges the card of THAT mana value.
import { describe, expect, it } from "vitest";
import { enumerateMoves } from "../moves";
import { applyMoveForSearch } from "../applyMove";
import { getCardByName } from "../../cards";
import { makePlayer, makeState } from "../../cards/__tests__/setup.helper";
import type { GameState } from "../state";
import {
    ANNOUNCED_X_PITCH_ID,
    PITCH_BLACK_MANA_VALUE_X,
} from "./fixtures/announcedXPitchProbe.fixture";
import { ownedCard } from "./fixtures/altCostGraveyardExileProbe.fixture";

const RITUAL = getCardByName("Dark Ritual").id; // mana value 1
const TERROR = getCardByName("Terror").id; // mana value 2
const BOLT = getCardByName("Lightning Bolt").id; // red, mana value 1
const SPECTER = getCardByName("Hypnotic Specter").id;

function board(): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                hand: [
                    ownedCard(ANNOUNCED_X_PITCH_ID, "probe", "p1", "hand"),
                    ownedCard(RITUAL, "ritual", "p1", "hand"),
                    ownedCard(TERROR, "terror", "p1", "hand"),
                    ownedCard(BOLT, "bolt", "p1", "hand"),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    ownedCard(SPECTER, "specter", "p2", "battlefield"),
                ],
            }),
        ],
    });
}

const pitchCasts = (state: GameState) =>
    enumerateMoves(state, "p1").flatMap((m) =>
        m.kind === "cast-spell" &&
        m.cardInstanceId === "probe" &&
        m.alternativeCostId === PITCH_BLACK_MANA_VALUE_X.id
            ? [m]
            : []
    );

describe("announced-X pitch — Bot reachability (CR 118.9 / 107.3a)", () => {
    it("offers one pitch cast per mana value a black card in hand has", () => {
        const xs = [...new Set(pitchCasts(board()).map((m) => m.chosenX))];
        expect(xs.sort()).toEqual([1, 2]);
    });

    it("the search charges the card whose mana value is the Move's X", () => {
        const state = board();
        const atTwo = pitchCasts(state).find((m) => m.chosenX === 2)!;
        const next = applyMoveForSearch(state, "p1", atTwo);
        const p1 = next.players[0]!;
        expect(p1.exile.map((c) => c.id)).toEqual(["terror"]);
        expect(p1.hand.map((c) => c.id).sort()).toEqual(["bolt", "ritual"]);
    });
});
