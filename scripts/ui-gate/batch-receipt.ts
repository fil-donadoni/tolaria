/**
 * THE BATCH RECEIPT (issue #9106) — one `check:ui` walk for several UI PRs,
 * a red attributed to the PR that caused it. Pure: no git, no browser, no gh.
 * The orchestration that builds the merged tree and walks it is
 * `batch-run.ts`; the receipt it prints is `receipt.ts`'s, with this banner.
 *
 * WHY A SCOPED RECEIPT CANNOT BE SHARED. `verify-receipt.ts` re-derives the
 * verdict block from the PR's OWN diff scope and refuses a cell outside it, so
 * a walk of PRs A+B (scope A ∪ B) is refused by both unless they reach exactly
 * the same surfaces.
 *
 * WHAT A BATCH RECEIPT CLAIMS. "The tree base + every named head, merged, held
 * every Floor and every Named Assertion on these surfaces." A PR may land on
 * it when (a) its own re-derived scope is a subset of the banner's surfaces and
 * (b) it IS one of the named heads.
 *
 * IDENTITY IS BY CONTENT, NOT BY SHA. A head sha would be wrong twice: `land:ready`'s
 * preflight rebases a PR that is behind (new sha, same change), and the
 * `pr-check` runner checks out the merge ref, whose HEAD is no head at all.
 * What the walk proved is the CONTENT of the PR's DOM-reachable paths, so that
 * is what the banner names: `domDigest` — SHA-256 over each such path and its
 * blob id at the head (`-` for a deletion). The verifier computes the same
 * digest over the landing tree; a rebase that left those files alone verifies,
 * one that changed any of them (a conflict resolution, a base change to the
 * same file) does not, and the PR walks again — fail closed. The sha stays on
 * the banner for the reader.
 */
import { createHash } from "node:crypto";
import type { AssertRow, ResultRow } from "./receipt.ts";

/** One PR merged into the walked tree. */
export interface BatchHead {
    pr: number;
    /** The head commit merged — informational, never compared. */
    sha: string;
    /** `domDigest` of the PR's DOM-reachable changed paths at `sha`. */
    dom: string;
}

/** Characters of a sha / digest the banner prints. 16 hex = 64 bits: a
 *  collision needs a deliberate attack on a receipt nobody profits from. */
export const BATCH_ID_LENGTH = 16;

/** One DOM-reachable path of a PR and its blob id at the head; `null` for a
 *  path the head deletes. */
export interface DomEntry {
    path: string;
    blob: string | null;
}

/**
 * The content identity of a PR's DOM-reachable change: SHA-256 over
 * `path\0blob` lines, sorted by path, truncated to `BATCH_ID_LENGTH`. An empty
 * list has a digest too — a PR whose diff reaches no DOM path never owes a
 * walk, but the function stays total.
 */
export function domDigest(entries: readonly DomEntry[]): string {
    const lines = [...entries]
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
        .map((e) => `${e.path}\0${e.blob ?? "-"}`);
    return createHash("sha256")
        .update(lines.join("\n"))
        .digest("hex")
        .slice(0, BATCH_ID_LENGTH);
}

/** `#9071@<sha16>~<dom16>` — the banner's spelling of one head. */
export function formatBatchHead(h: BatchHead): string {
    return `#${h.pr}@${h.sha.slice(0, BATCH_ID_LENGTH)}~${h.dom}`;
}

/** The inverse of `formatBatchHead`, or `null`. */
export function parseBatchHead(token: string): BatchHead | null {
    const m = /^#(\d+)@([0-9a-f]{7,40})~([0-9a-f]{16})$/.exec(token);
    if (!m) return null;
    return { pr: Number(m[1]), sha: m[2], dom: m[3] };
}

/** The `--batch-heads=` flag value `batch-run.ts` hands the walk: comma-joined
 *  heads in `formatBatchHead`'s spelling. */
export function parseBatchHeadsFlag(value: string): BatchHead[] {
    const tokens = value
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
    const heads = tokens.map(parseBatchHead);
    const bad = tokens.filter((_, i) => heads[i] === null);
    if (bad.length > 0 || heads.length === 0) {
        throw new Error(
            `--batch-heads= takes #<pr>@<sha>~<dom16>[,…]; could not read ${bad.join(", ") || "an empty list"}`
        );
    }
    return heads as BatchHead[];
}

