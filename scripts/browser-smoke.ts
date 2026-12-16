#!/usr/bin/env bun
/**
 * `bun run smoke:browser` — the browser smoke of the Batch Gate (ADR 0191 §2,
 * issue #12426): the common path a Blocking Break stops, walked in a real
 * browser on a PRODUCTION build against the local backend.
 *
 * It builds the app, serves it, and plays two games in headless Chromium,
 * each from a fresh account and a cold browser context:
 *
 *   - Solo: log in, Start match, reach the board;
 *   - against the Bot: log in, Start match, reach the board, make one move
 *     (Pass Turn on the player's own turn), see the Bot answer: the step
 *     the player passed in ends, which it cannot until the Bot's seat
 *     passes too (CR 500.2).
 *
 * Every step prints its time. A step that does not complete inside its
 * timeout is a red, printed with the page's console errors.
 *
 * The same two games measure each game's card-data download (issue #5618,
 * PRD #5602), the check this command absorbed (`check:game-download`, one
 * browser command rather than two): every card-data asset the page and the
 * Brain worker fetched, against the gzip bytes of what the game's own
 * Definition Manifests name (`scripts/lib/game-download.ts`). Over it, or no
 * card data at all (the measure went vacuous), is a red.
 *
 * The Bot answers within `BOT_ANSWER_TIMEOUT`, far under the server's own
 * deadline (`BOT_SERVER_DEADLINE_MS`, `convex/botDeadline.ts`): a step the
 * server forced past a silent Bot is never read as an answer.
 *
 * Proofs of failure (issue #12426): deleting the sign-in call in
 * `src/components/auth/auth-form.tsx` reds the log-in step; the vs-AI driver
 * never seeing its seat owed (`botOwesInput`, `src/hooks/useVsAiDriver.ts`)
 * reds the Bot's game at its board — the Bot never keeps its opening hand,
 * its first answer. `catalogue: "game"` → `"whole"` on the game route
 * (`src/router.tsx`) reds both download lines (issue #5618).
 *
 * Needs the local deployment (`bun run convex:ensure`), seeded with the
 * smoke's preset deck (`SMOKE_DECK`), and Chromium; no secret, no deployed
 * environment. Tier:
 * release (`HEALTH_ONLY_GUARDS` in `lib/health-step.ts`, with its measured
 * cost).
 *
 * Exit (`check:ui`'s contract, read by `walkRunVerdict`): 0 green; 1 the
 * TREE failed — a step, a budget, a build; 2 the environment kept the run
 * from playing (sign-up, preview, browser, an unseeded deployment, a step
 * the deployment failed under — `step`); 3 `DEPLOYMENT_DOWN_EXIT`.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import { createServer } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
import {
    DEPLOYMENT_DOWN_EXIT,
    reachable,
    readEnvLocal,
} from "./lib/convex-reachable";
import { BRAIN_WORKER_CHUNK_PREFIX } from "./lib/asset-graph";
import {
    cardDataKind,
    cardDataSizes,
    catalogueGzipBytes,
    handWrittenSetCodes,
    judgeGameDownload,
    manifestBudget,
    type GameDownloadReport,
    type ManifestEntry,
} from "./lib/game-download";
import {
    installSignalTeardown,
    localConvexRunner,
    newLaneAccount,
    passwordSignUp,
    type LaneAccount,
} from "./ui-gate/lane-account";
import {
    MATCH_SETUP_KEY,
    MULLIGAN_KEEP,
    PREGAME_PLAY,
    START_MATCH,
    chooseSetup,
    confirmSetupStep,
    currentSetupStep,
} from "./ui-gate/surfaces";
import { smokePresetPayload } from "./lib/smoke-preset";
import { classifyWalkFailure, standingVerdict } from "./ui-gate/infra-verdict";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const STEP_TIMEOUT = 8_000;
const SIGN_IN_TIMEOUT = 30_000;
const START_TIMEOUT = 30_000;
const BOARD_TIMEOUT = 60_000;
/** The player's own turn with priority. When the Bot won the toss this
 *  waits out the Bot's whole first turn, each of its decisions a search:
 *  15–50 s measured at load ~35 (2026-12-12). */
