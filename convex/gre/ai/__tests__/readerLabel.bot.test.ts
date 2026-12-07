// The labels a reader is shown (issue #11967): a modal cast names its chosen
// modes in words, each with its own targets, and the seats by role — the
// Judge model and the owner must be able to tell two casts of Kozilek's
// Command apart by what they DO, which `describeMove` alone cannot say.

import { describe, expect, it } from "vitest";
import { buildSetupFreeVerdictState } from "../verdicts/candidates";
import {
    readerMoveDetails,
    readerMoveLabel,
    withSeatsNamedForReader,
} from "../verdicts/readerLabel";
import { describeMove } from "../../describeMove";
import { enumerateMoves, type Move } from "../../moves";
import type { ScenarioSpec } from "../../../debugScenarioSpec";

const COMMAND = "Kozilek's Command";

/** Kozilek's Command over three Wastes (X up to 1) facing one Savannah Lions,
 *  a creature the exile mode can take at X = 1. */
const BOARD: ScenarioSpec = {
    cards: [
        { name: COMMAND, owner: "me", zone: "hand" },
        { name: "Wastes", owner: "me", zone: "battlefield", count: 3 },
        { name: "Savannah Lions", owner: "opp", zone: "battlefield" },
    ],
    phase: "PRECOMBAT_MAIN",
    turn: 3,
    landCount: 0,
    libraryCount: 20,
};

function commandBoard() {
    const state = buildSetupFreeVerdictState(BOARD);
    const me = state.players[0].id;
    const lions = state.players[1].battlefield[0].id;
    const casts = enumerateMoves(state, me).filter(
        (m): m is Extract<Move, { kind: "cast-spell" }> =>
            m.kind === "cast-spell" && m.chosenModeIds !== undefined
    );
    return { state, me, lions, casts };
}

/** The X = 1 cast of `modes` aiming its player mode at `me` and its exile
 *  mode at the Lions. */
function castOf(board: ReturnType<typeof commandBoard>, modes: string[]): Move {
    const found = board.casts.find(
        (m) =>
            m.chosenX === 1 &&
            m.chosenModeIds?.join() === modes.join() &&
            m.targets.map((t) => t.id).join() === [board.me, board.lions].join()
    );
    if (!found) throw new Error(`no X=1 cast of ${modes.join("+")}`);
    return found;
}

describe("readerMoveLabel — a modal cast in words (issue #11967)", () => {
    it("two casts with the same targets and different modes read differently, each naming its modes in words", () => {
        const board = commandBoard();
        const spawn = castOf(board, ["spawn", "exile-creature"]);
        const scry = castOf(board, ["scry-draw", "exile-creature"]);
        // The premise: the shared describer reads them as one move.
        expect(describeMove(spawn, board.state)).toBe(
            describeMove(scry, board.state)
        );

        const reader = withSeatsNamedForReader(board.state, board.me);
        const spawnLabel = readerMoveLabel(spawn, reader);
        const scryLabel = readerMoveLabel(scry, reader);

        expect(spawnLabel).not.toBe(scryLabel);
        expect(scryLabel).toBe(
            `cast ${COMMAND} (X=1): Target player scries 1, then draws a card → you; Exile target creature with mana value 1 or less → Savannah Lions`
        );
        expect(spawnLabel).toBe(
            `cast ${COMMAND} (X=1): Target player creates 1 Eldrazi Spawn tokens → you; Exile target creature with mana value 1 or less → Savannah Lions`
        );
        for (const label of [spawnLabel, scryLabel]) {
            expect(label).not.toContain("{");
            expect(label).not.toMatch(/spawn,|scry-draw|exile-creature/);
        }
    });

    it("names the deciding seat 'you' and the other 'the opponent', never the harness's names", () => {
        const board = commandBoard();
        const opp = board.state.players[1].id;
        const aimedAtOpp = board.casts.find(
            (m) =>
                m.chosenModeIds?.join() === "scry-draw,exile-creature" &&
                m.targets[0]?.id === opp
        );
        if (!aimedAtOpp) throw new Error("no scry cast at the opponent");
        const label = readerMoveLabel(
            aimedAtOpp,
            withSeatsNamedForReader(board.state, board.me)
        );
        expect(label).toContain("draws a card → the opponent");
        expect(label).not.toMatch(/Blade P[12]/);
        // The board itself keeps its names: the reader's copy is a copy.
        expect(board.state.players.map((p) => p.name)).not.toContain("you");
    });

    it("lists the permanents a cast taps as a fact a reader can tell apart", () => {
        const board = commandBoard();
        const cast = castOf(board, ["scry-draw", "exile-creature"]);
        expect(readerMoveDetails(cast, board.state)).toContain(
            "tapping Wastes, Wastes, Wastes"
        );
    });

    it("says a cost pick by its own verb, and a plain choice the label leaves out in words", () => {
        const board = commandBoard();
        const cast = castOf(board, ["scry-draw", "exile-creature"]);
        const details = readerMoveDetails(
            {
                ...cast,
                castCostPicks: { sacrificeIds: [board.lions] },
                additionalCostLegId: "life",
                declineManaCostReplacement: true,
            } as Move,
            board.state
        );
        expect(details).toContain("sacrifice Savannah Lions");
        expect(details).toContain("additional cost leg life");
        expect(details).toContain("decline mana cost replacement");
        expect(details.join(" ")).not.toContain("{");
    });
});
