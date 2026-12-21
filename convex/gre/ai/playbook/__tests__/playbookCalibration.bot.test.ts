// The Playbook's pull follows its confidence (ADR 0187 Amendment III, issue
// #12048): the confidence the contract's answer carries, the curve fitted on
// the store alone with each entry's whole game left out, and the pull read
// above chance for the number of root candidates.

import { describe, expect, it } from "vitest";
import {
    calibratedProposalOfAnswer,
    fitPlaybookCalibration,
    fitPlaybookCurve,
    PLAYBOOK_CALIBRATION_SCHEMA,
    playbookCalibrationOfText,
    playbookFittedProbability,
    playbookIsGameQuestion,
    playbookLeaveOneOutSamples,
    playbookReliabilityBySource,
    playbookCurveOfStore,
    playbookPull,
    playbookStoreDigest,
    type PlaybookCalibration,
    type PlaybookCalibrationSample,
} from "../calibration";
import {
    PLAYBOOK_CONTRACT_VERSION,
    playbookReferenceAnswer,
    playbookRequestOf,
    playbookSupportConfidence,
} from "../contract";
import {
    PLAYBOOK_ENTRY_SCHEMA,
    type NamedVector,
    type PlaybookEntry,
} from "../types";

/** A curve whose probability is `σ(intercept)` at confidence 1 among one
 *  candidate, so a test reads the pull off a probability it chose. */
function curve(over: Partial<PlaybookCalibration>): PlaybookCalibration {
    return {
        schema: PLAYBOOK_CALIBRATION_SCHEMA,
        contract: PLAYBOOK_CONTRACT_VERSION,
        k: 5,
        intercept: 0,
        slope: 1,
        candidatesSlope: 0,
        counts: { entries: 0, units: 0, questions: 0, answered: 0, right: 0 },
        catalogueVersions: [],
        entriesSha256: playbookStoreDigest([]),
        ...over,
    };
}

/** The intercept that puts the probability at `p` for confidence 1. */
const logit = (p: number) => Math.log(p / (1 - p));

describe("the pull is read above chance (owner ruling, 2026-12-08)", () => {
    it("at 2 candidates: zero at or below a coin, the room above it otherwise", () => {
        const at = (p: number) =>
            playbookPull(curve({ intercept: logit(p) }), 1, 2);
        expect(at(0.4)).toBe(0);
        expect(at(0.5)).toBe(0);
        expect(at(0.75)).toBeCloseTo(0.5, 12);
    });

    it("at 10 candidates: the same 40% is four times chance and pulls", () => {
        const c = curve({ intercept: logit(0.4) });
        expect(playbookFittedProbability(c, 1, 10)).toBeCloseTo(0.4, 12);
        expect(playbookPull(c, 1, 10)).toBeCloseTo((0.4 - 0.1) / 0.9, 12);
        expect(playbookPull(curve({ intercept: logit(0.099) }), 1, 10)).toBe(0);
        expect(playbookPull(curve({ intercept: logit(0.05) }), 1, 10)).toBe(0);
    });

    it("far from every entry the pull falls to about zero", () => {
        const c = curve({ intercept: logit(0.99), slope: 0.5 });
        expect(playbookPull(c, 1, 10)).toBeGreaterThan(0.9);
        expect(playbookPull(c, 1e-6, 10)).toBeLessThan(0.01);
        expect(playbookPull(c, 0, 10)).toBe(0);
    });

    it("pulls nothing with no curve, one candidate, or a curve that does not rise", () => {
        expect(playbookPull(undefined, 1, 10)).toBe(0);
        expect(playbookPull(curve({ intercept: 10 }), 1, 1)).toBe(0);
        expect(playbookPull(curve({ intercept: 10, slope: 0 }), 1, 10)).toBe(0);
        expect(playbookPull(curve({ intercept: 10, slope: -1 }), 1, 10)).toBe(
            0
        );
    });
});

/** An entry with only what the reference answer reads: its game, its
 *  position, its candidates' after-states and its right move. */
function entry(
    id: string,
    gameId: string | null,
    position: NamedVector,
    candidates: NamedVector[],
    right: number
): PlaybookEntry {
    return {
        schema: PLAYBOOK_ENTRY_SCHEMA,
        id: `pb1-${id}`,
        verdictId: `v1-${id}`,
        position: {} as PlaybookEntry["position"],
        candidates: candidates.map((_, i) => ({
            key: JSON.stringify({ kind: "cast-spell", i }),
            description: `c${i}`,
        })) as PlaybookEntry["candidates"],
        rightIndexes: [right],
        decisionClass: "cast",
        source: { id: "owner", kind: "owner" },
        game: gameId === null ? null : { gameId },
        catalogueVersion: "test",
        vectors: { position, candidates },
    };
}

