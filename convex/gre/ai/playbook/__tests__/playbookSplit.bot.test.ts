// The Playbook / exam split (ADR 0187 Decision 8): one game in five on the
// exam, by whole games, stable for ever; a decision no game names follows the
// Verdict split.

import { describe, expect, it } from "vitest";
import { heldOutVerdicts } from "../../verdicts/heldOutAgreement";
import type { Verdict } from "../../verdicts/types";
import {
    PLAYBOOK_EXAM_MODULUS,
    playbookSidesOf,
    playbookSideOfGame,
} from "../split";
import { playbookSideStoreVerdicts } from "../storeSide";

type Decision = Pick<Verdict, "id" | "origin">;

/** `games` games of `perGame` decisions each, ids `d<game>-<seq>`. */
function decisions(games: number, perGame: number, from = 0): Decision[] {
    const out: Decision[] = [];
    for (let g = from; g < from + games; g++) {
        for (let s = 0; s < perGame; s++) {
            out.push({
                id: `d${g}-${s}`,
                origin: { gameId: `game-${g}`, seq: s },
            });
        }
    }
    return out;
}

const NO_EXAM: ReadonlySet<string> = new Set();

describe("playbook split — by whole games (ADR 0187 Decision 8)", () => {
    it("never puts one game on both sides", () => {
        const corpus = decisions(400, 6);
        const sides = playbookSidesOf(corpus, NO_EXAM);
        const sideOfGame = new Map<string, Set<string>>();
        for (const d of corpus) {
            const gameId = d.origin?.gameId as string;
            const set = sideOfGame.get(gameId) ?? new Set<string>();
            set.add(sides.get(d.id) as string);
            sideOfGame.set(gameId, set);
        }
        const split = [...sideOfGame.values()].filter((s) => s.size > 1);
        expect(split).toEqual([]);
        // Both sides are reached at all, so "one side each" is not "one side".
        expect(new Set(sides.values())).toEqual(new Set(["exam", "playbook"]));
    });

    it("puts one game in five on the exam, over many games", () => {
        const games = 20_000;
        let exam = 0;
        for (let g = 0; g < games; g++) {
            if (playbookSideOfGame(`game-${g}`) === "exam") exam++;
        }
        expect(PLAYBOOK_EXAM_MODULUS).toBe(5);
        // Binomial(20000, 0.2): σ ≈ 57, so ±400 is seven sigma.
        expect(Math.abs(exam - games / 5)).toBeLessThan(400);
    });

    it("never moves an assigned game when games are added", () => {
        const before = decisions(300, 3);
        const sidesBefore = playbookSidesOf(before, NO_EXAM);
        // New games interleaved ahead of and after the old ones.
        const after = [
            ...decisions(500, 2, 1000),
            ...before,
            ...decisions(200, 4, 5000),
        ];
        const sidesAfter = playbookSidesOf(after, NO_EXAM);
        const moved = before.filter(
            (d) => sidesAfter.get(d.id) !== sidesBefore.get(d.id)
        );
        expect(moved).toEqual([]);
    });
});

describe("playbook split — a decision no game names", () => {
    it("follows the Verdict split: on the exam exactly when it holds the Verdict out", () => {
        const quiz: Decision[] = [
            { id: "quiz-a" },
            { id: "quiz-b" },
            { id: "hand-c", origin: { seq: 4 } },
        ];
        const sides = playbookSidesOf(quiz, new Set(["quiz-b"]));
        expect(Object.fromEntries(sides)).toEqual({
            "quiz-a": "playbook",
            "quiz-b": "exam",
            "hand-c": "playbook",
        });
    });

    it("a game identity decides over the Verdict split", () => {
        const gameId = "game-0";
        const side = playbookSideOfGame(gameId);
        const sides = playbookSidesOf(
            [{ id: "in-game", origin: { gameId } }],
            new Set(["in-game"])
        );
        expect(sides.get("in-game")).toBe(side);
    });
});

describe("the store's Verdicts on the Playbook side (issue #14280)", () => {
    const verdict = (id: string, extra: Partial<Verdict> = {}): Verdict => ({
        id,
        spec: { cards: [], phase: "PRECOMBAT_MAIN", turn: 3 },
        seat: "me",
        candidates: [
            { key: '{"kind":"pass"}', description: "pass" },
            { key: '{"kind":"attack"}', description: "attack" },
        ],
        answer: { kind: "right", rightIndexes: [0] },
        author: "dev:t",
        createdAt: "2026-12-24T10:00:00.000Z",
        source: "store",
        ...extra,
    });

    it("holds no exam Verdict and no registry one", () => {
        const boards = Array.from({ length: 60 }, (_, i) =>
            verdict(`board-${i}`, {
                spec: { cards: [], phase: "PRECOMBAT_MAIN", turn: i + 1 },
            })
        );
        const byRule = verdict("by-rule", { heldOutByRule: true });
        const registry = verdict("registry:x", { source: "authored" });
        const corpus = [...boards, byRule, registry];
        const kept = playbookSideStoreVerdicts(corpus, new Set()).map(
            (v) => v.id
        );
        const exam = heldOutVerdicts(corpus, new Set()).map((v) => v.id);
        expect(exam).toContain("by-rule");
        expect(exam.length).toBeGreaterThan(1);
        expect(kept.filter((id) => exam.includes(id))).toEqual([]);
        expect(kept).not.toContain("registry:x");
        expect(kept).toHaveLength(
            61 - exam.filter((id) => id !== "registry:x").length
        );
    });
});
