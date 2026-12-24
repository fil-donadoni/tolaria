// Validation and promotion: how the Verdict Store becomes the Verdict Lock
// (issue #3583, PRD #3574, ADR 0128 §4 / §6 / §7).
//
// THE STORE HOLDS EVERYTHING; THE LOCK HOLDS WHAT IS PROMOTABLE. A verdict
// object is promotable when it is INTEGRAL — its name is its content, the
// loader accepts it, its position rebuilds and still offers its candidates —
// and UNCONFLICTED: at least one explicit attestation, and no other explicit
// judgement at its position key — and, for a Conditional Verdict, PAIRED: the
// right-hand half of its Minimal Pair is promotable beside it, and the two
// enter together or not at all (ADR 0148, `minimalPair.ts`). Everything else
// stays in the store, and
// `verdicts:validate` says, per object, exactly which of those it failed.
// Nothing here is a judgement about whether a verdict is RIGHT: that is the
// fit report's to surface (ADR 0124 §3), and a human's to read.
//
// "INTEGRAL" IS DECIDED BY THE CODE THAT WILL LOAD IT. The name/content check
// is `decodeVerdictObject`, the parse/upcast/re-hash is `verdictsFromLock`
// itself — so a promotable verdict is one a lock naming it loads, not one a
// second restatement of the loader believed would. The position check is
// injected (`VerdictRebuildCheck`): it needs the engine, and this module is
// imported by the promotion script, whose type-check must not reach the blade
// builder (`scripts/lib/verdict-pack-cache.ts` says why).
//
// THE LOCK GROWS BY APPENDING. A promotion keeps the verdicts the committed
// lock already names, in their order, and appends the new ones sorted by id —
// so its diff is exactly the delta a reviewer reads. A locked verdict that is
// no longer promotable (a later judgement contests it, the engine no longer
// rebuilds its position) is DROPPED and reported: the guard would red on it
// either way, and quarantine applies to a locked verdict as much as to a new
// one (ADR 0128 §6). A locked id the store holds NO object for is not dropped
// but refused — the store is append-only, so that is a broken listing, never
// a corpus change.
//
// RE-RUNNING IS A NO-OP. Same promotable set, same order, same pack text,
// same hash: `noop`, and the runner rewrites nothing.
//
// Pure: no store, no clock. The runner's engine step
// (`convex/gre/ai/blade/verdictPromotion.ts`) binds the rebuild check and the
// fit; `scripts/lib/verdict-promotion-run.ts` does the store I/O and the
// writes.

import {
    decodeAttestationObject,
    decodeResolutionObject,
    decodeVerdictObject,
    verdictIdOfObjectName,
    verdictObjectName,
} from "../../../verdictStore";
import {
    positionKeyOf,
    scenarioKeyOf,
    verdictIdOf,
    type VerdictJudgement,
} from "./identity";
import {
    serializeVerdictLock,
    verdictsFromLock,
    type StoredVerdictPayload,
    type ExamCorrection,
    type VerdictLock,
} from "./lockSource";
import {
    formatMinimalPairSection,
    minimalPairTally,
    type MinimalPairFitOutcome,
} from "./fit";
import { currentAttestations } from "./currentAttestation";
import { withoutLaneFixtures } from "./laneFixture";
import { judgementSplitRefusals, verdictSidesOf } from "./heldOut";
import { minimalPairStandings } from "./minimalPair";
import { encodeVerdictPack } from "./pack";
import {
    quarantineContestedPositions,
    type VerdictQuarantine,
} from "./quarantine";
import { RETIRED_VERDICTS } from "./retired";
import { sha256Hex } from "./sha256";
import { readingOfAttestations } from "./grade";
import type {
    Verdict,
    VerdictAttestation,
    VerdictReading,
    VerdictResolution,
} from "./types";

/** Where the committed fitted literal (`FITTED_EVAL_WEIGHTS`, spread into
 *  `DEFAULT_EVAL_WEIGHTS`) lives, relative to the repo root — the file a
 *  promotion rewrites beside the lock, and a derived path the base writes
 *  (`derive:sync`, issue #7653). */
export const EVAL_WEIGHTS_PATH = "convex/gre/ai/fittedEvalWeights.ts";

/** The environment variables the promotion script hands its engine step's
 *  input and output file paths through (`verdict-promotion.spec.ts`). */
export const VERDICT_PROMOTION_IN_ENV = "VERDICT_PROMOTION_IN";
export const VERDICT_PROMOTION_OUT_ENV = "VERDICT_PROMOTION_OUT";

/** What the script hands the engine step: the committed files it may rewrite
 *  and a snapshot of the store. Bytes travel as base64, so an object that is
 *  not UTF-8 reaches the integrity check as the bytes the store held. */
export type VerdictPromotionInput = {
    /** `testers` is `bun run verdicts:testers` (issue #3585): read-only, like
     *  `validate`, plus the fit report over the committed lock. */
    mode: "validate" | "promote" | "testers" | "exam" | "seal";
    /** The committed lock file's contents, `null` when there is none. */
    lock: string | null;
    /** The contents of `EVAL_WEIGHTS_PATH`. */
    evalWeightsSource: string;
    verdictObjects: { name: string; base64: string }[];
    attestationObjects: { name: string; base64: string }[];
    /** `resolutions/…` objects (issue #3582). Optional so a snapshot taken
     *  before resolutions existed still reads as "none given". */
    resolutionObjects?: { name: string; base64: string }[];
    /** `aliases/…` objects (issue #3585) — read for `testers`, and for
     *  `promote`'s Admission Candidates (issue #3985). */
    aliasObjects?: { name: string; base64: string }[];
    /** The committed Promotion streak ledger's contents
     *  (`PROMOTION_STREAK_PATH`), `null` when there is none — `promote`
     *  only (issue #3985). */
    streakLedger?: string | null;
    /** `tolaria.config.json` § admission, as read — `promote` only; the
     *  engine step validates it (`parseAdmissionConfig`). */
    admission?: unknown;
    /** `tolaria.config.json` § referenceJudge, as read — `promote` only: whose
     *  Verdict Grade the lock's readings take (`grade.ts`). The engine step
     *  validates it (`parseReferenceJudgeConfig`); absent = no one. */
    referenceJudge?: unknown;
};

/** What the engine step hands back. A promotion that is not a no-op carries
 *  BOTH files to write — the lock and the weights are one change. */
