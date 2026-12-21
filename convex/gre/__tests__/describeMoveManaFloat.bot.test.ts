// CR 605.1a / 106.1 — a standalone mana-ability activation (the doomed-source
// float) is named by the mana it makes: a source with several mana options
// (Relic of Sauron's six two-pip combinations) otherwise reads the same six
// times, and the reader label printed the raw option index.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { readerMoveDetails, readerMoveLabel } from "../ai/verdicts/readerLabel";
import { describeMove } from "../describeMove";
import type { Move } from "../moves";
import type { GameState } from "../state";

const id = (name: string) => getCardByName(name).id;

function boardWith(name: string, sourceId: string): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [makeInstance(id(name), { id: sourceId })],
            }),
            makePlayer("p2"),
        ],
    });
}

function float(cardInstanceId: string, manaChoiceIndex?: number): Move {
    return {
        kind: "activate-mana-ability",
        cardInstanceId,
        ...(manaChoiceIndex === undefined ? {} : { manaChoiceIndex }),
    };
}

describe("a mana float names the mana it makes (CR 605.1a)", () => {
    it("each option of a multi-option source reads its own mana", () => {
        const state = boardWith("Relic of Sauron", "relic");
        const labels = [0, 1, 2, 3, 4, 5].map((i) =>
            describeMove(float("relic", i), state)
        );
        expect(labels).toEqual([
            "float {U}{U} from Relic of Sauron",
            "float {U}{B} from Relic of Sauron",
            "float {U}{R} from Relic of Sauron",
            "float {B}{B} from Relic of Sauron",
            "float {B}{R} from Relic of Sauron",
            "float {R}{R} from Relic of Sauron",
        ]);
    });

    it("a single-option source with no index reads its one mana", () => {
        const state = boardWith("Sol Ring", "ring");
        expect(describeMove(float("ring"), state)).toBe(
            "float {C}{C} from Sol Ring"
        );
    });

    it("the reader label names the mana and never the raw option index", () => {
        const state = boardWith("Relic of Sauron", "relic");
        const move = float("relic", 1);
        expect(readerMoveLabel(move, state)).toBe(
            "float {U}{B} from Relic of Sauron"
        );
        expect(readerMoveDetails(move, state).join("; ")).not.toMatch(
            /mana choice index/
        );
    });

    it("a decision-cost activation's options stay told apart (its label names no mana)", () => {
        const state = boardWith("Relic of Sauron", "relic");
        const option = (manaChoiceIndex: number): Move => ({
            kind: "activate-mana-ability",
            cardInstanceId: "relic",
            abilityId: "sac",
            manaChoiceIndex,
        });
        expect(readerMoveDetails(option(0), state)).not.toEqual(
            readerMoveDetails(option(3), state)
        );
    });
});
