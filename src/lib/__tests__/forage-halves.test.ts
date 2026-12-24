// The client hint for a forage cost (CR 701.61a, CR 118.3): which halves the
// projected board can pay.

import { describe, expect, it } from "vitest";
import type { TriggerStateView } from "@convex/cards/types";
import { openForageHalvesInView } from "../forage-halves";

const view = (graveyard: string[], subtypes: string[]) =>
    ({
        players: [
            {
                id: "p1",
                graveyard: graveyard.map((id) => ({ id })),
                battlefield: [{ id: "perm", subtypes, types: ["Artifact"] }],
            },
        ],
    }) as unknown as TriggerStateView;

describe("openForageHalvesInView", () => {
    it("three other graveyard cards and a Food open both halves", () => {
        expect(
            openForageHalvesInView("p1", "src", view(["a", "b", "c"], ["Food"]))
        ).toEqual(["exile", "sacrifice"]);
    });

    it("the source's own card does not count, and a Clue is no Food", () => {
        expect(
            openForageHalvesInView(
                "p1",
                "src",
                view(["a", "b", "src"], ["Clue"])
            )
        ).toEqual([]);
    });
});
