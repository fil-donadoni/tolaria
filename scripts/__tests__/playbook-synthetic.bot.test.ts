// `bun run playbook:synthetic` — the pure half (issue #11346, ADR 0187
// Decision 5): admission, volume where the Brain is weak, selection, the
// guidance each position reads, and the exam side refused before any
// question is asked.

import { describe, expect, it } from "vitest";
import { playbookSideOfGame } from "../../convex/gre/ai/playbook/split";
import type { SyntheticPosition } from "../../convex/gre/ai/playbook/syntheticTypes";
import {
    ADMISSION_READING,
    admittedClasses,
    apportion,
    approvedGuidance,
    assertNoExamSide,
    classWeights,
    byDeckInTurn,
    decidedByDeck,
    decksAskingKind,
    decksOfGameId,
    formatKindCensus,
    formatUndecidedCensus,
    psCpuTimeMs,
    kindCensus,
    planKindTopUp,
    holeKindOfPosition,
    holeKindWeights,
    holeOwnerSample,
    stratifiedOwnerSample,
    judgeRows,
    ownerSample,
    planFocusedGames,
    planGames,
    planTopUp,
    selectPositions,
    spreadOverPlans,
    textsFor,
    type SampledRow,
} from "../lib/playbook-synthetic";
import {
    planOfDeck,
    UNASSIGNED_PLAN,
    VINTAGE_CUBE_DECKS,
    seatNamedDeck,
    type SeatedDeck,
} from "../lib/playbook-synthetic-decks";
import { parsePlaybookSyntheticArgs } from "../lib/playbook-synthetic-args";
import { parseReviewFile } from "../../convex/playbookReviewFile";
import { syntheticGameIdOf } from "../../src/lib/ai/selfplay/syntheticPositions";
import type { JudgeCall, JudgeModel } from "../lib/verdict-judge-model";

function gameOn(side: "playbook" | "exam", from = 0): string {
    for (let i = from; ; i++) {
        const id = `bvb:test:${i}`;
        if (playbookSideOfGame(id) === side) return id;
    }
}

function row(
    gameId: string,
    stratumClass: string,
    plan: string,
    seq = 0,
    deck = "d"
): SampledRow {
    const position = {
        positionId: `${gameId}#${seq}`,
        gameId,
        seq,
        gameSource: "bot-vs-bot",
        pool: "classic",
        deck,
        plan,
        opponentDeck: "o",
        stratumClass,
        botPickIndex: 0,
        spec: { cards: [] },
        deckKnowledge: [],
        candidates: [
            { key: "a", description: "a" },
            { key: "b", description: "b" },
        ],
    } as SyntheticPosition;
    return {
        position,
        judge: {
            board: "board",
            candidates: [
                { label: "pass", verdictIndexes: [0] },
                { label: "play Forest", verdictIndexes: [1] },
            ],
            offeredClasses: ["land-drop", "pass"],
        },
    };
}

describe("admission and volume (issue #11346)", () => {
    it("admits the classes the Judge gate's rule admits on the last reading", () => {
        expect(admittedClasses(ADMISSION_READING)).toEqual([
            "activate",
            "cast",
            "declare-attackers",
            "land-drop",
            "pass",
        ]);
    });

    it("weighs a class by the Brain's weakness, and gives a class the Brain wins nothing", () => {
        const weights = classWeights({
            source: "test",
            classes: {
                weak: { n: 20, model: 0.9, brain: 0.4 },
                strong: { n: 20, model: 0.9, brain: 0.75 },
                won: { n: 20, model: 0.9, brain: 0.95 },
                thin: { n: 5, model: 0.9, brain: 0.1 },
            },
        });
        // `won` fails admission outright; `thin` has too few Verdicts.
        expect(weights).toEqual({ strong: 0.25, weak: 0.6 });
        const quotas = apportion(100, weights);
        expect(quotas.weak + quotas.strong).toBe(100);
        expect(quotas.weak).toBeGreaterThan(quotas.strong);
        expect(apportion(10, { a: 1, b: 0 })).toEqual({ a: 10, b: 0 });
    });

    it("spreads a class's quota over plans, never past a plan's supply", () => {
        expect(
            spreadOverPlans(
                10,
                { aggro: 2, control: 20, ramp: 20 },
                {
                    aggro: 1,
                    control: 1,
                    ramp: 1,
                }
            )
        ).toEqual({ aggro: 2, control: 4, ramp: 4 });
        expect(
            spreadOverPlans(
                50,
                { aggro: 2, control: 3 },
                { aggro: 1, control: 1 }
            )
        ).toEqual({ aggro: 2, control: 3 });
    });
});

