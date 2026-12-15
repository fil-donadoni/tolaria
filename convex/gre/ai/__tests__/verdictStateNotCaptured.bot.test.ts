// ADR 0189 — a Bot decision on a position carrying an `inexpressible` field
// (`gre/loweringDispositions.ts`) is REFUSED as `state-not-captured`, naming the
// field, instead of producing a Verdict on a rebuilt board without it. An
// opponent who can't cast spells this turn is the case the candidate
// comparison cannot see: every one of `me`'s moves stays legal, and only what
// the opponent can answer with changes (CR 601.3).
//
// The live position is a blade-built board, the same one with and without the
// field, so the field alone decides the refusal.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { candidateMoves } from "../verdicts/candidates";
import { lowerDecision, UNCAPTURED_NOTE_PREFIX } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import type { GameState } from "../../state";

function mainPhaseBoard(): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "state-not-captured lowering fixture",
        spec: {
            cards: [
                { name: "Grizzly Bears", owner: "me" },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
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
    return { state, botId: state.players[0].id };
}

function lower(
    state: GameState,
    botId: string,
    options?: Parameters<typeof lowerDecision>[3]
) {
    const live = candidateMoves(state, botId);
    expect(live.length).toBeGreaterThanOrEqual(2);
    return lowerDecision(state, botId, describeMove(live[0], state), options);
}

describe("state-not-captured — an inexpressible field refuses (ADR 0189, CR 601.3)", () => {
    it("refuses a position where the opponent can't cast spells this turn, naming the field", () => {
        const { state, botId } = mainPhaseBoard();
        state.cannotCastSpellsThisTurn = [{ playerId: state.players[1].id }];

        const outcome = lower(state, botId);

        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("state-not-captured");
        expect(outcome.error).toContain(
            "cannotCastSpellsThisTurn (game state)"
        );
    });

    it("lowers the same position without it", () => {
        const { state, botId } = mainPhaseBoard();

        const outcome = lower(state, botId);

        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        expect(outcome.lowered.candidates.length).toBeGreaterThanOrEqual(2);
    });

    it("reports nothing for an inert field, and does not refuse on it", () => {
        const { state, botId } = mainPhaseBoard();
        // Both `inert`: an id allocator and a cosmetic print pin. Neither
        // changes a legal move or what one does, so losing them loses nothing.
        state.nextRevealSeq = 7;
        state.players[0].battlefield[0].imagePrintId = "a-cosmetic-print";

        const outcome = lower(state, botId);

        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        expect(
            outcome.lowered.dropped.filter(
                (note) =>
                    note.includes("nextRevealSeq") ||
                    note.includes("imagePrintId")
            )
        ).toEqual([]);
    });

    // The paired Playbook round's opt-in (issue #12396): the same field is
    // dropped as a named note instead of refused, and only when asked.
    it("drops it as a named note under uncapturedAsNotes, and only then", () => {
        const { state, botId } = mainPhaseBoard();
        state.cannotCastSpellsThisTurn = [{ playerId: state.players[1].id }];

        const outcome = lower(state, botId, { uncapturedAsNotes: true });

        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        expect(
            outcome.lowered.dropped.filter((note) =>
                note.startsWith(UNCAPTURED_NOTE_PREFIX)
            )
        ).toEqual([
            `${UNCAPTURED_NOTE_PREFIX}cannotCastSpellsThisTurn (game state)`,
        ]);
    });
});