/** Every candidate here is a cast: the kinds gate (issue #12049) passes. */
const CASTS = ["cast-spell", "cast-spell"];

/** Two candidates from position `[x, n]`: one raises `a`, one raises `b`. */
function twoWay(n: number): { position: NamedVector; after: NamedVector[] } {
    return {
        position: [["x", n]],
        after: [
            [
                ["a", 1],
                ["x", n],
            ],
            [
                ["b", 1],
                ["x", n],
            ],
        ],
    };
}

describe("the contract's confidence (point 5)", () => {
    it("is each supporter's vote times its direction match, nearest first", () => {
        const near = twoWay(10);
        const far = twoWay(13);
        const entries = [
            entry("near", "g1", near.position, near.after, 0),
            entry("far", "g2", far.position, far.after, 0),
        ];
        const answer = playbookReferenceAnswer(
            playbookRequestOf(near.position, near.after, 5, CASTS),
            entries
        );
        expect(answer.proposal).toBe(0);
        // Distances 0 and 3, both moves the same direction (match 1).
        expect(answer.confidence).toBe(1 / (1 + 0) + 1 / (1 + 3));
        expect(answer.confidence).toBe(
            playbookSupportConfidence(answer.candidates[0].support)
        );
    });

    it("is null with no proposal", () => {
        const q = twoWay(1);
        const answer = playbookReferenceAnswer(
            playbookRequestOf(q.position, q.after, 5, CASTS),
            []
        );
        expect(answer.proposal).toBeNull();
        expect(answer.confidence).toBeNull();
        expect(calibratedProposalOfAnswer(answer)).toBeNull();
    });

    it("gives the proposal its curve's pull, and none with no curve", () => {
        const q = twoWay(4);
        const store = [entry("e", "g", q.position, q.after, 1)];
        const request = playbookRequestOf(q.position, q.after, 5, CASTS);
        const c = playbookCurveOfStore(
            curve({
                intercept: logit(0.75),
                catalogueVersions: ["test"],
                entriesSha256: playbookStoreDigest(store),
            }),
            store
        );
        expect(
            calibratedProposalOfAnswer(playbookReferenceAnswer(request, store))
                ?.pull
        ).toBe(0);
        const proposal = calibratedProposalOfAnswer(
            playbookReferenceAnswer(request, store, c)
        );
        expect(proposal?.index).toBe(1);
        expect(proposal?.candidateCount).toBe(2);
        expect(proposal?.pull).toBeCloseTo(0.5, 12);
    });
});

describe("the curve is fitted on the store alone, each game left out whole", () => {
    it("an entry is never answered by another decision of its own game", () => {
        // Two near-copies of one game, right on candidate 0; a far entry of
        // another game, right on candidate 1. Left out by entry, each copy
        // would answer the other at distance 1; left out by game, only the
        // far entry is left to answer.
        const a = twoWay(10);
        const b = twoWay(11);
        const far = twoWay(40);
        const entries = [
            entry("copy-1", "g1", a.position, a.after, 0),
            entry("copy-2", "g1", b.position, b.after, 0),
            entry("far", "g2", far.position, far.after, 1),
        ];
        const samples = playbookLeaveOneOutSamples(entries, 5);
        const copy = samples.find((s) => s.entryId === "pb1-copy-1");
        expect(copy?.nearestDistance).toBe(30);
        expect(copy?.right).toBe(false);
    });

    it("an entry no game names is left out alone", () => {
        const a = twoWay(10);
        const b = twoWay(11);
        const samples = playbookLeaveOneOutSamples(
            [
                entry("quiz-1", null, a.position, a.after, 0),
                entry("quiz-2", null, b.position, b.after, 0),
            ],
            5
        );
        expect(samples.map((s) => [s.nearestDistance, s.right])).toEqual([
            [1, true],
            [1, true],
        ]);
    });

    it("the fit finds a rising curve where nearer support is right more often", () => {
        // Deterministic samples: at confidence c the share right is c / (1 + c).
        const samples: PlaybookCalibrationSample[] = [];
        for (const c of [0.01, 0.03, 0.1, 0.3, 1, 3]) {
            for (let i = 0; i < 100; i++) {
                samples.push({
                    entryId: `${c}-${i}`,
                    confidence: c,
                    candidates: 4,
                    right: i < Math.round((100 * c) / (1 + c)),
                    nearestDistance: 1 / c,
                    askedSource: "owner",
                    supporterSource: "owner",
                });
            }
        }
        const fit = fitPlaybookCurve(samples);
        expect(fit.slope).toBeGreaterThan(0.8);
        const p = (c: number) => playbookFittedProbability(curve(fit), c, 4);
        expect(p(0.01)).toBeLessThan(0.05);
        expect(p(3)).toBeGreaterThan(0.65);
    });

    it("counts what it read, and reads back from its own text", () => {
        const a = twoWay(10);
        const b = twoWay(30);
        const { calibration } = fitPlaybookCalibration(
            [
                entry("a", "g1", a.position, a.after, 0),
                entry("b", "g2", b.position, b.after, 0),
            ],
            5
        );
        expect(calibration.counts).toEqual({
            entries: 2,
            units: 2,
            questions: 2,
            answered: 2,
            right: 2,
        });
        expect(
            playbookCalibrationOfText(JSON.stringify(calibration), "c.json")
        ).toEqual(calibration);
        expect(() =>
            playbookCalibrationOfText(
                JSON.stringify({ ...calibration, contract: 2 }),
                "c.json"
            )
        ).toThrow(/contract 2/);
    });
});