describe("selection (issue #11346)", () => {
    it("takes at most the per-game cap of one class from one game", () => {
        const g = gameOn("playbook");
        const rows = [0, 1, 2, 3].map((s) => row(g, "pass", "aggro", s));
        const plan = selectPositions(rows, {
            total: 10,
            weights: { pass: 1 },
            perGameCap: 2,
            seed: 1,
        });
        expect(plan.selected).toHaveLength(2);
        expect(plan.supply).toEqual({ pass: { aggro: 2 } });
    });

    it("passes a short class's quota to the other classes", () => {
        const rows = [0, 1, 2, 3, 4, 5].map((i) =>
            row(gameOn("playbook", i * 50), "pass", "aggro")
        );
        rows.push(row(gameOn("playbook", 999), "activate", "aggro"));
        const plan = selectPositions(rows, {
            total: 6,
            weights: { activate: 1, pass: 1 },
            perGameCap: 2,
            seed: 1,
        });
        expect(plan.selected).toHaveLength(6);
        expect(
            plan.selected.filter((r) => r.position.stratumClass === "activate")
        ).toHaveLength(1);
    });

    it("never selects a class with no weight", () => {
        const g = gameOn("playbook");
        const plan = selectPositions([row(g, "declare-blockers", "aggro")], {
            total: 10,
            weights: { pass: 1 },
            perGameCap: 2,
            seed: 1,
        });
        expect(plan.selected).toHaveLength(0);
    });

    it("refuses a positions file holding an exam-side game", () => {
        const rows = [
            row(gameOn("playbook"), "pass", "aggro"),
            row(gameOn("exam"), "pass", "aggro"),
        ];
        expect(() => assertNoExamSide(rows)).toThrow(/exam-side/);
        expect(() =>
            selectPositions(rows, {
                total: 2,
                weights: { pass: 1 },
                perGameCap: 2,
                seed: 1,
            })
        ).toThrow(/exam-side/);
    });
});

describe("the model's reading (issue #11346)", () => {
    const files = [
        {
            path: "guidelines/pass.md",
            text: "---\ndecisionClass: pass\nstatus: approved\napprovedBy: owner # note\n---\nPASS BODY\n",
        },
        {
            path: "guidelines/land-drop.md",
            text: '---\ndecisionClass: land-drop\nstatus: "approved"\n---\nLAND BODY\n',
        },
        {
            path: "guidelines/declare-attackers.md",
            text: "---\ndecisionClass: declare-attackers\nstatus: draft\n---\nDRAFT\n",
        },
        {
            path: "primers/aggro.md",
            text: "---\narchetype: aggro\nstatus: approved\n---\nAGGRO BODY\n",
        },
        {
            path: "primers/ramp.md",
            text: "---\narchetype: ramp\nstatus: held\n---\nHELD\n",
        },
    ];

    it("reads only approved texts, and their bodies, never their headers", () => {
        const g = approvedGuidance(files);
        expect([...g.guidelines.keys()].sort()).toEqual(["land-drop", "pass"]);
        expect([...g.primers.keys()]).toEqual(["aggro"]);
        expect(g.guidelines.get("pass")?.text).toBe("PASS BODY\n");
    });

    it("gives a position the Guidelines of the classes it offers and its plan's Primer", () => {
        const g = approvedGuidance(files);
        expect(
            textsFor(row(gameOn("playbook"), "pass", "aggro"), g).map(
                (t) => t.name
            )
        ).toEqual(["guidelines/land-drop", "guidelines/pass", "primers/aggro"]);
        expect(
            textsFor(row(gameOn("playbook"), "pass", "ramp"), g).map(
                (t) => t.name
            )
        ).toEqual(["guidelines/land-drop", "guidelines/pass"]);
    });

    it("asks nothing at all when one position comes from an exam-side game", async () => {
        const calls: JudgeCall[] = [];
        const model: JudgeModel = async (call) => {
            calls.push(call);
            return { candidate: 1, reasoning: "r", factors: ["a", "b", "c"] };
        };
        const rows = [
            row(gameOn("playbook"), "pass", "aggro"),
            row(gameOn("exam"), "pass", "aggro"),
        ];
        await expect(
            judgeRows(rows, model, {
                model: "m",
                effort: "high",
                promptVersion: "judge-2",
                guidance: approvedGuidance(files),
                concurrency: 2,
            })
        ).rejects.toThrow(/exam-side/);
        expect(calls).toHaveLength(0);
    });

    it("maps the picked candidate to the Verdict candidates it stands for", async () => {
        const model: JudgeModel = async () => ({
            candidate: 2,
            reasoning: "land",
            factors: ["a", "b", "c"],
            usage: { costUsd: 0.05 },
        });
        const [judged] = await judgeRows(
            [row(gameOn("playbook"), "pass", "aggro")],
            model,
            {
                model: "m",
                effort: "high",
                promptVersion: "judge-2",
                guidance: approvedGuidance(files),
                concurrency: 1,
            }
        );
        expect(judged.answer.verdictIndexes).toEqual([1]);
        expect(judged.move).toBe("play Forest");
        expect(judged.answer.textsRead.map((t) => t.name)).toEqual([
            "guidelines/land-drop",
            "guidelines/pass",
            "primers/aggro",
        ]);
        expect(judged.answer).toMatchObject({
            model: "m",
            effort: "high",
            promptVersion: "judge-2",
        });
    });
});

