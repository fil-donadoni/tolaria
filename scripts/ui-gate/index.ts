#!/usr/bin/env bun
/**
 * `bun run check:ui` — the headless six-viewport + axe lane (issue #2580,
 * base slice #2512; the sixth viewport since issue #8321).
 *
 * WHY THIS EXISTS. `.claude/rules/chrome-debug.md` demands a browser receipt
 * for any diff that can change what a user sees, and until now that rule was
 * enforced by nothing: the `dom` vitest project runs on happy-dom, which has
 * no layout engine, so "the card is in the document" passes on a screen where
 * the card sits in a 24px window. #2511 shipped exactly that with the whole
 * `dom` project green — 90 of 95 card images occluded at 390x844. CLAUDE.md's
 * own norm applies: a rule that CAN be enforced mechanically belongs in a
 * script the gate runs.
 *
 * WHAT IT DOES. Owns the whole lifecycle, so a run is reproducible and nothing
 * about it depends on what the developer happens to have open:
 *
 *   1. checks the Convex deployment answers (fail fast, never hang);
 *   2. starts its OWN Vite on 127.0.0.1 and a free port, waits for readiness,
 *      and tears it down on exit — the repo's `dev` script is left alone;
 *   3. registers the run's OWN throwaway account (`lane-account.ts`), signs every viewport in as it, and destroys it — with every
 *      row it owns — however the run ends;
 *   4. for each of the six Viewport Matrix viewports (ADR 0101; the DPR 1
 *      desktop on the `cards` surfaces only, in the full Chromium, ADR 0168),
 *      walks every surface in `surfaces.ts`, runs the occlusion probe
 *      (`probe.js`, the same file the manual runbook points at) and axe-core;
 *   5. holds every Floor at zero (`floors.ts`, ADR 0132) and exits non-zero on
 *      a broken Floor OR on a coverage hole. Shape Readings are printed, never
 *      compared;
 *   6. screenshots a FAILING cell only, its offenders outlined, and posts the
 *      run's shots as one comment on the branch's PR or issue
 *      (`failure-shot.ts`, `publish-shots.ts`) — never a verdict.
 *
 * COVERAGE IS AN ASSERTION, NOT A BEST EFFORT. A surface that could not be
 * reached — the scenario row is missing, an active game blocks the route,
 * login failed — prints UNWALKED and fails the run. The only surface skipped is
 * one `UNWALKED_SURFACES` declares, in code, with its issue. The one thing that
 * never happens is a silent green. The shapes and their handling are
 * documented in `receipt.ts`.
 *
 * THE RECEIPT HAS TWO BLOCKS (ADR 0132 §6): the verdict block — banner, one
 * line per surface × viewport, coverage line — which `land` re-derives from the
 * diff's scope, then `DIAGNOSTIC_SEPARATOR` and the diagnostic block — Shape
 * Readings, infra signatures, load, console errors, wall time — which it never
 * reads.
 *
 * THE MACHINE IS NOT THE TREE. A walk cut short by the machine —
 * a backend function past its execution limit, a Convex server error, a
 * navigation or step timeout, a screen that never settled — is classified by
 * its signature (`infra-verdict.ts`) and retried after the 1-minute load drops,
 * recreating the lane's game when the surface plays in one. A cell that still
 * fails on a busy machine stands as `INFRA — <signature>, load <n>`: unproven,
 * never green, never a UI failure. Nothing is measured before it is a Settled
 * Screen (`settle.ts`), and the diagnostic block prints the machine load at the
 * start and end of the run.
 *
 * NOT PART OF `check:all`. The full gate is offline by contract and already
 * mutex-held; booting a browser inside it would tax every session that never
 * touches the DOM. This is a standalone command a UI diff runs, and its output
 * is the receipt that goes in the PR.
 *
 * Usage:
 *   bun run check:ui
 *   bun run check:ui -- --surface=lobby,deck-builder     # subset, same rules
 *   bun run check:ui -- --keep-user                     # leave the run's
 *                                                        # account in place and
 *                                                        # print its credentials
 *   bun run check:ui -- --scope-only                     # print the diff's
 *                                                        # scope and whether a
 *                                                        # walk is owed (`walk:
 *                                                        # owed` / `not owed`
 *                                                        # + the rule), no browser
 *   bun run check:ui -- --all                            # force the full scope
 *   bun run check:ui -- --parallel=1                     # override the count
 *                                                        # the machine sized
 *   bun run check:ui -- --scope-only --base=<ref>        # scope of the diff
 *                                                        # against another ref
 *   bun run check:ui -- --no-publish                     # keep failure shots
 *                                                        # local (no PR/issue
 *                                                        # comment)
 *   bun run check:ui -- --viewport=1440x900x1            # a matrix subset:
 *                                                        # DIAGNOSTIC, never
 *                                                        # a receipt; with
 *                                                        # --surface= and no
 *                                                        # cell between them,
 *                                                        # exit 2 (#11849)
 *   bun run check:ui -- --raster-dump=<dir>              # 3× crops of every
 *                                                        # sampled face
 *   bun run check:ui -- --batch=9071,9096                # ONE walk for several
 *                                                        # PRs merged together,
 *                                                        # red attributed per PR
 *                                                        # (`batch-run.ts`)
 *
 * SPEED IS SIZED TO THE MACHINE (`parallel.ts`). The five
 * viewports are walked `viewportParallelism(ncpu, totalMemory)` at a time —
 * five contexts on an 8-core box, never fewer than two (`MIN_PARALLELISM`)
 * — except ONE while a heavy gate holds the machine,
 * the load average not consulted — each in its own browser context, each parallel LANE
 * signed in as its own lane account (a lane walks its viewports one after
 * another, so the account is the LANE's), because the one-game-per-account
 * lobby gate would otherwise serialise the contexts. The count changes the
 * WALL TIME and nothing else: cells are
 * collected and printed in the fixed Viewport Matrix order (`parallel.ts`), so
 * the verdict block `land` re-derives is byte-identical whatever N was.
 *
 * SCOPE (ADR 0131). Every run starts by printing which
 * surfaces the diff against the base branch can reach
 * (`scripts/lib/ui-scope.ts`), or FULL and why. A run started with neither
 * `--surface=` nor `--all` walks exactly that scope: FULL prints `RECEIPT`, a
 * narrower scope prints `SCOPED` naming the base and the surfaces, and an empty
 * scope prints a `SCOPED` receipt that walked nothing — no deployment, no
 * browser. `land` re-derives the scope from the PR's diff and refuses a
 * `SCOPED` receipt that does not match it. A hand-picked `--surface=` subset
 * is still a `DIAGNOSTIC`. A specimen row (`Surface.specimen`) is scoped by
 * its section + mount, not by the design-system page's whole closure, and a
 * type-only import is no edge. `--all` is what batch health
 * runs, as its last step (`HEALTH_SCRIPTS`): the every-surface walk backstops
 * what a scoped PR receipt accepts not to see, and never runs on a PR.
 *
 * Env:
 *   VITE_CONVEX_URL   the deployment to talk to (environment, else the
 *       gitignored `.env.local`). It must be LOCAL: the lane account's role
 *       grant and teardown refuse any other deployment. No credentials are
 *       read — each run mints its own account.
 *
 * Exit codes:
 *   0  PASS
 *   1  a non-PASS verdict (a Floor, a coverage hole, UNWALKED, INFRA)
 *   2  usage, configuration, or any other fatal error
 *   3  `DEPLOYMENT_DOWN_EXIT` (`lib/convex-reachable.ts`): the deployment at
 *      VITE_CONVEX_URL did not answer. Its own code so the health gate records
 *      `infra`, never a RED tip; `bun run convex:ensure` starts it.
 *   4  `DEPLOYMENT_SKEW_EXIT` (`lib/deployment-skew.ts`):
 *      the deployment serves the primary checkout's convex/ tree, and that is
 *      not this tree's (outside its own diff) — before the first cell, or
 *      mid-walk. INFRA with the reason, never `unsettled` cells.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Page } from "playwright";
import {
    brokenFloors,
    readingsOf,
    UNWALKED_SURFACES,
    type AxeCount,
    type Offender,
    type ProbeResult,
    type Readings,
    type SquareExample,
    type SoftExample,
} from "./floors.ts";
import { blurredOf, describeRaster, softWhy } from "./raster.ts";
import { measureRaster, type RasterDump } from "./raster-measure.ts";
import {
    DIAGNOSTIC_SEPARATOR,
    DIGEST_HEADER,
    diagnosticLines,
    evaluateRun,
    verdictBlockLines,
    verdictDigestLines,
    type Evaluation,
    type DiffScope,
    type InfraCell,
    type SurfaceWalk,
} from "./receipt.ts";
import { landingDiffScope, landingWalkOwed } from "./verify-receipt.ts";
import { parseBatchHeadsFlag, type BatchHead } from "./batch-receipt.ts";
import {
    assertLabelsBySurface,
    evaluateAssertions,
    type AssertResult,
} from "./assertions.ts";
import {
    SURFACES,
    SURFACE_IDS,
    Unreachable,
    recreateLaneGame,
    type Surface,
    type WalkContext,
} from "./surfaces.ts";
import {
    VIEWPORTS,
    VIEWPORT_IDS,
    rendererOf,
    requestedSurfaceCoverage,
    viewportIdsFor,
    viewportWalks,
    type Viewport,
} from "./viewports.ts";
import {
    createLaneFleet,
    installSignalTeardown,
    LaneAccountError,
    localConvexRunner,
    newLaneAccount,
    newRunId,
    passwordSeedDeck,
    passwordSeedJoinTable,
    passwordSignUp,
    runScreenshotDir,
    withLaneFleet,
    type LaneMember,
} from "./lane-account.ts";
import {
    collectRun,
    growingLimit,
    parallelismLine,
    parseParallelOverride,
    runPool,
    viewportParallelism,
    type PoolGrowth,
    type ViewportResult,
} from "./parallel.ts";
import { BASE_BRANCH, ORIGIN_BASE } from "../lib/branches.ts";
import { primaryCheckout } from "../lib/primary-checkout.ts";
import {
    DEPLOYMENT_SKEW_EXIT,
    readDeploymentSkew,
    skewRemedy,
} from "../lib/deployment-skew.ts";
import {
    DEPLOYMENT_DOWN_EXIT,
    reachable,
    readEnvLocal,
} from "../lib/convex-reachable.ts";
import {
    renderUiScope,
    renderScopeDecision,
    isAfkSession,
    scopeStopExit,
    renderWalkOwed,
    type UiScope,
    type WalkOwed,
} from "../lib/ui-scope.ts";
import { FUNCTION_TIMEOUT_PATTERN, type RetryPolicy } from "./infra-verdict.ts";
import {
    convexProbe,
    DeploymentDownAbort,
    probeStateLabel,
    untilDeploymentDown,
    watchDeployment,
} from "./deployment-watch.ts";
import {
    DeadlineExpired,
    deadlineFromEnv,
    openCellsLines,
    runCellAttempts,
    withDeadline,
    type AttemptResult,
} from "./cell-deadline.ts";
import {
    cellProgressLine,
    heartbeatLine,
    startHeartbeat,
    type ViewportActivity,
} from "./heartbeat.ts";
import { consoleErrorDetail } from "./console-detail.ts";
import { createAttemptConsole } from "./attempt-console.ts";
import {
    NETWORK_INSTRUMENT_SOURCE,
    trackPageRequests,
    waitForSettledScreen,
} from "./settle.ts";
import { runSettleSelfCheck } from "./settle-selfcheck.ts";
import {
    assertAndShoot,
    shotFileName,
    type FailedCell,
    type OutlineSpec,
} from "./failure-shot.ts";
import {
    orderCells,
    publishEnv,
    publishFailedShots,
    spawnGh,
} from "./publish-shots.ts";
import {
    bindWalkLedger,
    cellTimingSuffix,
    emptyTimings,
    emptyWalkSplit,
    floorLines,
    newWalkLedger,
    phaseSummaryLines,
    timed,
    timedWalk,
    unbindWalkLedger,
    walkSplitSuffix,
    walkSplitSummaryLines,
    type CellTiming,
    type FloorStep,
    type PhaseTimings,
    type WalkSplit,
} from "./phase-timing.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const PROBE_PATH = path.join(HERE, "probe.js");
const OVERLAY_PATH = path.join(HERE, "overlay.js");
const AXE_PATH = path.join(REPO_ROOT, "node_modules", "axe-core", "axe.min.js");
/** Each run writes its failure shots under `<root>/<runId>/` (issue #3626,
 *  failing cells only since issue #6145). */
