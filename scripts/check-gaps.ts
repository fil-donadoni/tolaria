#!/usr/bin/env bun
/**
 * Derived Op census — the shrink-only Grammar Gap allowlist (ADR 0105 § 7.3,
 * ADR 0137, PRD issue #3820 stories 8 and 12).
 *
 * An Op of the Mechanics Registry is GRAMMAR-COVERED when at least one
 * Compiled Definition emits it. Coverage is DERIVED — read off the lockfile's
 * `opsUsed`, never declared — so the census cannot be talked into agreeing
 * with itself. `quarantine` counts alongside `ready`, because quarantine is a
 * trust gate on the CARD, not on the grammar that produced it.
 *
 * Every implemented Op nothing emits must carry a row in
 * `data/grammar-gaps.json` naming the issue that will close it. The allowlist
 * ONLY SHRINKS:
 *
 *   - a row whose Op became emitted must be removed (the rule landed);
 *   - a row whose Op left the implemented registry must be removed;
 *   - a NEW row is never legal. A newly implemented Op therefore has exactly
 *     one exit — the grammar rule that emits it (ADR 0137: "/new-op ends with
 *     the rule that emits the Op, or with the open gap"). Demanding a row and
 *     forbidding its addition is the same demand stated twice, deliberately:
 *     it is what stops the allowlist from becoming a parking lot.
 *
 * Shrink is proven against the allowlist's PREVIOUS REVISION in HEAD's own
 * history, not against a hand-kept count: a row this commit has and its
 * predecessor did not is a row that was added. Only the commit that introduces
 * the file has no predecessor, and there the shrink check is announced as
 * skipped rather than passed silently.
 *
 * ── Bot Gaps are filed (PRD issue #3820 story 12) ─────────
 *
 * Every Bot Gap key an UNPLAYABLE card of the active Target carries
 * (`inScopeBotGapKeys` over `unplayableActiveIds` — the scope `gaps:sync`
 * creates issues by, issue #14056) must have its `bot` claim row with an issue
 * number. Not shrink-only — the sweep's verdicts move with the Bot — just
 * filed. A key no such card carries is reported in the lockfile's table and
 * owed nothing here.
 *
 * ── Hand-tail markers name their claim (PRD issue #4509) ──
 *
 * A card carrying a `hand-tail:` marker AND a `hand-tail` claim row must name
 * the claim's issue in its marker: the marker names the claim, the writing PR
 * closes it. A card written by another issue (a C-cluster slice writing
 * several cards) otherwise leaves its claim open forever.
 *
 * Offline and ~1s: the committed lockfile, the registry, the Target Lists and
 * the card set sources, no network, no corpus. Under the ≤ 10 s lane budget,
 * so `CHEAP_GUARDS` admits it on any diff that can move it and
 * Scheduled Health runs it (`HEALTH_GUARD_STEPS`, `scripts/lib/health-step.ts`), and is never
 * composed into `check:all` or `check:pr`, which every diff pays whole
 * (asserted by `check-gaps.test.ts`).
 *
 * Run: bun run check:gaps
 */
import { loadBladeMustCovered } from "./lib/blade-must-covered";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
    EFFECT_OP_REGISTRY,
    type EffectOpRow,
} from "../convex/cards/mechanicsRegistry";
import {
    computedGapKeys,
    inScopeBotGapKeys,
    rankedCardIds,
    unplayableActiveIds,
} from "./lib/gap-kinds";
import { handWrittenOracleIds } from "./lib/coverage-context";
import { matchingClusterIssues, signatureMatches } from "./lib/gap-issues";
import { opGapKey } from "./lib/grammar-gaps";
import {
    auditSentenceKinds,
    baselineSentenceKinds,
    EFFECT_CLAUSE_PATH,
    effectSentenceKinds,
    renderSentenceKinds,
} from "./lib/sentence-kinds";
import {
    handTailClaimMismatches,
    isExempting,
    scanFilesForCompilerGaps,
    type CompilerGapMarker,
    type HandTailClaimMismatch,
} from "./lib/compiler-gap-markers";
import { collectSetFiles } from "./lib/divergence-markers";
import { botHash, FINDINGS_PATH, parseFindings } from "./lib/oracle-bot-reach";
import {
    mergeAllBotVerdicts,
    type BotFindingVerdict,
} from "./lib/bot-findings-merge";
import {
    claimId,
    CLUSTER_KINDS,
    gapIndex,
    parseClaimRows,
    parseClusterRows,
    readTargetRegistry,
    resolveContext,
    SET_FILE_COLOURS,
    type CardMatch,
    type ClaimRow,
    type ClusterKind,
    type ClusterRow,
    type CutRow,
    type SetFileColour,
} from "./lib/targets";
import { parseLockfile, type Lockfile } from "./lib/oracle-lockfile";