const OWN_TURN_TIMEOUT = 90_000;
/** The server took the player's move: the state version moved. */
const MOVE_TIMEOUT = 15_000;
/** The Bot's seat passed: the turn reached it. Far under the server's
 *  `BOT_SERVER_DEADLINE_MS` (140 s), so only the browser's Bot can answer. */
const BOT_ANSWER_TIMEOUT = 60_000;
/** Card data still arriving this late after the board is up (the Bot
 *  worker installs its Manifest after the page) is still the game's; the
 *  run waits for this much quiet before it reads the total. */
const QUIET_MS = 5_000;
/** Card data still arriving this long after the board is a download that
 *  never settles — the tree's fault, never waited out. */
const SETTLE_DEADLINE_MS = 60_000;
const POLL_MS = 250;
/** At or over this 1-minute load average the machine is busy: `check:ui`'s
 *  threshold, the CPU count unless `TOLARIA_UI_GATE_LOAD_THRESHOLD` says
 *  otherwise (`scripts/ui-gate/index.ts`). */
const LOAD_THRESHOLD =
    Number(process.env.TOLARIA_UI_GATE_LOAD_THRESHOLD) || os.cpus().length;
/** Console errors printed under a red step. */
const CONSOLE_LINES = 20;

/** The Pass Turn control (`controller-command-row.tsx`): icon-only, named by
 *  its aria-label. The desktop pod mounts it on the player's own priority
 *  only; a phone layout keeps it, disabled when it cannot pass. */
const PASS_TURN = 'button[aria-label="Pass Turn"]:not([disabled])';
/** One priority pass: the controller's primary pill, in every layout,
 *  while it reads `Pass` — or `Resolve`, the desktop pod's word for a pass
 *  over a stack (a sub-line or keycap may follow the label; Pass Turn and
 *  Pass Until Action are other controls). */
const PRIMARY_ACTION = '[data-controller-primary="action"]:not([disabled])';
const PASS_LABEL = /^\s*(?:Pass(?!\s*(?:Turn|Until))|Resolve)/;
/** The deck both seats play (the Bot's seat on Mirror, the flow's default):
 *  the freeform burn preset — no card in it asks its opponent for a choice,
 *  so nothing but a priority pass is ever owed by the player. The smoke's
 *  card coverage is this list (ADR 0191, Consequences). The CI backend seeds
 *  it (`scripts/ci/seed-smoke-preset.ts`, issue #12637). */
const SMOKE_DECK = smokePresetPayload().name;
const BOARD_TEXT = "text=/Pass|YOUR GO|Untap|Upkeep|Library/i";

type GameKind = "solo" | "bot";

/** The environment kept the run from playing: exit 2, INFRA. */
class FatalError extends Error {}
class DeploymentDownError extends FatalError {}
/** The tree broke a step, a build or a budget: exit 1, RED. */
class TreeFailure extends Error {}

function log(line: string): void {
    console.log(`[smoke:browser] ${line}`);
}

function secs(ms: number): string {
    return `${(ms / 1000).toFixed(1)}s`;
}

function sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
}

/** What the page logged as an error: console errors and uncaught throws. */
class ConsoleErrors {
    private readonly lines: string[] = [];
    watch(page: Page): void {
        page.on("console", (msg) => {
            if (msg.type() === "error") this.lines.push(msg.text());
        });
        page.on("pageerror", (err) =>
            this.lines.push(`uncaught: ${err.message}`)
        );
    }
    /** A mark to read the lines logged since. */
    mark(): number {
        return this.lines.length;
    }
    since(mark: number): string[] {
        return this.lines.slice(mark);
    }
}

/**
 * Run one step: print its time, and turn a step that throws or outlives
 * `timeoutMs` into a red naming the step, with the console errors the page
 * logged during it. An environment failure (`FatalError`) passes through; so
 * does a step the DEPLOYMENT failed under on a BUSY machine — a function past
 * its limit or a server error, `check:ui`'s own `deployment` signature read
 * off the step's console alone, judged by `check:ui`'s own load rule
 * (`classifyWalkFailure`, `standingVerdict`, `ui-gate/infra-verdict.ts`). On
 * a quiet machine a server error can be the tree's own function throwing —
 * `release` serves the tree under test — so it stays red.
 */
