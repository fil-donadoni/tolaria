// A Move's identity keeps CO-REFERENCE inside one move (issue #12177).
//
// `canonicalMoveKey` writes a card instance as its definition id, so two
// interchangeable permanents share one token. Two Goblin Guides attack and two
// different creatures can block: "both block the same Guide" and "one blocks
// each Guide" then wrote the same key, and the reader's sight of the two
// (`readerMoveSight`, which names a permanent by its board line) read the same
// too — so the split block was folded into the double block and no Verdict
// could name it. The symmetry the key exists for must survive: blocking one
// Guide or the other, alone, is still one move.

import { describe, expect, it } from "vitest";
import { canonicalMoveKey, canonicalMoveKeyer } from "../../canonicalMoveKey";
import {
    buildSetupFreeVerdictState,
    candidateMoves,
} from "../verdicts/candidates";
import { judgeCandidatesOf } from "../verdicts/judgePositions";
import {
    readerMoveDetails,
    readerMoveLabel,
    readerMoveSight,
    withSeatsNamedForReader,
} from "../verdicts/readerLabel";
import { makeInterchangeableKeyer } from "../interchangeable";
import { wrennAndSix } from "../../../cards/sets/mh1/multicolor.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import { getDefinition } from "../../../cards/index";
import type { Move } from "../../moves";
import type { GameState } from "../../state";
import type { ScenarioSpec } from "../../../debugScenarioSpec";

/** The owner's case 7 (issue #12086, `bvb:modern:sam-combo:boros-burn`):
 *  two Goblin Guides attack; Cauldron Familiar and Samwise Gamgee can block.
 *  CR 509.1a — each blocker blocks one attacker or none, so the enumerator
 *  offers 3 × 3 = 9 declarations. */
const TWO_GUIDES_ATTACK: ScenarioSpec = {
    cards: [
        { name: "Goblin Guide", owner: "opp", zone: "battlefield" },
        { name: "Goblin Guide", owner: "opp", zone: "battlefield" },
        { name: "Cauldron Familiar", owner: "me", zone: "battlefield" },
        { name: "Samwise Gamgee", owner: "me", zone: "battlefield" },
    ],
    activePlayer: "opp",
    phase: "DECLARE_BLOCKERS",
    combat: { attackers: ["Goblin Guide", "Goblin Guide"], confirmed: true },
    turn: 3,
    landCount: 0,
    libraryCount: 20,
};

type Block = Extract<Move, { kind: "declare-blockers" }>;

/** The case-7 board, its defending seat, and the nine block declarations. */
function caseSeven(): { state: GameState; seatId: string; blocks: Block[] } {
    const state = buildSetupFreeVerdictState(TWO_GUIDES_ATTACK);
    // CR 509.1 — the defending player declares; the attack is the other's.
    const seat = state.players.find((p) => p.id !== state.activePlayerId);
    expect(seat).toBeDefined();
    const blocks = candidateMoves(state, seat!.id).filter(
        (move): move is Block => move.kind === "declare-blockers"
    );
    expect(blocks).toHaveLength(9);
    return { state, seatId: seat!.id, blocks };
}

/** The declarations by shape: how many blockers, on how many attackers. */
function shapeOf(move: Block): "none" | "single" | "double" | "split" {
    const attackers = new Set(move.assignments.map((a) => a.attackerId));
    if (move.assignments.length === 0) return "none";
    if (move.assignments.length === 1) return "single";
    return attackers.size === 1 ? "double" : "split";
}

