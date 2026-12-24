// Bot Findings — the pure half of the admin page's data (ADR 0141, PRD #4174,
// issue #4176): the seed payload's shape and the plan that turns one seed into
// row writes. `convex/botFindings.ts` owns every byte of I/O; this module owns
// the one rule every later slice imitates — WHO OWNS WHICH FIELD.
//
// ── Field ownership (ADR 0141 § 4) ───────────────────────────────────────
//
// MEASURED fields belong to the committed artifact
// (`data/bot-reach-findings.json`) and are rewritten by every seed. HUMAN
// fields (note, reproducers, linked issue, snooze) are never touched by a
// seed: every write's type is {@link MeasuredFindingFields} (or a part of
// it), pinned to {@link MEASURED_FINDING_FIELDS}, so a human field in a seed
// write reds `tsc` instead of riding along by accident. No mutation writes a measured field except the seed.
import { ConvexError, v, type Infer } from "convex/values";
import type { BotReachTrace } from "./gre/ai/botReachTrace";

/** A finding produced by the Bot-play sweep. Human-reported findings (issue
 *  #4182) take another source, so the two never overwrite each other on one
 *  card (ADR 0141 § 1: the key is `(oracleId, source)`). */
export const SWEEP_SOURCE = "sweep";

/** A finding a human noticed — the owner, a tester, a user's bug report
 *  (issue #4182, ADR 0141 § 7). Its own source, so a report never overwrites
 *  the measured row on the same card; `planFindingWrites` reads the sweep
 *  source only, so no seed can reach it either. */
export const HUMAN_SOURCE = "human";

/** Stamps a human row carries where a measured row carries the sweep's: there
 *  is no measurement behind it. `botHash` is empty, and
 *  `isStaleFinding` never judges a non-sweep row — a report is not "measured
 *  under an older Bot". */
export const HUMAN_STAMP = "human-report";

/** A finding filed from a Draft Lab seat's built deck (issue #8900, ADR 0074
 *  amendment). A deck has no single card, so its row carries a
 *  {@link draftContextValidator} instead, and its own source keeps it apart
 *  from the sweep's measured rows and from a human report on a card. */
export const DRAFT_LAB_SOURCE = "draft-lab";

/** The ids of the Targets that carry a `priority`, strongest first — the order
 *  the Classes tab ranks by. Which rows carry one is the owner's choice of the
 *  moment (`data/targets.json`). */
export function priorityTargetIds(
    targets: readonly { id: string; priority?: number }[]
): string[] {
    return targets
        .flatMap(({ id, priority }) =>
            priority === undefined ? [] : [{ id, priority }]
        )
        .sort((a, b) => a.priority - b.priority)
        .map((t) => t.id);
}

/** What reruns a Draft Lab draft: the seed, the Pack Source key (the scope
 *  every pack slot deals from), the seat whose built deck is reported, and
 *  the scorer version the Lab picked under (`limited/scorerVersion.ts`). */
export const draftContextValidator = v.object({
    seed: v.number(),
    scope: v.string(),
    seatIndex: v.number(),
    scorerVersion: v.number(),
});
export type DraftContext = Infer<typeof draftContextValidator>;

/** The row key a Draft Lab report takes in `oracleId`'s place — one report
 *  per (scope, seed, seat, scorer version), and never a real oracle id. */
export function draftFindingKey(context: DraftContext): string {
    return `draft:${context.scope}:${context.seed}:${context.seatIndex}:v${context.scorerVersion}`;
}

/** The row's display name: what was drafted, from where, by which seat. */
export function draftFindingName(context: DraftContext): string {
    return `Draft Lab — ${context.scope}, seed ${context.seed}, seat ${context.seatIndex + 1}`;
}

/** Refuse a context that cannot rerun a draft: the seed and the seat are
 *  non-negative integers, the scope is named, the scorer version positive. */
export function checkedDraftContext(context: DraftContext): DraftContext {
    const scope = context.scope.trim();
    if (
        scope === "" ||
        !Number.isInteger(context.seed) ||
        !Number.isInteger(context.seatIndex) ||
        context.seatIndex < 0 ||
        !Number.isInteger(context.scorerVersion) ||
        context.scorerVersion <= 0
    )
        throw new ConvexError(
            "A Draft Lab report needs a seed, a scope, a seat and a scorer version"
        );
    return { ...context, scope };
}

/** Which definition the measured card shipped with — `ShippedSource` in
 *  `scripts/lib/oracle-bot-reach.ts`, restated: that module drags the engine. */