async function step<T>(
    name: string,
    timeoutMs: number,
    errors: ConsoleErrors,
    run: () => Promise<T>
): Promise<T> {
    const t0 = Date.now();
    const mark = errors.mark();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () =>
                reject(new Error(`did not complete within ${secs(timeoutMs)}`)),
            timeoutMs
        );
    });
    try {
        const value = await Promise.race([run(), timeout]);
        log(`${name}: ${secs(Date.now() - t0)}`);
        return value;
    } catch (err) {
        if (err instanceof FatalError) throw err;
        const lines = errors.since(mark);
        const console_ =
            lines.length === 0
                ? "  (no console errors)"
                : lines
                      .slice(-CONSOLE_LINES)
                      .map((l) => `  console: ${l.slice(0, 400)}`)
                      .join("\n");
        const what = `${name} — ${(err as Error).message} (after ${secs(Date.now() - t0)})\n${console_}`;
        const byConsole = classifyWalkFailure({
            message: "",
            consoleErrors: lines,
        });
        const load = os.loadavg()[0];
        if (
            byConsole.kind === "INFRA" &&
            standingVerdict(load, { loadThreshold: LOAD_THRESHOLD }) === "INFRA"
        ) {
            throw new FatalError(
                `the deployment failed under the step (${byConsole.signature}, load ${load.toFixed(1)}): ${what}`
            );
        }
        throw new TreeFailure(what);
    } finally {
        clearTimeout(timer);
    }
}

async function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const srv = createServer();
        srv.unref();
        srv.on("error", reject);
        srv.listen(0, "127.0.0.1", () => {
            const addr = srv.address();
            srv.close(() =>
                typeof addr === "object" && addr
                    ? resolve(addr.port)
                    : reject(new Error("no port"))
            );
        });
    });
}

async function waitForServer(url: string, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            if ((await fetch(url)).ok) return;
        } catch {
            // not up yet
        }
        await sleep(300);
    }
    throw new FatalError(`vite preview did not answer at ${url}`);
}

/** A PRODUCTION build — what a player downloads — into its own directory, so
 *  a concurrent `check:bundle` or `check:ui` never sees it. */
function buildProduction(outDir: string): void {
    const ensured = spawnSync(
        "node",
        [path.join("scripts", "ensure-full-catalogue.mjs")],
        { cwd: ROOT, encoding: "utf8" }
    );
    if (ensured.status !== 0) {
        throw new FatalError(
            `catalogue:ensure failed — ${(ensured.stderr || ensured.stdout || "").trim().slice(0, 400)}`
        );
    }
    const env = { ...process.env };
    delete env.NODE_ENV;
    const built = spawnSync(
        "bunx",
        [
            "vite",
            "build",
            "--outDir",
            outDir,
            "--emptyOutDir",
            "--logLevel",
            "error",
        ],
        { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env }
    );
    if (built.status !== 0) {
        throw new TreeFailure(
            `build — vite build failed: ${(built.stderr || built.stdout || "").trim().slice(0, 600)}`
        );
    }
}

function servePreview(outDir: string, port: number): ChildProcess {
    return spawn(
        "bunx",
        [
            "vite",
            "preview",
            "--outDir",
            outDir,
            "--host",
            "127.0.0.1",
            "--port",
            String(port),
            "--strictPort",
        ],
        // Its own process group: `bunx` forks the vite server, and a kill
        // of the group reaches both (`stopPreview`).
        { cwd: ROOT, stdio: "ignore", detached: true }
    );
}

function stopPreview(preview: ChildProcess | null): void {
    if (preview?.pid === undefined) return;
    try {
        process.kill(-preview.pid, "SIGTERM");
    } catch {
        // already gone
    }
}

/** The sign-in form, filled and sent; done when the form is gone. */
async function signIn(
    page: Page,
    baseUrl: string,
    account: LaneAccount
): Promise<void> {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    const email = page.locator("input[type=email]").first();
    await email.waitFor({ state: "visible", timeout: SIGN_IN_TIMEOUT });
    await email.fill(account.email);
    await page.locator("input[type=password]").first().fill(account.password);
    await page.locator("button[type=submit]").first().click();
    await page
        .locator("input[type=email]")
        .first()
        .waitFor({ state: "detached", timeout: SIGN_IN_TIMEOUT });
}

/** The smoke's deck, found through the grid's search and pressed by its
 *  tile's accessible name (`deck-tile-shelf.tsx`). */
