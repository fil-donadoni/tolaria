// CR 609.4b — a `mana-substitution` static that reaches EVERY player
// (`StaticManaSubstitution.grantee: "each-player"`, issue #14430): Mycosynth
// Lattice's "Players may spend mana as though it were mana of any color."
//
// The permission is read at payment time by `getManaSubstitutions`, the seam
// every payment, affordability and auto-tap site (server and Bot planner)
// already folds through, so these tests drive that seam and the pool check it
// feeds.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards";
import type { CardDefinition, StaticManaSubstitution } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getManaSubstitutions, isManaCostCovered } from "../state";
import { getDefinition } from "../../cards/index";

const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const SOURCE_ID = "test-14430-each-player-fixing";

function fixer(
    grantee: StaticManaSubstitution["grantee"] | "controller"
): CardDefinition {
    return {
        ...grizzlyBears(),
        id: SOURCE_ID,
        name: "Each-Player Fixer",
        staticEffects: [
            {
                kind: "mana-substitution",
                breadth: "any-color",
                ...(grantee === "each-player" ? { grantee } : {}),
            },
        ],
    };
}

function board() {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(SOURCE_ID, {
                        id: "fixer",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

describe('"players may spend mana as though it were mana of any color" (CR 609.4b)', () => {
    it("reaches the controller AND the opponent", () => {
        withTemporaryDefinition(fixer("each-player"), () => {
            const state = board();
            for (const player of ["p1", "p2"]) {
                const subs = getManaSubstitutions(state, player);
                expect(isManaCostCovered({ R: 1 }, { U: 1 }, subs)).toBe(true);
                // CR 105.1 — any COLOR: a {C} pip still wants colourless mana.
                expect(isManaCostCovered({ R: 1 }, { C: 1 }, subs)).toBe(false);
            }
        });
    });

    it("without `grantee` the static reaches its controller only (CR 109.5)", () => {
        withTemporaryDefinition(fixer("controller"), () => {
            const state = board();
            expect(
                isManaCostCovered(
                    { R: 1 },
                    { U: 1 },
                    getManaSubstitutions(state, "p1")
                )
            ).toBe(true);
            expect(getManaSubstitutions(state, "p2")).toEqual([]);
        });
    });

    it("ends for every player when the source leaves the battlefield (CR 611.3b)", () => {
        withTemporaryDefinition(fixer("each-player"), () => {
            const state = board();
            state.players[0].battlefield = [];
            expect(getManaSubstitutions(state, "p1")).toEqual([]);
            expect(getManaSubstitutions(state, "p2")).toEqual([]);
        });
    });
});