describe("the population (issue #11346)", () => {
    it("freezes the nine [VC] lists at 40 cards each, every one with a plan", () => {
        expect(VINTAGE_CUBE_DECKS).toHaveLength(9);
        for (const d of VINTAGE_CUBE_DECKS) {
            expect(
                d.entries.reduce((s, e) => s + e.count, 0),
                d.id
            ).toBe(40);
            expect(planOfDeck(d.id), d.id).not.toBe(UNASSIGNED_PLAN);
        }
    });

    it("seats a deck whole or not at all", () => {
        const deck = {
            id: "x",
            name: "X",
            pool: "p",
            entries: [
                { count: 2, name: "A" },
                { count: 1, name: "B" },
            ],
        };
        expect(
            seatNamedDeck(deck, "freeform", (n) =>
                n === "A" ? { id: "a", name: "A" } : null
            )
        ).toEqual({ unresolved: ["B"] });
        const seated = seatNamedDeck(deck, "freeform", (n) => ({
            id: n.toLowerCase(),
            name: n,
        }));
        expect(
            "deck" in seated && seated.deck.cards.map((c) => c.cardId)
        ).toEqual(["a", "a", "b"]);
    });

    it("pairs decks only within a pool, deterministically", () => {
        const d = (id: string, pool: string): SeatedDeck => ({
            id,
            name: id,
            pool,
            format: "freeform",
            plan: "aggro",
            cards: [],
        });
        const decks = [d("a", "p"), d("b", "p"), d("c", "q"), d("e", "q")];
        const games = planGames(decks, { games: 6, seed: 3, iterations: 400 });
        expect(games).toHaveLength(6);
        for (const g of games) {
            expect(g.deckA.pool).toBe(g.deckB.pool);
            expect(g.deckA.id).not.toBe(g.deckB.id);
        }
        expect(
            planGames(decks, { games: 6, seed: 3, iterations: 400 })
        ).toEqual(games);
    });
});

describe("the owner sample (issue #11779)", () => {
    it("carries a block per position the review page reads back", () => {
        const rows = [0, 1, 2].map((i) => {
            const r = row(gameOn("playbook", i * 30), "land-drop", "aggro", i);
            return {
                ...r,
                decisionClass: "land-drop",
                judged: {
                    position: r.position,
                    answer: {
                        model: "m",
                        effort: "high",
                        promptVersion: "judge-2",
                        textsRead: [
                            { name: "guidelines/land-drop", sha256: "x" },
                        ],
                        reasoning: "Play the land.",
                        factors: ["mana"],
                        verdictIndexes: [1],
                    },
                    move: "play Forest",
                },
            };
        });
        const file = parseReviewFile(ownerSample(rows, 2, 7));
        expect(file.positions).toHaveLength(2);
        const [first] = file.positions;
        expect(first.decisionClass).toBe("land-drop");
        expect(first.seat).toBe("me");
        expect(first.candidates.map((c) => c.label)).toEqual([
            "pass",
            "play Forest",
        ]);
        expect(first.model).toMatchObject({
            verdictIndexes: [1],
            textsRead: ["guidelines/land-drop"],
        });
    });
});