async function pickSmokeDeck(page: Page): Promise<void> {
    await page
        .getByRole("searchbox", { name: "Search decks" })
        .fill(SMOKE_DECK, { timeout: STEP_TIMEOUT });
    await page
        .getByRole("button", { name: `Select ${SMOKE_DECK}`, exact: true })
        .click({ timeout: STEP_TIMEOUT });
}

/** Arena → Solo | Bot → Freeform → the smoke's deck → (the second seat
 *  stays on Mirror) → Start match → `/game`. Answers whichever step the rail
 *  has open until Start match enables; a rail still rendering is waited for,
 *  never read as the end of the flow. */
async function startMatch(
    page: Page,
    baseUrl: string,
    kind: GameKind
): Promise<void> {
    await page.goto(`${baseUrl}/play/constructed`);
    await page.evaluate((key) => localStorage.removeItem(key), MATCH_SETUP_KEY);
    await page.goto(`${baseUrl}/play/constructed`);
    await page
        .locator("h1:has-text('Constructed')")
        .waitFor({ state: "visible", timeout: START_TIMEOUT });
    const deadline = Date.now() + START_TIMEOUT;
    const seen: string[] = [];
    while (Date.now() < deadline) {
        const start = page.locator(START_MATCH).first();
        if (await start.isVisible().catch(() => false)) {
            await start.click({ timeout: STEP_TIMEOUT });
            await page.waitForURL(/\/game/, { timeout: START_TIMEOUT });
            return;
        }
        const setupStep = await currentSetupStep(page);
        if (setupStep && seen.at(-1) !== setupStep) seen.push(setupStep);
        if (setupStep === "mode") await chooseSetup(page, "Arena");
        else if (setupStep === "opponent")
            await chooseSetup(page, kind === "bot" ? "Bot" : "Solo");
        else if (setupStep === "format") {
            await chooseSetup(page, "Freeform");
            await confirmSetupStep(page);
        } else if (setupStep === "myDeck") await pickSmokeDeck(page);
        else await page.waitForTimeout(POLL_MS);
    }
    throw new Error(
        `Start match never enabled (steps answered: ${seen.join(" → ") || "none"})`
    );
}

/** The deployment carries the smoke's preset deck — an unseeded one is the
 *  environment's fault, never the tree's. */
async function assertSeeded(convexUrl: string): Promise<void> {
    const presets = (await new ConvexHttpClient(convexUrl).query(
        anyApi.decks.list,
        {}
    )) as { name: string }[];
    if (!presets.some((p) => p.name === SMOKE_DECK)) {
        throw new FatalError(
            `the deployment holds no "${SMOKE_DECK}" preset — \`bun run seed:preset --all\``
        );
    }
}

/** The board shown with no pregame prompt for this long is the board. */
const BOARD_SETTLE_MS = 1_000;

/** The coin toss (asked only of its winner — the Bot answers its own), one
 *  mulligan per seat the account holds (both, in Solo), then the board: it
 *  renders only once the Manifest's shards are resident
 *  (`DefinitionManifestGate`). Answers each prompt as it shows, rather than
 *  waiting out one that may never come. */
async function reachBoard(page: Page): Promise<void> {
    const deadline = Date.now() + BOARD_TIMEOUT;
    let boardSince: number | null = null;
    while (Date.now() < deadline) {
        let prompt = false;
        for (const selector of [PREGAME_PLAY, MULLIGAN_KEEP]) {
            const target = page.locator(selector).first();
            if (await target.isVisible().catch(() => false)) {
                prompt = true;
                // A pregame button re-renders disabled while its answer is
                // in flight, and detaches once the next seat's prompt
                // replaces it: a click that loses that race has still
                // answered.
                await target.click({ timeout: STEP_TIMEOUT }).catch(() => {});
                break;
            }
        }
        const board =
            !prompt &&
            (await page
                .locator(BOARD_TEXT)
                .first()
                .isVisible()
                .catch(() => false));
        if (!board) boardSince = null;
        else {
            boardSince ??= Date.now();
            if (Date.now() - boardSince >= BOARD_SETTLE_MS) return;
        }
        await page.waitForTimeout(POLL_MS);
    }
    throw new Error(`no board within ${secs(BOARD_TIMEOUT)}`);
}

/** The user id a session token was issued to: `sub` = `<userId>|<session>`
 *  (`@convex-dev/auth`). */