export const ALLOWLIST_PATH = "data/grammar-gaps.json";
export const LOCKFILE_PATH = "data/oracle-compiled.json";

/** A row of the allowlist, as committed. */
export interface GapRow {
    /** The gap's stable key — `opGapKey(op)`, shared with `gaps:sync`. */
    readonly key: string;
    readonly op: string;
    /** The open issue that closes the gap by landing the emitting rule. */
    readonly issue: number;
}

export interface Allowlist {
    readonly note?: string;
    readonly ops: readonly GapRow[];
    /**
     * The other five kinds `gaps:sync` files (issue #3869), each row the same
     * `{ key, issue }` shape as an `ops` row plus the `kind` that names its key
     * scheme. Read back by `parseClaimRows` / `parseClaims` (`lib/targets.ts`);
     * this census neither reads nor guards them — the shrink-only invariant is
     * about `ops` alone.
     */
    readonly claims?: readonly ClaimRow[];
    /**
     * The Cluster Signatures of the Gap Clusters (ADR 0146, issue #4677),
     * authored by `/cluster-gaps`, read by `gaps:sync` through
     * `parseClusterRows` (`lib/targets.ts`), which validates them fail-closed.
     */
    readonly clusters?: readonly ClusterRow[];
    /**
     * The standing Cluster Cut tickets (ADR 0146 § Decision 7, issue #4681),
     * one row per kind, authored by `gaps:sync` itself — the "clusters-adjacent
     * record" it finds its own ticket by, never written by `/cluster-gaps`.
     */
    readonly cuts?: readonly CutRow[];
}

export type Violation =
    | { kind: "missing"; op: string }
    | { kind: "covered"; op: string }
    | { kind: "unknown-op"; op: string }
    | { kind: "duplicate"; op: string }
    | { kind: "malformed"; op: string; detail: string }
    | { kind: "grown"; op: string }
    | { kind: "exempt-emitted"; op: string };

/** An Op the registry declares no Grammar Rule can emit (ADR 0162). */
export interface CensusExemption {
    readonly op: string;
    readonly reason: string;
}

/** The citation a `notGrammarEmittable` reason must carry: the decision. */
const EXEMPTION_CITATION = /\bADR \d{4}\b/;

/**
 * Split the registry's `implemented` Ops into the ones the census owes a
 * Grammar Rule and the ones declared `notGrammarEmittable` (ADR 0162) — an Op
 * whose argument is a key into a closure-backed registry, so no Grammar Rule
 * can emit it without minting a per-card key. A declared Op owes no allowlist
 * row; its reason must cite an ADR, and a Compiled Definition that emits it
 * anyway reds `exempt-emitted`. A `planned` row is neither: no card may use
 * it, so nothing can emit it.
 */
export function censusedOps(
    rows: readonly Pick<EffectOpRow, "op" | "status" | "notGrammarEmittable">[]
): { implemented: string[]; exempt: CensusExemption[] } {
    const implemented: string[] = [];
    const exempt: CensusExemption[] = [];
    for (const r of rows) {
        if (r.status !== "implemented") continue;
        if (r.notGrammarEmittable === undefined) implemented.push(r.op);
        else exempt.push({ op: r.op, reason: r.notGrammarEmittable });
    }
    return { implemented, exempt };
}

export interface CensusInput {
    /** Ops the registry marks `implemented` — the only ones a card may use —
     *  minus the `exempt` ones. */
    readonly implemented: readonly string[];
    /** Implemented Ops declared `notGrammarEmittable` (ADR 0162). */
    readonly exempt?: readonly CensusExemption[];
    /** Ops emitted by at least one `ready`/`quarantine` Compiled Definition. */
    readonly emitted: ReadonlySet<string>;
    readonly allowlist: Allowlist;
    /** The allowlist's previous revision, or null when there is none. */
    readonly baseline: Allowlist | null;
}

export interface CensusResult {
    readonly violations: readonly Violation[];
    readonly implementedCount: number;
    readonly emittedCount: number;
    readonly allowlistedCount: number;
    readonly exemptCount: number;
    readonly baselineChecked: boolean;
}

/**
 * The whole verdict, pure over its four inputs. Violations come back sorted by
 * Op within a kind so two runs over one tree print one list.
 */
