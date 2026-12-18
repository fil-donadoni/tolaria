/**
 * `free-development` and a development move that costs its mover (issue
 * #13171). The tie-break swaps an outcome-equal `pass` for a land drop on the
 * premise that a land costs nothing; a played land whose own trigger damages
 * its player (CR 120.3a) breaks the premise, and at 1 life the damage loses
 * the game (CR 704.5a). `developmentCostsMover` reads the settled position, so
 * the rule leaves such a drop to the search.
 *
 * Two layers: the probe on the blade pair's boards (the extra land drop
 * under the "extra land deals damage to you" enchantment costs life; the
 * turn's first land, and any land without the enchantment, do not), and the
 * pair's anchor through the real search at its own budget and seeds. The
 * 12-life half runs in the blade suite.
 */

import { describe, expect, it } from "vitest";
import { findBladeScenario, runBladeScenario } from "../ai/blade";
import { buildBladeState } from "../ai/blade/runner";
import type { BladeScenario } from "../ai/blade/types";
import { DEFAULT_EVAL_WEIGHTS } from "../ai/evalWeights";
import { enumerateMoves } from "../moves";
import { developmentCostsMover } from "../search";

const ANCHOR =
    "Self-damaging land drop: passes instead of a Fastbond land drop at 1 life";
const PAIR = "Self-damaging land drop: plays the Fastbond land at 12 life";

function entry(label: string): BladeScenario {
    const found = findBladeScenario(label);
    if (!found) throw new Error(`blade entry "${label}" must exist`);
    return structuredClone(found);
}

/** Whether the first enumerated land drop on `scenario`'s board costs the bot. */
function landDropCosts(scenario: BladeScenario): boolean {
    const state = buildBladeState(scenario);
    const botId = state.players[0].id;
    const land = enumerateMoves(state, botId).find(
        (m) => m.kind === "play-land"
    );
    if (!land) throw new Error("fixture offers no land drop");
    return developmentCostsMover(state, land, botId, DEFAULT_EVAL_WEIGHTS);
}

describe("developmentCostsMover (CR 120.3a, CR 704.5a)", () => {
    it("reads an extra land drop whose trigger deals damage to its player as a cost", () => {
        expect(landDropCosts(entry(PAIR))).toBe(true);
    });

    it("reads the drop that loses the game as a cost", () => {
        expect(landDropCosts(entry(ANCHOR))).toBe(true);
    });

    it("reads the turn's first land, which fires no damage, as free (CR 305.2a)", () => {
        const scenario = entry(PAIR);
        scenario.spec.landsPlayed = { me: 0 };
        expect(landDropCosts(scenario)).toBe(false);
    });

    it("reads a land drop with no damaging trigger as free", () => {
        const scenario = entry(PAIR);
        scenario.spec.cards = scenario.spec.cards.filter(
            (c) => c.name !== "Fastbond"
        );
        scenario.spec.landsPlayed = { me: 0 };
        expect(landDropCosts(scenario)).toBe(false);
    });
});

describe("free-development leaves a self-damaging land drop to the search (issue #13171)", () => {
    it("passes at 1 life instead of the land drop that kills the bot", () => {
        const result = runBladeScenario(entry(ANCHOR));
        expect(result.ok, result.failureMessage).toBe(true);
    });
});

describe("an optional life payment is no cost of the drop (issue #13300)", () => {
    it("reads a pay-life-or-enter-tapped land face as free (CR 614.1c: declining is open)", () => {
        const scenario = findBladeScenario(
            "mdfc: plays the land face of a card whose front face is an instant"
        );
        if (!scenario) throw new Error("blade entry must exist");
        expect(landDropCosts(scenario)).toBe(false);
    });
});