/** `e` as the must tier writes it: the `must` position `label`, or its
 *  `variant`. */
function must(
    e: PlaybookEntry,
    label: string,
    variant?: string
): PlaybookEntry {
    return {
        ...e,
        verdictId:
            variant === undefined
                ? `registry:${label}`
                : `registry:${label} ~variant:${variant}`,
        source: { id: "blade-must", kind: "must-tier" },
        game: null,
    };
}

describe("one vote per unit (contract 6, ADR 0187 Amendment V, issue #12172)", () => {
    it("a must position and its variants are one neighbour, by their nearest entry", () => {
        // A `must` position and three variants at distances 1–4, right on
        // candidate 0; two other judgements at 5 and 6, right on candidate
        // 1. Read by entry at k = 5, the one position votes four times and
        // candidate 0 wins (1/2 + 1/3 + 1/4 + 1/5 against 1/6); read by
        // unit it votes once, by its nearest writing, and the sixth entry
        // is read too.
        const at = (n: number) => twoWay(n);
        const q = at(10);
        const store = [
            must(entry("m", null, at(11).position, at(11).after, 0), "p"),
            must(
                entry("m-l", null, at(12).position, at(12).after, 0),
                "p",
                "life"
            ),
            must(
                entry("m-h", null, at(13).position, at(13).after, 0),
                "p",
                "hand"
            ),
            must(
                entry("m-d", null, at(14).position, at(14).after, 0),
                "p",
                "land"
            ),
            entry("o1", null, at(15).position, at(15).after, 1),
            entry("o2", null, at(16).position, at(16).after, 1),
            entry("o3", null, at(17).position, at(17).after, 1),
        ];
        const answer = playbookReferenceAnswer(
            playbookRequestOf(q.position, q.after, 5, CASTS),
            store
        );
        expect(answer.candidates[0].support.map((s) => s.entryId)).toEqual([
            "pb1-m",
        ]);
        expect(answer.candidates[1].support.map((s) => s.entryId)).toEqual([
            "pb1-o1",
            "pb1-o2",
            "pb1-o3",
        ]);
        // 1/2 against 1/6 + 1/7 + 1/8: the near judgement still wins, once.
        expect(answer.proposal).toBe(0);
        expect(answer.confidence).toBe(1 / 2);
    });

    it("two decisions of one game are one neighbour", () => {
        const q = twoWay(10);
        const a = twoWay(11);
        const b = twoWay(12);
        const c = twoWay(20);
        const answer = playbookReferenceAnswer(
            playbookRequestOf(q.position, q.after, 2, CASTS),
            [
                entry("g-1", "g", a.position, a.after, 0),
                entry("g-2", "g", b.position, b.after, 0),
                entry("far", "h", c.position, c.after, 1),
            ]
        );
        // At k = 2 by entry the far game is cut; by unit it is read.
        expect(
            answer.candidates.map((x) => x.support.map((s) => s.entryId))
        ).toEqual([["pb1-g-1"], ["pb1-far"]]);
    });
});

