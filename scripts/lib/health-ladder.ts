/**
 * The RED ladder's last rungs (issue #5646, ADR 0156 Amendment I § A RED
 * base is repaired by a bounded ladder): fix forward, revert the culprit,
 * stop. The first rungs — the flake check and the bisect — are
 * `lib/health-bisect.ts`'s; their mark on the evidence (`LADDER_MARK`) is
 * what admits a RED here.
 *
 * ADR 0158 § 3 (amends ADR 0156 rungs 4–5): a named culprit is reverted
 * FIRST; fix-forward is the reopened issue's ordinary pass, under no RED.
 *
 *   4. **Revert** — the bisect named a culprit: a revert PR of its commit,
 *      queued as a repair; the culprit's issue reopens with the evidence
 *      for a fresh pass that lands the culprit again WITH the fix. A culprit
 *      later commits depend on is reverted together with the ones its revert
 *      conflicts with, in one PR, up to `MAX_REVERT_SET` (issue #6766). A
 *      bisect that named several culprits has every one of them reverted
 *      — reverting the first alone left the rest of the RED
 *      standing with no repair in flight — each in its OWN PR, a declared
 *      repair of the RED: one culprit's revert never waits on
 *      another's, and a culprit whose revert conflicts with a later culprit
 *      shares that culprit's PR. A culprit a revert in flight already
 *      covers — a later RED of the episode naming it again — is never
 *      reverted twice; only the culprits it adds are.
 *   5. **Fix forward** — only what a revert cannot handle: the revert does
 *      not apply (a later PR depends on the culprit), or the bisect named
 *      no single culprit. The headless fixer (`health:fix --headless`), at
 *      most `MAX_FIX_ATTEMPTS` attempts per RED episode, each bounded by
 *      `FIX_ATTEMPT_TIMEOUT_MS`.
 *   6. **Stop** — a revert that cannot land, a revert set past its cap, a
 *      RED that outlives its revert, fixer attempts used up: one
 *      `ready-for-human` issue, one
 *      failed run (the email), the queue held by the RED itself.
 *
 * A bisected RED is a LINEAGE verdict (issue #6766): it stands on every later
 * tip that still contains its culprit, until a GREEN or a declared repair, so
 * the ladder acts on it at once instead of waiting for health to gate a tip
 * whose only novelty is commits landed after the RED.
 *
 * Every decision is a pure function of facts read from the pivot (verdicts,
 * evidence, fix-attempt records), the base tip and the revert PR's state;
 * `scripts/health-fix.ts ladder` and `scripts/health-revert.ts` are the I/O.
 */
import { baseStepName, bisectOutcome, LADDER_MARK } from "./health-bisect";
import { LANDINGS_PER_BATCH } from "./health-batch-due";
import {
    evidenceSummary,
    evidenceTestNames,
    evidenceTests,
} from "./health-evidence";
import type {
    Lineage,
    LineageKind,
    RedClass,
    Verdict,
    WriteOutcome,
} from "./health-verdict-store";
import { prsOf, type FixAttempt } from "./health-fix-attempts";
import { RUNNER_ROLES } from "./github-runner";
import type {
    ReadyRegression,
    RegressionAcknowledgement,
} from "./oracle-state-regressions";
import { retiredRowsSection, type ChangedRetiredRow } from "./retirement-ack";
import { renderTargetFilesSection } from "./gap-target-files";
import { revertRestoresLine } from "./revert-restores";

/** Fixer attempts per RED episode (ADR 0156 Amendment I, rung 4). */
export const MAX_FIX_ATTEMPTS = 2;
/** One fixer attempt's bound: past it the session is killed and reads
 *  `stuck` (issue #5589's `HEADLESS_TIMEOUT_MS`). */
export const FIX_ATTEMPT_TIMEOUT_MS = 3 * 60 * 60 * 1000;
/** An `attempting` record older than this was killed with its job (the
 *  attempt's bound plus the job's own slack) and counts as a stuck one. */
export const ATTEMPT_STALE_MS = FIX_ATTEMPT_TIMEOUT_MS + 30 * 60 * 1000;
/** Tries of the revert rung that failed for a reason other than the revert
 *  itself (an API error, a push refused) before the ladder stops. */
export const MAX_REVERT_TRIES = 3;
/** The prefix of a revert record's note for such a failure: retried. */
export const TRANSIENT_NOTE = "transient: ";
/** The commits one revert PR may carry for a single culprit — the culprit
 *  and the later commits its revert conflicts with (issue #6766): past it
 *  the ladder stops. The bisected culprits themselves are never counted
 *  against it (issue #7446): only the dependents the set adds, at most
 *  `MAX_REVERT_SET - 1`, are guesses it bounds. */
export const MAX_REVERT_SET = 3;
/** The prefix of a revert record's note when the set the revert needs is
 *  past `MAX_REVERT_SET`; the rest of the note names every commit in it. */
export const CAP_NOTE = "cap: ";
/** A repair recorded `handed-off` that has not moved the tip after this long
 *  (its PR dequeued, or the verdict wrong) counts as a used attempt. */
export const HANDED_OFF_WAIT_MS = 8 * 60 * 60 * 1000;
/** A revert PR still in the queue after this long — held by a check it
 *  cannot pass — stops the ladder. */
export const REVERT_QUEUE_MAX_MS = 12 * 60 * 60 * 1000;
/** A repair another session declared on the pivot with a PR still open and
 *  older than this no longer holds the ladder back (issue #6554): the ladder
 *  resumes at the rung it would otherwise take. */
export const FOREIGN_REPAIR_MAX_MS = 12 * 60 * 60 * 1000;
/** Ladder runs one chain of `Next rung` dispatches may make (fix 1, fix 2,
 *  the revert's tries, the stop, and slack): a rung that fails before it
 *  records anything can never re-dispatch forever. */
export const MAX_HOPS = 8;
/** `health-revert.ts`'s exit when it could not record its rung: nothing
 *  changed on the pivot, so the ladder must not re-dispatch the same rung. */
export const REVERT_UNRECORDED = 4;
/** The label the stop rung's issue carries — owner work. */
export const ESCALATION_LABEL = "ready-for-human";

/** The commit the bisect named, from its evidence line. */
export interface Culprit {
    /** The commit's sha as the line prints it (12 hex characters). */
    sha: string;
    /** The PR a squash subject names, or null for a direct commit. */
    pr: number | null;
}

/** A commit a revert PR reverts, with the full sha `land` checks it by. */
export interface RevertedCommit extends Culprit {
    full: string;
}

const CULPRIT_LINE = new RegExp(
    `^${LADDER_MARK.replace(/[*]/g, "\\*")}(?:PR #(\\d+)|a direct commit) · \`([0-9a-f]{7,40})\``
);

/** Every culprit an evidence body names (`culpritLines`' named forms),
 *  oldest first, each once — none when no ladder ran or it named none. A
 *  RED two PRs caused names both (issue #7339), and both are reverted
 *  (issue #7446). */
