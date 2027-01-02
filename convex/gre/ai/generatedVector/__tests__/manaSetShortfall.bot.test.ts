// The Evaluation's mana-set reading (`boardConditionalManaShortfall`): the
// mana a board-conditional mana source (an Urza land, whose full output needs
// the other two in play) is still short of, each unit taken at the decay per
// step its missing pieces are away. A position one tutor from the set is
// worth more than the same position with the tutor unspent.

import { describe, expect, it } from "vitest";
import type { ScenarioSpec } from "../../../../debugScenarioSpec";
import { evaluateBreakdown } from "../../../evaluate";
import type { GameState } from "../../../state";
import { buildPositionFromSpec } from "../../blade/build";
import { boardConditionalManaShortfall } from "../deckNeeds";

type Zone = "hand" | "battlefield" | "library";
type Placed = [name: string, zone: Zone, count?: number];

const DECAY = 0.5;

/** My precombat main with `mine` in place and 20 Forests under the library,
 *  so the library's size does not hang on the pieces it holds. */
function position(mine: Placed[]): GameState {
    const spec: ScenarioSpec = {
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        landCount: 0,
        libraryCount: 0,
        cards: [
            ...mine.map(([name, zone, count]) => ({
                name,
                owner: "me" as const,
                zone,
                ...(count ? { count } : {}),
            })),
            { name: "Forest", owner: "me", zone: "library", count: 20 },
        ],
    };
    return buildPositionFromSpec(spec, undefined, "mana set shortfall");
}

const shortfall = (state: GameState): number =>
    boardConditionalManaShortfall(state.players[0], DECAY);

describe("the mana set's shortfall", () => {
    it("is zero with no board-conditional mana source in play", () => {
        const state = position([
            ["Forest", "battlefield"],
            ["Urza's Tower", "library", 2],
            ["Urza's Mine", "library", 2],
        ]);
        expect(shortfall(state)).toBe(0);
    });

    it("is zero once the set is complete", () => {
        const state = position([
            ["Urza's Power Plant", "battlefield"],
            ["Urza's Tower", "battlefield"],
            ["Urza's Mine", "battlefield"],
        ]);
        expect(shortfall(state)).toBe(0);
    });

    it("a piece in hand is one step: Power Plant short one mana, Tower short two", () => {
        // Power Plant (full {C}{C}) and Tower (full {C}{C}{C}) in play, the
        // Mine in hand: each source is one step from its full output.
        const state = position([
            ["Urza's Power Plant", "battlefield"],
            ["Urza's Tower", "battlefield"],
            ["Urza's Mine", "hand"],
        ]);
        expect(shortfall(state)).toBeCloseTo((1 + 2) * DECAY, 9);
    });

    it("a held search is what the draw would have been: the library piece is one step", () => {
        const without = position([
            ["Urza's Power Plant", "battlefield"],
            ["Urza's Tower", "battlefield"],
            ["Urza's Mine", "library"],
        ]);
        const withSearch = position([
            ["Urza's Power Plant", "battlefield"],
            ["Urza's Tower", "battlefield"],
            ["Urza's Mine", "library"],
            ["Sylvan Scrying", "hand"],
        ]);
        expect(shortfall(withSearch)).toBeCloseTo((1 + 2) * DECAY, 9);
        expect(shortfall(without)).toBeLessThan(shortfall(withSearch));
    });

    it("the piece the tutor already found and played is worth more than the tutor unspent", () => {
        // The Tron Line's first decision, reduced: Expedition Map unspent with
        // both pieces in the library, against the Tower found and played.
        const held = position([
            ["Urza's Power Plant", "battlefield"],
            ["Expedition Map", "battlefield"],
            ["Sylvan Scrying", "hand"],
            ["Urza's Tower", "library", 2],
            ["Urza's Mine", "library", 4],
        ]);
        const spent = position([
            ["Urza's Power Plant", "battlefield"],
            ["Urza's Tower", "battlefield"],
            ["Sylvan Scrying", "hand"],
            ["Urza's Tower", "library"],
            ["Urza's Mine", "library", 4],
        ]);
        expect(shortfall(spent)).toBeGreaterThan(shortfall(held));
        const me = spent.players[0].id;
        expect(evaluateBreakdown(spent, me).self.manaSet).toBeGreaterThan(
            evaluateBreakdown(held, me).self.manaSet
        );
    });

    it("the last copy of a piece is further off than one of four", () => {
        // No tutor: the missing Mine is drawn. The same library size, one
        // Mine in it against four.
        const board: Placed[] = [
            ["Urza's Power Plant", "battlefield"],
            ["Urza's Tower", "battlefield"],
        ];
        const lastCopy = position([
            ...board,
            ["Urza's Mine", "library"],
            ["Forest", "library", 3],
        ]);
        const fourCopies = position([...board, ["Urza's Mine", "library", 4]]);
        expect(lastCopy.players[0].library).toHaveLength(
            fourCopies.players[0].library.length
        );
        expect(shortfall(fourCopies)).toBeGreaterThan(shortfall(lastCopy));
        expect(shortfall(lastCopy)).toBeGreaterThan(0);
    });
});
