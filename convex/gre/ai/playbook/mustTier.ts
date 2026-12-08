// The blade registry's `must` tier as a Playbook source (ADR 0187 Amendment
// III point 5, issue #12050). A `must` entry is a decision already known to
// be right; every one is lowered to a Playbook entry of the `must-tier`
// source kind, at every `playbook:export`, read from the registry in the
// code — a new `must` entry is in the store at the next export with no other
// step.
//
// THROUGH THE REGISTRY VERDICT. An entry is lowered as the Weight Fit lowers
// it (`verdictsFromRegistry`): a `moves` expectation names its accepted set,
// a `forbidden` one the moves it rules out, and a Minimal Pair half is
// checked against its anchor. An entry that yields no Verdict there — a
// forced or unconstraining position, a refused pair — is refused here with
// the registry's own reason, and counted.
//
// A `predicate` ENTRY IS LOWERED HERE, never in the registry
// (`predicateVerdictOf`): the registry Verdict feeds the Weight Fit, whose
// corpus this tier leaves alone. The position is built and enumerated as the
// registry builds it (`registryPositionOf`), and every candidate the entry's
// own predicate accepts on that built state — called as the gate calls it,
// `predicate(move, state)` — is right. A predicate that accepts no candidate,
// or every one, states no preference and is refused, and counted.
//
// VARIANTS AROUND IT. For each entry, positions that differ in ways that
// should not change the answer are generated deterministically
// (`mustVariantsOf`): both life totals a little higher, an irrelevant card
// in the deciding seat's hand, one more (tapped) land on its side. A variant
// is admitted only when the Brain, at the entry's own budget and seeds,
// still plays the expected move there (`runBladeScenario`, the gate's own
// check); the rest are dropped and counted. A variant adds coverage, not
// strength: strength comes from entries where the Brain is wrong.
//
// ONE POSITION IN FIVE STAYS OUT (`mustTierSidesOf`, `./split`), with every
// variant of it, so the floor read on that fifth measures generalisation.
// `heldOutKeys` carries the scenario keys of that fifth and of its variants:
// the export drops ANY entry, of any source, standing on one
// (`withoutHeldOutMust`).
//
// Reaches the engine (positions are built and searched): kept out of any
// barrel a leaf evaluation imports.

import { runBladeScenario } from "../blade/runner";
import type { BladeScenario, BladeSeat } from "../blade/types";
import { scenarioKeyOf } from "../verdicts/identity";
import {
    registryPositionOf,
    verdictFromScenario,
    verdictsFromRegistry,
} from "../verdicts/registrySource";
import type { Verdict, VerdictGap } from "../verdicts/types";
import { playbookEntryOf, type PlaybookRefusal } from "./entry";
import {
    mustTierKeyOf,
    mustTierSidesOf,
    mustVariantVerdictIdOf,
} from "./split";
import type { PlaybookEntry, PlaybookSource } from "./types";

/** The source every must-tier entry names. */
export const MUST_TIER_SOURCE: PlaybookSource = {
    id: "blade-must",
    kind: "must-tier",
};

/** The kinds of variant generated around a `must` entry. */
export const MUST_VARIANT_KINDS = ["life", "hand", "land"] as const;

export type MustVariantKind = (typeof MUST_VARIANT_KINDS)[number];

/** How much higher both life totals are in a `life` variant. */
const LIFE_VARIANT_GAIN = 3;

/** The card a `hand` variant adds to the deciding seat's hand: a vanilla
 *  six-drop, uncastable on most boards and holding no ability to read. */
const HAND_VARIANT_CARD = "Craw Wurm";

/** The land a `land` variant adds, tapped, to the deciding seat's side: it
 *  adds no mana this turn. */
const LAND_VARIANT_CARD = "Wastes";

/** The life a spec leaves a seat at when it names none (CR 119.1). */
const DEFAULT_LIFE = 20;

/** One variant of a `must` entry: its kind and the entry it becomes. */
export type MustVariant = { kind: MustVariantKind; scenario: BladeScenario };

/** The variants of `scenario` of each kind of `kinds`, in that order. Pure
 *  and deterministic: the same entry always yields the same variants. The
 *  variant keeps the entry's expectation, budget and seeds; its label names
 *  the kind. */
export function mustVariantsOf(
    scenario: BladeScenario,
    kinds: readonly MustVariantKind[] = MUST_VARIANT_KINDS
): MustVariant[] {
    return kinds.map((kind) => ({
        kind,
        scenario: {
            ...scenario,
            label: `${scenario.label} ~ ${kind} variant`,
            spec: variantSpecOf(scenario, kind),
        },
    }));
}

