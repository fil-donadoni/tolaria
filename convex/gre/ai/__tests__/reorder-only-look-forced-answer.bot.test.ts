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
 * card kept on top, best first for the chooser (issue #12527) — answered in
 * the engine's order, the rollouts after the cast drew what they would have
 * drawn without it, and a spell that only reorders read as a card spent for
 * nothing.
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

/** `card` in hand on six lands, cast at `seat`'s library, resolved up to its
 *  reorder. That library's top three are a Swamp, a Swamp and an Air
 *  Elemental: six lands down on either side, the flier is the better next
 *  draw for whoever owns it. */
function midLookOverMixedTop(
    card: string,
    seat: "me" | "opp"
): { state: GameState; me: string; flier: string } {
    const top = (position: number, name: string) =>
        ({ name, owner: seat, zone: "library", position }) as const;
    const state = buildPositionFromSpec({
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        libraryCount: 0,
        cards: [
            { name: card, owner: "me", zone: "hand" },
            { name: "Island", owner: "me", zone: "battlefield", count: 3 },
            { name: "Swamp", owner: "me", zone: "battlefield", count: 3 },
            { name: "Swamp", owner: "me", zone: "library", count: 15 },
            { name: "Forest", owner: "opp", zone: "battlefield", count: 6 },
            { name: "Swamp", owner: "opp", zone: "library", count: 15 },
            top(1, "Swamp"),
            top(2, "Swamp"),
            top(3, "Air Elemental"),
        ],
    });
    const me = state.activePlayerId;
    const owner = state.players.find((p) => (seat === "me") === (p.id === me))!;
    const flier = owner.library[2]!.id;
    const id = state.players.find((p) => p.id === me)!.hand[0]!.id;
    const cast = enumerateMoves(state, me).find(
        (m) =>
            m.kind === "cast-spell" &&
            m.cardInstanceId === id &&
            m.targets.every((t) => t.type !== "player" || t.id === owner.id)
    );
    if (!cast) throw new Error(`no cast of ${card}`);
    applyMoveInSearch(state, me, cast);
    resolveTopOfStack(state);
    return { state, me, flier };
}

function answerIds(state: GameState): string[] {
    const answer = forcedChoiceAnswer(state, state.pendingChoices![0]!);
    return answer?.kind === "resolution-choice" ? answer.cardInstanceIds : [];
}

describe("forcedChoiceAnswer — the order of a reorder-only look (issue #12527)", () => {
    it.each([
        ["Ponder", "order-top"],
        ["Portent", "reorder-library"],
    ])(
        "%s's %s over the caster's own library puts the best card on top",
        (card, kind) => {
            const { state, flier } = midLookOverMixedTop(card, "me");
            expect(state.pendingChoices?.[0]?.kind).toBe(kind);
            // The engine order has the flier third: the answer is not it.
            expect(state.pendingChoices![0]!.candidateIds![2]).toBe(flier);
            expect(answerIds(state)[0]).toBe(flier);
        }
    );

    it("Portent over the opponent's library puts the best card at the bottom of the three", () => {
        const { state, me, flier } = midLookOverMixedTop("Portent", "opp");
        const head = state.pendingChoices![0]!;
        expect(head.kind).toBe("reorder-library");
        expect(head.playerId).toBe(me);
        expect(head.zoneOwnerId).not.toBe(me);
        // Engine order would leave the flier third too, so move it on top of
        // the library first: the answer must still bury it.
        const owner = state.players.find((p) => p.id === head.zoneOwnerId)!;
        const [a, b, c] = owner.library.splice(0, 3);
        owner.library.unshift(c!, a!, b!);
        head.candidateIds = [c!.id, a!.id, b!.id];
        expect(answerIds(state)[2]).toBe(flier);
    });
});