describe("every deck covered (issue #11346)", () => {
    const d = (id: string, pool: string): SeatedDeck => ({
        id,
        name: id,
        pool,
        format: "freeform",
        plan: "aggro",
        cards: [],
    });

    it("draws a plan's positions with the decks taking turns", () => {
        const rows = [
            ...[0, 1, 2, 3, 4].map((i) =>
                row(gameOn("playbook", i * 40), "pass", "aggro", i, "big")
            ),
            row(gameOn("playbook", 900), "pass", "aggro", 0, "small"),
        ];
        expect(
            byDeckInTurn(rows)
                .map((r) => r.position.deck)
                .slice(0, 2)
                .sort()
        ).toEqual(["big", "small"]);
        const plan = selectPositions(rows, {
            total: 2,
            weights: { pass: 1 },
            perGameCap: 2,
            seed: 5,
        });
        expect(plan.selected.map((r) => r.position.deck).sort()).toEqual([
            "big",
            "small",
        ]);
    });

    it("counts decided games per deck from the game id", () => {
        expect(decksOfGameId("bvb:modern:a:b:7:100")).toEqual(["a", "b"]);
        expect(decksOfGameId("other")).toBeNull();
        expect(
            decidedByDeck([
                { gameId: "bvb:p:a:b:1:100", decided: true },
                { gameId: "bvb:p:a:c:2:100", decided: false },
                { gameId: "bvb:p:c:a:3:100", decided: true },
            ])
        ).toEqual(
            new Map([
                ["a", 2],
                ["b", 1],
                ["c", 1],
            ])
        );
    });

    it("tops up every short deck within its pool, never on the exam side", () => {
        const decks = [
            d("a", "p"),
            d("b", "p"),
            d("c", "p"),
            d("x", "q"),
            d("y", "q"),
        ];
        const decided = new Map([
            ["a", 3],
            ["b", 3],
            ["c", 0],
            ["x", 3],
            ["y", 2],
        ]);
        const options = {
            minDecided: 3,
            decidedRate: 1,
            seed: 9,
            iterations: 100,
            takenIds: new Set<string>(),
        };
        const games = planTopUp(decks, decided, options);
        const plays = (id: string) =>
            games.filter((g) => g.deckA.id === id || g.deckB.id === id).length;
        expect(plays("c")).toBe(3);
        expect(plays("y")).toBe(1);
        expect(games).toHaveLength(4);
        for (const g of games) {
            expect(g.deckA.pool).toBe(g.deckB.pool);
            expect(playbookSideOfGame(syntheticGameIdOf(g))).toBe("playbook");
        }
        expect(planTopUp(decks, decided, options)).toEqual(games);
        // A game id already written is never planned again.
        const again = planTopUp(decks, decided, {
            ...options,
            takenIds: new Set(games.map(syntheticGameIdOf)),
        });
        for (const g of again) {
            expect(games.map(syntheticGameIdOf)).not.toContain(
                syntheticGameIdOf(g)
            );
        }
    });

    it("plays two short decks against each other first", () => {
        const decks = [d("a", "p"), d("b", "p"), d("c", "p")];
        const games = planTopUp(decks, new Map([["c", 5]]), {
            minDecided: 2,
            decidedRate: 1,
            seed: 1,
            iterations: 100,
            takenIds: new Set(),
        });
        expect(games).toHaveLength(2);
        for (const g of games) {
            expect([g.deckA.id, g.deckB.id].sort()).toEqual(["a", "b"]);
        }
    });
});