export const compileSourceValidator = v.union(
    v.literal("hand-written"),
    v.literal("compiled")
);

/** The measured outcomes a finding row can carry. `unplayable` (no
 *  definition) is never a finding: nothing was played, so nothing is owed. */
export const findingOutcomeValidator = v.union(
    v.literal("played"),
    v.literal("ignored"),
    v.literal("frozen")
);

export const findingBlameValidator = v.union(
    v.literal("bot"),
    v.literal("harness")
);

/**
 * The search's reasons for a `never-chosen` refusal (issue #4179) —
 * `BotReachTrace` (`convex/gre/ai/botReachTrace.ts`), restated as a
 * validator and pinned to it below. Bounded by the projection, not here.
 */
export const botReachTraceValidator = v.object({
    cardMove: v.union(
        v.literal("pruned"),
        v.literal("collapsed"),
        v.literal("unexpanded"),
        v.literal("weighed")
    ),
    search: v.optional(
        v.object({
            mechanism: v.string(),
            iterations: v.number(),
            weighed: v.number(),
            candidates: v.array(
                v.object({
                    role: v.union(
                        v.literal("chosen"),
                        v.literal("card"),
                        v.literal("alternative")
                    ),
                    label: v.string(),
                    visits: v.number(),
                    meanReward: v.number(),
                    total: v.number(),
                    /** `EvalTerms` key → `[self, opp]`, non-zero terms only. */
                    terms: v.optional(
                        v.record(v.string(), v.array(v.number()))
                    ),
                })
            ),
        })
    ),
});
export type FindingTrace = Infer<typeof botReachTraceValidator>;

// The projection's type must fit the validator: a field added to
// `BotReachTrace` and not here reds `tsc` (one way — the validator is looser
// on the enum-like strings and the term keys by design).
const _tracePinned: (t: BotReachTrace) => FindingTrace = (t) => t;
void _tracePinned;

/** One card the sweep saw the Bot NOT play — the measured half of a row. */
export const measuredFindingValidator = v.object({
    oracleId: v.string(),
    name: v.string(),
    /** The card's first print (`data/card-index.json`), for its image. */
    printId: v.optional(v.string()),
    targets: v.array(v.string()),
    outcome: findingOutcomeValidator,
    cause: v.optional(v.string()),
    form: v.optional(v.string()),
    /** The Bot Gap key — the class this card is blocked by. */
    gap: v.optional(v.string()),
    blame: v.optional(findingBlameValidator),
    compileSource: v.optional(compileSourceValidator),
    /** Why the search passed the card over — `never-chosen` rows only. */
    trace: v.optional(botReachTraceValidator),
});
export type MeasuredFinding = Infer<typeof measuredFindingValidator>;

/** One Bot Gap class — keyed by its Bot Gap key; every field is measured. */
export const findingClassValidator = v.object({
    key: v.string(),
    cause: v.string(),
    blame: findingBlameValidator,
    /** The filer's own triage prose (`botCauseText`, `gap-kinds.ts`). */
    causeText: v.string(),
    /** Measured cards carrying the key. */
    cardCount: v.number(),
    targetCounts: v.array(v.object({ target: v.string(), count: v.number() })),
    /** The issue `gaps:sync` filed for the key (`data/grammar-gaps.json`). */
    issue: v.optional(v.number()),
});
export type FindingClass = Infer<typeof findingClassValidator>;

/** A class as it is STORED and read: the seed's fields plus the delta the seed
 *  derives (issue #4181). `previousCardCount` is the class's `cardCount` at the
 *  measurement BEFORE the current one — `0` for a class that measurement did
 *  not carry, absent only before a second measurement exists. Derived by
 *  {@link planClassWrites} from what is already stored, never sent by the
 *  script: the payload cannot name it. */
export const storedClassValidator = v.object({
    ...findingClassValidator.fields,
    previousCardCount: v.optional(v.number()),
});
export type StoredClass = Infer<typeof storedClassValidator>;