function userIdOf(token: string): string {
    const payload = JSON.parse(
        Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")
    ) as { sub?: string };
    const id = payload.sub?.split("|")[0];
    if (!id) throw new FatalError("the session token names no user");
    return id;
}

/** The game the account is seated at, and its two seats — Solo and vs-Bot
 *  games seat the one user twice (`<userId>-p1`, `<userId>-p2`; the Bot
 *  drives `-p2`). */
interface Seats {
    client: ConvexHttpClient;
    gameId: string;
    player: string;
    bot: string;
}

async function seatsOf(convexUrl: string, token: string): Promise<Seats> {
    const client = new ConvexHttpClient(convexUrl);
    client.setAuth(token);
    const active = (await client.query(anyApi.gameReads.myActiveGame, {})) as {
        gameId: string;
    } | null;
    if (!active) throw new Error("Start match created no active game");
    const userId = userIdOf(token);
    return {
        client,
        gameId: active.gameId,
        player: `${userId}-p1`,
        bot: `${userId}-p2`,
    };
}

/** Both seats' Definition Manifests. */
async function readManifests(seats: Seats): Promise<ManifestEntry[]> {
    const entries: ManifestEntry[] = [];
    for (const seat of [seats.player, seats.bot]) {
        const row = (await seats.client.query(
            anyApi.gameReads.getDefinitionManifest,
            { gameId: seats.gameId, playerId: seat }
        )) as { entries: ManifestEntry[] } | null;
        if (!row) throw new Error(`no Definition Manifest for seat ${seat}`);
        entries.push(...row.entries);
    }
    return entries;
}

/** The slice of the game the move and the Bot's answer are read from. */
interface TurnView {
    seq: number;
    turn: number;
    phase: string;
    activePlayerId: string;
    owed: readonly string[];
    /** What the owed seat is asked for (`ExpectedInput["kind"]`). */
    expected: string;
    priorityPlayerId: string;
    gameOver: boolean;
}

async function readTurn(seats: Seats): Promise<TurnView | null> {
    const [tick, view] = await Promise.all([
        seats.client.query(anyApi.gameReads.getGameTick, {
            gameId: seats.gameId,
        }) as Promise<{
            seq: number;
            phase: string;
            owedPlayerIds?: string[];
            expectedInputKind?: string;
            priorityPlayerId?: string;
            gameOver?: boolean;
        } | null>,
        seats.client.query(anyApi.game.getPublicState, {
            gameId: seats.gameId,
            playerId: seats.player,
        }) as Promise<{ turn: number; activePlayerId: string } | null>,
    ]);
    if (!tick || !view) return null;
    return {
        seq: tick.seq,
        turn: view.turn,
        phase: tick.phase,
        activePlayerId: view.activePlayerId,
        owed: tick.owedPlayerIds ?? [],
        expected: tick.expectedInputKind ?? "none",
        priorityPlayerId: tick.priorityPlayerId ?? "none",
        gameOver: tick.gameOver === true,
    };
}

/** A view in one line, the seats named by role. */
function describe(seats: Seats, v: TurnView | null): string {
    if (!v) return "no state read";
    const who = (id: string) =>
        id === seats.player ? "player" : id === seats.bot ? "Bot" : id;
    return `seq ${v.seq}, turn ${v.turn} (${who(v.activePlayerId)}'s), ${v.phase}, owed: ${v.owed.map(who).join(", ") || "none"} (${v.expected}), priority: ${who(v.priorityPlayerId)}`;
}

/** Poll until `done` holds, at most `timeoutMs`; a miss names the last
 *  state read. */
async function until(
    seats: Seats,
    timeoutMs: number,
    done: (v: TurnView) => boolean
): Promise<TurnView> {
    const deadline = Date.now() + timeoutMs;
    let last: TurnView | null = null;
    while (Date.now() < deadline) {
        last = await readTurn(seats);
        if (last?.gameOver)
            throw new Error("the game ended before the smoke did");
        if (last && done(last)) return last;
        await sleep(POLL_MS);
    }
    throw new Error(
        `not reached within ${secs(timeoutMs)} — last state: ${describe(seats, last)}`
    );
}

/** The controller's buttons as the player sees them — label, aria-label,
 *  disabled — for a red that has to say what the board offered. */
