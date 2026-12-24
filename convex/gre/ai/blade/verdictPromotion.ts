// The engine half of `bun run verdicts:validate` and `bun run verdicts:promote`
// (issue #3583, PRD #3574, ADR 0128 §7).
//
// WHY IT IS NOT IN THE SCRIPT. Rebuilding a verdict's position and fitting the
// weights both reach the blade builder, and through it `convex/game.ts` and
// `lib.dom` — which a `scripts/` entry cannot import without reddening the
// scripts type-check. So the script does the store I/O and the writes, and
// hands a snapshot to this step through the blade vitest config
// (`__tests__/verdict-promotion.spec.ts`): the shape `bun run fit:weights`
// already has.
//
// WHAT A PROMOTION COMPUTES IS WHAT THE GUARD COMPUTES. The corpus is the
// blade registry's verdicts followed by the lock's (`lockedVerdictCorpus`),
// the pairs are built at `FIT_BASE_EVAL_WEIGHTS`, the fit reads their fit side
// (`heldOut.ts`) and starts there — the exact pipeline `weightFit.bot.test.ts`
// re-runs. The weights this writes are therefore the weights that guard
// demands of the lock it writes, and a lock committed without them is red.

import { DEFAULT_EVAL_WEIGHTS, FIT_BASE_EVAL_WEIGHTS } from "../evalWeights";
import {
    FITTABLE_WEIGHT_KEYS,
    collectVerdictReport,
    formatHeldOutEvalAgreement,
    formatTimingSection,
    heldOutEvalAgreement,
    evalPairsOf,
    fitInputPairs,
    fitWeights,
    formatPromotionReport,
    formatStoreValidation,
    formatVerdictQuarantine,
    lockedVerdictCorpus,
    minimalPairFitOutcomes,
    parseVerdictLock,
    planPromotion,
    planExam,
    planSeal,
    formatSealReport,
    formatExamReport,
    formatTesterQuality,
    rewriteDefaultEvalWeights,
    serializeVerdictLock,
    testPositionKeysOf,
    testerQualityOf,
    validateStoreObjects,
    verdictsFromRegistry,
    weightValue,
    type StoreObject,
    type StoreValidation,
    type TesterFitReport,
    type Verdict,
    type VerdictAuthorAlias,
    type VerdictPromotionInput,
    type VerdictPromotionOutput,
    advancePromotionStreaks,
    formatAdmissionProposal,
    parseAdmissionConfig,
    parsePromotionStreakLedger,
    proposeAdmissionCandidates,
    registryContestedKeys,
    searchVerdict,
    serializePromotionStreakLedger,
    streaksOverLock,
    verdictsFromLock,
    formatLockReadings,
    parseReferenceJudgeConfig,
    personsOf,
    referenceJudgeOf,
    createEvalPairsMemo,
    fittableWeightsEqual,
    fittedWeightsLag,
    readFittedWeights,
    type EvalPairsMemo,
    type PromotionStreaks,
    type RegistryVerdicts,
    type StoredVerdictPayload,
    type VerdictLock,
    type WeightFitResult,
} from "../verdicts";
import {
    decodeAliasObject,
    verdictIdOfObjectName,
} from "../../../verdictStore";
import { BLADE_SCENARIOS } from "./registry";
import type { BladeScenario } from "./types";

const decodeObjects = (
    objects: VerdictPromotionInput["verdictObjects"]
): StoreObject[] =>
    objects.map(({ name, base64 }) => ({
        name,
        bytes: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
    }));

/** A verdict's position rebuilds and still offers its judged candidates —
 *  asked of the Eval Pair bridge itself, so "rebuilds" means "yields pairs". */
const rebuildCheckWith =
    (memo: EvalPairsMemo | undefined) =>
    (verdict: Verdict): string | null =>
        evalPairsOf(verdict, FIT_BASE_EVAL_WEIGHTS, memo).error ?? null;

/**
 * Classify a store snapshot; for a promotion, also plan the lock, fit the
 * corpus it names and render the report and the rewritten weights.
 *
 * Throws when the promoted corpus does not rebuild in full — the guard would
 * refuse that lock, so no command may produce one.
 */