export function parseCulprits(evidence: string | null): Culprit[] {
    const culprits: Culprit[] = [];
    for (const line of (evidence ?? "").split("\n")) {
        const m = CULPRIT_LINE.exec(line);
        if (m && !culprits.some((c) => c.sha === m[2]))
            culprits.push({ sha: m[2], pr: m[1] ? Number(m[1]) : null });
    }
    return culprits;
}

/** One RED of the episode: every RED on the base's first-parent history
 *  since the last GREEN, with what was tried on it. */
export interface EpisodeRed {
    sha: string;
    attempt: FixAttempt | null;
    /** Every culprit its bisect named, oldest first; none when unnamed. */
    culprits: Culprit[];
}

/** The live state of a PR an episode's record names, read from GitHub. */
export interface EpisodePr {
    number: number;
    state: "open" | "merged" | "closed";
    /** The queue dequeued it (`land-failed`). */
    landFailed: boolean;
}

/** A repair declared on the pivot by a session other than the ladder's own
 *  attempt (`health:fix repair-issue` run by hand, issue #6554), with the
 *  PR that closes it. */
export interface ForeignRepair {
    issue: number;
    /** The newest PR closing `issue`, or null when none was opened. */
    pr: (EpisodePr & { createdAt: number | null }) | null;
}

/** One first-parent commit between the standing RED and the base tip. */
export interface LineageCommit {
    sha: string;
    /** The PR its squash subject names, or null for a direct commit. */
    pr: number | null;
    /** The full commit message: a revert of a culprit names it there. */
    message: string;
}

export type Rung =
    /** No RED stands: nothing to do. */
    | { kind: "none"; why: string }
    /** Something is in flight or not decided yet: the next run decides. */
    | { kind: "wait"; why: string }
    /** The ladder already stopped on this RED: held, quietly (one email). */
    | { kind: "hold"; why: string }
    | { kind: "fix"; attempt: number; why: string }
    /** Every culprit the RED's bisect named, the tip still contains and no
     *  revert in flight covers, oldest first: one revert PR per culprit
     *  (issue #7656). */
    | { kind: "revert"; culprits: Culprit[]; attempt: number; why: string }
    | { kind: "stop"; why: string };

export interface LadderFacts {
    /** The standing RED's sha (`lineageRedStands`), or null when none stands. */
    red: string | null;
    /** The lineage is `second-red`: an AMBER (a proved repair) stands
     *  between this RED and the last GREEN. */
    secondRed: boolean;
    /** The base branch's tip. */
    tip: string;
    /** The standing RED's evidence carries the ladder's mark. */
    laddered: boolean;
    /** The first-parent commits after the standing RED up to the tip,
     *  newest first; null when the tip does not descend from the RED or they
     *  were not read (issue #6766). Read only when the tip moved. */
    sinceRed: readonly LineageCommit[] | null;
    /** Every PR that closes a repair issue the pivot holds for the RED, or
     *  that a ladder record names: a declared repair, whatever its state. */
    repairPrs: readonly number[];
    /** The REDs since the last GREEN, NEWEST first; [0] is the standing one. */
    episode: readonly EpisodeRed[];
    /** The live state of every PR the episode's revert records name — one
     *  per culprit (issue #7656) — newest record first. */
    revertPrs: readonly EpisodePr[];
    /** The live state of every PR the episode's fix records name: the
     *  fixer's hand-off (issue #7990). */
    fixPrs: readonly EpisodePr[];
    /** Repairs declared on the pivot by someone other than the ladder. */
    foreignRepairs: readonly ForeignRepair[];
    /** An open escalation issue for the standing RED, by number. */
    escalated: number | null;
    /** The lineage is `contained` (ADR 0163): the standing RED and every RED
     *  of the episode carry the class. Absent reads as blocking. */
    contained?: boolean;
    /** Commits landed since the episode's FIRST RED (`episodeFirstRed`); read
     *  only for a Contained RED, null when unreadable. */
    landingsSinceFirstRed?: number | null;
    /** A read the decision rests on failed. */
    error?: string;
    now: number;
}

const short = (sha: string) => sha.slice(0, 8);

const rungOf = (a: FixAttempt) => a.rung ?? "fix";

function olderThan(a: FixAttempt, ms: number, now: number): boolean {
    const at = a.at ? Date.parse(a.at) : NaN;
    return !Number.isFinite(at) || now - at > ms;
}

const stale = (a: FixAttempt, now: number) =>
    olderThan(a, ATTEMPT_STALE_MS, now);

/** The culprits to revert: the standing RED's, else those of the newest
 *  RED of the episode a bisect named any for — EVERY one it named (issue
 *  #7446), never only the first. */
function episodeCulprits(episode: readonly EpisodeRed[]): Culprit[] {
    for (const r of episode) if (r.culprits.length > 0) return r.culprits;
    return [];
}

/** One culprit as two evidence lines may name it: the same sha (either
 *  abbreviation), or the same PR. */
function sameCulprit(a: Culprit, b: Culprit): boolean {
    return (
        a.sha.startsWith(b.sha) ||
        b.sha.startsWith(a.sha) ||
        (a.pr !== null && a.pr === b.pr)
    );
}

/** The culprits a revert in flight covers (issue #7656): those of every RED
 *  of the episode whose revert record is not `stuck` — its PRs are made, or
 *  being made. */
function culpritsBeingReverted(episode: readonly EpisodeRed[]): Culprit[] {
    return episode
        .filter(
            (r) => r.attempt?.rung === "revert" && r.attempt.outcome !== "stuck"
        )
        .flatMap((r) => r.culprits);
}

/** The episode's culprits to revert now: a later first-parent commit
 *  reverting one (a hand revert) leaves it out of the revert, which would
 *  otherwise be empty and fail (issue #7446); so does a revert in flight
 *  that covers it — a group whose culprit is already being reverted is
 *  never reverted twice (issue #7656). */
function culpritsToRevert(facts: LadderFacts): Culprit[] {
    const inFlight = culpritsBeingReverted(facts.episode);
    return episodeCulprits(facts.episode).filter(
        (c) =>
            !(facts.sinceRed ?? []).some((s) => revertsCulprit(s.message, c)) &&
            !inFlight.some((b) => sameCulprit(b, c))
    );
}

/** The culprits a text names: `PR #A`, or `PR #A and PR #B`, …. */
export function culpritsRef(culprits: readonly Culprit[]): string {
    const refs = culprits.map(commitRef);
    return refs.length <= 1
        ? (refs[0] ?? "")
        : `${refs.slice(0, -1).join(", ")} and ${refs[refs.length - 1]}`;
}

/** The declared foreign repair that holds the ladder back: its PR is open
 *  (in the queue, not `land-failed`) and younger than the bound. Closed
 *  unmerged, `land-failed`, merged (the tip then moved: `red !== tip`) or
 *  past the bound releases the ladder. */
export function inFlightForeignRepair(
    repairs: readonly ForeignRepair[],
    now: number
): { issue: number; pr: number } | null {
    for (const r of repairs) {
        const pr = r.pr;
        if (pr === null || pr.state !== "open" || pr.landFailed) continue;
        if (pr.createdAt !== null && now - pr.createdAt > FOREIGN_REPAIR_MAX_MS)
            continue;
        return { issue: r.issue, pr: pr.number };
    }
    return null;
}