async function commandRow(page: Page): Promise<string> {
    // Read through Playwright's own handles, never a page function: the
    // scripts' type-check carries no DOM library to type its elements.
    const buttons = await page
        .locator(
            "[data-controller-pod] button, [data-controller-command-row] button, [data-controller-landscape-strip] button"
        )
        .all()
        .catch(() => []);
    const rows: string[] = [];
    for (const button of buttons) {
        const read = { timeout: 1_000 };
        const text = (
            (await button.textContent(read).catch(() => null)) ?? ""
        ).trim();
        const aria = await button
            .getAttribute("aria-label", read)
            .catch(() => null);
        const off = (await button.isDisabled(read).catch(() => false))
            ? " (disabled)"
            : "";
        rows.push(`${text || aria || "?"}${off}`);
    }
    return rows.length > 0 ? rows.join(" | ") : "no command row";
}

/**
 * The player's own turn with priority. The Bot may have won the toss: in its
 * turn the player is still asked for priority, and nothing answers for them —
 * a plain Pass does (`press`). Never Pass Turn here: it is a
 * standing intent and a toggle, and one left over from the Bot's turn turns
 * the move below into its cancellation.
 */
async function reachOwnTurn(page: Page, seats: Seats): Promise<TurnView> {
    const deadline = Date.now() + OWN_TURN_TIMEOUT;
    let last: TurnView | null = null;
    while (Date.now() < deadline) {
        last = await readTurn(seats);
        if (last?.gameOver)
            throw new Error("the game ended before the smoke did");
        if (last?.owed.includes(seats.player)) {
            if (last.activePlayerId === seats.player) return last;
            await press(
                page.locator(PRIMARY_ACTION).filter({ hasText: PASS_LABEL }),
                seats,
                last.seq,
                Math.max(0, deadline - Date.now())
            ).catch(() => {});
        }
        await sleep(POLL_MS);
    }
    throw new Error(
        `not reached within ${secs(OWN_TURN_TIMEOUT)} — last state: ${describe(seats, last)}; controls: ${await commandRow(page)}`
    );
}

/** A click the server has not taken this long after is pressed again. */
const CLICK_RETRY_MS = 3_000;

/**
 * Press `target` until the server takes it: the state version moves past
 * `fromSeq`. The board can lag the state it was read from — a click that
 * lands while the controller is still busy with the previous answer is
 * dropped by the client — so a click the server never saw is repeated. A
 * click still in flight is never doubled: the busy controller drops the
 * repeat.
 */
async function press(
    target: Locator,
    seats: Seats,
    fromSeq: number,
    timeoutMs: number
): Promise<TurnView> {
    const deadline = Date.now() + timeoutMs;
    let last: TurnView | null = null;
    while (Date.now() < deadline) {
        await target
            .first()
            .click({ timeout: STEP_TIMEOUT })
            .catch(() => {});
        const retryAt = Math.min(deadline, Date.now() + CLICK_RETRY_MS);
        while (Date.now() < retryAt) {
            last = await readTurn(seats);
            if (last && last.seq > fromSeq) return last;
            await sleep(POLL_MS);
        }
    }
    throw new Error(
        `the server never took it within ${secs(timeoutMs)} — last state: ${describe(seats, last)}`
    );
}

/**
 * One move and the Bot's answer. The player's own turn with priority (the
 * Bot may have won the toss and be playing its first turn), Pass Turn, the
 * server takes it; then the step the player passed in ends — CR 500.2: a
 * step in which players receive priority ends only once all players pass in
 * succession with the stack empty, so it ends only after the Bot's seat
 * answered. Not the turn reaching the Bot: the player's own cleanup may ask
 * them to discard to hand size, and nothing answers that for them.
 */
async function moveAndBotAnswer(
    page: Page,
    seats: Seats,
    errors: ConsoleErrors
): Promise<void> {
    const margin = STEP_TIMEOUT;
    const own = await step(
        "bot: own turn",
        OWN_TURN_TIMEOUT + margin,
        errors,
        () => reachOwnTurn(page, seats)
    );
    await step("bot: move (Pass Turn)", MOVE_TIMEOUT + margin, errors, () =>
        press(page.locator(PASS_TURN), seats, own.seq, MOVE_TIMEOUT).catch(
            async (err: Error) => {
                throw new Error(
                    `${err.message}; controls: ${await commandRow(page)}`
                );
            }
        )
    );
    await step(
        "bot: the Bot answers",
        BOT_ANSWER_TIMEOUT + margin,
        errors,
        () =>
            until(
                seats,
                BOT_ANSWER_TIMEOUT,
                (v) => v.turn !== own.turn || v.phase !== own.phase
            )
    );
}

