// The Judge instrument's engine half (issue #11332, ADR 0187): a Verdict's
// position rendered for a language model. Real registry positions, built
// through the same `buildVerdictState` the Brain is graded on.
import { describe, expect, it } from "vitest";
import { tryGetDefinition } from "../../../cards";
import { BLADE_SCENARIOS } from "../blade/registry";
import { seatPlayerId } from "../blade/matcher";
import {
    agreesWithVerdict,
    buildVerdictState,
    verdictsFromRegistry,
    type Verdict,
} from "../verdicts";
import { judgeCandidatesOf, judgePositionOf } from "../verdicts/judgePositions";
import type { JudgePosition } from "../verdicts/judgePosition";
import type { Move } from "../../moves";

const MUST = BLADE_SCENARIOS.filter((s) => s.tier === "must");
const VERDICTS = verdictsFromRegistry(MUST).verdicts;

function rendered(verdict: Verdict): JudgePosition {
    const row = judgePositionOf(verdict);
    if ("error" in row) throw new Error(`${verdict.id}: ${row.error}`);
    return row;
}

describe("judgePositionOf — the position a model reads", () => {
    it("grades every shown candidate as the Brain is graded, and shows each recorded candidate exactly once", () => {
        let checked = 0;
        for (let i = 0; i < VERDICTS.length; i++) {
            const verdict = VERDICTS[i];
            const row = judgePositionOf(verdict);
            if ("error" in row) continue;
            const covered = row.candidates
                .flatMap((c) => c.verdictIndexes)
                .sort((a, b) => a - b);
            expect(covered).toEqual(verdict.candidates.map((_, k) => k));
            for (let k = 0; k < row.candidates.length; k++) {
                const c = row.candidates[k];
                expect(c.agrees).toBe(
                    agreesWithVerdict(verdict, c.verdictIndexes[0])
                );
            }
            const labels = row.candidates.map((c) => c.label);
            expect(new Set(labels).size).toBe(labels.length);
            checked++;
        }
        // The sweep must have read real positions, not skipped them all.
        expect(checked).toBeGreaterThan(VERDICTS.length / 2);
    }, 600_000);

    it("shows the deciding seat its own hand and the opponent's only as a count", () => {
        const hit = VERDICTS.map((verdict) => {
            const state = buildVerdictState(verdict);
            const seat = seatPlayerId(state, verdict.seat);
            const opp = state.players.find((p) => p.id !== seat)!;
            const mine = state.players.find((p) => p.id === seat)!;
            // A name the seat may know some other way is no evidence.
            const elsewhere = new Set(
                [
                    ...state.players.flatMap((p) => [
                        ...p.battlefield,
                        ...p.graveyard,
                        ...p.exile,
                        ...p.library,
                    ]),
                    ...mine.hand,
                    ...state.stack,
                ].map((c) => (c.card as { id?: string }).id)
            );
            const known = (verdict.deckKnowledge ?? []).flatMap((k) => k.cards);
            const secret = opp.hand
                .map((c) => tryGetDefinition((c.card as { id: string }).id))
                .filter(
                    (d) =>
                        d !== null &&
                        !elsewhere.has(d.id) &&
                        !known.includes(d.name)
                )
                .map((d) => d!.name);
            const shown = mine.hand
                .map((c) => tryGetDefinition((c.card as { id: string }).id))
                .filter((d) => d !== null)
                .map((d) => d!.name);
            return { verdict, opp, secret, shown };
        }).find((x) => x.secret.length > 0 && x.shown.length > 0);
        if (!hit) throw new Error("no must entry with a secret opponent hand");
        const board = rendered(hit.verdict).board;
        for (const name of hit.shown) expect(board).toContain(name);
        for (const name of hit.secret) expect(board).not.toContain(name);
        expect(board).toContain(`Hand: ${hit.opp.hand.length} cards`);
    }, 600_000);
});

describe("judgeCandidatesOf — what tells candidates apart", () => {
    const pass = { kind: "pass" } as Move;
    const verdict = {
        answer: { kind: "right" as const, rightIndexes: [1] },
        candidates: [
            { key: "a", description: "attack with the 2/2" },
            { key: "b", description: "attack with the 3/3" },
            { key: "c", description: "hold back" },
        ],
    };

    it("collapses twins into one shown candidate graded as its first member", () => {
        const shown = judgeCandidatesOf(
            verdict,
            [pass, pass, pass],
            () => "attack",
            () => "same"
        );
        expect(shown).toHaveLength(1);
        expect(shown[0].verdictIndexes).toEqual([0, 1, 2]);
        expect(shown[0].agrees).toBe(false);
    });

    it("labels identical texts by their recorded description", () => {
        let n = 0;
        const shown = judgeCandidatesOf(
            verdict,
            [pass, pass, pass],
            () => "attack",
            () => String(n++)
        );
        expect(shown.map((c) => c.label)).toEqual([
            "attack (attack with the 2/2)",
            "attack (attack with the 3/3)",
            "attack (hold back)",
        ]);
        expect(shown.map((c) => c.agrees)).toEqual([false, true, false]);
    });

    it("grades an alternative a Preferred grade accepts as agreement (PRD issue #11330 story 5)", () => {
        let n = 0;
        const shown = judgeCandidatesOf(
            {
                ...verdict,
                reading: { grade: "preferred", acceptedIndexes: [2] },
            },
            [pass, pass, pass],
            () => "attack",
            () => String(n++)
        );
        expect(shown.map((c) => c.agrees)).toEqual([false, true, true]);
    });
});