/** The open PRs a stuck attempt may withdraw: only those closing a repair
 *  issue the attempt ITSELF recorded (issue #6554), never another session's. */
export function ownRepairPrs(
    prs: readonly { number: number; closes: readonly number[] }[],
    ownIssues: readonly number[]
): number[] {
    return prs
        .filter((pr) => pr.closes.some((n) => ownIssues.includes(n)))
        .map((pr) => pr.number);
}

/** The commit a set entry names in a text: its PR, or its short sha. */
export function commitRef(c: { sha: string; pr: number | null }): string {
    return c.pr !== null ? `PR #${c.pr}` : `\`${c.sha.slice(0, 12)}\``;
}

/** Is `message` a revert of the culprit — a `This reverts commit <sha>`
 *  line, or a `Revert` subject naming its sha or PR? A mere mention (a
 *  dependent's "follow-up to #N") is not. A false positive only waits. */
function revertsCulprit(message: string, culprit: Culprit): boolean {
    if (message.includes(`This reverts commit ${culprit.sha}`)) return true;
    const subject = message.split("\n", 1)[0];
    if (!/^Revert\b/.test(subject)) return false;
    return (
        subject.includes(culprit.sha) ||
        (culprit.pr !== null &&
            new RegExp(`#${culprit.pr}(?!\\d)`).test(subject))
    );
}

/**
 * Why a RED that is not the tip's own verdict does NOT stand on the tip
 * (issue #6766), or null when it does: its culprit is bisected, the tip
 * descends from it, and nothing after it is a declared repair or a revert
 * of every culprit — the tip still contains a culprit, so the RED is its
 * lineage verdict and the ladder acts without a health run on it.
 */
export function lineageHold(facts: LadderFacts): string | null {
    const culprits = facts.episode[0]?.culprits ?? [];
    if (!facts.laddered || culprits.length === 0)
        return "the RED's culprit is not bisected";
    if (facts.sinceRed === null)
        return `the tip does not descend from ${short(facts.red ?? "")}`;
    const repair = facts.sinceRed.find(
        (c) => c.pr !== null && facts.repairPrs.includes(c.pr)
    );
    if (repair !== undefined)
        return `${commitRef(repair)} is a declared repair of the RED`;
    // Every culprit reverted: health gates the tip. One still contained
    // (issue #7446): the RED stands, and the ladder reverts the rest.
    const reverts = culprits.map((culprit) =>
        facts.sinceRed?.find((c) => revertsCulprit(c.message, culprit))
    );
    if (reverts.every((r) => r !== undefined))
        return `${[...new Set(reverts.map((r) => commitRef(r!)))].join(", ")} ${reverts.length > 1 ? "revert the culprits" : "reverts the culprit"} ${culpritsRef(culprits)}`;
    return null;
}

/** `#7701, #7702` — the PRs a text names. */
const prRefs = (prs: readonly EpisodePr[]) =>
    prs.map((p) => `#${p.number}`).join(", ");

/**
 * The rung while the episode's newest revert record is in flight (its PRs
 * made, or being made). One PR per culprit (issue #7656): any that cannot
 * land stops the ladder; a culprit no revert covers yet — a later RED of
 * the episode named one more — is reverted beside them, never one covered
 * already; every PR landed and the RED standing stops; else the ladder
 * waits on the queue.
 */
function revertInFlight(facts: LadderFacts, revert: FixAttempt): Rung {
    if (prsOf(revert).length === 0)
        return stale(revert, facts.now)
            ? { kind: "stop", why: "a revert started and never opened its PR" }
            : { kind: "wait", why: "a revert is being made" };
    const prs = facts.revertPrs;
    const failed = prs.find((p) => p.state === "closed" || p.landFailed);
    if (failed !== undefined)
        return {
            kind: "stop",
            why: `the revert PR #${failed.number} cannot land (${failed.state === "closed" ? "closed unmerged" : "land-failed"})`,
        };
    const fresh = culpritsToRevert(facts);
    if (fresh.length > 0)
        return {
            kind: "revert",
            culprits: fresh,
            attempt: 1,
            why: `${culpritsRef(fresh)} ${fresh.length > 1 ? "are" : "is"} a culprit of ${short(facts.red ?? "")} no revert in flight covers — reverted beside PR ${prRefs(prs)}, one PR per culprit`,
        };
    const open = prs.filter((p) => p.state === "open");
    if (prs.length > 0 && open.length === 0)
        return {
            kind: "stop",
            why: `the RED stands after the revert PR ${prRefs(prs)} landed — the failure cannot be isolated`,
        };
    // The oldest revert in flight bounds the wait: a newer record (a culprit
    // added beside it) never resets the clock of the PRs before it.
    const inFlight = revertRecordsOf(facts.episode).filter(
        (a) => a.outcome !== "stuck"
    );
    if (
        [revert, ...inFlight].some((a) =>
            olderThan(a, REVERT_QUEUE_MAX_MS, facts.now)
        )
    )
        return {
            kind: "stop",
            why: `the revert PR ${prRefs(open)} has waited in the queue past ${REVERT_QUEUE_MAX_MS / 3_600_000} h — something holds it`,
        };
    const queued =
        open.length > 0
            ? prRefs(open)
            : prsOf(revert)
                  .map((n) => `#${n}`)
                  .join(", ");
    return { kind: "wait", why: `the revert PR ${queued} in the queue` };
}

/** The live PR a fix record handed off, when one was read. */
function handOffPr(a: FixAttempt, facts: LadderFacts): EpisodePr | undefined {
    return facts.fixPrs.find((p) => p.number === a.pr);
}

/**
 * Is a fix record NOT a repair the ladder should wait on (issue #7990)? Any
 * record but `handed-off`, and a hand-off the queue refused (closed unmerged,
 * `land-failed`), or that has not moved the tip within the bound (a merged PR
 * on the RED's own sha: health never confirmed; an open one: something holds
 * it). A hand-off older than the standing RED is the second-RED case, unless
 * it never merged. Spent means a used attempt: the next rung decides.
 */
function handOffSpent(a: FixAttempt, facts: LadderFacts): boolean {
    if (a.outcome !== "handed-off") return true;
    const pr = handOffPr(a, facts);
    if (pr?.state === "closed" || (pr?.state === "open" && pr.landFailed))
        return true;
    return (
        (a.sha === facts.red || pr?.state === "open") &&
        olderThan(a, HANDED_OFF_WAIT_MS, facts.now)
    );
}

/** The open PRs of the episode's spent hand-offs: the next rung must not land
 *  beside them. Only what a fix record names, never another session's PR, nor
 *  a revert in flight. */
export function spentHandOffs(facts: LadderFacts): number[] {
    return fixRecordsOf(facts.episode)
        .filter((a) => a.outcome === "handed-off" && handOffSpent(a, facts))
        .flatMap((a) => {
            const pr = handOffPr(a, facts);
            return pr?.state === "open" ? [pr.number] : [];
        });
}

/** Revert the culprit, or stop: no culprit to revert, or the revert was
 *  already tried and did not apply (`revertSpent`). */