export function runVerdictPromotionStep(
    input: VerdictPromotionInput,
    scenarios: readonly BladeScenario[] = BLADE_SCENARIOS,
    /** A caller walking the same corpus beside the step (a test) shares its
     *  memo, so the step's walks at the prior read the caller's probes. */
    memo?: EvalPairsMemo
): VerdictPromotionOutput {
    const validation = validateStoreObjects(
        decodeObjects(input.verdictObjects),
        decodeObjects(input.attestationObjects),
        rebuildCheckWith(memo),
        verdictsFromRegistry(scenarios).verdicts,
        // An admin's resolutions (issue #3582): a resolved position enters the
        // lock through its accepted verdict and no other.
        decodeObjects(input.resolutionObjects ?? [])
    );
    const validationText = formatStoreValidation(validation);
    if (input.mode === "validate") {
        return { mode: "validate", text: validationText };
    }
    if (input.mode === "testers") {
        return {
            mode: "testers",
            text: testersText(input, validation, scenarios),
        };
    }

    if (input.mode === "seal") {
        return sealStep(input, validation, scenarios);
    }
    if (input.mode === "exam") {
        return examStep(input, validation, validationText, scenarios, memo);
    }

    const current = input.lock === null ? null : parseVerdictLock(input.lock);
    const referenceJudge = parseReferenceJudgeConfig(input.referenceJudge);
    const plan = planPromotion(
        current,
        validation,
        referenceJudgeIn(input, validation, referenceJudge)
    );
    const committedLedger =
        input.streakLedger == null
            ? null
            : parsePromotionStreakLedger(input.streakLedger);
    if (plan.noop) {
        // Not a Promotion: the ledger is read over the committed lock, never
        // advanced.
        return {
            mode: "promote",
            noop: true,
            text: [
                validationText,
                "",
                `nothing to promote — the lock already names every promotable verdict (${plan.lock.verdictIds.length}) under pack ${plan.lock.packHash}; nothing rewritten`,
                "",
                admissionText(
                    input,
                    validation,
                    verdictsFromLock(plan.lock, plan.entries),
                    streaksOverLock(committedLedger, current)
                ),
            ].join("\n"),
        };
    }

    const corpus = lockedVerdictCorpus(plan.lock, plan.entries, scenarios);
    const testPositions = testPositionKeysOf(scenarios);
    const before = collectVerdictReport(corpus.verdicts, {
        gaps: corpus.gaps,
        weights: FIT_BASE_EVAL_WEIGHTS,
        testPositions,
        memo,
    });
    if (before.errors.length > 0) {
        throw new Error(
            `the promoted corpus does not rebuild, so no lock over it could pass the guard:\n${before.errors
                .map((e) => `  ${e.verdictId}: ${e.error}`)
                .join("\n")}`
        );
    }
    // The fit reads the fit side of the held-out split only (issue #3981):
    // the held-out side's pairs never reach `fitWeights`. Everything else
    // below — the re-derived report, Minimal Pairs — reads the whole corpus.
    const result = fitWeights(
        fitInputPairs(before.pairs, corpus.verdicts, testPositions),
        FIT_BASE_EVAL_WEIGHTS
    );
    // The report's pairs are RE-DERIVED at the fitted vector, as
    // `bun run fit:weights` does: the fit's own `predicted` is first-order.
    const after = collectVerdictReport(corpus.verdicts, {
        gaps: corpus.gaps,
        weights: result.weights,
        testPositions,
        memo,
    });
    const added = new Set(plan.added);
    // A Promotion advances the streak ledger over the RE-DERIVED pairs: a
    // locked verdict with any pair the fitted weights leave unsatisfied
    // restarts at 0 (issue #3985).
    const advanced = advancePromotionStreaks(
        committedLedger,
        current,
        plan.lock,
        new Set(after.violated.map((p) => p.verdictId))
    );

    const text = [
        validationText,
        "",
        formatVerdictQuarantine(validation.quarantine),
        "",
        formatPromotionReport({
            plan,
            lockedBefore: current?.verdictIds.length ?? 0,
            newPairs: after.pairs.filter((p) => added.has(p.verdictId)),
            unsatisfied: after.violated,
            // Read against the RE-DERIVED `after` pairs, the engine-real
            // number — never the fit's own first-order `outcomes` (`fit.ts`
            // header, decision 1; `after`'s own comment a few lines up).
            minimalPairs: minimalPairFitOutcomes(
                corpus.verdicts,
                after.pairs,
                testPositions
            ),
            movement: FITTABLE_WEIGHT_KEYS.map((key) => ({
                key,
                committed: weightValue(DEFAULT_EVAL_WEIGHTS, key),
                fitted: weightValue(result.weights, key),
            })),
        }),
        "",
        formatTimingSection(after),
        "",
        formatLockReadings(plan.lock.readings, referenceJudge),
        "",
        // Re-derived at the FITTED vector, read on the side the fit never saw.
        formatHeldOutEvalAgreement(
            heldOutEvalAgreement(after, corpus.verdicts, testPositions)
        ),
        "",
        admissionText(
            input,
            validation,
            corpus.verdicts.filter((v) => v.source === "store"),
            {
                streaks: new Map(Object.entries(advanced.ledger.streaks)),
                reset: advanced.reset,
            }
        ),
    ].join("\n");

    return {
        mode: "promote",
        noop: false,
        text,
        lock: plan.lock,
        lockText: serializeVerdictLock(plan.lock),
        evalWeightsSource: rewriteDefaultEvalWeights(
            input.evalWeightsSource,
            result
        ),
        streakLedgerText: serializePromotionStreakLedger(advanced.ledger),
    };
}