const SHOT_ROOT = path.join(REPO_ROOT, ".claude", "telemetry", "ui-gate");

const STRESS_SCENARIO_LABEL = "UI stress — full board, full hand, deep piles";
const YIELDS_SCENARIO_LABEL = "UI yields — two spells on the stack";
const BOARD_SCENARIO_LABEL = "UI board — ordinary mid-game position";
const COMBAT_SCENARIO_LABEL = "UI combat — blocks owed on a confirmed attack";
const CHOICE_SCENARIO_LABEL =
    "UI choice — a card pick over the board, seven candidates";
const SOURCE_CHOICE_SCENARIO_LABEL =
    "UI source choice — a spell on the stack as a source of your choice";
const STACK_TARGETS_SCENARIO_LABEL =
    "UI stack targets — six items, graveyard and stack targets";

/**
 * The Infra Verdict's retry policy (issue #3644): three attempts per cell, and
 * before each retry a wait, sampled every 5s, for the 1-minute load average to
 * drop under the threshold — continued only while the load is FALLING and for
 * at most 30s (issue #4687; it was 90s spent in full on a load that never
 * moved). The threshold is the CPU count — at or over it every core has a
 * queue — unless `TOLARIA_UI_GATE_LOAD_THRESHOLD` says otherwise.
 */
const RETRY_POLICY: RetryPolicy = {
    maxAttempts: 3,
    loadThreshold:
        Number(process.env.TOLARIA_UI_GATE_LOAD_THRESHOLD) || os.cpus().length,
    pollMs: 5_000,
    maxWaitMs: 30_000,
};

/**
 * Cell and run deadlines (issue #4912). A cell ATTEMPT — walk, settle, probe,
 * axe, screenshot, assertions — past `CELL_DEADLINE_MS` has its page closed and
 * fails as `cell-deadline`, retried under `RETRY_POLICY`; the slowest walks
 * (a game played to a combat step) take well under a minute, and the settle
 * wait alone is capped at 30s. The run as a whole gets `RUN_DEADLINE_MS`,
 * against a measured 4–29 min for a full five-viewport walk.
 */
const CELL_DEADLINE_MS = deadlineFromEnv(
    process.env.TOLARIA_UI_GATE_CELL_DEADLINE_MS,
    180_000
);
const RUN_DEADLINE_MS = deadlineFromEnv(
    process.env.TOLARIA_UI_GATE_RUN_DEADLINE_MS,
    60 * 60_000
);
/**
 * The deployment watch's cadence (issue #6081): two consecutive failed probes
 * abort the run as `DEPLOYMENT_DOWN_EXIT`, so a backend that dies mid-walk
 * costs about two of these, never the run deadline.
 */
const DEPLOYMENT_PROBE_MS = deadlineFromEnv(
    process.env.TOLARIA_UI_GATE_PROBE_MS,
    15_000
);
/** How long a failed attempt's verdict waits for one console error's resolved
 *  arguments (issue #6087): a page-side read, so a hung page falls back to the
 *  text instead of holding the cell. */
const CONSOLE_DETAIL_WAIT_MS = 2_000;
/** The live heartbeat's cadence (issue #6072): a walk is never silent longer. */
const HEARTBEAT_MS = deadlineFromEnv(
    process.env.TOLARIA_UI_GATE_HEARTBEAT_MS,
    30_000
);

/** One cell's measurement, as an attempt returns it. */
interface MeasuredCell {
    probe: ProbeResult;
    axe: AxeCount;
    asserts: readonly AssertResult[];
    /** Whether the attempt wrote a failure shot (issue #6145). */
    shot: boolean;
}

function loadAverage(): number {
    return os.loadavg()[0];
}

/** Printed in the diagnostic block, which `land` never reads: the load is what
 *  a reader needs to judge an INFRA cell, and it differs between two runs of
 *  one tree without meaning anything. */
function machineLoadLine(start: number, end: number): string {
    return `machine load: start ${start.toFixed(1)}, end ${end.toFixed(1)} (1-minute average, ${os.cpus().length} cpus, retry threshold ${RETRY_POLICY.loadThreshold})`;
}

/** The run's evaluation against the real surface table, viewport matrix and
 *  declared-unwalked list. */
function evaluate(
    knownIds: readonly string[],
    walks: readonly SurfaceWalk[],
    diffScope: DiffScope | null,
    matrix: readonly Viewport[] = VIEWPORTS
): Evaluation {
    const viewportsOf = (surface: string) =>
        viewportIdsFor(SURFACE_BY_ID.get(surface) ?? {}, matrix);
    return evaluateRun({
        // A surface owing no cell in this matrix (a `cardsOnly`-only
        // `--viewport=` subset) is outside the run, not unwalked.
        knownSurfaceIds: knownIds.filter((id) => viewportsOf(id).length > 0),
        walks,
        definedSurfaceIds: SURFACE_IDS,
        viewportIds: matrix.map((v) => v.id),
        viewportsOf,
        drawsCards: (surface) => SURFACE_BY_ID.get(surface)?.cards === true,
        unwalked: UNWALKED_SURFACES,
        diffScope,
        assertsBySurface: assertLabelsBySurface(SURFACES),
        // A viewport subset is never a receipt (issue #8321): the rows it
        // owes are fewer than the scope's, and `land` would refuse them.
        ...(matrix.length !== VIEWPORTS.length
            ? {
                  diagnosticReason: `--viewport= subset (${matrix.map((v) => v.id).join(", ")}) — the scope owes every viewport`,
              }
            : {}),
    });
}

const SURFACE_BY_ID = new Map(SURFACES.map((s) => [s.id, s] as const));

/**
 * Print the receipt — the verdict block, the separator, the diagnostic block
 * closed by this run's own facts — then the summary. Returns the exit code.
 */
