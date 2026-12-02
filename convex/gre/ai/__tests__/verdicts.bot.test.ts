// Verdicts, Eval Pairs and the report (issue #3400, PRD #3397, ADR 0124).
//
// Every assertion here runs through the REAL builder, the REAL enumerator and
// the REAL 1-ply probe on a REAL registry position — a hand-built state or a
// hand-written feature vector would be asserting this file's own arithmetic
// rather than the bridge's (PRD #3397 testing decisions).
import { beforeAll, describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../blade/registry";
import { seatPlayerId } from "../blade/matcher";
import { moveKey } from "../../search";
import {
    COLD_CORPUS_WALK_TIMEOUT_MS,
    committedVerdictCorpus,
    CORPUS_EXCLUDED,
} from "./committedVerdictCorpus.fixture";
import {
    DEFAULT_EVAL_WEIGHTS,
    FIT_BASE_EVAL_WEIGHTS,
    type EvalWeights,
} from "../evalWeights";
import {
    FITTABLE_WEIGHT_KEYS,
    basisDirectionKey,
    collectVerdictReport,
    createEvalPairsMemo,
    evalPairsOf,
    formatScoreComparison,
    formatVerdictReport,
    buildVerdictState,
    candidateMoves,
    improvesOnIncumbent,
    pasteInstruction,
    scoreBasis,
    scoreVerdictReport,
    verdictFromScenario,
    verdictsFromRegistry,
    withWeight,
    type RegistryVerdicts,
    type ReportScore,
    type Verdict,
    testPositionKeysOf,
} from "../verdicts";

const PASS_KEY = JSON.stringify({ kind: "pass" });

/** One memo for the file's whole-corpus walks: the registry is walked by
 *  three tests at `DEFAULT_EVAL_WEIGHTS` and the committed corpus at two
 *  vectors, and each verdict's position need only be rebuilt once and probed
 *  once per vector. Nothing here swaps a card definition, which the memo
 *  could not see. */
const CORPUS_MEMO = createEvalPairsMemo();

const STONE_RAIN_LABEL =
    "board-aware removal: casts Stone Rain on a land when there is nothing better to do";

/** `verdict` as it read before ADR 0148: no classification and no pair link
 *  (a declared half whose anchor is read unclassified would leave the fit,
 *  and the keep-mana-open halves are the timing pairs this reads for, issue
 *  #5108). Every registry
 *  entry is classified (issue #4797), and an unpaired conditional one is out
 *  of the fit — so a test about the fit's arithmetic, not about Minimal Pair
 *  standing, reads its registry positions this way. */
function unclassified(verdict: Verdict): Verdict {
    const out = { ...verdict };
    delete out.classification;
    delete out.pairOf;
    return out;
}

function stoneRainVerdict(): Verdict {
    const scenario = BLADE_SCENARIOS.find((s) => s.label === STONE_RAIN_LABEL);
    expect(
        scenario,
        `registry entry "${STONE_RAIN_LABEL}" is gone`
    ).toBeDefined();
    const out = verdictFromScenario(scenario!);
    expect("verdict" in out ? "" : out.gap.detail).toBe("");
    return (out as { verdict: Verdict }).verdict;
}

describe("verdictsFromRegistry (issue #3400)", () => {
    const { verdicts, gaps } = verdictsFromRegistry();

    it("yields one `right` verdict per positive `moves` entry", () => {
        const movesEntries = BLADE_SCENARIOS.filter(
            (s) => s.expect.moves !== undefined
        );
        const right = verdicts.filter((v) => v.answer.kind === "right");
        const unlowered = gaps.filter((g) =>
            movesEntries.some((s) => s.label === g.label)
        );
        // The guard PRD #3397 asks for: the count of registry verdicts equals
        // the count of `moves` entries. Stated as a partition rather than a
        // bare number so a failure names WHICH entries fell out and why — and
        // the only admissible ways out are `unconstraining`, a position whose
        // only legal line every decider already takes, and `forced` (issue
        // #9957), a window answered by one shared rule no weight moves.
        expect(
            unlowered
                .filter(
                    (g) =>
                        g.reason !== "unconstraining" && g.reason !== "forced"
                )
                .map((g) => `${g.reason}: ${g.label} — ${g.detail}`)
        ).toEqual([]);
        expect(right.length + unlowered.length).toBe(movesEntries.length);
        expect(right.length).toBeGreaterThan(60);
    });

    it("reports `predicate` entries by label instead of skipping them", () => {
        const predicateEntries = BLADE_SCENARIOS.filter(
            (s) => s.expect.predicate !== undefined
        );
        expect(predicateEntries.length).toBeGreaterThan(0);
        const reported = gaps.filter((g) => g.reason === "predicate");
        expect(reported.map((g) => g.label).sort()).toEqual(
            predicateEntries.map((s) => s.label).sort()
        );
        // Never a verdict — a closure names no candidate.
        for (const entry of predicateEntries) {
            expect(
                verdicts.some((v) => v.id === `registry:${entry.label}`)
            ).toBe(false);
        }
    });

    it("turns a `forbidden` entry into the weaker forbidden constraint", () => {
        const forbiddenEntries = BLADE_SCENARIOS.filter(
            (s) => s.expect.forbidden !== undefined
        );
        expect(forbiddenEntries.length).toBeGreaterThan(0);
        const forbidden = verdicts.filter((v) => v.answer.kind === "forbidden");
        expect(forbidden.length).toBeGreaterThan(0);
        for (const verdict of forbidden) {
            const answer = verdict.answer;
            expect(
                answer.kind === "forbidden" && answer.forbiddenIndexes.length
            ).toBeGreaterThan(0);
        }
    });

    it("is deterministic — no clock, no seed of its own", () => {
        const again = verdictsFromRegistry(BLADE_SCENARIOS.slice(0, 12));
        expect(again).toEqual(
            verdictsFromRegistry(BLADE_SCENARIOS.slice(0, 12))
        );
        expect(
            verdicts.every((v) => v.createdAt === verdicts[0].createdAt)
        ).toBe(true);
    });
});

describe("evalPairsOf through the real builder, enumerator and probe", () => {
    it("prices Stone Rain's cast against passing: the hand term leaves, the opponent's land loss arrives", () => {
        const verdict = stoneRainVerdict();
        const { pairs, error } = evalPairsOf(verdict);
        expect(error).toBeUndefined();

        // The entry's matcher accepts every Stone Rain cast, including the
        // three that point it at the Bot's OWN Mountains; the constraint is
        // over the BEST accepted candidate, so there is exactly one pair and
        // its right side is the cast that takes a Forest.
        expect(pairs).toHaveLength(1);
        const [pair] = pairs;
        expect(pair.right.description).toBe("cast Stone Rain → Forest");
        expect(pair.other.description).toBe("pass");

        // Loses the hand term: Stone Rain's latent worth leaves the hand.
        expect(pair.terms.hand).toBeLessThan(0);
        // Gains the opponent's land loss: one fewer permanent and one fewer
        // mana source across the table, both read from the self − opponent
        // breakdown.
        expect(pair.terms.permanents).toBeCloseTo(
            DEFAULT_EVAL_WEIGHTS.permanentWeight,
            6
        );
        expect(pair.terms.mana).toBeGreaterThan(0);

        // And the whole point of issue #3398's board-aware pricing: the latent
        // `boardRemoval` units the hand gives up are a FRACTION of a
        // representative victim, because a Forest is worth less than one.
        expect(pair.basis["latent.boardRemoval"]).toBeLessThan(0);
        expect(pair.basis["latent.boardRemoval"]).toBeGreaterThan(-1);
    });

    it("predicts the policy value at a DIFFERENT weight vector, to first order", () => {
        // The identity at the vector the basis was READ at holds by
        // construction (`residual` is defined as the leftover), so asserting
        // it proves nothing about the basis. What the Weight Fit actually
        // needs — and what this asserts — is that the decomposition still
        // predicts the policy value once the weights MOVE.
        const verdict = stoneRainVerdict();
        const moved = withWeight(
            DEFAULT_EVAL_WEIGHTS,
            "permanentWeight",
            DEFAULT_EVAL_WEIGHTS.permanentWeight * 1.5
        );
        const at0 = evalPairsOf(verdict).features;
        const at1 = evalPairsOf(verdict, moved).features;
        expect(at0.length).toBeGreaterThan(1);

        let moves = 0;
        for (let i = 0; i < at0.length; i++) {
            const predicted = scoreBasis(at0[i].basis, moved) + at0[i].residual;
            const actual = at1[i].policyValue;
            if (Math.abs(actual - at0[i].policyValue) > 1) moves++;
            // `permanentWeight` reaches the Stone Rain hand term twice over —
            // once as the board-presence weight and once inside
            // `latentBoardFor`'s victim ratio — so the decomposition is
            // first-order, not exact, and the error is the size of that
            // product. Measured at this 50% move: 0.03 margin points on ~54.
            expect(Math.abs(predicted - actual)).toBeLessThan(
                0.01 * Math.max(1, Math.abs(actual))
            );
        }
        // The bound is not vacuous: the weight move really did move the value
        // on at least one candidate.
        expect(moves).toBeGreaterThan(0);
    });

    it("refuses a verdict whose candidates the rebuilt position no longer offers", () => {
        const verdict = stoneRainVerdict();
        const stale: Verdict = {
            ...verdict,
            candidates: [
                verdict.candidates[0],
                {
                    key: '{"kind":"conceded"}',
                    description: "a move that is gone",
                },
            ],
            answer: { kind: "right", rightIndexes: [0] },
        };
        const out = evalPairsOf(stale);
        expect(out.pairs).toEqual([]);
        expect(out.error).toContain("no longer enumerated");
    });

    it("a memo hands back the cold build: a second weight vector over a cached position, and a hit (issue #11466)", () => {
        const verdict = stoneRainVerdict();
        const moved = withWeight(
            DEFAULT_EVAL_WEIGHTS,
            "permanentWeight",
            DEFAULT_EVAL_WEIGHTS.permanentWeight * 1.5
        );
        const memo = createEvalPairsMemo();
        const first = evalPairsOf(verdict, DEFAULT_EVAL_WEIGHTS, memo);
        expect(first.error).toBeUndefined();
        expect(first.pairs.length).toBeGreaterThan(0);

        // The second vector reuses the cached position and moves, and probes
        // afresh: the same pairs as a cold build at that vector, and not the
        // first vector's (the weight move does move the features).
        const second = evalPairsOf(verdict, moved, memo);
        expect(memo.prepared.size).toBe(1);
        expect(memo.results.size).toBe(2);
        expect(second).toEqual(evalPairsOf(verdict, moved));
        expect(second.features).not.toEqual(first.features);

        // Two walks over it left the cached position as the builder made it.
        const [cached] = [...memo.prepared.values()];
        expect("state" in cached && cached.state).toEqual(
            buildVerdictState(verdict)
        );

        // A hit on a content-equal verdict object is the cold build bound to
        // THAT object, with pair objects of its own.
        const twin = stoneRainVerdict();
        const hit = evalPairsOf(twin, DEFAULT_EVAL_WEIGHTS, memo);
        expect(memo.results.size).toBe(2);
        expect(hit).toEqual(evalPairsOf(twin));
        expect(hit.verdict).toBe(twin);
        expect(hit.pairs[0].right).toBe(
            twin.candidates[hit.pairs[0].rightIndex]
        );
        expect(hit.pairs[0]).not.toBe(first.pairs[0]);
    });
});

describe("the violation / contradiction report", () => {
    /** Two authored verdicts on ONE position, naming opposite right answers
     *  over the same two candidates. A candidate LIST may be a subset of the
     *  enumeration — `evalPairsOf` only requires each key to resolve — which
     *  is what lets a counter-example be cut down to the couple it is about. */
    function contradictoryPair(): [Verdict, Verdict] {
        const base = stoneRainVerdict();
        const pass = base.candidates.find((c) => c.description === "pass");
        const cast = base.candidates.find(
            (c) => c.description === "cast Stone Rain → Forest"
        );
        expect(pass).toBeDefined();
        expect(cast).toBeDefined();
        const two = [pass!, cast!];
        const authored = (id: string, rightIndex: number): Verdict => ({
            ...unclassified(base),
            id,
            candidates: two,
            answer: { kind: "right", rightIndexes: [rightIndex] },
            author: "verdicts.bot.test",
            source: "authored",
        });
        return [
            authored("authored:passing-is-right", 0),
            authored("authored:casting-is-right", 1),
        ];
    }

    it("finds two verdicts on one position that no weight vector can satisfy", () => {
        const [a, b] = contradictoryPair();
        const report = collectVerdictReport([a, b], {
            testPositions: new Set(),
        });
        expect(report.errors).toEqual([]);
        expect(report.pairs).toHaveLength(2);
        expect(report.contradictions).toHaveLength(1);
        const [{ a: first, b: second }] = report.contradictions;
        expect([first.verdictId, second.verdictId].sort()).toEqual([
            "authored:casting-is-right",
            "authored:passing-is-right",
        ]);
        // Exactly one of the two is satisfied — the contradiction is real, not
        // an artefact of both being violated.
        expect(report.satisfied).toHaveLength(1);
        expect(report.violated).toHaveLength(1);
    });

    it(
        "separates BLINDNESS from contradiction over the whole registry corpus",
        () => {
            const { verdicts, gaps } = verdictsFromRegistry();
            const report = collectVerdictReport(verdicts, {
                testPositions: new Set(),
                gaps,
                memo: CORPUS_MEMO,
            });
            expect(report.errors).toEqual([]);
            expect(report.satisfied.length + report.violated.length).toBe(
                report.pairs.length
            );
            // The registry does hold positions the evaluation cannot separate at
            // all — every one a missing term (ADR 0124 §3) and the
            // identical-feature-vector proof §5 asks for.
            expect(report.blind.length).toBeGreaterThan(0);
            // Blind means the evaluation exposes NO difference: not a fittable
            // weight, not an `EvalTerms` contribution, not the decider's own
            // number. A basis-only test would call a pair blind that the
            // `creatures` term separates by hundreds of points, and a root rule
            // admitted on that "proof" would be admitted over an existing term.
            const violated = new Set(report.violated);
            for (const pair of report.blind) {
                expect(violated.has(pair)).toBe(true);
                expect(
                    Object.entries(pair.terms).filter(
                        ([, v]) => Math.abs(v) > 1e-6
                    )
                ).toEqual([]);
                expect(Math.abs(pair.delta)).toBeLessThan(1e-6);
            }
            // And none of them is reported as a disagreement between judges: the
            // zero vector is its own negation, so folding them in would turn N
            // blind pairs into N² false contradictions.
            const blind = new Set(report.blind);
            expect(
                report.contradictions.filter(
                    (c) => blind.has(c.a) || blind.has(c.b)
                )
            ).toEqual([]);
        },
        COLD_CORPUS_WALK_TIMEOUT_MS
    );

    it(
        "routes TIMING pairs out of the fit over the whole registry corpus (issue #4764)",
        () => {
            // Read unclassified: every timing entry but a paired anchor is an
            // unpaired Conditional Verdict (issue #4797), out of the fit before
            // timing routing sees it — so both directions are exercised on the
            // pre-ADR 0148 reading, and the classified corpus is checked below.
            const { verdicts, gaps } = verdictsFromRegistry();
            const classified = collectVerdictReport(verdicts, {
                testPositions: testPositionKeysOf(BLADE_SCENARIOS),
                gaps,
                memo: CORPUS_MEMO,
            });
            const classifiedTiming = new Set(classified.timing);
            expect(
                classified.pairs.filter((p) => classifiedTiming.has(p))
            ).toEqual([]);
            const report = collectVerdictReport(verdicts.map(unclassified), {
                testPositions: new Set(),
                gaps,
                memo: CORPUS_MEMO,
            });
            // The registry holds BOTH directions (issue #4757's discriminating
            // pairs): pass over a deferrable action in an earlier window, and the
            // deferrable action over pass at the opponent's end step.
            expect(report.timing.length).toBeGreaterThan(0);
            // The bucket also carries SEQUENCING pairs (issue #7819) — two
            // actions, neither a pass — so each direction is read pass-shaped.
            const holds = report.timing.filter((p) => p.right.key === PASS_KEY);
            const fires = report.timing.filter(
                (p) => p.right.key !== PASS_KEY && p.other.key === PASS_KEY
            );
            expect(holds.length).toBeGreaterThan(0);
            expect(fires.length).toBeGreaterThan(0);
            // Never fitted: not one of them is among the pairs the fit is handed.
            const timing = new Set(report.timing);
            expect(report.pairs.filter((p) => timing.has(p))).toEqual([]);
            expect(report.rows.reduce((n, r) => n + r.timing, 0)).toBe(
                report.timing.length
            );
            // Never dropped silently: the report names every one of them, under
            // the before/after contradiction count.
            const text = formatVerdictReport(report, 0);
            expect(text).toContain(
                `TIMING pairs (${report.timing.length}) — checked by the search`
            );
            for (const pair of report.timing) {
                expect(text).toContain(pair.verdictId);
            }
            expect(report.contradictionsWithTiming).toBeGreaterThanOrEqual(
                report.contradictions.length
            );
        },
        COLD_CORPUS_WALK_TIMEOUT_MS
    );

    it("routes the OTHER direction out too: acting over pass at the opponent's end step (issue #4764)", () => {
        // The registry's Mother of Runes hold, moved to the last window. The
        // candidates are re-derived from the rebuilt position, exactly as the
        // lowering keys them, and the judge now names the activation.
        const hold = verdictsFromRegistry().verdicts.find(
            (v) =>
                v.id ===
                "registry:activation timing: holds Mother of Runes at sorcery speed"
        );
        expect(hold).toBeDefined();
        const spec = {
            ...hold!.spec,
            phase: "END_STEP",
            activePlayer: "opp" as const,
            priority: "me" as const,
        };
        const probe = { ...hold!, spec };
        const state = buildVerdictState(probe);
        const moves = candidateMoves(state, seatPlayerId(state, "me"));
        const pass = moves.find((m) => m.kind === "pass");
        const activate = moves.find(
            (m) =>
                m.kind === "activate-ability" &&
                m.targets.some((t) => t.type === "permanent")
        );
        expect(pass && activate).toBeTruthy();
        const fire: Verdict = {
            ...probe,
            id: "authored:fires-at-the-last-window",
            candidates: [pass!, activate!].map((m) => ({
                key: moveKey(m),
                description: m.kind,
            })),
            answer: { kind: "right", rightIndexes: [1] },
            source: "authored",
        };
        const out = evalPairsOf(fire);
        expect(out.error).toBeUndefined();
        expect(out.pairs).toEqual([]);
        expect(out.timing.map((p) => [p.rightIndex, p.otherIndex])).toEqual([
            [1, 0],
        ]);
        // The same judgement one window earlier is a WHAT: it stays fitted.
        const early = evalPairsOf({ ...fire, spec: hold!.spec });
        expect(early.error).toBeUndefined();
        expect(early.timing).toEqual([]);
        expect(early.pairs).toHaveLength(1);
    });

    it("treats an anti-parallel direction as contradictory whatever its scale", () => {
        // `w · v ≥ δ` and `w · (−2v) ≥ δ` are exactly as irreconcilable as `v`
        // against `−v`, so the canonical key is over the DIRECTION. Asserted
        // on the pure canonicalisation rather than on a position, because no
        // registry board happens to produce two pairs that are scaled
        // multiples of one another.
        const zero = Object.fromEntries(
            FITTABLE_WEIGHT_KEYS.map((k) => [k, 0])
        ) as Record<(typeof FITTABLE_WEIGHT_KEYS)[number], number>;
        const v = { ...zero, lifeWeight: 3, manaWeight: -1 };
        const scaledOpposite = { ...zero, lifeWeight: -6, manaWeight: 2 };
        const elsewhere = { ...zero, lifeWeight: 3, manaWeight: 1 };
        expect(basisDirectionKey(scaledOpposite, -1)).toBe(
            basisDirectionKey(v, 1)
        );
        expect(basisDirectionKey(elsewhere, -1)).not.toBe(
            basisDirectionKey(v, 1)
        );
    });

    it("reports no contradiction when the two verdicts agree", () => {
        const [a] = contradictoryPair();
        const twin: Verdict = { ...a, id: "authored:passing-is-right-twin" };
        const report = collectVerdictReport([a, twin], {
            testPositions: new Set(),
        });
        expect(report.contradictions).toEqual([]);
    });

    it("classifies each verdict by whether the evaluation already orders it", () => {
        const [a, b] = contradictoryPair();
        const report = collectVerdictReport([a, b], {
            testPositions: new Set(),
        });
        const rows = Object.fromEntries(
            report.rows.map((r) => [r.verdictId, r])
        );
        // Under today's weights the 1-ply evaluation still prefers passing on
        // this board — the exact before-state `docs/research/greedy-vs-search.md`
        // measured, and the reason the entry needs the search.
        expect(rows["authored:passing-is-right"].ok).toBe(true);
        expect(rows["authored:casting-is-right"].ok).toBe(false);
        expect(rows["authored:casting-is-right"].violated).toBe(1);
    });
});

/** Reads the LOCKED corpus through this machine's store key: skipped on
 *  the hosted advisory lane only (issue #5675, `CORPUS_EXCLUDED`). */
const describeLockedCorpus = describe.skipIf(CORPUS_EXCLUDED);

describeLockedCorpus(
    "the incumbent is defended on the ORDERING, not the loss (issue #3406)",
    () => {
        /** The COMMITTED corpus — the registry's verdicts plus the Verdict
         *  Lock's (issue #4761: since the first promotion the registry alone is
         *  no longer what the vector was fitted from) — scored at two vectors.
         *  `DEFAULT_EVAL_WEIGHTS` IS the fit of exactly these verdicts (the
         *  lockfile guard in `weightFit.bot.test.ts`), so it has to beat the prior
         *  it was fitted from — on the ordering a human reads, which is the point:
         *  the fit's own loss carries a margin and will trade an ordered pair for
         *  separation elsewhere. Derived ONCE: probing every verdict is the
         *  expensive part and only the first case reads the corpus rather than a
         *  tuple off it. */
        let committed: ReportScore;
        let prior: ReportScore;
        const at = (corpus: RegistryVerdicts, weights: EvalWeights) =>
            scoreVerdictReport(
                collectVerdictReport(corpus.verdicts, {
                    testPositions: new Set(),
                    gaps: corpus.gaps,
                    weights,
                    memo: CORPUS_MEMO,
                })
            );
        let corpus: RegistryVerdicts;

        // One cold corpus walk per hook, each under the measured budget
        // (`COLD_CORPUS_WALK_TIMEOUT_MS`): the two vectors share the memo's
        // rebuilt positions but each pays its own probes.
        beforeAll(async () => {
            corpus = await committedVerdictCorpus();
            committed = at(corpus, DEFAULT_EVAL_WEIGHTS);
        }, COLD_CORPUS_WALK_TIMEOUT_MS);
        beforeAll(() => {
            prior = at(corpus, FIT_BASE_EVAL_WEIGHTS);
        }, COLD_CORPUS_WALK_TIMEOUT_MS);

        it("prefers the vector that orders more verdicts of the same corpus", () => {
            // Same corpus on both sides — otherwise the comparison is meaningless.
            expect(committed.verdicts).toBe(prior.verdicts);
            expect(committed.pairs).toBe(prior.pairs);
            expect(committed.verdictsOk).toBeGreaterThan(prior.verdictsOk);
            expect(improvesOnIncumbent(committed, prior)).toBe(true);
            expect(improvesOnIncumbent(prior, committed)).toBe(false);
        });

        it("a TIE on both keys is not an improvement — churn is not progress", () => {
            expect(improvesOnIncumbent(committed, committed)).toBe(false);
        });

        it("pairs satisfied only breaks a tie on verdicts ordered", () => {
            const morePairs = {
                ...committed,
                satisfied: committed.satisfied + 1,
            };
            const fewerVerdicts = {
                ...morePairs,
                verdictsOk: committed.verdictsOk - 1,
            };
            expect(improvesOnIncumbent(morePairs, committed)).toBe(true);
            // More pairs, fewer verdicts fully ordered: the first key wins.
            expect(improvesOnIncumbent(fewerVerdicts, committed)).toBe(false);
        });

        it("a win on verdicts does NOT license a loss on pairs", () => {
            // +1 verdict fully ordered bought with a collapse in satisfied pairs is
            // a regression wearing the headline number.
            const headlineOnly = {
                ...committed,
                verdictsOk: committed.verdictsOk + 1,
                satisfied: committed.satisfied - 30,
            };
            expect(improvesOnIncumbent(headlineOnly, committed)).toBe(false);
            // The same +1 verdict, holding the pairs, IS an improvement.
            expect(
                improvesOnIncumbent(
                    { ...committed, verdictsOk: committed.verdictsOk + 1 },
                    committed
                )
            ).toBe(true);
        });

        it("refuses to compare two vectors scored on DIFFERENT corpora", () => {
            const wider = { ...committed, verdicts: committed.verdicts + 1 };
            expect(() => improvesOnIncumbent(wider, committed)).toThrow(
                /DIFFERENT corpora/
            );
            expect(() =>
                improvesOnIncumbent(
                    { ...committed, pairs: committed.pairs + 1 },
                    committed
                )
            ).toThrow(/DIFFERENT corpora/);
        });

        it("tells the human what to do with the block, in three outcomes", () => {
            expect(pasteInstruction(true, false)).toContain("up to date");
            const stale = pasteInstruction(false, true);
            expect(stale).toContain("STALE");
            // The ordering is all this compares — a predicate blade entry yields no
            // verdict, so an improvement here can still red the must tier.
            expect(stale).toContain("bun run test:blade");
            expect(pasteInstruction(false, false)).toContain("DO NOT PASTE");
        });

        it("renders one comparable row per vector, each value under its header", () => {
            const text = formatScoreComparison([
                { label: "prior (FIT_BASE)", score: prior },
                { label: "committed (DEFAULT)", score: committed },
            ]);
            expect(text).toContain("2 vectors");
            // Per LINE, not against the whole blob: a formatter that printed every
            // row's numbers under the wrong labels passes a bare `toContain`.
            const lineFor = (label: string) => {
                const found = text
                    .split("\n")
                    .find((l) => l.trim().startsWith(label));
                expect(found, `no row for ${label}`).toBeDefined();
                return found!;
            };
            const row = lineFor("committed (DEFAULT)");
            expect(row).toContain(
                `${committed.verdictsOk}/${committed.verdicts}`
            );
            expect(row).toContain(`${committed.satisfied}/${committed.pairs}`);
            expect(row).toContain(String(committed.contradictions));
            expect(row).toContain(String(committed.blind));
            expect(lineFor("prior (FIT_BASE)")).toContain(
                `${prior.satisfied}/${prior.pairs}`
            );
        });

        it("says so rather than rendering a degenerate header on no rows", () => {
            expect(formatScoreComparison([])).toBe("== no vector scored");
        });
    }
);