/** The measurement's header, and the honesty numbers the page states. */
export const measurementValidator = v.object({
    sha: v.string(),
    botHash: v.string(),
    measuredAt: v.string(),
    /** The Target Lists measured, sorted. */
    targets: v.array(v.string()),
    /** Cards of those Targets — every artifact row. */
    targetCardCount: v.number(),
    /** Of them, the ones that ship a definition and were played. */
    measuredCount: v.number(),
    /** The Bot's hash at the checkout that SEEDED this measurement — what the
     *  rows' own `botHash` is compared against (issue #4181). It moves the
     *  moment the Bot does, while the header's `botHash` moves only when a
     *  sweep replays: a row measured under another hash than this one was
     *  produced by a Bot that no longer exists. Optional for the rows seeded
     *  before it existed; {@link isStaleMeasurement} reads its absence as
     *  "the header's own hash is current". */
    currentBotHash: v.optional(v.string()),
    /** Hand-written catalogue cards outside every measured Target — never
     *  played by the Bot at all, and therefore absent from the page. */
    unmeasuredHandWrittenCount: v.number(),
});
export type Measurement = Infer<typeof measurementValidator>;

/** What one seed carries: the non-`played` rows in full, the `played` ones by
 *  id only (all a played card changes on a row that exists is its outcome). */
export const seedPayloadValidator = v.object({
    measurement: measurementValidator,
    findings: v.array(measuredFindingValidator),
    played: v.array(v.string()),
    classes: v.array(findingClassValidator),
});
export type SeedPayload = Infer<typeof seedPayloadValidator>;

/** The fields a seed owns on a finding row. Everything else on the row is
 *  human-owned and a seed never names it. */
export const MEASURED_FINDING_FIELDS = [
    "name",
    "printId",
    "targets",
    "outcome",
    "cause",
    "form",
    "gap",
    "blame",
    "compileSource",
    "trace",
    "sha",
    "botHash",
    "measuredAt",
    "active",
] as const;
export type MeasuredFindingField = (typeof MEASURED_FINDING_FIELDS)[number];

/** A stored sweep finding, as far as the plan needs to see it. */
export interface ExistingFinding {
    readonly id: string;
    readonly oracleId: string;
    readonly active: boolean;
    readonly gap?: string;
}

export interface ExistingClass {
    readonly id: string;
    readonly key: string;
    readonly active: boolean;
    readonly cardCount: number;
    readonly targetCounts: FindingClass["targetCounts"];
    readonly previousCardCount?: number;
}

/** Is a row measured under `rowBotHash` stale — produced by a Bot other than
 *  the one the measurement was seeded against? Staleness marks a row, it never
 *  hides one (issue #4181). */
export function isStaleMeasurement(
    rowBotHash: string,
    m: Pick<Measurement, "botHash" | "currentBotHash">
): boolean {
    return rowBotHash !== (m.currentBotHash ?? m.botHash);
}

/** Did `next` come from another measurement than `previous`? A re-seed of the
 *  SAME artifact must not advance the delta baseline, or a second run of
 *  `seed:bot-findings` would erase the very change it is there to show. */
export function isNewMeasurement(
    previous: Measurement | null,
    next: Measurement
): boolean {
    return (
        previous === null ||
        previous.sha !== next.sha ||
        previous.botHash !== next.botHash ||
        previous.measuredAt !== next.measuredAt
    );
}

/** Every measured field of a finding row, as a seed writes it. */
export type MeasuredFindingFields = Omit<MeasuredFinding, "oracleId"> & {
    sha: string;
    botHash: string;
    measuredAt: string;
    active: boolean;
};

// Pins MEASURED_FINDING_FIELDS to the type: a field added to one and not the
// other reds `tsc` here.
type AssertSame<A, B> = [A] extends [B]
    ? [B] extends [A]
        ? true
        : never
    : never;
const _measuredFieldsPinned: AssertSame<
    MeasuredFindingField,
    keyof MeasuredFindingFields
> = true;
void _measuredFieldsPinned;

export type FindingWrite =
    | {
          readonly kind: "insert";
          readonly oracleId: string;
          readonly fields: MeasuredFindingFields;
      }
    | {
          readonly kind: "patch";
          readonly id: string;
          readonly fields: Partial<MeasuredFindingFields>;
      };

export type ClassWrite =
    | {
          readonly kind: "insert";
          readonly fields: StoredClass & { active: true };
      }
    | {
          readonly kind: "patch";
          readonly id: string;
          readonly fields: Partial<StoredClass> & { active: boolean };
      };

/** The provenance every measured row is stamped with. */
function stamps(m: Measurement) {
    return { sha: m.sha, botHash: m.botHash, measuredAt: m.measuredAt };
}

/**
 * The patch a seed writes onto a finding row: exactly the measured fields,
 * every one of them named — an optional one the new measurement lacks is
 * written `undefined`, which Convex's `patch` reads as "remove", so a cause
 * the card no longer has cannot survive from the previous measurement.
 */
