// Parallel Scenarios as a Playbook source (issue #13803, PRD issue #13792):
// the positions written from the Rule of Engagement of a `must` or Must-not
// blade entry — the same rule, other cards, another board — lowered to
// Playbook entries of the `parallel` source kind, each naming the entry it
// was written from (`parallel.origin`), so a rule's lessons are counted and
// withdrawn together.
//
// THE ENGINE HALF OF ADMISSION. A scenario is offered to the judge only
// when it lowers and builds (`verdictFromScenario`, the registry's own
// lowering: the position builds, the seat decides, the expectation matches a
// candidate), its position is not forced (more than one candidate shown to
// the judge, and not every one right), and it is not an original: a `must`
// entry's own position, or a variant of one, never enters the fit. What the
// judge says is the other half (`scripts/lib/playbook-parallel.ts`): only a
// scenario whose expected move the judge picks is admitted. No "the Brain
// already plays it" filter: the positions where the Brain is wrong are the
// ones that teach.
//
// THE ORIGINALS STAY OUT (`withoutMustOriginals`). When a store holds a
// Parallel Scenario, the export writes no `must`-tier entry and no entry of
// any source standing on a `must` position or a variant of one: every
// original is held out of the fit and stays the test it is fitted against.
//
// Reaches the engine (positions are built): kept out of any barrel a leaf
// evaluation imports.

import { scenarioSpecValidator } from "../../../debugScenarioSpec";
import { validatorMismatchOf } from "../../../lib/validatorMismatch";
import type { BladeScenario } from "../blade/types";
import { scenarioKeyOf, verdictIdOf } from "../verdicts/identity";
import { judgePositionOf } from "../verdicts/judgePositions";
import { verdictFromScenario } from "../verdicts/registrySource";
import type { Verdict, VerdictGap } from "../verdicts/types";
import { playbookEntryOf, type PlaybookRefusal } from "./entry";
import { MUST_VARIANT_KINDS, mustVariantsOf } from "./mustTier";
import { mustTierKeyOf } from "./split";
import type {
    ParallelBuild,
    ParallelCandidate,
    ParallelRefusal,
    ParallelRefusalReason,
    ParallelScenario,
    PlaybookEntry,
    PlaybookSource,
    RuleOfEngagementFile,
} from "./types";

export { parallelSourceOf } from "./types";

/** The scenario keys of every `must` entry of `scenarios` and of every
 *  variant of one: the positions no entry may stand on once Parallel
 *  Scenarios are in the store. */
export function mustOriginalKeysOf(
    scenarios: readonly BladeScenario[]
): Set<string> {
    const keys = new Set<string>();
    for (let i = 0; i < scenarios.length; i++) {
        const scenario = scenarios[i];
        if (scenario.tier !== "must") continue;
        keys.add(mustTierKeyOf(scenario));
        mustVariantsOf(scenario, MUST_VARIANT_KINDS).forEach((variant) =>
            keys.add(mustTierKeyOf(variant.scenario))
        );
    }
    return keys;
}

/** The Parallel Scenarios of `rule` that may be put to the judge, and why
 *  the others may not. `registry` is the blade registry the origin is looked
 *  up in, and whose `must` positions are the originals. */
export function parallelCandidatesOf(
    rule: RuleOfEngagementFile,
    registry: readonly BladeScenario[],
    options: { source: PlaybookSource; catalogueVersion: string }
): ParallelBuild {
    const candidates: ParallelCandidate[] = [];
    const refusals: ParallelRefusal[] = [];
    const idOf = (s: ParallelScenario, i: number) => s.id ?? String(i + 1);
    const refuse = (
        scenarioId: string,
        reason: ParallelRefusalReason,
        detail: string
    ) => refusals.push({ origin: rule.origin, scenarioId, reason, detail });

    const origin = registry.find((s) => s.label === rule.origin);
    const originRefusal =
        origin === undefined
            ? `no blade entry is labelled "${rule.origin}"`
            : origin.tier !== "must"
              ? `"${rule.origin}" is a ${origin.tier} entry, not a must entry`
              : origin.expect.predicate
                ? `"${rule.origin}" is a predicate entry: it names no move, so no rule is written from it`
                : null;
    if (originRefusal !== null) {
        rule.scenarios.forEach((s, i) =>
            refuse(idOf(s, i), "unknown-origin", originRefusal)
        );
        return { candidates, refusals };
    }

    const originals = mustOriginalKeysOf(registry);
    const seen = new Set<string>();
    rule.scenarios.forEach((written, i) => {
        const scenarioId = idOf(written, i);
        const blade = bladeScenarioOf(rule.origin, scenarioId, written);
        if ("refused" in blade) {
            refuse(scenarioId, "unbuildable", blade.refused);
            return;
        }
        if (originals.has(mustTierKeyOf(blade.scenario))) {
            refuse(
                scenarioId,
                "original",
                "the position is a must entry's own, or a variant of one: it never enters the fit"
            );
            return;
        }
        let lowered: { verdict: Verdict } | { gap: VerdictGap };
        try {
            lowered = verdictFromScenario(blade.scenario);
        } catch (error) {
            refuse(scenarioId, "unbuildable", messageOf(error));
            return;
        }
        if ("gap" in lowered) {
            const { reason, detail } = lowered.gap;
            refuse(
                scenarioId,
                reason === "forced" || reason === "unconstraining"
                    ? "forced"
                    : "unbuildable",
                `${reason}: ${detail}`
            );
            return;
        }
        const verdictId = `parallel:${verdictIdOf(lowered.verdict)}`;
        if (seen.has(verdictId)) {
            refuse(
                scenarioId,
                "duplicate",
                "an earlier scenario of the file holds the same judgement"
            );
            return;
        }
        seen.add(verdictId);
        const verdict: Verdict = { ...lowered.verdict, id: verdictId };
        const position = judgePositionOf(verdict);
        if ("error" in position) {
            refuse(scenarioId, "unbuildable", position.error);
            return;
        }
        const agreeing = position.candidates.filter((c) => c.agrees).length;
        if (
            position.candidates.length < 2 ||
            agreeing === position.candidates.length
        ) {
            refuse(
                scenarioId,
                "forced",
                `the judge would be shown ${position.candidates.length} candidate(s), ${agreeing} of them right: no preference to teach`
            );
            return;
        }
        const out = playbookEntryOf(verdict, {
            source: options.source,
            catalogueVersion: options.catalogueVersion,
            game: null,
        });
        if (!("entry" in out)) {
            refuse(
                scenarioId,
                /every candidate/.test(out.refused) ? "forced" : "unbuildable",
                out.refused
            );
            return;
        }
        candidates.push({
            scenarioId,
            entry: {
                ...out.entry,
                parallel: {
                    origin: `registry:${rule.origin}`,
                    rule: rule.rule,
                    scenarioId,
                },
            },
            position,
        });
    });
    return { candidates, refusals };
}

