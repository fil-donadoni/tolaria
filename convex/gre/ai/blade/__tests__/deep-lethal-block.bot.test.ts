/**
 * Deep lethal-block — live regression guard for the LEAF `lethalUnblockedDelta`
 * seam (issue #1505).
 *
 * The position is not a blade entry: at the production 400-iteration budget the
 * crackback that punishes the greedy swing is beyond the rollout horizon and
 * the bot swings with or without the leaf term. So it runs here at 900 — the
 * window where the rollout reliably reaches the crackback but the search tree
 * has not yet expanded it to the real damage step (which would read the death
 * off the life total directly, leaf-independently) — the leaf term IS decisive.
 * WITH it the bot holds its only blocker back and survives; WITHOUT it
 * (`0 * lethalUnblockedDelta(...)` in `evaluate.ts`, `blockDeltaOf` untouched)
 * the bot swings the flyer for a free 3 and dies to the crackback. The five
 * seeds below were measured to flip cleanly on that mutation, so this test goes
 * red exactly when the leaf seam is removed.
 *
 * The root move is a `declare-attackers`, so the root `blockDeltaOf` block-
 * quality tie-break (gated on `declare-blockers`) is structurally inert — this
 * bites the leaf `evaluate` seam and nothing else.
 *
 * CR references: 508.1 (attack declaration), 508.1f (attacking taps), 509.1
 * (block declaration), 510.1c (combat damage to the defending player), 704.5a
 * (a player at 0 or less life loses).
 */

import { describe, it, expect } from "vitest";
import { runBladeScenario, type BladeScenario } from "..";

/** The window where the leaf term is decisive (see file header): high enough
 *  that the rollout reaches the crackback, low enough that the tree has not
 *  subsumed it via the terminal life check. */
const DECISIVE_ITERATIONS = 900;

/** The bot's own attack step: one 3/3 flyer, its only blocker, against four
 *  6/4s that kill it on the crackback unless the flyer stays home to block. */
const POSITION: BladeScenario = {
    label: "deep lethal block: does NOT greedily swing its only blocker",
    spec: {
        cards: [
            {
                name: "Phantom Monster",
                owner: "me",
                zone: "battlefield",
                summoningSick: false,
            },
            {
                name: "Craw Wurm",
                owner: "opp",
                zone: "battlefield",
                summoningSick: false,
                count: 4,
            },
        ],
        phase: "DECLARE_ATTACKERS",
        turn: 3,
        landCount: 0,
        libraryCount: 20,
    },
    bot: "me",
    budget: { iterations: DECISIVE_ITERATIONS },
    seeds: [1, 3, 5, 6, 8],
    tier: "must",
    expect: {
        mustNot: [{ kind: "declare-attackers", card: "Phantom Monster" }],
    },
};

describe("deep lethal block — leaf lethalUnblockedDelta guard (issue #1505)", () => {
    it("holds its only blocker back instead of swinging into a fatal crackback", () => {
        // Swinging the Phantom Monster is the blunder; every seed must reject it.
        const result = runBladeScenario(POSITION);

        expect(result.ok, result.failureMessage).toBe(true);
    });
});
