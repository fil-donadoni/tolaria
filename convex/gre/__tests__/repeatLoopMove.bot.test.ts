// The `repeat-loop` Move (CR 733.2a) and the Bot's 733.2b answer, on the real
// Twin/Exarch board: the enumerator offers the loop only where the detector
// certifies it, both appliers take every repetition through the real stack,
// and the non-proposing seat answers its `shortcut-response` choice as a
// search node instead of freezing the game.
import { describe, expect, it } from "vitest";
import type { ScenarioSpec } from "../../debugScenarioSpec";
import { buildPositionFromSpec } from "../ai/blade/build";
import { applyMoveForSearch } from "../applyMove";
import { describeMove } from "../describeMove";
import { enumerateMoves, type Move } from "../moves";
import { applyMoveInSearch, searchWithTrace } from "../search";
import { certifyShortcut, proposeShortcutOnState } from "../shortcut";
import type { GameState } from "../state";
import {
    onBattlefield,
    tokenCount,
    twinBoard,
    twinSteps,
} from "./shortcutBoard.fixture";

const ME = "p1";
const OPP = "p2";

type RepeatLoop = Extract<Move, { kind: "repeat-loop" }>;

/** The Twin board with a Lightning Bolt and a Mountain for the other seat:
 *  a play to make inside the loop (CR 733.2b). */
function twinBoardWithBolt(): GameState {
    return buildPositionFromSpec(
        {
            cards: [
                {
                    name: "Deceiver Exarch",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: false,
                },
                {
                    name: "Splinter Twin",
                    owner: "me",
                    zone: "battlefield",
                    attachedTo: "Deceiver Exarch",
                },
                { name: "Lightning Bolt", owner: "opp", zone: "hand" },
                { name: "Mountain", owner: "opp", zone: "battlefield" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            libraryCount: 20,
        } as ScenarioSpec,
        undefined,
        "twin with a responder's bolt"
    );
}

function repeatLoops(state: GameState, seat: string): RepeatLoop[] {
    return enumerateMoves(state, seat).filter(
        (m): m is RepeatLoop => m.kind === "repeat-loop"
    );
}

describe("repeat-loop Move enumeration (CR 733.2a)", () => {
    it("offers ONE certified loop on Twin + Exarch: the repetition's own steps, N from the certificate", () => {
        const state = twinBoard();
        const before = structuredClone(state);
        const hostId = onBattlefield(state, "Deceiver Exarch").id;
        const loops = repeatLoops(state, ME);
        expect(loops).toHaveLength(1);
        expect(loops[0].steps).toEqual(twinSteps(hostId));
        expect(loops[0].repetitions).toBe(
            certifyShortcut(state, ME, twinSteps(hostId)).total
        );
        // A probe, never a move: the position is untouched.
        expect(state).toEqual(before);
    });

    it("negative control — the same activation on a host whose copy untaps nothing is offered, but never as a repeat", () => {
        const state = twinBoard("Grizzly Bears");
        const moves = enumerateMoves(state, ME);
        expect(moves.some((m) => m.kind === "activate-ability")).toBe(true);
        expect(moves.some((m) => m.kind === "repeat-loop")).toBe(false);
    });

    it("negative control — a free activation legal again after it resolves, gaining nothing (CR 733.1b), is never a repeat", () => {
        // Urza's Avenger: "{0}: this creature gets -1/-1 and gains your
        // choice of …" — repeatable, but each repetition shrinks it.
        const state = buildPositionFromSpec(
            {
                cards: [
                    {
                        name: "Urza's Avenger",
                        owner: "me",
                        zone: "battlefield",
                        summoningSick: false,
                    },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 4,
                landCount: 2,
                libraryCount: 20,
            } as ScenarioSpec,
            undefined,
            "repeatable no-gain activation"
        );
        const me = state.players[0].id;
        const moves = enumerateMoves(state, me);
        expect(moves.some((m) => m.kind === "activate-ability")).toBe(true);
        expect(moves.some((m) => m.kind === "repeat-loop")).toBe(false);
    });

    it("is not offered to the seat without priority, nor over a non-empty stack", () => {
        const state = twinBoard();
        expect(repeatLoops(state, OPP)).toHaveLength(0);
        const activation = enumerateMoves(state, ME).find(
            (m) => m.kind === "activate-ability"
        )!;
        applyMoveInSearch(state, ME, activation);
        expect(state.stack.length).toBeGreaterThan(0);
        expect(repeatLoops(state, ME)).toHaveLength(0);
    });

    it("describes the loop with its count", () => {
        const state = twinBoard();
        const [loop] = repeatLoops(state, ME);
        expect(describeMove(loop, state)).toBe(
            `repeat loop ×${loop.repetitions} (Deceiver Exarch)`
        );
    });
});

describe("repeat-loop application", () => {
    it("search: a responder with nothing to act with accepts on the spot — the proposal's ply is the board every repetition leaves", () => {
        const state = twinBoard();
        const [loop] = repeatLoops(state, ME);
        applyMoveInSearch(state, ME, loop);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(tokenCount(state, ME)).toBe(loop.repetitions);
        expect(state.priorityPlayerId).toBe(ME);
    });

    it("search: a responder holding a play keeps the 733.2b choice as a node — accept, or act at repetition 1", () => {
        const state = twinBoardWithBolt();
        const [loop] = repeatLoops(state, ME);
        applyMoveInSearch(state, ME, loop);
        expect(state.pendingChoices?.[0]).toMatchObject({
            kind: "shortcut-response",
            playerId: OPP,
        });
        const answers = enumerateMoves(state, OPP);
        expect(answers).toEqual([
            { kind: "shortcut-response" },
            { kind: "shortcut-response", deviateAt: 1 },
        ]);
        const deviate = structuredClone(state);
        applyMoveInSearch(deviate, OPP, answers[1]);
        // CR 733.2b — the responder holds priority inside repetition 1.
        expect(deviate.priorityPlayerId).toBe(OPP);
        expect(deviate.stack.length).toBeGreaterThan(0);
        applyMoveInSearch(state, OPP, answers[0]);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(tokenCount(state, ME)).toBe(loop.repetitions);
    });

    it("greedy one-ply: the board after every repetition, the proposal accepted", () => {
        const state = twinBoard();
        const [loop] = repeatLoops(state, ME);
        const next = applyMoveForSearch(state, ME, loop);
        expect(tokenCount(next, ME)).toBe(loop.repetitions);
        expect(next.pendingChoices ?? []).toHaveLength(0);
        expect(tokenCount(state, ME)).toBe(0);
    });
});

describe("the non-proposer answers the 733.2b choice (CR 733.2b)", () => {
    function proposedAgainstBot(): GameState {
        const state = twinBoard();
        const hostId = onBattlefield(state, "Deceiver Exarch").id;
        proposeShortcutOnState(state, ME, twinSteps(hostId));
        return state;
    }

    it("with no response to make, the only answer offered is accept", () => {
        const answers = enumerateMoves(proposedAgainstBot(), OPP);
        expect(answers).toEqual([{ kind: "shortcut-response" }]);
    });

    it("the search answers it, and the game moves on — no freeze", () => {
        const state = proposedAgainstBot();
        const { move } = searchWithTrace(state, OPP, { iterations: 40 }, 7);
        expect(move).toEqual({ kind: "shortcut-response" });
        applyMoveInSearch(state, OPP, move!);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(tokenCount(state, ME)).toBeGreaterThan(0);
    });
});
