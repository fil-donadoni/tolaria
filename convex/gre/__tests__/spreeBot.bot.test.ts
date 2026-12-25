// Spree (CR 702.172a) — the Bot side: the mode list sets the additional costs,
// so every enumerated cast carries exactly its modes' payments and a tap plan
// that covers them, and no combination the mana can't pay is offered.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { enumerateMoves, type Move } from "../moves";

type Cast = Extract<Move, { kind: "cast-spell" }>;

function casts(islands: number): Cast[] {
    const mine = (
        name: string,
        id: string,
        zone: "hand" | "battlefield" | "library"
    ) =>
        makeInstance(getCardByName(name).id, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            zone,
        });
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [mine("Three Steps Ahead", "steps", "hand")],
                battlefield: [
                    mine("Grizzly Bears", "bears", "battlefield"),
                    ...Array.from({ length: islands }, (_, i) =>
                        mine("Island", `island${i}`, "battlefield")
                    ),
                ],
                library: Array.from({ length: 5 }, (_, i) =>
                    mine("Plains", `lib${i}`, "library")
                ),
            }),
            makePlayer("p2"),
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    return enumerateMoves(state, "p1").filter(
        (m): m is Cast => m.kind === "cast-spell"
    );
}

/** "mode numbers → lands tapped", one row per distinct announcement. */
function announcements(islands: number): Record<string, number> {
    const out: Record<string, number> = {};
    for (const m of casts(islands)) {
        const modes = (m.chosenModeIds ?? []).map((id) => id.slice(-1));
        expect(m.kickerPayments).toEqual(
            Object.fromEntries(modes.map((n) => [`spree-${n}`, 1]))
        );
        out[modes.join("+")] = m.tapPlan.length;
    }
    return out;
}

describe("Spree — Bot enumeration (CR 702.172a)", () => {
    it.each([
        [2, {}],
        [3, { "3": 3 }],
        [4, { "2": 4, "3": 3 }],
        [6, { "2": 4, "3": 3, "2+3": 6 }],
    ])("%i Islands and nothing to counter", (islands, expected) => {
        expect(announcements(islands)).toEqual(expected);
    });
});