function variantSpecOf(
    scenario: BladeScenario,
    kind: MustVariantKind
): BladeScenario["spec"] {
    const spec = scenario.spec;
    const seat: BladeSeat = scenario.bot;
    switch (kind) {
        case "life":
            return {
                ...spec,
                life: {
                    me: (spec.life?.me ?? DEFAULT_LIFE) + LIFE_VARIANT_GAIN,
                    opp: (spec.life?.opp ?? DEFAULT_LIFE) + LIFE_VARIANT_GAIN,
                },
            };
        case "hand":
            return {
                ...spec,
                cards: [
                    ...spec.cards,
                    { name: HAND_VARIANT_CARD, owner: seat, zone: "hand" },
                ],
            };
        case "land":
            return {
                ...spec,
                cards: [
                    ...spec.cards,
                    {
                        name: LAND_VARIANT_CARD,
                        owner: seat,
                        zone: "battlefield",
                        tapped: true,
                    },
                ],
            };
    }
}

/** Whether the Brain still plays the expected move on `scenario`, at its
 *  own budget and seeds: `null` when it does, else why not. */
export type MustVariantCheck = (scenario: BladeScenario) => string | null;

/** The gate's own check: `runBladeScenario`, every seed, no variant, no
 *  Playbook. */
export const brainPlaysExpectedMove: MustVariantCheck = (scenario) => {
    try {
        const result = runBladeScenario(scenario);
        return result.ok ? null : result.failureMessage;
    } catch (error) {
        return error instanceof Error ? error.message : String(error);
    }
};

/** The must tier's lowering of a `predicate` entry: right is every
 *  candidate its predicate accepts on the built position, called as the gate
 *  calls it (`checkExpectation` in `../blade/runner`). Else why none: the
 *  entry is no predicate, reads its decision history or is a Minimal Pair
 *  half (a half names its right move as a `moves` expectation), its position
 *  yields no decision, or its predicate accepts no candidate or all of them. */
export function predicateVerdictOf(
    scenario: BladeScenario
): { verdict: Verdict } | { refused: string } {
    const expectation = scenario.expect;
    if (!expectation.predicate) {
        return { refused: "the entry's expectation is not a predicate" };
    }
    if (scenario.revisit) {
        return {
            refused:
                "the predicate lowering is refused (history): the entry's answer depends on the decision history its `revisit` loop builds",
        };
    }
    if (scenario.pairOf) {
        return {
            refused:
                "the predicate lowering is refused (pair): a Minimal Pair half names its right move as a `moves` expectation",
        };
    }
    const position = registryPositionOf(scenario);
    if ("gap" in position) {
        return {
            refused: `the predicate lowering is refused (${position.gap.reason}): ${position.gap.detail}`,
        };
    }
    const { state, moves, base } = position;
    const rightIndexes: number[] = [];
    for (let i = 0; i < moves.length; i++) {
        if (expectation.predicate(moves[i], state)) rightIndexes.push(i);
    }
    if (rightIndexes.length === 0) {
        return {
            refused: `the predicate lowering is refused (no-match): the predicate accepts none of the ${moves.length} candidate(s) — ${expectation.describe}`,
        };
    }
    if (rightIndexes.length === moves.length) {
        return {
            refused: `the predicate lowering is refused (unconstraining): the predicate accepts every one of the ${moves.length} candidate(s), so the entry states no preference — ${expectation.describe}`,
        };
    }
    return { verdict: { ...base, answer: { kind: "right", rightIndexes } } };
}

/** One entry's (or variant's) Verdict for the must tier: the registry's,
 *  else the predicate lowering's, else why none. */
function mustVerdictOf(
    scenario: BladeScenario
): { verdict: Verdict } | { refused: string } {
    if (scenario.expect.predicate) return predicateVerdictOf(scenario);
    const lowered = verdictFromScenario(scenario);
    return "verdict" in lowered
        ? lowered
        : {
              refused: `the registry Verdict is refused (${lowered.gap.reason}): ${lowered.gap.detail}`,
          };
}

/** What the export reports of the must tier. */
export type MustTierExportSummary = {
    /** `must` entries in the registry. */
    positions: number;
    /** Of them, in the held-out fifth: never exported, nor their variants. */
    heldOut: number;
    storeSide: number;
    /** Store-side entries lowered (variants not counted). */
    entries: number;
    /** Store-side entries that yielded no entry, and why. */
    refusals: PlaybookRefusal[];
    variants: {
        generated: number;
        admitted: number;
        /** The Brain did not play the expected move there. */
        droppedByBrain: number;
        /** The variant yielded no Verdict, or no entry. */
        droppedByLowering: number;
    };
};

export type MustTierExport = {
    /** The store-side entries, each followed by its admitted variants. */
    entries: PlaybookEntry[];
    /** The scenario keys of the held-out fifth and of every variant of it. */
    heldOutKeys: Set<string>;
    summary: MustTierExportSummary;
};