export function auditOpCensus(input: CensusInput): CensusResult {
    const { implemented, emitted, allowlist, baseline } = input;
    const exempt = input.exempt ?? [];
    const violations: Violation[] = [];
    const implementedSet = new Set(implemented);
    const seen = new Set<string>();

    const opOf = (row: GapRow | null): string =>
        row !== null && typeof row.op === "string" ? row.op : "";

    for (const row of [...allowlist.ops].sort((a, b) => {
        const [x, y] = [opOf(a), opOf(b)];
        return x < y ? -1 : x > y ? 1 : 0;
    })) {
        if (opOf(row) === "") {
            violations.push({
                kind: "malformed",
                op: JSON.stringify(row?.op ?? null),
                detail: "row has no `op`",
            });
            continue;
        }
        if (seen.has(row.op)) {
            violations.push({ kind: "duplicate", op: row.op });
            continue;
        }
        seen.add(row.op);

        if (!Number.isInteger(row.issue) || row.issue <= 0) {
            violations.push({
                kind: "malformed",
                op: row.op,
                detail: `\`issue\` is ${JSON.stringify(row.issue)}, want a positive integer`,
            });
        }
        if (row.key !== opGapKey(row.op)) {
            violations.push({
                kind: "malformed",
                op: row.op,
                detail: `\`key\` is ${JSON.stringify(row.key)}, want ${JSON.stringify(opGapKey(row.op))}`,
            });
        }
        if (!implementedSet.has(row.op)) {
            violations.push({ kind: "unknown-op", op: row.op });
        } else if (emitted.has(row.op)) {
            violations.push({ kind: "covered", op: row.op });
        }
    }

    for (const op of [...implemented].sort()) {
        if (!emitted.has(op) && !seen.has(op)) {
            violations.push({ kind: "missing", op });
        }
    }

    for (const { op, reason } of [...exempt].sort((a, b) =>
        a.op < b.op ? -1 : a.op > b.op ? 1 : 0
    )) {
        if (!EXEMPTION_CITATION.test(reason)) {
            violations.push({
                kind: "malformed",
                op,
                detail: "`notGrammarEmittable` cites no ADR (want `ADR NNNN`)",
            });
        }
        if (emitted.has(op)) violations.push({ kind: "exempt-emitted", op });
    }

    if (baseline !== null) {
        const before = new Set(baseline.ops.map((r) => r.op));
        for (const op of [...seen].sort()) {
            if (!before.has(op)) violations.push({ kind: "grown", op });
        }
    }

    return {
        violations,
        implementedCount: implemented.length,
        emittedCount: emitted.size,
        allowlistedCount: allowlist.ops.length,
        exemptCount: exempt.length,
        baselineChecked: baseline !== null,
    };
}

/**
 * Ops emitted by at least one `ready` or `quarantine` Compiled Definition.
 *
 * `opsUsed` is optional on `CardRow` because an `unparsed` row has none.
 * Absent on a COMPILED row it would read as "emits nothing", which is a silent
 * false `missing` for whatever that card's definition really emits — and a
 * `missing` has no legal exit, since a row may not be added. So it throws: a
 * census that cannot see a compiled definition's Ops has not been taken.
 */
export function emittedOps(
    cards: readonly {
        readonly name?: string;
        readonly state: string;
        readonly opsUsed?: readonly string[];
    }[]
): Set<string> {
    const emitted = new Set<string>();
    for (const card of cards) {
        if (card.state !== "ready" && card.state !== "quarantine") continue;
        if (card.opsUsed === undefined) {
            throw new Error(
                `${LOCKFILE_PATH}: ${card.name ?? "a card"} is \`${card.state}\` with no \`opsUsed\` — regenerate with \`bun run oracle:compile\``
            );
        }
        for (const op of card.opsUsed) emitted.add(op);
    }
    return emitted;
}

export function parseAllowlist(text: string): Allowlist {
    const parsed = JSON.parse(text) as Allowlist;
    if (!Array.isArray(parsed.ops)) {
        throw new Error(`${ALLOWLIST_PATH}: no \`ops\` array`);
    }
    return parsed;
}

/**
 * The allowlist's PREVIOUS REVISION in HEAD's own history — the tree this one
 * must not have grown against. `null` when there is none, i.e. the commit that
 * introduced the file (or a history too shallow to reach its parent).
 *
 * NOT the merge-base with the base branch, which is what shipped first and was
 * structurally vacuous where it mattered: `check:gaps` runs ONLY in `health`,
 * and `health` gates a `git worktree add --detach <base tip>`. There
 * `merge-base(HEAD, origin/<base>)` IS `HEAD`, so the baseline was the very
 * file being audited, `grown` could never fire, and a branch that implemented
 * an Op and allowlisted it in the same commit landed green — the parking lot
 * this guard exists to prevent (review of PR #3878).
 *
 * Shrink-only is a PER-COMMIT invariant, so the file's own previous revision is
 * the right baseline and is well-defined on a branch, on the base tip, and in a
 * detached worktree alike.
 */
