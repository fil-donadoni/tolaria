/**
 * The nightly UI walk's consequence (ADR 0191 §6, issue #12435): one night's
 * `check:ui --all` in, tracker actions and a visual report out. No PR owes a
 * walk; a layout regression is found here, the night after it merged, and
 * repaired forward.
 *
 * ISSUES. A cell that broke a Floor, failed a Named Assertion, or a surface
 * the walk could not reach, is a failing "test" of the walk's step
 * (`UI_WALK_STEP`), grouped by its SURFACE FAMILY — so Scheduled Health's own
 * filer (`lib/health-issues.ts`) opens one issue per family, comments
 * `still red` on it the next night, and closes it the night the family walks
 * green. An INFRA cell (the machine, not the tree) is neither red nor green:
 * its family's issue is never closed on it.
 *
 * VISUAL DIFF. Every cell the walk measured is shot plain (`check:ui
 * --shots=<dir>`); each shot is compared with the previous night's of the
 * same surface × viewport, and a changed one is written beside it with a
 * diff image — a glitch no Floor describes is still seen. A pixel counts as
 * changed past `CHANNEL_TOLERANCE` on any channel; a cell counts as changed
 * when more than `CHANGED_RATIO` of its pixels did (anti-aliasing and the
 * run's own account name stay under it).
 *
 * Pure except `compareShotDirs` and `writeVisualReport`, which read and
 * write the shot directories; `scripts/ui-nightly-report.ts` is the I/O
 * around both halves.
 */
