// The `must` tier as a Playbook source (ADR 0187 Amendment III point 5,
// issue #12050): every store-side `must` entry lowered through its registry
// Verdict, with the variants the Brain still answers; one position in five
// held out for ever, with its variants, a Minimal Pair on one side. A
// `predicate` entry is lowered on the must tier's side only (issue #12096).

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../blade/registry";
import type { BladeScenario } from "../../blade/types";
import { heldOutBucketOf } from "../../verdicts/heldOut";
import { scenarioKeyOf } from "../../verdicts/identity";
import { playbookLeaveOutUnit } from "../calibration";
import { playbookEntryOf } from "../entry";
import {
    MUST_TIER_SOURCE,
    brainPlaysExpectedMove,
    mustSuiteExport,
    mustTierExport,
    mustVariantsOf,
    predicateVerdictOf,
    withoutHeldOutMust,
} from "../mustTier";
import {
    mustTierKeyOf,
    mustTierSideOfKey,
    mustTierSidesOf,
    mustTierUnitOf,
    mustVariantVerdictIdOf,
} from "../split";
import {
    verdictFromScenario,
    verdictsFromRegistry,
} from "../../verdicts/registrySource";
import { matchesMove } from "../../blade/matcher";

const MUST = BLADE_SCENARIOS.filter((s) => s.tier === "must");
const SIDES = mustTierSidesOf(BLADE_SCENARIOS);

/** The first `must` entry on `side` with a plain `moves` expectation, no
 *  setup and no pair: the cheapest position to lower. */
function plainEntryOn(side: "store" | "held-out"): BladeScenario {
    const found = MUST.find(
        (s) =>
            SIDES.get(s.label) === side &&
            s.expect.moves !== undefined &&
            s.setup === undefined &&
            s.revisit === undefined &&
            s.pairOf === undefined &&
            s.deckKnowledge === undefined
    );
    if (found === undefined) throw new Error(`no plain ${side} entry`);
    return found;
}

describe("the must tier's cut (issue #12050)", () => {
    it("is a pure function of the scenario key's digest, one bucket in five", () => {
        for (const s of MUST) {
            if (s.pairOf !== undefined) continue;
            const key = scenarioKeyOf({
                spec: s.spec,
                setup: s.setup,
                seat: s.bot,
                deckKnowledge: s.deckKnowledge,
            });
            expect(mustTierKeyOf(s)).toBe(key);
            expect(SIDES.get(s.label)).toBe(
                heldOutBucketOf(key) === 0 ? "held-out" : "store"
            );
        }
        // No rotation: the registry read in another order, or in part, moves
        // no side.
        const reversed = mustTierSidesOf([...BLADE_SCENARIOS].reverse());
        for (const [label, side] of SIDES) {
            expect(reversed.get(label)).toBe(side);
        }
        const heldOut = MUST.filter((s) => SIDES.get(s.label) === "held-out");
        expect(heldOut.length / MUST.length).toBeGreaterThan(0.1);
        expect(heldOut.length / MUST.length).toBeLessThan(0.3);
    });

    it("keeps both halves of every registry Minimal Pair on one side", () => {
        const pairs = BLADE_SCENARIOS.filter((s) => s.pairOf !== undefined);
        expect(pairs.length).toBeGreaterThan(0);
        for (const half of pairs) {
            expect(SIDES.get(half.label), half.label).toBe(
                SIDES.get(half.pairOf!.anchor)
            );
        }
    });

    it("puts a half on its anchor's side, whatever its own board hashes to", () => {
        const anchor = plainEntryOn("held-out");
        const twin = plainEntryOn("store");
        expect(mustTierSideOfKey(mustTierKeyOf(twin))).toBe("store");
        const half: BladeScenario = {
            ...twin,
            label: "half",
            pairOf: {
                anchor: anchor.label,
                discriminant: { kind: "life", detail: "x" },
            },
        } as BladeScenario;
        const sides = mustTierSidesOf([anchor, half]);
        expect(sides.get("half")).toBe("held-out");
        // A half whose anchor is missing has no known unit: never exported.
        expect(mustTierSidesOf([half]).get("half")).toBe("held-out");
    });
});