/** A written scenario as a blade entry the registry lowering reads, or why
 *  it is none: exactly one of `moves` / `mustNot`, each a non-empty list, and
 *  a spec of the shape `scenarioSpecValidator` accepts. */
function bladeScenarioOf(
    origin: string,
    scenarioId: string,
    written: ParallelScenario
): { scenario: BladeScenario } | { refused: string } {
    const expect = written.expect as Record<string, unknown> | undefined;
    const keys = Object.keys(expect ?? {});
    const list = keys.length === 1 ? expect?.[keys[0]] : undefined;
    if (
        (keys[0] !== "moves" && keys[0] !== "mustNot") ||
        !Array.isArray(list) ||
        list.length === 0
    ) {
        return {
            refused: `the expectation must be exactly one of moves / mustNot, a non-empty list (got ${keys.join(", ") || "none"})`,
        };
    }
    if (!written.spec) {
        return { refused: "the scenario carries no Scenario Spec" };
    }
    // A field the spec does not define is one the build ignores: the scenario
    // would be judged on another board than the one written, and the review
    // surface's argument check would refuse it (issue #13879).
    const mismatch = validatorMismatchOf(
        scenarioSpecValidator,
        written.spec,
        "spec"
    );
    if (mismatch !== undefined) return { refused: mismatch };
    return {
        scenario: {
            label: `parallel:${origin}#${scenarioId}`,
            spec: written.spec,
            ...(written.setup ? { setup: written.setup } : {}),
            bot: written.bot ?? "me",
            ...(written.deckKnowledge?.length
                ? { deckKnowledge: written.deckKnowledge }
                : {}),
            // Never searched: the lowering reads the position and the
            // expectation only.
            budget: { iterations: 1 },
            tier: "stretch",
            expect: written.expect,
        } as BladeScenario,
    };
}

/** `entries` without the `must` tier's originals: every `must-tier` entry,
 *  and every entry of any source standing on a `must` position or a variant
 *  of one (`mustOriginalKeysOf`) — what the export writes once the store
 *  holds Parallel Scenarios. */
export function withoutMustOriginals(
    entries: readonly PlaybookEntry[],
    originalKeys: ReadonlySet<string>
): { kept: PlaybookEntry[]; dropped: PlaybookRefusal[] } {
    const kept: PlaybookEntry[] = [];
    const dropped: PlaybookRefusal[] = [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.source.kind === "must-tier") {
            dropped.push({
                verdictId: entry.verdictId,
                refused:
                    "a must-tier entry: every original is held out once Parallel Scenarios are in the store (issue #13803)",
            });
        } else if (originalKeys.has(scenarioKeyOf(entry.position))) {
            dropped.push({
                verdictId: entry.verdictId,
                refused:
                    "its position is a must entry's own: every original is held out once Parallel Scenarios are in the store (issue #13803)",
            });
        } else {
            kept.push(entry);
        }
    }
    return { kept, dropped };
}

/** Whether `entries` hold a Parallel Scenario: the store asks for the
 *  originals to stay out. */
export function holdsParallelScenarios(
    entries: readonly Pick<PlaybookEntry, "source">[]
): boolean {
    return entries.some((e) => e.source.kind === "parallel");
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