export type VerdictPromotionOutput =
    | { mode: "validate"; text: string }
    | { mode: "testers"; text: string }
    | { mode: "promote"; noop: true; text: string }
    | { mode: "exam"; noop: true; text: string }
    | { mode: "seal"; noop: true; text: string }
    | {
          /** `bun run verdicts:seal` (issue #13801): only `sealedIds` moves,
           *  so there is no pack to write and no weight to fit. */
          mode: "seal";
          noop: false;
          text: string;
          lockText: string;
      }
    | {
          /** `bun run verdicts:exam` (issue #10851): the lock widens on the
           *  exam side only, so no weight moves and only the lock is written. */
          mode: "exam";
          noop: false;
          text: string;
          lock: VerdictLock;
          lockText: string;
      }
    | {
          mode: "promote";
          noop: false;
          text: string;
          lock: VerdictLock;
          lockText: string;
          evalWeightsSource: string;
          /** The advanced Promotion streak ledger (issue #3985) — written
           *  with the lock and the weights, never without them. */
          streakLedgerText: string;
      };

/** One object as the store listed it. */
export type StoreObject = { name: string; bytes: Uint8Array };

export type VerdictObjectStatus =
    | "promotable"
    | "invalid"
    | "unattested"
    | "implicit-only"
    | "contested"
    | "rejected"
    | "in-registry"
    | "incomplete-pair"
    | "lane-fixture"
    | "retired";

/** One verdict object's classification. `reasons` is empty exactly when the
 *  object is promotable. */
export type VerdictObjectRow = {
    name: string;
    /** `null` when the name is not a verdict object's name at all. */
    verdictId: string | null;
    status: VerdictObjectStatus;
    reasons: string[];
};

export type StoreValidation = {
    /** One per verdict object, sorted by name. */
    rows: VerdictObjectRow[];
    /** Attestation objects that attest nothing a verdict object carries:
     *  unreadable, or naming a verdict the store has no object for. An
     *  attestation of an INVALID verdict is not listed — its verdict's row
     *  already says why neither counts. */
    attestationProblems: { name: string; reason: string }[];
    /** Resolution objects that could not be read (issue #3582). A resolution
     *  that is not read decides nothing, so its position stays contested. */
    resolutionProblems: { name: string; reason: string }[];
    /** The promotable verdicts' payloads, sorted by id. */
    promotable: StoredVerdictPayload[];
    /** The retired verdicts' payloads (`RETIRED_VERDICTS`), sorted by id:
     *  never promotable, kept so the exam step can carry a fit-side one in
     *  the lock until a Promotion drops it. */
    retired: StoredVerdictPayload[];
    /** The classification of every integral verdict — the contested-position
     *  metric a promotion prints. */
    quarantine: VerdictQuarantine<VerdictJudgement>;
};

/** `null` when the verdict's position rebuilds and yields its pairs, otherwise
 *  why not. */
export type VerdictRebuildCheck = (verdict: Verdict) => string | null;

/** A lock-shaped placeholder for asking the loader about ONE payload: the
 *  loader parses `packHash` and never checks it (`lockSource.ts`). */
const UNCHECKED_PACK_HASH = "0".repeat(64);

const message = (error: unknown): string =>
    error instanceof Error ? error.message : String(error);

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const UNATTESTED_REASON =
    "no attestation — a verdict nobody attested never enters the lock (ADR 0128 §4)";
const IMPLICIT_REASON =
    'attested only implicitly — "the move chosen" is never fitted as "the move that is right" (ADR 0128 §11)';

type Readable =
    | { verdictId: string; judgement: VerdictJudgement }
    | { verdictId: string | null; reason: string };

function readVerdictObject(
    object: StoreObject,
    rebuild: VerdictRebuildCheck
): Readable {
    const verdictId = verdictIdOfObjectName(object.name);
    if (verdictId === null) {
        return {
            verdictId: null,
            reason: "not a verdict object name (verdicts/v1-<sha256>.json)",
        };
    }
    let judgement: VerdictJudgement;
    let verdict: Verdict;
    try {
        judgement = decodeVerdictObject(object.name, object.bytes);
        [verdict] = verdictsFromLock(
            { verdictIds: [verdictId], packHash: UNCHECKED_PACK_HASH },
            [{ verdictId, payload: judgement }]
        );
    } catch (error) {
        return { verdictId, reason: message(error) };
    }
    let stale: string | null;
    try {
        stale = rebuild(verdict);
    } catch (error) {
        stale = message(error);
    }
    return stale === null
        ? { verdictId, judgement }
        : { verdictId, reason: stale };
}

/**
 * Classify every verdict object in a store listing, with the attestations
 * listed beside them. Never throws on an object: whatever is wrong with one is
 * its row's reason.
 *
 * `registry` is the corpus's other, permanent half — the blade registry's
 * verdicts, which every fit reads beside the lock and no promotion can
 * quarantine (they are code). A store verdict is judged against them too: the
 * same judgement is already fitted, so locking it would state its constraint
 * twice (ADR 0128 §4); a different answer at a registry position is a
 * contested position, and fitting it would carry that disagreement into the
 * weights as an unsatisfiable pair (ADR 0128 §6). Neither is promotable.
 */