function revertOrStop(
    facts: LadderFacts,
    why: string,
    revertSpent: boolean
): Rung {
    const culprits = culpritsToRevert(facts);
    if (culprits.length === 0)
        return {
            kind: "stop",
            why: `${why}, and the bisect named no culprit to revert — the failure cannot be isolated`,
        };
    if (revertSpent)
        return {
            kind: "stop",
            why: `${why}, and the revert of the culprit does not apply`,
        };
    return { kind: "revert", culprits, attempt: 1, why };
}

/**
 * The next rung for the standing RED. Order matters:
 *
 *  - an unreadable fact waits — an outage must never file an escalation;
 *  - an escalated RED holds before anything else is read into it;
 *  - a tip health has not gated waits for its verdict — unless the RED is
 *    its lineage verdict (`lineageHold`, issue #6766): a bisected culprit
 *    the tip still contains, no declared repair since;
 *  - a RED whose flake check and bisect have not run waits for them;
 *  - the revert, once tried, decides alone: in the queue → wait; landed and
 *    still RED, or unable to land → stop; a revert that does not apply
 *    (conflict) falls through to the fixer (ADR 0158 § 3);
 *  - a repair another session declared, its PR open → wait for it;
 *  - a fixer's hand-off in the queue → wait; refused by it or held past the
 *    bound → a used attempt, its PR withdrawn (issue #7990);
 *  - a repair that landed and left a RED (a second RED) → revert;
 *  - a named culprit → revert it FIRST (ADR 0158 § 3);
 *  - no culprit, or the revert did not apply: fixer attempts left → the next
 *    one; none → stop.
 */
