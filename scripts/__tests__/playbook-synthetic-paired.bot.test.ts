// `playbook:synthetic paired` — the pure half (issue #12396): who a moved
// decision's judge calls right, the report's aggregates, the owner's reading
// file with the Playbook's pick in the model slot, and the flags.

import { describe, expect, it } from "vitest";
import { parseReviewFile } from "../../convex/playbookReviewFile";
import type { SyntheticPosition } from "../../convex/gre/ai/playbook/syntheticTypes";
import type { PairedDecision } from "../../src/lib/ai/selfplay/playbookPairedGames";
import {
    distanceBands,
    formatPairedReport,
    modelCall,
    movedDecisions,
    ownerCall,
    pairedDifference,
    pairedOwnerSample,
    wilson,
    type PairedLine,
} from "../lib/playbook-synthetic-paired";
import {
    FIELD_FOCUS,
    PAIRED_SEED,
    parsePlaybookSyntheticArgs,
    SYNTHETIC_SEED,
} from "../lib/playbook-synthetic-args";
import { planFieldGames, type SampledRow } from "../lib/playbook-synthetic";
import type { SeatedDeck } from "../lib/playbook-synthetic-decks";

function decision(
    seq: number,
    cls: PairedDecision["decisionClass"],
    playbook?: Partial<NonNullable<PairedDecision["playbook"]>>
): PairedDecision {
    return {
        seq,
        turn: 1 + seq,
        decisionClass: cls,
        candidates: 3,
        ms: 100 + seq,
        ...(playbook
            ? {
                  playbook: {
                      outcome: "proposed",
                      distance: 10,
                      pull: 0.2,
                      confidence: 0.1,
                      moved: false,
                      ...playbook,
                  },
              }
            : {}),
    };
}

function game(
    gameId: string,
    arm: "with" | "without",
    result: "win" | "loss" | null,
    decisions: PairedDecision[]
): PairedLine {
    return {
        gameId,
        arm,
        side: "playbook",
        focus: "amulet",
        opponent: "rock",
        focusSeat: "A",
        result,
        reason: result ? "life" : "max-plies",
        turns: 8,
        plies: 100,
        decisions,
    };
}

describe("who a moved decision's judge calls right (issue #12396)", () => {
    it("reads the model's move against both picks", () => {
        expect(modelCall([2], 2, 0)).toBe("playbook");
        expect(modelCall([0], 2, 0)).toBe("bot");
        expect(modelCall([0, 2], 2, 0)).toBe("both");
        expect(modelCall([1], 2, 0)).toBe("neither");
    });

    it("reads the owner's ruling with the Playbook's pick in the model slot", () => {
        expect(ownerCall({ ruling: "model" }, 0)).toBe("playbook");
        expect(ownerCall({ ruling: "other", ownerIndexes: [0] }, 0)).toBe(
            "bot"
        );
        expect(ownerCall({ ruling: "other", ownerIndexes: [1] }, 0)).toBe(
            "neither"
        );
        expect(ownerCall({ ruling: "both", ownerIndexes: [0] }, 0)).toBe(
            "both"
        );
        expect(ownerCall({ ruling: "both", ownerIndexes: [1] }, 0)).toBe(
            "playbook"
        );
    });
});