export function measuredFindingPatch(
    finding: MeasuredFinding,
    m: Measurement
): MeasuredFindingFields {
    return {
        name: finding.name,
        printId: finding.printId,
        targets: finding.targets,
        outcome: finding.outcome,
        cause: finding.cause,
        form: finding.form,
        gap: finding.gap,
        blame: finding.blame,
        compileSource: finding.compileSource,
        trace: finding.trace,
        ...stamps(m),
        active: true,
    };
}

/**
 * One seed's writes to `botFindings` (sweep source only):
 *
 * - a measured non-`played` card → its row's measured fields rewritten, or a
 *   new row;
 * - a stored card the sweep now sees PLAYED → outcome and stamps only (and
 *   active again, if it had left the Targets and came back played). Its
 *   class stays: "played" alone proves nothing, and the class it was blocked
 *   by is what a later slice checks for a green `must` blade entry before the
 *   row may read `resolved` (ADR 0141 § 3);
 * - a stored card absent from the artifact altogether → DEACTIVATED, never
 *   deleted: its human fields are a record, and a card re-entering a Target
 *   gets them back.
 *
 * A `played` card with no stored row writes nothing — it was never a finding.
 */
export function planFindingWrites(
    existing: readonly ExistingFinding[],
    payload: SeedPayload
): FindingWrite[] {
    const m = payload.measurement;
    const stored = new Map(existing.map((row) => [row.oracleId, row.id]));
    const writes: FindingWrite[] = [];
    const seen = new Set<string>();
    for (const finding of payload.findings) {
        seen.add(finding.oracleId);
        const id = stored.get(finding.oracleId);
        const fields = measuredFindingPatch(finding, m);
        writes.push(
            id === undefined
                ? { kind: "insert", oracleId: finding.oracleId, fields }
                : { kind: "patch", id, fields }
        );
    }
    const played = new Set(payload.played);
    for (const row of existing) {
        if (seen.has(row.oracleId)) continue;
        if (played.has(row.oracleId))
            writes.push({
                kind: "patch",
                id: row.id,
                fields: { outcome: "played", ...stamps(m), active: true },
            });
        // Already inactive: nothing to write, and nothing to count as a drop
        // of THIS seed.
        else if (row.active)
            writes.push({
                kind: "patch",
                id: row.id,
                fields: { active: false },
            });
    }
    return writes;
}

/**
 * The class keys a stored finding the sweep now PLAYS still points at. The
 * payload's classes are built from non-`played` rows only, so without this a
 * class whose last card now plays would be deactivated while the row keeps
 * naming it — and the row is exactly the one whose `played-unproven` /
 * `resolved` state needs its class (ADR 0141 § 3).
 */
export function classKeysKeptByPlayed(
    existing: readonly ExistingFinding[],
    payload: SeedPayload
): Set<string> {
    const measured = new Set(payload.findings.map((f) => f.oracleId));
    const played = new Set(payload.played);
    const kept = new Set<string>();
    for (const row of existing)
        if (
            row.gap !== undefined &&
            !measured.has(row.oracleId) &&
            played.has(row.oracleId)
        )
            kept.add(row.gap);
    return kept;
}

/** What a seed knows about the measurements around it: the one stored before
 *  it (`null` on the first seed ever) and the one it carries. */
export interface SeedMeasurements {
    readonly previous: Measurement | null;
    readonly next: Measurement;
}

/**
 * One seed's writes to `botFindingClasses`: every class the artifact carries
 * upserted whole (all its fields are measured); a stored class it no longer
 * carries deactivated — unless a played finding still names it
 * ({@link classKeysKeptByPlayed}), which leaves its last measurement standing.
 *
 * The per-class DELTA (issue #4181): when the seed carries a NEW measurement
 * ({@link isNewMeasurement}) a class's stored `cardCount` becomes its
 * `previousCardCount` — so the page can say what the last Bot fix moved. A
 * class the previous measurement did not carry (new, or deactivated) had `0`
 * cards there. Re-seeding the same measurement leaves the baseline alone, and
 * the first measurement ever has nothing to compare against, so it writes no
 * baseline at all.
 */
