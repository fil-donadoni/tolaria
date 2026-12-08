// The `must` tier as a Playbook source (ADR 0187 Amendment III point 5,
// issue #12050): every store-side `must` entry lowered through its registry
// Verdict, with the variants the Brain still answers; one position in five
// held out for ever, with its variants, a Minimal Pair on one side.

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
    mustTierExport,
    mustVariantsOf,
    withoutHeldOutMust,
} from "../mustTier";
import {
    mustTierKeyOf,
    mustTierSideOfKey,
    mustTierSidesOf,
    mustTierUnitOf,
    mustVariantVerdictIdOf,
} from "../split";
import { verdictFromScenario } from "../../verdicts/registrySource";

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
                refused:
                    "the registry Verdict is refused (predicate): anything",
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
            expect: { forbidden: store.expect.moves! },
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