export function validateStoreObjects(
    verdictObjects: readonly StoreObject[],
    attestationObjects: readonly StoreObject[],
    rebuild: VerdictRebuildCheck,
    registry: readonly Verdict[] = [],
    resolutionObjects: readonly StoreObject[] = [],
    retiredVerdicts: ReadonlyMap<string, string> = RETIRED_VERDICTS
): StoreValidation {
    // Attestations first, so the check:ui lane's fixtures that leaked before
    // the outbox refused them (issue #4905) are known before any verdict is
    // rebuilt: a fixture is never corpus, and a verdict only fixtures attest
    // is set aside unread rather than judged — or reported invalid.
    const decoded: VerdictAttestation[] = [];
    const nameOf = new Map<VerdictAttestation, string>();
    const attestationProblems: StoreValidation["attestationProblems"] = [];
    const objectList = attestationObjects
        .slice()
        .sort((a, b) => byString(a.name, b.name));
    for (let i = 0; i < objectList.length; i++) {
        const object = objectList[i];
        try {
            const attestation = decodeAttestationObject(
                object.name,
                object.bytes
            );
            decoded.push(attestation);
            nameOf.set(attestation, object.name);
        } catch (error) {
            attestationProblems.push({
                name: object.name,
                reason: message(error),
            });
        }
    }
    // Each author's word as it stands: the newest of their revisions (ADR
    // 0128 §4) — an earlier grade is history, never a second attestation.
    const { attestations: realAttestations, fixtureOnlyVerdictIds } =
        withoutLaneFixtures(currentAttestations(decoded));

    const rows: VerdictObjectRow[] = [];
    const readable = new Map<string, VerdictJudgement>();
    const invalidIds = new Set<string>();
    const objectList2 = verdictObjects
        .slice()
        .sort((a, b) => byString(a.name, b.name));
    for (let i = 0; i < objectList2.length; i++) {
        const object = objectList2[i];
        const fixtureId = verdictIdOfObjectName(object.name);
        if (fixtureId !== null && fixtureOnlyVerdictIds.has(fixtureId)) {
            rows.push({
                name: object.name,
                verdictId: fixtureId,
                status: "lane-fixture",
                reasons: [
                    "attested only by the check:ui lane's fixture — never corpus (issue #4905)",
                ],
            });
            continue;
        }
        const read = readVerdictObject(object, rebuild);
        if ("reason" in read) {
            if (read.verdictId !== null) invalidIds.add(read.verdictId);
            rows.push({
                name: object.name,
                verdictId: read.verdictId,
                status: "invalid",
                reasons: [read.reason],
            });
        } else {
            readable.set(read.verdictId, read.judgement);
        }
    }

    // Retired verdicts (issue #13839) leave before the quarantine, so one
    // never keeps a position contested; their attestations go with them.
    const retired: StoredVerdictPayload[] = [];
    const readableIds = [...readable.keys()].sort(byString);
    for (let i = 0; i < readableIds.length; i++) {
        const verdictId = readableIds[i];
        const why = retiredVerdicts.get(verdictId);
        if (why === undefined) continue;
        retired.push({ verdictId, payload: readable.get(verdictId)! });
        readable.delete(verdictId);
        rows.push({
            name: verdictObjectName(verdictId),
            verdictId,
            status: "retired",
            reasons: [`retired — ${why}`],
        });
    }
    const retiredIds = new Set(retired.map((e) => e.verdictId));

    const attestations: VerdictAttestation[] = [];
    const attestationList = realAttestations;
    for (let i = 0; i < attestationList.length; i++) {
        const attestation = attestationList[i];
        if (readable.has(attestation.verdictId)) {
            attestations.push(attestation);
        } else if (
            !invalidIds.has(attestation.verdictId) &&
            !retiredIds.has(attestation.verdictId)
        ) {
            attestationProblems.push({
                name: nameOf.get(attestation) as string,
                reason: `attests ${attestation.verdictId}, which the store holds no verdict object for`,
            });
        }
    }

    // An admin's resolutions (issue #3582, ADR 0128 §6). A resolution that
    // does not read is a problem, never a guess: its position simply stays
    // contested, the direction that keeps a judgement out of the lock.
    const resolutions: VerdictResolution[] = [];
    const resolutionProblems: StoreValidation["resolutionProblems"] = [];
    const objectList3 = resolutionObjects
        .slice()
        .sort((a, b) => byString(a.name, b.name));
    for (let i = 0; i < objectList3.length; i++) {
        const object = objectList3[i];
        try {
            resolutions.push(decodeResolutionObject(object.name, object.bytes));
        } catch (error) {
            resolutionProblems.push({
                name: object.name,
                reason: message(error),
            });
        }
    }

    const quarantine = quarantineContestedPositions(
        [...readable.values()],
        attestations,
        resolutions
    );
    const row = (
        verdictId: string,
        status: VerdictObjectStatus,
        reasons: string[]
    ): VerdictObjectRow => ({
        name: verdictObjectName(verdictId),
        verdictId,
        status,
        reasons,
    });
    const registryById = new Map<string, string>();
    const registryByKey = new Map<string, string[]>();
    for (let i = 0; i < registry.length; i++) {
        const entry = registry[i];
        registryById.set(verdictIdOf(entry), entry.id);
        const key = positionKeyOf(entry);
        registryByKey.set(
            key,
            (registryByKey.get(key) ?? []).concat([entry.id])
        );
    }
    const eligible: typeof quarantine.promotable = [];
    const vList = quarantine.promotable;
    for (let i = 0; i < vList.length; i++) {
        const v = vList[i];
        const same = registryById.get(v.verdictId);
        const rivals = registryByKey.get(v.positionKey);
        if (same !== undefined) {
            rows.push(
                row(v.verdictId, "in-registry", [
                    `already in the corpus as ${same} — one judgement is fitted once, never twice (ADR 0128 §4)`,
                ])
            );
        } else if (rivals !== undefined) {
            rows.push(
                row(v.verdictId, "contested", [
                    `contested — position ${v.positionKey} is judged differently by ${rivals.join(", ")}; the blade registry is code, so resolve it there (ADR 0128 §6)`,
                ])
            );
        } else {
            eligible.push(v);
        }
    }
    // The Minimal Pair filter (ADR 0148), last: over what is otherwise
    // promotable, so a half that is unattested, contested or already in the
    // registry is ABSENT here and leaves its anchor incomplete — "a contested
    // half keeps both out" is this set, not a second rule.
    // The held-out split's refusal (ADR 0148 § Split): a half whose derived
    // board is already judged on the other side forms no pair, so neither it
    // nor its anchor enters the lock.
    const refusals = judgementSplitRefusals(eligible, registry);
    const standings = minimalPairStandings(
        eligible.map((v) => ({
            verdictId: v.verdictId,
            judgement: v.judgement,
            stored: true,
            splitRefusal: refusals.get(v.verdictId),
        }))
    );
    const promotable: typeof quarantine.promotable = [];
    for (let i = 0; i < eligible.length; i++) {
        const v = eligible[i];
        const standing = standings.get(v.verdictId);
        if (standing?.kind === "incomplete") {
            rows.push(row(v.verdictId, "incomplete-pair", [standing.why]));
        } else {
            promotable.push(v);
            rows.push(row(v.verdictId, "promotable", []));
        }
    }
    const vList2 = quarantine.unattested;
    for (let i = 0; i < vList2.length; i++) {
        const v = vList2[i];
        rows.push(row(v.verdictId, "unattested", [UNATTESTED_REASON]));
    }
    const vList3 = quarantine.implicitOnly;
    for (let i = 0; i < vList3.length; i++) {
        const v = vList3[i];
        rows.push(row(v.verdictId, "implicit-only", [IMPLICIT_REASON]));
    }
    const positionList = quarantine.contested;
    for (let i = 0; i < positionList.length; i++) {
        const position = positionList[i];
        const vList4 = position.verdicts;
        for (let j = 0; j < vList4.length; j++) {
            const v = vList4[j];
            const others = position.verdicts
                .filter((o) => o.verdictId !== v.verdictId)
                .map((o) => o.verdictId);
            rows.push(
                row(v.verdictId, "contested", [
                    `contested — position ${position.positionKey} is also judged ${others.join(", ")}; quarantined until a human resolves it (ADR 0128 §6)`,
                ])
            );
        }
    }
    // A rejected verdict is kept, with the resolver's reason: it stays in the
    // store as evidence and never enters the lock (ADR 0128 §6).
    const positionList2 = quarantine.resolved;
    for (let i = 0; i < positionList2.length; i++) {
        const position = positionList2[i];
        const entries = position.rejected;
        for (let j = 0; j < entries.length; j++) {
            const { verdict, reason } = entries[j];
            rows.push(
                row(verdict.verdictId, "rejected", [
                    `rejected by ${position.applied.resolution.author} at position ${position.positionKey}: ${reason}`,
                ])
            );
        }
    }
    rows.sort((a, b) => byString(a.name, b.name));

    return {
        rows,
        attestationProblems,
        resolutionProblems,
        promotable: promotable.map((v) => ({
            verdictId: v.verdictId,
            payload: v.judgement,
        })),
        retired,
        quarantine,
    };
}