describe("the owner's stratified sample (issue #11346)", () => {
    const sampled = (
        stratumClass: string,
        pick: number,
        bot: number,
        i: number
    ) => {
        const r = row(gameOn("playbook", i * 20), stratumClass, "aggro", i);
        r.position.botPickIndex = bot;
        r.position.candidates = [
            { key: "p", description: "pass" },
            { key: "a", description: "activate Prodigal Sorcerer" },
        ];
        return { ...r, judged: { answer: { verdictIndexes: [pick] } } };
    };
    const range = (from: number, to: number) =>
        Array.from({ length: to - from }, (_, k) => from + k);
    const count = (
        picked: ReturnType<typeof stratifiedOwnerSample>,
        label: string
    ) => picked.filter((p) => p.stratum === label).length;

    it("is mostly disagreements, half from the commonest shape, with a handful of agreements", () => {
        const rows = [
            ...range(0, 70).map((i) => sampled("activate", 0, 1, i)),
            ...range(70, 85).map((i) => sampled("cast", 1, 0, i)),
            ...range(85, 100).map((i) => sampled("land-drop", 1, 0, i)),
            ...range(100, 1000).map((i) => sampled("pass", 0, 0, i)),
        ];
        const picked = stratifiedOwnerSample(rows, 30, 3);
        expect(picked).toHaveLength(30);
        const agreements = count(picked, "agreement with the Bot");
        expect(agreements).toBeGreaterThanOrEqual(3);
        expect(agreements).toBeLessThanOrEqual(5);
        expect(count(picked, "disagreement activate → pass")).toBe(13);
        // The other shapes are dealt in turn: neither fills the share alone.
        const others = picked.filter((p) => p.stratum === "other disagreement");
        expect(others).toHaveLength(13 - (agreements - 4));
        const casts = others.filter(
            (p) => p.row.position.stratumClass === "cast"
        ).length;
        expect(Math.abs(casts - (others.length - casts))).toBeLessThanOrEqual(
            1
        );
        expect(stratifiedOwnerSample(rows, 30, 3)).toEqual(picked);
    });

    it("never tops up missing disagreements with agreements", () => {
        const rows = [
            ...range(0, 6).map((i) => sampled("activate", 0, 1, i)),
            ...range(6, 10).map((i) => sampled("cast", 1, 0, i)),
            ...range(10, 500).map((i) => sampled("pass", 0, 0, i)),
        ];
        const picked = stratifiedOwnerSample(rows, 30, 3);
        expect(
            picked.filter((p) => p.stratum !== "agreement with the Bot")
        ).toHaveLength(10);
        expect(count(picked, "agreement with the Bot")).toBeLessThanOrEqual(5);
    });

    it("takes the commonest shape's surplus when the other shapes run short", () => {
        const rows = [
            ...range(0, 40).map((i) => sampled("activate", 0, 1, i)),
            ...range(40, 42).map((i) => sampled("cast", 1, 0, i)),
            ...range(42, 60).map((i) => sampled("pass", 0, 0, i)),
        ];
        const picked = stratifiedOwnerSample(rows, 30, 3);
        expect(count(picked, "other disagreement")).toBe(2);
        expect(count(picked, "disagreement activate → pass")).toBe(24);
    });
});

describe("flags (issue #11346)", () => {
    it("needs a command and a run directory", () => {
        expect(() => parsePlaybookSyntheticArgs([])).toThrow(/unknown command/);
        expect(() => parsePlaybookSyntheticArgs(["plan"])).toThrow(/--run/);
        expect(
            parsePlaybookSyntheticArgs(["plan", "--run", "/x", "--total", "50"])
        ).toMatchObject({
            command: "plan",
            run: "/x",
            total: 50,
        });
    });
});

