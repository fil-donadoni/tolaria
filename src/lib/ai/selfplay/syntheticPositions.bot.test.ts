// Positions for Synthetic Verdicts (issue #11346, ADR 0187 Decision 5): a
// game on the exam side of the split is never played, so no position of it
// exists; the deciding seat's view hides the opponent's hand.

import { describe, expect, it } from "vitest";
import { createInitialGameState } from "@convex/gre";
import { PLACEHOLDER_CARD_ID } from "@convex/gre/constants";
import { PRESET_DECKS } from "@convex/deckPresets";
import { playbookSideOfGame } from "@convex/gre/ai/playbook/split";
import { deckToPlayerInput } from "./decks";
import {
    countDecision,
    emptySyntheticTallies,
    maskOpponentHands,
    NO_MOVE_KIND,
    playSyntheticGame,
    syntheticGameIdOf,
    type SyntheticDeck,
    type SyntheticGameSpec,
} from "./syntheticPositions";

function deck(index: number): SyntheticDeck {
    const p = PRESET_DECKS[index];
    return {
        id: p.presetId,
        name: p.name,
        format: p.format,
        cards: p.cards,
        plan: "aggro",
    };
}

/** The first seed whose game falls on `side`. */
function gameOnSide(
    side: "playbook" | "exam",
    iterations = 20
): SyntheticGameSpec {
    for (let seed = 1; ; seed++) {
        const spec: SyntheticGameSpec = {
            pool: "classic",
            deckA: deck(0),
            deckB: deck(1),
            seed,
            iterations,
        };
        if (playbookSideOfGame(syntheticGameIdOf(spec)) === side) return spec;
    }
}

describe("Synthetic Verdict positions (issue #11346)", () => {
    it("never plays a game on the exam side", () => {
        const outcome = playSyntheticGame(gameOnSide("exam"));
        expect(outcome).toMatchObject({
            side: "exam",
            decided: false,
            reason: "exam-side",
            decisions: 0,
            positions: [],
        });
    });

    it("plays an exam-side game for the exam, and only such a game (issue #13801)", () => {
        const outcome = playSyntheticGame(gameOnSide("exam", 1), "exam");
        expect(outcome.side).toBe("exam");
        expect(outcome.reason).not.toBe("exam-side");
        expect(outcome.decisions).toBeGreaterThan(0);
        for (const p of outcome.positions) {
            expect(playbookSideOfGame(p.gameId)).toBe("exam");
        }
        // The exam never takes a game the Playbook may hold.
        expect(() => playSyntheticGame(gameOnSide("playbook"), "exam")).toThrow(
            /playbook side/
        );
    });

    it("names a game by pool, decks, seed and budget alone", () => {
        const spec = gameOnSide("playbook");
        expect(syntheticGameIdOf(spec)).toBe(
            `bvb:classic:${spec.deckA.id}:${spec.deckB.id}:${spec.seed}:20`
        );
    });

    it("hides every other seat's hand from the deciding seat", () => {
        const state = createInitialGameState(
            [
                deckToPlayerInput(deck(0), 0, "A"),
                deckToPlayerInput(deck(1), 1, "B"),
            ],
            7
        );
        const view = maskOpponentHands(state, "A");
        const mine = view.players.find((p) => p.id === "A");
        const theirs = view.players.find((p) => p.id === "B");
        const before = state.players.find((p) => p.id === "B");
        expect(mine).toBe(state.players.find((p) => p.id === "A"));
        expect(theirs?.hand.length).toBe(before?.hand.length);
        expect(theirs?.hand.length).toBeGreaterThan(0);
        for (const card of theirs?.hand ?? []) {
            expect((card.card as { id: string }).id).toBe(PLACEHOLDER_CARD_ID);
        }
        // The live state is never touched.
        expect(
            before?.hand.some(
                (c) => (c.card as { id: string }).id !== PLACEHOLDER_CARD_ID
            )
        ).toBe(true);
    });
});

describe("decisions per move kind (issue #12173)", () => {
    it("counts each decision once, under its kind, as a position or one skip", () => {
        const t = emptySyntheticTallies();
        countDecision(t, "submit-target", "stack-not-lowerable", [
            { field: "wasKicked" },
            { field: "kickerPayments" },
        ]);
        countDecision(t, "submit-target", "single-candidate");
        countDecision(t, "pass", "position");
        countDecision(t, "pass", "position");
        countDecision(t, NO_MOVE_KIND, "no-move");
        expect(t.byKind).toEqual({
            "submit-target": {
                decisions: 2,
                positions: 0,
                skipped: { "stack-not-lowerable": 1, "single-candidate": 1 },
                blockers: { wasKicked: 1, kickerPayments: 1 },
            },
            pass: { decisions: 2, positions: 2, skipped: {} },
            none: { decisions: 1, positions: 0, skipped: { "no-move": 1 } },
        });
        // The game's own skips are the per-kind skips summed.
        expect(t.skipped).toEqual({
            "stack-not-lowerable": 1,
            "single-candidate": 1,
            "no-move": 1,
        });
    });
});
