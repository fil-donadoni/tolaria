// The Playbook in real games (issue #12396): one game played without the
// Playbook and with it pairs move for move until the Playbook moves a pick,
// and a moved decision is the one where the pull changed the search's pick.

import { describe, expect, it } from "vitest";
import { PRESET_DECKS } from "@convex/deckPresets";
import type {
    Playbook,
    PlaybookQuestion,
} from "@convex/gre/ai/playbook/consult";
import { playbookSideOfGame } from "@convex/gre/ai/playbook/split";
import {
    focusSeatOf,
    playPairedGame,
    type PairedGameOutcome,
} from "./playbookPairedGames";
import {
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

function gameOnSide(side: "playbook" | "exam"): SyntheticGameSpec {
    for (let seed = 1; ; seed++) {
        const spec: SyntheticGameSpec = {
            pool: "classic",
            deckA: deck(0),
            deckB: deck(1),
            seed,
            iterations: 8,
        };
        if (playbookSideOfGame(syntheticGameIdOf(spec)) === side) return spec;
    }
}

/** A Playbook that is asked every question and answers none. */
const silent: Playbook = { kind: "in-memory", propose: () => null };

/** A Playbook that proposes the first candidate, at full pull: early in
 *  the game, before anything is cast, its moved decisions lower. */
const firstCandidate: Playbook = {
    kind: "in-memory",
    propose: (q: PlaybookQuestion) => ({
        index: 0,
        nearestDistance: 3,
        support: [],
        confidence: 1,
        candidateCount: q.moves.length,
        pull: 1,
    }),
};

const FOCUS = PRESET_DECKS[0].presetId;

function shape(o: PairedGameOutcome) {
    return {
        result: o.result,
        reason: o.reason,
        turns: o.turns,
        plies: o.plies,
        decisions: o.decisions.map((d) => [d.seq, d.decisionClass]),
    };
}

// Two whole games at 8 iterations: ~40 s on an idle machine, past the
// suite's 60 s default under a loaded one. Wall-clock bounds the test, never
// the game (fixed iterations, bot-development.md).
const GAME_TIMEOUT_MS = 300_000;

describe("the Playbook in real games, paired (issue #12396)", () => {
    it("never plays a game on the exam side", () => {
        const spec = gameOnSide("exam");
        for (const arm of ["with", "without"] as const) {
            expect(playPairedGame(spec, FOCUS, arm, silent)).toMatchObject({
                side: "exam",
                reason: "exam-side",
                decisions: [],
                positions: [],
            });
        }
    });

    it("seats the focus deck in A in the mirror", () => {
        expect(focusSeatOf({ deckA: deck(0), deckB: deck(0) }, FOCUS)).toBe(
            "A"
        );
        expect(focusSeatOf({ deckA: deck(1), deckB: deck(0) }, FOCUS)).toBe(
            "B"
        );
        expect(() =>
            focusSeatOf({ deckA: deck(1), deckB: deck(1) }, FOCUS)
        ).toThrow(/neither seat/);
    });

    it(
        "plays the same game in both arms when the Playbook moves nothing",
        () => {
            const spec = gameOnSide("playbook");
            const without = playPairedGame(spec, FOCUS, "without", null);
            const withSilent = playPairedGame(spec, FOCUS, "with", silent);
            expect(without.decisions.length).toBeGreaterThan(0);
            expect(shape(withSilent)).toEqual(shape(without));
            expect(
                withSilent.decisions.every(
                    (d) =>
                        d.playbook?.outcome === "silent" &&
                        d.playbook.moved === false
                )
            ).toBe(true);
            expect(
                without.decisions.every((d) => d.playbook === undefined)
            ).toBe(true);
        },
        GAME_TIMEOUT_MS
    );

    it(
        "records a moved decision where the pull changes the pick, with both picks in its position",
        () => {
            const spec = gameOnSide("playbook");
            const outcome = playPairedGame(spec, FOCUS, "with", firstCandidate);
            const proposed = outcome.decisions.filter(
                (d) => d.playbook?.outcome === "proposed"
            );
            expect(proposed.length).toBe(outcome.decisions.length);
            const moved = proposed.filter((d) => d.playbook?.moved);
            expect(moved.length).toBeGreaterThan(0);
            // Not every proposal moves the pick: some already agreed.
            expect(moved.length).toBeLessThan(proposed.length);
            const byId = new Map(
                outcome.positions.map((p) => [p.positionId, p])
            );
            const lowered = moved.filter((d) => d.playbook?.positionId);
            expect(lowered.length).toBeGreaterThan(0);
            for (const d of lowered) {
                const pb = d.playbook!;
                const position = byId.get(pb.positionId as string);
                expect(position).toBeDefined();
                expect(pb.playbookPickIndex).not.toBe(pb.ownPickIndex);
                expect(position?.botPickIndex).toBe(pb.ownPickIndex);
                expect(position?.deck).toBe(FOCUS);
                expect(pb.counterfactualMs).toBeGreaterThanOrEqual(0);
                // A moved pick may be neither the proposal's class nor the
                // Bot's own; the proposal's is recorded beside both.
                expect(pb.proposedClass).toBeDefined();
            }
            expect(outcome.positions.length).toBe(lowered.length);
        },
        GAME_TIMEOUT_MS
    );
});
