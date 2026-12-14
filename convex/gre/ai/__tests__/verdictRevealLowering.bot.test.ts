// CR 701.20a — a Bot decision taken while a reveal dialog is still on the
// board lowers instead of refusing `state-not-captured`. The dialog
// (`state.pendingReveals`) shows what a resolution already made public; the
// lasting knowledge rides each card's own `knownTo`, and the rebuild starts
// with no dialog open — exactly what the client would show after dismissing it.
//
// The live position is a blade-built main phase; the dialog channel is then
// stamped in the three shapes the engine leaves at a stable point (a public
// reveal, a private look, a fail-to-find notice — CR 701.23b), so the channel
// alone decides whether the position is refused.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import type { GameState } from "../../state";

/** A main phase where `me` can play a Forest or cast Llanowar Elves off the
 *  Forest already in play: several candidates beside "pass". */
function boardWithRevealDialog(): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "reveal-dialog lowering fixture",
        spec: {
            cards: [
                { name: "Forest", owner: "me" },
                { name: "Forest", owner: "me", zone: "hand" },
                { name: "Llanowar Elves", owner: "me", zone: "hand" },
                { name: "Hill Giant", owner: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    withoutUncapturedState(state);
    const [me, opp] = state.players;
    const audience = state.players.map((p) => p.id);
    const shown = me.hand[0];
    state.nextRevealSeq = 3;
    state.pendingReveals = [
        {
            id: "stack-1:reveal:1",
            audience,
            source: "hill-giant",
            kind: "reveal",
            cards: [
                {
                    instanceId: shown.id,
                    cardId: (shown.card as { id: string }).id,
                },
            ],
        },
        {
            id: "stack-1:look:2",
            audience: [opp.id],
            source: "hill-giant",
            kind: "look",
            cards: [
                {
                    instanceId: shown.id,
                    cardId: (shown.card as { id: string }).id,
                },
            ],
        },
        {
            id: "stack-2:0:c:fail-to-find:3",
            audience,
            source: "hill-giant",
            kind: "fail-to-find",
            cards: [],
        },
    ];
    return { state, botId: me.id };
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

describe("a pending reveal dialog lowers (CR 701.20a)", () => {
    it("the position is judged, not refused, with the live candidate list", () => {
        const { state, botId } = boardWithRevealDialog();
        const live = describedMoves(state, botId);
        expect(live.length).toBeGreaterThan(1);

        const outcome = lowerDecision(
            state,
            botId,
            describeMove(candidateMoves(state, botId)[0], state)
        );
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(live);
    });

    it("specFromState names no dropped state for the dialog, and the rebuild opens none", () => {
        const { state, botId } = boardWithRevealDialog();
        const { spec, dropped } = specFromState(state, { mySeatId: botId });
        expect(dropped.filter((d) => d.includes("pendingReveals"))).toEqual([]);
        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.pendingReveals).toBeUndefined();
    });
});