/** Wait out the game's card-data download and judge it against the
 *  Manifests. */
async function measureDownload(input: {
    page: Page;
    seats: Seats;
    kind: GameKind;
    tracker: DownloadTracker;
    distDir: string;
    handWritten: ReadonlyMap<string, string>;
    sizes: ReadonlyMap<string, number>;
}): Promise<GameDownloadReport> {
    const { page, kind, tracker } = input;
    // Against the Bot, the worker is part of the game's download: wait for
    // its script before the quiet window opens, or a worker that boots late
    // is never measured.
    const boardAt = Date.now();
    while (kind === "bot" && !tracker.workerLoaded) {
        if (Date.now() - boardAt > BOARD_TIMEOUT) {
            throw new Error(
                `the Brain worker never loaded within ${secs(BOARD_TIMEOUT)} of the board`
            );
        }
        await page.waitForTimeout(POLL_MS);
    }
    const quietFrom = Date.now();
    while (Date.now() - Math.max(tracker.lastCardData, quietFrom) < QUIET_MS) {
        if (Date.now() - quietFrom > SETTLE_DEADLINE_MS) {
            throw new Error(
                `card data still arriving ${secs(SETTLE_DEADLINE_MS)} after the board`
            );
        }
        await page.waitForTimeout(500);
    }
    const entries = await readManifests(input.seats);
    const budget = manifestBudget(
        input.distDir,
        entries,
        input.handWritten,
        input.sizes
    );
    return judgeGameDownload(
        { game: kind, fetched: [...tracker.fetched], budget },
        input.sizes
    );
}

/** Every card-data asset a context fetched, page and worker alike. */
interface DownloadTracker {
    fetched: Set<string>;
    lastCardData: number;
    workerLoaded: boolean;
}

function trackDownload(context: BrowserContext): DownloadTracker {
    const tracker: DownloadTracker = {
        fetched: new Set(),
        lastCardData: 0,
        workerLoaded: false,
    };
    // Context-wide, so the Brain worker's requests count beside the page's.
    context.on("response", (res) => {
        const asset = path.posix.basename(new URL(res.url()).pathname);
        if (asset.startsWith(BRAIN_WORKER_CHUNK_PREFIX))
            tracker.workerLoaded = true;
        if (cardDataKind(asset) !== null) {
            tracker.fetched.add(asset);
            tracker.lastCardData = Date.now();
        }
    });
    return tracker;
}

async function playGame(input: {
    browser: Browser;
    baseUrl: string;
    convexUrl: string;
    kind: GameKind;
    account: LaneAccount;
    token: string;
    distDir: string;
    handWritten: ReadonlyMap<string, string>;
    sizes: ReadonlyMap<string, number>;
}): Promise<GameDownloadReport> {
    const { browser, baseUrl, kind } = input;
    // A fresh context per game: a cold HTTP cache, no storage.
    const context = await browser.newContext();
    const tracker = trackDownload(context);
    const errors = new ConsoleErrors();
    try {
        const page = await context.newPage();
        errors.watch(page);
        await step(`${kind}: log in`, SIGN_IN_TIMEOUT * 2, errors, () =>
            signIn(page, baseUrl, input.account)
        );
        await step(`${kind}: Start match`, START_TIMEOUT * 2, errors, () =>
            startMatch(page, baseUrl, kind)
        );
        await step(`${kind}: board`, BOARD_TIMEOUT * 2, errors, () =>
            reachBoard(page)
        );
        const seats = await step(`${kind}: seats`, STEP_TIMEOUT, errors, () =>
            seatsOf(input.convexUrl, input.token)
        );
        const report = await step(
            `${kind}: card-data download`,
            BOARD_TIMEOUT + SETTLE_DEADLINE_MS + STEP_TIMEOUT,
            errors,
            () =>
                measureDownload({
                    page,
                    seats,
                    kind,
                    tracker,
                    distDir: input.distDir,
                    handWritten: input.handWritten,
                    sizes: input.sizes,
                })
        );
        if (kind === "bot") await moveAndBotAnswer(page, seats, errors);
        return report;
    } finally {
        await context.close();
    }
}