describe("the curve is fitted on game questions (ADR 0187 Amendment V, issue #12172)", () => {
    const a = twoWay(10);
    const b = twoWay(30);
    const m = twoWay(11);
    const store = [
        entry("a", "g1", a.position, a.after, 0),
        entry("b", "g2", b.position, b.after, 0),
        must(entry("m", null, m.position, m.after, 1), "p"),
        must(entry("m-l", null, m.position, m.after, 1), "p", "life"),
    ];

    it("a Parallel Scenario answers and is never asked (issue #13803)", () => {
        expect(
            playbookIsGameQuestion({
                source: { id: "parallel:m:e:p", kind: "parallel" },
            })
        ).toBe(false);
    });

    it("a must-tier entry answers and is never asked", () => {
        expect(store.map(playbookIsGameQuestion)).toEqual([
            true,
            true,
            false,
            false,
        ]);
        const { calibration, samples } = fitPlaybookCalibration(store, 5);
        expect(samples.map((s) => s.entryId)).toEqual(["pb1-a", "pb1-b"]);
        // `a` is answered by the must position one away, which says the
        // opposite: the must tier is in the store the questions are asked
        // against.
        expect(samples[0]).toMatchObject({
            nearestDistance: 1,
            right: false,
            askedSource: "owner",
            supporterSource: "must-tier",
        });
        expect(calibration.counts).toEqual({
            entries: 4,
            units: 3,
            questions: 2,
            answered: 2,
            right: 0,
        });
    });

    it("reads the questions by the source asked and by the supporter's", () => {
        const samples = playbookLeaveOneOutSamples(
            store,
            5,
            playbookIsGameQuestion
        );
        expect(
            playbookReliabilityBySource(samples, "asked", 2).map((r) => [
                r.source,
                r.proposals,
                r.right,
                r.bands.map((x) => x.proposals),
            ])
        ).toEqual([["owner", 2, 0, [1, 1]]]);
        expect(
            playbookReliabilityBySource(samples, "supporter", 2).map((r) => [
                r.source,
                r.proposals,
            ])
        ).toEqual([["must-tier", 2]]);
    });
});

describe("the curve belongs to the store it was fitted on (issue #12062)", () => {
    const q = twoWay(4);
    const store = [
        entry("e1", "g1", q.position, q.after, 1),
        entry("e2", "g2", q.position, q.after, 1),
    ];
    const fitted = (over: Partial<PlaybookCalibration> = {}) =>
        curve({
            intercept: logit(0.75),
            catalogueVersions: ["test"],
            entriesSha256: playbookStoreDigest(store),
            ...over,
        });

    it("is handed out over exactly its store, whatever the entries' order", () => {
        expect(playbookCurveOfStore(fitted(), store.slice().reverse())).toEqual(
            {
                k: 5,
                intercept: logit(0.75),
                slope: 1,
                candidatesSlope: 0,
            }
        );
    });

    it("is not handed out over another store, or another catalogue", () => {
        expect(playbookCurveOfStore(fitted(), store.slice(0, 1))).toBeNull();
        expect(
            playbookCurveOfStore(fitted(), [
                ...store,
                entry("e3", "g3", q.position, q.after, 0),
            ])
        ).toBeNull();
        expect(
            playbookCurveOfStore(
                fitted({ catalogueVersions: ["other"] }),
                store
            )
        ).toBeNull();
        expect(playbookCurveOfStore(undefined, store)).toBeNull();
    });

    it("an answer carries it only at the k it was fitted at; else no pull", () => {
        const held = playbookCurveOfStore(fitted(), store);
        const at5 = playbookReferenceAnswer(
            playbookRequestOf(q.position, q.after, 5, CASTS),
            store,
            held
        );
        expect(at5.curve).toEqual(held);
        expect(calibratedProposalOfAnswer(at5)?.pull).toBeGreaterThan(0);
        const at2 = playbookReferenceAnswer(
            playbookRequestOf(q.position, q.after, 2, CASTS),
            store,
            held
        );
        expect(at2.curve).toBeNull();
        expect(calibratedProposalOfAnswer(at2)?.pull).toBe(0);
    });

    it("the export names its store: a fitted curve is handed out over it", () => {
        const { calibration } = fitPlaybookCalibration(store, 5);
        expect(calibration.entriesSha256).toBe(playbookStoreDigest(store));
        expect(playbookCurveOfStore(calibration, store)).not.toBeNull();
    });
});
