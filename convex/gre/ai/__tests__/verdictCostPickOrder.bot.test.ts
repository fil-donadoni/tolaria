// A cost pick's identity across two builds of the same position (issue #11728).
//
// The enumerator carries an activation's cost cards in the Move
// (`costPicks.exileFromGraveyard.cardInstanceIds`), chosen cheapest first by
// `cheapestFirst`. Among cards of EQUAL mana value the order — and, when more
// are eligible than the cost takes, the choice — used to follow the instance
// id, a per-world handle: the live board and its scenario rebuild number the
// same cards differently, so one play keyed two ways and the verdict quiz
// refused it as `different-decision`. The tie-break is now the definition id,
// a coordinate both builds reproduce.
//
// Board: Psychic Frog's "Exile three cards from your graveyard: Psychic Frog
// gains flying until end of turn" costs no mana (CR 602.1a), over a
// graveyard of mana-value-0 lands (CR 202.3a), so every candidate cost card ties
// on mana value.

import { describe, expect, it } from "vitest";
import { canonicalMoveKey } from "../../canonicalMoveKey";
import { describeMove } from "../../describeMove";
import {
    buildSetupFreeVerdictState,
    candidateMoves,
} from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import type { Move } from "../../moves";
import type { GameState } from "../../state";
import type { ScenarioSpec } from "../../../debugScenarioSpec";

/** The Frog plus `graveyard` (card names, in zone order = id-allocation order). */
function frogOver(graveyard: readonly string[]): ScenarioSpec {
    return {
        cards: [
            { name: "Psychic Frog", owner: "me", zone: "battlefield" },
            ...graveyard.map((name) => ({
                name,
                owner: "me" as const,
                zone: "graveyard" as const,
            })),
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        landCount: 0,
        libraryCount: 20,
    };
}

/** Sorted canonical keys of every candidate — the multiset `lowerDecision`
 *  compares between the live board and its rebuild. */
function keyMultiset(state: GameState): string[] {
    const botId = state.players[0].id;
    return candidateMoves(state, botId)
        .map((move) => canonicalMoveKey(move, state, botId))
        .sort();
}

/** The Frog's graveyard-exile activation among the candidates. */
function exileActivation(state: GameState): Move {
    const move = candidateMoves(state, state.players[0].id).find(
        (candidate) =>
            candidate.kind === "activate-ability" &&
            candidate.costPicks?.exileFromGraveyard !== undefined
    );
    expect(move).toBeDefined();
    return move!;
}

/** The definition ids of the activation's exiled cards, in Move order. */
function exiledDefinitionIds(state: GameState): string[] {
    const move = exileActivation(state);
    const ids =
        move.kind === "activate-ability"
            ? (move.costPicks?.exileFromGraveyard?.cardInstanceIds ?? [])
            : [];
    return ids.map(
        (id) =>
            (
                state.players[0].graveyard.find((c) => c.id === id)!.card as {
                    id: string;
                }
            ).id
    );
}

const THREE_LANDS = ["Flooded Strand", "Hedge Maze", "Island"];
const FOUR_LANDS = ["Flooded Strand", "Hedge Maze", "Island", "Swamp"];

describe("cost picks among equal-mana-value cards key alike across builds (CR 602.1a, issue #11728)", () => {
    it("orders an exile-from-graveyard pick the same when the builds allocate ids in opposite order", () => {
        const forward = buildSetupFreeVerdictState(frogOver(THREE_LANDS));
        const reversed = buildSetupFreeVerdictState(
            frogOver([...THREE_LANDS].reverse())
        );

        expect(exiledDefinitionIds(forward)).toEqual(
            exiledDefinitionIds(reversed)
        );
        expect(keyMultiset(forward)).toEqual(keyMultiset(reversed));
    });

    it("picks the same SUBSET when more equal-mana-value cards are eligible than the cost exiles", () => {
        const forward = buildSetupFreeVerdictState(frogOver(FOUR_LANDS));
        const reversed = buildSetupFreeVerdictState(
            frogOver([...FOUR_LANDS].reverse())
        );

        expect(exiledDefinitionIds(forward)).toHaveLength(3);
        expect([...exiledDefinitionIds(forward)].sort()).toEqual(
            [...exiledDefinitionIds(reversed)].sort()
        );
        expect(keyMultiset(forward)).toEqual(keyMultiset(reversed));
    });

    it("lowers a live position whose ids sort differently from its rebuild's", () => {
        // The live graveyard's zone order is the reverse of its id order: the
        // spec lowers zone order, so the rebuild allocates its ids the other
        // way round — the shape of the refused prod decision.
        const live = buildSetupFreeVerdictState(frogOver(THREE_LANDS));
        const botId = live.players[0].id;
        live.players[0].graveyard.reverse();

        const outcome = lowerDecision(
            live,
            botId,
            describeMove(exileActivation(live), live)
        );
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        expect(outcome.ok).toBe(true);
    });
});
