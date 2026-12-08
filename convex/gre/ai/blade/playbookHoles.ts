// The `must` tier's half of the Playbook's census of holes (issue #12049):
// every `must` entry's real root question, as the search would ask the
// Playbook — the candidates of `playbookRootCandidates`, built exactly as the
// blade runner builds the entry (`runBladeScenario`), at its first seed.
//
// Only the root is built: no search runs, so the whole tier is read in the
// time it takes to build its positions. An entry the Bot answers without a
// search — a seat it controls this turn, a forced window, one real move —
// asks no question and is not counted.

import { actedSeatFor } from "../../expectedInput";
import { decidingPlayer, playbookRootCandidates } from "../../search";
import type { PlaybookMustQuestion } from "../playbook/holes";
import { buildBladeState } from "./build";
import { seatPlayerId } from "./matcher";
import { bladeScenariosForTier } from "./registry";
import { bladeDeckKnowledge, forcedSeatAnswer } from "./runner";
import { applyBladeRevisit } from "./setup";
import type { BladeScenario } from "./types";

/** The root question of each entry of `scenarios` that asks one. */
export function bladePlaybookQuestions(
    scenarios: readonly BladeScenario[] = bladeScenariosForTier("must")
): PlaybookMustQuestion[] {
    const out: PlaybookMustQuestion[] = [];
    for (let i = 0; i < scenarios.length; i++) {
        const scenario = scenarios[i];
        const state = buildBladeState(scenario);
        const botId = seatPlayerId(state, scenario.bot);
        const repetition = scenario.revisit
            ? applyBladeRevisit(state, scenario, botId)
            : undefined;
        const seatId = actedSeatFor(state, botId) ?? botId;
        if (seatId !== botId) continue;
        if (forcedSeatAnswer(state, decidingPlayer(state), seatId)) continue;
        const real = playbookRootCandidates(
            state,
            botId,
            bladeDeckKnowledge(state, scenario),
            repetition
        );
        if (!real) continue;
        out.push({
            label: scenario.label,
            kinds: real.moves.map((move) => move.kind),
        });
    }
    return out;
}
