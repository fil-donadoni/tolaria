// CR 406.3 + CR 701.13 — `exileTopOfLibrary.knownTo`: "Target opponent exiles
// the top X cards of their library face down. You may look at and play those
// cards" — the exiling player is the opponent, the one who may look is the
// caster. Real card, real resolution, real projection (Outrageous Robbery).
import { describe, it, expect } from "vitest";
import { FACE_DOWN_CARD_ID, preloadDefinitions } from "../../cards";
import { outrageousRobbery } from "../../cards/sets/mkm/black.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../state";
import type { GameState } from "../state";
import { findCastableExileCard } from "../activation";
import { projectPublicState } from "../../gameProjections";

const ROBBERY_ID = "b87813fa-ad12-4062-bb9e-436d8418fba5";
const BEAR_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";

// A clean tree's registry lacks a new card (the catalogue is base-owned).
preloadDefinitions([outrageousRobbery()]);

function resolved(x: number): GameState {
    const lib = ["l1", "l2", "l3"].map((id) =>
        makeInstance(BEAR_ID, {
            id,
            controllerId: "p2",
            ownerId: "p2",
            zone: "library",
        })
    );
    const state = makeState({
        players: [makePlayer("p1"), makePlayer("p2", { library: lib })],
    });
    const item = pushSpell(state, ROBBERY_ID, "p1", [
        { type: "player", id: "p2" },
    ]);
    item.chosenX = x;
    resolveTopOfStack(state);
    return state;
}

describe("Outrageous Robbery (CR 406.3, CR 701.13)", () => {
    it("exiles the top X of the opponent's library face down, known to the caster alone", () => {
        const s = resolved(2);
        const exile = s.players[1].exile;
        expect(exile.map((c) => c.id).sort()).toEqual(["l1", "l2"]);
        expect(s.players[1].library.map((c) => c.id)).toEqual(["l3"]);
        for (const c of exile) {
            expect(c.knownTo).toEqual(["p1"]);
            expect(c.faceDownBy).toBe("face-down-exile");
        }
    });

    it("lets the caster, not the opponent, play them while exiled", () => {
        const s = resolved(2);
        expect(findCastableExileCard(s, "p1", "l1")).toBeDefined();
        expect(findCastableExileCard(s, "p2", "l1")).toBeUndefined();
        expect(s.players[1].exile[0].castFromExileManaSubstitution).toBe(
            "any-type"
        );
    });

    it("projects real cards to the caster and the sentinel to the opponent", () => {
        const s = resolved(2);
        const view = (viewer: string) =>
            projectPublicState(s, 1, viewer).players.find((p) => p.id === "p2")!
                .exile as unknown as { card: { id: string } }[];
        expect(view("p1").map((c) => c.card.id)).toEqual([BEAR_ID, BEAR_ID]);
        expect(view("p2").map((c) => c.card.id)).toEqual([
            FACE_DOWN_CARD_ID,
            FACE_DOWN_CARD_ID,
        ]);
    });
});