export function ladderRung(facts: LadderFacts): Rung {
    if (facts.error)
        return {
            kind: "wait",
            why: `a fact could not be read — ${facts.error}`,
        };
    const { red } = facts;
    if (red === null) return { kind: "none", why: "no RED stands" };
    if (facts.escalated !== null)
        return {
            kind: "hold",
            why: `the ladder stopped on ${short(red)} — issue #${facts.escalated} is the owner's`,
        };
    // The stop's own marker, written before its issue: a stop whose issue
    // could not be filed emailed once and holds — never a second email.
    if (facts.episode.some((r) => r.attempt?.rung === "stop"))
        return {
            kind: "hold",
            why: `the ladder already stopped on this RED episode`,
        };
    // An unladdered RED falls through to its own wait below.
    if (red !== facts.tip && facts.laddered) {
        const held = lineageHold(facts);
        if (held !== null)
            return {
                kind: "wait",
                why: `the base tip ${short(facts.tip)} has no verdict yet — health gates it (${held})`,
            };
    }
    if (!facts.laddered)
        return {
            kind: "wait",
            why: `the flake check and the bisect have not run on ${short(red)}`,
        };

    const records = facts.episode
        .map((r) => r.attempt)
        .filter((a): a is FixAttempt => a !== null);

    const revert = records.find((a) => rungOf(a) === "revert");
    // A revert that does not apply (a later PR depends on the culprit) is
    // spent: the fixer takes the RED (ADR 0158 § 3), the revert never again.
    let revertSpent = false;
    if (revert !== undefined) {
        const tries = revert.attempt ?? 1;
        const transient =
            revert.outcome === "stuck" &&
            revert.note?.startsWith(TRANSIENT_NOTE);
        if (transient && tries < MAX_REVERT_TRIES) {
            const culprits = culpritsToRevert(facts);
            if (culprits.length > 0)
                return {
                    kind: "revert",
                    culprits,
                    attempt: tries + 1,
                    why: `revert try ${tries} failed (${revert.note?.slice(TRANSIENT_NOTE.length)}) — try ${tries + 1} of ${MAX_REVERT_TRIES}`,
                };
        }
        if (transient)
            return {
                kind: "stop",
                why: `the revert could not be made — ${revert.note}`,
            };
        if (revert.outcome === "stuck" && revert.note?.startsWith(CAP_NOTE))
            return {
                kind: "stop",
                why: `the revert of the culprit needs more than ${MAX_REVERT_SET} commits reverted together: ${revert.note.slice(CAP_NOTE.length)}`,
            };
        if (revert.outcome === "stuck") revertSpent = true;
        else return revertInFlight(facts, revert);
    }

    // A repair an interactive session declared, its PR in flight: the ladder
    // spawns no fixer and reverts nothing beside it (issue #6554).
    const foreign = inFlightForeignRepair(facts.foreignRepairs, facts.now);
    if (foreign !== null)
        return {
            kind: "wait",
            why: `PR #${foreign.pr} (issue #${foreign.issue}) is a repair declared for ${short(red)} outside the ladder — it is in flight`,
        };

    const fixes = records.filter((a) => rungOf(a) === "fix");
    const running = fixes.find(
        (a) => a.outcome === "attempting" && !stale(a, facts.now)
    );
    if (running !== undefined)
        return {
            kind: "wait",
            why: `fixer attempt ${running.attempt ?? 1} is running${running.machine ? ` on ${running.machine}` : ""}`,
        };
    const handedOff = fixes.find((a) => !handOffSpent(a, facts));
    if (handedOff !== undefined) {
        const pr = handOffPr(handedOff, facts);
        if (pr?.state === "open")
            return {
                kind: "wait",
                why: `the repair PR #${pr.number} against ${short(handedOff.sha)} is in the queue`,
            };
        if (handedOff.sha !== red)
            return revertOrStop(
                facts,
                `a second RED follows the repair${handedOff.pr ? ` PR #${handedOff.pr}` : ""}`,
                revertSpent
            );
        return {
            kind: "wait",
            why: `a repair${handedOff.pr ? ` (PR #${handedOff.pr})` : ""} landed against ${short(red)}${handedOff.classGuard ? ` (its class guard is the owner's: issue #${handedOff.classGuard})` : ""} — health confirms on its tip`,
        };
    }
    if (facts.secondRed)
        return revertOrStop(
            facts,
            "a second RED follows a proved repair",
            revertSpent
        );

    // Rung 4 (ADR 0158 § 3): a named culprit is reverted FIRST; its issue
    // reopens and the fix-forward is that issue's ordinary pass. The fixer
    // below is only for what a revert cannot handle — the revert does not
    // apply (`revertSpent`) or the bisect named no single culprit.
    const culprits = culpritsToRevert(facts);
    if (culprits.length > 0 && !revertSpent)
        return {
            kind: "revert",
            culprits,
            attempt: 1,
            why:
                culprits.length > 1
                    ? `revert all ${culprits.length} culprits of ${short(red)} first, one PR per culprit — their issues' fresh passes land them again with the fix`
                    : `revert the culprit of ${short(red)} first — its issue's fresh pass lands it again with the fix`,
        };

    const used = fixes.reduce((n, a) => Math.max(n, a.attempt ?? 1), 0);
    if (used < MAX_FIX_ATTEMPTS)
        return {
            kind: "fix",
            attempt: used + 1,
            why:
                used === 0
                    ? `fix forward ${short(red)}${revertSpent ? " — the revert of the culprit does not apply" : " — the bisect named no culprit"}`
                    : `fixer attempt ${used} was stuck — attempt ${used + 1} of ${MAX_FIX_ATTEMPTS}`,
        };
    return {
        kind: "stop",
        why: `both fixer attempts on ${short(red)} were stuck${culprits.length === 0 ? ", and the bisect named no culprit to revert — the failure cannot be isolated" : ", and the revert of the culprit does not apply"}`,
    };
}

/**
 * The RED episode on the base's first-parent history: from the standing RED
 * (`ancestors[0]`) back to the last GREEN, every RED with its attempt record
 * and culprit, NEWEST first. AMBER and INFRA verdicts and commits with none
 * are passed over — an AMBER is a proved repair inside the same episode
 * (`lineageOf`'s second RED). Pure: the stores are the caller's readers.
 */
export function walkEpisode(
    ancestors: readonly string[],
    read: {
        status: (sha: string) => string | null;
        attempt: (sha: string) => FixAttempt | null;
        evidence: (sha: string) => string | null;
    }
): { episode: EpisodeRed[]; standingEvidence: string | null } {
    const episode: EpisodeRed[] = [];
    let standingEvidence: string | null = null;
    for (const [i, sha] of ancestors.entries()) {
        const status = read.status(sha);
        if (status === "green") break;
        if (status !== "red") continue;
        const body = read.evidence(sha);
        if (i === 0) standingEvidence = body;
        episode.push({
            sha,
            attempt: read.attempt(sha),
            culprits: parseCulprits(body),
        });
    }
    return { episode, standingEvidence };
}

/** Every fix record of the episode, newest first. */
export function fixRecordsOf(episode: readonly EpisodeRed[]): FixAttempt[] {
    return episode
        .map((r) => r.attempt)
        .filter((a): a is FixAttempt => a !== null && rungOf(a) === "fix");
}

/** Every revert record of the episode, newest first — one per RED it was
 *  made on; each names its PRs (`prsOf`, issue #7656). */
export function revertRecordsOf(episode: readonly EpisodeRed[]): FixAttempt[] {
    return episode.flatMap((r) =>
        r.attempt?.rung === "revert" ? [r.attempt] : []
    );
}

/** The episode's newest revert record, when one was made. */
export function revertRecordOf(
    episode: readonly EpisodeRed[]
): FixAttempt | null {
    for (const r of episode) if (r.attempt?.rung === "revert") return r.attempt;
    return null;
}

/** May a ladder run dispatch the next one? `hop` is its own place in the
 *  chain (0 for a run `health` dispatched). */
export function mayRedispatch(hop: number): boolean {
    return Number.isInteger(hop) && hop >= 0 && hop + 1 < MAX_HOPS;
}

/** The host of a runner named `<host>-<role>-<n>` (`runnerSpecs`), or null. */
export function hostOfRunnerName(name: string | undefined): string | null {
    const m = new RegExp(`^(.+)-(?:${RUNNER_ROLES.join("|")})-\\d+$`).exec(
        name ?? ""
    );
    return m ? m[1] : null;
}

/** What every escalation title starts with: the search key of the sweep. */
export const ESCALATION_TITLE_PREFIX = "RED ladder stopped @";

/** The stop rung's issue title: one per RED sha, its dedup key. */
export function escalationTitle(redSha: string): string {
    return `${ESCALATION_TITLE_PREFIX} ${short(redSha)}`;
}

/** The RED sha (8 hex) an escalation title names, or null for any other
 *  title — the inverse of `escalationTitle`. */
export function escalationRedOf(title: string): string | null {
    const head = `${ESCALATION_TITLE_PREFIX} `;
    if (!title.startsWith(head)) return null;
    const red = title.slice(head.length);
    return /^[0-9a-f]{8}$/.test(red) ? red : null;
}

export interface OpenEscalation {
    number: number;
    title: string;
}

export interface ResolvedEscalation {
    number: number;
    /** The RED sha its title names (8 hex). */
    red: string;
    /** The GREEN verdict's full sha that proves it resolved. */
    green: string;
}

/**
 * The open escalation issues a GREEN lineage resolves (issue #11375): the
 * stop rung's issue says "close once health reads GREEN", and nothing did —
 * every one was closed by hand, days late. Resolved iff the lineage reads
 * `green` AND that GREEN's sha descends from the escalation's RED. Every other
 * kind (a RED of any sort, AMBER, INFRA, none) resolves nothing: health has
 * not read GREEN, or not on a tip that contains the repair.
 */
export function resolvedEscalations(input: {
    open: readonly OpenEscalation[];
    lineage: Pick<Lineage, "kind" | "verdict">;
    /** Whether `red` (8 hex) is an ancestor of, or equal to, `green`. */
    descends: (red: string, green: string) => boolean;
}): ResolvedEscalation[] {
    const { kind, verdict } = input.lineage;
    if (kind !== "green" || verdict === null) return [];
    const green = verdict.sha;
    const resolved: ResolvedEscalation[] = [];
    for (const issue of input.open) {
        const red = escalationRedOf(issue.title);
        if (red !== null && input.descends(red, green))
            resolved.push({ number: issue.number, red, green });
    }
    return resolved;
}

/** The comment an escalation is closed with: the GREEN that resolved it. */
export function escalationResolvedComment(e: ResolvedEscalation): string {
    return `Resolved — health reads GREEN @ \`${short(e.green)}\`, a descendant of this RED (\`${e.red}\`). Closed by the RED ladder's housekeeping (issue #11375), as this issue's own "close once health reads GREEN" asks.`;
}

export function escalationBody(input: {
    red: string;
    why: string;
    evidence: string | null;
    runUrl?: string;
}): string {
    return [
        "## What happened",
        "",
        `The RED ladder (ADR 0156 Amendment I) stopped on the base tip \`${input.red}\`: ${input.why}.`,
        "The RED stands, so the queue admits only a declared repair and no new pass starts.",
        "",
        "## Evidence",
        "",
        input.evidence ??
            "_none published — `bun run health:status --evidence`_",
        "",
        "## What to do",
        "",
        "Repair by hand (`bun run health:fix` from a terminal), or revert the culprit yourself. Close this issue once health reads GREEN.",
        ...(input.runUrl ? ["", `Run: ${input.runUrl}`] : []),
        "",
        "## Band",
        "",
        "P0 — base tip RED",
    ].join("\n");
}

/** The branch a revert is pushed on: its repair issue's, so a `land-failed`
 *  revert is a repair pick like any pass's PR (`queue:plan`, `wt:new
 *  --resume` read `fix/issue-N`; issue #6071). */
export function revertBranch(repairIssue: number): string {
    return `fix/issue-${repairIssue}`;
}

/** One title per culprit set, its dedup key: every culprit, then the
 *  oldest one's subject (issue #7446). */
export function revertIssueTitle(
    culprits: readonly Culprit[],
    subject: string
): string {
    const refs = culprits.map((c) => (c.pr !== null ? `PR #${c.pr}` : c.sha));
    return `Revert ${refs.join(" + ")}: ${subject}`;
}

/** The sentence naming the later commits reverted with the culprit (issue
 *  #6766), or none when the culprit's revert applied alone. */
function dependentsLine(dependents: readonly Culprit[] | undefined): string[] {
    if (!dependents || dependents.length === 0) return [];
    return [
        "",
        `Reverted with it, newest first — later commits the culprit's revert conflicts with: ${dependents.map(commitRef).join(", ")}.`,
    ];
}

/** Past this many paths a revert's `## Target files` collapses to one
 *  `dir/**` glob per directory: coarse globs are allowed (issue #10060). */
const TARGET_FILES_COARSE_AFTER = 12;

/** The `## Target files` of a repair issue: the reverted commits' paths,
 *  or their directories' globs when there are many. */
export function revertTargetFiles(paths: readonly string[]): string[] {
    const unique = [...new Set(paths.filter((p) => p !== ""))].sort();
    if (unique.length <= TARGET_FILES_COARSE_AFTER) return unique;
    return [
        ...new Set(
            unique.map((p) => {
                const slash = p.lastIndexOf("/");
                return slash === -1 ? p : `${p.slice(0, slash)}/**`;
            })
        ),
    ].sort();
}

export function revertIssueBody(input: {
    red: string;
    /** Every culprit the bisect named, oldest first (issue #7446). */
    culprits: readonly Culprit[];
    why: string;
    evidence: string | null;
    /** Later commits reverted together with the culprits (issue #6766). */
    dependents?: readonly Culprit[];
    /** The reverted commits' paths, coarse globs allowed (issue #10060):
     *  `deny-guard`'s blast-radius check refuses a claim without them. */
    targetFiles?: readonly string[];
}): string {
    const whoOf = (c: Culprit) =>
        c.pr !== null
            ? `PR #${c.pr} (\`${c.sha}\`)`
            : `the direct commit \`${c.sha}\``;
    const what =
        input.culprits.length === 1
            ? `Revert ${whoOf(input.culprits[0])}, the culprit the bisect named`
            : `Revert every culprit the bisect named, in one PR — ${input.culprits.map(whoOf).join(", ")} —`;
    return [
        "## What to build",
        "",
        `${what} for the RED at \`${input.red}\`: ${input.why}. The RED ladder's first rung once a culprit is named (ADR 0158 § 3, amending ADR 0156 rungs 4–5).`,
        ...dependentsLine(input.dependents),
        "",
        "## Acceptance criteria",
        "",
        "- [ ] The revert lands through the queue as the declared repair of the RED",
        "- [ ] Health reads GREEN on its tip",
        "",
        "## Evidence",
        "",
        input.evidence ?? "_none published_",
        "",
        ...renderTargetFilesSection(input.targetFiles ?? null),
        "",
        "## Band",
        "",
        "P0 — base tip RED",
    ].join("\n");
}

export function revertPrBody(input: {
    issue: number;
    red: string;
    /** Every culprit the bisect named, oldest first, with the full sha
     *  `land` checks the tree against (issue #7446). */
    culprits: readonly RevertedCommit[];
    /** Every issue the reverted commits closed, reopened for a fresh pass. */
    culpritIssues: readonly number[];
    /** Later commits reverted together with the culprits (issue #6766). */
    dependents?: readonly RevertedCommit[];
    /** The retired lockfile rows the revert changes (issue #10060): a
     *  retirement migration's revert restores them, and `retired-rows` refuses
     *  a body that does not name each. */
    retiredRows?: readonly ChangedRetiredRow[];
}): string {
    const who = culpritsRef(input.culprits);
    return [
        input.culprits.length === 1
            ? `Reverts ${who}, the commit the RED ladder's bisect named for the RED at \`${input.red.slice(0, 12)}\` (ADR 0158 § 3, amending ADR 0156 rungs 4–5).`
            : `Reverts ${who}, every commit the RED ladder's bisect named for the RED at \`${input.red.slice(0, 12)}\` — one PR repairs the whole RED (issue #7446; ADR 0158 § 3, amending ADR 0156 rungs 4–5).`,
        ...dependentsLine(input.dependents),
        "",
        `Closes #${input.issue}`,
        "",
        input.culpritIssues.length > 0
            ? `Reopened for a fresh pass: ${input.culpritIssues.map((n) => `issue #${n}`).join(", ")}.`
            : "No issue closed by the culprit to reopen.",
        "",
        // Verified by `land`, never a bare claim (issue #6071): the base has
        // moved since the last GREEN, and batch health never walks.
        // One line per reverted commit: `land` checks each path against the
        // parent of the oldest one touching it (issue #6766).
        ...[
            ...(input.dependents ?? []).map((d) => d.full),
            ...[...input.culprits].reverse().map((c) => c.full),
        ].map(revertRestoresLine),
        ...retiredRowsSection(
            input.retiredRows ?? [],
            `RED-ladder revert of ${who} changes its retired lockfile row; the revert restores the state before the culprit`
        ),
        "",
        "## Preset scenario",
        "",
        "None owed — a revert adds no card or gameplay feature.",
    ].join("\n");
}

/**
 * The acknowledgements a revert owes `check:oracle` (issue #6936): every card
 * the revert drops from `ready` — the cards the culprit graduated — leaves the
 * pool on purpose, `trackedBy` the culprit's reopened issue, whose fresh pass
 * re-ships them. A culprit that closed no issue leaves nothing to track the
 * loss: the drop is the ladder's `intended` one.
 */
export function revertAcknowledgements(
    losses: readonly ReadyRegression[],
    input: {
        culprits: readonly Culprit[];
        culpritIssues: readonly number[];
        dependents?: readonly Culprit[];
    }
): RegressionAcknowledgement[] {
    const who = [...input.culprits, ...(input.dependents ?? [])]
        .map(commitRef)
        .join(" + ");
    const tracker = input.culpritIssues[0];
    return losses.map((loss) => ({
        oracleId: loss.oracleId,
        name: loss.name,
        ...(tracker !== undefined
            ? {
                  reason: `RED-ladder revert of ${who} drops it from ready; the fresh pass of issue #${tracker} re-ships it`,
                  trackedBy: tracker,
              }
            : {
                  reason: `RED-ladder revert of ${who} drops it from ready; the culprit closed no issue to re-ship it`,
                  intended: true as const,
              }),
    }));
}

/**
 * The issues a revert reopens for a fresh pass (issue #6766): every issue a
 * reverted PR closed, the culprit's first — the first one tracks the cards
 * the revert drops from `ready` — each once, a dependent's naming the
 * dependent that closed it.
 */
export function issuesToReopen(
    culprits: readonly Culprit[],
    dependents: readonly Culprit[],
    closedBy: (pr: number | null) => readonly number[]
): { n: number; dependent?: Culprit }[] {
    return [
        ...culprits.flatMap((c) => closedBy(c.pr).map((n) => ({ n }))),
        ...dependents.flatMap((d) =>
            closedBy(d.pr).map((n) => ({
                n,
                dependent: { sha: d.sha, pr: d.pr },
            }))
        ),
    ].filter((r, i, all) => all.findIndex((o) => o.n === r.n) === i);
}

/** The comment the culprit's reopened issue gets. */
export function reopenComment(input: {
    red: string;
    /** Every culprit the revert PR reverts (issue #7446). */
    culprits: readonly Culprit[];
    revertPr: number;
    evidence: string | null;
    /** The reverted commit that closed THIS issue, when it is a dependent
     *  reverted with the culprit rather than the culprit (issue #6766). */
    dependent?: Culprit;
}): string {
    const culprit = culpritsRef(input.culprits);
    const several = input.culprits.length > 1;
    const what =
        input.dependent !== undefined
            ? `${commitRef(input.dependent)} depends on ${culprit}, which turned the base RED at \`${input.red.slice(0, 12)}\`; PR #${input.revertPr} reverts ${several ? "them all" : "both"}. A fresh pass lands this issue again once the culprit's own issue has re-landed it, against the evidence below (ADR 0158 § 3).`
            : `${culprit} turned the base RED at \`${input.red.slice(0, 12)}\`, and PR #${input.revertPr} reverts ${several ? "them" : "it"}. A fresh pass lands this issue again WITH the fix, against the evidence below (ADR 0158 § 3).`;
    return [
        `Reopened by the RED ladder: ${what}`,
        "",
        input.evidence ?? "_no evidence published_",
    ].join("\n");
}

// ─────────────────────────────────────────────────────────────────────────────
// A Contained RED becomes blocking (ADR 0163 § 5)
// ─────────────────────────────────────────────────────────────────────────────

/** Why a Contained RED stops being contained. Events and a landing count,
 *  never a clock (ADR 0163 § 5): a quiet night consumes nothing. */
export type EscalationTrigger = "stop" | "revert-not-applied" | "landing-cap";

export interface Escalation {
    trigger: EscalationTrigger;
    why: string;
}

/** The RED that opened the episode: the OLDEST of `episode` (newest first).
 *  The landing cap counts from it, so a second RED with new names inside the
 *  episode never resets the count (ADR 0163 § 5). */
export function episodeFirstRed(
    episode: readonly EpisodeRed[]
): EpisodeRed | null {
    return episode.length > 0 ? episode[episode.length - 1] : null;
}

/** The episode's revert was tried and does not apply (a later PR depends on
 *  the culprit): a stuck record that is neither a transient failure (retried)
 *  nor the revert-set cap (a stop of its own). */
export function revertDoesNotApply(facts: LadderFacts): boolean {
    const revert = facts.episode
        .map((r) => r.attempt)
        .find((a): a is FixAttempt => a !== null && rungOf(a) === "revert");
    return (
        revert !== undefined &&
        revert.outcome === "stuck" &&
        !revert.note?.startsWith(TRANSIENT_NOTE) &&
        !revert.note?.startsWith(CAP_NOTE)
    );
}

/**
 * Does the standing Contained RED become blocking now (ADR 0163 § 5)? Pure.
 * null for a RED that is not contained — a blocking one has nothing to lose.
 * Three triggers, in this order: the ladder is at its stop rung (or already
 * stopped: `hold` — a stop whose transition failed to write is retried); the
 * revert does not apply; `LANDINGS_PER_BATCH` landings since the episode's
 * first RED. A wait, however long, is none: no clock reads here (`facts.now`
 * is not consulted).
 */
export function escalationOf(
    facts: LadderFacts,
    rung: Rung
): Escalation | null {
    if (facts.contained !== true || facts.red === null) return null;
    if (rung.kind === "stop" || rung.kind === "hold")
        return {
            trigger: "stop",
            why: `the ladder reached its stop — ${rung.why}`,
        };
    if (revertDoesNotApply(facts))
        return {
            trigger: "revert-not-applied",
            why: `the revert of the culprit of ${short(facts.red)} does not apply`,
        };
    const landings = facts.landingsSinceFirstRed ?? null;
    if (landings !== null && landings >= LANDINGS_PER_BATCH)
        return {
            trigger: "landing-cap",
            why: `${landings} commits landed since the episode's first RED ${short(episodeFirstRed(facts.episode)?.sha ?? facts.red)} (cap ${LANDINGS_PER_BATCH})`,
        };
    return null;
}

/** The standing verdict rewritten without its class: the same RED, blocking.
 *  `lineageOf` then answers `red` and the re-gate holds the queue. */
export function withoutClass(v: Verdict, at: string): Verdict {
    const out: Verdict = { ...v, at };
    delete out.redClass;
    return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// The bisect grants the class (ADR 0163 §§ 2-3)
// ─────────────────────────────────────────────────────────────────────────────

/** The test files that exercise the pipeline's own machinery: the gate, the
 *  lane, the queue, `land` and this ladder. While one is red, none of them can
 *  be trusted to contain anything, so such a RED blocks (ADR 0163 §2). A file
 *  not listed is not tooling; `health-ladder.test.ts` guards the drift. */
export const PIPELINE_TOOLING_TESTS: readonly string[] = [
    "base-drift",
    "check-lane",
    "contained-tolerance",
    "gate",
    "gate-plan",
    "gate-rule-parity",
    "gate-run",
    "health-bisect",
    "health-bisect-maintenance",
    "health-bisect-tests",
    "health-evidence",
    "health-evidence-pivot",
    "health-ladder",
    "health-pivot",
    "health-repair-proof",
    "health-status-contained",
    "health-verdict",
    "health-verdict-store",
    "land-ready-dirty-tree",
    "land-ready-local-checks",
    "land-requeue",
    "lane-sentinels",
    "lane-sources-injected",
    "lane-verdict",
    "pr-body-check",
    "pr-check-twin",
    "pr-checks",
    "pr-fixup",
    "pr-gate",
    "pr-merge",
    "pr-refresh",
    "pr-refusals",
    "pre-queue-steps",
    "queue-churn",
    "queue-hand-off",
    "queue-lint",
    "queue-plan",
    "release",
    "repair-proof",
    "workflow-structure",
].map((name) => `scripts/__tests__/${name}.test.ts`);

/** Why this failure can never be contained, or null when it can. The facts a
 *  grant and an inheritance share: a named assertion in a non-tooling test. A
 *  failing file with no name (it could not load, the excerpt was cut) refuses:
 *  the lane could not tolerate it. */
function notContainable(
    v: Pick<Verdict, "step" | "failure">,
    evidence: string | null
): string | null {
    if (baseStepName(v.step) !== "test")
        return `the failed step is \`${v.step ?? "-"}\`, not \`test\``;
    if (v.failure !== "assertion")
        return `the failure kind is \`${v.failure ?? "-"}\`, not \`assertion\``;
    if (evidence === null) return "no evidence is published";
    const tests = evidenceTests(evidence);
    if (tests.length === 0) return "the evidence names no test";
    const nameless = tests.find((t) => t.name === undefined);
    if (nameless) return `\`${nameless.file}\` failed with no test name`;
    const tooling = tests.find((t) => PIPELINE_TOOLING_TESTS.includes(t.file));
    if (tooling) return `\`${tooling.file}\` is the pipeline's own tooling`;
    return null;
}

export type ContainedGrant =
    | {
          grant: true;
          /** No culprit to revert: one P0 is owed (§ 3). */ noCulprit: boolean;
      }
    | { grant: false; why: string };

/**
 * May a bisected RED become contained (ADR 0163 §2)? ALL must hold; anything
 * unread refuses, since a RED with no class blocks. Pure. `lineage` is null
 * when it could not be read.
 */
export function containedGrant(input: {
    verdict: Pick<Verdict, "status" | "step" | "failure">;
    evidence: string | null;
    lineage: LineageKind | null;
}): ContainedGrant {
    if (input.verdict.status !== "red")
        return { grant: false, why: "no RED stands on this sha" };
    if (input.lineage === null)
        return { grant: false, why: "the lineage could not be read" };
    if (input.lineage === "second-red")
        return { grant: false, why: "a second RED follows a proved repair" };
    if (input.lineage !== "red" && input.lineage !== "contained")
        return { grant: false, why: `the lineage is ${input.lineage}` };
    const why = notContainable(input.verdict, input.evidence);
    if (why !== null) return { grant: false, why };
    const outcome = bisectOutcome(input.evidence);
    if (outcome.kind === "refused") return { grant: false, why: outcome.why };
    return { grant: true, noCulprit: outcome.kind === "no-culprit" };
}

/**
 * The class a NEW RED carries when it is written (ADR 0163 §2): a Contained RED
 * stands and this failure's names are a subset of the ones its evidence lists.
 * New names, an unread fact or a blocking lineage: none, until the bisect.
 * Never throws: a verdict write must not fail on this.
 */
export function inheritedClass(input: {
    verdict: Pick<Verdict, "step" | "failure">;
    /** This RED's own evidence, as published; null when it was not. */
    evidence: string | null;
    lineage: () => Lineage & { error?: string };
    standingEvidence: (sha: string) => string | null;
}): RedClass | undefined {
    try {
        if (notContainable(input.verdict, input.evidence) !== null)
            return undefined;
        const lineage = input.lineage();
        if (lineage.error || lineage.kind !== "contained" || !lineage.verdict)
            return undefined;
        const standing = input.standingEvidence(lineage.verdict.sha);
        if (standing === null) return undefined;
        const known = new Set(evidenceTestNames(standing));
        return evidenceTestNames(input.evidence as string).every((n) =>
            known.has(n)
        )
            ? "contained"
            : undefined;
    } catch {
        return undefined;
    }
}

/** The standing verdict rewritten with its class. */
export function withClass(v: Verdict, at: string): Verdict {
    return { ...v, redClass: "contained", at };
}

/** The P0's title: one per EPISODE, keyed on its first RED, its dedup key. */
export function noCulpritIssueTitle(firstRed: string): string {
    return `Contained RED with no culprit, since ${short(firstRed)}`;
}

/** Its body. No `## Band`: a filer never writes `P0`, and `backlog:triage`
 *  refuses the line; the `bug` + `area:workflow` labels raise it on the board
 *  (`issue-band.yml`, ADR 0143 Amendment VII), as they do the stop's issue. */
export function noCulpritIssueBody(input: {
    red: string;
    evidence: string;
    runUrl?: string;
}): string {
    return [
        "## What happened",
        "",
        `The bisect of the RED at \`${input.red}\` named no culprit: every probe ran and none reproduced it, so no revert can repair the tip (ADR 0163 § 3). The RED is contained: the queue keeps running and \`release\` stays refused. The headless fixer is also on it.`,
        "",
        "## Evidence",
        "",
        evidenceSummary(input.evidence),
        "",
        `Full evidence: \`bun run health:status --evidence ${input.red}\``,
        ...(input.runUrl ? ["", `Run: ${input.runUrl}`] : []),
        "",
        "## What to build",
        "",
        "Make the failing tests pass, or correct what they pin. Never silence one. This issue is a declared repair of the RED: a PR closing it is its repair.",
        "",
    ].join("\n");
}

/** What `settleContainedGrant` acts through: the ladder's I/O, injected. Any of
 *  them may throw; the RED then keeps blocking. */
export interface ContainedGrantEffects {
    note(line: string): void;
    readVerdict(sha: string): Verdict | null;
    readLineage(): Lineage & { error?: string };
    readEvidence(sha: string): string | null;
    write(v: Verdict): WriteOutcome;
    /** The issue of this title in ANY state, or null. */
    findIssue(title: string): number | null;
    fileIssue(title: string, body: string): number | null;
    declareRepair(issue: number): void;
    runUrl?: string;
    now(): string;
}

/** The one P0 of an episode. Never fatal: the grant already stands. */
function fileNoCulpritIssue(
    red: string,
    evidence: string,
    firstRed: string,
    fx: ContainedGrantEffects
): void {
    try {
        const title = noCulpritIssueTitle(firstRed);
        const existing = fx.findIssue(title);
        if (existing !== null) {
            fx.note(`the episode's P0 is already issue #${existing}`);
            return;
        }
        const issue = fx.fileIssue(
            title,
            noCulpritIssueBody({ red, evidence, runUrl: fx.runUrl })
        );
        if (issue === null) {
            fx.note("the episode's P0 could not be filed");
            return;
        }
        fx.declareRepair(issue);
        fx.note(`filed issue #${issue}, the episode's P0`);
    } catch (e) {
        fx.note(
            `the episode's P0 could not be filed — ${(e as Error).message}`
        );
    }
}

/**
 * The switch (ADR 0163 §§ 2-3), right after the bisect published its lines:
 * rewrite the RED with its class when `containedGrant` allows, and file the P0
 * a RED with no culprit owes. Called once per climb, never on a RED already
 * climbed: a re-read there would undo an escalation. Returns whether the class
 * was written; any failure leaves the RED blocking.
 */
export function settleContainedGrant(
    sha: string,
    fx: ContainedGrantEffects
): boolean {
    try {
        const stored = fx.readVerdict(sha);
        if (stored === null) {
            fx.note("not contained — no verdict could be read");
            return false;
        }
        if (stored.redClass === "contained") {
            fx.note("contained already — inherited when it was written");
            return false;
        }
        const lineage = fx.readLineage();
        const evidence = fx.readEvidence(sha);
        const grant = containedGrant({
            verdict: stored,
            evidence,
            lineage: lineage.error ? null : lineage.kind,
        });
        if (!grant.grant) {
            fx.note(`not contained — ${grant.why}`);
            return false;
        }
        const out = fx.write(withClass(stored, fx.now()));
        if (!out.written) {
            fx.note(`not contained — the write was declined: ${out.reason}`);
            return false;
        }
        fx.note("contained — it stops the release, not the queue (ADR 0163)");
        if (grant.noCulprit)
            fileNoCulpritIssue(
                sha,
                evidence as string,
                lineage.reds?.at(-1)?.sha ?? sha,
                fx
            );
        return true;
    } catch (e) {
        fx.note(`not contained — ${(e as Error).message}`);
        return false;
    }
}

/**
 * Whether a run whose RED ladder step did not succeed fails its `Verdict`
 * step — GitHub's failed-run email. A Contained RED sends none (ADR 0163 §
 * 5): only the transition to blocking does, from the ladder's own run. An
 * unreadable lineage fails: no email is ever dropped on a missing fact.
 */
export function verdictRunFails(input: {
    ladderSucceeded: boolean;
    kind: LineageKind;
    readError?: string;
}): boolean {
    if (input.ladderSucceeded) return false;
    if (input.readError) return true;
    return input.kind !== "contained";
}