describe("canonicalMoveKey — co-reference inside one move (issue #12177)", () => {
    it("keeps the split block apart from the double block, and still merges the twin single blocks", () => {
        const { state, seatId, blocks } = caseSeven();
        const keyOf = canonicalMoveKeyer(state, seatId);
        const byShape = (shape: ReturnType<typeof shapeOf>) =>
            new Set(blocks.filter((m) => shapeOf(m) === shape).map(keyOf));

        // CR 509.1a — the two double blocks (both on Guide A, both on Guide
        // B) are one play, and so are the two split blocks.
        expect(byShape("double").size).toBe(1);
        expect(byShape("split").size).toBe(1);
        const [double] = byShape("double");
        const [split] = byShape("split");
        expect(split).not.toBe(double);

        // The symmetry the key exists for: one blocker on Guide A or on Guide
        // B is the same move — one key per blocker, not per Guide.
        expect(byShape("single").size).toBe(2);
        expect(new Set(blocks.map(keyOf)).size).toBe(5);
    });

    it("keys the same play identically on two builds that number the copies the other way round", () => {
        // CR 508.1a — two identical attackers at two identical planeswalkers:
        // "one at each" and "both at the same one" differ, and neither may
        // depend on which build numbered which copy first.
        const bears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870").id;
        const build = (ids: [string, string], walkers: [string, string]) =>
            makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: ids.map((id) =>
                            makeInstance(bears, { id })
                        ),
                    }),
                    makePlayer("p2", {
                        battlefield: walkers.map((id) =>
                            makeInstance(wrennAndSix().id, {
                                id,
                                controllerId: "p2",
                            })
                        ),
                    }),
                ],
                phase: "DECLARE_ATTACKERS",
            });
        const attack = (
            ids: [string, string],
            targets: [string, string]
        ): Move => ({
            kind: "declare-attackers",
            attackerIds: [...ids],
            attackTargets: { [ids[0]]: targets[0], [ids[1]]: targets[1] },
        });
        const live = build(["40", "41"], ["7", "8"]);
        const rebuild = build(["12", "3"], ["30", "2"]);

        const liveSplit = canonicalMoveKey(
            attack(["40", "41"], ["7", "8"]),
            live,
            "p1"
        );
        const liveSame = canonicalMoveKey(
            attack(["40", "41"], ["7", "7"]),
            live,
            "p1"
        );
        expect(liveSplit).not.toBe(liveSame);
        expect(
            canonicalMoveKey(attack(["12", "3"], ["2", "30"]), rebuild, "p1")
        ).toBe(liveSplit);
        expect(
            canonicalMoveKey(attack(["12", "3"], ["2", "2"]), rebuild, "p1")
        ).toBe(liveSame);
        expect(
            canonicalMoveKey(attack(["12", "3"], ["30", "30"]), rebuild, "p1")
        ).toBe(liveSame);
    });
});

describe("judgeCandidatesOf — the split block is its own candidate (issue #12177)", () => {
    it("shows the split block apart from the double block, and the twin single blocks once", () => {
        const { state, seatId, blocks } = caseSeven();
        const reader = withSeatsNamedForReader(state, seatId);
        const splitIndexes = blocks
            .map((m, i) => (shapeOf(m) === "split" ? i : -1))
            .filter((i) => i >= 0);
        const shown = judgeCandidatesOf(
            { answer: { kind: "right", rightIndexes: splitIndexes } },
            blocks,
            (move) => readerMoveLabel(move, reader),
            makeInterchangeableKeyer(state),
            (move) => readerMoveDetails(move, reader),
            (move) => readerMoveSight(move, reader, seatId)
        );
        const shapes = shown.map((c) =>
            [...new Set(c.verdictIndexes.map((i) => shapeOf(blocks[i])))].join(
                "+"
            )
        );
        // One shown candidate per play: none, each blocker alone, both on one
        // Guide, one on each — never a mix of the last two.
        expect(shapes.sort()).toEqual([
            "double",
            "none",
            "single",
            "single",
            "split",
        ]);
        const split = shown.find((c) =>
            c.verdictIndexes.includes(splitIndexes[0])
        );
        expect(split?.agrees).toBe(true);
        expect(split?.verdictIndexes.sort()).toEqual(splitIndexes);
    });
});
