// One captured decision of a designated player, lowered into what the
// Playbook intake takes (issue #11342, ADR 0187 Decision 5): the position as
// the seat saw it, every legal move of that position, and the one the player
// made.
//
// The same two steps the Verdict Proposal list takes, never restated: the
// submitted mutations name the player's `Move` (`identifyHumanMove`), and the
// position is lowered with that move as the pick (`lowerDecision`, the
// quiz's lowering) — so the candidate list is the rebuilt position's
// enumeration and the played index means the same move on the rebuild.
//
// A decision either step cannot carry is DROPPED with its reason, never
// guessed. Loaded lazily by the forwarder: the engine's lowering never weighs
// on the board's bundle for an account that captures nothing.

import { describeMove } from "@convex/gre/describeMove";
import {
    lowerDecision,
    type VerdictRefusalKind,
} from "@convex/gre/ai/verdicts/lowering";
import type { ScenarioSpec } from "@convex/debugScenarioSpec";
import type { VerdictCandidate } from "@convex/gre/ai/verdicts/types";
import { projectedToGameState } from "./state-adapter";
import { identifyHumanMove } from "./human-move-match";
import type { CapturedDecision } from "./human-decision-capture";

/** What `playbookCapture.submitDecision` takes, minus the typed game id. */
export type DesignatedDecisionArgs = {
    gameId: string;
    seatId: string;
    seq: number;
    spec: ScenarioSpec;
    candidates: VerdictCandidate[];
    playedIndex: number;
};

/** Why a decision was not sent: its move was not identified, or the lowering
 *  refused the position. */
export type DesignatedDropReason = "unidentified" | VerdictRefusalKind;

export type DesignatedLowering =
    | { ok: true; args: DesignatedDecisionArgs }
    | { ok: false; reason: DesignatedDropReason; detail?: string };

export async function lowerDesignatedDecision(
    gameId: string,
    decision: CapturedDecision
): Promise<DesignatedLowering> {
    const { source, calls } = decision;
    const seatId = source.botId;
    const position = projectedToGameState(
        source.state,
        source.knowledge,
        seatId
    );
    const move = await identifyHumanMove(position, seatId, calls);
    if (!move) return { ok: false, reason: "unidentified" };
    const outcome = lowerDecision(
        position,
        seatId,
        describeMove(move, position)
    );
    if (!outcome.ok) {
        return { ok: false, reason: outcome.kind, detail: outcome.error };
    }
    return {
        ok: true,
        args: {
            gameId,
            seatId,
            seq: source.state.seq,
            spec: outcome.lowered.spec,
            candidates: outcome.lowered.candidates,
            playedIndex: outcome.lowered.botPickIndex,
        },
    };
}