function printReceipt(
    ev: Evaluation,
    runFacts: readonly string[],
    passed: string
): number {
    log("\n─── check:ui ───────────────────────────────────────────────────");
    for (const line of verdictBlockLines(ev)) log(line);
    // The digest form, right under the block it stands for (issue #4419).
    // The block outgrew GitHub's 65,536-character pull-request body at 52
    // surfaces, and the PR paste is this lane's whole enforcement; these
    // three lines carry the same claim, and `verify-receipt` accepts either.
    log(DIGEST_HEADER);
    for (const line of verdictDigestLines(ev)) log(line);
    log(DIAGNOSTIC_SEPARATOR);
    for (const line of diagnosticLines(ev)) log(line);
    for (const line of runFacts) log(line);
    if (ev.failures.length > 0) {
        log("\n✗ check:ui FAILED");
        for (const f of ev.failures) log(`  · ${f}`);
        return 1;
    }
    log(`\n✓ check:ui passed${passed}`);
    return 0;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─────────────────────────────────────────────────────────────────────────────
// Small utilities
// ─────────────────────────────────────────────────────────────────────────────

class FatalError extends Error {}

/** The deployment did not answer: exits `DEPLOYMENT_DOWN_EXIT`, never 2, so
 *  the health gate can tell a down backend from a red tree (issue #4943). */
class DeploymentDownError extends FatalError {}

/** The deployment serves code other than the walked tree: exits
 *  `DEPLOYMENT_SKEW_EXIT` (issues #6132, #6133). */
class DeploymentSkewError extends FatalError {}

/**
 * Why the deployment does not serve this tree's Convex code, or null. The
 * deployment is `convex dev` in the PRIMARY checkout; this tree's own
 * convex/ diff against `origin/<base>` is excused — the deployment cannot be
 * serving a PR's changes. A git failure reads as no skew.
 */
function deploymentSkewNow(): string | null {
    try {
        const d = readDeploymentSkew({
            primary: primaryCheckout(REPO_ROOT),
            base: BASE_BRANCH,
            walked: REPO_ROOT,
            ownDiffFrom: ORIGIN_BASE,
        });
        return d.kind === "skew" ? d.reason : null;
    } catch {
        return null;
    }
}

function skewError(reason: string, when: string): DeploymentSkewError {
    return new DeploymentSkewError(
        `deployment skew ${when} — ${reason}. INFRA, not the tree: ${skewRemedy(primaryCheckout(REPO_ROOT), BASE_BRANCH)}.`
    );
}

function log(message: string): void {
    process.stdout.write(`${message}\n`);
}

async function freePort(): Promise<number> {
    return await new Promise((resolve, reject) => {
        const srv = createServer();
        srv.on("error", reject);
        srv.listen(0, "127.0.0.1", () => {
            const addr = srv.address();
            if (addr === null || typeof addr === "string") {
                reject(new Error("could not allocate a port"));
                return;
            }
            const port = addr.port;
            srv.close(() => resolve(port));
        });
    });
}

async function waitForServer(url: string, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (await reachable(url, 2000)) return;
        await new Promise((r) => setTimeout(r, 400));
    }
    throw new FatalError(
        `the app server never answered on ${url} within ${Math.round(timeoutMs / 1000)}s`
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Lifecycle
// ─────────────────────────────────────────────────────────────────────────────

/** How the app is served to the browser (issue #4687, `--serve=`). */
type ServeMode = "dev" | "build";

/** The default is the mode the phase timings picked (a full lane in 480s
 *  against 1130s on the dev server, same tree, same load): see
 *  `docs/agents/quality-gates.md` § Affordability. */
const DEFAULT_SERVE: ServeMode = "build";

interface AppServer {
    child: ChildProcess;
    /** The diagnostic block's line for how the app was served. */
    line: string;
    /** Remove what the server left on disk (the built bundle's outDir). */
    dispose(): void;
}

function ensureCatalogue(): void {
    // `bun run dev` = catalogue:ensure && vite. Run the first half up front so
    // the asset is present, then own the server process ourselves — the repo's
    // `dev` script keeps its default host/port for humans.
    const ensured = spawnSync(
        "node",
        [path.join("scripts", "ensure-full-catalogue.mjs")],
        { cwd: REPO_ROOT, encoding: "utf8" }
    );
    if (ensured.status !== 0) {
        throw new FatalError(
            `catalogue:ensure failed — ${(ensured.stderr || ensured.stdout || "").trim().slice(0, 400)}`
        );
    }
}

function spawnVite(args: string[]): ChildProcess {
    const child = spawn("bunx", ["vite", ...args], {
        cwd: REPO_ROOT,
        stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", () => {});
    child.stderr?.on("data", (d: Buffer) => {
        const text = d.toString();
        if (/error/i.test(text)) process.stderr.write(`[vite] ${text}`);
    });
    return child;
}

/**
 * Serve the app on `port`, either from Vite's dev server (every navigation
 * re-requests the unbundled module graph, transformed on demand) or from a
 * bundle built once and served statically by `vite preview` (issue #4687).
 * The build costs its own wall time once (~12s), printed on the served line
 * so the trade is visible in every receipt.
 *
 * THE BUNDLE IS A DEVELOPMENT-MODE BUILD, not a production one: `NODE_ENV`
 * and `--mode` both `development`, so `import.meta.env.DEV` is true and React
 * is its development build. The lane must measure the SAME app the dev server
 * serves — the Infra Verdict reads React's development warnings off the
 * console, and a production build drops them. `--mode` alone is not enough:
 * Vite pins `NODE_ENV=production` for `build` unless the environment already
 * set it.
 */
async function startAppServer(
    mode: ServeMode,
    port: number
): Promise<AppServer> {
    ensureCatalogue();
    const listen = [
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--strictPort",
    ];
    if (mode === "dev") {
        return {
            child: spawnVite([...listen, "--clearScreen", "false"]),
            line: "served: vite dev server (--serve=dev)",
            dispose: () => {},
        };
    }
    const outDir = fs.mkdtempSync(
        path.join(os.tmpdir(), "tolaria-ui-gate-dist-")
    );
    const t0 = Date.now();
    const built = spawnSync(
        "bunx",
        [
            "vite",
            "build",
            "--mode",
            "development",
            "--outDir",
            outDir,
            "--emptyOutDir",
            "--logLevel",
            "error",
        ],
        {
            cwd: REPO_ROOT,
            encoding: "utf8",
            maxBuffer: 64 * 1024 * 1024,
            env: { ...process.env, NODE_ENV: "development" },
        }
    );
    if (built.status !== 0) {
        fs.rmSync(outDir, { recursive: true, force: true });
        throw new FatalError(
            `vite build failed — ${(built.stderr || built.stdout || "").trim().slice(0, 600)}`
        );
    }
    const buildSecs = Math.round((Date.now() - t0) / 1000);
    return {
        child: spawnVite(["preview", "--outDir", outDir, ...listen]),
        line: `served: development-mode bundle via vite preview (--serve=build; vite build took ${buildSecs}s)`,
        dispose: () => fs.rmSync(outDir, { recursive: true, force: true }),
    };
}

/**
 * One Chromium per renderer (ADR 0168, issue #8321): the headless SHELL the
 * five DPR 2/3 viewports walk in, and the FULL binary (`channel: "chromium"`,
 * Playwright's new headless) the DPR 1 viewport walks in — the shell rasters
 * an `<img>` with the same resampler the raster probe's reference uses and
 * so cannot see the 1x resampling defect class at all; the full binary mips
 * the resource the way a desktop Chrome does (`viewports.ts`).
 */
async function launchBrowser(
    headed: boolean,
    renderer: "shell" | "chrome" = "shell"
): Promise<Browser> {
    const { chromium } = await import("playwright");
    try {
        return await chromium.launch({
            headless: !headed,
            ...(renderer === "chrome" ? { channel: "chromium" } : {}),
        });
    } catch (err) {
        throw new FatalError(
            `could not launch Chromium: ${(err as Error).message}\n` +
                `  Install the browser binary with:  bunx playwright install chromium`
        );
    }
}

/**
 * Sign in ON THIS PAGE if the auth gate is showing.
 *
 * Once per viewport context, NOT once per run reusing `storageState`: Convex
 * auth rotates its refresh token on use, so a storage state captured in one
 * context is already spent by the time the second context loads it. The
 * symptom was not an error — every mobile viewport silently probed the SIGN-IN
 * form and reported four controls and no cards, which is exactly the shape of
 * "green because we measured the wrong screen" this lane exists to prevent.
 */
async function ensureSignedIn(
    page: Page,
    baseUrl: string,
    email: string,
    password: string
): Promise<void> {
    await page.goto(baseUrl, {
        waitUntil: "domcontentloaded",
        timeout: 30_000,
    });

    const emailInput = page.locator("input[type=email]").first();
    const signedOut = await emailInput
        .waitFor({ state: "visible", timeout: 15_000 })
        .then(() => true)
        .catch(() => false);

    if (signedOut) {
        await emailInput.fill(email);
        await page.locator("input[type=password]").first().fill(password);
        await page.locator("button[type=submit]").first().click();
        const ok = await page
            .locator("input[type=email]")
            .first()
            .waitFor({ state: "detached", timeout: 30_000 })
            .then(() => true)
            .catch(() => false);
        if (!ok) {
            const banner = await page
                .locator("[role=alert]")
                .first()
                .textContent()
                .catch(() => null);
            throw new FatalError(
                `sign-in failed for the run's lane account ${email}${banner ? ` — ${banner.trim()}` : ""}. ` +
                    `Bootstrap registered it moments ago, so this is the auth backend, not credentials.`
            );
        }
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Measurement
// ─────────────────────────────────────────────────────────────────────────────

// `ProbeCounts`/`ProbeResult`/`AxeCount`/`readingsOf` live in `floors.ts`
// (issue #2658) so the probe → Readings mapping is unit-testable without a
// browser — see `readingsOf`'s doc comment there.

/**
 * THE ONE AXE EXEMPTION, AND IT IS AN ATTRIBUTE, NOT A NUMBER (issue #2593).
 *
 * The Floor is `axeSerious`/`axeCritical` 0 on every walked surface. One
 * surface cannot honour it as written: `/admin/design-system` is the reference
 * page, and part of what it documents is what a FAILING token looks like — the
 * retired `#6f6244` disabled label beside its replacement, the retired
 * danger-as-text hex beside `danger-strong`, the board's raw counter fills
 * whose own Specimen note reads "white text ≤3:1". Deleting those deletes the
 * comparison; a per-surface exception to the count instead makes the surface's
 * Floor a standing lie that a REAL regression could then hide behind.
 *
 * So the exemption is expressed where the violation is: `data-axe-exempt="<why>"`
 * on the smallest element containing the specimen. It names the exact node, it
 * is reviewable in the diff that adds it, and it cannot silently widen — the
 * count of exempted subtrees is printed on the surface's own line of every run,
 * and `design-system-axe-exemptions.test.ts` fails when the attribute appears
 * outside the reference page.
 */
const AXE_EXEMPT_SELECTOR = "[data-axe-exempt]";

const PROBE_SOURCE = fs.readFileSync(PROBE_PATH, "utf8");

async function runProbe(page: Page): Promise<ProbeResult> {
    await page.addScriptTag({ content: PROBE_SOURCE });
    return (await page.evaluate("window.__tolariaProbe()")) as ProbeResult;
}

const OVERLAY_SOURCE = fs.readFileSync(OVERLAY_PATH, "utf8");

/**
 * A failing cell's one screenshot (issue #6145): the offenders outlined by
 * `overlay.js`, at CSS pixels — a third to a ninth of the device-pixel PNG,
 * which is what keeps the PR comment light — and the overlay removed again
 * before anything else reads the page.
 */
async function shootOutlined(
    page: Page,
    spec: OutlineSpec,
    file: string
): Promise<void> {
    await page.addScriptTag({ content: OVERLAY_SOURCE });
    try {
        await page.evaluate(`window.__tolariaOutline(${JSON.stringify(spec)})`);
        await page.screenshot({ path: file, scale: "css" });
    } finally {
        await page.evaluate("window.__tolariaOutlineClear()").catch(() => {});
    }
}

/** `axe-core` in the page. Shared with the Named Assertions' `contrast` check
 *  (`assertions.ts`), which runs the same library over one subtree. */
async function injectAxe(page: Page): Promise<void> {
    // Once per document: `runAxe` has already injected it for this cell, and
    // ~600KB of script tag per contrast promise per viewport is pure waste.
    // A navigation drops `window.axe`, which is exactly when it is re-added.
    const present = await page
        .evaluate("typeof window.axe !== 'undefined'")
        .catch(() => false);
    if (present === true) return;
    await page.addScriptTag({ path: AXE_PATH });
}

async function runAxe(page: Page): Promise<AxeCount> {
    await injectAxe(page);
    const result = (await page.evaluate(
        `(async () => {
            const exempt = document.querySelectorAll(${JSON.stringify(AXE_EXEMPT_SELECTOR)}).length;
            const r = await window.axe.run(
                { exclude: [[${JSON.stringify(AXE_EXEMPT_SELECTOR)}]] },
                { resultTypes: ["violations"] }
            );
            return {
                exempt,
                violations: r.violations.map((v) => ({
                    id: v.id,
                    impact: v.impact,
                })),
                // WHERE each serious or critical violation is (issue #6145):
                // its nodes' targets, located, so a failure shot outlines
                // them. A target inside a shadow root or a frame is a nested
                // array, and is kept unlocated (w -1) rather than guessed.
                offenders: r.violations
                    .filter((v) => v.impact === "serious" || v.impact === "critical")
                    .flatMap((v) =>
                        v.nodes.slice(0, 6).map((n) => {
                            const sel = typeof n.target[0] === "string" ? n.target[0] : "";
                            let el = null;
                            try { el = sel ? document.querySelector(sel) : null; } catch (e) {}
                            const b = el ? el.getBoundingClientRect() : null;
                            return {
                                floor: v.impact === "critical" ? "axeCritical" : "axeSerious",
                                sel: (sel || String(n.target)).slice(0, 80),
                                t: "",
                                // -1: unlocated — named on the banner, never
                                // drawn as a box at the origin.
                                x: b ? Math.round(b.left) : -1,
                                y: b ? Math.round(b.top) : -1,
                                w: b ? Math.round(b.width) : -1,
                                h: b ? Math.round(b.height) : -1,
                                why: v.id,
                            };
                        })
                    ),
            };
        })()`
    )) as {
        exempt: number;
        violations: { id: string; impact: string | null }[];
        offenders: Offender[];
    };
    const serious = result.violations.filter((v) => v.impact === "serious");
    const critical = result.violations.filter((v) => v.impact === "critical");
    return {
        serious: serious.length,
        critical: critical.length,
        ids: [...new Set([...critical, ...serious].map((v) => v.id))],
        exempt: result.exempt,
        offenders: result.offenders,
    };
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

interface Options {
    surfaces: string[] | null;
    headed: boolean;
    /** Skip the lane account's teardown and print its credentials. */
    keepUser: boolean;
    /** Print the diff's scope and exit, before any browser or deployment. */
    scopeOnly: boolean;
    /** Force the full scope whatever the diff. */
    all: boolean;
    /** `--parallel=N`: walk N viewports at once instead of the count the
     *  machine's cores and memory size (issue #3653, re-sized in #4687). */
    parallel: number | null;
    /** The ref the diff is taken against; the configured base branch unless
     *  `--base=` names another (same flag as `check:lane`). */
    base: string;
    /** `--serve=dev|build`: the dev server or a production build (issue #4687). */
    serve: ServeMode;
    /** `--no-publish`: keep the failure shots local instead of commenting
     *  them on the PR or issue (issue #6145). */
    publish: boolean;
    /** `--raster-dump=<dir>`: write a 3× crop of every face the raster probe
     *  samples, screen beside reference (issue #8321). Diagnostic. */
    rasterDump: string | null;
    /** `--viewport=<id,…>`: walk a subset of the Viewport Matrix — to
     *  reproduce one cell, never a receipt (issue #8321). */
    viewports: string[] | null;
    /** `--batch=<PR#,…>`: build base + every PR merged and walk it once
     *  (`batch-run.ts`, issue #9106). */
    batch: number[] | null;
    /** `--batch-heads=`: set by `batch-run.ts` on the walk it starts inside
     *  the merged tree — the heads the BATCH banner names. Never by hand. */
    batchHeads: BatchHead[] | null;
    /** `--write-receipts` (with `--batch=`): write each clean PR's receipt
     *  into its body. */
    writeReceipts: boolean;
}

function parseArgs(argv: string[]): Options {
    const opts: Options = {
        surfaces: null,
        headed: false,
        keepUser: false,
        scopeOnly: false,
        all: false,
        parallel: null,
        base: ORIGIN_BASE,
        serve: DEFAULT_SERVE,
        publish: true,
        rasterDump: null,
        viewports: null,
        batch: null,
        batchHeads: null,
        writeReceipts: false,
    };
    for (const arg of argv) {
        // `--record` and `--accept=` died with the budget file (ADR 0132): a
        // Floor has no number to record, so they fall through to `unknown flag`.
        if (arg === "--headed") opts.headed = true;
        else if (arg === "--keep-user") opts.keepUser = true;
        else if (arg === "--scope-only") opts.scopeOnly = true;
        else if (arg === "--all") opts.all = true;
        else if (arg === "--no-publish") opts.publish = false;
        // Read by `batch-run.ts` off the raw argv; only valid with --batch=.
        else if (arg === "--write-receipts") opts.writeReceipts = true;
        else if (arg.startsWith("--base=")) {
            opts.base = arg.slice("--base=".length);
        } else if (arg.startsWith("--batch=")) {
            const prs = arg
                .slice("--batch=".length)
                .split(",")
                .map((s) => Number(s.trim().replace(/^#/, "")));
            if (
                prs.length < 1 ||
                prs.some((n) => !Number.isInteger(n) || n <= 0)
            ) {
                throw new FatalError(
                    `--batch= takes PR numbers, comma-separated; got ${arg.slice("--batch=".length) || "nothing"}`
                );
            }
            opts.batch = [...new Set(prs)];
        } else if (arg.startsWith("--batch-heads=")) {
            try {
                opts.batchHeads = parseBatchHeadsFlag(
                    arg.slice("--batch-heads=".length)
                );
            } catch (err) {
                throw new FatalError((err as Error).message);
            }
        } else if (arg.startsWith("--raster-dump=")) {
            opts.rasterDump = path.resolve(arg.slice("--raster-dump=".length));
        } else if (arg.startsWith("--viewport=")) {
            opts.viewports = arg
                .slice("--viewport=".length)
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
            const unknown = opts.viewports.filter(
                (id) => !VIEWPORT_IDS.includes(id)
            );
            if (unknown.length || opts.viewports.length === 0) {
                throw new FatalError(
                    `--viewport= takes ids from the Viewport Matrix (${VIEWPORT_IDS.join(", ")}); got ${unknown.join(", ") || "nothing"}`
                );
            }
        } else if (arg.startsWith("--serve=")) {
            const mode = arg.slice("--serve=".length);
            if (mode !== "dev" && mode !== "build") {
                throw new FatalError(
                    `--serve=${mode} is not a serve mode: it takes dev or build`
                );
            }
            opts.serve = mode;
        } else if (arg.startsWith("--parallel=")) {
            try {
                opts.parallel = parseParallelOverride(
                    arg.slice("--parallel=".length)
                );
            } catch (err) {
                throw new FatalError((err as Error).message);
            }
        } else if (arg.startsWith("--surface=")) {
            opts.surfaces = arg
                .slice("--surface=".length)
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
        } else if (arg.startsWith("--")) {
            throw new FatalError(`unknown flag ${arg}`);
        }
    }
    return opts;
}

function git(args: string[]): string {
    const r = spawnSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" });
    if (r.status !== 0) {
        throw new FatalError(
            `git ${args.join(" ")} failed: ${(r.stderr || "").trim()}`
        );
    }
    return r.stdout;
}

/** `git` for a fact the run can do without: trimmed stdout, or null. */
function gitOrNull(args: string[]): string | null {
    try {
        return git(args).trim() || null;
    } catch {
        return null;
    }
}

/**
 * Every path this checkout differs in from the base branch: committed since
 * the merge-base, uncommitted, and untracked — the tree Vite actually serves.
 * Deletions are kept: the scoper places them fail-closed. `-z` for the
 * non-ASCII symbol filenames under `public/` (same reason as `check:lane`).
 */
function changedSinceBase(base: string): string[] {
    const mergeBase = git(["merge-base", base, "HEAD"]).trim();
    const tracked = git(["diff", "-z", "--name-only", mergeBase]);
    const untracked = git(["ls-files", "-z", "--others", "--exclude-standard"]);
    const paths = `${tracked}\0${untracked}`.split("\0").filter(Boolean);
    return [...new Set(paths)];
}

function computeRunScope(opts: Options): UiScope {
    if (opts.all) return { kind: "full", reason: "--all" };
    // A scope that cannot be computed walks MORE, never less: an unfetched
    // base ref or a shallow clone degrades to FULL, never to an empty scope.
    let changed: string[];
    try {
        changed = changedSinceBase(opts.base);
    } catch (err) {
        return {
            kind: "undecided",
            reasons: [`scope unavailable: ${(err as Error).message}`],
        };
    }
    // The same derivation `land` re-runs on the PR's diff (issue #3628).
    return landingDiffScope(changed, REPO_ROOT);
}

/** Whether the diff owes a walk at all (issue #5459): `--all` always does; a
 *  diff that cannot be read is owed, like `computeRunScope`'s fail-closed. */
function computeWalkOwed(opts: Options): WalkOwed {
    if (opts.all) return { owed: true, rule: "--all", path: "(every surface)" };
    try {
        return landingWalkOwed(
            changedSinceBase(opts.base),
            REPO_ROOT,
            opts.base
        );
    } catch (err) {
        return {
            owed: true,
            rule: `diff unavailable: ${(err as Error).message}`,
            path: "(unknown)",
        };
    }
}

async function main(): Promise<number> {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.batch) {
        // The batch is an orchestration over this same walk (issue #9106):
        // it builds the merged tree and runs THIS script inside it.
        const { runBatch } = await import("./batch-run.ts");
        return runBatch(opts.batch, process.argv.slice(2), REPO_ROOT, log);
    }
    if (opts.writeReceipts) {
        throw new FatalError(
            "--write-receipts writes a batch's receipts: it needs --batch="
        );
    }
    if (opts.batchHeads && (opts.all || opts.surfaces || opts.viewports)) {
        throw new FatalError(
            "--batch-heads= is a SCOPED walk of the merged tree: --all, --surface= and --viewport= contradict it"
        );
    }
    if (opts.all && opts.surfaces) {
        throw new FatalError(
            "--all and --surface= contradict each other: one forces every surface, the other picks a subset"
        );
    }
    // Re-sampled once the lane lock is held (below): after a queue wait the
    // load this run met is not the load it was launched into.
    let loadAtStart = loadAverage();
    const scope = computeRunScope(opts);
    log(renderUiScope(scope, opts.base));
    // A FULL or UNDECIDED scope walks nothing by itself (issue #6144): no path
    // produces `--all` automatically. Only an explicit `--all` / `--surface=`
    // spends browser time; otherwise the impact is printed and the run exits.
    const stop = scopeStopExit(scope, {
        scopeOnly: opts.scopeOnly,
        all: opts.all,
        surfaces: opts.surfaces !== null && opts.surfaces !== undefined,
    });
    if (stop !== null) {
        log(
            opts.scopeOnly
                ? renderWalkOwed(computeWalkOwed(opts))
                : renderScopeDecision(
                      scope as Exclude<UiScope, { kind: "scoped" }>,
                      SURFACE_IDS,
                      VIEWPORT_IDS.length,
                      isAfkSession()
                  )
        );
        return stop;
    }

    // A run the diff scoped walks exactly its scope and prints SCOPED; a
    // hand-picked `--surface=` subset never carries a diff scope, so it stays
    // DIAGNOSTIC even when it names the same surfaces (issue #3628).
    const diffScope: DiffScope | null =
        !opts.surfaces && scope.kind === "scoped"
            ? {
                  base: opts.base,
                  surfaces: scope.surfaces,
                  ...(opts.batchHeads ? { batch: opts.batchHeads } : {}),
              }
            : null;
    const selected = opts.surfaces
        ? SURFACES.filter((s) => opts.surfaces!.includes(s.id))
        : diffScope
          ? SURFACES.filter((s) => diffScope.surfaces.includes(s.id))
          : SURFACES;
    if (opts.surfaces && selected.length === 0) {
        throw new FatalError(
            `--surface matched nothing. Known surfaces: ${SURFACE_IDS.join(", ")}`
        );
    }
    // The Viewport Matrix this run walks: every viewport, or a `--viewport=`
    // subset (issue #8321).
    const matrix: readonly Viewport[] = opts.viewports
        ? VIEWPORTS.filter((v) => opts.viewports!.includes(v.id))
        : VIEWPORTS;
    // A `--surface=` subset the matrix holds no cell of refuses here, before
    // any bootstrap; a partly empty one warns and walks the rest (issue
    // #11849). Without `--surface=` nothing is decided (ADR 0131).
    const unwalkedIds = new Set(UNWALKED_SURFACES.map((u) => u.surface));
    const coverage = requestedSurfaceCoverage(
        opts.surfaces,
        selected,
        matrix,
        unwalkedIds
    );
    if (coverage.kind === "refuse") throw new FatalError(coverage.message);
    if (coverage.warning !== null) log(coverage.warning);
    const knownIds = selected.map((s) => s.id);
    const walkable = selected.filter((s) => !unwalkedIds.has(s.id));

    if (walkable.length === 0) {
        // Nothing to walk — an empty scope, or one made only of declared
        // unwalked surfaces — owes no browser time: the receipt says so.
        return printReceipt(
            evaluate(knownIds, [], diffScope),
            [machineLoadLine(loadAtStart, loadAverage())],
            " — nothing to walk"
        );
    }

    const env = { ...readEnvLocal(REPO_ROOT), ...process.env } as Record<
        string,
        string
    >;
    const convexUrl = env.VITE_CONVEX_URL;
    if (!convexUrl) {
        throw new FatalError("VITE_CONVEX_URL is unset (.env.local)");
    }
    if (!(await reachable(convexUrl, 5000))) {
        throw new DeploymentDownError(
            `the Convex deployment at ${convexUrl} did not answer. Start it with ` +
                `\`bun run convex:ensure\` (this lane never starts one — a second ` +
                `backend on the same deployment is worse than a clear failure; ` +
                `convex:ensure starts one only when none is alive, issue #4945).`
        );
    }
    // Which code the deployment serves (issue #6132): a skew walks no cell.
    const skewAtStart = deploymentSkewNow();
    if (skewAtStart !== null) throw skewError(skewAtStart, "before the walk");
    if (!fs.existsSync(AXE_PATH)) {
        throw new FatalError(
            `axe-core is not installed at ${AXE_PATH} — run \`bun install\``
        );
    }

    loadAtStart = loadAverage();

    const port = await freePort();
    const baseUrl = `http://127.0.0.1:${port}`;

    // How many viewports at once (issue #3653), sized ONCE from the machine's
    // cores and memory — never from the load, which on a shared machine is the
    // neighbours' (issue #4687): the lane just acquired the one browser slot.
    const ncpu = os.cpus().length;
    const totalMem = os.totalmem();
    const cappedBy = null;
    const startSize = opts.parallel ?? viewportParallelism(ncpu, totalMem);
    // What an uncapped run would have walked at: the pool may grow to it once
    // the holder leaves (issue #5023), and the fleet is provisioned for it up
    // front. `--parallel=N` is the user's count and never grows.
    const uncappedSize = opts.parallel ?? viewportParallelism(ncpu, totalMem);
    const sizedFrom = `sized from ${ncpu} cpus and ${(totalMem / 1024 ** 3).toFixed(0)} GiB (load ${loadAtStart.toFixed(1)} not consulted)`;
    const parallelLine = (
        final: number,
        growth: PoolGrowth | null = null
    ): string =>
        parallelismLine({
            start: startSize,
            final,
            accounts: uncappedSize,
            override: opts.parallel,
            cappedBy,
            growth,
            sizedFrom,
        });
    log(`ui-gate: ${parallelLine(startSize)}`);

    // The run's own accounts (issue #3626, one per lane since issue #3653).
    // Teardown runs from `withLaneFleet`'s `finally` on every normal exit and
    // from the signal handler on SIGINT / SIGTERM, which never reach a
    // `finally`.
    const fleet = createLaneFleet({
        accounts: Array.from({ length: uncappedSize }, () => newLaneAccount()),
        // Hosts the unlisted table `join-table` walks (issue #4670).
        host: newLaneAccount(),
        run: localConvexRunner(),
        signUp: passwordSignUp(convexUrl),
        seedDeck: passwordSeedDeck(convexUrl),
        seedJoinTable: passwordSeedJoinTable(convexUrl),
        keepUser: opts.keepUser,
        log,
    });
    // The RUN's id, not an account's: the screenshots outlive every account the
    // run owned, and there are `uncappedSize` of those.
    const shotDir = runScreenshotDir(SHOT_ROOT, newRunId());
    /** Every cell that was shot, in the order cells finished; the publish
     *  step re-orders them (issue #6145). */
    const failedCells: FailedCell[] = [];

    // Not `let server: AppServer | null = null`: it is assigned inside the
    // `withLaneAccount` callback, and an annotated `null` initialiser narrows
    // the outer `finally`'s read to `never`.
    let server = null as AppServer | null;
    let browser: Browser | null = null;
    let chrome: Browser | null = null;
    /** Set when the deployment watch aborted the walk (issue #6081): the
     *  abandoned cells may hold the renderers, and the lane is released only
     *  once the browser close returns. */
    let deploymentAborted = false;
    const startedAt = Date.now();
    const uninstallSignals = installSignalTeardown(
        process,
        () => {
            fleet.teardown();
            server?.child.kill("SIGTERM");
            server?.dispose();
        },
        (code) => process.exit(code)
    );

    // Probed for the whole walk, not only at start (issue #6081); stopped on
    // every path out. Only the walk races its verdict: a fleet bootstrap
    // against a dead backend already fails on its own.
    const deployment = watchDeployment({
        probe: convexProbe(convexUrl, Math.min(5_000, DEPLOYMENT_PROBE_MS)),
        intervalMs: DEPLOYMENT_PROBE_MS,
        now: Date.now,
        timer: {
            setInterval,
            clearInterval: (handle) =>
                clearInterval(handle as ReturnType<typeof setInterval>),
        },
        note: (line) => log(`ui-gate: ${line}`),
        // Re-read every tick (issue #6133): a primary switched mid-walk
        // abandons the walk as a skew, not a cascade of UNWALKED cells.
        skew: deploymentSkewNow,
    });

    /** The fixed per-run floor (issue #9268): each step measured where it
     *  runs, printed as its own diagnostic line — never "wall minus phases". */
    const floor: FloorStep[] = [];
    /** Each viewport's sign-in, pushed as it finishes; the floor reports the
     *  slowest (the pool's critical path) and the sum. */
    const signInMs: number[] = [];
    const floorStep = async <T>(
        label: string,
        detail: string,
        fn: () => Promise<T>
    ): Promise<T> => {
        const t0 = Date.now();
        try {
            return await fn();
        } finally {
            floor.push({ label, ms: Date.now() - t0, detail });
        }
    };
    const bootstrapStartedAt = Date.now();

    try {
        return await withLaneFleet(fleet, async () => {
            floor.push({
                label: "fleet bootstrap",
                ms: Date.now() - bootstrapStartedAt,
                detail: `sign-up of ${uncappedSize} lane account(s) + host, fixture/deck/table/scenario seeding`,
            });
            try {
                log(`ui-gate: serving the app (${opts.serve}) on ${baseUrl}`);
                const servingServer = await floorStep(
                    "serve",
                    `${opts.serve === "build" ? "vite build + vite preview" : "vite dev server"} until it answers`,
                    async () => {
                        const started = await startAppServer(opts.serve, port);
                        server = started;
                        log(`ui-gate: ${started.line}`);
                        await waitForServer(baseUrl, 90_000);
                        return started;
                    }
                );
                server = servingServer;

                // Const-bound for the viewport walks: the outer `browser` is a
                // `let` the `finally` closes, and a closure that read it would
                // see `Browser | null`.
                const openBrowser = await floorStep(
                    "shell launch",
                    "the headless shell the DPR 2/3 viewports walk in",
                    () => launchBrowser(opts.headed)
                );
                browser = openBrowser;
                // The full binary, for the viewports that ask for it (ADR
                // 0168): a second instance beside the shell, closed with it.
                const openChrome = VIEWPORTS.some(
                    (v) => rendererOf(v) === "chrome"
                )
                    ? await floorStep(
                          "chrome launch",
                          "the full binary the DPR 1 viewport walks in",
                          () => launchBrowser(opts.headed, "chrome")
                      )
                    : null;
                chrome = openChrome;
                const browserFor = (viewport: Viewport): Browser =>
                    rendererOf(viewport) === "chrome" && openChrome
                        ? openChrome
                        : openBrowser;

                // The settle predicate, proven in THIS Chromium before any
                // reading depends on it (issue #3644): a predicate that returns
                // early would turn every measurement back into a flap.
                try {
                    const selfCheckBrowser = browser;
                    log(
                        `ui-gate: ${await floorStep("settle self-check", "the settle predicate proven in this Chromium", () => runSettleSelfCheck(selfCheckBrowser))}`
                    );
                } catch (err) {
                    throw new FatalError(
                        `settle self-check failed — ${(err as Error).message}`
                    );
                }

                // Compile the app once before anything is timed. `waitForServer` only
                // proves the dev server answers for index.html; the first REAL
                // navigation still pays Vite's cold transform of the whole module
                // graph, and that used to land on `ensureSignedIn`'s 30s budget. With
                // signed-out surfaces walked first it lands on a 20s `goto` instead,
                // and the first surface of the run reported UNWALKED on a screen that
                // renders fine. Warming here keeps which surface goes first from
                // deciding whether the run is green.
                await floorStep(
                    "warm-up",
                    "one navigation to compile/serve the app before any cell",
                    async () => {
                        const warm = await openBrowser.newPage();
                        await warm
                            .goto(baseUrl, {
                                waitUntil: "domcontentloaded",
                                timeout: 90_000,
                            })
                            .catch(() => {});
                        await warm.waitForTimeout(1500);
                        await warm.close();
                    }
                );

                /**
                 * One viewport, in its own browser context, signed in as its
                 * LANE's own account (issue #3653).
                 *
                 * Everything it finds is returned rather than written into
                 * shared state as it goes: `collectRun` is the only place the
                 * viewports meet, and it meets them in the fixed matrix order.
                 * That is what makes the verdict block independent of how many
                 * of these ran at once — and it is why the cell lines are
                 * buffered here instead of logged, which under parallelism
                 * would interleave five viewports into one unreadable column.
                 */
                /**
                 * What each viewport is doing now, and which have reported —
                 * what the run deadline prints when it fires (issue #4912).
                 */
                const progress = new Map<string, string>();
                /**
                 * The live view (issue #6072): since when each viewport has
                 * been on its current activity, and the cells finished across
                 * the matrix — what the heartbeat and the per-cell progress
                 * lines print while the cell lines stay buffered.
                 */
                const activity = new Map<string, ViewportActivity>();
                const setProgress = (viewportId: string, doing: string) => {
                    progress.set(viewportId, doing);
                    activity.set(viewportId, { doing, sinceMs: Date.now() });
                };
                const matrixIds = matrix.map((v) => v.id);
                const cellsTotal = walkable.reduce(
                    (n, s) => n + viewportIdsFor(s, matrix).length,
                    0
                );
                let cellsDone = 0;
                const reported = new Set<string>();
                const finished: ViewportResult[] = [];

                const walkViewport = async (
                    viewport: Viewport,
                    member: LaneMember
                ): Promise<ViewportResult> => {
                    const ctx: WalkContext = {
                        baseUrl,
                        stressScenarioLabel: STRESS_SCENARIO_LABEL,
                        yieldsScenarioLabel: YIELDS_SCENARIO_LABEL,
                        boardScenarioLabel: BOARD_SCENARIO_LABEL,
                        combatScenarioLabel: COMBAT_SCENARIO_LABEL,
                        choiceScenarioLabel: CHOICE_SCENARIO_LABEL,
                        sourceChoiceScenarioLabel: SOURCE_CHOICE_SCENARIO_LABEL,
                        stackTargetsScenarioLabel: STACK_TARGETS_SCENARIO_LABEL,
                        fixtureLabels: member.labels,
                        laneDeckId: member.deckId,
                        joinTableId: fleet.joinTableId,
                        createdGame: false,
                        // Buffered with the cells (never logged live: five
                        // viewports would interleave); diagnostic, unread by
                        // `land`.
                        log: (message) => lines.push(`    · ${message}`),
                    };
                    const lines: string[] = [];
                    const measurements: {
                        surface: string;
                        readings: Readings;
                        asserts?: readonly AssertResult[];
                        printedFaces?: number;
                    }[] = [];
                    /**
                     * Surfaces THIS viewport could not reach. It used to be
                     * one map for the whole run, which let a surface that
                     * failed at the first viewport skip the other four — and
                     * that is exactly what cannot survive parallelism: which
                     * viewport fails FIRST is a function of the machine, so the
                     * reason printed on the surface's UNWALKED row would differ
                     * between an N=1 and an N=5 run of one tree, and `land`
                     * byte-compares that row.
                     *
                     * The price, paid only on the failure path, is that a
                     * broadly broken surface now spends its INFRA retry budget
                     * once per viewport instead of once per run (issue #3653
                     * review). A red run gets slower; a green one does not, and
                     * the verdict is identical either way.
                     */
                    const unreachable = new Map<string, string>();
                    /** Cells that stood as an Infra Verdict (issue #3644). */
                    const infra: { surface: string; cell: InfraCell }[] = [];
                    const consoleErrors: string[] = [];
                    /** Every walk on which the SHELL RETURN BAND was mounted, and how many
                     *  controls `probe.js` culled for it (issue #3337). Reported in the
                     *  diagnostic block, which `land` never reads, so a new line here can
                     *  never invalidate a pasted receipt. */
                    const bandWalks: { where: string; excluded: number }[] = [];
                    /** Every cell's phase timings (issue #4687), diagnostic. */
                    const timings: CellTiming[] = [];

                    const context: BrowserContext = await browserFor(
                        viewport
                    ).newContext({
                        viewport: {
                            width: viewport.width,
                            height: viewport.height,
                        },
                        deviceScaleFactor: viewport.dpr,
                        isMobile: viewport.mobile,
                        hasTouch: viewport.mobile,
                    });
                    // Before any app code: the settle predicate counts the Convex
                    // requests in flight through this (`settle.ts`).
                    await context.addInitScript(NETWORK_INSTRUMENT_SOURCE);
                    /** The console errors of the CURRENT walk attempt, untruncated,
                     *  by text and resolved detail — what `classifyWalkFailure`
                     *  reads a signature from (issue #6087). */
                    const attemptConsole = createAttemptConsole({
                        detailWaitMs: CONSOLE_DETAIL_WAIT_MS,
                        sleep,
                    });
                    /**
                     * A page in this viewport's context, instrumented. A cell
                     * that outlives its deadline (issue #4912) has its page
                     * CLOSED — the one act that rejects every Playwright call
                     * still pending on it — and the next attempt or surface
                     * opens a fresh one here: same context, so the sign-in
                     * (context storage) and the network instrument survive.
                     */
                    const openPage = async (): Promise<Page> => {
                        const opened = await context.newPage();
                        trackPageRequests(opened);
                        opened.on("console", (msg) => {
                            if (msg.type() === "error") {
                                // React logs through a format string
                                // (`%o`), so the text alone names nothing:
                                // resolve the arguments (issue #6072) — for
                                // the diagnostic list AND the signature
                                // (issue #6087).
                                const detail = consoleErrorDetail(msg);
                                attemptConsole.error(msg.text(), detail);
                                void detail.then((resolved) =>
                                    consoleErrors.push(
                                        `${viewport.id}: ${resolved.slice(0, 400)}`
                                    )
                                );
                            }
                        });
                        // An uncaught exception is no console message: it
                        // was never reported at all.
                        opened.on("pageerror", (err) => {
                            attemptConsole.uncaught(err.message);
                            consoleErrors.push(
                                `${viewport.id}: uncaught ${(err.stack ?? err.message).slice(0, 400)}`
                            );
                        });
                        return opened;
                    };
                    let page = await openPage();
                    /** Set by `closePage`: a close that itself stalls on a
                     *  hung renderer leaves `isClosed()` false, and the next
                     *  attempt must not reuse that page. */
                    let pageDead = false;
                    /** Single-flight: an abandoned attempt still inside
                     *  `ensurePage` and the retry share ONE new page. */
                    let opening: Promise<void> | null = null;
                    const ensurePage = (): Promise<void> => {
                        if (!pageDead && !page.isClosed()) {
                            return Promise.resolve();
                        }
                        opening ??= openPage()
                            .then((opened) => {
                                page = opened;
                                pageDead = false;
                            })
                            .finally(() => {
                                opening = null;
                            });
                        return opening;
                    };
                    const closePage = (): Promise<void> => {
                        pageDead = true;
                        return page.close().catch(() => {});
                    };

                    /**
                     * ONE attempt at a cell: walk the surface to a Settled
                     * Screen on the CURRENT page, then probe, axe, screenshot
                     * and assert it. Throws a failure the Infra Verdict
                     * classifies (issue #3644); returns `unwalked` for a
                     * measurement no retry can fix. `runCellAttempts` runs it
                     * under the cell deadline and retries it (issue #4912).
                     */
                    const attemptCell = async (
                        surface: Surface,
                        t: PhaseTimings,
                        split: WalkSplit
                    ): Promise<AttemptResult<MeasuredCell>> => {
                        await ensurePage();
                        // The attempt's OWN page, never the `let`: an attempt
                        // the deadline abandoned may still be running, and must
                        // hit the page it was given (now closed, so every call
                        // rejects) — never the fresh one the retry opened.
                        const p = page;
                        // Console events arrive asynchronously; a round trip
                        // through the page flushes the ones the previous
                        // attempt (or surface) logged before they are cleared,
                        // so none can land in this attempt's signature.
                        await p.evaluate("0").catch(() => {});
                        attemptConsole.clear();
                        // The walk's sub-phases (issue #9268): the helpers
                        // find this ledger through `p`, and only while the
                        // walk runs — the same helpers in cleanup charge
                        // nothing.
                        const ledger = newWalkLedger(split);
                        bindWalkLedger(p, ledger);
                        try {
                            await timedWalk(t, ledger, () =>
                                surface.walk(p, ctx)
                            );
                        } finally {
                            unbindWalkLedger(p, ledger);
                        }
                        await timed(t, "settle", () =>
                            waitForSettledScreen(p, {
                                targets: surface.settleTargets,
                            })
                        );
                        // A backend function that timed out can still
                        // leave a screen that settles — an error panel,
                        // held data, an empty list — and measuring it
                        // would report the machine as a UI failure. Only
                        // this signature: a `Server Error` can be logged
                        // harmlessly on a quiet machine.
                        await p.evaluate("0").catch(() => {});
                        const timedOut = (await attemptConsole.lines()).find(
                            (line) => FUNCTION_TIMEOUT_PATTERN.test(line)
                        );
                        if (timedOut) {
                            throw new Error(
                                `the screen settled, but a backend function timed out while it loaded: ${timedOut.split("\n").slice(-1)[0]}`
                            );
                        }

                        // The page can still navigate between the settle and
                        // the last evaluate — the document the probe measured
                        // is then gone before axe reads it, and the error used
                        // to take the whole run down (measured on this branch,
                        // `game-debug-sheet` @ 1440x900x2). Re-settle and
                        // measure again; a page that will not hold still for
                        // a measurement is a surface the lane could not
                        // measure, said as such.
                        let measured: {
                            probe: ProbeResult;
                            axe: AxeCount;
                        } | null = null;
                        for (let tries = 1; !measured; tries++) {
                            try {
                                const probe = await timed(t, "probe", () =>
                                    runProbe(p)
                                );
                                const axe = await timed(t, "axe", () =>
                                    runAxe(p)
                                );
                                // The pixel half of `cardsSoft` (issue #6940):
                                // after the probe, so the faces it samples are
                                // the ones the probe already proved resolved.
                                // Its blurred faces join the probe's offenders
                                // so the failure shot outlines them.
                                const dump: RasterDump | null = opts.rasterDump
                                    ? {
                                          dir: opts.rasterDump,
                                          surface: surface.id,
                                          viewport: viewport.id,
                                      }
                                    : null;
                                probe.raster = await timed(t, "probe", () =>
                                    measureRaster(
                                        p,
                                        dump,
                                        surface.faceScope ?? null
                                    )
                                );
                                for (const b of blurredOf(
                                    probe.raster.samples
                                )) {
                                    probe.offenders.push({
                                        floor: "cardsSoft",
                                        sel: b.sel,
                                        t: b.t,
                                        x: b.x,
                                        y: b.y,
                                        w: b.w,
                                        h: b.h,
                                        why: `rasterised ${softWhy(b)} over its ${b.src}`,
                                    });
                                }
                                measured = { probe, axe };
                            } catch (err) {
                                const first = (err as Error).message.split(
                                    "\n"
                                )[0];
                                const navigated =
                                    /Execution context was destroyed|navigat/i.test(
                                        first
                                    );
                                if (!navigated || tries >= 3) {
                                    return {
                                        kind: "unwalked",
                                        reason: navigated
                                            ? `the page navigated during the measurement ${tries} time(s) in a row: ${first}`
                                            : `the measurement threw: ${first}`,
                                    };
                                }
                                await waitForSettledScreen(p, {
                                    targets: surface.settleTargets,
                                }).catch(() => {});
                            }
                        }

                        // Shot only on failure, outlined (issue #6145). The
                        // assertions run AFTER the probe, axe and a Floor's
                        // shot, never before: a `reachable` check scrolls its
                        // element into view, and the measurement above has to
                        // be taken on the screen as the walk found it.
                        const shotPath = path.join(
                            shotDir,
                            shotFileName(surface.id, viewport.id)
                        );
                        const { asserts, shot } = await assertAndShoot({
                            probe: measured.probe,
                            axe: measured.axe,
                            shoot: (spec) =>
                                timed(t, "screenshot", () =>
                                    shootOutlined(p, spec, shotPath)
                                ),
                            assertions: () =>
                                timed(t, "assertions", () =>
                                    evaluateAssertions(
                                        p,
                                        surface.asserts ?? [],
                                        {
                                            viewport: {
                                                width: viewport.width,
                                                height: viewport.height,
                                            },
                                            ensureAxe: () => injectAxe(p),
                                        }
                                    )
                                ),
                        });
                        return {
                            kind: "ok",
                            value: { ...measured, asserts, shot },
                        };
                    };

                    /**
                     * Walk + measure one surface on the CURRENT page, and
                     * record its outcome.
                     *
                     * Extracted so the `preAuth` surfaces can run through exactly the
                     * same measurement before `ensureSignedIn` — a second copy of this
                     * block is how one of the two groups would quietly stop being
                     * probed, screenshotted or held to the Floors.
                     */
                    const measure = async (surface: Surface): Promise<void> => {
                        const t = emptyTimings();
                        const split = emptyWalkSplit();
                        timings.push({
                            surface: surface.id,
                            viewport: viewport.id,
                            ms: t,
                            walk: split,
                        });
                        setProgress(viewport.id, surface.id);
                        const cellStartedAt = Date.now();
                        const cell = `  ${surface.id.padEnd(20)} ${viewport.id.padEnd(12)}`;
                        const outcome = await runCellAttempts<MeasuredCell>({
                            attempt: () => attemptCell(surface, t, split),
                            attemptConsole: () => attemptConsole.lines(),
                            reasonOf: (err) => {
                                const message = (err as Error).message;
                                return err instanceof Unreachable
                                    ? message
                                    : `walk threw: ${message.split("\n")[0]}`;
                            },
                            onDeadline: closePage,
                            beforeRetry: async () => {
                                await ensurePage();
                                // Undo what the failed attempt created (the
                                // `deck-builder` fixture's `userDecks` row, issue
                                // #2671) before the retry overwrites the record of
                                // it; `measure()` cleans up only after the last.
                                if (surface.cleanup) {
                                    try {
                                        await surface.cleanup(page, ctx);
                                    } catch (e) {
                                        lines.push(
                                            `${cell} CLEANUP FAILED before the retry — ${(e as Error).message.split("\n")[0]}`
                                        );
                                    }
                                }
                                if (surface.needsGame) {
                                    await recreateLaneGame(page, ctx).catch(
                                        (e) =>
                                            lines.push(
                                                `${cell} could not recreate the lane's game before the retry — ${(e as Error).message.split("\n")[0]}`
                                            )
                                    );
                                }
                            },
                            note: (line) => lines.push(`${cell} ${line}`),
                            deadlineMs: CELL_DEADLINE_MS,
                            policy: RETRY_POLICY,
                            loadAverage,
                            sleep,
                            where: `${surface.id} @ ${viewport.id}`,
                            deployment: {
                                now: Date.now,
                                failedSince: deployment.failedSince,
                            },
                        });
                        /** The measured cell's line body and its failed
                         *  assertions, written after the cleanup (below). */
                        let cellDetail: string | null = null;
                        let assertLines: string[] = [];

                        if (outcome.kind === "UNWALKED") {
                            unreachable.set(surface.id, outcome.reason);
                            lines.push(`${cell} UNWALKED — ${outcome.reason}`);
                        } else if (outcome.kind === "INFRA") {
                            infra.push({
                                surface: surface.id,
                                cell: {
                                    viewport: viewport.id,
                                    signature: outcome.signature,
                                    load: outcome.load,
                                    reason: outcome.reason,
                                },
                            });
                            lines.push(
                                `${cell} INFRA — ${outcome.said} after ${outcome.attempts} attempt(s): ${outcome.reason}`
                            );
                        } else {
                            const { probe, axe, asserts } = outcome.value;
                            const readings = readingsOf(probe, axe);
                            if (probe.shellBand.mounted) {
                                bandWalks.push({
                                    where: `${surface.id} @ ${viewport.id}`,
                                    excluded: probe.shellBand.excluded,
                                });
                            }

                            // `cardsSquare` names its offenders inline (issue #2724):
                            // "5 cards are square" is not actionable, and the whole
                            // point of a shape check is that the reader cannot see the
                            // shape from a count.
                            // `cardsSoft` names its offenders inline for the same
                            // reason `cardsSquare` does (issue #3553): "3 cards are
                            // soft" tells a reader nothing they can act on, while
                            // "Brainstorm 208px needs 416, has 146 (thumb)" names the
                            // slot, the deficit and the rendition that lost.
                            const softEx = probe.cardsSoftN
                                ? ` soft${probe.cardsSoftN}[` +
                                  (probe.cardsSoft as SoftExample[])
                                      .map(
                                          (c) =>
                                              `${c.t} ${c.w}px dec${c.dec} needs${c.need} has${c.have} ${c.src}`
                                      )
                                      .join("; ") +
                                  `]`
                                : ` soft0`;
                            // The pixel half of the same Floor (issue #6940):
                            // every sampled face's Blur Index, the blurred ones
                            // named with the three energies behind the number.
                            const rasterEx = probe.raster
                                ? describeRaster(probe.raster)
                                : "";
                            const squareEx = probe.cardsSquareN
                                ? ` square${probe.cardsSquareN}[` +
                                  (probe.cardsSquare as SquareExample[])
                                      .map(
                                          (c) =>
                                              `${c.t} ${c.w}x${c.h} r${c.r} "${c.cls}"`
                                      )
                                      .join("; ") +
                                  `]`
                                : ` square0`;
                            const detail =
                                `cards n${probe.cards.n} zero${probe.cards.zero} occ${probe.cards.occ} ` +
                                `stranded${probe.cards.stranded} reach${probe.cards.reachable}` +
                                `${squareEx}${softEx}${rasterEx}` +
                                `${probe.cardsSoftPending ? ` softPending${probe.cardsSoftPending}` : ""}` +
                                `${probe.cardsSoftUnknown ? ` softUnknown${probe.cardsSoftUnknown}` : ""} | ` +
                                `ctrls n${probe.ctrls.n} zero${probe.ctrls.zero} occ${probe.ctrls.occ} ` +
                                `stranded${probe.ctrls.stranded} | starved${probe.starvedN} | ` +
                                `axe s${axe.serious}/c${axe.critical}${axe.ids.length ? ` (${axe.ids.join(",")})` : ""}` +
                                `${axe.exempt ? ` exempt${axe.exempt}` : ""} | ` +
                                `small${probe.smallN} tiny${probe.tinyText} hOverflow${probe.hOverflow}`;

                            // The cell line carries its phase timings (issue
                            // #4687), so it is written only after the cleanup
                            // below has run — the last phase it accounts for.
                            cellDetail = detail;
                            assertLines = asserts
                                .filter((r) => !r.ok)
                                .map(
                                    (a) =>
                                        `  ${surface.id.padEnd(20)} ${viewport.id.padEnd(12)} ASSERT FAIL ${a.label} — ${a.detail}`
                                );

                            measurements.push({
                                surface: surface.id,
                                readings,
                                asserts,
                                printedFaces: probe.raster?.printed ?? 0,
                            });
                            if (outcome.value.shot) {
                                failedCells.push({
                                    surface: surface.id,
                                    viewport: viewport.id,
                                    floors: brokenFloors(readings),
                                    asserts: asserts
                                        .filter((a) => !a.ok)
                                        .map((a) => a.label),
                                    file: shotFileName(surface.id, viewport.id),
                                });
                            }
                        }
                        // A shot an earlier, abandoned attempt wrote is not
                        // this cell's: only a failing outcome keeps one.
                        if (!(outcome.kind === "ok" && outcome.value.shot)) {
                            fs.rmSync(
                                path.join(
                                    shotDir,
                                    shotFileName(surface.id, viewport.id)
                                ),
                                { force: true }
                            );
                        }

                        // Issue #2671 review round 2 MUST-FIX: this used to sit inside
                        // the happy path above (and the original `catch` block above
                        // `return`ed before ever reaching it), so a walk that threw
                        // AFTER the fixture import — for `deck-builder` that is the
                        // one `Unreachable` site past the Import confirm click, the
                        // sideboard check — left the `userDecks` row it created
                        // permanently on the deployment.
                        // Runs on BOTH the happy path and the failure path now (on the
                        // SAME page), undoing state the walk had to create for the
                        // probe to see (the `deck-builder` fixture's real `userDecks`
                        // row) without touching what was just measured. Best-effort:
                        // a cleanup failure is hygiene debt, not a measurement defect,
                        // so it is logged rather than failing the surface.
                        // Under the cell deadline too (issue #4912): a cleanup
                        // that never settles is reported, never waited on.
                        let cleanupLine: string | null = null;
                        if (surface.cleanup) {
                            try {
                                await ensurePage();
                                await timed(t, "cleanup", () =>
                                    withDeadline(
                                        () => surface.cleanup!(page, ctx),
                                        CELL_DEADLINE_MS,
                                        `the cleanup at ${surface.id} @ ${viewport.id}`,
                                        closePage
                                    )
                                );
                            } catch (err) {
                                cleanupLine = `  ${surface.id.padEnd(20)} ${viewport.id.padEnd(12)} CLEANUP FAILED — ${(err as Error).message.split("\n")[0]}`;
                            }
                        }
                        // Same order as before the timings: the cell, its
                        // failed assertions, then the cleanup's failure.
                        if (cellDetail !== null) {
                            lines.push(
                                `  ${surface.id.padEnd(20)} ${viewport.id.padEnd(12)} ${cellDetail}${cellTimingSuffix(t)}${walkSplitSuffix(split)}`
                            );
                            lines.push(...assertLines);
                        }
                        if (cleanupLine !== null) lines.push(cleanupLine);
                        cellsDone++;
                        log(
                            cellProgressLine({
                                index: cellsDone,
                                total: cellsTotal,
                                viewport: viewport.id,
                                surface: surface.id,
                                outcome:
                                    outcome.kind === "ok"
                                        ? "measured"
                                        : outcome.kind,
                                ms: Date.now() - cellStartedAt,
                            })
                        );
                    };

                    // Signed-out surfaces FIRST: `<AuthGate>` makes them unreachable
                    // once a session exists, and `ensureSignedIn` navigates back to
                    // the app root itself, so this costs the signed-in walks nothing.
                    // The surfaces THIS viewport owes (ADR 0168): a
                    // `cardsOnly` viewport walks only the ones drawing cards.
                    const owed = walkable.filter((s) =>
                        viewportWalks(viewport, s)
                    );
                    for (const surface of owed.filter((s) => s.preAuth)) {
                        await measure(surface);
                    }

                    setProgress(viewport.id, "signing in");
                    await ensurePage();
                    const signInStartedAt = Date.now();
                    await ensureSignedIn(
                        page,
                        baseUrl,
                        member.account.email,
                        member.account.password
                    );
                    signInMs.push(Date.now() - signInStartedAt);
                    lines.push(
                        `ui-gate: ${viewport.id} (${viewport.label}) — signed in`
                    );

                    for (const surface of owed.filter((s) => !s.preAuth)) {
                        await measure(surface);
                    }

                    // Issue #9210: the account belongs to the LANE, and the
                    // lane walks its next viewport with it. A game this
                    // viewport created and left standing (a `--surface=` walk
                    // that never reached `game-manage-yields`, the row that
                    // concedes it, or a walk cut short) would meet that
                    // viewport as a game it did not create — every scenario
                    // row there UNWALKED. End it here, whatever the scope.
                    if (ctx.createdGame) {
                        setProgress(viewport.id, "ending the lane's game");
                        await withDeadline(
                            async () => {
                                await ensurePage();
                                await recreateLaneGame(page, ctx);
                            },
                            CELL_DEADLINE_MS,
                            `ending the ${viewport.id} lane game`
                        ).catch((e: unknown) =>
                            lines.push(
                                `    · could not end the lane's own game — the lane's next viewport will find it standing: ${(e as Error).message.split("\n")[0]}`
                            )
                        );
                    }

                    setProgress(viewport.id, "closing its context");
                    await withDeadline(
                        () => context.close(),
                        CELL_DEADLINE_MS,
                        `closing the ${viewport.id} context`
                    ).catch(() => {});
                    return {
                        viewport: viewport.id,
                        lines,
                        measured: measurements,
                        unreachable: [...unreachable].map(
                            ([surface, reason]) => ({ surface, reason })
                        ),
                        infra,
                        consoleErrors,
                        bandWalks,
                        timings,
                    };
                };

                // One account per LANE, one context per viewport. The account
                // is keyed off the lane and not the viewport because the gate
                // it exists to dodge — one game per account — is held for as
                // long as a walk is playing, and a lane is the only thing that
                // is provably not walking two viewports at once.
                // The whole run under one deadline too (issue #4912): every
                // cell is bounded, but sign-in and context setup are not, and
                // a run that outlives this prints the viewports still open
                // plus the cells of those that finished, then exits non-zero
                // through the normal teardown — never a silent hang.
                const poolSize = growingLimit({
                    start: startSize,
                    uncapped: uncappedSize,
                    cappedBy,
                    holderNow: () => null,
                    now: Date.now,
                    startedAtMs: startedAt,
                });
                const stopHeartbeat = startHeartbeat(
                    HEARTBEAT_MS,
                    () => {
                        const line = heartbeatLine({
                            nowMs: Date.now(),
                            startedAtMs: startedAt,
                            cellsDone,
                            cellsTotal,
                            open: VIEWPORT_IDS.filter(
                                (id) => !reported.has(id) && activity.has(id)
                            ).map((id) => [id, activity.get(id)!] as const),
                            convex: probeStateLabel(
                                deployment.state(),
                                Date.now()
                            ),
                            load: loadAverage(),
                            stallAfterMs: CELL_DEADLINE_MS / 2,
                        });
                        log(line);
                    },
                    {
                        setInterval,
                        clearInterval: (handle) =>
                            clearInterval(
                                handle as ReturnType<typeof setInterval>
                            ),
                    }
                );
                const results = await untilDeploymentDown(
                    () =>
                        withDeadline(
                            () =>
                                runPool(
                                    matrix,
                                    poolSize.limit,
                                    async (viewport, _index, lane) => {
                                        setProgress(
                                            viewport.id,
                                            "opening its context"
                                        );
                                        const walked = await walkViewport(
                                            viewport,
                                            fleet.members[lane]
                                        );
                                        reported.add(viewport.id);
                                        finished.push(walked);
                                        // The only live progress a parallel run can honestly
                                        // give: its cells are printed in matrix order below.
                                        log(
                                            `ui-gate: ${viewport.id} (${viewport.label}) — walked`
                                        );
                                        return walked;
                                    }
                                ),
                            RUN_DEADLINE_MS,
                            "the run"
                        ),
                    deployment
                )
                    .finally(stopHeartbeat)
                    .catch((err: unknown) => {
                        if (
                            err instanceof DeploymentDownAbort &&
                            err.down.skew
                        ) {
                            fleet.abandon("the deployment serves other code");
                            deploymentAborted = true;
                            throw skewError(err.down.reason, "mid-walk");
                        }
                        if (err instanceof DeploymentDownAbort) {
                            // No receipt: no cell was judged against a live
                            // backend. The open cells say where the walk was.
                            const open = openCellsLines(
                                VIEWPORT_IDS,
                                progress,
                                reported
                            );
                            log(
                                `ui-gate: deployment down — ${open.length} viewport(s) still open:`
                            );
                            for (const line of open) log(line);
                            fleet.abandon("the deployment is down");
                            deploymentAborted = true;
                            throw new DeploymentDownError(
                                `${err.message} — the run is aborted with no receipt; ` +
                                    `restart the backend (\`bun run convex:ensure\`) and re-run.`
                            );
                        }
                        if (!(err instanceof DeadlineExpired)) throw err;
                        const minutes = Math.round(RUN_DEADLINE_MS / 60_000);
                        for (const id of VIEWPORT_IDS) {
                            const done = finished.find(
                                (r) => r.viewport === id
                            );
                            for (const line of done?.lines ?? []) log(line);
                        }
                        const open = openCellsLines(
                            VIEWPORT_IDS,
                            progress,
                            reported
                        );
                        log(
                            `ui-gate: run deadline (${minutes} min) passed with ${open.length} viewport(s) still open:`
                        );
                        for (const line of open) log(line);
                        throw new FatalError(
                            `the run outlived its ${minutes}-minute deadline with ${open.length} viewport(s) open (listed above) — no receipt`
                        );
                    });
                const collected = collectRun({
                    knownSurfaceIds: knownIds,
                    viewportIds: matrixIds,
                    results,
                });
                for (const line of collected.lines) log(line);

                // The shell return band's attribution (issue #3337). `probe.js` culls
                // it out of every control count because its presence is a function of
                // the gate ACCOUNT's state — a game or Limited event in flight — and
                // not of the tree; the point of the line is that the exclusion is
                // never silent, so it prints on both branches.
                const { bandWalks, consoleErrors } = collected;
                const excluded = bandWalks.reduce((n, w) => n + w.excluded, 0);
                const bandLine =
                    bandWalks.length === 0
                        ? "shell return band: absent on every walk — no controls excluded"
                        : `shell return band: MOUNTED on ${bandWalks.length} walk(s) — ${excluded} control(s) excluded from those counts (the run's lane account has a game or event in flight; issue #3337)`;
                const wallMs = Date.now() - startedAt;
                const exitCode = printReceipt(
                    evaluate(knownIds, collected.walks, diffScope, matrix),
                    [
                        machineLoadLine(loadAtStart, loadAverage()),
                        parallelLine(
                            poolSize.growth()?.to ?? startSize,
                            poolSize.growth()
                        ),
                        server.line,
                        bandLine,
                        `console errors: ${consoleErrors.length === 0 ? "none" : consoleErrors.length}`,
                        ...consoleErrors
                            .slice(0, 10)
                            .map((line) => `  ${line}`),
                        `failure shots: ${failedCells.length === 0 ? "none" : `${failedCells.length} in ${path.relative(REPO_ROOT, shotDir)}/`}`,
                        ...phaseSummaryLines(collected.timings, wallMs),
                        ...walkSplitSummaryLines(collected.timings),
                        ...floorLines([
                            ...floor,
                            {
                                label: "lane sign-ins",
                                ms: Math.max(0, ...signInMs),
                                detail: `slowest of ${signInMs.length} viewport(s), in parallel; sum ${(signInMs.reduce((n, ms) => n + ms, 0) / 1000).toFixed(1)}s`,
                            },
                        ]),
                        `wall time: ${Math.round(wallMs / 1000)}s`,
                    ],
                    ""
                );
                // After the receipt, outside it, and never a verdict: a
                // comment that could not be posted changes no exit code.
                publishFailedShots(
                    orderCells(failedCells, VIEWPORT_IDS, SURFACE_IDS),
                    {
                        dir: shotDir,
                        branch: gitOrNull([
                            "rev-parse",
                            "--abbrev-ref",
                            "HEAD",
                        ]),
                        head: gitOrNull(["rev-parse", "--short", "HEAD"]),
                        gh: spawnGh,
                        env: publishEnv(),
                        log,
                        disabled: !opts.publish,
                    }
                );
                return exitCode;
            } finally {
                // Closed BEFORE the account is torn down, so no page is still
                // subscribed to rows the teardown is deleting.
                // Bounded (issue #4912): a browser whose renderer stalled can
                // stall its own close, and the teardown after it must run.
                for (const open of [browser, chrome]) {
                    if (!open) continue;
                    const closing = open;
                    await withDeadline(
                        () => closing.close(),
                        deploymentAborted ? 10_000 : CELL_DEADLINE_MS,
                        "closing the browser"
                    ).catch(() => {});
                }
            }
        });
    } finally {
        deployment.stop();
        if (server) {
            server.child.kill("SIGTERM");
            server.dispose();
        }
        uninstallSignals();
    }
}

try {
    process.exit(await main());
} catch (err) {
    if (err instanceof FatalError || err instanceof LaneAccountError) {
        process.stderr.write(`\n✗ check:ui: ${err.message}\n`);
        process.exit(
            err instanceof DeploymentDownError
                ? DEPLOYMENT_DOWN_EXIT
                : err instanceof DeploymentSkewError
                  ? DEPLOYMENT_SKEW_EXIT
                  : 2
        );
    }
    throw err;
}
