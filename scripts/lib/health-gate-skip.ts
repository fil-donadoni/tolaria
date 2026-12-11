/**
 * Whether `health-main` must gate a tip now: the part of its `last.json` the
 * decision reads, and the pure rule over it (issue #4960).
 */
import { isBrowserStep, type HealthStatus } from "./health-verdict";
import { isRepairProofGreen, type Verdict } from "./health-verdict-store";

/** A `running` record older than this belongs to a run that died. */
const IN_FLIGHT_STALE_MS = 90 * 60 * 1000;

function short(sha: string): string {
    return sha.slice(0, 8);
}

/** The part of `health-main.ts`'s `last.json` this module reasons about. */
export interface HealthRecord {
    sha: string;
    status: HealthStatus;
    /** ISO, as `health-main.ts` writes it. */
    startedAt: string;
    failedStep?: string;
    /** `infra` only: why, and what to do (`INFRA_REMEDY`, issue #4943). */
    reason?: string;
    /** ISO: when the run's current PHASE began — the browser steps, after
     *  the offline gates released the mutex (issue #4962). Liveness reads it. */
    phaseStartedAt?: string;
    /** The offline gates' half of the verdict (issue #4962). */
    offline?: string;
    /** The release-only browser steps' state (`BrowserStepsState`). */
    browser?: string;
    /** `green` only (issue #7657): earned by a repair proof — the RED's
     *  failing files and the steps its run never reached — not the full
     *  gate. Such a tip is gated whole by the next run, and by `release`. */
    proof?: "repair";
    /** `running` only: the run is a `--release` run, whose record `release`
     *  reads back after the gate (issue #12398). */
    release?: boolean;
}

/**
 * Why a run that is NOT a release must leave `last.json` alone: a live
 * `--release` run on ANOTHER sha holds it, and `release` reads that record
 * back once its browser step ends (issue #12398). Replacing it made the
 * release refuse ("the record is about <other sha>") after ~45 minutes of
 * green gates. A release record older than `staleMs` belongs to a run that
 * died; a release itself never waits on another's record. Null: go on.
 */
export function releaseInFlightSkip(input: {
    last: HealthRecord | null;
    tip: string;
    now: number;
    release: boolean;
    staleMs?: number;
}): string | null {
    const { last, tip, now } = input;
    if (input.release || last === null || last.release !== true) return null;
    if (last.sha === tip) return null;
    if (healthRunInFlight(last, now, input.staleMs) === null) return null;
    return `a release gate on ${short(last.sha)} holds the health record — not replacing it with tip ${short(tip)}; the next run gates it`;
}

/** A GREEN record that is the full gate's: a repair proof's is not. */
function fullGreen(last: HealthRecord): boolean {
    return last.status === "green" && last.proof !== "repair";
}

/**
 * Is a health run already in flight? A `running` record younger than `staleMs`
 * is a live run; older belongs to one that died. Its age counts from the
 * current PHASE (`phaseStartedAt`, issue #4962) when there is one: offline
 * gates plus the browser steps can outlast `staleMs` together while each
 * phase stays well inside it. `staleMs` mirrors `health-main.ts`'s own
 * `STALE_RUNNING_MS`.
 */
export function healthRunInFlight(
    last: HealthRecord | null,
    now: number,
    staleMs: number = IN_FLIGHT_STALE_MS
): string | null {
    if (last === null || last.status !== "running") return null;
    const startedAt = Date.parse(last.phaseStartedAt ?? last.startedAt);
    if (!Number.isFinite(startedAt) || now - startedAt >= staleMs) return null;
    return `a health run on ${short(last.sha)} is already in flight`;
}