/** The position keys where the blade registry judges differently from a
 *  store verdict the store-only quarantine calls promotable: held out of the
 *  lock as `contested` by `validateStoreObjects`, though no two STORE
 *  verdicts disagree there. */
export function registryContestedKeys(
    validation: StoreValidation
): Set<string> {
    const keyOf = new Map(
        validation.quarantine.promotable.map((v) => [
            v.verdictId,
            v.positionKey,
        ])
    );
    return new Set(
        validation.rows
            .filter((r) => r.status === "contested" && r.verdictId !== null)
            .map((r) => keyOf.get(r.verdictId!))
            .filter((key): key is string => key !== undefined)
    );
}

export type PromotionPlan = {
    /** The lock a promotion writes, its `packHash` the sha256 of the pack
     *  text `entries` encode to. */
    lock: VerdictLock;
    /** The locked payloads, in lock order — the pack's lines. */
    entries: StoredVerdictPayload[];
    /** Ids the committed lock did not name, sorted. */
    added: string[];
    /** Ids the committed lock named that are no longer promotable. */
    dropped: { verdictId: string; why: string }[];
    /** Nothing to write: the lock this plan would write is the committed one.
     *  With no committed lock, nothing promotable is a no-op too. */
    noop: boolean;
};

/** The Verdict Grade each promotable verdict is read with (`grade.ts`), from
 *  its attestations — non-clear readings only, keyed by id. A resolved
 *  position's accepted verdict is read from its own attestations, like any
 *  other. */
export function promotionReadings(
    validation: StoreValidation,
    verdictIds: readonly string[],
    isReferenceJudge: (author: string) => boolean
): Record<string, VerdictReading> {
    const attested = new Map(
        validation.quarantine.promotable
            .concat(
                validation.quarantine.resolved.flatMap((r) =>
                    r.accepted === null ? [] : [r.accepted]
                )
            )
            .map((v) => [v.verdictId, v.attestations])
    );
    const out: Record<string, VerdictReading> = {};
    const idList = verdictIds.slice().sort(byString);
    for (let i = 0; i < idList.length; i++) {
        const id = idList[i];
        const reading = readingOfAttestations(
            attested.get(id) ?? [],
            isReferenceJudge
        );
        if (reading !== null) out[id] = reading;
    }
    return out;
}

/** The lock a promotion writes over `current`. Throws when `current` names a
 *  verdict the store listing holds no object for. `isReferenceJudge` says
 *  whose grade a verdict is read with (`grade.ts`); without it no one holds
 *  the role. */
export function planPromotion(
    current: VerdictLock | null,
    validation: StoreValidation,
    isReferenceJudge: (author: string) => boolean = () => false
): PromotionPlan {
    const promotable = new Map(
        validation.promotable.map((entry) => [entry.verdictId, entry])
    );
    const rowById = new Map(
        validation.rows
            .filter((r) => r.verdictId !== null)
            .map((r) => [r.verdictId as string, r])
    );

    const kept: StoredVerdictPayload[] = [];
    const dropped: PromotionPlan["dropped"] = [];
    const verdictIdList = current?.verdictIds ?? [];
    for (let i = 0; i < verdictIdList.length; i++) {
        const verdictId = verdictIdList[i];
        const entry = promotable.get(verdictId);
        if (entry !== undefined) {
            kept.push(entry);
            continue;
        }
        const row = rowById.get(verdictId);
        if (row === undefined) {
            throw new Error(
                `${verdictId}: the committed lock names this verdict, but the store listing holds no object for it — the store is append-only, so the listing is incomplete; nothing is promoted over it`
            );
        }
        dropped.push({ verdictId, why: row.reasons.join("; ") });
    }

    const keptIds = new Set(kept.map((e) => e.verdictId));
    const sealed = new Set(current?.sealedIds ?? []);
    const appended = validation.promotable.filter(
        (e) => !keptIds.has(e.verdictId) && !inSealedUnit(e, sealed)
    );
    const entries = kept.concat(appended);
    const verdictIds = entries.map((e) => e.verdictId);
    const readings = promotionReadings(
        validation,
        verdictIds,
        isReferenceJudge
    );
    // The exam side is carried, never widened nor narrowed by a Promotion:
    // a Verdict held out by rule stays held out (issue #10851); one dropped
    // from the lock leaves the exam with it.
    const examIds = (current?.examIds ?? []).filter((id) => keptIds.has(id));
    const corrections = carriedCorrections(
        current,
        new Set(examIds),
        new Set(verdictIds)
    );
    const lock: VerdictLock = {
        verdictIds,
        packHash: sha256Hex(encodeVerdictPack(entries)),
        ...(Object.keys(readings).length === 0 ? {} : { readings }),
        ...(examIds.length === 0 ? {} : { examIds }),
        ...(Object.keys(corrections).length === 0 ? {} : { corrections }),
        ...(sealed.size === 0 ? {} : { sealedIds: [...sealed] }),
    };
    // A regrade is a change: the fit reads the grade off the lock, so a lock
    // whose readings moved is rewritten even when no id did.
    const noop =
        current === null
            ? entries.length === 0
            : appended.length === 0 &&
              dropped.length === 0 &&
              current.packHash === lock.packHash &&
              serializeVerdictLock(current) === serializeVerdictLock(lock);
    return {
        lock,
        entries,
        added: appended.map((e) => e.verdictId),
        dropped,
        noop,
    };
}

/** The verdict a Minimal Pair unit is keyed by: a half's anchor, else the
 *  verdict itself. */
const unitAnchorOf = (e: StoredVerdictPayload): string =>
    (e.payload as PairedPayload).pairOf?.anchorId ?? e.verdictId;

/** The entry is sealed, or is a half of a sealed unit: either way no corpus
 *  takes it (issue #13801). */
const inSealedUnit = (
    e: StoredVerdictPayload,
    sealed: ReadonlySet<string>
): boolean => sealed.has(e.verdictId) || sealed.has(unitAnchorOf(e));

/** The lock's corrections that still hold: the corrected Verdict is on the
 *  exam side, and the one it replaced has not come back into the lock (a
 *  newer resolution re-accepting it reverses the correction). */