async function main(): Promise<number> {
    const env = { ...readEnvLocal(ROOT), ...process.env } as Record<
        string,
        string
    >;
    const convexUrl = env.VITE_CONVEX_URL;
    if (!convexUrl) throw new FatalError("VITE_CONVEX_URL is unset");
    if (!(await reachable(convexUrl, 5000))) {
        throw new DeploymentDownError(
            `the Convex deployment at ${convexUrl} did not answer — \`bun run convex:ensure\``
        );
    }
    await assertSeeded(convexUrl);
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "tolaria-smoke-"));
    const run = localConvexRunner();
    const registered: LaneAccount[] = [];
    let preview: ChildProcess | null = null;
    let browser: Browser | null = null;
    // Synchronous, so a signal — which never reaches the `finally` — runs it
    // too; idempotent, so both may.
    let cleaned = false;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        stopPreview(preview);
        fs.rmSync(outDir, { recursive: true, force: true });
        for (const account of registered) {
            try {
                run("uiGateAccounts:destroyLaneAccount", {
                    email: account.email,
                });
            } catch (err) {
                log(
                    `TEARDOWN FAILED for ${account.email} — ${(err as Error).message}; the next check:ui sweep collects it`
                );
            }
        }
    };
    const uninstallSignals = installSignalTeardown(process, cleanup, (code) =>
        process.exit(code)
    );
    const t0 = Date.now();
    try {
        const tb = Date.now();
        buildProduction(outDir);
        log(`build: ${secs(Date.now() - tb)}`);
        const sizes = cardDataSizes(outDir);
        const handWritten = handWrittenSetCodes(
            fs.readFileSync(
                path.join(ROOT, "data", "catalogue", "definition-index.json"),
                "utf8"
            )
        );
        const ts = Date.now();
        const port = await freePort();
        const baseUrl = `http://127.0.0.1:${port}`;
        preview = servePreview(outDir, port);
        await waitForServer(baseUrl, 60_000);
        const { chromium } = await import("playwright");
        browser = await chromium.launch({ headless: true });
        log(`serve + browser: ${secs(Date.now() - ts)}`);

        const reports: GameDownloadReport[] = [];
        for (const kind of ["solo", "bot"] as const) {
            const account = newLaneAccount();
            registered.push(account);
            const token = await passwordSignUp(convexUrl)(account).catch(
                (err: unknown) => {
                    throw new FatalError(
                        `sign-up failed for ${account.email} — ${(err as Error).message}`
                    );
                }
            );
            if (!token) throw new FatalError("sign-up issued no token");
            reports.push(
                await playGame({
                    browser,
                    baseUrl,
                    convexUrl,
                    kind,
                    account,
                    token,
                    distDir: outDir,
                    handWritten,
                    sizes,
                })
            );
        }

        const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
        log(
            `whole catalogue: ${kb(catalogueGzipBytes(sizes))} gzip of card data`
        );
        for (const r of reports) {
            log(
                `${r.game}: ${kb(r.fetchedGzipBytes)} gzip of card data fetched, ` +
                    `Manifest budget ${kb(r.budgetGzipBytes)} — ${r.failures.length === 0 ? "OK" : "OVER"}`
            );
        }
        log(`total: ${secs(Date.now() - t0)}`);
        const failures = reports.flatMap((r) =>
            r.failures.map((f) => `${r.game}: ${f}`)
        );
        if (failures.length > 0) {
            console.error("\n[smoke:browser] failed:\n");
            for (const f of failures) console.error(`  - ${f}`);
            return 1;
        }
        return 0;
    } catch (err) {
        log(`total: ${secs(Date.now() - t0)}`);
        throw err;
    } finally {
        await browser?.close().catch(() => {});
        cleanup();
        uninstallSignals();
    }
}

main().then(
    (code) => process.exit(code),
    (err: unknown) => {
        const red = err instanceof TreeFailure;
        console.error(
            `[smoke:browser] ${red ? "RED" : "INFRA"}: ${(err as Error).message}`
        );
        process.exit(
            red
                ? 1
                : err instanceof DeploymentDownError
                  ? DEPLOYMENT_DOWN_EXIT
                  : 2
        );
    }
);
