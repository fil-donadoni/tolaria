// The Bot's candidate list, on positions that leave it more than one move:
// what it is offered, what it never is, and what the rollout policy marks as
// wasted (`enumerateMoves`, `enumerateRootMoves`, `isDiscouragedRolloutMove`).
// No search runs.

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
import { CANDIDATE_BOARDS } from "./candidateBoards.helper";

describe.each(CANDIDATE_BOARDS)("candidates: $mechanism", ({ boards }) => {
    it.each(boards)("$label ($reason)", (board) => {
        const state = buildPositionFromSpec(
            board.spec,
            board.setup,
            board.label
        );
        const bot = seatPlayerId(state, board.bot);
        expect(decidingPlayer(state)).toBe(bot);
        if (board.position)
            expect(board.position.holds(state), board.position.claim).toBe(
                true
            );

        const root = enumerateRootMoves(state, bot);
        const enumerated = enumerateMoves(state, bot);
        const shown = (moves: typeof root) =>
            moves.map((m) => describeChosenMove(state, m)).join(" | ");

        for (const { move, where, rollout } of board.offered) {
            const found = root.filter(
                (m) =>
                    matchesMove(state, m, move) &&
                    (where === undefined || where.holds(m, state))
            );
            expect(
                found.length,
                `offered ${JSON.stringify(move)} ${where?.claim ?? ""}: ${shown(root)}`
            ).toBeGreaterThan(0);
            if (rollout === undefined) continue;
            for (const m of found)
                expect(
                    isDiscouragedRolloutMove(state, bot, m),
                    describeChosenMove(state, m)
                ).toBe(rollout === "discouraged");
        }

        for (const move of board.withheld ?? [])
            expect(
                shown(enumerated.filter((m) => matchesMove(state, m, move)))
            ).toBe("");

        for (const move of board.pruned ?? []) {
            // The unpruned list has the move, so its absence from the root is
            // the prune and never an illegal cast.
            expect(
                enumerated.some((m) => matchesMove(state, m, move)),
                `enumerated ${JSON.stringify(move)}: ${shown(enumerated)}`
            ).toBe(true);
            expect(shown(root.filter((m) => matchesMove(state, m, move)))).toBe(
                ""
            );
        }

        for (const m of board.each ? root : [])
            expect(
                board.each!.holds(m, state),
                `${board.each!.claim}: ${describeChosenMove(state, m)}`
            ).toBe(true);
    });
});