function carriedCorrections(
    current: VerdictLock | null,
    exam: ReadonlySet<string>,
    named: ReadonlySet<string>
): Record<string, ExamCorrection> {
    return Object.fromEntries(
        Object.entries(current?.corrections ?? {}).filter(
            ([id, c]) => exam.has(id) && !named.has(c.replaces)
        )
    );
}

export type SealPlan = {
    /** The committed lock with its `sealedIds` rewritten, nothing else. */
    lock: VerdictLock;
    /** Ids this plan seals, sorted. */
    sealed: string[];
    /** Sealed ids that may no longer be, each with why. */
    unsealed: { verdictId: string; why: string }[];
    /** Verdicts neither locked nor sealed, each with why. */
    skipped: { verdictId: string; why: string }[];
    noop: boolean;
};

/**
 * The seal (issue #13801): every Verdict the exam step would put on today's
 * exam is named in `sealedIds` instead. The candidates ARE `planExam`'s, so
 * the two never disagree on what an exam Verdict is — a conceded Verdict's
 * correction still belongs to today's exam, and a Minimal Pair is sealed
 * whole. A sealed Verdict that is no longer a candidate (contested, retired,
 * now a Test Position) leaves the seal. Ids, pack, exam side and readings are
 * the committed ones: nothing a fit or an exam reads moves.
 */
export function planSeal(
    current: VerdictLock,
    validation: StoreValidation,
    testPositions: ReadonlySet<string>
): SealPlan {
    const { sealedIds: before = [], ...open } = current;
    const exam = planExam(open, validation, testPositions);
    const candidates = new Set(exam.named);
    const was = new Set(before);
    const why = new Map(
        validation.rows
            .filter((row) => row.verdictId !== null)
            .map((row) => [row.verdictId as string, row.reasons.join("; ")])
    );
    for (let i = 0; i < exam.skipped.length; i++) {
        why.set(exam.skipped[i].verdictId, exam.skipped[i].why);
    }
    const sealed = exam.named.filter((id) => !was.has(id)).sort(byString);
    const unsealed = before
        .filter((id) => !candidates.has(id))
        .map((verdictId) => ({
            verdictId,
            why:
                why.get(verdictId) ||
                "the store no longer offers it as an exam Verdict",
        }));
    const sealedIds = exam.named.slice().sort(byString);
    return {
        lock: { ...open, ...(sealedIds.length === 0 ? {} : { sealedIds }) },
        sealed,
        unsealed,
        skipped: exam.skipped,
        noop: sealed.length === 0 && unsealed.length === 0,
    };
}

/** What `verdicts:seal` prints. Counts and ids only: what a sealed Verdict
 *  says stays unread until the exam is opened. */
export function formatSealReport(plan: SealPlan): string {
    const out = [
        `== Sealed Exam (issue #13801) — player Verdicts no fit, Playbook or exam reading sees`,
        `  sealed                 : ${plan.lock.sealedIds?.length ?? 0} verdicts (+${plan.sealed.length}, -${plan.unsealed.length})`,
        `  today's exam           : ${plan.lock.examIds?.length ?? 0} verdicts by rule, unchanged`,
        `\n== verdicts sealed (${plan.sealed.length})`,
        ...plan.sealed.map((id) => `  ${id}`),
    ];
    const lists = [
        ["no longer sealed", plan.unsealed],
        ["left out", plan.skipped],
    ] as const;
    for (let i = 0; i < lists.length; i++) {
        const [title, rows] = lists[i];
        if (rows.length === 0) continue;
        out.push(`\n== ${title} (${rows.length})`);
        out.push(...rows.map((row) => `  ${row.verdictId}\n    ${row.why}`));
    }
    return out.join("\n");
}

/** A locked exam Verdict a Verdict Resolution conceded, with the Verdict
 *  that takes its place. */
type ConcededExamVerdict = {
    replaces: string;
    entry: StoredVerdictPayload;
    resolutionId: string;
    correctedAt: string;
};

/**
 * The locked Verdicts on the exam side, by id — the side every held-out
 * measure reads (`heldOutVerdicts`): named by rule in `examIds`, OR held out
 * by their scenario's hash bucket, each Minimal Pair resolved as one unit and
 * the Test Position override applied (`verdictSidesOf`). The judgements come from
 * every quarantine list, so a locked Verdict a resolution has since rejected
 * still has its side.
 */
function lockedExamSide(
    current: VerdictLock,
    validation: StoreValidation,
    testPositions: ReadonlySet<string>
): Set<string> {
    const rule = new Set(current.examIds ?? []);
    const locked = new Set(current.verdictIds);
    const q = validation.quarantine;
    const judgementOf = new Map<string, VerdictJudgement>();
    const known = [
        ...q.promotable,
        ...q.contested.flatMap((c) => c.verdicts),
        ...q.resolved.flatMap((r) =>
            r.rejected
                .map((x) => x.verdict)
                .concat(r.accepted === null ? [] : [r.accepted])
        ),
        ...q.implicitOnly,
        ...q.unattested,
        ...validation.retired.map((e) => ({
            verdictId: e.verdictId,
            judgement: e.payload as VerdictJudgement,
        })),
    ];
    for (let i = 0; i < known.length; i++) {
        const v = known[i];
        if (locked.has(v.verdictId)) judgementOf.set(v.verdictId, v.judgement);
    }
    const verdicts: Verdict[] = [...judgementOf].map(([id, judgement]) => ({
        ...judgement,
        id,
        author: "",
        createdAt: "",
        source: "store",
        ...(rule.has(id) ? { heldOutByRule: true as const } : {}),
    }));
    const sides = verdictSidesOf(verdicts, testPositions);
    // A rule id with no judgement to place keeps the side the lock wrote; one
    // with a judgement takes the split's (a Test Position burns it fit-side).
    const out = new Set([...rule].filter((id) => !judgementOf.has(id)));
    sides.forEach((side, id) => {
        if (side === "held-out") out.add(id);
    });
    return out;
}

/**
 * Every locked exam Verdict a human conceded (PRD issue #11330 story 3): a
 * resolution applied at its position rejects it and accepts another, which
 * is promotable and not yet locked. Keyed by the conceded id.
 *
 * Only the exam side (`lockedExamSide`: by rule or by hash): dropping a
 * fit-side Verdict moves the weights, which only a Promotion does. Never a
 * Minimal Pair member: the unit's halves stay on one side together (ADR
 * 0148), and a corrected half would leave it.
 */