export function baselineAllowlist(root: string): Allowlist | null {
    // The allowlist is ~140 KB and grows: past the 1 MB default `git show`
    // would ENOBUFS and the baseline silently read as none (issue #6642).
    const git = (args: string[]) =>
        spawnSync("git", args, {
            cwd: root,
            encoding: "utf8",
            maxBuffer: 64 * 1024 * 1024,
        });
    const prev = git([
        "log",
        "--format=%H",
        "--skip=1",
        "-1",
        "HEAD",
        "--",
        ALLOWLIST_PATH,
    ]);
    if (prev.status !== 0) return null;
    const at = prev.stdout.trim();
    if (at === "") return null;
    const show = git(["show", `${at}:${ALLOWLIST_PATH}`]);
    if (show.status !== 0) return null;
    return parseAllowlist(show.stdout);
}

/**
 * The in-scope Bot Gap keys with no `bot` claim row, sorted — the whole
 * verdict of the Bot Gap half (module header). Pure over its two inputs.
 */
export function unclaimedBotGaps(
    inScope: readonly string[],
    claims: readonly ClaimRow[]
): string[] {
    const claimed = new Set(
        claims.filter((row) => row.kind === "bot").map((row) => row.key)
    );
    return inScope.filter((key) => !claimed.has(key)).sort();
}

export function renderBotGaps(
    inScope: number,
    unclaimed: readonly string[]
): string {
    if (unclaimed.length === 0)
        return `✓ gaps: ${inScope} Bot Gap key(s) an unplayable active-Target card carries — every one filed`;
    return [
        `… gaps: ${unclaimed.length} of ${inScope} in-scope Bot Gap key(s) have no \`bot\` claim row yet — pending, not red:\n`,
        ...unclaimed.map((key) => `  - ${key}`),
        "",
        "  `land`'s post-merge `gaps:sync` files them, clustered (issue #5301);",
        "  `bun run gaps:sync` does the same by hand.",
    ].join("\n");
}

/** `@<date>` commit markers, each followed by that commit's patch. */
const COMMIT_DATE_LINE = /^@(\d{4}-\d{2}-\d{2})$/;
const ADDED_BOT_CLAIM_LINE = /^\+\s*"kind":\s*"bot",?\s*$/;

/**
 * Bot claim rows the allowlist gained per day (issue #4944) — `gaps:sync`
 * writes one per Bot Gap it files, so the count is the treadmill's rate. Pure
 * over `git log -p --format=@%as -- ${ALLOWLIST_PATH}`; a day with none is
 * absent. Informational: no gate reads it.
 */
