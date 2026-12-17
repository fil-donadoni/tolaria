// The Bo3 Game-score pips on a seat (issue #13135), read from the board
// context's `matchScore`.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { renderWithBoardContext } from "~/lib/testing/board-context";
import SeatMatchPips from "../seat-match-pips";

afterEach(cleanup);

const render = (matchScore?: {
    gameNumber: number;
    scores: Record<string, number>;
}) =>
    renderWithBoardContext(
        <>
            <SeatMatchPips playerId="me" tooltip />
            <SeatMatchPips playerId="opp" />
        </>,
        { ctx: { playerId: "me", matchScore } }
    );

describe("SeatMatchPips", () => {
    it("draws nothing outside a Bo3", () => {
        render(undefined);
        expect(screen.queryAllByRole("img")).toHaveLength(0);
    });
    it("fills one pip per Game won, and says it as text", () => {
        render({ gameNumber: 2, scores: { me: 1, opp: 0 } });
        const mine = screen.getByLabelText("1 game won, first to 2 (game 2)");
        expect(mine.querySelectorAll('[data-pip="won"]')).toHaveLength(1);
        expect(mine.querySelectorAll('[data-pip="open"]')).toHaveLength(1);
        expect(mine.getAttribute("title")).toBe(
            "1 game won, first to 2 (game 2)"
        );
        const theirs = screen.getByLabelText(
            "0 games won, first to 2 (game 2)"
        );
        expect(theirs.querySelectorAll('[data-pip="open"]')).toHaveLength(2);
    });
});
