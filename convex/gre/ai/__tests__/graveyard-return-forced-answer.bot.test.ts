/**
 * The search answers a resolution-time graveyard return (issue #13303).
 *
 * `settleStackForBreakdown` resolves an announcement to a stable point so
 * the cast-variant ranking (`castVariantScore`), the extra-turn credit and
 * the trace read the position AFTER it resolves. A choice the mover owns was
 * answered only through `choiceCandidates`; a resolution-time pick with no
 * in-tree node — Overlord of the Balemurk's "you may return a non-Avatar
 * creature card … from your graveyard to your hand" (CR 608.2d), a
 * `choose-graveyard-card` the generator declines — produced no candidate, so
 * the settle bailed to the state at entry: the spell still on the stack, the
 * cost paid and none of the effect. Every sibling of the announcement then
 * read as its cost alone, and the impending cast (CR 702.176a, two lands
 * tapped) outranked the printed one (five lands) on the mana left untapped.
 *
 * The pick now gets the live fallback's answer (`brain.ts`, "Recall": the
 * best cards first, up to `max`) as its forced answer, which the tree walk
 * and the rollouts take (`advanceToDecision`), and the settle answers the
 * mover's own choice through it too (`settleAnswers`).
 */

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import type { GameState } from "../../state";
import { cloneGameState } from "../../clone";
import { enumerateMoves, type Move } from "../../moves";
import { applyMoveInSearch, settleStackForBreakdown } from "../../search";
import { resolveTopOfStack } from "../../state";
import { forcedChoiceAnswer } from "../choiceCandidates";
import { materialMargin } from "../../evaluate";
import { buildPositionFromSpec } from "../blade/build";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";

const OVERLORD = getCardByName("Overlord of the Balemurk").id;
const GIANT = getCardByName("Hill Giant").id;

/** Five Swamps: both the printed {3}{B}{B} and the impending {1}{B} are
 *  affordable; a Hill Giant in the graveyard for the entry trigger. */
function position(): GameState {
    return buildPositionFromSpec({
        cards: [
            { name: "Overlord of the Balemurk", owner: "me", zone: "hand" },
            { name: "Hill Giant", owner: "me", zone: "graveyard" },
            { name: "Swamp", owner: "me", zone: "battlefield" },
            { name: "Swamp", owner: "me", zone: "battlefield" },
            { name: "Swamp", owner: "me", zone: "battlefield" },
            { name: "Swamp", owner: "me", zone: "battlefield" },
            { name: "Swamp", owner: "me", zone: "battlefield" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 6,
        libraryCount: 20,
    });
}

function overlordCast(
    state: GameState,
    alternativeCostId: string | undefined
): Move {
    const me = state.activePlayerId;
    const move = enumerateMoves(state, me).find(
        (m) =>
            m.kind === "cast-spell" && m.alternativeCostId === alternativeCostId
    );
    if (!move) throw new Error(`no Overlord cast for ${alternativeCostId}`);
    return move;
}

function settled(state: GameState, move: Move) {
    const me = state.activePlayerId;
    const probe = cloneGameState(state);
    applyMoveInSearch(probe, me, move);
    const report = { complete: false };
    const out = settleStackForBreakdown(
        probe,
        me,
        DEFAULT_EVAL_WEIGHTS,
        0,
        undefined,
        0,
        report
    );
    return { state: out, complete: report.complete };
}

describe("a graveyard return to hand is answered, not stopped at (issue #13303)", () => {
    it("forces the best graveyard card back to hand (CR 608.2d)", () => {
        const state = position();
        const me = state.activePlayerId;
        const probe = cloneGameState(state);
        applyMoveInSearch(probe, me, overlordCast(probe, undefined));
        for (let i = 0; i < 4 && !probe.pendingChoices?.length; i++)
            resolveTopOfStack(probe);
        const head = probe.pendingChoices?.[0];
        expect(head?.kind).toBe("choose-graveyard-card");
        const giant = probe.players
            .find((p) => p.id === me)!
            .graveyard.find((c) => (c.card as { id?: string }).id === GIANT)!;
        const answer = forcedChoiceAnswer(probe, head!);
        expect(answer).toMatchObject({
            kind: "resolution-choice",
            cardInstanceIds: [giant.id],
        });
    });

    it("resolves the printed cast THROUGH the entry trigger's graveyard pick (CR 608.2d)", () => {
        const state = position();
        const { state: out, complete } = settled(
            state,
            overlordCast(state, undefined)
        );
        expect(complete).toBe(true);
        expect(out.stack).toHaveLength(0);
        expect(out.pendingChoices ?? []).toHaveLength(0);
        const me = out.players.find((p) => p.id === state.activePlayerId)!;
        expect(
            me.battlefield.some(
                (c) => (c.card as { id?: string }).id === OVERLORD
            )
        ).toBe(true);
    });

    it("ranks the printed cast's settled margin above the impending cast's (CR 702.176a)", () => {
        const state = position();
        const me = state.activePlayerId;
        const hard = settled(state, overlordCast(state, undefined));
        const impending = settled(state, overlordCast(state, "impending"));
        expect(hard.complete && impending.complete).toBe(true);
        // The ranking `castVariantScore` reads: a 5/5 now against the same
        // body behind a five-counter clock. Settled to the cost alone, the
        // impending cast led by the three lands it leaves untapped.
        expect(
            materialMargin(hard.state, me, DEFAULT_EVAL_WEIGHTS)
        ).toBeGreaterThan(
            materialMargin(impending.state, me, DEFAULT_EVAL_WEIGHTS)
        );
    });
});