describe("a hole round (ADR 0187 Amendment IV, issue #12086)", () => {
    /** A position whose candidates are of `kinds`, by move key. */
    const at = (i: number, kinds: string[], pick = 0, bot = 0) => {
        const r = row(gameOn("playbook", i * 20), "pass", "aggro", i);
        r.position.candidates = kinds.map((kind, k) => ({
            key: JSON.stringify({ kind, n: k }),
            description: `${kind} ${k}`,
        }));
        r.position.botPickIndex = bot;
        return { ...r, judged: { answer: { verdictIndexes: [pick] } } };
    };

    it("counts a position under the first aimed kind one of its candidates is of", () => {
        const kinds = ["may-pay", "declare-blockers"];
        expect(
            holeKindOfPosition(
                at(0, ["declare-blockers", "declare-blockers"]).position,
                kinds
            )
        ).toBe("declare-blockers");
        expect(
            holeKindOfPosition(at(1, ["pass", "cast-spell"]).position, kinds)
        ).toBeNull();
    });

    it("strata are the kinds, each weighing the same, whatever the position's class", () => {
        const kinds = ["may-pay", "declare-blockers"];
        const rows = [
            ...Array.from({ length: 10 }, (_, i) =>
                at(i, ["may-pay", "may-pay"])
            ),
            ...Array.from({ length: 10 }, (_, i) =>
                at(100 + i, ["declare-blockers", "declare-blockers"])
            ),
            ...Array.from({ length: 10 }, (_, i) =>
                at(200 + i, ["pass", "cast-spell"])
            ),
        ];
        const plan = selectPositions(rows, {
            total: 8,
            weights: holeKindWeights(kinds),
            perGameCap: 1,
            seed: 1,
            stratumOf: (p) => holeKindOfPosition(p, kinds),
        });
        expect(plan.byClass).toEqual({
            "declare-blockers": { aggro: 4 },
            "may-pay": { aggro: 4 },
        });
        expect(
            plan.selected.every(
                (r) => holeKindOfPosition(r.position, kinds) !== null
            )
        ).toBe(true);
    });

    it("the owner's sample reads every kind the round aimed at", () => {
        const kinds = ["may-pay", "declare-blockers", "number-choice"];
        const rows = [
            // Many disagreements at one kind: a whole-batch sample would
            // spend half its slots there.
            ...Array.from({ length: 40 }, (_, i) =>
                at(i, ["may-pay", "may-pay"], 1, 0)
            ),
            ...Array.from({ length: 5 }, (_, i) =>
                at(100 + i, ["declare-blockers", "declare-blockers"], 1, 0)
            ),
            at(200, ["number-choice", "number-choice"], 0, 0),
        ];
        const picked = holeOwnerSample(rows, kinds, 12, 3);
        const perKind = (k: string) =>
            picked.filter((p) => p.stratum.startsWith(`${k}: `)).length;
        expect(perKind("may-pay")).toBe(4);
        expect(perKind("declare-blockers")).toBe(4);
        expect(perKind("number-choice")).toBe(1);
        expect(holeOwnerSample(rows, kinds, 12, 3)).toEqual(picked);
    });

    it("--kind names the move kinds, comma-separated or repeated", () => {
        expect(
            parsePlaybookSyntheticArgs([
                "plan",
                "--run",
                "/x",
                "--kind",
                "may-pay,declare-blockers",
                "--kind",
                "may-pay",
            ]).kinds
        ).toEqual(["may-pay", "declare-blockers"]);
        expect(
            parsePlaybookSyntheticArgs(["plan", "--run", "/x"]).kinds
        ).toEqual([]);
        expect(() =>
            parsePlaybookSyntheticArgs([
                "plan",
                "--run",
                "/x",
                "--kind",
                "Pass!",
            ])
        ).toThrow(/not a move kind/);
    });
});

