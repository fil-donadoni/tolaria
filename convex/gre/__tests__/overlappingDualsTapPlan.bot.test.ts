// Issue #10325 — the auto-tap planner finds a plan for a {U}{B} cost on two
// overlapping dual lands in EITHER battlefield order, so whenever the
// castability gate says "payable" the Bot (and auto-tap) can pay it.
//
// CR 601.2g: "If the total cost includes a mana payment, the player then has a
// chance to activate mana abilities". CR 601.2h: "Partial payments are not
// allowed. Unpayable costs can't be paid." The planner's least-flexible pick
// broke the {U} tie between the two duals by battlefield position, spent the
// Island Swamp on {U} when it came first, and then had no {B}.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { enumerateMoves, planManaPayment } from "../moves";

const PSYCHIC_FROG = "68924203-c3d9-41ce-8ca8-c6dd491eb3ca"; // {U}{B}
const TUNDRA = "a03e8c5b-f4ed-4fd7-ba05-db813ccc05eb"; // Plains Island
const UNDERGROUND_SEA = "ff76ac86-8a8a-47fe-9388-8950ca3e26c3"; // Island Swamp
const SCRUBLAND = "bebe39d4-21fb-46a4-a1ec-b97102e46c15"; // Plains Swamp

function board(landOrder: readonly string[]) {
    const frog = makeInstance(PSYCHIC_FROG, {
        controllerId: "p1",
        zone: "hand",
    });
    const lands = landOrder.map((id) =>
        makeInstance(id, { controllerId: "p1", zone: "battlefield" })
    );
    const p1 = makePlayer("p1", { hand: [frog], battlefield: lands });
    const state = makeState({
        players: [p1, makePlayer("p2")],
        phase: "POSTCOMBAT_MAIN",
    });
    return { state, frog, lands };
}

describe("issue #10325 — planManaPayment is order-independent (CR 601.2g / 601.2h)", () => {
    for (const landOrder of [
        [UNDERGROUND_SEA, TUNDRA],
        [TUNDRA, UNDERGROUND_SEA],
    ]) {
        const label =
            landOrder[0] === TUNDRA
                ? "Plains Island first"
                : "Island Swamp first";

        it(`taps both duals for {U}{B} — ${label}`, () => {
            const { state, lands } = board(landOrder);
            const plan = planManaPayment(state, state.players[0], {
                U: 1,
                B: 1,
            });
            expect(plan).not.toBeNull();
            expect(plan!.map((t) => t.cardInstanceId).sort()).toEqual(
                lands.map((l) => l.id).sort()
            );
        });

        it(`enumerates the cast-spell Move — ${label}`, () => {
            const { state, frog } = board(landOrder);
            const moves = enumerateMoves(state, "p1");
            expect(
                moves.some(
                    (m) =>
                        m.kind === "cast-spell" && m.cardInstanceId === frog.id
                )
            ).toBe(true);
        });
    }

    it("pays {W}{U}{B} off three pairwise-overlapping duals in every order", () => {
        const orders = [
            [TUNDRA, UNDERGROUND_SEA, SCRUBLAND],
            [TUNDRA, SCRUBLAND, UNDERGROUND_SEA],
            [UNDERGROUND_SEA, TUNDRA, SCRUBLAND],
            [UNDERGROUND_SEA, SCRUBLAND, TUNDRA],
            [SCRUBLAND, TUNDRA, UNDERGROUND_SEA],
            [SCRUBLAND, UNDERGROUND_SEA, TUNDRA],
        ];
        for (const order of orders) {
            const { state } = board(order);
            expect(
                planManaPayment(state, state.players[0], { W: 1, U: 1, B: 1 })
            ).toHaveLength(3);
        }
    });
});