export function planClassWrites(
    existing: readonly ExistingClass[],
    classes: readonly FindingClass[],
    keptByPlayed: ReadonlySet<string>,
    measurements: SeedMeasurements
): ClassWrite[] {
    const stored = new Map(existing.map((row) => [row.key, row]));
    const advanced = isNewMeasurement(measurements.previous, measurements.next);
    const writes: ClassWrite[] = [];
    const seen = new Set<string>();
    for (const cls of classes) {
        seen.add(cls.key);
        const row = stored.get(cls.key);
        if (row === undefined) {
            writes.push({
                kind: "insert",
                fields: {
                    ...cls,
                    ...(measurements.previous === null
                        ? {}
                        : { previousCardCount: 0 }),
                    active: true,
                },
            });
            continue;
        }
        // A deactivated row's `cardCount` is a record of a class the previous
        // measurement did not carry.
        const baseline = row.active ? row.cardCount : 0;
        writes.push({
            kind: "patch",
            id: row.id,
            fields: {
                ...cls,
                // `issue` named even when absent, so a released claim
                // does not keep linking its old issue.
                issue: cls.issue,
                ...(advanced && measurements.previous !== null
                    ? { previousCardCount: baseline }
                    : {}),
                active: true,
            },
        });
    }
    for (const row of existing) {
        if (seen.has(row.key)) continue;
        if (!keptByPlayed.has(row.key)) {
            writes.push({
                kind: "patch",
                id: row.id,
                fields: { active: false },
            });
            continue;
        }
        // Kept for a played finding, carried by no non-played card: on a NEW
        // measurement it holds 0 cards now, and what it held before is the
        // baseline — otherwise a class whose last card just started playing
        // (the very effect of a Bot fix) would keep showing its old count.
        if (advanced && measurements.previous !== null && row.active)
            writes.push({
                kind: "patch",
                id: row.id,
                fields: {
                    cardCount: 0,
                    targetCounts: row.targetCounts.map((t) => ({
                        target: t.target,
                        count: 0,
                    })),
                    previousCardCount: row.cardCount,
                    active: true,
                },
            });
    }
    return writes;
}

// ── Human findings: reproducer gate and snooze (issue #4182, ADR 0141 § 7/10) ─

/** A finding as the gate reads it: where it came from and what reproduces it. */
export interface GateableFinding {
    readonly source: string;
    readonly reproducers?: readonly string[];
}

/** Does the finding carry at least one Reproducer label? */
export function hasReproducer(finding: GateableFinding): boolean {
    return (finding.reproducers ?? []).length > 0;
}

/** ADR 0141 § 7: a non-sweep finding is admissible only with a Reproducer.
 *  Without one it waits in triage — visible, outside every count, with no
 *  copy button. A sweep row is measured, so it is admitted by construction. */
export function isTriage(finding: GateableFinding): boolean {
    return finding.source !== SWEEP_SOURCE && !hasReproducer(finding);
}

/** Snoozed = deliberately out of scope: leaves the counts, keeps the record. */
export function isSnoozed(finding: { readonly snoozedAt?: number }): boolean {
    return finding.snoozedAt !== undefined;
}

/** Does the row count toward the page's numbers? Neither triage nor snoozed. */
export function countsTowardTotals(
    finding: GateableFinding & { readonly snoozedAt?: number }
): boolean {
    return !isTriage(finding) && !isSnoozed(finding);
}

/** A note is a pointer, not a document — the linked issue carries the rest. */
export const MAX_NOTE_LENGTH = 2000;

/** Trim a note and refuse one past {@link MAX_NOTE_LENGTH}; `""` clears it. */
export function checkedNote(note: string): string {
    const trimmed = note.trim();
    if (trimmed.length > MAX_NOTE_LENGTH)
        throw new ConvexError(
            `A note is at most ${MAX_NOTE_LENGTH} characters`
        );
    return trimmed;
}

/** Trim and validate a Reproducer label list: no blanks, no duplicates. */
export function normalizeReproducers(labels: readonly string[]): string[] {
    const seen = new Set<string>();
    for (const raw of labels) {
        const label = raw.trim();
        if (label !== "") seen.add(label);
    }
    return [...seen];
}

/** The labels a Reproducer may name that resolve to nothing — a Reproducer is
 *  a blade entry or a saved scenario "named by its label", and a label that
 *  rebuilds no position is an anecdote in disguise. */
export function unknownReproducers(
    labels: readonly string[],
    knownLabels: ReadonlySet<string>
): string[] {
    return labels.filter((label) => !knownLabels.has(label));
}

/** Snooze needs a reason (ADR 0141 § 10) — a snooze nobody can explain is a
 *  deletion. Returns the trimmed reason; throws on a blank one. */
export function requireSnoozeReason(reason: string): string {
    const trimmed = reason.trim();
    if (trimmed === "") throw new ConvexError("A snooze needs a reason");
    return trimmed;
}
