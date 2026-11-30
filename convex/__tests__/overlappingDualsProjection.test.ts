// Issue #10325 — the projected hand card carries "cast" in `legalActions` (the
// field the client's `actionable` ring reads) on a board of two overlapping
// dual lands, whichever of them entered first. CR 601.2h: "Partial payments
// are not allowed. Unpayable costs can't be paid." — a {U}{B} cost against an
// Island Swamp and a Plains Island is payable, so the affordance must show.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { projectPublicState } from "../gameProjections";

const PSYCHIC_FROG = "68924203-c3d9-41ce-8ca8-c6dd491eb3ca"; // {U}{B}
const TUNDRA = "a03e8c5b-f4ed-4fd7-ba05-db813ccc05eb"; // Plains Island
const UNDERGROUND_SEA = "ff76ac86-8a8a-47fe-9388-8950ca3e26c3"; // Island Swamp

describe("issue #10325 — projected cast affordance on overlapping duals (CR 601.2h)", () => {
    for (const landOrder of [
        [UNDERGROUND_SEA, TUNDRA],
        [TUNDRA, UNDERGROUND_SEA],
    ]) {
        it(`hand {U}{B} creature projects "cast" — ${landOrder[0] === TUNDRA ? "Plains Island" : "Island Swamp"} first`, () => {
            const frog = makeInstance(PSYCHIC_FROG, {
                controllerId: "p1",
                zone: "hand",
            });
            const p1 = makePlayer("p1", {
                hand: [frog],
                battlefield: landOrder.map((id) =>
                    makeInstance(id, {
                        controllerId: "p1",
                        zone: "battlefield",
                    })
                ),
            });
            const state = makeState({
                players: [p1, makePlayer("p2")],
                phase: "POSTCOMBAT_MAIN",
            });
            const projected = projectPublicState(state, 1, "p1");
            const slimFrog = projected.players[0].hand!.find(
                (c) => c?.id === frog.id
            );
            expect(slimFrog?.legalActions).toContain("cast");
        });
    }
});
