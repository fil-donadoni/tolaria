/**
 * A held action never costs the land drop (issue #12452) — the live consult
 * path on the reported position.
 *
 * The Bot on the play, turn 1, precombat main: three basics, Thoughtseize,
 * Once Upon a Time (free as the game's first spell) and two spells it cannot
 * cast, both seats' real libraries and decklists. The free Once Upon a Time
 * cast tops the material tie-break; the `last-window-deferral` hold keeps it
 * for the opponent's end step and answers the outcome-equal `pass`. Holding
 * the instant is not giving up the land drop: a land drop spends nothing the
 * held action needs, and the end step offers no land drop (CR 305.1). Before
 * the fix the Brain answered `pass` on every seed.
 *
 * Runs through `handleBrainRequest`, the handler the Brain Worker runs, on the
 * Bot's own projection with the seats' decklists as deck knowledge — the
 * inputs a live consult has — one case per seed of the blade entry the suite
 * gates (each case pays a single search).
 */

import { describe, expect, it } from "vitest";
import { projectPublicState } from "../../../gameProjections";
import { handleBrainRequest } from "../brainRequest";
import {
    bladeDeckKnowledge,
    bladeScenarioSeeds,
    buildBladeState,
    seatPlayerId,
} from "../blade";
import { positionNamed } from "../blade/__tests__/mechanismBoards.helper";

const LABEL =
    "turn-1 land drop: plays a land when the held free instant is the search's pick";
const scenario = positionNamed(LABEL);

describe("a held action never costs the land drop (CR 305.1, issue #12452)", () => {
    it("the blade entry exists", () => {
        expect(scenario, `blade entry "${LABEL}" must exist`).toBeDefined();
    });

    it.each(scenario ? bladeScenarioSeeds(scenario) : [])(
        "the live consult handler plays a land at seed %i",
        (seed) => {
            const state = buildBladeState(scenario!);
            const botId = seatPlayerId(state, scenario!.bot);
            const res = handleBrainRequest({
                id: seed,
                state: projectPublicState(state, 1, botId),
                botId,
                budget: scenario!.budget,
                deckKnowledge: bladeDeckKnowledge(state, scenario!),
                seed,
            });
            expect(res.error).toBeUndefined();
            expect(res.move?.kind).toBe("play-land");
        }
    );
});