/** The banner's head list, as printed: `heads #A@… #B@…`. */
export function batchHeadsText(heads: readonly BatchHead[]): string {
    return heads.map(formatBatchHead).join(" ");
}

/** What a pasted `BATCH —` banner names. Parsed, never trusted beyond the two
 *  checks `verify-receipt.ts` makes against it (scope ⊆ surfaces, a matching
 *  head); everything else is re-rendered and compared. */
export interface ParsedBatchBanner {
    base: string;
    heads: BatchHead[];
    surfaces: string[];
}

/**
 * Parse `BATCH — base <ref>, heads <h> <h>…, N surface(s) in scope: a, b (…)`.
 * The surfaces list ends at ` (` — the counts suffix `receiptKindLine` appends.
 */
export function parseBatchBanner(line: string): ParsedBatchBanner | null {
    const m =
        /^BATCH — base (\S+), heads ((?:#\d+@[0-9a-f]+~[0-9a-f]+ ?)+), (\d+) surface\(s\) in scope: (.+?) \(\d+ measured, \d+ declared unwalked\)$/.exec(
            line
        );
    if (!m) return null;
    const heads = m[2].trim().split(" ").map(parseBatchHead);
    if (heads.some((h) => h === null)) return null;
    const surfaces = m[4].split(", ").filter(Boolean);
    if (surfaces.length !== Number(m[3])) return null;
    return { base: m[1], heads: heads as BatchHead[], surfaces };
}

// ─────────────────────────────────────────────────────────────────────────────
// Attribution on red
// ─────────────────────────────────────────────────────────────────────────────

export interface BatchAttribution {
    /** The walked scope's surfaces with no red line in this run, in the
     *  scope's order — a declared-unwalked surface has no line and counts as
     *  passed, exactly as a SCOPED receipt counts it. */
    passSurfaces: string[];
    /** PRs whose whole scope passed: they get the batch receipt. */
    clean: number[];
    /** PRs a red surface belongs to ALONE, with that surface's red lines. */
    red: Map<number, string[]>;
    /** A red surface several PRs reach: re-walk it on each candidate alone. */
    ambiguous: {
        surface: string;
        candidates: number[];
        /** The batch's measured red cells and readings (issue #11848); absent
         *  when the batch measured nothing red there. */
        viewports?: string[] | null;
        readings?: string[];
    }[];
    /** A red surface NO PR's own scope reaches — the merge itself (two
     *  changes that only break together), or a surface the union scope adds
     *  through `surfaces.ts`. Every PR in the batch stays unproven on it. */
    orphan: string[];
    /** A surface ONE PR reaches whose every non-`PASS` row is `UNWALKED` /
     *  `INFRA` (issue #9549): the walk measured nothing there, so it reds
     *  nobody until a solo re-walk of those cells on its owner settles it
     *  (`settleUnmeasured`). */
    unmeasured: UnmeasuredSurface[];
    /** Every surface charged to ONE PR as RED, with the readings that charged
     *  it (issue #11848): `settleBaseOwned` takes back the charge when the
     *  base alone reads the same. Absent = none charged. */
    charges?: RedCharge[];
}

/** A red surface charged to one PR, and what it was charged on. */
export interface RedCharge {
    surface: string;
    pr: number;
    /** The viewports the red was measured at; `null` = every viewport. */
    viewports: string[] | null;
    /** The measured `FAIL` readings (`FAIL <surface> @ <vp>: <detail>`). */
    readings: string[];
    /** The exact lines this charge added to `attribution.red`. */
    redLines: string[];
}

/** One unmeasured surface and the cells to re-walk on its owner alone. */
export interface UnmeasuredSurface {
    surface: string;
    owner: number;
    /** The viewports with no measurement; `null` when a whole-surface row
     *  (unreachable, not attempted) left the surface unmeasured throughout. */
    viewports: string[] | null;
    /** The batch's `UNWALKED` / `INFRA` lines for the surface. */
    lines: string[];
}

/** `surface @ v1, v2` — the cells an unmeasured surface re-walks. */
export function unmeasuredCellsText(u: UnmeasuredSurface): string {
    return `${u.surface} @ ${u.viewports ? u.viewports.join(", ") : "every viewport"}`;
}

/** The viewports a list of row cells names, deduplicated; `null` ("every
 *  viewport") when a whole-surface row (`null`) is among them OR when none
 *  is named at all — an empty list would ask a re-walk for no viewport
 *  (issue #11966). Pure. */
export function cellViewports(
    cells: readonly (string | null)[]
): string[] | null {
    if (cells.length === 0 || cells.includes(null)) return null;
    return [...new Set(cells as string[])];
}

/**
 * Which PR each red surface belongs to. `walked` is the batch's scope (the
 * banner's surfaces). A surface is red when any of its
 * rows or assertion lines is not `PASS`; a PR is clean when no surface of
 * its own scope is red. A red surface reached by one PR reds that PR when
 * the walk MEASURED it red (a `FAIL` row, a failed assertion); one whose
 * non-`PASS` rows are all `UNWALKED` / `INFRA` measured nothing and is
 * `unmeasured` instead (issue #9549). Reached by several PRs, a red surface
 * is ambiguous until a solo re-walk settles it; by none, it is an orphan,
 * and an orphan reds nobody but proves nothing either — it is reported, and
 * the PRs it does not touch still land.
 */
export function attributeBatch(
    walked: readonly string[],
    rows: readonly ResultRow[],
    assertRows: readonly AssertRow[],
    scopes: ReadonlyMap<number, readonly string[]>
): BatchAttribution {
    const redLines = new Map<string, string[]>();
    /** Surfaces with a measured red: a `FAIL` row or a failed assertion. */
    const measuredRed = new Set<string>();
    /** Measured `FAIL` readings and viewports per surface (issue #11848). */
    const failReadings = new Map<string, string[]>();
    const failViewports = new Map<string, (string | null)[]>();
    const noteFail = (
        surface: string,
        viewport: string | null,
        line: string
    ) => {
        failReadings.set(surface, [...(failReadings.get(surface) ?? []), line]);
        failViewports.set(surface, [
            ...(failViewports.get(surface) ?? []),
            viewport,
        ]);
    };
    /** Unmeasured cells per surface; `null` = a whole-surface row. */
    const unmeasuredCells = new Map<string, (string | null)[]>();
    const push = (surface: string, line: string) => {
        const list = redLines.get(surface) ?? [];
        list.push(line);
        redLines.set(surface, list);
    };
    for (const r of rows) {
        if (r.verdict === "PASS") continue;
        push(
            r.surface,
            `${r.verdict} ${r.surface} @ ${r.viewport ?? "—"}: ${r.detail}`
        );
        if (r.verdict === "FAIL") {
            measuredRed.add(r.surface);
            noteFail(
                r.surface,
                r.viewport,
                `FAIL ${r.surface} @ ${r.viewport ?? "—"}: ${r.detail}`
            );
        } else
            unmeasuredCells.set(r.surface, [
                ...(unmeasuredCells.get(r.surface) ?? []),
                r.viewport,
            ]);
    }
    for (const a of assertRows) {
        if (a.verdict !== "PASS") {
            push(
                a.surface,
                `FAIL ${a.surface} @ ${a.viewport}: assertion ${JSON.stringify(a.label)}`
            );
            measuredRed.add(a.surface);
            noteFail(
                a.surface,
                a.viewport,
                `FAIL ${a.surface} @ ${a.viewport}: assertion ${JSON.stringify(a.label)}`
            );
        }
    }
    const passSurfaces = walked.filter((s) => !redLines.has(s));

    const red = new Map<number, string[]>();
    const ambiguous: BatchAttribution["ambiguous"] = [];
    const orphan: string[] = [];
    const unmeasured: UnmeasuredSurface[] = [];
    const charges: RedCharge[] = [];
    const measuredCharge = (
        surface: string,
        pr: number,
        redLinesOf: string[]
    ): RedCharge => {
        const vps = failViewports.get(surface) ?? [];
        return {
            surface,
            pr,
            viewports: cellViewports(vps),
            readings: failReadings.get(surface) ?? [],
            redLines: redLinesOf,
        };
    };
    for (const [surface, lines] of redLines) {
        const candidates = [...scopes]
            .filter(([, s]) => s.includes(surface))
            .map(([pr]) => pr);
        if (candidates.length === 0) orphan.push(surface);
        else if (candidates.length === 1 && !measuredRed.has(surface)) {
            const cells = unmeasuredCells.get(surface) ?? [];
            unmeasured.push({
                surface,
                owner: candidates[0],
                viewports: cellViewports(cells),
                lines,
            });
        } else if (candidates.length === 1) {
            red.set(candidates[0], [
                ...(red.get(candidates[0]) ?? []),
                ...lines,
            ]);
            charges.push(measuredCharge(surface, candidates[0], lines));
        } else {
            const { viewports, readings } = measuredCharge(surface, 0, []);
            ambiguous.push({ surface, candidates, viewports, readings });
        }
    }
    const pass = new Set(passSurfaces);
    const clean = [...scopes]
        .filter(([, s]) => s.every((surface) => pass.has(surface)))
        .map(([pr]) => pr);
    return {
        passSurfaces,
        clean,
        red,
        ambiguous,
        orphan,
        unmeasured,
        charges,
    };
}

/** What `settleUnmeasured` adds beside the settled attribution. */
export interface UnmeasuredSettle {
    attribution: BatchAttribution;
    /** PR → the cells its solo re-walk measured `PASS` (receipt comment). */
    rewalked: Map<number, string[]>;
}

/**
 * Settle the unmeasured surfaces with a solo re-walk of their cells on the
 * owning PR (issue #9549). `probes` maps each surface to that re-walk, read
 * over the re-walked cells only (`cellProbesOf`): `pass` → the surface
 * passes (it joins `passSurfaces`, the PR may land); `fail` → the owner is
 * red with the measured lines; `unsettled` (UNWALKED / INFRA again, or no
 * re-walk) → the surface stays in `unmeasured` and its owner ends UNPROVEN,
 * never red. Pure.
 */
export function settleUnmeasured(
    attribution: BatchAttribution,
    scopes: ReadonlyMap<number, readonly string[]>,
    probes: ReadonlyMap<string, PrefixProbe>
): UnmeasuredSettle {
    const red = new Map(attribution.red);
    const passSurfaces = [...attribution.passSurfaces];
    const unmeasured: UnmeasuredSurface[] = [];
    const rewalked = new Map<number, string[]>();
    const charges = [...(attribution.charges ?? [])];
    for (const u of attribution.unmeasured) {
        const probe = probes.get(u.surface) ?? { verdict: "unsettled" };
        if (probe.verdict === "pass") {
            passSurfaces.push(u.surface);
            rewalked.set(u.owner, [
                ...(rewalked.get(u.owner) ?? []),
                unmeasuredCellsText(u),
            ]);
        } else if (probe.verdict === "fail") {
            const added = [
                `${u.surface}: unmeasured in the batch, measured red when #${u.owner} was re-walked alone`,
                ...probe.lines,
            ];
            red.set(u.owner, [...(red.get(u.owner) ?? []), ...added]);
            charges.push({
                surface: u.surface,
                pr: u.owner,
                viewports: u.viewports,
                readings: probe.lines,
                redLines: added,
            });
        } else unmeasured.push(u);
    }
    const pass = new Set(passSurfaces);
    const clean = [...scopes]
        .filter(
            ([pr, s]) => !red.has(pr) && s.every((surface) => pass.has(surface))
        )
        .map(([pr]) => pr);
    return {
        attribution: {
            ...attribution,
            passSurfaces,
            red,
            unmeasured,
            clean,
            charges,
        },
        rewalked,
    };
}

/**
 * Settle the ambiguous surfaces with the solo re-walks: `solo` maps each
 * candidate PR to the surfaces that went red when it was walked alone. A
 * candidate red alone owns the surface; a surface red in the batch and green
 * on every candidate alone is an orphan — it breaks only in combination.
 */
export function settleAmbiguous(
    attribution: BatchAttribution,
    solo: ReadonlyMap<number, readonly string[]>
): BatchAttribution {
    const red = new Map(attribution.red);
    const orphan = [...attribution.orphan];
    const charges = [...(attribution.charges ?? [])];
    for (const {
        surface,
        candidates,
        viewports,
        readings,
    } of attribution.ambiguous) {
        const owners = candidates.filter((pr) =>
            (solo.get(pr) ?? []).includes(surface)
        );
        if (owners.length === 0) {
            orphan.push(surface);
            continue;
        }
        for (const pr of owners) {
            const line = `${surface}: red when #${pr} was walked alone`;
            red.set(pr, [...(red.get(pr) ?? []), line]);
            charges.push({
                surface,
                pr,
                viewports: viewports ?? null,
                readings: readings ?? [],
                redLines: [line],
            });
        }
    }
    return { ...attribution, red, ambiguous: [], orphan, charges };
}

/** A surface red on the base alone that a PR was about to be charged for. */
export interface BaseOwnedSurface {
    surface: string;
    /** The PRs that were NOT charged for it. */
    owners: number[];
    /** The base's own readings of the surface. */
    lines: string[];
}

export interface BaseOwnedSettle {
    attribution: BatchAttribution;
    baseOwned: BaseOwnedSurface[];
}

/** The red charges still standing, for the base-alone walk (issue #11848):
 *  each surface once, with the cells of every charge on it. Pure. */
export function chargedCells(
    attribution: BatchAttribution
): { surface: string; viewports: string[] | null }[] {
    const bySurface = new Map<string, string[] | null>();
    for (const c of attribution.charges ?? []) {
        const had = bySurface.get(c.surface);
        if (c.viewports === null || had === null)
            bySurface.set(c.surface, null);
        else
            bySurface.set(c.surface, [
                ...new Set([...(had ?? []), ...c.viewports]),
            ]);
    }
    return [...bySurface].map(([surface, viewports]) => ({
        surface,
        viewports,
    }));
}

/**
 * Before a measured red is charged to a PR, ask the base (issue #11848): a
 * surface the base alone already reads red — every reading the charge rests
 * on present in the base's — belongs to no head. `probes` maps each charged
 * surface to the base-alone walk of its red cells (`cellProbesOf`). `fail`
 * with the same readings → the charge is taken back (the PR ends UNPROVEN on
 * it, never RED); `pass`, different readings, or `unsettled` (the base walk
 * measured nothing / was cut short) → the charge stands. Pure.
 */
export function settleBaseOwned(
    attribution: BatchAttribution,
    probes: ReadonlyMap<string, PrefixProbe>
): BaseOwnedSettle {
    const red = new Map(attribution.red);
    const kept: RedCharge[] = [];
    const owned = new Map<string, BaseOwnedSurface>();
    for (const c of attribution.charges ?? []) {
        const probe = probes.get(c.surface);
        const same =
            probe?.verdict === "fail" &&
            c.readings.length > 0 &&
            c.readings.every((r) => probe.lines.includes(r));
        if (!same) {
            kept.push(c);
            continue;
        }
        const drop = new Set(c.redLines);
        const left = (red.get(c.pr) ?? []).filter((l) => !drop.has(l));
        if (left.length > 0) red.set(c.pr, left);
        else red.delete(c.pr);
        const entry = owned.get(c.surface) ?? {
            surface: c.surface,
            owners: [],
            lines: probe.lines,
        };
        entry.owners.push(c.pr);
        owned.set(c.surface, entry);
    }
    return {
        attribution: { ...attribution, red, charges: kept },
        baseOwned: [...owned.values()],
    };
}

/** One surface as a probe walk measured it: `fail` only on a measured
 *  `FAIL` row or failed assertion (its lines name the viewports); `pass`
 *  when every row passed; `unsettled` when the walk could not judge it
 *  (an `UNWALKED` / `INFRA` row, no row, a walk the machine cut short). */
export type PrefixProbe =
    | { verdict: "pass" }
    | { verdict: "fail"; lines: string[] }
    | { verdict: "unsettled" };

// ─────────────────────────────────────────────────────────────────────────────
// Combination breaks: the merge-order prefix settle (issue #9265)
// ─────────────────────────────────────────────────────────────────────────────

/** A surface red only in combination, and the head that completes it. */
export interface CombinationBreak {
    surface: string;
    culprit: number;
    /** The heads merged before the culprit: cleared of the surface. */
    partners: number[];
    /** The heads merged after it: unproven against a base that will change. */
    after: number[];
}

export interface PrefixSettle {
    attribution: BatchAttribution;
    combination: CombinationBreak[];
    /** Orphans green on every prefix, the full set included. */
    nonReproducible: string[];
    /** Orphans already red on the base alone: no head owns them. */
    baseRed: string[];
    /** PR → the surfaces it was cleared on, beyond the batch's passing ones. */
    cleared: Map<number, string[]>;
}

/**
 * Settle each orphan surface on merge-order prefixes (issue #9265). `order`
 * is the merged heads in merge order; `probes.get(surface)[k]` is the walk of
 * base + the first k heads (k = 0: the base alone), as far as it went. In
 * order: a `pass` goes on; an `unsettled` row settles nothing — the orphan
 * stays as it is (issue #9210: only a measured `FAIL` blames); a `fail` on
 * the base alone is the base's; a `fail` at k blames head k, clears the heads
 * before it (whose prefix passed) and leaves the heads after it unproven. An
 * orphan no prefix reproduces stays, reported non-reproducible. A PR is
 * clean when every surface of its scope passed in the batch or cleared it,
 * and it is neither red nor after a culprit. Pure.
 */
export function settleOrphans(
    attribution: BatchAttribution,
    order: readonly number[],
    scopes: ReadonlyMap<number, readonly string[]>,
    probes: ReadonlyMap<string, readonly PrefixProbe[]>
): PrefixSettle {
    const red = new Map(attribution.red);
    const orphan: string[] = [];
    const combination: CombinationBreak[] = [];
    const nonReproducible: string[] = [];
    const baseRed: string[] = [];
    const cleared = new Map<number, string[]>();
    for (const surface of attribution.orphan) {
        const rows = probes.get(surface) ?? [];
        let settled = false;
        for (let k = 0; k <= order.length; k++) {
            const probe = rows[k];
            if (!probe || probe.verdict === "unsettled") break;
            if (probe.verdict === "pass") continue;
            if (k === 0) {
                baseRed.push(surface);
                break;
            }
            const culprit = order[k - 1];
            const partners = order.slice(0, k - 1);
            const after = order.slice(k);
            const partnerText =
                partners.length > 0
                    ? `in combination with ${partners.map((p) => `#${p}`).join(", ")} (merged before it)`
                    : "with no earlier head merged";
            red.set(culprit, [
                ...(red.get(culprit) ?? []),
                `${surface}: red when #${culprit} is merged ${partnerText}`,
                ...probe.lines,
            ]);
            for (const pr of partners)
                cleared.set(pr, [...(cleared.get(pr) ?? []), surface]);
            combination.push({ surface, culprit, partners, after });
            settled = true;
            break;
        }
        if (settled) continue;
        orphan.push(surface);
        const greenThroughout =
            rows.length > order.length &&
            rows.slice(0, order.length + 1).every((p) => p.verdict === "pass");
        if (greenThroughout) nonReproducible.push(surface);
    }
    const pass = new Set(attribution.passSurfaces);
    const deferred = new Set(combination.flatMap((c) => c.after));
    const clean = [...scopes]
        .filter(
            ([pr, s]) =>
                !red.has(pr) &&
                !deferred.has(pr) &&
                s.every(
                    (surface) =>
                        pass.has(surface) ||
                        (cleared.get(pr) ?? []).includes(surface)
                )
        )
        .map(([pr]) => pr);
    return {
        attribution: { ...attribution, red, orphan, clean },
        combination,
        nonReproducible,
        baseRed,
        cleared,
    };
}

// ─────────────────────────────────────────────────────────────────────────────
// The PR body section
// ─────────────────────────────────────────────────────────────────────────────

export const BATCH_RECEIPT_START = "<!-- check:ui batch receipt -->";
export const BATCH_RECEIPT_END = "<!-- /check:ui batch receipt -->";

/**
 * `body` with the batch receipt section set to `lines` — replaced when the
 * markers are there, appended otherwise. The verifier reads the section in
 * preference to any other banner in the body (`verify-receipt.ts`
 * `extractVerdictBlock`), so an older single-PR paste above it is inert.
 */
export function withBatchReceipt(
    body: string,
    lines: readonly string[]
): string {
    const section = [
        BATCH_RECEIPT_START,
        "```",
        ...lines,
        "```",
        BATCH_RECEIPT_END,
    ].join("\n");
    const start = body.indexOf(BATCH_RECEIPT_START);
    const end = body.indexOf(BATCH_RECEIPT_END);
    if (start !== -1 && end > start) {
        return (
            body.slice(0, start) +
            section +
            body.slice(end + BATCH_RECEIPT_END.length)
        );
    }
    return `${body.replace(/\s*$/, "")}\n\n${section}\n`;
}

/** The part of `body` the verifier reads: the batch receipt section when the
 *  markers hold one, else the whole body. */
export function receiptRegion(body: string): string {
    const start = body.indexOf(BATCH_RECEIPT_START);
    const end = body.indexOf(BATCH_RECEIPT_END);
    if (start === -1 || end <= start) return body;
    return body.slice(start + BATCH_RECEIPT_START.length, end);
}