import {
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { AssertFailure, ResultRow } from "../ui-gate/receipt";
import {
    planHealthReport,
    UI_WALK_STEP,
    type FailedTest,
    type HealthPlan,
    type OpenHealthIssue,
    type RunContext,
    type RunFailures,
} from "./health-issues";
import { decodePng, encodePng, type RgbaImage } from "./png";

export { UI_WALK_STEP };

/**
 * The surface families, one issue each: a surface belongs to the LONGEST of
 * these its id starts with (`deck-builder-resume` → `deck-builder`). Every
 * walked surface has one (`ui-nightly.test.ts`): a new surface family is a
 * new row here.
 */
export const UI_SURFACE_FAMILIES: readonly string[] = [
    "auth",
    "lobby",
    "match-setup",
    "join-table",
    "deck-builder",
    "deck-detail",
    "design-system",
    "settings",
    "limited",
    "draft",
    "game",
    "coverage",
    // The design-system specimens: one dialog or one picker each, opened
    // alone (`Surface.specimen`).
    "dlg",
    "pick",
];

export function surfaceFamily(surface: string): string {
    let best: string | null = null;
    for (const f of UI_SURFACE_FAMILIES)
        if (
            (surface === f || surface.startsWith(`${f}-`)) &&
            (best === null || f.length > best.length)
        )
            best = f;
    return best ?? surface;
}

/** What `check:ui --report=<file>` writes: the verdict rows of the walk. */
export interface WalkReport {
    rows: readonly ResultRow[];
    assertFailures: readonly AssertFailure[];
}

/** One night's walk as the health filer reads a run: each broken cell a
 *  failing test of `UI_WALK_STEP`, grouped by surface family; a family whose
 *  every row passed is "printed as passing". */
export function uiWalkFailures(report: WalkReport): RunFailures {
    const tests: FailedTest[] = [];
    const notGreen = new Set<string>();
    const families = new Set<string>();
    for (const r of report.rows) {
        const family = surfaceFamily(r.surface);
        families.add(family);
        if (r.verdict === "PASS") continue;
        notGreen.add(family);
        if (r.verdict === "INFRA") continue;
        tests.push({
            step: UI_WALK_STEP,
            name: `${r.surface} @ ${r.viewport ?? "every viewport"}`,
            group: family,
            excerpt: `${r.verdict} — ${r.detail}`,
        });
    }
    for (const a of report.assertFailures) {
        const family = surfaceFamily(a.surface);
        families.add(family);
        notGreen.add(family);
        tests.push({
            step: UI_WALK_STEP,
            name: `${a.surface} @ ${a.viewport}: assert ${a.label}`,
            group: family,
            excerpt: `ASSERT FAIL ${a.label} — ${a.detail}`,
        });
    }
    return {
        tests,
        steps: [],
        judged: [UI_WALK_STEP],
        passedFiles: [...families].filter((f) => !notGreen.has(f)).sort(),
    };
}

/** The tracker actions of one night: Scheduled Health's plan over the walk's
 *  families and the open issues of the walk's own step. */
export function planUiNightly(input: {
    ctx: RunContext;
    report: WalkReport;
    open: readonly OpenHealthIssue[];
}): HealthPlan {
    return planHealthReport({
        ctx: input.ctx,
        failures: uiWalkFailures(input.report),
        open: input.open.filter((i) => i.marker.step === UI_WALK_STEP),
        openKnown: new Set(),
        known: [],
    });
}

// ─── The visual diff ───────────────────────────────────────────────────────

/** Per-channel difference a pixel may show and still be the same pixel. */
export const CHANNEL_TOLERANCE = 24;
/** Share of a cell's pixels that must change for the cell to have changed. */
export const CHANGED_RATIO = 0.001;

export interface ImageDiff {
    changedPixels: number;
    ratio: number;
    /** The current screen faded, changed pixels in red. */
    diff: RgbaImage;
}

export function diffImages(prev: RgbaImage, cur: RgbaImage): ImageDiff {
    const { width, height } = cur;
    const data = new Uint8Array(width * height * 4);
    const sameSize = prev.width === width && prev.height === height;
    let changed = 0;
    for (let p = 0; p < width * height; p++) {
        const i = p * 4;
        let moved = !sameSize;
        if (sameSize)
            for (let k = 0; k < 4 && !moved; k++)
                moved =
                    Math.abs(prev.data[i + k] - cur.data[i + k]) >
                    CHANNEL_TOLERANCE;
        if (moved) {
            changed++;
            data[i] = 255;
            data[i + 1] = 0;
            data[i + 2] = 0;
        } else {
            const lum =
                (cur.data[i] * 299 +
                    cur.data[i + 1] * 587 +
                    cur.data[i + 2] * 114) /
                1000;
            const faded = Math.round(255 - (255 - lum) * 0.3);
            data[i] = faded;
            data[i + 1] = faded;
            data[i + 2] = faded;
        }
        data[i + 3] = 255;
    }
    const total = width * height;
    return {
        changedPixels: changed,
        ratio: total === 0 ? 0 : changed / total,
        diff: { width, height, data },
    };
}

export type ShotStatus = "changed" | "unchanged" | "new" | "gone";

export interface ShotCompare {
    surface: string;
    viewport: string;
    file: string;
    status: ShotStatus;
    /** Share of pixels changed; 1 for a new size, 0 when not compared. */
    changedRatio: number;
    /** Set for a changed cell only. */
    diff?: RgbaImage;
}

const SHOT_FILE = /^(.+)__([^_]+)\.png$/;

function shotsIn(dir: string | null): Map<string, string> {
    const out = new Map<string, string>();
    if (dir === null || !existsSync(dir)) return out;
    for (const f of readdirSync(dir))
        if (SHOT_FILE.test(f)) out.set(f, join(dir, f));
    return out;
}

/** Every shot of tonight against last night's of the same cell. */
export function compareShotDirs(
    prevDir: string | null,
    curDir: string
): ShotCompare[] {
    const prev = shotsIn(prevDir);
    const cur = shotsIn(curDir);
    const out: ShotCompare[] = [];
    for (const file of [...new Set([...prev.keys(), ...cur.keys()])].sort()) {
        const [, surface, viewport] = SHOT_FILE.exec(file)!;
        const p = prev.get(file);
        const c = cur.get(file);
        if (c === undefined) {
            out.push({
                surface,
                viewport,
                file,
                status: "gone",
                changedRatio: 0,
            });
            continue;
        }
        if (p === undefined) {
            out.push({
                surface,
                viewport,
                file,
                status: "new",
                changedRatio: 0,
            });
            continue;
        }
        const d = diffImages(
            decodePng(readFileSync(p)),
            decodePng(readFileSync(c))
        );
        out.push(
            d.ratio > CHANGED_RATIO
                ? {
                      surface,
                      viewport,
                      file,
                      status: "changed",
                      changedRatio: d.ratio,
                      diff: d.diff,
                  }
                : {
                      surface,
                      viewport,
                      file,
                      status: "unchanged",
                      changedRatio: d.ratio,
                  }
        );
    }
    return out;
}

export interface ReportContext {
    sha: string;
    /** The sha the previous night walked; null when there is none. */
    previousSha: string | null;
}

function esc(s: string): string {
    return s.replace(
        /[&<>"]/g,
        (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!
    );
}

function stem(file: string): string {
    return file.replace(/\.png$/, "");
}

function count(compares: readonly ShotCompare[], s: ShotStatus): number {
    return compares.filter((c) => c.status === s).length;
}

/** The report page: one block per changed cell — last night, tonight, the
 *  diff — and a count of the rest. */
export function renderReportHtml(
    compares: readonly ShotCompare[],
    ctx: ReportContext
): string {
    const changed = compares.filter((c) => c.status === "changed");
    const against =
        ctx.previousSha === null
            ? "no previous night to compare with: every shot is new"
            : `against the previous night, <code>${esc(ctx.previousSha.slice(0, 12))}</code>`;
    const blocks = changed.map((c) => {
        const s = esc(stem(c.file));
        return [
            `<section><h2>${esc(c.surface)} @ ${esc(c.viewport)} — ${(c.changedRatio * 100).toFixed(2)}% of pixels</h2>`,
            `<div class="row">`,
            `<figure><img src="changed/${s}.prev.png" alt="last night"><figcaption>last night</figcaption></figure>`,
            `<figure><img src="changed/${s}.png" alt="tonight"><figcaption>tonight</figcaption></figure>`,
            `<figure><img src="changed/${s}.diff.png" alt="diff"><figcaption>diff (red = changed)</figcaption></figure>`,
            `</div></section>`,
        ].join("\n");
    });
    const listed = (s: ShotStatus) =>
        compares
            .filter((c) => c.status === s)
            .map((c) => `${esc(c.surface)} @ ${esc(c.viewport)}`)
            .join(", ") || "none";
    return [
        "<!DOCTYPE html>",
        '<html lang="en"><head><meta charset="utf-8"><title>check:ui nightly — visual diff</title>',
        "<style>body{font:14px system-ui;margin:24px}.row{display:flex;gap:12px;align-items:flex-start}figure{margin:0;max-width:33%}img{max-width:100%;border:1px solid #ccc}</style>",
        "</head><body>",
        `<h1>check:ui nightly — <code>${esc(ctx.sha.slice(0, 12))}</code></h1>`,
        `<p>${against}.</p>`,
        `<p>${count(compares, "changed")} changed · ${count(compares, "unchanged")} unchanged · ${count(compares, "new")} new · ${count(compares, "gone")} gone</p>`,
        ...blocks,
        `<p><strong>New:</strong> ${listed("new")}</p>`,
        `<p><strong>Gone:</strong> ${listed("gone")}</p>`,
        "</body></html>",
        "",
    ].join("\n");
}

/** The job summary's lines for the visual half. */
export function visualSummaryLines(
    compares: readonly ShotCompare[],
    ctx: ReportContext
): string[] {
    const changed = compares.filter((c) => c.status === "changed");
    return [
        `visual diff ${ctx.previousSha === null ? "(no previous night)" : `against ${ctx.previousSha.slice(0, 12)}`}: ${changed.length} changed, ${count(compares, "unchanged")} unchanged, ${count(compares, "new")} new, ${count(compares, "gone")} gone`,
        ...changed.map(
            (c) =>
                `  changed ${c.surface} @ ${c.viewport} — ${(c.changedRatio * 100).toFixed(2)}% of pixels`
        ),
    ];
}

/** Writes `index.html` and, for each changed cell, last night's shot,
 *  tonight's and the diff under `changed/`. */
export function writeVisualReport(
    outDir: string,
    compares: readonly ShotCompare[],
    ctx: ReportContext,
    dirs?: { prev: string; cur: string }
): void {
    mkdirSync(join(outDir, "changed"), { recursive: true });
    for (const c of compares) {
        if (c.status !== "changed" || c.diff === undefined) continue;
        const s = stem(c.file);
        writeFileSync(
            join(outDir, "changed", `${s}.diff.png`),
            encodePng(c.diff)
        );
        if (dirs) {
            writeFileSync(
                join(outDir, "changed", `${s}.prev.png`),
                readFileSync(join(dirs.prev, c.file))
            );
            writeFileSync(
                join(outDir, "changed", `${s}.png`),
                readFileSync(join(dirs.cur, c.file))
            );
        }
    }
    writeFileSync(join(outDir, "index.html"), renderReportHtml(compares, ctx));
}
