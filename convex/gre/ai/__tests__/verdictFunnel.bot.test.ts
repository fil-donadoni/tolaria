// The Verdict Proposal funnel (ADR 0129 §8): each decision counted through
// decision → materially distinct → disagreement → above the fit's margin.
// Positions are real blade builds, probed by the fit's own 1-ply settle.

import { describe, expect, it } from "vitest";
import type { GameState } from "../../state";
import type { Move } from "../../moves";
import { buildBladeState } from "../blade/runner";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import { candidateMoves } from "../verdicts/candidates";
import {
    formatFunnelReport,
    funnelOfDecision,
    median,
    parseFunnelLines,
    tallyFunnel,
    VERDICT_FUNNEL_LINE,
    type DecisionFunnel,
} from "../verdicts/funnel";

function build(cards: ScenarioSpec["cards"], landCount: number): GameState {
    return buildBladeState({
        label: "verdict funnel",
        spec: {
            cards,
            phase: "PRECOMBAT_MAIN",
            turn: 4,
            landCount,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
}

function me(state: GameState): string {
    return state.players[0].id;
}

function move(state: GameState, pick: (m: Move) => boolean): Move {
    const found = candidateMoves(state, me(state)).find(pick);
    if (!found) throw new Error("fixture: no such candidate");
    return found;
}

const isPass = (m: Move) => m.kind === "pass";

describe("verdict funnel — stage 2 reads the settled board (ADR 0129 §3)", () => {
    it("two different bears for the same cost settle to one board: three moves, two candidates", () => {
        const state = build(
            [
                { name: "Grizzly Bears", owner: "me", zone: "hand" },
                { name: "Balduvian Bears", owner: "me", zone: "hand" },
            ],
            2
        );
        const cast = move(state, (m) => m.kind === "cast-spell");
        const funnel = funnelOfDecision(state, me(state), cast);
        expect(funnel.candidates).toBe(3);
        expect(funnel.settledCandidates).toBe(2);
        expect(funnel.distinct).toBe(true);
        expect(funnel.disagrees).toBe(false);
    });

    it("a seat whose only option is to pass is a decision point and nothing more", () => {
        const state = build([], 0);
        const funnel = funnelOfDecision(state, me(state), { kind: "pass" });
        expect(funnel).toMatchObject({
            decisionClass: "pass",
            settledCandidates: 1,
            distinct: false,
            disagrees: false,
            aboveMargin: false,
        });
    });
});

describe("verdict funnel — disagreement is a margin, not an argmax (ADR 0129 §4)", () => {
    const bolt = () =>
        build(
            [
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
            ],
            1
        );

    it("the 1-ply favourite played: no disagreement", () => {
        const state = bolt();
        const atBears = move(
            state,
            (m) =>
                m.kind === "cast-spell" &&
                m.targets.some((t) => t.type === "permanent")
        );
        const funnel = funnelOfDecision(state, me(state), atBears);
        expect(funnel.disagrees).toBe(false);
        expect(funnel.aboveMargin).toBe(false);
    });

    it("Bolt to one's own face: a disagreement above the fit's margin", () => {
        const state = bolt();
        const atSelf = move(
            state,
            (m) =>
                m.kind === "cast-spell" &&
                m.targets.some((t) => t.type === "player" && t.id === me(state))
        );
        const funnel = funnelOfDecision(state, me(state), atSelf);
        expect(funnel.disagrees).toBe(true);
        expect(funnel.aboveMargin).toBe(true);
    });

    it("skipping a land drop: a disagreement, but inside the margin", () => {
        const state = build([{ name: "Forest", owner: "me", zone: "hand" }], 2);
        const funnel = funnelOfDecision(state, me(state), move(state, isPass));
        expect(funnel.disagrees).toBe(true);
        expect(funnel.aboveMargin).toBe(false);
    });
});

const d = (
    decisionClass: DecisionFunnel["decisionClass"],
    stage: 1 | 2 | 3 | 4
): DecisionFunnel => ({
    decisionClass,
    candidates: 2,
    settledCandidates: stage >= 2 ? 2 : 1,
    distinct: stage >= 2,
    disagrees: stage >= 3,
    aboveMargin: stage >= 4,
});

describe("verdict funnel — the report", () => {
    it("tallies each class through the four stages", () => {
        const game = tallyFunnel(
            [d("land-drop", 1), d("land-drop", 3), d("cast", 4)],
            2,
            "limited"
        );
        expect(game).toEqual({
            label: "limited",
            unidentified: 2,
            byClass: {
                "land-drop": {
                    decisions: 2,
                    distinct: 1,
                    disagree: 1,
                    aboveMargin: 0,
                },
                cast: {
                    decisions: 1,
                    distinct: 1,
                    disagree: 1,
                    aboveMargin: 1,
                },
            },
        });
    });

    it("prints the per-class table and the per-game median", () => {
        const report = formatFunnelReport([
            tallyFunnel([d("cast", 4), d("cast", 4)], 0, "a"),
            tallyFunnel([d("cast", 4)], 1, "b"),
            tallyFunnel([d("land-drop", 2), d("cast", 4), d("cast", 4)], 0),
        ]);
        expect(report).toContain("| land-drop | 1 | 1 | 0 | 0 |");
        expect(report).toContain("| cast | 5 | 5 | 5 | 5 |");
        expect(report).toContain("| **all** | 6 | 6 | 5 | 5 |");
        expect(report).toContain("| game 3 | 3 | 3 | 2 | 2 |");
        expect(report).toContain("| **median** | 2 | 2 | 2 | 2 |");
        expect(report).toContain(
            "Unidentified decisions (owed, no legal move realises them): 1."
        );
    });

    it("the median of an even sample is the mean of its middle two", () => {
        expect(median([4, 1, 10, 2])).toBe(3);
        expect(median([5])).toBe(5);
    });
});

describe("verdict funnel — reading the games back from a pasted log", () => {
    it("keeps every game line, in order, and ignores the rest", () => {
        const a = tallyFunnel([d("cast", 4)], 0, "a");
        const b = tallyFunnel([d("land-drop", 1)], 2, "b");
        const log = [
            "some other console line",
            `main.tsx:12 ${VERDICT_FUNNEL_LINE} ${JSON.stringify(a)}`,
            `${VERDICT_FUNNEL_LINE} measurement failed`,
            `${VERDICT_FUNNEL_LINE} ${JSON.stringify(b)}`,
        ].join("\n");
        expect(parseFunnelLines(log)).toEqual([a, b]);
    });

    it("refuses a game line it cannot read, naming the line", () => {
        expect(() =>
            parseFunnelLines(`ok\n${VERDICT_FUNNEL_LINE} {"byClass":{}}`)
        ).toThrow(/line 2/);
    });
});