export function botGapsFiledPerDay(log: string): Map<string, number> {
    const perDay = new Map<string, number>();
    let day: string | null = null;
    const lines = log.split("\n");
    lines.forEach((line, i) => {
        const date = COMMIT_DATE_LINE.exec(line);
        if (date !== null) {
            day = date[1]!;
            return;
        }
        // A `claims` row is kind then key; a `cuts` row is kind then issue.
        if (
            day !== null &&
            ADDED_BOT_CLAIM_LINE.test(line) &&
            /"key":/.test(lines[i + 1] ?? "")
        )
            perDay.set(day, (perDay.get(day) ?? 0) + 1);
    });
    return new Map([...perDay].sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function renderBotGapCensus(
    perDay: ReadonlyMap<string, number>
): string {
    if (perDay.size === 0)
        return "census: Bot Gaps filed per day (last 7 days): none";
    const total = [...perDay.values()].reduce((a, b) => a + b, 0);
    return `census: Bot Gaps filed per day (last 7 days): ${[...perDay].map(([d, n]) => `${d} ${n}`).join(", ")} — ${total} total`;
}

function readBotGapCensus(root: string): string {
    const log = spawnSync(
        "git",
        ["log", "--since=7.days", "--format=@%as", "-p", "--", ALLOWLIST_PATH],
        { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
    );
    // No history (a shallow or detached checkout) reads as "unknown", never "none".
    if (log.status !== 0)
        return "census: Bot Gaps filed per day: unavailable (git log failed)";
    return renderBotGapCensus(botGapsFiledPerDay(log.stdout));
}

export function renderHandTailClaims(
    mismatches: readonly HandTailClaimMismatch[]
): string {
    if (mismatches.length === 0)
        return "✓ gaps: every `hand-tail:` marker names its `hand-tail` claim's issue";
    return [
        `✗ gaps: ${mismatches.length} \`hand-tail:\` marker(s) name another issue than the card's \`hand-tail\` claim:\n`,
        ...mismatches.map(
            (m) =>
                `  - ${m.card}: marker names #${m.markerIssue}, claim is #${m.claimIssue}`
        ),
        "",
        "  Re-point the marker to the claim's issue: the marker names the claim,",
        "  the writing PR closes it (issue #4514). Closing the claim issue alone",
        "  does NOT clear this — the claim row outlives it, and this check is",
        "  offline (issue #4774).",
    ].join("\n");
}

/** The three halves' combined verdict — pure, so the exit code is tested. */
export function gapsVerdict(
    census: CensusResult,
    inScopeBotGaps: number,
    unclaimed: readonly string[],
    mismatches: readonly HandTailClaimMismatch[]
): { ok: boolean; out: string } {
    return {
        // `unclaimed` is PENDING, never red (issue #4944): a branch's new keys
        // are filed by `land`'s post-merge `gaps:sync` (issue #5301), after the
        // lane that runs this.
        ok: census.violations.length === 0 && mismatches.length === 0,
        out: [
            render(census),
            renderBotGaps(inScopeBotGaps, unclaimed),
            renderHandTailClaims(mismatches),
        ].join("\n"),
    };
}

// ── Gap Cluster census (ADR 0146 § Decision 8, issue #4682) ──────────────
//
// Informational, NEVER red — no gate reads it, `gapsVerdict.ok` never sees it
// (issue #4681 already ships `clusters` rows and their matcher; this only
// prints what they resolve to, so a cutter can tighten a signature). Pure
// over the LIVE keys this run computes (never a claim row's mere presence —
// a closed gap's row stays forever, and reporting it here would read a dead
// claim as a live ambiguity) and the `clusters` rows read off the allowlist.

/** One live gap, in the shape `signatureMatches` is asked about. */
export interface LiveGapKey {
    readonly kind: ClusterKind;
    readonly key: string;
    readonly card?: CardMatch;
}

const HAND_TAIL_SET_FILE =
    /(?:^|[\\/])sets[\\/]([a-z0-9]+)[\\/](\w+)\.cards\.ts$/i;

/** The `{ set, colour }` a `hand-tail:` marker's own file is written in — the
 *  file IS the card's set file (ADR 0043), so no catalogue lookup is owed.
 *  `undefined` for a legacy flat `sets/<code>.ts` or an unrecognised colour:
 *  such a card then matches no `hand-tail` Cluster Signature, same as a card
 *  the Full Catalogue does not know (`gaps-sync.ts`'s `readSetFileMatches`). */
export function handTailCardMatch(file: string): CardMatch | undefined {
    const m = HAND_TAIL_SET_FILE.exec(file);
    if (m === null) return undefined;
    const colour = m[2]!.toLowerCase();
    if (!(SET_FILE_COLOURS as readonly string[]).includes(colour))
        return undefined;
    return { set: m[1]!.toLowerCase(), colour: colour as SetFileColour };
}

/**
 * Every LIVE gap key this run computes, across the five signature-clustered
 * kinds (`migration` is out of scope, ADR 0146 § Decision 8) — pure over the
 * lockfile, the Bot Reach Findings report, and the `hand-tail:` markers
 * `handTailClaimMismatches` already scanned. `grammar` unions the derived Op
 * census (`(op) › …`, {@link opGapKey}) with the fragment-level Grammar Gaps
 * `computedGapKeys` reads off the fragment table — the two key schemes the
 * module header's "ops rows are grammar rows" note describes.
 *
 * `bot` is the WHOLE-CORPUS set (`computedGapKeys`'s own `.bot`), never the
 * ranked slice `unclaimedBotGaps` is scoped to: a Bot Gap key whose cards fell
 * out of ranked scope while the Bot still cannot play them is "merely absent
 * from scope", not gone (`gap-kinds.ts`'s own docstring) — reading it as gone
 * here would print it as a dead signature or drop it from the residual count,
 * exactly the false "gone" the ranked scope exists to avoid drawing. `null`
 * (no report, or one that disagrees with the lockfile) reports no `bot` key
 * at all rather than risk a spurious one off the lockfile's own fallback.
 */
export function liveClusterKeys(
    lock: Pick<Lockfile, "cards" | "fragments">,
    implemented: readonly string[],
    emitted: ReadonlySet<string>,
    botFindings: ReadonlyMap<string, BotFindingVerdict> | null,
    handTailMarkers: readonly (CompilerGapMarker & { readonly file: string })[],
    mustCovered?: ReadonlySet<string>
): LiveGapKey[] {
    const computed = computedGapKeys(lock, botFindings, mustCovered);
    const keys: LiveGapKey[] = [];
    for (const op of implemented)
        if (!emitted.has(op)) keys.push({ kind: "grammar", key: opGapKey(op) });
    for (const key of computed.grammar) keys.push({ kind: "grammar", key });
    for (const key of computed.mechanic) keys.push({ kind: "mechanic", key });
    for (const key of computed.scenario) keys.push({ kind: "scenario", key });
    for (const key of computed.bot ?? []) keys.push({ kind: "bot", key });
    for (const marker of handTailMarkers) {
        if (marker.kind !== "hand-tail" || !isExempting(marker)) continue;
        keys.push({
            kind: "hand-tail",
            key: marker.card,
            card: handTailCardMatch(marker.file),
        });
    }
    return keys;
}

/** A live key two or more Cluster Signatures claim — the lowest issue number
 *  is the one `matchCluster` would adopt into first (ADR 0146 § Decision 3);
 *  offline, `check:gaps` cannot ask which is OPEN, so this names every match
 *  and the lowest as the would-be winner, never a verdict `gaps:sync` owes. */
export interface ClusterAmbiguity {
    readonly kind: ClusterKind;
    readonly key: string;
    /** Ascending; `issues[0]` is the lowest-numbered match. */
    readonly issues: readonly number[];
}

/** One kind's count of live, claimed keys no Cluster Signature matches — a
 *  forgotten single, ripe for `/cluster-gaps` once its kind crosses the
 *  threshold (ADR 0146 § Decision 7). Counted, never enumerated: the
 *  allowlist carries hundreds of claims and this runs on every `health`. */
export interface ResidualSingles {
    readonly kind: ClusterKind;
    readonly count: number;
}

export interface ClusterCensusResult {
    readonly ambiguities: readonly ClusterAmbiguity[];
    readonly residualSingles: readonly ResidualSingles[];
    /** Cluster issue numbers whose signature matches no live key. */
    readonly deadSignatures: readonly number[];
}

/**
 * The three halves of the census, pure over its inputs. `claims` is every
 * `(kind, key, issue)` row the allowlist carries (`ops` + `claims`,
 * {@link parseClaimRows}) — a claim whose key is not among `liveKeys` is a
 * closed or stale gap, never reported (its row stays forever; that is not
 * this census's business).
 */
export function censusClusters(
    liveKeys: readonly LiveGapKey[],
    claims: readonly ClaimRow[],
    clusters: readonly ClusterRow[]
): ClusterCensusResult {
    const ambiguities: ClusterAmbiguity[] = [];
    for (const key of liveKeys) {
        const issues = matchingClusterIssues(key, clusters);
        if (issues.length >= 2) ambiguities.push({ ...key, issues });
    }
    ambiguities.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

    const liveById = new Map(
        liveKeys.map((key) => [claimId(key.kind, key.key), key] as const)
    );
    const residualCounts = new Map<ClusterKind, number>();
    for (const kind of CLUSTER_KINDS) residualCounts.set(kind, 0);
    for (const row of claims) {
        if (!(CLUSTER_KINDS as readonly string[]).includes(row.kind)) continue;
        const kind = row.kind as ClusterKind;
        const live = liveById.get(claimId(kind, row.key));
        if (live === undefined) continue;
        if (matchingClusterIssues(live, clusters).length === 0)
            residualCounts.set(kind, (residualCounts.get(kind) ?? 0) + 1);
    }
    const residualSingles = CLUSTER_KINDS.map((kind) => ({
        kind,
        count: residualCounts.get(kind) ?? 0,
    }));

    const deadSignatures = clusters
        .filter((row) => !liveKeys.some((key) => signatureMatches(row, key)))
        .map((row) => row.issue)
        .sort((a, b) => a - b);

    return { ambiguities, residualSingles, deadSignatures };
}

export function renderClusterCensus(result: ClusterCensusResult): string {
    const clean =
        result.ambiguities.length === 0 &&
        result.residualSingles.every((r) => r.count === 0) &&
        result.deadSignatures.length === 0;
    if (clean)
        return (
            "✓ gaps: Gap Cluster census clean — no signature ambiguity, " +
            "no residual single, no dead signature (ADR 0146, informational)"
        );
    const lines = [
        "· gaps: Gap Cluster census (ADR 0146, informational — never red):",
        "",
    ];
    if (result.ambiguities.length === 0) {
        lines.push("  no live key matches two or more Cluster Signatures");
    } else {
        lines.push(
            `  ${result.ambiguities.length} live key(s) matched by two or more Cluster Signatures:`
        );
        for (const a of result.ambiguities)
            lines.push(
                `    - [${a.kind}] ${a.key}: #${a.issues.join(", #")} — #${a.issues[0]} would win (lowest)`
            );
    }
    lines.push(
        "",
        `  residual singles per kind: ${result.residualSingles.map((r) => `${r.kind} ${r.count}`).join(", ")}`
    );
    if (result.deadSignatures.length > 0)
        lines.push(
            "",
            `  ${result.deadSignatures.length} Cluster Signature(s) match no live key: #${result.deadSignatures.join(", #")}`
        );
    return lines.join("\n");
}

// ── Refused-layout census (issue #8060) ──────────────────────────────────
//
// Informational, NEVER red — `gapsVerdict.ok` never sees it and nothing files
// from it. A layout the compiler refuses whole holds a card only if a Target
// asks for that card: `gaps:sync` files fragment gaps for `enforced` Targets
// alone, and a priority Target's hand-shipped card is never claimed. So a
// refused layout otherwise carries no signal outside `oracle:report --gaps`.

/** The `(card)` key of a whole-layout refusal; `compileCard` writes the reason. */
const REFUSED_LAYOUT_KEY = /^\(card\) › layout "([^"]+)" is not in grammar v0/;

/** The layout a Grammar Gap key refuses whole, or undefined for any other key. */
export function refusedLayoutOf(key: string): string | undefined {
    return REFUSED_LAYOUT_KEY.exec(key)?.[1];
}

export interface RefusedLayout {
    readonly layout: string;
    /** Corpus cards `unparsed` on this refusal. */
    readonly cards: number;
    /** How many of them a ranked Target (priority ∪ enforced) holds. */
    readonly ranked: number;
    /** The `grammar` claim row's issue naming this key, or null. */
    readonly issue: number | null;
}

/** Pure over the lockfile: most cards first, then by layout name. */
export function censusRefusedLayouts(
    lock: Pick<Lockfile, "cards" | "fragments">,
    ranked: ReadonlySet<string>,
    claims: readonly ClaimRow[]
): RefusedLayout[] {
    const { gapKeys } = gapIndex(lock);
    const issues = new Map(
        claims
            .filter((row) => row.kind === "grammar")
            .map((row) => [row.key, row.issue] as const)
    );
    const rows = new Map<string, RefusedLayout>();
    for (const card of lock.cards) {
        if (card.state !== "unparsed") continue;
        for (const key of gapKeys(card)) {
            const layout = refusedLayoutOf(key);
            if (layout === undefined) continue;
            const row = rows.get(layout);
            rows.set(layout, {
                layout,
                cards: (row?.cards ?? 0) + 1,
                ranked:
                    (row?.ranked ?? 0) + (ranked.has(card.oracleId) ? 1 : 0),
                issue: issues.get(key) ?? null,
            });
        }
    }
    return [...rows.values()].sort(
        (a, b) => b.cards - a.cards || a.layout.localeCompare(b.layout)
    );
}

export function renderRefusedLayouts(rows: readonly RefusedLayout[]): string {
    if (rows.length === 0)
        return "✓ gaps: refused-layout census clean — the compiler admits every layout (informational)";
    return [
        "· gaps: Oracle layouts the compiler refuses (issue #8060, informational — never red):",
        "",
        ...rows.map(
            (row) =>
                `  ${row.layout}: ${row.cards} card(s), ${row.ranked} ranked — ${row.issue === null ? "no claim" : `issue #${row.issue}`}`
        ),
    ].join("\n");
}

const EXITS: Record<Violation["kind"], string> = {
    missing:
        "implemented, emitted by no Compiled Definition, and NOT allowlisted.\n" +
        "    The allowlist is shrink-only — do not add a row. Land the grammar\n" +
        "    rule that emits the Op (ADR 0137, `/new-op` ends with it), or\n" +
        "    retire the Op.",
    covered:
        "now emitted by a Compiled Definition — its rule landed.\n" +
        "    Delete the row: the allowlist only shrinks.",
    "unknown-op":
        "allowlisted but not a censused `implemented` row of EFFECT_OP_REGISTRY.\n" +
        "    Delete the row (the Op was renamed, retired, is `planned`, or is\n" +
        "    declared `notGrammarEmittable`, ADR 0162).",
    duplicate: "allowlisted twice — one row per Op.",
    malformed: "malformed row.",
    grown:
        "added to the allowlist on this branch.\n" +
        "    The allowlist only shrinks (ADR 0105 § 7.3): a new Op never enters it.",
    "exempt-emitted":
        "declared `notGrammarEmittable`, yet a Compiled Definition emits it.\n" +
        "    The declaration is wrong: drop it from the registry row (ADR 0162).",
};

/** Whether `grown` was evaluated at all — printed on BOTH verdicts, so a green
 *  never hides an unrun check and a red says which checks ran. */
function baselineLine(result: CensusResult): string {
    return result.baselineChecked
        ? "shrink verified against the allowlist's previous revision"
        : "no previous revision of the allowlist — shrink check SKIPPED";
}

export function render(result: CensusResult): string {
    if (result.violations.length === 0) {
        return (
            `✓ gaps: ${result.implementedCount} implemented Ops — ` +
            `${result.emittedCount} grammar-covered, ` +
            `${result.allowlistedCount} allowlisted, ` +
            `${result.exemptCount} not grammar-emittable; ${baselineLine(result)}`
        );
    }
    const lines = [
        `✗ gaps: ${result.violations.length} violation(s) of the derived Op census:\n`,
    ];
    for (const v of result.violations) {
        const detail = v.kind === "malformed" ? ` ${v.detail}` : "";
        lines.push(`  - ${v.op}: ${EXITS[v.kind]}${detail}`);
    }
    lines.push(
        `\n  Coverage is DERIVED from \`opsUsed\` in ${LOCKFILE_PATH} ` +
            `(\`ready\` + \`quarantine\`);\n` +
            `  the allowlist is ${ALLOWLIST_PATH}; ${baselineLine(result)}.\n` +
            `  See ADR 0105 § 7.3.`
    );
    return lines.join("\n");
}

async function main(): Promise<void> {
    const root = resolve(".");
    const lock = parseLockfile(readFileSync(LOCKFILE_PATH, "utf8"));
    const allowlist = parseAllowlist(readFileSync(ALLOWLIST_PATH, "utf8"));
    const { implemented, exempt } = censusedOps(EFFECT_OP_REGISTRY);
    const emitted = emittedOps(lock.cards);
    const result = auditOpCensus({
        implemented,
        exempt,
        emitted,
        allowlist,
        baseline: baselineAllowlist(root),
    });
    const findingsPath = join(root, FINDINGS_PATH);
    const findings = existsSync(findingsPath)
        ? parseFindings(readFileSync(findingsPath, "utf8"))
        : null;
    const botMerge = mergeAllBotVerdicts(findings, lock.cards, botHash(root));
    const registry = readTargetRegistry(root);
    const mustCovered = await loadBladeMustCovered();
    const ranked = rankedCardIds(registry, resolveContext(root, lock));
    // The filer's own creation scope (issue #14056): a findings-only card is
    // hand-written, so playable, and no Target ranks a key through it.
    const inScope = inScopeBotGapKeys(
        lock.cards,
        unplayableActiveIds(
            registry,
            resolveContext(root, lock),
            handWrittenOracleIds()
        ),
        botMerge.merged,
        new Set(),
        mustCovered
    );
    const claims = parseClaimRows(allowlist, ALLOWLIST_PATH);
    const unclaimed = unclaimedBotGaps(inScope, claims);
    const markers = scanFilesForCompilerGaps(
        collectSetFiles(join(root, "convex", "cards", "sets"))
    );
    const mismatches = handTailClaimMismatches(markers, claims);
    const { ok, out } = gapsVerdict(
        result,
        inScope.length,
        unclaimed,
        mismatches
    );
    const clusterCensus = renderClusterCensus(
        censusClusters(
            liveClusterKeys(
                lock,
                implemented,
                emitted,
                botMerge.merged,
                markers,
                mustCovered
            ),
            claims,
            parseClusterRows(allowlist, ALLOWLIST_PATH)
        )
    );
    const layoutCensus = renderRefusedLayouts(
        censusRefusedLayouts(lock, ranked, claims)
    );
    const botCensus = readBotGapCensus(root);
    // The shrink-only census of effect-sentence kinds (issue #6557, issue
    // #6714, `lib/sentence-kinds.ts`): the table of whole-sentence kinds may
    // only lose rows to the Verb Frame layer — the kinds read off the source
    // at HEAD are a subset of those at the merge-base with the base branch
    // (at `HEAD^` on the base tip). No committed list.
    const kinds = auditSentenceKinds({
        head: effectSentenceKinds(
            readFileSync(join(root, EFFECT_CLAUSE_PATH), "utf8")
        ),
        baseline: baselineSentenceKinds(root),
    });
    const kindsOut = renderSentenceKinds(kinds);
    const report = `${out}\n${kindsOut}\n\n${clusterCensus}\n\n${layoutCensus}\n${botCensus}`;
    if (ok && kinds.violations.length === 0) {
        console.log(report);
        return;
    }
    console.error(report);
    process.exit(1);
}

if (import.meta.main) await main();