describe("a vertical round (issue #12192)", () => {
    const d = (id: string, pool: string): SeatedDeck => ({
        id,
        name: id,
        pool,
        format: "freeform",
        plan: "ramp",
        cards: [],
    });
    const decks = [
        d("amulet", "modern"),
        d("zoo", "modern"),
        d("prowess", "modern"),
        d("other", "cube"),
    ];

    it("seats the focus deck in every game, against its whole pool and the mirror, never another pool", () => {
        const games = planFocusedGames(decks[0], decks, {
            games: 6,
            seed: 5,
            iterations: 100,
        });
        expect(games).toHaveLength(6);
        const opponents = games.map((g) =>
            g.deckA.id === "amulet" ? g.deckB.id : g.deckA.id
        );
        for (const g of games) {
            expect([g.deckA.id, g.deckB.id]).toContain("amulet");
            expect(g.pool).toBe("modern");
        }
        // Two passes over the field: every opponent, the mirror included,
        // twice; the cube deck never.
        expect([...opponents].sort()).toEqual([
            "amulet",
            "amulet",
            "prowess",
            "prowess",
            "zoo",
            "zoo",
        ]);
        expect(new Set(games.map((g) => g.seed)).size).toBe(6);
    });

    it("plans more games as an extension of fewer, so a larger run resumes the smaller", () => {
        const few = planFocusedGames(decks[0], decks, {
            games: 4,
            seed: 5,
            iterations: 100,
        });
        const more = planFocusedGames(decks[0], decks, {
            games: 10,
            seed: 5,
            iterations: 100,
        });
        expect(more.slice(0, 4)).toEqual(few);
    });

    it("parses --focus and --target-positions, and refuses the combinations that mean another round", () => {
        expect(
            parsePlaybookSyntheticArgs([
                "sample",
                "--run",
                "/x",
                "--focus",
                "amulet",
                "--target-positions",
                "400",
            ])
        ).toMatchObject({ focus: "amulet", targetPositions: 400 });
        expect(() =>
            parsePlaybookSyntheticArgs([
                "plan",
                "--run",
                "/x",
                "--focus",
                "amulet",
            ])
        ).toThrow(/needs --primer/);
        expect(() =>
            parsePlaybookSyntheticArgs([
                "plan",
                "--run",
                "/x",
                "--focus",
                "amulet",
                "--deck",
                "amulet",
                "--primer",
                "p.md",
            ])
        ).toThrow(/two rounds/);
        expect(() =>
            parsePlaybookSyntheticArgs([
                "sample",
                "--run",
                "/x",
                "--focus",
                "amulet",
                "--top-up",
                "5",
            ])
        ).toThrow(/--top-up/);
        // A kind round tops up the decks that asked the kind: not a vertical
        // round's games. A vertical PLAN may still aim at kinds.
        expect(() =>
            parsePlaybookSyntheticArgs([
                "sample",
                "--run",
                "/x",
                "--focus",
                "amulet",
                "--kind",
                "name-card",
            ])
        ).toThrow(/--focus and --kind/);
        expect(
            parsePlaybookSyntheticArgs([
                "plan",
                "--run",
                "/x",
                "--focus",
                "amulet",
                "--primer",
                "p.md",
                "--kind",
                "name-card",
            ])
        ).toMatchObject({ focus: "amulet", kinds: ["name-card"] });
        expect(() =>
            parsePlaybookSyntheticArgs([
                "sample",
                "--run",
                "/x",
                "--target-positions",
                "400",
            ])
        ).toThrow(/--focus/);
        expect(() =>
            parsePlaybookSyntheticArgs([
                "judge",
                "--run",
                "/x",
                "--focus",
                "amulet",
            ])
        ).toThrow(/sample and plan only/);
        expect(() =>
            parsePlaybookSyntheticArgs([
                "plan",
                "--run",
                "/x",
                "--focus",
                "amulet",
                "--primer",
                "p.md",
                "--target-positions",
                "4",
            ])
        ).toThrow(/sample only/);
    });
});