/** The exam report's line when the committed weights are not the fit of the
 *  committed lock: information, never a refusal (issue #13849). */
export const WEIGHTS_LAG_NOTE =
    "note: the committed weights are not the fit of the committed lock — `derive:sync` refits them on the base; the held-out block below is read at the fit";

/** The seal (`planSeal`, issue #13801): no pack, no fit, no reading. */
function sealStep(
    input: VerdictPromotionInput,
    validation: StoreValidation,
    scenarios: readonly BladeScenario[]
): VerdictPromotionOutput {
    if (input.lock === null) {
        throw new Error("no committed Verdict Lock — nothing to seal beside");
    }
    const plan = planSeal(
        parseVerdictLock(input.lock),
        validation,
        testPositionKeysOf(scenarios)
    );
    const text = formatSealReport(plan);
    return plan.noop
        ? { mode: "seal", noop: true, text }
        : {
              mode: "seal",
              noop: false,
              text,
              lockText: serializeVerdictLock(plan.lock),
          };
}

/**
 * `bun run verdicts:exam` (ADR 0186 Decision 7, issue #10851): widen the lock
 * on the exam side only. The proof that the rule side is invisible to the
 * fit: the fit over the widened lock IS the fit over the committed lock, both
 * re-run here in one process on one memo; anything else throws and nothing is
 * written. Never the committed weights' bytes (issue #13849): they are
 * base-owned derived state that may lag the lock, and the fit reads them on
 * paths that never take the fit base, so a refit moves the next fit. A lag is
 * reported, never refused. The held-out agreement block is read at the fit,
 * over the whole exam.
 */
function examStep(
    input: VerdictPromotionInput,
    validation: StoreValidation,
    validationText: string,
    scenarios: readonly BladeScenario[],
    memo: EvalPairsMemo = createEvalPairsMemo()
): VerdictPromotionOutput {
    const current = input.lock === null ? null : parseVerdictLock(input.lock);
    const testPositions = testPositionKeysOf(scenarios);
    const referenceJudge = parseReferenceJudgeConfig(input.referenceJudge);
    const plan = planExam(
        current,
        validation,
        testPositions,
        referenceJudgeIn(input, validation, referenceJudge)
    );
    const lockedBefore = current?.verdictIds.length ?? 0;
    if (plan.noop) {
        return {
            mode: "exam",
            noop: true,
            text: [
                validationText,
                "",
                formatExamReport(plan, lockedBefore),
                "",
                "nothing to put on the exam side — the lock already names every promotable verdict it can hold out; nothing rewritten",
            ].join("\n"),
        };
    }
    const corpus = lockedVerdictCorpus(plan.lock, plan.entries, scenarios);
    const result = fitOverCorpus(corpus, testPositions, memo, "widened");
    const committed = fitOverCorpus(
        current === null
            ? verdictsFromRegistry(scenarios)
            : lockedVerdictCorpus(
                  current,
                  lockedPayloadsOf(input, current),
                  scenarios
              ),
        testPositions,
        memo,
        "committed"
    );
    if (!fittableWeightsEqual(result.weights, committed.weights)) {
        throw new Error(
            "the fit over the widened lock is not the fit over the committed lock — the exam side must be invisible to the fit (issue #10851); nothing written"
        );
    }
    // The refit check's measure (`bot:refit --check`): a refit's own jitter
    // is no lag.
    const lags =
        fittedWeightsLag(
            readFittedWeights(input.evalWeightsSource, FIT_BASE_EVAL_WEIGHTS),
            result.weights
        ).length > 0;
    const after = collectVerdictReport(corpus.verdicts, {
        gaps: corpus.gaps,
        weights: result.weights,
        testPositions,
        memo,
    });
    return {
        mode: "exam",
        noop: false,
        text: [
            validationText,
            "",
            formatExamReport(plan, lockedBefore),
            "",
            ...(lags ? [WEIGHTS_LAG_NOTE, ""] : []),
            formatHeldOutEvalAgreement(
                heldOutEvalAgreement(after, corpus.verdicts, testPositions)
            ),
        ].join("\n"),
        lock: plan.lock,
        lockText: serializeVerdictLock(plan.lock),
    };
}