describe("the must tier as a source (issue #12050)", () => {
    const store = plainEntryOn("store");
    const heldOut = plainEntryOn("held-out");
    const predicate: BladeScenario = {
        ...store,
        label: `${store.label} (as a predicate)`,
        expect: { predicate: () => true, describe: "anything" },
    };

    it("lowers the store side with its admitted variants, never the held-out fifth", () => {
        const out = mustTierExport([store, heldOut, predicate], {
            catalogueVersion: "test",
            // The Brain is stubbed here; the next test runs it for real.
            check: (s) => (s.label.endsWith("hand variant") ? "no" : null),
        });
        expect(out.summary.positions).toBe(3);
        expect(out.summary.heldOut).toBe(1);
        expect(out.summary.storeSide).toBe(2);
        expect(out.summary.entries).toBe(1);
        expect(out.summary.refusals).toEqual([
            {
                verdictId: `registry:${predicate.label}`,
                refused: expect.stringContaining(
                    "the predicate lowering is refused (unconstraining)"
                ),
            },
        ]);
        expect(out.summary.variants.generated).toBe(3);
        expect(out.summary.variants.droppedByBrain).toBe(1);
        expect(out.summary.variants.admitted).toBe(
            3 - 1 - out.summary.variants.droppedByLowering
        );
        expect(out.entries.length).toBe(1 + out.summary.variants.admitted);
        for (const entry of out.entries) {
            expect(entry.source).toEqual(MUST_TIER_SOURCE);
            expect(mustTierUnitOf(entry.verdictId)).toBe(
                `registry:${store.label}`
            );
        }
        // No held-out position, nor any variant of it, is exported.
        expect(out.heldOutKeys.has(mustTierKeyOf(heldOut))).toBe(true);
        for (const v of mustVariantsOf(heldOut)) {
            expect(out.heldOutKeys.has(mustTierKeyOf(v.scenario))).toBe(true);
        }
        for (const entry of out.entries) {
            expect(out.heldOutKeys.has(scenarioKeyOf(entry.position))).toBe(
                false
            );
        }
        expect(
            out.entries.some((e) => e.verdictId.includes(heldOut.label))
        ).toBe(false);
    });

    it("admits a variant only where the Brain still plays the expected move", () => {
        const [life] = mustVariantsOf(store, ["life"]);
        expect(life.scenario.spec.life).toEqual({
            me: (store.spec.life?.me ?? 20) + 3,
            opp: (store.spec.life?.opp ?? 20) + 3,
        });
        expect(brainPlaysExpectedMove(life.scenario)).toBeNull();
        const wrong: BladeScenario = {
            ...life.scenario,
            expect: { mustNot: store.expect.moves! },
        };
        expect(brainPlaysExpectedMove(wrong)).not.toBeNull();
    });

    it("drops any entry of any source standing on a held-out must position", () => {
        const lowered = verdictFromScenario(heldOut);
        if (!("verdict" in lowered)) throw new Error("no verdict");
        const owner = playbookEntryOf(
            { ...lowered.verdict, id: "owner-1", source: "store" },
            {
                source: { id: "owner", kind: "owner" },
                catalogueVersion: "test",
            }
        );
        if (!("entry" in owner)) throw new Error(owner.refused);
        const out = mustTierExport([heldOut], {
            catalogueVersion: "test",
            check: () => null,
        });
        const { kept, dropped } = withoutHeldOutMust(
            [owner.entry],
            out.heldOutKeys
        );
        expect(kept).toEqual([]);
        expect(dropped.map((d) => d.verdictId)).toEqual(["owner-1"]);
    });

    it("leaves an entry out with its variants when the curve is fitted", () => {
        const id = `registry:${store.label}`;
        const variantId = mustVariantVerdictIdOf(id, "life");
        expect(mustTierUnitOf(variantId)).toBe(id);
        const entry = (verdictId: string) =>
            ({
                id: `pb1-${verdictId}`,
                verdictId,
                source: MUST_TIER_SOURCE,
                game: null,
            }) as Parameters<typeof playbookLeaveOutUnit>[0];
        expect(playbookLeaveOutUnit(entry(variantId))).toBe(
            playbookLeaveOutUnit(entry(id))
        );
    });
});

/** `entry` with its `moves` matchers restated as a predicate: the same
 *  accepted set, read through the closure the gate calls. */
function asPredicate(entry: BladeScenario, accept = true): BladeScenario {
    const matchers = entry.expect.moves!;
    return {
        ...entry,
        label: `${entry.label} (matchers as a predicate)`,
        expect: {
            predicate: (move, state) =>
                accept && matchers.some((m) => matchesMove(state, move, m)),
            describe: "one of the entry's matchers",
        },
    };
}