function concededExamVerdicts(
    current: VerdictLock | null,
    validation: StoreValidation,
    promotable: ReadonlyMap<string, StoredVerdictPayload>,
    exam: ReadonlySet<string>
): Map<string, ConcededExamVerdict> {
    const out = new Map<string, ConcededExamVerdict>();
    if (current === null) return out;
    const locked = new Set(current.verdictIds);
    const resolvedList = validation.quarantine.resolved;
    for (let i = 0; i < resolvedList.length; i++) {
        const position = resolvedList[i];
        const accepted = position.accepted;
        if (accepted === null || locked.has(accepted.verdictId)) continue;
        const entry = promotable.get(accepted.verdictId);
        if (entry === undefined || accepted.judgement.pairOf !== undefined) {
            continue;
        }
        const { resolutionId, resolution } = position.applied;
        for (let j = 0; j < position.rejected.length; j++) {
            const { verdict } = position.rejected[j];
            if (!exam.has(verdict.verdictId)) continue;
            if (verdict.judgement.pairOf !== undefined) continue;
            if (isMinimalPairAnchor(validation, verdict.verdictId)) continue;
            out.set(verdict.verdictId, {
                replaces: verdict.verdictId,
                entry,
                resolutionId,
                correctedAt: new Date(resolution.createdAt ?? 0).toISOString(),
            });
        }
    }
    return out;
}

/** Whether any Verdict the store holds names `verdictId` as its anchor. */
function isMinimalPairAnchor(
    validation: StoreValidation,
    verdictId: string
): boolean {
    const q = validation.quarantine;
    return [
        ...q.promotable,
        ...q.contested.flatMap((c) => c.verdicts),
        ...q.resolved.flatMap((r) => r.rejected.map((x) => x.verdict)),
        ...q.implicitOnly,
        ...q.unattested,
    ].some((v) => v.judgement.pairOf?.anchorId === verdictId);
}

export type ExamPlan = {
    /** The lock the exam step writes: the committed one, with `named`
     *  appended to `verdictIds` AND to `examIds`. */
    lock: VerdictLock;
    /** The locked payloads, in lock order — the pack's lines. */
    entries: StoredVerdictPayload[];
    /** Ids put on the exam side, sorted. */
    named: string[];
    /** Conceded exam Verdicts replaced by this plan, in lock order: the old
     *  id leaves the lock (it stays in the store with its reason), the
     *  corrected one takes its place on the exam side. */
    corrected: { replaces: string; verdictId: string }[];
    /** Locked exam Verdicts whose reading this plan changes, sorted: a
     *  regrade read from their attestations (the review's "both stand"). */
    regraded: string[];
    /** Retired exam Verdicts this plan drops from the lock, in lock order,
     *  each with why (`RETIRED_VERDICTS`, issue #13839). */
    retired: { verdictId: string; why: string }[];
    /** Retired fit-side Verdicts, in lock order: carried unchanged, because
     *  dropping one moves the weights — the next Promotion drops it. */
    retiredFitSide: string[];
    /** Promotable ids left out of the lock, each with why — they wait for a
     *  Promotion. */
    skipped: { verdictId: string; why: string }[];
    /** Nothing to write: no promotable verdict the lock does not name. */
    noop: boolean;
};

type PairedPayload = { pairOf?: { anchorId: string } };

/**
 * The exam step (ADR 0186 Decision 7, issue #10851): every promotable
 * verdict the committed lock does not name enters it ON THE EXAM SIDE —
 * appended to `verdictIds` and named in `examIds` — so the Weight Fit reads
 * exactly what it read before and no weight moves.
 *
 * NOTHING ALREADY LOCKED MOVES. The committed ids, their order, their
 * readings and their sides are kept as they are; a locked verdict that is no
 * longer promotable throws, because dropping it would move the weights, which
 * only a Promotion does. A Minimal Pair enters as one unit or not at all: a
 * half whose anchor is already on a side (locked, or a registry Verdict) is
 * skipped, and so is a unit with a member at a Test Position (`testPositions`,
 * `testPositionKeysOf`) — the override would make it fit-side. Re-running
 * with nothing new is a no-op: idempotent by construction.
 */
