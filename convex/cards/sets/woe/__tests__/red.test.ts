// WOE — red cards (ADR 0043 colour-split test files). Torch the Tower: the
// bargained "instead" branch (CR 702.166b), the scry, and the death
// replacement that also covers a planeswalker (CR 614.1a, CR 704.5i).
import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import { getDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { torchTheTower } from "../red.cards";
import { resolveTopOfStack } from "../../../../gre/state";
import type { GameState } from "../../../../gre/state";
import { checkLethalDamageSBA, checkZeroLoyaltySBA } from "../../../../gre/sba";

preloadDefinitions([torchTheTower()]);
const TORCH = torchTheTower().id;
const BEARS = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870").id;
const WALKER = getDefinition("20bb8c55-4b0b-425f-8201-b54fa2fdde86").id;

function cast(
    victimDef: string,
    opts: { bargained?: boolean; loyalty?: number } = {}
): GameState {
    const victim = makeInstance(victimDef, {
        id: "victim",
        controllerId: "p2",
        ownerId: "p2",
        ...(opts.loyalty !== undefined
            ? { counters: { loyalty: opts.loyalty } }
            : {}),
    });
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: [
                    makeInstance(BEARS, {
                        id: "lib0",
                        ownerId: "p1",
                        zone: "library",
                    }),
                ],
            }),
            makePlayer("p2", { battlefield: [victim] }),
        ],
    });
    const item = pushSpell(state, TORCH, "p1", [
        { type: "permanent", id: "victim" },
    ]);
    if (opts.bargained) item.unkickedCostPayments = { bargain: 1 };
    resolveTopOfStack(state);
    // CR 704.3 — resolution only marks damage; the deaths wait for the SBAs.
    checkLethalDamageSBA(state);
    checkZeroLoyaltySBA(state);
    return state;
}

describe("Torch the Tower (CR 702.166b, CR 614.1a, CR 704.5i)", () => {
    it("unbargained deals 2 and exiles a creature it kills", () => {
        const state = cast(BEARS);
        const p2 = state.players[1];
        expect(p2.battlefield.some((c) => c.id === "victim")).toBe(false);
        expect(p2.graveyard.some((c) => c.id === "victim")).toBe(false);
        expect(p2.exile.some((c) => c.id === "victim")).toBe(true);
    });

    it("bargained deals 3 instead of 2", () => {
        // A 2/2 dies either way; a 3-toughness creature only to the 3.
        const tough = getDefinition("6bbf1eab-bc32-4835-b566-8634b1fe81b0").id; // 2/3
        const plain = cast(tough);
        expect(
            plain.players[1].battlefield.find((c) => c.id === "victim")
                ?.damageMarked
        ).toBe(2);
        const bargained = cast(tough, { bargained: true });
        expect(bargained.players[1].exile.some((c) => c.id === "victim")).toBe(
            true
        );
    });

    it("a planeswalker it empties is exiled, not put into the graveyard", () => {
        const state = cast(WALKER, { loyalty: 2 });
        const p2 = state.players[1];
        expect(p2.battlefield.some((c) => c.id === "victim")).toBe(false);
        expect(p2.graveyard.some((c) => c.id === "victim")).toBe(false);
        expect(p2.exile.some((c) => c.id === "victim")).toBe(true);
    });

    it("a planeswalker that survives keeps its loyalty reduced", () => {
        const state = cast(WALKER, { loyalty: 5 });
        const w = state.players[1].battlefield.find((c) => c.id === "victim");
        expect(w?.counters?.loyalty).toBe(3);
    });

    it("bargained opens a scry for the controller", () => {
        const state = cast(BEARS, { bargained: true });
        expect(state.pendingChoices?.length ?? 0).toBeGreaterThan(0);
    });
});