/** The must tier of `scenarios` (the whole registry: a Minimal Pair half
 *  reads its anchor whatever the anchor's tier) as Playbook entries. */
export function mustTierExport(
    scenarios: readonly BladeScenario[],
    options: {
        catalogueVersion: string;
        kinds?: readonly MustVariantKind[];
        check?: MustVariantCheck;
    }
): MustTierExport {
    const kinds = options.kinds ?? MUST_VARIANT_KINDS;
    const check = options.check ?? brainPlaysExpectedMove;
    const must = scenarios.filter((s) => s.tier === "must");
    const sides = mustTierSidesOf(scenarios);
    const heldOut = must.filter((s) => sides.get(s.label) === "held-out");
    const storeSide = must.filter((s) => sides.get(s.label) !== "held-out");
    const heldOutKeys = new Set<string>();
    heldOut.forEach((scenario) => {
        heldOutKeys.add(mustTierKeyOf(scenario));
        mustVariantsOf(scenario, kinds).forEach((v) =>
            heldOutKeys.add(mustTierKeyOf(v.scenario))
        );
    });
    const registry = verdictsFromRegistry(scenarios);
    const verdictOf = new Map<string, Verdict>(
        registry.verdicts.map((v) => [v.id, v])
    );
    const gapOf = new Map<string, VerdictGap>(
        registry.gaps.map((g) => [g.label, g])
    );
    const entries: PlaybookEntry[] = [];
    const refusals: PlaybookRefusal[] = [];
    const variants = {
        generated: 0,
        admitted: 0,
        droppedByBrain: 0,
        droppedByLowering: 0,
    };
    const lower = (verdict: Verdict) =>
        playbookEntryOf(verdict, {
            source: MUST_TIER_SOURCE,
            catalogueVersion: options.catalogueVersion,
            game: null,
        });
    for (let i = 0; i < storeSide.length; i++) {
        const scenario = storeSide[i];
        const verdictId = `registry:${scenario.label}`;
        const predicate = scenario.expect.predicate
            ? predicateVerdictOf(scenario)
            : null;
        const verdict =
            predicate === null
                ? verdictOf.get(verdictId)
                : "verdict" in predicate
                  ? predicate.verdict
                  : undefined;
        if (verdict === undefined) {
            const gap = gapOf.get(scenario.label);
            refusals.push({
                verdictId,
                refused:
                    predicate !== null && "refused" in predicate
                        ? predicate.refused
                        : gap === undefined
                          ? "the registry yields no Verdict"
                          : `the registry Verdict is refused (${gap.reason}): ${gap.detail}`,
            });
            continue;
        }
        const base = lower(verdict);
        if (!("entry" in base)) {
            refusals.push(base);
            continue;
        }
        entries.push(base.entry);
        const around = mustVariantsOf(scenario, kinds);
        for (let j = 0; j < around.length; j++) {
            const variant = around[j];
            variants.generated++;
            if (heldOutKeys.has(mustTierKeyOf(variant.scenario))) {
                variants.droppedByLowering++;
                continue;
            }
            if (check(variant.scenario) !== null) {
                variants.droppedByBrain++;
                continue;
            }
            const lowered = mustVerdictOf(variant.scenario);
            const entry =
                "verdict" in lowered
                    ? lower({
                          ...lowered.verdict,
                          id: mustVariantVerdictIdOf(verdictId, variant.kind),
                      })
                    : null;
            if (entry === null || !("entry" in entry)) {
                variants.droppedByLowering++;
                continue;
            }
            variants.admitted++;
            entries.push(entry.entry);
        }
    }
    return {
        entries,
        heldOutKeys,
        summary: {
            positions: must.length,
            heldOut: heldOut.length,
            storeSide: storeSide.length,
            entries: storeSide.length - refusals.length,
            refusals,
            variants,
        },
    };
}

/** `entries` without any standing on a held-out must position or a variant
 *  of one — of any source: an owner's or a designated player's judgement of
 *  that board would answer the held-out floor from memory. */
export function withoutHeldOutMust(
    entries: readonly PlaybookEntry[],
    heldOutKeys: ReadonlySet<string>
): { kept: PlaybookEntry[]; dropped: PlaybookRefusal[] } {
    const kept: PlaybookEntry[] = [];
    const dropped: PlaybookRefusal[] = [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (heldOutKeys.has(scenarioKeyOf(entry.position))) {
            dropped.push({
                verdictId: entry.verdictId,
                refused:
                    "its position is in the must tier's held-out fifth (issue #12050)",
            });
        } else {
            kept.push(entry);
        }
    }
    return { kept, dropped };
}