export function planExam(
    current: VerdictLock | null,
    validation: StoreValidation,
    testPositions: ReadonlySet<string>,
    isReferenceJudge: (author: string) => boolean = () => false
): ExamPlan {
    const promotable = new Map(
        validation.promotable.map((entry) => [entry.verdictId, entry])
    );
    const rowById = new Map(
        validation.rows
            .filter((r) => r.verdictId !== null)
            .map((r) => [r.verdictId as string, r])
    );
    const lockedIds = current?.verdictIds ?? [];
    const examSide =
        current === null
            ? new Set<string>()
            : lockedExamSide(current, validation, testPositions);
    const conceded = concededExamVerdicts(
        current,
        validation,
        promotable,
        examSide
    );
    const retiredById = new Map(
        validation.retired.map((e) => [e.verdictId, e])
    );
    const kept: StoredVerdictPayload[] = [];
    const corrected: ExamPlan["corrected"] = [];
    const retired: ExamPlan["retired"] = [];
    const retiredFitSide: string[] = [];
    for (let i = 0; i < lockedIds.length; i++) {
        const verdictId = lockedIds[i];
        const entry = promotable.get(verdictId);
        const concession = conceded.get(verdictId);
        const retiredEntry = retiredById.get(verdictId);
        if (retiredEntry !== undefined) {
            if (examSide.has(verdictId)) {
                const why = rowById.get(verdictId)?.reasons.join("; ") ?? "";
                retired.push({
                    verdictId,
                    why: why.replace(/^retired — /, ""),
                });
            } else {
                kept.push(retiredEntry);
                retiredFitSide.push(verdictId);
            }
            continue;
        }
        if (entry === undefined && concession !== undefined) {
            // The corrected Verdict takes the conceded one's place, in its
            // slot: the order of everything else is untouched.
            kept.push(concession.entry);
            corrected.push({
                replaces: verdictId,
                verdictId: concession.entry.verdictId,
            });
            continue;
        }
        if (entry === undefined) {
            const why =
                rowById.get(verdictId)?.reasons.join("; ") ??
                "the store listing holds no object for it";
            throw new Error(
                `${verdictId}: the committed lock names this verdict, but it is no longer promotable (${why}) — dropping it would move the weights, which only a Promotion does (PRD issue #10849); nothing written`
            );
        }
        kept.push(entry);
    }
    const locked = new Set(kept.map((e) => e.verdictId));
    const sealed = new Set(current?.sealedIds ?? []);
    const fresh = validation.promotable.filter(
        (e) => !locked.has(e.verdictId) && !sealed.has(e.verdictId)
    );
    const freshIds = new Set(fresh.map((e) => e.verdictId));
    const skippedWhy = new Map<string, string>();
    // A unit is keyed by its anchor's id: refuse it whole when its anchor is
    // already on a side, or any member sits at a Test Position.
    const refusedUnits = new Map<string, string>();
    for (let i = 0; i < fresh.length; i++) {
        const e = fresh[i];
        const anchor = unitAnchorOf(e);
        if (!freshIds.has(anchor)) {
            skippedWhy.set(
                e.verdictId,
                `its Minimal Pair anchor ${anchor} is already on a side, or sealed — the half enters with a Promotion, never apart from its unit (ADR 0148)`
            );
            continue;
        }
        if (
            testPositions.has(scenarioKeyOf(e.payload as VerdictJudgement)) &&
            !refusedUnits.has(anchor)
        ) {
            refusedUnits.set(
                anchor,
                "its Minimal Pair unit sits at a Test Position, fit-side by rule — it enters with a Promotion"
            );
        }
    }
    const named: StoredVerdictPayload[] = [];
    for (let i = 0; i < fresh.length; i++) {
        const e = fresh[i];
        if (skippedWhy.has(e.verdictId)) continue;
        const unitRefusal = refusedUnits.get(unitAnchorOf(e));
        if (unitRefusal !== undefined) {
            skippedWhy.set(e.verdictId, unitRefusal);
            continue;
        }
        named.push(e);
    }
    const namedIds = named.map((e) => e.verdictId);
    if (sealed.size > 0 && namedIds.length > 0) {
        throw new Error(
            `${namedIds.length} promotable verdict(s) are neither locked nor sealed, and this lock holds a Sealed Exam: a new Verdict goes there, never on today's exam — run \`bun run verdicts:seal\` first (issue #13801); nothing written`
        );
    }
    const entries = kept.concat(named);
    const sealedIds = [...sealed].filter((id) => !locked.has(id));
    const replacedIds = new Set(
        corrected.map((c) => c.replaces).concat(retired.map((r) => r.verdictId))
    );
    const correctedIds = corrected.map((c) => c.verdictId);
    // A locked exam Verdict is re-read from its attestations, so a regrade
    // (the review's "both stand", a Preferred attestation) reaches the lock
    // here: the fit never reads that side, so no weight moves. A fit-side
    // reading is carried as committed — regrading it is a Promotion's.
    const regradable = kept
        .map((e) => e.verdictId)
        .filter((id) => examSide.has(id));
    const regradableSet = new Set(regradable);
    const readings = Object.fromEntries(
        Object.entries({
            ...Object.fromEntries(
                Object.entries(current?.readings ?? {}).filter(
                    ([id]) => !regradableSet.has(id)
                )
            ),
            ...promotionReadings(
                validation,
                regradable.concat(correctedIds, namedIds),
                isReferenceJudge
            ),
        }).filter(([id]) => !replacedIds.has(id))
    );
    const regraded = regradable
        .filter(
            (id) =>
                JSON.stringify(readings[id] ?? null) !==
                JSON.stringify(current?.readings?.[id] ?? null)
        )
        .sort(byString);
    const examIds = (current?.examIds ?? [])
        .filter((id) => !replacedIds.has(id))
        .concat(correctedIds, namedIds);
    const corrections = carriedCorrections(
        current,
        new Set(examIds),
        new Set(entries.map((e) => e.verdictId))
    );
    for (let i = 0; i < corrected.length; i++) {
        const { replaces, verdictId } = corrected[i];
        const concession = conceded.get(replaces)!;
        corrections[verdictId] = {
            replaces,
            resolutionId: concession.resolutionId,
            correctedAt: concession.correctedAt,
        };
    }
    const lock: VerdictLock = {
        verdictIds: entries.map((e) => e.verdictId),
        packHash: sha256Hex(encodeVerdictPack(entries)),
        ...(Object.keys(readings).length === 0 ? {} : { readings }),
        ...(examIds.length === 0 ? {} : { examIds }),
        ...(Object.keys(corrections).length === 0 ? {} : { corrections }),
        ...(sealedIds.length === 0 ? {} : { sealedIds }),
    };
    const noop =
        named.length === 0 &&
        corrected.length === 0 &&
        regraded.length === 0 &&
        retired.length === 0;
    return {
        lock: noop && current !== null ? current : lock,
        entries,
        named: namedIds,
        corrected,
        regraded,
        retired,
        retiredFitSide,
        skipped: [...skippedWhy.entries()]
            .map(([verdictId, why]) => ({ verdictId, why }))
            .sort((a, b) => byString(a.verdictId, b.verdictId)),
        noop,
    };
}

/** The report `verdicts:exam` prints: what entered the exam side, and what
 *  waits for a Promotion. */
export function formatExamReport(plan: ExamPlan, lockedBefore: number): string {
    const examN = plan.lock.examIds?.length ?? 0;
    const out = [
        `== Verdict exam (issue #10851, ADR 0186 Decision 7) — player Verdicts the Weight Fit never reads`,
        `  lock                   : ${lockedBefore} → ${plan.lock.verdictIds.length} verdicts (+${plan.named.length}, all on the exam side; ${plan.corrected.length} corrected in place; ${plan.regraded.length} regraded; ${plan.retired.length} retired)`,
        `  exam side by rule      : ${examN} verdicts`,
        `  pack                   : packs/${plan.lock.packHash}.jsonl.gz`,
        `  weights moved          : 0 (the fit side is unchanged)`,
        `\n== verdicts put on the exam side (${plan.named.length})`,
        ...plan.named.map((id) => `  ${id}`),
    ];
    if (plan.corrected.length > 0) {
        out.push(
            `\n== conceded exam verdicts replaced by their correction (${plan.corrected.length}) — the old one stays in the store with its reason, counted nowhere`
        );
        for (let i = 0; i < plan.corrected.length; i++) {
            const c = plan.corrected[i];
            out.push(`  ${c.replaces} → ${c.verdictId}`);
        }
    }
    if (plan.regraded.length > 0) {
        out.push(
            `\n== exam verdicts regraded from their attestations (${plan.regraded.length}) — read with their new grade from now on`
        );
        for (let i = 0; i < plan.regraded.length; i++) {
            const id = plan.regraded[i];
            const reading = plan.lock.readings?.[id];
            out.push(
                `  ${id} → ${reading === undefined ? "clear" : JSON.stringify(reading)}`
            );
        }
    }
    if (plan.retired.length > 0) {
        out.push(
            `\n== retired exam verdicts dropped from the lock (${plan.retired.length}) — they stay in the store, counted nowhere`
        );
        for (let i = 0; i < plan.retired.length; i++) {
            const r = plan.retired[i];
            out.push(`  ${r.verdictId}`, `    ${r.why}`);
        }
    }
    if (plan.retiredFitSide.length > 0) {
        out.push(
            `\n== retired fit-side verdicts kept until a Promotion (${plan.retiredFitSide.length}) — dropping one moves the weights`
        );
        out.push(...plan.retiredFitSide.map((id) => `  ${id}`));
    }
    if (plan.skipped.length > 0) {
        out.push(`\n== promotable verdicts left out (${plan.skipped.length})`);
        for (let i = 0; i < plan.skipped.length; i++) {
            const s = plan.skipped[i];
            out.push(`  ${s.verdictId}`, `    ${s.why}`);
        }
    }
    return out.join("\n");
}