describe("supply per move kind (issue #12173)", () => {
    const d = (id: string, pool = "p"): SeatedDeck => ({
        id,
        name: id,
        pool,
        format: "freeform",
        plan: "aggro",
        cards: [],
    });
    const games = [
        {
            gameId: "bvb:p:a:b:1:100",
            decided: true,
            byKind: {
                "submit-target": {
                    decisions: 3,
                    positions: 0,
                    skipped: { "stack-not-lowerable": 3 },
                    blockers: { triggerEvent: 3 },
                },
                pass: { decisions: 5, positions: 4, skipped: { "no-move": 1 } },
            },
        },
        {
            gameId: "bvb:p:c:a:2:100",
            decided: false,
            byKind: {
                pass: { decisions: 2, positions: 2, skipped: {} },
                "name-card": { decisions: 1, positions: 1, skipped: {} },
            },
        },
        // Written before the census, or killed at the time limit.
        { gameId: "bvb:p:b:c:3:100", decided: false },
    ];

    it("sums decisions and refusals per kind, keeping only decided games' positions", () => {
        const census = kindCensus(games);
        expect(census.get("pass")).toEqual({
            games: 2,
            decisions: 7,
            positions: 4,
            skipped: { "no-move": 1 },
            blockers: {},
        });
        expect(census.get("submit-target")).toMatchObject({
            decisions: 3,
            positions: 0,
            skipped: { "stack-not-lowerable": 3 },
            blockers: { triggerEvent: 3 },
        });
        // The name-card position came from an undecided game: not supply.
        expect(census.get("name-card")?.positions).toBe(0);
    });

    it("prints the aimed kinds first, a kind no game asked included", () => {
        const lines = formatKindCensus(games, [
            "replacement-order",
            "submit-target",
        ]);
        expect(lines[0]).toMatch(/over 2 games \(1 written without a census\)/);
        expect(lines[2]).toMatch(/^ {2}replacement-order .* no game asked it$/);
        expect(lines[3]).toMatch(
            /^ {2}submit-target .*stack-not-lowerable 3 \[stack blocked by: triggerEvent 3\]$/
        );
        expect(lines.slice(4).map((l) => l.trim().split(/\s+/)[0])).toEqual([
            "name-card",
            "pass",
        ]);
    });

    it("names the decks of every game that asked a kind, decided or not", () => {
        expect([...decksAskingKind(games, "name-card")].sort()).toEqual([
            "a",
            "c",
        ]);
        expect(decksAskingKind(games, "replacement-order").size).toBe(0);
    });

    it("plays the asking decks against each other first, on the Playbook side", () => {
        const decks = [d("a"), d("b"), d("c"), d("x", "q"), d("y", "q")];
        const options = {
            perDeck: 2,
            seed: 3,
            iterations: 100,
            takenIds: new Set<string>(),
        };
        const planned = planKindTopUp(decks, new Set(["a", "c"]), options);
        expect(planned).toHaveLength(2);
        for (const g of planned) {
            expect([g.deckA.id, g.deckB.id].sort()).toEqual(["a", "c"]);
            expect(playbookSideOfGame(syntheticGameIdOf(g))).toBe("playbook");
        }
        expect(planKindTopUp(decks, new Set(["a", "c"]), options)).toEqual(
            planned
        );
        expect(planKindTopUp(decks, new Set(), options)).toEqual([]);
    });

    it("reads --kind, --kind-supply and --kind-games on sample", () => {
        expect(
            parsePlaybookSyntheticArgs([
                "sample",
                "--run",
                "/x",
                "--kind",
                "name-card,replacement-order",
                "--kind-supply",
                "30",
            ])
        ).toMatchObject({
            kinds: ["name-card", "replacement-order"],
            kindSupply: 30,
            kindGames: 4,
        });
    });
});

describe("formatUndecidedCensus (issue #13552)", () => {
    const game = (reason: string, decided = false, error?: string) => ({
        gameId: "g",
        side: reason === "exam-side" ? "exam" : "playbook",
        decided,
        reason,
        ...(error === undefined ? {} : { error }),
    });

    it("counts every undecided played game by reason, and each error by its message", () => {
        const lines = formatUndecidedCensus([
            game("life", true),
            game("exam-side"),
            game("timeout"),
            game("timeout"),
            game("search-error", false, "boom"),
            game("search-error", false, "boom"),
            game("search-error", false, "other"),
            game("resolution-error", false, "no headless answer"),
            game("search-error"),
        ]);
        expect(lines).toEqual([
            "undecided: 7 of 8 played games (87.5%)",
            "  search-error 4: boom 2, (no message) 1, other 1",
            "  timeout 2",
            "  resolution-error 1: no headless answer 1",
        ]);
    });

    it("says none when every played game was decided", () => {
        expect(formatUndecidedCensus([game("life", true)])).toEqual([
            "undecided: 0 of 1 played games (0.0%)",
        ]);
    });
});

describe("psCpuTimeMs (issue #13552)", () => {
    it("reads `ps -o time=` on macOS (minutes past sixty) and on Linux (hours, days)", () => {
        expect(psCpuTimeMs("  28:29.46\n")).toBe(1_709_460);
        expect(psCpuTimeMs("75:00.00")).toBe(4_500_000);
        expect(psCpuTimeMs("01:02:03")).toBe(3_723_000);
        expect(psCpuTimeMs("1-00:00:01")).toBe(86_401_000);
    });

    it("is null when the process is gone or the text is not a time", () => {
        expect(psCpuTimeMs("")).toBeNull();
        expect(psCpuTimeMs("TIME")).toBeNull();
    });
});
