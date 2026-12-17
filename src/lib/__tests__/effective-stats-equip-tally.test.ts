// CR 702.6a — the client's layer view (`toLayerState`) carries each player's
// Equip tally, so Kíli the Resourceful's "first equip ability you activate each
// turn" grant is decided the same way the server decided it.
import { describe, it, expect } from "vitest";
import { toLayerState } from "../effective-stats";
import { equipActivatedThisTurn } from "@convex/gre/equipActivation";
import type { Player } from "~/types/game";

const player = (id: string, tally?: number) =>
    ({
        id,
        battlefield: [],
        graveyard: [],
        exile: [],
        hand: [],
        ...(tally ? { equipActivationsThisTurn: tally } : {}),
    }) as unknown as Player;

describe("toLayerState equip tally (CR 702.6a)", () => {
    it("copies the tally so the grant condition reads it", () => {
        const view = toLayerState(
            [player("p1", 1), player("p2")],
            undefined,
            undefined,
            undefined
        );
        expect(equipActivatedThisTurn(view, "p1")).toBe(true);
        expect(equipActivatedThisTurn(view, "p2")).toBe(false);
    });
});