/** The Weight Fit over `corpus`'s fit side, its pairs built at the fit base.
 *  Throws when the corpus does not rebuild: no fit over it can be read. */
function fitOverCorpus(
    corpus: RegistryVerdicts,
    testPositions: ReadonlySet<string>,
    memo: EvalPairsMemo,
    which: "widened" | "committed"
): WeightFitResult {
    const before = collectVerdictReport(corpus.verdicts, {
        gaps: corpus.gaps,
        weights: FIT_BASE_EVAL_WEIGHTS,
        testPositions,
        memo,
    });
    if (before.errors.length > 0) {
        throw new Error(
            `the ${which} corpus does not rebuild, so no lock over it could pass the guard:\n${before.errors
                .map((e) => `  ${e.verdictId}: ${e.error}`)
                .join("\n")}`
        );
    }
    return fitWeights(
        fitInputPairs(before.pairs, corpus.verdicts, testPositions),
        FIT_BASE_EVAL_WEIGHTS
    );
}

/** The payloads `lock` names, from the snapshot's verdict objects. The lock
 *  reader re-hashes each against its id. */
function lockedPayloadsOf(
    input: VerdictPromotionInput,
    lock: VerdictLock
): StoredVerdictPayload[] {
    const locked = new Set(lock.verdictIds);
    return decodeObjects(input.verdictObjects).flatMap(({ name, bytes }) => {
        const verdictId = verdictIdOfObjectName(name);
        if (verdictId === null || !locked.has(verdictId)) return [];
        try {
            return [
                {
                    verdictId,
                    payload: JSON.parse(new TextDecoder().decode(bytes)),
                },
            ];
        } catch (error) {
            throw new Error(
                `${name}: the lock names it, but it is not JSON (${error instanceof Error ? error.message : String(error)})`
            );
        }
    });
}

/**
 * The fit report over the committed lock: which locked verdicts have a pair
 * the committed weights leave unsatisfied. Re-derived with the guard's own
 * corpus (`lockedVerdictCorpus`) at the committed `DEFAULT_EVAL_WEIGHTS` —
 * the weights that guard proves ARE the fit over the fit side of this lock
 * (`heldOut.ts`) — so the count is never a tally kept beside the lock that
 * could drift from it. A held-out verdict is still read here: the fit never
 * saw it, so "unsatisfied" is all this count can say of it. The locked
 * payloads come from the snapshot's verdict objects and are re-hashed against
 * their ids by the lock reader. `null` when no lock is committed.
 */
function fitReportOverLock(
    input: VerdictPromotionInput,
    scenarios: readonly BladeScenario[]
): TesterFitReport | null {
    if (input.lock === null) return null;
    const lock = parseVerdictLock(input.lock);
    const locked = new Set(lock.verdictIds);
    const corpus = lockedVerdictCorpus(
        lock,
        lockedPayloadsOf(input, lock),
        scenarios
    );
    const report = collectVerdictReport(corpus.verdicts, {
        gaps: corpus.gaps,
        weights: DEFAULT_EVAL_WEIGHTS,
        testPositions: testPositionKeysOf(scenarios),
    });
    if (report.errors.length > 0) {
        throw new Error(
            `the locked corpus does not rebuild, so there is no fit report to read:\n${report.errors
                .map((e) => `  ${e.verdictId}: ${e.error}`)
                .join("\n")}`
        );
    }
    return {
        lock,
        unsatisfiedVerdictIds: [
            ...new Set(
                report.violated
                    .map((pair) => pair.verdictId)
                    // The blade registry's verdicts are code, attested by no one.
                    .filter((id) => locked.has(id))
            ),
        ],
    };
}

