// The Bot's move generation leaves exactly one root move in these positions
// (`enumerateRootMoves`, the list the search and the blade suite both start
// from). No search runs: with one candidate there is no decision to search.

import { describe, expect, it } from "vitest";
import { buildPositionFromSpec } from "../blade/build";
import {
    describeChosenMove,
    matchesMove,
    seatPlayerId,
} from "../blade/matcher";
import { enumerateMoves } from "../../moves";
import {
    decidingPlayer,
    enumerateRootMoves,
    isDiscouragedRolloutMove,
} from "../../search";
import { SOLE_MOVE_BOARDS, soleMoveBoard } from "./soleMoveBoards.helper";

describe.each(SOLE_MOVE_BOARDS)("one root move: $mechanism", ({ boards }) => {
    it.each(boards)("$label ($reason)", (board) => {
        const state = buildPositionFromSpec(
            board.spec,
            board.setup,
            board.label
        );
        const bot = seatPlayerId(state, board.bot);
        expect(decidingPlayer(state)).toBe(bot);

        const moves = enumerateRootMoves(state, bot);
        expect(moves.map((m) => describeChosenMove(state, m))).toHaveLength(1);
        expect(matchesMove(state, moves[0], board.sole)).toBe(true);
        if (board.also)
            expect(board.also.holds(moves[0], state), board.also.claim).toBe(
                true
            );

        // A pruned board has the useless move to drop; every other one never
        // enumerates anything but the one move and its interchangeable twins.
        const { dropped } = board;
        const others = enumerateMoves(state, bot).filter(
            (m) => !matchesMove(state, m, board.sole)
        );
        expect(others.length > 0).toBe(dropped !== undefined);
        for (const m of others)
            expect(
                dropped && matchesMove(state, m, dropped),
                describeChosenMove(state, m)
            ).toBe(true);
    });
});

describe("a pruned self-pump is discouraged inside a rollout too", () => {
    it.each([
        "manland self-pump: declines to tap an animated Mishra's Factory to pump itself on its own turn",
        "manland self-pump: declines to tap an animated Mishra's Factory to pump itself on the opponent's turn",
    ])("%s", (label) => {
        const { spec, setup, bot } = soleMoveBoard(label);
        const state = buildPositionFromSpec(spec, setup, label);
        const seat = seatPlayerId(state, bot);
        const pumps = enumerateMoves(state, seat).filter(
            (m) => m.kind === "activate-ability"
        );
        expect(pumps).toHaveLength(1);
        expect(isDiscouragedRolloutMove(state, seat, pumps[0])).toBe(true);
    });
});
