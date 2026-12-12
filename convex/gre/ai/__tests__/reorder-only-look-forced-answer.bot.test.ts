/**
 * The search answers a reorder-only look (issue #11094).
 *
 * "Look at the top three cards …, then put them back in any order" changes
 * only a library's ORDER, which the evaluation never reads, so it is no
 * in-tree node: an `order-top` with `destination: "none"` (Ponder's
 * `scryReorder`) has no candidate generator by design (`orderTopIsSearchable`),
 * and a `reorder-library` permutation (Portent's) has none either. Without a
 * forced answer the 1-ply probe's settle and the tree walk stopped at the
 * choice, one Op into the resolution, and scored the cantrip spent with its
 * draw still queued — the cast read as a card thrown away, and the Bot never
 * cast it. Both kinds now get the live fallback's answer (`brain.ts`): every
 * card kept on top.
 */

import { describe, expect, it } from "vitest";
import type { GameState } from "../../state";
import { resolveTopOfStack } from "../../state";
import { enumerateMoves, type Move } from "../../moves";
import {
    advanceToDecision,
    applyMoveInSearch,
    policyProbeState,
} from "../../search";
import { buildPositionFromSpec } from "../blade/build";
import { forcedChoiceAnswer } from "../choiceCandidates";

/** `card` in hand with an Island to cast it, its controller's library 18
 *  Hill Giants deep. */
function position(card: string): { state: GameState; me: string } {
    const state = buildPositionFromSpec({
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        libraryCount: 0,
        cards: [
            { name: card, owner: "me", zone: "hand" },
            { name: "Island", owner: "me", zone: "battlefield" },
            { name: "Hill Giant", owner: "me", zone: "library", count: 18 },
            { name: "Forest", owner: "opp", zone: "library", count: 20 },
        ],
    });
    return { state, me: state.activePlayerId };
}

/** The cast of `card` (aimed at its caster when it targets a player). */
function castOf(state: GameState, me: string, card: string): Move {
    // The position's only hand card.
    const id = state.players.find((p) => p.id === me)!.hand[0]!.id;
    const cast = enumerateMoves(state, me).find(
        (m) =>
            m.kind === "cast-spell" &&
            m.cardInstanceId === id &&
            m.targets.every((t) => t.type !== "player" || t.id === me)
    );
    if (!cast) throw new Error(`no cast of ${card}`);
    return cast;
}

/** `card` cast and resolved up to its reorder: the state the walk used to
 *  stop on. */
function midLook(card: string): { state: GameState; me: string } {
    const { state, me } = position(card);
    applyMoveInSearch(state, me, castOf(state, me, card));
    resolveTopOfStack(state);
    return { state, me };
}

describe("forcedChoiceAnswer — a reorder-only look (issue #11094)", () => {
    it.each([
        ["Ponder", "order-top"],
        ["Portent", "reorder-library"],
    ])("%s's %s keeps every looked-at card on top", (card, kind) => {
        const { state } = midLook(card);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe(kind);
        const answer = forcedChoiceAnswer(state, head!);
        expect(answer).toMatchObject({
            kind: "resolution-choice",
            cardInstanceIds: head!.candidateIds,
        });
        expect(
            answer?.kind === "resolution-choice"
                ? (answer.secondZoneIds ?? [])
                : null
        ).toEqual([]);
    });

    it("an order-top that sends cards to a second zone stays the generator's", () => {
        const { state } = midLook("Ponder");
        const head = {
            ...state.pendingChoices![0]!,
            destination: "graveyard" as const,
        };
        expect(forcedChoiceAnswer(state, head)).toBeNull();
    });

    it("the walk answers Ponder's reorder and stops at the may-shuffle, a real decision", () => {
        const { state, me } = midLook("Ponder");
        expect(advanceToDecision(state)).toBe(me);
        expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
    });

    it.each(["Ponder", "Portent"])(
        "the 1-ply probe settles %s's cast to a stable point",
        (card) => {
            const { state, me } = position(card);
            const cast = castOf(state, me, card);
            applyMoveInSearch(state, me, cast);
            const probed = policyProbeState(state, cast, undefined, me);
            expect(probed.pendingChoices?.length ?? 0).toBe(0);
            expect(probed.stack).toHaveLength(0);
        }
    );
});