/** The Reference Judge predicate over the snapshot: the configured authors,
 *  joined to their people through the snapshot's aliases. */
function referenceJudgeIn(
    input: VerdictPromotionInput,
    validation: StoreValidation,
    configured: readonly string[]
): (author: string) => boolean {
    const authors = configured.concat(
        validation.quarantine.promotable.flatMap((v) =>
            v.attestations.map((a) => a.author)
        ),
        validation.quarantine.resolved.flatMap((r) =>
            r.accepted === null
                ? []
                : r.accepted.attestations.map((a) => a.author)
        )
    );
    const persons = personsOf(authors, decodeAliases(input).aliases);
    return referenceJudgeOf(configured, (a) => persons.get(a) ?? a);
}

/** The snapshot's author aliases. An alias that does not read joins nothing
 *  — two authors stay two people, the direction that never merges strangers
 *  — and is listed. */
function decodeAliases(input: VerdictPromotionInput): {
    aliases: VerdictAuthorAlias[];
    problems: string[];
} {
    const aliases: VerdictAuthorAlias[] = [];
    const problems: string[] = [];
    const entries = decodeObjects(input.aliasObjects ?? []);
    for (let i = 0; i < entries.length; i++) {
        const { name, bytes } = entries[i];
        try {
            aliases.push(decodeAliasObject(name, bytes));
        } catch (error) {
            problems.push(
                `  ${name}\n    ${error instanceof Error ? error.message : String(error)}`
            );
        }
    }
    return { aliases, problems };
}

/**
 * The Admission Candidates section a promotion appends (issue #3985): the
 * proposer over the store verdicts `lock` names, at the streaks the ledger
 * holds for it, each candidate searched by the whole Bot at the config's
 * budget. Reads; writes nothing — the caller writes the ledger it advanced.
 */
function admissionText(
    input: VerdictPromotionInput,
    validation: StoreValidation,
    lockedVerdicts: readonly Verdict[],
    streaks: PromotionStreaks
): string {
    const config = parseAdmissionConfig(input.admission);
    const { aliases, problems } = decodeAliases(input);
    const locked = new Set(lockedVerdicts.map((v) => v.id));
    const byId = new Map(lockedVerdicts.map((v) => [v.id, v]));
    const proposal = proposeAdmissionCandidates({
        verdicts: validation.quarantine.promotable.filter((v) =>
            locked.has(v.verdictId)
        ),
        contestedPositionKeys: new Set([
            ...validation.quarantine.contested.map((c) => c.positionKey),
            // A resolved position WAS contested: "never Contested" outlives
            // the resolution that let its accepted verdict into the lock.
            ...validation.quarantine.resolved.map((r) => r.positionKey),
            ...registryContestedKeys(validation),
        ]),
        aliases,
        streaks: streaks.streaks,
        streakReset: streaks.reset,
        config,
        search: (verdictId, budget) =>
            searchVerdict(byId.get(verdictId)!, budget),
    });
    return [formatAdmissionProposal(proposal)]
        .concat(
            problems.length > 0
                ? ["", `alias problems: ${problems.length}`].concat(problems)
                : []
        )
        .join("\n");
}

/** What `bun run verdicts:testers` prints (issue #3585). An alias that does
 *  not read joins nothing — two authors stay two people, the direction that
 *  never merges strangers — and is listed. */
function testersText(
    input: VerdictPromotionInput,
    validation: StoreValidation,
    scenarios: readonly BladeScenario[]
): string {
    const { aliases, problems } = decodeAliases(input);
    // A store verdict the blade registry judges differently is held out of the
    // lock as `contested` while the store-only quarantine calls it promotable.
    const report = testerQualityOf(
        validation.quarantine,
        aliases,
        fitReportOverLock(input, scenarios),
        registryContestedKeys(validation)
    );
    // An attestation or resolution that does not read changes who gave what,
    // so its count is printed beside the numbers it moved.
    const unread = [
        `attestation problems: ${validation.attestationProblems.length}`,
        `resolution problems: ${validation.resolutionProblems.length}`,
    ];
    return [formatTesterQuality(report), ""]
        .concat(
            unread,
            problems.length > 0
                ? ["", `alias problems: ${problems.length}`].concat(problems)
                : []
        )
        .join("\n");
}