describe("the must tier's predicate entries (issue #12096)", () => {
    const store = plainEntryOn("store");
    const heldOut = plainEntryOn("held-out");

    it("right is exactly the candidates the predicate accepts on the built position", () => {
        const viaMatchers = verdictFromScenario(store);
        if (!("verdict" in viaMatchers)) throw new Error("no verdict");
        const predicate = asPredicate(store);
        const lowered = predicateVerdictOf(predicate);
        if (!("verdict" in lowered)) throw new Error(lowered.refused);
        expect(lowered.verdict.answer).toEqual(viaMatchers.verdict.answer);
        expect(lowered.verdict.candidates).toEqual(
            viaMatchers.verdict.candidates
        );

        const out = mustTierExport([predicate], {
            catalogueVersion: "test",
            check: () => null,
        });
        expect(out.summary.refusals).toEqual([]);
        expect(out.summary.entries).toBe(1);
        const [entry] = out.entries;
        expect(entry.source).toEqual(MUST_TIER_SOURCE);
        expect(entry.verdictId).toBe(`registry:${predicate.label}`);
        const answer = viaMatchers.verdict.answer;
        if (answer.kind !== "right") throw new Error(answer.kind);
        expect(entry.rightIndexes).toEqual(answer.rightIndexes);
    });

    it("refuses, and counts, a predicate that accepts no candidate or every one", () => {
        const none = asPredicate(store, false);
        const all: BladeScenario = {
            ...store,
            label: `${store.label} (accepts all)`,
            expect: { predicate: () => true, describe: "anything" },
        };
        const out = mustTierExport([none, all], {
            catalogueVersion: "test",
            check: () => null,
        });
        expect(out.entries).toEqual([]);
        expect(out.summary.entries).toBe(0);
        expect(out.summary.refusals).toEqual([
            {
                verdictId: `registry:${none.label}`,
                refused: expect.stringContaining(
                    "the predicate lowering is refused (no-match)"
                ),
            },
            {
                verdictId: `registry:${all.label}`,
                refused: expect.stringContaining(
                    "the predicate lowering is refused (unconstraining)"
                ),
            },
        ]);
    });

    it("leaves the registry Verdicts the Weight Fit reads unchanged: still a predicate gap", () => {
        const predicate = asPredicate(store);
        const registry = verdictsFromRegistry([predicate]);
        expect(registry.verdicts).toEqual([]);
        expect(registry.gaps).toEqual([
            expect.objectContaining({
                label: predicate.label,
                reason: "predicate",
            }),
        ]);
    });

    it("lowers its variants through the same Brain check and predicate", () => {
        const predicate = asPredicate(store);
        let checked = 0;
        const out = mustTierExport([predicate], {
            catalogueVersion: "test",
            check: () => {
                checked++;
                return null;
            },
        });
        expect(checked).toBe(3);
        expect(out.summary.variants.generated).toBe(3);
        expect(out.summary.variants.droppedByLowering).toBe(0);
        expect(out.summary.variants.admitted).toBe(3);
        for (const entry of out.entries.slice(1)) {
            expect(mustTierUnitOf(entry.verdictId)).toBe(
                `registry:${predicate.label}`
            );
            expect(entry.rightIndexes.length).toBeGreaterThan(0);
        }
    });

    it("keeps a held-out predicate entry out, with every variant of it", () => {
        const predicate = asPredicate(heldOut);
        const out = mustTierExport([predicate], {
            catalogueVersion: "test",
            check: () => null,
        });
        expect(out.summary.heldOut).toBe(1);
        expect(out.entries).toEqual([]);
        expect(out.heldOutKeys.has(mustTierKeyOf(predicate))).toBe(true);
        for (const v of mustVariantsOf(predicate)) {
            expect(out.heldOutKeys.has(mustTierKeyOf(v.scenario))).toBe(true);
        }
    });
});

describe("the must tier as the suite (issue #13842)", () => {
    const store = plainEntryOn("store");
    const heldOut = plainEntryOn("held-out");
    const mustNot: BladeScenario = {
        ...store,
        label: `${store.label} (as a Must-not)`,
        expect: { mustNot: store.expect.moves! },
    };
    const all: BladeScenario = {
        ...store,
        label: `${store.label} (accepts all)`,
        expect: { predicate: () => true, describe: "anything" },
    };
    const notMust: BladeScenario = {
        ...store,
        label: `${store.label} (a stretch entry)`,
        tier: "stretch",
    };

    it("lowers every must and Must-not original, the held-out fifth included, no variant", () => {
        const out = mustSuiteExport([store, heldOut, mustNot, all, notMust], {
            catalogueVersion: "test",
        });
        expect(out.entries.map((e) => e.verdictId)).toEqual([
            `registry:${store.label}`,
            `registry:${heldOut.label}`,
            `registry:${mustNot.label}`,
        ]);
        for (const entry of out.entries) {
            expect(entry.source).toEqual(MUST_TIER_SOURCE);
            expect(entry.catalogueVersion).toBe("test");
            expect(mustTierUnitOf(entry.verdictId)).toBe(entry.verdictId);
        }
        expect(out.summary.positions).toBe(4);
        expect(out.summary.entries).toBe(3);
        expect(out.summary.refusals).toEqual([
            {
                verdictId: `registry:${all.label}`,
                reason: "unconstraining",
                refused: expect.stringContaining(
                    "the predicate lowering is refused (unconstraining)"
                ),
            },
        ]);
        expect(out.summary.byReason).toEqual([
            { reason: "unconstraining", count: 1 },
        ]);
    });

    it("counts the refusals by reason, the registry's and the predicate's", () => {
        const none = asPredicate(store, false);
        // A Must-not ruling out a move never offered: the registry's own
        // `unconstraining` gap, beside the predicate lowering's two.
        const nothingRuledOut: BladeScenario = {
            ...store,
            label: `${store.label} (rules out a move never offered)`,
            expect: { mustNot: [{ kind: "summon-companion" }] },
        };
        const out = mustSuiteExport([none, all, nothingRuledOut], {
            catalogueVersion: "test",
        });
        expect(out.entries).toEqual([]);
        expect(out.summary.refusals[2]).toEqual({
            verdictId: `registry:${nothingRuledOut.label}`,
            reason: "unconstraining",
            refused: expect.stringContaining(
                "the registry Verdict is refused (unconstraining)"
            ),
        });
        expect(out.summary.byReason).toEqual([
            { reason: "unconstraining", count: 2 },
            { reason: "no-match", count: 1 },
        ]);
    });
});