/** What `verdicts:validate` prints. */
export function formatStoreValidation(validation: StoreValidation): string {
    const count = (status: VerdictObjectStatus) =>
        validation.rows.filter((r) => r.status === status).length;
    const out = [
        `verdict objects        : ${validation.rows.length}`,
        `  promotable           : ${count("promotable")}`,
        `  invalid              : ${count("invalid")}`,
        `  unattested           : ${count("unattested")}`,
        `  implicit-only        : ${count("implicit-only")}`,
        `  contested            : ${count("contested")}`,
        `  rejected             : ${count("rejected")}`,
        `  in-registry          : ${count("in-registry")}`,
        `  incomplete-pair      : ${count("incomplete-pair")}`,
        `  lane-fixture         : ${count("lane-fixture")}`,
        `  retired              : ${count("retired")}`,
        `attestation problems   : ${validation.attestationProblems.length}`,
        `resolution problems    : ${validation.resolutionProblems.length}`,
    ];
    const blocked = validation.rows.filter((r) => r.status !== "promotable");
    if (blocked.length > 0) out.push("", "not promotable:");
    for (let i = 0; i < blocked.length; i++) {
        const r = blocked[i];
        out.push(`  ${r.name}  [${r.status}]`);
        const reasonList = r.reasons;
        for (let j = 0; j < reasonList.length; j++) {
            const reason = reasonList[j];
            out.push(`    ${reason}`);
        }
    }
    if (validation.attestationProblems.length > 0) {
        out.push("", "attestations that attest no verdict object:");
    }
    const pList = validation.attestationProblems;
    for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        out.push(`  ${p.name}`, `    ${p.reason}`);
    }
    if (validation.resolutionProblems.length > 0) {
        out.push("", "resolutions that could not be read:");
    }
    const pList2 = validation.resolutionProblems;
    for (let i = 0; i < pList2.length; i++) {
        const p = pList2[i];
        out.push(`  ${p.name}`, `    ${p.reason}`);
    }
    return out.join("\n");
}

/** A pair as the promotion report prints it — structural, so this module
 *  stays clear of the engine the Eval Pairs are built with. */
export type PromotionReportPair = {
    verdictId: string;
    right: { description: string };
    other: { description: string };
    delta: number;
};

export type PromotionReportInput = {
    plan: PromotionPlan;
    /** How many verdicts the committed lock named. */
    lockedBefore: number;
    /** Eval Pairs of the added verdicts, at the fitted weights. */
    newPairs: PromotionReportPair[];
    /** Every pair still unsatisfied at the fitted weights — never dropped
     *  (ADR 0124 §3). */
    unsatisfied: PromotionReportPair[];
    /** Every complete Minimal Pair in the promoted corpus, read as ONE unit
     *  against the fitted weights (ADR 0148, issue #4794) — beside
     *  `formatStoreValidation`'s `incomplete-pair` count of the ones this
     *  promotion left out entirely. */
    minimalPairs: MinimalPairFitOutcome[];
    /** Every fittable weight: the committed value and the fitted one. */
    movement: { key: string; committed: number; fitted: number }[];
};

const pairLines = (pair: PromotionReportPair): string[] => [
    `  ${pair.verdictId}`,
    `      want  ${pair.right.description}`,
    `      over  ${pair.other.description}`,
    `      Δ ${pair.delta.toFixed(1)}`,
];

/** The report a promotion's reviewer reads: the DELTA (ADR 0128 §7). The
 *  blade `must` result is appended by the runner, which is what runs it. */
export function formatPromotionReport(input: PromotionReportInput): string {
    const { plan } = input;
    const moved = input.movement.filter((m) => m.fitted !== m.committed);
    // Shared with `formatMinimalPairSection` (`fit.ts`) so this headline and
    // the section below it can never disagree about which pair is which.
    const tally = minimalPairTally(input.minimalPairs);
    const out = [
        `== Verdict promotion (issue #3583, ADR 0128 §7) — review the DELTA`,
        `  lock                   : ${input.lockedBefore} → ${plan.lock.verdictIds.length} verdicts (+${plan.added.length}, −${plan.dropped.length})`,
        `  pack                   : packs/${plan.lock.packHash}.jsonl.gz`,
        `  new Eval Pairs         : ${input.newPairs.length}`,
        `  unsatisfied pairs      : ${input.unsatisfied.length}`,
        `  minimal pairs          : ${input.minimalPairs.length} (both ${tally.both} / one ${tally.one} / neither ${tally.neither} / not fitted ${tally.notFitted})`,
        `  weights moved          : ${moved.length} of ${input.movement.length}`,
    ];
    out.push(`\n== verdicts added (${plan.added.length})`);
    const idList = plan.added;
    for (let i = 0; i < idList.length; i++) {
        const id = idList[i];
        out.push(`  ${id}`);
    }
    if (plan.dropped.length > 0) {
        out.push(
            `\n== verdicts DROPPED from the lock (${plan.dropped.length})`
        );
        const dList = plan.dropped;
        for (let i = 0; i < dList.length; i++) {
            const d = dList[i];
            out.push(`  ${d.verdictId}`, `    ${d.why}`);
        }
    }
    out.push(`\n== new Eval Pairs (${input.newPairs.length})`);
    const pairList = input.newPairs;
    for (let i = 0; i < pairList.length; i++) {
        const pair = pairList[i];
        out.push(...pairLines(pair));
    }
    out.push(
        `\n== pairs the fit could not satisfy (${input.unsatisfied.length}) — kept, never dropped: each names a missing term, a wrong verdict, or a residual no weight reaches`
    );
    const pairList2 = input.unsatisfied;
    for (let i = 0; i < pairList2.length; i++) {
        const pair = pairList2[i];
        out.push(...pairLines(pair));
    }
    out.push(`\n${formatMinimalPairSection(input.minimalPairs)}`);
    out.push(`\n== weight movement, committed DEFAULT_EVAL_WEIGHTS → fitted`);
    if (moved.length === 0) out.push("  (nothing moved)");
    for (let i = 0; i < moved.length; i++) {
        const m = moved[i];
        const pct =
            m.committed === 0
                ? ""
                : `   (${m.fitted >= m.committed ? "+" : ""}${((100 * (m.fitted - m.committed)) / m.committed).toFixed(1)}%)`;
        out.push(`  ${m.key.padEnd(26)} ${m.committed} → ${m.fitted}${pct}`);
    }
    return out.join("\n");
}