describe("the paired report (issue #12396)", () => {
    it("gives a Wilson interval that holds the rate", () => {
        const [lo, hi] = wilson(5, 10);
        expect(lo).toBeLessThan(50);
        expect(hi).toBeGreaterThan(50);
        expect(wilson(0, 0)).toEqual([0, 100]);
    });

    it("cuts the distances into fifths", () => {
        expect(distanceBands([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual([
            3, 5, 7, 9,
        ]);
        expect(distanceBands([4, 4, 4])).toEqual([4]);
        expect(distanceBands([])).toEqual([]);
    });

    it("counts moves, holes and outcomes over the games played in both arms", () => {
        const lines: PairedLine[] = [
            game("g1", "without", "loss", [
                decision(0, "cast"),
                decision(2, "pass"),
            ]),
            game("g1", "with", "win", [
                decision(0, "cast", {
                    moved: true,
                    positionId: "g1#0",
                    playbookPickIndex: 1,
                    ownPickIndex: 0,
                    counterfactualMs: 90,
                }),
                decision(2, "pass", {
                    outcome: "hole",
                    uncovered: ["declare-blockers"],
                    distance: null,
                    pull: null,
                }),
                decision(4, "land-drop", { counterfactualMs: 80 }),
            ]),
            game("g2", "without", "win", [decision(1, "cast")]),
            game("g2", "with", "win", [
                decision(1, "cast", { counterfactualMs: 70 }),
            ]),
            {
                gameId: "g3",
                arm: "with",
                side: "exam",
                reason: "exam-side",
                focus: "amulet",
                decisions: [],
            } as unknown as PairedLine,
            { gameId: "g4", arm: "with", side: "playbook", reason: "timeout" },
            game("g4", "without", "win", [decision(0, "cast")]),
        ];
        expect(movedDecisions(lines).map((d) => d.gameId)).toEqual(["g1"]);
        const report = formatPairedReport({
            lines,
            judged: [
                {
                    positionId: "g1#0",
                    decisionClass: "cast",
                    playbookPickIndex: 1,
                    ownPickIndex: 0,
                    model: "playbook",
                    owner: "bot",
                },
            ],
        });
        expect(report).toContain(
            "4 games planned; 1 on the exam side, never played; 3 played in both arms."
        );
        expect(report).toContain(
            "Killed at the time limit: 1 in the with arm, 0 in the without arm."
        );
        expect(report).toContain("4 decisions in 2 games: 2.0 a game.");
        expect(report).toContain("Over every decision: 1/4 (25.0%).");
        expect(report).toContain(
            "Over the decisions it proposed on: 1/3 (33.3%)."
        );
        expect(report).toContain("Hole kinds: declare-blockers 1.");
        expect(report).toContain(
            "Pairs whose result differs: 1 won only with the Playbook, 0 only without."
        );
        expect(report).toContain("Over the 2 games decided in both arms:");
        expect(report).toMatch(/\| with the Playbook +\| 2\/2 \(100\.0%\)/);
        expect(report).toMatch(/\| without the Playbook +\| 1\/2 \(50\.0%\)/);
        expect(report).toContain(
            "Moved decisions lowered as positions: 1 of 1; 0 of them lowered past a field"
        );
    });
});

describe("the paired win rate (issue #13712)", () => {
    const pair = (w: "win" | "loss", o: "win" | "loss") => ({
        with: w,
        without: o,
    });

    it("reads the pairs' differences, not the two arms' rates", () => {
        // 3 won only with, 1 only without, 6 alike: +20 points; the pairs'
        // differences have variance 3.6/9.
        const read = pairedDifference([
            ...Array.from({ length: 3 }, () => pair("win", "loss")),
            pair("loss", "win"),
            ...Array.from({ length: 3 }, () => pair("win", "win")),
            ...Array.from({ length: 3 }, () => pair("loss", "loss")),
        ]);
        expect(read.n).toBe(10);
        expect(read.points).toBeCloseTo(20, 10);
        const half = 100 * 1.96 * Math.sqrt(0.4 / 10);
        expect(read.interval?.[0]).toBeCloseTo(20 - half, 10);
        expect(read.interval?.[1]).toBeCloseTo(20 + half, 10);
    });

    it("gives no interval under two pairs", () => {
        expect(pairedDifference([]).interval).toBeNull();
        expect(pairedDifference([pair("win", "loss")])).toEqual({
            n: 1,
            points: 100,
            interval: null,
        });
    });

    it("a field round names the decks read and pools the rest", () => {
        const field = (
            id: string,
            focus: string,
            n: number,
            withResult: "win" | "loss"
        ): PairedLine[] =>
            (["with", "without"] as const).map((arm) => ({
                ...(game(
                    id,
                    arm,
                    arm === "with" ? withResult : "loss",
                    Array.from({ length: n }, (_, i) =>
                        decision(i, "cast", {
                            moved: i === 0,
                            ownClass: "pass",
                        })
                    )
                ) as Exclude<PairedLine, { reason: "timeout" }>),
                focus,
            }));
        const report = formatPairedReport({
            lines: [
                ...field("g1", "long", 150, "win"),
                ...field("g2", "short", 149, "loss"),
                ...field("g3", "tiny", 1, "loss"),
            ],
            judged: [],
        });
        expect(report).toMatch(
            /\| long +\| 150 +\| 1\/150 \(0\.7%\) +\| 1 +\| 1\/1 +\| 0\/1 +\|/
        );
        expect(report).toMatch(/\| the other 2 decks +\| 150 +\| 2\/150/);
        expect(report).not.toMatch(/\| short/);
        expect(report).toMatch(/\| pass → cast +\| 3 +\|/);
        expect(report).toContain("with − without: +33.3 points");
    });
});

function row(
    id: string,
    cls: string
): SampledRow & {
    playbookPickIndex: number;
    distance: number;
    pull: number;
} {
    const position = {
        positionId: id,
        gameId: id.split("#")[0],
        seq: 0,
        gameSource: "bot-vs-bot",
        pool: "modern",
        deck: "amulet",
        plan: "ramp",
        opponentDeck: "rock",
        stratumClass: cls,
        botPickIndex: 0,
        spec: { cards: [] },
        deckKnowledge: [],
        candidates: [],
    } as unknown as SyntheticPosition;
    return {
        position,
        judge: {
            board: `board of ${id}`,
            candidates: [
                { label: "Pass", verdictIndexes: [0] },
                { label: "Play Forest", verdictIndexes: [1, 2] },
            ],
            offeredClasses: [cls],
        },
        playbookPickIndex: 2,
        distance: 12.5,
        pull: 0.25,
    };
}

describe("the owner's reading file of moved decisions (issue #12396)", () => {
    it("puts the Playbook's pick in the model slot and the Bot's own in the Bot's, the classes taking turns", () => {
        const rows = [
            row("a#1", "cast"),
            row("a#2", "cast"),
            row("a#3", "cast"),
            row("b#1", "pass"),
        ];
        const text = pairedOwnerSample(rows, 3, PAIRED_SEED);
        const file = parseReviewFile(text);
        expect(file.positions).toHaveLength(3);
        expect(
            file.positions.filter((p) => p.decisionClass === "pass")
        ).toHaveLength(1);
        for (const p of file.positions) {
            expect(p.model.verdictIndexes).toEqual([1, 2]);
            expect(p.botPickIndex).toBe(0);
            expect(p.model.reasoning).toContain("the Playbook's pick");
        }
        expect(text).toContain("2. Play Forest  ← Playbook");
        expect(text).toContain("1. Pass  ← Bot");
        expect(text).not.toContain("Not on this board");
    });

    it("names the facts a position was lowered past (ADR 0189, uncapturedAsNotes)", () => {
        const rows = [
            {
                ...row("a#1", "cast"),
                notCaptured: ["castById (Amulet of Vigor)"],
            },
        ];
        const text = pairedOwnerSample(rows, 1, PAIRED_SEED);
        expect(text).toContain(
            "PRD issue #11509): castById (Amulet of Vigor)."
        );
        expect(parseReviewFile(text).positions).toHaveLength(1);
    });
});

describe("paired flags (issue #12396)", () => {
    const base = [
        "paired",
        "--run",
        "/tmp/x",
        "--focus",
        "amulet",
        "--store",
        "s.jsonl",
        "--primer",
        "p.md",
    ];

    it("plays fresh seeds by default, 40 games", () => {
        const args = parsePlaybookSyntheticArgs(base);
        expect(args.seed).toBe(PAIRED_SEED);
        expect(args.games).toBe(40);
        expect(args.store).toBe("s.jsonl");
    });

    it("refuses the sampled games' seed", () => {
        expect(() =>
            parsePlaybookSyntheticArgs([
                ...base,
                "--seed",
                String(SYNTHETIC_SEED),
            ])
        ).toThrow(/never saw/);
    });

    it("needs the focus deck, the store and the Primer", () => {
        expect(() =>
            parsePlaybookSyntheticArgs(["paired", "--run", "/tmp/x"])
        ).toThrow(/--focus, --store, --primer/);
    });

    it("reads --store only in paired", () => {
        expect(() =>
            parsePlaybookSyntheticArgs([
                "sample",
                "--run",
                "/tmp/x",
                "--store",
                "s.jsonl",
            ])
        ).toThrow(/paired only/);
    });

    it("a field round names the Policy and no Primer (issue #13712)", () => {
        const field = [
            "paired",
            "--run",
            "/tmp/x",
            "--focus",
            "all",
            "--store",
            "s.jsonl",
        ];
        const args = parsePlaybookSyntheticArgs([...field, "--policy", "p"]);
        expect(args.focus).toBe(FIELD_FOCUS);
        expect(args.policy).toBe("p");
        expect(() =>
            parsePlaybookSyntheticArgs([...field, "--primer", "p.md"])
        ).toThrow(/one deck's/);
        expect(() =>
            parsePlaybookSyntheticArgs([
                ...field,
                "--policy",
                "p",
                "--calibration",
                "c.json",
            ])
        ).toThrow(/two readings/);
        expect(() =>
            parsePlaybookSyntheticArgs([
                "sample",
                "--run",
                "/tmp/x",
                "--policy",
                "p",
            ])
        ).toThrow(/paired only/);
        expect(
            parsePlaybookSyntheticArgs([...field, "--classes", "pass"]).classes
        ).toBe("pass");
        expect(() =>
            parsePlaybookSyntheticArgs([...field, "--classes", "pas"])
        ).toThrow(/pas is not a Decision Class/);
        expect(() =>
            parsePlaybookSyntheticArgs([
                "paired-report",
                "--run",
                "/tmp/x",
                "--classes",
                "pass",
            ])
        ).toThrow(/--classes is read by paired only/);
    });
});

describe("a field round's games (issue #13712)", () => {
    const seated = (id: string, pool: string): SeatedDeck => ({
        id,
        name: id,
        pool,
        format: pool as SeatedDeck["format"],
        plan: "aggro" as SeatedDeck["plan"],
        cards: [],
    });
    const decks = [
        seated("a", "modern"),
        seated("b", "modern"),
        seated("c", "modern"),
        seated("x", "classic"),
        seated("y", "classic"),
    ];
    const plan = (games: number) =>
        planFieldGames(decks, { games, seed: 7, iterations: 100 });

    it("gives every deck the focus seat once a pass, against its own pool", () => {
        const games = plan(15);
        for (let pass = 0; pass < 3; pass++) {
            expect(
                games
                    .slice(pass * 5, pass * 5 + 5)
                    .map((g) => g.focus)
                    .sort()
            ).toEqual(["a", "b", "c", "x", "y"]);
        }
        const poolOf = new Map(decks.map((d) => [d.id, d.pool]));
        for (const { focus, game } of games) {
            const seats = [game.deckA.id, game.deckB.id];
            expect(seats).toContain(focus);
            expect(seats.map((id) => poolOf.get(id))).toEqual([
                poolOf.get(focus),
                poolOf.get(focus),
            ]);
        }
        // Three passes: "a" met its whole field of three, none twice.
        const met = games
            .filter((g) => g.focus === "a")
            .map(({ game }) =>
                game.deckA.id === "a" ? game.deckB.id : game.deckA.id
            );
        expect(met.sort()).toEqual(["a", "b", "c"]);
    });

    it("extends: the shorter plan is a prefix of the longer, every seed fresh", () => {
        expect(plan(15).slice(0, 7)).toEqual(plan(7));
        expect(new Set(plan(15).map((g) => g.game.seed)).size).toBe(15);
    });
});