/**
 * Why `health-main` must NOT gate `tip` now, or null to gate it.
 *
 * A tip already green, or being gated by a live run, is never re-gated. A
 * tip with a RED or INFRA verdict is re-gated only on an explicit decision
 * (`retryTerminal`: `bun run health` by hand, or a job run on `--retry-infra`).
 * A tip that moved since the verdict is a different sha, and is gated.
 *
 * A GREEN a repair proof earned (issue #7657, `isRepairProofGreen`) is GREEN
 * for the lineage but not the full gate: the ordinary batch gate still runs
 * on it (ADR 0154), so it never skips the tip — once, since the full GREEN
 * then replaces it on the store.
 */
export function gateSkipReason(input: {
    last: HealthRecord | null;
    tip: string;
    now: number;
    retryTerminal: boolean;
    staleMs?: number;
    /** The verdict the shared store holds for `tip` (issue #5593): a GREEN
     *  another machine proved is as final as a local one. */
    stored?: Verdict | null;
}): string | null {
    const { last, tip, now, retryTerminal } = input;
    if (
        input.stored?.sha === tip &&
        input.stored.status === "green" &&
        !isRepairProofGreen(input.stored)
    )
        return `tip ${short(tip)} already green on the verdict store${input.stored.machine ? ` (${input.stored.machine})` : ""}`;
    if (last === null || last.sha !== tip) return null;
    if (fullGreen(last)) return `tip ${short(tip)} already green`;
    // A repair proof's GREEN (issue #7657): the full gate is still owed.
    if (last.status === "green") return null;
    // A derived-stale tip within its grace was not gated (ADR 0157, issue
    // #6248): every run re-judges it — past the grace it is RED.
    if (last.status === "pending") return null;
    if (last.status === "running")
        return healthRunInFlight(last, now, input.staleMs) === null
            ? null
            : `tip ${short(tip)} already being gated`;
    if (retryTerminal) return null;
    return `tip ${short(tip)} already has a ${last.status.toUpperCase()} verdict${last.failedStep ? ` (${last.failedStep})` : ""} — a job never re-gates it; \`bun run health\` retries by hand`;
}

/**
 * Whether a `--release` run owes ONLY the browser steps on `tip` (issue
 * #6143): the offline half already stands GREEN and no record here shows the
 * browser steps green on that sha. Batch health never runs them (issue
 * #5378), so a batch GREEN owes them before `release` reads it.
 *
 * Offline gates that passed on a sha stay good until the tip changes, however
 * the browser step ended (issue #8752): it failed, the environment cut it
 * short, or the run died inside it. So the offline half stands on this
 * machine's record about the tip — GREEN, or any later end of a run that
 * passed the offline gates (`offline: "green"`) — or, when this machine has no
 * record about the tip, on the store: its GREEN, or an INFRA or RED at a browser
 * step, which only a run past the offline gates can write. A live run is not
 * raced, and a record whose offline half did not pass gates the tip whole. A
 * repair proof's GREEN (issue #7657) is not the offline half: `release` gates
 * such a tip whole (ADR 0116).
 */
export function browserStepsOwed(input: {
    last: HealthRecord | null;
    tip: string;
    stored?: Verdict | null;
    now?: number;
    staleMs?: number;
}): boolean {
    const { last, tip, stored, now = Date.now(), staleMs } = input;
    if (last?.sha === tip) {
        if (last.status === "green")
            return fullGreen(last) && last.browser !== "green";
        if (last.offline !== "green") return false;
        if (last.status === "running")
            return healthRunInFlight(last, now, staleMs) === null;
        return last.status === "infra" || last.status === "red";
    }
    if (stored?.sha !== tip) return false;
    if (stored.status === "green") return !isRepairProofGreen(stored);
    return (
        (stored.status === "infra" || stored.status === "red") &&
        isBrowserStep(stored.step)
    );
}

/**
 * Whether `--retry-infra` re-gates this record: an INFRA proves nothing about
 * the gates the environment cut short (issue #5467), but one at a browser step
 * came after the offline gates passed, and those stay good (issue #8752).
 * Batch health owes no browser step, so it has nothing left to run there.
 */
export function infraRetryOwed(last: HealthRecord | null): boolean {
    return last?.status === "infra" && last.offline !== "green";
}
