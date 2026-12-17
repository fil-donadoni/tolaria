/**
 * The surfaces `bun run check:ui` walks, and the click sequences that reach
 * them (issue #2580). Every entry is walked and held to the Floors at every
 * viewport (`floors.ts`, ADR 0132) unless `UNWALKED_SURFACES` declares it with
 * an issue; a walk that reaches nothing reds the lane instead of quietly
 * measuring nothing.
 *
 * The walks are the executable copy of `docs/guides/ui-runbooks.md`. When one
 * of them drifts, update BOTH — the runbook is what a human follows when the
 * lane says a surface is unreachable and they have to see why.
 *
 * THE RULE FOR A WALK: reaching the screen is best-effort, but a failure to
 * reach it is never swallowed. Throw `Unreachable` with a reason a human can
 * act on ("no event with a pool"), and the lane reports the surface UNWALKED
 * and exits non-zero. Never fall back to a different screen and probe that.
 *
 * NON-DESTRUCTIVE BY CONSTRUCTION: the lane never concedes a match it did not
 * create and never loads a debug scenario into a game it did not create. A
 * pre-existing game is resumed read-only, and the surfaces that would clobber
 * it report UNWALKED. That is why an active game makes the lane red rather
 * than making it lie.
 */
import type { Page } from "playwright";
// Type-only: `lane-account.ts` builds the run's labels from the leaf module the
// SEEDING mutation reads them from, so renaming a label cannot leave the lane
// addressing a row that no longer exists (issue #2822 review), and the walks
// receive them on `WalkContext` because they are per RUN now (issue #3626).
import {
    LANE_DECK_NAME,
    LANE_JOIN_TABLE_NAME,
    type FixtureLabels,
} from "./lane-account.ts";
// The one wait before a measurement (issue #3644): no fixed sleep remains in
// this module, and `ui-gate-settle.test.ts` reds if a sleep comes back.
import { waitForSettledScreen } from "./settle.ts";
import { chargeSub, presence, walkLedgerOf } from "./phase-timing.ts";
import type { NamedAssertion } from "./assertions.ts";
import {
    CENSUS_PATH,
    censusPageReuse,
    specimenLayerSelector,
} from "./census-page.ts";
import {
    UI_SEAM_DECK_NAME_PARAM,
    UI_SEAM_FIXTURE_PARAM,
    UI_SEAM_LIMITED_DECK_PATH,
    UI_SEAM_LIMITED_SCREEN_PATH,
    UI_SEAM_NO_SOLO_GAME_IN_PLAY,
    UI_SEAM_SCREEN_PARAM,
    UI_SEAM_SIDEBOARDING_PATH,
    type UiSeamLimitedScreen,
    uiSeamUrl,
} from "../../convex/lib/uiSeamNamespace";
import {
    inAppNavigateSource,
    parsePositionRecord,
    POSITION_SETTLED_SOURCE,
    READ_POSITION_RECORD_SOURCE,
    SEAM_LIMITED_DECK_ERROR,
    SEAM_LIMITED_SCREEN_ERROR,
    SEAM_POSITION_ERROR,
    SEAM_SIDEBOARDING_ERROR,
    seamPositionPath,
    type LoadedPosition,
} from "./seam-position.ts";

/** Thrown by a walk that could not reach its screen. Reason is user-facing. */
export class Unreachable extends Error {
    constructor(reason: string) {
        super(reason);
        this.name = "Unreachable";
    }
}

export interface WalkContext {
    baseUrl: string;
    /** The debug-scenario label the stress board surface loads. */
    stressScenarioLabel: string;
    /** This run's Limited fixture labels (`ui-gate/<runId>/…`, issue #3626):
     *  seeded at bootstrap for the run's own account, so a concurrent run's
     *  seeding can never drop them and its rows never reach this run's list. */
    fixtureLabels: FixtureLabels;
    /** The debug-scenario label the `game-manage-yields` surface loads
     *  (`yields-scenario.json`, issue #3629). */
    yieldsScenarioLabel: string;
    /** The debug-scenario label the `game-board` surface loads
     *  (`board-scenario.json`, issue #3695) — the ORDINARY mid-game board, as
     *  opposed to `stressScenarioLabel`'s 55-card extreme. Two rows, two
     *  positions: the screen a player sees most of a game, and the worst one
     *  the layout has to survive. */
    boardScenarioLabel: string;
    /** The debug-scenario label the `game-combat` surface loads
     *  (`combat-scenario.json`, issue #3708) — the BLOCK WINDOW: a confirmed
     *  attack (CR 508.1) with the block declaration owed to the human seat
     *  (CR 509.1). The one declared position whose `activePlayer` is `"opp"`,
     *  because the block is owed to the DEFENDING player and an attack by the
     *  human seat would put the opponent's half of combat on screen. */
    combatScenarioLabel: string;
    /** The debug-scenario label the `game-choice-prompt` surface loads
     *  (`choice-scenario.json`, issue #3708) — a spell on the stack with ONE
     *  pass already banked (CR 117.4), so the walk's single pass resolves it
     *  into a mid-resolution card choice (CR 608.2) over the board. */
    choiceScenarioLabel: string;
    /** The debug-scenario label the `game-source-choice` surface loads
     *  (`source-choice-scenario.json`, issue #3731) — a Circle of
     *  Protection activation over an opposing spell, ONE pass banked, so the
     *  walk's single pass raises a `pick-source` choice whose candidates
     *  include that spell ON THE STACK (CR 609.7a). */
    sourceChoiceScenarioLabel: string;
    /** The debug-scenario label the `game-stack-targets` surface loads
     *  (`stack-targets-scenario.json`, issue #9326) — six stack objects
     *  whose rows list graveyard-card, player and spell targets in their
     *  Targets blocks. */
    stackTargetsScenarioLabel: string;
    /** The `userDecks` id of the deck this lane's account OWNS
     *  (`LANE_DECK_NAME`, seeded at bootstrap — issue #4421). The three delete
     *  confirms open over it; `undefined` only if the bootstrap never ran. */
    laneDeckId?: string;
    /** The `games` id of the run's unlisted join table (issue #4670), hosted
     *  by the run's HOST account — never this lane's, so `/join/<id>` is
     *  joinable here. `undefined` only if the bootstrap never ran. */
    joinTableId?: string;
    /** Set once the lane has created the active game itself. */
    createdGame: boolean;
    /** The last declared position this lane loaded through the seam deep
     *  link (issue #9272): the repeat guard that lets the next row on the
     *  same position skip rebuilding it. The server checks the guard against
     *  the live game, so a stale one costs a reload, never a wrong board. */
    loadedPosition?: LoadedPosition;
    /** Issue #2671 review H2. The `deck-builder` walk's fixture import trips
     *  `useDeckWorkspace`'s autosave, so a real `userDecks` row exists by the
     *  time `walk()` returns. `walk()` records the auto-assigned name here;
     *  `cleanup()` reads it (on the SAME page, right after the probe has
     *  measured this exact state) to delete that one row by name from the
     *  lobby's My Decks list, then clears the field. `undefined` means
     *  nothing to clean up. */
    lastCreatedDeckName?: string;
    log(message: string): void;
}

export interface Surface {
    id: string;
    /**
     * The route module(s) this surface's walk renders, repo-relative (issue
     * #3627). The census (`scripts/lib/ui-census.ts`) and
     * `ui-gate-surface-entries.test.ts` read it.
     *
     * EVERY route the walk passes through, not only the one it measures: the
     * game surfaces start their match from the lobby and the draft surfaces
     * open their event from `/limited`, so a change that breaks that path
     * breaks the surface too, and must select it. The entry is the ROUTE's
     * module even when the walk measures an overlay opened from it, and a
     * nested route lists its layout route (the admin pages render inside
     * `admin-layout.route.tsx`). Each must be a
     * `src/routes/**\/*.route.tsx` module that `src/router.tsx` imports —
     * `ui-gate-surface-entries.test.ts` reds otherwise, so a renamed route
     * cannot silently drop a surface out of every scope.
     *
     * The signed-out auth surfaces declare the route at `/`: the form itself
     * is `<AuthGate>`, which the router mounts around every route, so any
     * change to it is in the shell's closure and forces the full run anyway.
     */
    entries: readonly string[];
    label: string;
    /**
     * Walk this surface BEFORE the lane signs in, on the signed-out page.
     *
     * The auth screen is the one thing `<AuthGate>` makes unreachable to a
     * signed-in session, so it was invisible to this lane by construction —
     * the very screen every user meets first was the only one with no
     * measurement behind it. A `preAuth` surface is walked at the top of each
     * viewport's context; `ensureSignedIn` re-navigates to the app root
     * afterwards, so leaving the sign-in form mid-flow costs the rest of the
     * run nothing.
     */
    preAuth?: boolean;
    /**
     * The walk plays inside a game the lane creates (issue #3644). Before an
     * Infra Verdict is retried, the lane ends that game (`recreateLaneGame`)
     * so the retry deals a fresh one instead of resuming a board the machine
     * left half-answered.
     */
    needsGame?: boolean;
    /**
     * The walk puts PRINTED CARD FACES on screen (issue #8321, ADR 0168):
     * the surface is walked at the DPR 1 desktop viewport too, the one
     * viewport that can show the 1x resampling defect class. A surface
     * without the flag owes that viewport no cell. The flag is a claim the
     * probe can contradict — a flagged surface whose cell reports no printed
     * face (`rasterN0`, no `printed`) is read on the line, and an UNFLAGGED
     * surface whose measured cell reports printed faces reds the run, naming
     * the surface (`evaluateRun`, issue #9161): no surface opts out of the DPR 1
     * viewport by omission. A surface that cannot hold the DPR 1 cell is listed
     * in `UNWALKED_SURFACES` with its reason and an open issue, never left
     * unflagged. `ui-gate-viewports.test.ts` pins the surfaces it must cover.
     */
    cards?: boolean;
    /**
     * Plain CSS of the layer this surface IS, when it opens over a host page
     * that is another surface's (issue #11768): the raster probe counts and
     * measures only the printed faces inside it, so the `cards` claim above
     * is checked against the layer's own faces, never the host's. Set by the
     * `/admin/design-system` specimens, whose host page renders card tiles of
     * its own.
     */
    faceScope?: string;
    /**
     * Selectors whose boxes (and scroll offsets) must hold still, beside the
     * main region and any open dialog, before the surface is a Settled Screen
     * (`settle.ts`). The elements the surface exists to measure.
     */
    settleTargets?: readonly string[];
    /**
     * What this surface PROMISES about itself (ADR 0132 §3, issue #3649):
     * named controls and regions, each checked at every viewport once the
     * screen has settled, each printed as its own line of the Verdict Block.
     *
     * The Floors say what must never be true of the screen; these say what
     * must still be TRUE of it. A surface whose walk asserts only that a
     * `<main>` rendered measures whatever the route happened to paint — the
     * lobby could have lost every Mode Tile, its primary action and both deck
     * shelves and still walked green
     * (`docs/findings/2726-ui-gate-lobby-walk-asserts-almost-nothing.md`). The entry
     * points the surface's runbook names (`docs/guides/ui-runbooks.md`) are
     * its minimum.
     *
     * Locators are role+name or a `data-*` seam, never bare CSS, and every
     * surface declares at least one — both refused offline by
     * `scripts/__tests__/ui-gate-assertions.test.ts`. A surface with none
     * carries an `ASSERTION_DEBT` row naming the slice that gives it some.
     */
    asserts?: readonly NamedAssertion[];
    /**
     * The overlay component modules that are ON SCREEN when the probe measures
     * this surface (issue #3420) — repo-relative, the file that renders the
     * layer. This is the surface's coverage CLAIM, and the UI census
     * (`scripts/lib/ui-census.ts`) reads it as the only way a walked surface
     * covers a dialog.
     *
     * MEASURED, never merely reachable. The game route imports every board
     * dialog and the walks click THROUGH several of them (the pregame dialog
     * is dismissed before any measurement) — neither is coverage, and listing
     * one here would be a false green of exactly the kind the census exists to
     * remove. List a module only when the probe photographs it.
     *
     * NO PER-VIEWPORT GRANULARITY. A claim says the probe photographs this
     * module, not that it does so at all five viewports: `draft-pool-peek` is
     * viewport-SPLIT by design (issue #2861) and its rail exists on two of the
     * five. The census reads a claim as coverage either way — "measured
     * somewhere" and "measured everywhere" are one status here, and a surface
     * whose claim is partial says so in its own comment.
     *
     * A surface declared in `UNWALKED_SURFACES` covers nothing whatever it
     * claims here; `ui-census.test.ts` also reds on an entry naming a module
     * that is not a censused overlay, so a renamed dialog cannot leave a
     * surface claiming coverage of a file that no longer exists.
     */
    mounts?: readonly string[];
    /**
     * A SPECIMEN row (issue #4913): the walk opens ONE `mounts` module from
     * the page's `section` module — the file whose openers and fixture props
     * mount it — on a page whose other sections are on screen but are not
     * what this row measures. (The retired scoper selected such a row by the
     * closure of its mounts and section, never the whole route closure, which
     * walked 34 surfaces for one admin hook, PR #4911.) `ui-gate-surface-entries.test.ts` reds on a
     * section that is not in the entries' closure or that does not itself
     * import each mount: the model is "the section mounts it", and a row
     * that breaks it would be scoped as if it did.
     */
    specimen?: { readonly section: string };
    walk(page: Page, ctx: WalkContext): Promise<void>;
    /**
     * Runs AFTER the probe/axe/screenshot for this surface+viewport pass, on
     * the SAME page (issue #2671 review H2) — so it can undo state `walk()`
     * had to create for the probe to have something real to measure, without
     * touching what the probe already captured. A failure here is logged and
     * swallowed (`index.ts`'s `measure()`): cleanup is hygiene, not part of
     * the measurement this surface exists to take.
     */
    cleanup?(page: Page, ctx: WalkContext): Promise<void>;
}

const NAV_TIMEOUT = 20_000;
const STEP_TIMEOUT = 8_000;

/** The app shell, then a Settled Screen (`settle.ts`, issue #3644): the
 *  surface's ready marker up and a quiet window with nothing animating, nothing
 *  in flight to Convex and no measured box moving. Convex holds a websocket
 *  open, so `networkidle` never fires; this replaced a fixed 1.2s sleep, and it
 *  replaces every other sleep in this module too — a sleep measures early on a
 *  loaded machine and waits for nothing on a quiet one. A screen that never
 *  settles throws the `unsettled` Infra Verdict. */
async function settle(
    page: Page,
    targets: readonly string[] = []
): Promise<void> {
    await page.waitForLoadState("domcontentloaded");
    await page
        .locator("main, [data-app-shell], body > #root")
        .first()
        .waitFor({ timeout: NAV_TIMEOUT })
        .catch(() => {});
    await waitForSettledScreen(page, { targets });
}

/** Charged to the walk's `goto` sub-phase (issue #9268). */
async function goto(page: Page, ctx: WalkContext, path: string): Promise<void> {
    await chargeSub(walkLedgerOf(page), "goto", async () => {
        await page.goto(`${ctx.baseUrl}${path}`, {
            waitUntil: "domcontentloaded",
            timeout: NAV_TIMEOUT,
        });
        await settle(page);
    });
}

/** A miss — the element never appeared within `timeout` — is charged to the
 *  walk's `absentWait` sub-phase (issue #9268): that is where a conditional
 *  `clickIfVisible` on a prompt the screen is already past pays its timeout. */
async function visible(
    page: Page,
    selector: string,
    timeout = STEP_TIMEOUT
): Promise<boolean> {
    return presence(walkLedgerOf(page), async () => {
        try {
            await page
                .locator(selector)
                .first()
                .waitFor({ state: "visible", timeout });
            return true;
        } catch {
            return false;
        }
    });
}

/** Name whatever the browser hit-tests at a selector's own centre — the one
 *  fact that turns "could not be clicked" into something a reader can fix.
 *
 *  The page function is passed as SOURCE TEXT, not a closure: this file
 *  compiles under `tsconfig.scripts.json`, which carries no `lib.dom`, so a
 *  literal `document` in a callback here is a type error rather than a
 *  browser-side call (the same reason `probe.js` next door is plain JS). */
async function topmostAt(page: Page, selector: string): Promise<string> {
    try {
        const box = await page.locator(selector).first().boundingBox();
        if (!box) return "it has no layout box";
        const x = Math.round(box.x + box.width / 2);
        const y = Math.round(box.y + box.height / 2);
        const found = await page.evaluate<string>(`(() => {
            const el = document.elementFromPoint(${x}, ${y});
            if (!el) return "nothing hit-tests there";
            const cls = String(el.className || "").split(/\\s+/).filter(Boolean).slice(0, 4).join(".");
            return "hit target is <" + el.tagName.toLowerCase() + (cls ? " class=\\"" + cls + "\\"" : "") + ">";
        })()`);
        return found;
    } catch {
        return "hit target could not be read";
    }
}

async function clickIfVisible(
    page: Page,
    selector: string,
    timeout = STEP_TIMEOUT
): Promise<boolean> {
    if (!(await visible(page, selector, timeout))) return false;
    try {
        await page.locator(selector).first().click({ timeout: STEP_TIMEOUT });
    } catch (err) {
        // Playwright's own message is `click: Timeout 8000ms exceeded.` and
        // `index.ts` prints only its first line, so an un-narrated failure here
        // reaches the receipt as a bare timeout with no selector in it — a run
        // that says a click failed and not WHICH one (measured, issue #3492).
        // The element was visible a moment ago, so this is an actionability
        // failure, and the only fact that makes it fixable is WHAT is over it:
        // hit-test the target's own centre and name whatever answers.
        throw new Unreachable(
            `\`${selector}\` was visible but could not be clicked (${await topmostAt(page, selector)}): ${(err as Error).message.split("\n")[0]}`
        );
    }
    return true;
}

/** The board is on screen with no dialog over it: the state that proves a
 *  conditional prompt (coin toss, mulligan) is not coming. */
const BOARD_SETTLED = "text=/Pass|YOUR GO|Untap|Upkeep|Library/i";
const ANY_DIALOG = "[role=dialog]";

/** `clickIfVisible` for a CONDITIONAL prompt (issue #9269): races the prompt
 *  against the board being up with no dialog over it, and returns as soon as
 *  either settles — a game already past its pregame pays ~0 s instead of the
 *  whole `timeout`. A board that shows while a dialog is still mounted is not
 *  proof of absence (the mulligan dialog sits over the board), so that case
 *  falls back to waiting out the remaining `timeout` for the prompt. The race
 *  decides only whether to click, never whether the screen is measured. */
async function clickPromptIfPresent(
    page: Page,
    selector: string,
    timeout = STEP_TIMEOUT
): Promise<boolean> {
    const started = Date.now();
    const raced = await presence(walkLedgerOf(page), async () => {
        const winner = await Promise.race([
            page
                .locator(selector)
                .first()
                .waitFor({ state: "visible", timeout })
                .then(
                    () => "prompt" as const,
                    () => "timeout" as const
                ),
            page
                .locator(BOARD_SETTLED)
                .first()
                .waitFor({ state: "visible", timeout })
                .then(
                    () => "board" as const,
                    () => "timeout" as const
                ),
        ]);
        if (winner === "timeout") return false;
        return (
            winner === "prompt" || (await page.locator(ANY_DIALOG).count()) > 0
        );
    });
    if (!raced) return false;
    const left = Math.max(timeout - (Date.now() - started), 500);
    return clickIfVisible(page, selector, left);
}

/* Prompt buttons matched EXACTLY, never by substring. `:has-text()` is a
 * case-insensitive SUBSTRING match, so `button:has-text('Keep')` also matches
 * the phase bar's `Upkeep (UPKEEP)` stop — measured at 390x844x3 on issue
 * #3492, where the mulligan click landed on the phase-stops panel instead and
 * left a `[role=dialog]` standing that nothing in the walk could answer. Every
 * short prompt label here goes through `:text-is()` for that reason. */
export const MULLIGAN_KEEP = 'button:text-is("Keep")';
export const PREGAME_PLAY = '[role=dialog] button:text-is("Play")';
const BANNER_RESUME = 'button:text-is("Resume")';
const BANNER_LEAVE = 'button:text-is("Leave")';
const BANNER_CONCEDE = 'button:text-is("Concede Match")';
/** The confirm dialog's destructive plate. `:has-text()` here and `:text-is()`
 *  on the banner twin above, and the asymmetry is load-bearing: Playwright's
 *  `:text-is()` matches the SMALLEST element carrying the text, and this one is
 *  an `ActionButton`, which wraps its label in a `<span>` — so the span matches
 *  and the `button` never does. Measured: the banner press landed, the dialog
 *  opened, and the plate read `NOT PRESSED` on every viewport of a full run,
 *  leaving the lane's own game standing. Scoped to the dialog because the
 *  banner button behind it carries the same words; inside the dialog the only
 *  other control is `Cancel`. */
const CONFIRM_CONCEDE = '[role=dialog] button:has-text("Concede Match")';

/**
 * Open an event's page from `/limited`.
 *
 * The row's `View` is a BUTTON that navigates programmatically, not an
 * anchor — harvesting `a[href^='/limited/']` finds nothing and reports "no
 * event on this deployment" on a page that is showing one. Click the control
 * the runbook names.
 */
const EVENT_VIEW = "button:has-text('View'), a:has-text('View')";

/**
 * THE SEEDED FIXTURE (issue #2822). Every Limited/Draft walk below addresses
 * ONE labelled event, never "the first row of whatever this account can see".
 *
 * The disease this cures: `listOpenLimitedEvents` returns every open event on
 * the deployment to everyone, so both the ROW COUNT of `/limited` and WHICH
 * SEAT the Draft Room walks measured were functions of a month of hand-made
 * events rather than of the code under test — `budgets.json` ceilings rotted
 * with no `src/` change, twice, with byte-identical numbers
 * (`docs/findings/2671-limited-list-budgets-drifted.md`). Giving the lane its
 * own account would not have bounded the list; addressing a fixture does.
 *
 * The rows are seeded by `convex/limitedFixtures.ts` and are DEPLOYMENT-LOCAL
 * (nothing in git, same tradeoff as a `debugScenarios` label). A missing
 * fixture reports UNWALKED carrying `FIXTURE_SEED_HINT` — never a fallback
 * walk of some other event, which is precisely what used to make a PASS mean
 * less than it read.
 *
 * Since issue #3626 the lane seeds them itself, at bootstrap, for the run's
 * own account and under the run's own labels (`ctx.fixtureLabels`) — the
 * seeder owns the strings, this file only addresses them.
 */
const FIXTURE_SEED_HINT =
    "the lane seeds its fixtures at bootstrap (limitedFixtures:seedUiGateFixtures) — read that run's bootstrap output";

/** The list, narrowed to THIS RUN's fixture rows by the `?label=` prefix filter
 *  (`src/router.tsx`). This is what makes the two list surfaces' row count a
 *  function of the LANE (two seeded events) instead of the deployment — or of
 *  a concurrent run's fixtures. */
function fixtureListPath(ctx: WalkContext): string {
    return `/limited?label=${ctx.fixtureLabels.prefix}`;
}

/** The handle `limited-event-list-item.tsx` and the hub tiles render for a labelled event.
 *  `key={event._id}` is a React key, not an attribute — before this there was
 *  nothing in the DOM to select one specific event with. */
function fixtureRow(label: string): string {
    return `[data-limited-event-label="${label}"]`;
}

/**
 * Has at least one row matching `selector` rendered? WAITS for it rather than
 * counting once: under load the Limited list query answers seconds after the
 * navigation, and an immediate `count()` read a seeded fixture as absent —
 * measured on issue #3626's concurrent receipt at load ~60, where a run
 * reported its own freshly seeded fixture "not on this deployment".
 */
async function fixtureRowsRendered(
    page: Page,
    selector: string
): Promise<boolean> {
    // A miss is an `absentWait` (issue #9268), like `visible`'s.
    return presence(walkLedgerOf(page), () =>
        page
            .locator(selector)
            .first()
            .waitFor({ state: "attached", timeout: NAV_TIMEOUT })
            .then(
                () => true,
                () => false
            )
    );
}

/** A pack tile in the Draft Room. Two traps in one selector:
 *  - the card NAME is only in the aria-label (`limited-draft-pack-card.tsx`),
 *    never in the text content, so `:has-text('Draft pick')` matches nothing;
 *  - the tile is a `div role="button"` (it has to be — it is also the dnd-kit
 *    draggable), so the `button[...]` selector this used to be matched ZERO
 *    tiles on a live pack. That is why `budgets.json` recorded "renders no
 *    pack for this seat right now": the lane was looking for an element that
 *    does not exist (issue #2587). */
const DRAFT_PICK_TILE = "[role=button][aria-label^='Draft pick:']";

/** The phone-only snap surface and its two strip halves (issue #2588). Absent
 *  at desktop/tablet widths, where the room renders the STACKED arrangement
 *  instead — Booster band on top, Pool band beneath, each with its own
 *  scroller (issue #2820; there is no `"split"` layout value any more). */
const DRAFT_SNAP_SCROLLER = "[data-slot=draft-snap-scroller]";
const DRAFT_STRIP_DROP = "[data-slot=draft-strip-drop]";
const DRAFT_POOL = "[data-slot=draft-pool]";

/** The Pool's OWN scroll band in the stacked arrangement (issue #2820,
 *  `limited-draft-table.tsx` — `min-h-[17.5rem] flex-1 overflow-y-auto`).
 *
 *  Named explicitly, because the thing it replaced — "walk UP from
 *  `DRAFT_POOL` and scroll the first ancestor that overflows" — is precisely
 *  the shape issue #2822 exists to kill, one element up from the event list.
 *  An ancestor search does not say WHICH element it means, so when #2820
 *  changed the arrangement under it the search silently kept resolving: at
 *  every non-phone viewport it walked the whole chain to `<html>` and
 *  scrolled NOTHING (measured on the rebased tree: `draft-stacked-pool`
 *  508/508 at 1440x900x2, 287/287 at 820x1180x2, 441/441 at 1180x820x2 —
 *  `scrollHeight === clientHeight` at each, and every ancestor above it the
 *  same). Had ONE of those ancestors overflowed — `<main>` is one gesture
 *  from being a page scroller on this app, `docs/findings/2582-…` — it would
 *  have scrolled the PAGE and reported that as the pool at its far extent.
 *
 *  Its presence is now the walk's ASSERTION that the arrangement is still the
 *  one the walk was written for: absent, the surface goes UNWALKED and a
 *  human re-teaches it, rather than the lane quietly measuring elsewhere. The
 *  scrolling itself reaches past it into the pool's own scrollers — see
 *  `reachDraftPoolStop`. */
const DRAFT_STACKED_POOL = "[data-slot=draft-stacked-pool]";

/** A card tile inside the Pool/Sideboard pane, matched by the tooltip
 *  `DeckCardTile` always carries (`title="Move <name> to Sideboard…"` / `"Add <name> to Maindeck…"`,
 *  `limited-draft-pool.tsx`, issue #9993) — the same handle the component
 *  test suite drives (`getByHint(/^Move /)`). Scoped to `DRAFT_POOL`'s subtree so a
 *  desktop/tablet pane never accidentally matches a Booster tile instead
 *  (issue #2667, `draft-pool-peek`). */
const DRAFT_POOL_TILE = `${DRAFT_POOL} [data-card-tile]:is([aria-description^='Move '], [aria-description^='Add '])`;

/** The Peek Panel primitive both the Booster's own selection and the Pool's
 *  `DeckZonePeek` mount (`peek-panel.tsx`). Shared constant so `draft-pick`'s
 *  Booster panel and `draft-pool-peek`'s Pool panel assert the SAME mount
 *  point rather than two copies of the literal. */
const DRAFT_PEEK_PANEL = "[data-peek-panel]";

/** The one CTA that tells the POOL's `DeckZonePeek` apart from the BOOSTER's
 *  own `PeekPanel` — both render `[data-peek-panel]`, and the Booster's is
 *  already mounted by the time `draft-pool-peek` clicks anything
 *  (`pinDraftSelection`). `Move to…` is appended by `deck-zone-peek.tsx`
 *  alone, from its column-pin sheet. `EditingActionButton` publishes each
 *  CTA's label as `data-editing-action` (`editing-action-button.tsx`), which
 *  is the same handle the component suites drive. */
const DRAFT_POOL_PEEK_CTA = `${DRAFT_PEEK_PANEL} [data-editing-action="Move to…"]`;

/** The Draft Room's card context menu (issue #2861), replacing the Pool's
 *  `DeckZonePeek` off a phone (tablet/desktop, `useViewportMode`'s single
 *  "desktop" bucket). One `role=menu` per surface — Booster, Pool, Sideboard
 *  — distinguished the same way `DRAFT_POOL_PEEK_CTA` told the Pool's old
 *  Peek Panel apart from the Booster's: only the Pool's own menu ever offers
 *  "Move to…" (`limited-draft-table.tsx`'s `desktopPoolMenuActionsFor`). */
const DRAFT_POOL_MENU_MOVE_ITEM =
    '[role=menu] [role=menuitem]:has-text("Move to…")';

/**
 * Pins the Draft Room's Selected Card state (issue #2677). `seat.selectedPickId`
 * is SERVER state (`selectDraftPick`, ADR 0060) that survives across gate runs
 * on the SAME deployment — it is not reset by loading the room, and there is
 * no UI affordance to clear it (`setPeekClosedFor`, the Peek Panel's own
 * close button, only hides the panel locally; the mutation's `pickId: null`
 * clear path is never called from the client). That made the two Draft Room
 * surfaces' readings depend on whatever a PRIOR session left selected on this
 * seat rather than on anything this run controls — three runs on one pass
 * produced three different occlusion counts.
 *
 * Of the two states, only "has a Selected Card" is reachable
 * DETERMINISTICALLY: a single click on whichever tile the pack shows on top
 * OVERWRITES any prior selection with that tile's own `pickId`
 * (`selectDraftPick`'s handler always overwrites, never toggles) — idempotent
 * regardless of what the deployment already held. "No Selected Card" has no
 * such reachable action from this walk, so it is the state left unpinned.
 *
 * Waits for the tile's OWN aria-label to grow the "(selected)" suffix
 * (`limited-draft-pack-card.tsx`) rather than for the Peek Panel to mount,
 * because the panel does NOT mount on a phone at all (issue #2588 inlines its
 * CTA row into the snap strip there) — the aria-label flip is the one
 * completion signal common to every viewport this lane walks.
 */
async function pinDraftSelection(page: Page): Promise<void> {
    await page
        .locator(DRAFT_PICK_TILE)
        .first()
        .click({ timeout: STEP_TIMEOUT });
    const selected = await visible(
        page,
        "[role=button][aria-label*='(selected)']",
        STEP_TIMEOUT
    );
    if (!selected) {
        throw new Unreachable(
            'clicked a Draft Room pack tile to pin the Selected Card seat state, but no tile\'s aria-label ever gained "(selected)" — the selectDraftPick round-trip did not land'
        );
    }
    // Issue #2861: on the desktop/tablet regime that same click ALSO opens
    // the Booster's pack menu (`onOpenMenu`, no delay) — a TRANSIENT popup a
    // real player dismisses before moving on, never the room's settled state.
    // Left open, it sits at the click point rather than docked to a screen
    // edge (unlike the retired Peek Panel), occluding whatever pack tiles
    // happen to fall under it and skewing every walk that shares this helper
    // (`draft-pick`, `draft-pool-stop`, `draft-pool-peek`). Escape is a no-op
    // on a phone, where this same click never opens one.
    if (await visible(page, "[role=menu]", 500)) {
        await page.keyboard.press("Escape");
    }
}

/**
 * Land on `/limited/<id>/draft` with a live pack for this seat, with the
 * Selected Card seat state pinned (`pinDraftSelection`, issue #2677).
 *
 * The pick screen is its own immersive route (issue #2587); the seam's
 * Limited screen link lands on it in one navigation. Shared by every draft
 * surface, so the rows can never drift apart about what "the room" means OR
 * what seat state they measure in. `label` picks the fixture: the mid-draft
 * one by default, the final-pick one for `draft-final-pick`.
 */
async function reachDraftRoom(
    page: Page,
    ctx: WalkContext,
    label: string = ctx.fixtureLabels.draft
): Promise<void> {
    // One navigation through the seam (issue #9560): the Draft Room addressed
    // by the fixture's label. The event-list path to it (View, the redirect,
    // "Enter the Draft Room") stays walked by `limited-antechamber` and the
    // list rows — a deep link proves the screen, never the path to it.
    await openFixtureScreenThroughSeam(page, ctx, label, "draft");
    if (!page.url().endsWith("/draft")) {
        throw new Unreachable(
            `the "${label}" fixture did not land in the Draft Room — the page is at ${page.url()}`
        );
    }
    // The room renders for a Sealed seat too (reveal mode), so reaching the
    // URL is not enough: the surface these rows budget is the PICK screen, and
    // its tiles are the proof.
    if (!(await visible(page, DRAFT_PICK_TILE, 4000))) {
        throw new Unreachable(
            `the "${label}" fixture's Draft Room rendered no pack tile for this seat. ${FIXTURE_SEED_HINT}`
        );
    }
    await pinDraftSelection(page);
}

/**
 * Reach the Draft Room's POOL stop — the SECOND state of `/draft`, and the
 * biggest new surface issue #2588 shipped. The `draft-pick` walk returns as
 * soon as a pack tile is visible, so it always measures the PACK stop; the
 * pool pane went in with no browser measurement at all (review finding 1 on
 * PR #2652), which is exactly the #2511 shape: in portrait `LimitedDraftPool`
 * runs `arrange="column"`, so two `DeckZoneSurface`s share ~70% of a 390x844
 * screen, and a collapsed MV row passes every happy-dom test there is.
 *
 * Off a phone there is no snap surface (`useViewportMode` calls both tablets
 * "desktop"), so the equivalent state is every scroller the pool owns driven
 * to its end — still the pool at its far extent, still a state `draft-pick`
 * never probes. Which element that IS changed with issue #2820: see the
 * scroll block below, and `DRAFT_STACKED_POOL`.
 *
 * Extracted (issue #2667 review) so `draft-pool-peek` can reach the SAME pool
 * stop and then go one gesture further (select a tile, mount the Peek Panel)
 * instead of duplicating this reach logic.
 */
async function reachDraftPoolStop(page: Page, ctx: WalkContext): Promise<void> {
    await reachDraftRoom(page, ctx);
    await assertTwoSnapStops(page);

    if (await visible(page, DRAFT_SNAP_SCROLLER, 2000)) {
        if (
            !(await clickIfVisible(
                page,
                `${DRAFT_STRIP_DROP}[data-zone=maindeck]`,
                4000
            ))
        ) {
            throw new Unreachable(
                "the phone Draft Room rendered a snap scroller but no pool strip drop target to swipe with"
            );
        }
        await settle(page, [DRAFT_SNAP_SCROLLER]);
        const stop = await page
            .locator(DRAFT_SNAP_SCROLLER)
            .first()
            .getAttribute("data-stop");
        if (stop !== "pool") {
            throw new Unreachable(
                `tapping the pool strip left the Draft Room at data-stop="${stop ?? "null"}" instead of "pool"`
            );
        }
        // Reaching the stop is NOT reaching the pool. `pool.length === 0`
        // makes `LimitedDraftPool` return an `EmptyState` with no
        // `[data-slot=draft-pool]` at all, and neither `probe.js` (no
        // card-count floor) nor `floors.ts` (no minimum-n rule) can
        // tell an empty pane from a healthy one: a Pick #1 seat would
        // score `zero0 occ0 stranded0 starved0` and pass GREEN, making
        // the one measurement that discharges the pool pane's layout
        // claims silently vacuous. Same guard the stacked branch below
        // runs — the fixture, not the stop, is what must be asserted.
        if (!(await visible(page, DRAFT_POOL, 4000))) {
            throw new Unreachable(
                'the phone Draft Room reached the pool stop but rendered no pool pane — this surface needs a seat with a NON-EMPTY pool (make a few picks in the room first: select a tile, then [data-editing-action="Pick"])'
            );
        }
        return;
    }

    if (!(await visible(page, DRAFT_POOL, 4000))) {
        throw new Unreachable(
            "the Draft Room rendered no pool pane — this seat's pool toggle may be off, or the pool is empty (this surface needs a NON-EMPTY pool: make a few picks first)"
        );
    }
    if (!(await visible(page, DRAFT_STACKED_POOL, 4000))) {
        throw new Unreachable(
            `the Draft Room rendered a pool pane but no "${DRAFT_STACKED_POOL}" band to scroll it in — the non-phone arrangement changed (issue #2820 restored the stacked one) and this walk has to be re-taught which element IS the pool's scroller. Refusing to guess: scrolling whatever ancestor happens to overflow is how a walk starts measuring the page instead of the pool`
        );
    }
    // Drive EVERY scroller the pool owns to its end, ON ITS OWN AXIS, and
    // count how many actually had somewhere to go.
    //
    // Both halves of that are load-bearing, and each replaces a wrong
    // assumption the split-era walk carried:
    //
    //   - The BAND is not where the pool's overflow lives. Measured on the
    //     rebased tree, `draft-stacked-pool` is 508/508, 287/287 and 441/441
    //     (`scrollHeight`/`clientHeight`) at the three non-phone viewports —
    //     it never overflows, because its `flex-1` gives it whatever the
    //     Booster band leaves and its `min-h-[17.5rem]` floor keeps that
    //     honest. Scrolling only the band is a guaranteed no-op.
    //   - The overflow lives INSIDE `[data-slot=draft-pool]`, in
    //     `DeckZoneSurface`'s own card scroller (`deck-zone-surface.tsx:674`,
    //     `flex overflow-auto md:snap-none` — `snap-x` in the columns
    //     branch, so its far extent is the LAST Mana-Value column). At
    //     820x1180x2 that box is 201px around a 358px column and 12 of the
    //     24 pool tiles sit outside their port. A walk that leaves them there
    //     has not reached "the pool at its far extent"; it has re-measured
    //     `draft-pick`'s DOM under a second surface id, which is coverage
    //     that reads as two rows and proves one.
    //
    // ONE AXIS PER SCROLLER, the one it actually scrolls on. `overflow-auto`
    // is both axes, and pinning both ends at once is not "the far extent" —
    // it is off the end of the content: driving the columns scroller's
    // scrollTop to a 358px column's bottom inside a 201px port lifts every
    // card clear of the port, and the row measures `cardsOcc 0 reach24`, a
    // pool pane with no pool visible in it. Horizontal wins where it exists
    // because that is the axis this pane READS on (`snap-x snap-mandatory`,
    // left-to-right by Mana Value); the vertical overflow beside it is the
    // starved-container debt the `starved` metric already reports, not a
    // reading direction.
    //
    // `moved` is what makes the difference reportable rather than assumed: 0
    // means every scroller already fit, so this row IS `draft-pick`'s DOM at
    // that viewport and its readings mean what they say.
    const stop = (await page.evaluate(`(() => {
        const roots = [document.querySelector("${DRAFT_STACKED_POOL}")];
        const pool = document.querySelector("${DRAFT_POOL}");
        if (pool) roots.push(pool, ...pool.querySelectorAll("*"));
        let scrollers = 0;
        let moved = 0;
        for (const el of roots) {
            if (!el) continue;
            const cs = getComputedStyle(el);
            if (!/auto|scroll/.test(cs.overflowY + cs.overflowX)) continue;
            const dy = el.scrollHeight - el.clientHeight;
            const dx = el.scrollWidth - el.clientWidth;
            if (dy <= 2 && dx <= 2) continue;
            scrollers++;
            if (dx > 2) el.scrollLeft = el.scrollWidth;
            else el.scrollTop = el.scrollHeight;
            if (el.scrollTop > 2 || el.scrollLeft > 2) moved++;
        }
        return { scrollers: scrollers, moved: moved };
    })()`)) as { scrollers: number; moved: number };
    if (stop.scrollers > 0 && stop.moved === 0) {
        throw new Unreachable(
            `the Draft Room's pool has ${stop.scrollers} overflowing scroller(s) and not one of them would move — this surface measures the pool AT its far extent, and it is not there`
        );
    }
    await settle(page, [DRAFT_SNAP_SCROLLER, DRAFT_POOL]);
}

/**
 * Land on the `ui-gate/<runId>/open` fixture's antechamber
 * (`/limited/<id>`). Extracted (issue #4422) so the two overlays opened from
 * it — the Table Ring and the Leave Event confirm — reach the SAME page
 * `limited-antechamber` measures.
 */
async function reachFixtureAntechamber(
    page: Page,
    ctx: WalkContext
): Promise<void> {
    // The `ui-gate/open` fixture, specifically (issue #2822): seating
    // still open is the one event state whose detail page neither
    // redirects into the Draft Room (`useDraftRoomRedirect` needs a
    // pending pick) nor auto-opens the deck builder
    // (`useAutoOpenLimitedBuilder` needs a final pool). Both of those
    // are ONE-SHOT PER TAB, so a fixture that tripped either would
    // measure the antechamber at some viewports and a different screen
    // at others.
    if (
        (await openFixtureEvent(page, ctx, ctx.fixtureLabels.open)) !== "event"
    ) {
        throw new Unreachable(
            `the "${ctx.fixtureLabels.open}" fixture did not land on its antechamber — it should still be OPEN (no pool, no pending pick). ${FIXTURE_SEED_HINT}`
        );
    }
    if (!(await visible(page, "main, [role=main]", 10_000))) {
        throw new Unreachable(
            "the Limited event antechamber rendered no main region"
        );
    }
}

/** The antechamber's openers for the Limited overlays
 *  (issue #4422), by each button's own visible text. `Leave Event` (the
 *  dialog's confirm) is an `ActionButton`, which wraps its label in a `<span>` — and `:text-is`
 *  matches the SMALLEST element carrying the text, i.e. that span, never
 *  the button (measured: UNWALKED at all five viewports while
 *  `limited-antechamber` promised the same button PASS). `:has-text` is
 *  the form that reaches through the wrapper; no other button on the
 *  antechamber contains the phrase. */
const LIMITED_VIEW_TABLE = 'button:text-is("View Table")';
const LIMITED_LEAVE_EVENT = 'button:has-text("Leave Event")';

/** `ActionSheet`'s own queryable handle (`ui/action-sheet.tsx`, issue #2584):
 *  it portals to `document.body`, so this is the only seam that names it. */
const ACTION_SHEET = "[data-action-sheet]";

/**
 * `draft-pool-stop` plus the one gesture that selects a Pool tile, leaving
 * whichever layer that selection opens in this viewport regime: the Pool's
 * `DeckZonePeek` on a phone (`"peek"`), the desktop Pool card menu off one
 * (`"menu"`, issue #2861). Extracted (issue #4422) so `draft-pool-move-sheet`
 * can go one gesture further — `Move to…` — from the SAME selected state
 * `draft-pool-peek` measures, instead of duplicating this reach logic.
 */
async function selectDraftPoolTile(
    page: Page,
    ctx: WalkContext
): Promise<"peek" | "menu"> {
    // Review finding (PR #2797 round 1, MEDIUM, issue #2667): no walk
    // ever opened the Pool's own `DeckZonePeek` — `draft-pick`
    // measures the pack stop, `draft-pool-stop` measures the pool
    // PANE but never TAPS a tile in it, so `poolSelection` stayed
    // `null` and the fixed panel stayed unmounted through all 60 prior
    // rows, including the two phone viewports issue #2667's own AC
    // names (390x844x3 / 844x390x3) — exactly the state
    // `draft-selection-actions.tsx` records was MEASURED to occlude
    // in portrait before this feature deleted that budget row. This
    // surface is `draft-pool-stop` plus the one gesture that was
    // missing: select a Pool tile and measure with the panel open.
    await reachDraftPoolStop(page, ctx);
    // The LAST tile, not the first (issue #2822). The pool renders as
    // OVERLAID column piles (ADR 0075), so on a full pool the first
    // tile of a pile is covered by the ones stacked on top of it and
    // Playwright's actionability check waits out its whole timeout on
    // it — measured, as a walk-threw UNWALKED at 1440x900x2, the
    // moment the fixture gave this seat a realistic 24-card pool. The
    // last tile is the top of its own pile at every viewport.
    const poolTile = page.locator(DRAFT_POOL_TILE).last();
    if ((await page.locator(DRAFT_POOL_TILE).count()) === 0) {
        throw new Unreachable(
            "reached the Draft Room's pool stop but found no Pool card tile to select — this surface needs the same NON-EMPTY pool `draft-pool-stop` does"
        );
    }
    await poolTile.scrollIntoViewIfNeeded({ timeout: STEP_TIMEOUT });
    await poolTile.click({ timeout: STEP_TIMEOUT });

    // Issue #2861 retires the Pool's `DeckZonePeek` off a phone: the
    // desktop/tablet regime (`useViewportMode`'s single "desktop"
    // bucket — no snap scroller mounted) now opens a card context
    // menu instead, on a short delay (the double-click window). The
    // phone regimes are UNCHANGED — same `DeckZonePeek` mount this
    // walk always asserted.
    if (await visible(page, DRAFT_SNAP_SCROLLER, 500)) {
        if (!(await visible(page, DRAFT_PEEK_PANEL, STEP_TIMEOUT))) {
            throw new Unreachable(
                "selected a Pool card tile but the Pool's Peek Panel (`[data-peek-panel]`) never mounted"
            );
        }
        // `[data-peek-panel]` alone cannot discharge this surface's
        // claim. `reachDraftRoom` has ALREADY pinned a Booster
        // selection (`pinDraftSelection`, issue #2677), and the
        // Booster's own `PeekPanel` uses the SAME attribute — so a
        // pool click that did nothing at all would leave the
        // Booster's panel standing and the assertion above green,
        // which is the "the test never reaches the code" shape. The
        // two panels' CTA rows are what differ: only the Pool's
        // `DeckZonePeek` appends `Move to…` (its column-pin sheet,
        // `deck-zone-peek.tsx`), and the Booster's never offers it.
        if (!(await visible(page, DRAFT_POOL_PEEK_CTA, STEP_TIMEOUT))) {
            throw new Unreachable(
                `a Peek Panel is mounted but it is not the POOL's — no ${DRAFT_POOL_PEEK_CTA} in it, which means the pool tile's click did not take and this row would have measured \`draft-pick\`'s Booster panel under a different surface id`
            );
        }
        return "peek";
    }

    // The menu opens on a delay so a double click can still cancel it
    // (`openDesktopPoolMenu`) — `visible()`'s own polling absorbs
    // that, no extra wait needed.
    if (!(await visible(page, DRAFT_POOL_MENU_MOVE_ITEM, STEP_TIMEOUT))) {
        throw new Unreachable(
            `selected a Pool card tile but no menu offering ${DRAFT_POOL_MENU_MOVE_ITEM} ever mounted — either the menu never opened, or it opened for a different surface (the Booster's own menu never offers "Move to…")`
        );
    }
    // The retired Peek Panel must never come back for this regime —
    // the whole point of issue #2861 is that no rail mounts here any
    // more, for any selection.
    if (await visible(page, DRAFT_PEEK_PANEL, 500)) {
        throw new Unreachable(
            "the desktop Pool menu opened, but a `[data-peek-panel]` ALSO mounted — issue #2861 retires that rail entirely on this regime"
        );
    }
    return "menu";
}

/**
 * Issue #5401: the Selected Card ring and the card image it outlines share one
 * box and one corner. The ring is an overlay sibling of the image's clipping
 * slot, each carrying its own percentage radius, so a tile whose box drifted
 * from the image's — or a radius resolved against a different box — would
 * show a ring rounder (or squarer) than the card. happy-dom has no layout, so
 * this is measured here, at every viewport the lane walks.
 */
async function assertPackRingMatchesImage(page: Page): Promise<void> {
    const m = (await page.evaluate(`(() => {
        const ring = document.querySelector("[data-testid=selection-ring]");
        if (!ring) return null;
        const tile = ring.closest("[data-draft-pick-tile]");
        const img = tile && tile.querySelector("img[data-card-face=printed]");
        if (!img) return null;
        const slot = img.parentElement;
        const box = (e) => {
            const r = e.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height };
        };
        const corner = (e, pseudo) => {
            const cs = getComputedStyle(e, pseudo);
            const r = box(e);
            const parts = cs.borderTopLeftRadius.split(" ");
            const px = (v, of) => v.endsWith("%") ? parseFloat(v) / 100 * of : parseFloat(v);
            return { rx: px(parts[0], r.w), ry: px(parts[1] || parts[0], r.h) };
        };
        return {
            img: box(img), ring: box(ring), slot: box(slot),
            slotCorner: corner(slot), ringCorner: corner(ring),
            ringAfterCorner: corner(ring, "::after"),
        };
    })()`)) as {
        img: { x: number; y: number; w: number; h: number };
        ring: { x: number; y: number; w: number; h: number };
        slot: { x: number; y: number; w: number; h: number };
        slotCorner: { rx: number; ry: number };
        ringCorner: { rx: number; ry: number };
        ringAfterCorner: { rx: number; ry: number };
    } | null;
    if (m === null) return;
    const drift = (a: number, b: number) => Math.abs(a - b) > 1;
    const boxDrift =
        drift(m.ring.x, m.img.x) ||
        drift(m.ring.y, m.img.y) ||
        drift(m.ring.w, m.img.w) ||
        drift(m.ring.h, m.img.h);
    const cornerDrift = [m.ringCorner, m.ringAfterCorner].some(
        (c) => drift(c.rx, m.slotCorner.rx) || drift(c.ry, m.slotCorner.ry)
    );
    if (boxDrift || cornerDrift) {
        throw new Unreachable(
            `the Draft Room's Selected Card ring does not coincide with the card image it outlines — ring box ${JSON.stringify(m.ring)} vs image ${JSON.stringify(m.img)}; ring corner ${JSON.stringify(m.ringCorner)} / ::after ${JSON.stringify(m.ringAfterCorner)} vs image slot ${JSON.stringify(m.slotCorner)} (issue #5401)`
        );
    }
}

/**
 * Issue #2588 AC 1/2: on a phone the room is ONE scroller with
 * `scroll-snap-type: y mandatory` holding two 85% panes, so exactly two
 * offsets rest — `0` and the scroller's own maximum. Nothing in between is a
 * resting position, which is what makes each strip a stable tab rather than a
 * band that drifts half off screen.
 *
 * `draftSnapStops.test.ts` proves the arithmetic that produces the
 * percentages, but it runs on happy-dom, which has no scroller and no
 * snapping — so it cannot prove the RESTING BEHAVIOUR, and until this helper
 * existed nothing did (review finding 1 on PR #2652). Sample offsets across
 * the range, let each settle, collect the distinct values it comes to rest at.
 *
 * A no-op off a phone: the stacked arrangement has no snap scroller.
 */
async function assertTwoSnapStops(page: Page): Promise<void> {
    if (!(await visible(page, DRAFT_SNAP_SCROLLER, 2000))) return;
    // Passed as a STRING, like `runProbe`'s call in `index.ts`: this file is
    // compiled by `tsconfig.node.json`, which carries no `dom` lib, so an
    // inline browser closure would not type-check.
    const result = (await page.evaluate(`(async () => {
        const s = document.querySelector("${DRAFT_SNAP_SCROLLER}");
        if (!s) return null;
        // The AXIS is the one thing the orientation changes (see
        // \`useDraftSnapStops\`): portrait swipes down, landscape sideways.
        // Reading scrollTop on the landscape scroller measures a range of 0
        // and reports the panes "did not lay out" on a screen that is fine.
        const x = s.getAttribute("data-orientation") === "landscape";
        const max = Math.round(
            x ? s.scrollWidth - s.clientWidth : s.scrollHeight - s.clientHeight
        );
        if (max < 8) return { axis: x ? "x" : "y", max: max, rested: [], note: "no scrollable range" };
        const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 120)));
        const to = (v) => s.scrollTo(x ? { left: v, behavior: "instant" } : { top: v, behavior: "instant" });
        const rested = [];
        for (let i = 0; i <= 10; i++) {
            to((max * i) / 10);
            await frame();
            const at = Math.round(x ? s.scrollLeft : s.scrollTop);
            const snapped = at <= 2 ? 0 : Math.abs(at - max) <= 2 ? max : at;
            if (rested.indexOf(snapped) === -1) rested.push(snapped);
        }
        to(0);
        await frame();
        return { axis: x ? "x" : "y", max: max, rested: rested, note: "" };
    })()`)) as {
        axis: string;
        max: number;
        rested: number[];
        note: string;
    } | null;

    if (result === null) return;
    if (result.note !== "") {
        throw new Unreachable(
            `the phone Draft Room's snap scroller has no scrollable range on its ${result.axis} axis (max ${result.max}px) — the two panes did not lay out`
        );
    }
    const unexpected = result.rested.filter((v) => v !== 0 && v !== result.max);
    if (unexpected.length > 0 || result.rested.length !== 2) {
        throw new Unreachable(
            `the phone Draft Room rests at ${result.rested.length} ${result.axis}-offsets [${result.rested.join(", ")}], not exactly the two AC 1 requires ([0, ${result.max}])`
        );
    }
}

/**
 * Land on the fixture-filtered `/limited` list and assert the fixture is
 * actually seeded on this deployment.
 *
 * Returns the number of fixture rows, which is a constant of
 * `convex/limitedFixtures.ts` — that is the whole point: the list surfaces
 * measure a row set the lane fixes.
 */
async function reachFixtureList(page: Page, ctx: WalkContext): Promise<number> {
    await goto(page, ctx, fixtureListPath(ctx));
    if (!(await visible(page, "main, [role=main]", 10_000))) {
        throw new Unreachable("/limited rendered no main region");
    }
    const rendered = await fixtureRowsRendered(
        page,
        "[data-limited-event-label]"
    );
    const rows = await page.locator("[data-limited-event-label]").count();
    if (!rendered) {
        throw new Unreachable(
            `no seeded Limited fixture on this deployment — ${FIXTURE_SEED_HINT}`
        );
    }
    return rows;
}

/**
 * Open the fixture event with this label, and report where it landed.
 *
 * Since issue #2587 the event page REDIRECTS a seated player into the Draft
 * Room (`/limited/<id>/draft`) while a Pick is pending — one-shot per tab, so
 * the first open of a drafting event lands on the room and a later one does
 * not. Both are legitimate landings, which is why this returns the pathname
 * shape rather than a boolean "did we reach the event page": a walk that
 * demanded the old URL would report a drafting event as unreachable.
 *
 * `null` is never "try the next row" any more (issue #2822) — there is no
 * next row. It means this fixture's own View control led somewhere
 * unrecognised, and every caller turns that into UNWALKED.
 */
async function openFixtureEvent(
    page: Page,
    ctx: WalkContext,
    label: string
): Promise<"event" | "draft" | null> {
    // Loading the seeded fixture is the walk's `position` sub-phase
    // (issue #9268); its own navigation stays `goto`.
    return chargeSub(walkLedgerOf(page), "position", () =>
        openFixtureEventSteps(page, ctx, label)
    );
}

async function openFixtureEventSteps(
    page: Page,
    ctx: WalkContext,
    label: string
): Promise<"event" | "draft" | null> {
    await goto(page, ctx, `/limited?label=${label}`);
    const row = page.locator(fixtureRow(label));
    if (!(await fixtureRowsRendered(page, fixtureRow(label)))) {
        throw new Unreachable(
            `the seeded Limited fixture "${label}" is not on this deployment — ${FIXTURE_SEED_HINT}`
        );
    }
    await row.first().locator(EVENT_VIEW).first().click({
        timeout: STEP_TIMEOUT,
    });
    await page
        .waitForURL(/\/limited\/[^/]+(\/draft)?$/, { timeout: NAV_TIMEOUT })
        .catch(() => {});
    await settle(page);
    const path = new URL(page.url()).pathname;
    if (/^\/limited\/[^/]+\/draft$/.test(path)) return "draft";
    if (/^\/limited\/[^/]+$/.test(path)) return "event";
    return null;
}

/** The event id the page is currently on — how a walk reaches a route that
 *  has no link from the event page (`/limited/<id>/build` for a seat still
 *  mid-draft). Derived from the URL the fixture's own row navigated to, so it
 *  is still the fixture being addressed, never a positional guess. */
function currentEventId(page: Page): string {
    const match = /^\/limited\/([^/]+)/.exec(new URL(page.url()).pathname);
    if (!match) {
        throw new Unreachable(
            `expected to be on a /limited/<id> route, but the page is at ${page.url()}`
        );
    }
    return match[1];
}

/** A card in the seat's hand (`gre-hand-card.tsx`) — the card-preview walk's
 *  subject. The hand is the one zone guaranteed non-empty on a freshly created
 *  solo game, where the battlefield is empty by rule (CR 103). */
const HAND_CARD = "[data-board-hand-card]";
/** The anchored preview pin (`card-preview-anchored.tsx`). */
const PREVIEW_ANCHORED = "[data-card-preview-anchored]";
/** The Engine View well (`card-preview-engine-view.tsx`, issue #2728), which
 *  issue #2704 fills with the tree. */
const ENGINE_VIEW_TREE = "[data-engine-view-tree]";
/** The Split creatures preference (`src/lib/deckViewPrefs.ts`). */
const SPLIT_CREATURES_KEY = "tolaria:deckViewPrefs:splitCreatures";
/** The setup flow's remembered setup (`src/lib/matchSetup.ts`). */
export const MATCH_SETUP_KEY = "tolaria:matchSetup";
/** The flow's Start, once every step is answered (`match-setup-rail.tsx`). */
export const START_MATCH = 'button:text-is("Start match"):not([disabled])';

/**
 * Open /play/constructed on its FIRST step. The flow re-opens on the last
 * setup the context remembers, and the walks here share a context per
 * viewport: a Solo game started by `ensureBoard` would otherwise open the
 * `match-setup` walk on the Solo branch's last step, and its Bot walk on
 * nothing it expects. Clearing the key is client state only — it writes
 * nothing on the deployment.
 */
async function openFreshSetupFlow(page: Page, ctx: WalkContext): Promise<void> {
    await goto(page, ctx, "/play/constructed");
    await page.evaluate((key) => localStorage.removeItem(key), MATCH_SETUP_KEY);
    await goto(page, ctx, "/play/constructed");
    if (!(await visible(page, "h1:has-text('Constructed')", 10_000))) {
        throw new Unreachable("/play/constructed did not render its heading");
    }
}

/** Press the setup choice whose accessible name starts with `name`. */
export async function chooseSetup(page: Page, name: string): Promise<void> {
    await page
        .getByRole("button", { name: new RegExp(`^${name}`) })
        .click({ timeout: STEP_TIMEOUT });
}

/** Press a multi-control step's Next button (issue #5934): Match Format and
 *  Games Format advance only once the player says the step is done. */
export async function confirmSetupStep(page: Page): Promise<void> {
    await page
        .getByRole("button", { name: "Next", exact: true })
        .click({ timeout: STEP_TIMEOUT });
}

/** The flow's step currently open (`data-setup-step` on the rail). */
export async function currentSetupStep(page: Page): Promise<string | null> {
    return page
        .locator("[data-setup-step][aria-current=step]")
        .getAttribute("data-setup-step", { timeout: STEP_TIMEOUT })
        .catch(() => null);
}

/**
 * Pick a deck in the flow's grid: a PRESET first, any deck second (issues
 * #3492/#3493). "Your decks" carries whatever the account holds, including
 * the three-card rows this lane's own `deck-builder` walk leaves behind when
 * it dies before its cleanup — a solo game on one of those is a draw by
 * decking before the first priority, and the Game Over scrim then swallows
 * every later click on the board. A preset is a real 60-card list.
 */
export async function pickPlayableDeck(page: Page): Promise<void> {
    const preset = page
        .locator(
            'section:has(h3:has-text("Presets")) [data-deck-select]:not([disabled])'
        )
        .first();
    const any = page.locator("[data-deck-select]:not([disabled])").first();
    const target = (await preset.count()) > 0 ? preset : any;
    await target.click({ timeout: STEP_TIMEOUT });
}

/**
 * Start a fresh Solo game through the setup flow: Arena, Solo, Freeform, a
 * playable deck, Mirror (the flow's default second seat), Start match.
 */
async function startSoloThroughFlow(
    page: Page,
    ctx: WalkContext
): Promise<void> {
    await openFreshSetupFlow(page, ctx);
    // Four answers at most; the slack absorbs a read that lands before the
    // rail re-renders.
    for (let i = 0; i < 8; i++) {
        const step = await currentSetupStep(page);
        if (step === "mode") await chooseSetup(page, "Arena");
        else if (step === "opponent") await chooseSetup(page, "Solo");
        else if (step === "format") {
            await chooseSetup(page, "Freeform");
            await confirmSetupStep(page);
        } else if (step === "myDeck") await pickPlayableDeck(page);
        else break;
    }
    if (!(await clickIfVisible(page, START_MATCH, 6000))) {
        throw new Unreachable(
            "Arena → Solo → Freeform → a deck left Start match disabled — is the deployment seeded with preset decks?"
        );
    }
    ctx.createdGame = true;
    ctx.log("created a solo game through the setup flow");
}

/**
 * Reach a live board. Runbook: "Start a solo game from cold" plus its
 * "Blocked by an active game" branch — with the branch resolved the safe way
 * round (Resume, never Concede: ending someone's match is their call).
 */
async function ensureBoard(page: Page, ctx: WalkContext): Promise<void> {
    if (page.url().includes("/game")) {
        if (await visible(page, "text=/Pass|YOUR GO|Untap|Upkeep/i", 4000))
            return;
    }
    await goto(page, ctx, "/");

    // Already inside a match? Resume it — read-only, and it is the only branch
    // that does not destroy state the developer may care about. Every later
    // VIEWPORT reaches a board this way: `index.ts`'s `browser.newContext`
    // passes no `storageState`, so viewports 2-5 start with empty storage and
    // resume the game viewport 1 created.
    if (await clickIfVisible(page, BANNER_RESUME, 4000)) {
        ctx.log("resumed the pre-existing active game");
    } else {
        await startSoloThroughFlow(page, ctx);
    }

    await page.waitForURL(/\/game/, { timeout: NAV_TIMEOUT }).catch(() => {
        throw new Unreachable("neither Resume nor Start match routed to /game");
    });
    await settle(page);

    // Coin toss, then one mulligan prompt per seat. Both are conditional: a
    // resumed game is usually past them.
    //
    // `:text-is()`, never `:has-text()` (issue #3493): `has-text` matches any
    // DESCENDANT text, and the board's phase list contains the word "Upkeep" —
    // so `button:has-text('Keep')` resolved to the phase-list toggle, left the
    // mulligan dialog open, and every later click on the board timed out
    // against its modal scrim. That is what had `game-board` and `game-stress`
    // sitting on stale `unwalked` rows.
    await clickPromptIfPresent(page, "button:text-is('Play')", 6000);
    for (let seat = 0; seat < 2; seat++) {
        if (!(await clickPromptIfPresent(page, MULLIGAN_KEEP, 6000))) break;
        await settle(page);
    }
    await settle(page);

    if (
        !(await visible(
            page,
            "text=/Pass|YOUR GO|Untap|Upkeep|Library/i",
            10_000
        ))
    ) {
        throw new Unreachable(
            "reached /game but no board affordance rendered within 10s"
        );
    }
}

/** The board with the FIXED stress position loaded (`stress-scenario.json`).
 *
 *  Two surfaces need it, for the same reason every board row now loads a
 *  DECLARED position (ADR 0132 §4): a dealt solo game lands on a position
 *  nobody chose, and two runs of the same tree gave different card counts —
 *  which is what `game-board` was declared unwalked for until issue #3695 gave
 *  it `board-scenario.json`. A measurement means something only over a board
 *  somebody wrote down. */
async function ensureStressBoard(page: Page, ctx: WalkContext): Promise<void> {
    await ensureScenarioBoard(page, ctx, ctx.stressScenarioLabel);
}

/** The board with the debug scenario `label` loaded into the SOLO game the lane
 *  created — `ensureStressBoard`'s mechanism, for any fixed position.
 *
 *  `via: "seam"` (the default since issue #9272) loads it through the seam's
 *  deep link, `/__uiseam/position`, in one navigation — and when the lane
 *  already holds its own game it skips the lobby's Resume and pregame
 *  checks too. `via: "sheet"` keeps the Debug sheet's clicks: ONE row walks
 *  that path on purpose, so the screen a tester actually loads positions
 *  through stays proven (a deep link proves the board, never the path). */
async function ensureScenarioBoard(
    page: Page,
    ctx: WalkContext,
    label: string,
    via: "seam" | "sheet" = "seam"
): Promise<void> {
    if (via === "seam" && ctx.createdGame) {
        // The game exists: the deep link alone reaches the board. A game still
        // in its pregame (dealt, coin toss unresolved) is refused by name —
        // the real path finishes it, then the link loads the position.
        if (await loadScenarioThroughSeam(page, ctx, label)) return;
    }
    await ensureBoard(page, ctx);
    if (!ctx.createdGame) {
        throw new Unreachable(
            "an active game the lane did not create is in progress; loading a scenario would clobber it. Finish or concede it, then re-run"
        );
    }
    if (via === "sheet") {
        await loadScenarioOnBoard(page, label);
        return;
    }
    if (!(await loadScenarioThroughSeam(page, ctx, label))) {
        throw new Unreachable(
            `the seam found no solo game in play to load "${label}" into, right after the lobby reached the lane's board`
        );
    }
}

/** The board's own surface (`board-surface.tsx`): present in every
 *  position, whatever its phase or command slot shows — a declared position
 *  can sit in a block window where none of `ensureBoard`'s words render. */
const BOARD_ROOT = "[data-board-root]";

/**
 * Load declared position `label` through the seam deep link (issue #9272) and
 * land on the board. `false` when the seam answered that the lane has no solo
 * game in play — the caller deals or finishes one through the real path and
 * asks again; every other refusal is the row's Unreachable reason.
 *
 * Inside the app it routes in place (`inAppNavigateSource`); on a page with
 * no app yet it is a real `goto`. Either way ONE route does the work: the
 * page asks the server, records the load, and routes to `/game`.
 */
async function loadScenarioThroughSeam(
    page: Page,
    ctx: WalkContext,
    label: string
): Promise<boolean> {
    // The walk's `position` sub-phase (issue #9268): the whole load, its
    // navigation included — what it replaces is the sheet's clicks AND the
    // lobby's Resume, so the two sub-phases are compared as one sum.
    return chargeSub(walkLedgerOf(page), "position", () =>
        loadScenarioThroughSeamSteps(page, ctx, label)
    );
}

async function loadScenarioThroughSeamSteps(
    page: Page,
    ctx: WalkContext,
    label: string
): Promise<boolean> {
    const path = seamPositionPath(label, ctx.loadedPosition);
    if (page.url().startsWith(ctx.baseUrl)) {
        await page.evaluate(inAppNavigateSource(path));
    } else {
        await page.goto(`${ctx.baseUrl}${path}`, {
            waitUntil: "domcontentloaded",
            timeout: NAV_TIMEOUT,
        });
    }
    await page
        .waitForFunction(POSITION_SETTLED_SOURCE, null, {
            timeout: NAV_TIMEOUT,
        })
        .catch(() => {});
    const refusal = await page
        .locator(SEAM_POSITION_ERROR)
        .first()
        .textContent({ timeout: 250 })
        .catch(() => null);
    if (refusal !== null) {
        if (refusal.includes(UI_SEAM_NO_SOLO_GAME_IN_PLAY)) return false;
        throw new Unreachable(
            `the seam refused declared position "${label}": ${refusal.trim()}`
        );
    }
    const record = parsePositionRecord(
        (await page.evaluate(READ_POSITION_RECORD_SOURCE).catch(() => null)) as
            | string
            | null,
        label
    );
    if (!record || new URL(page.url()).pathname !== "/game") {
        throw new Unreachable(
            `the seam deep link for "${label}" never recorded a load and reached /game within ${NAV_TIMEOUT / 1000}s (at ${page.url()})`
        );
    }
    ctx.loadedPosition = {
        label: record.label,
        gameId: record.gameId,
        seq: record.seq,
    };
    ctx.log(
        record.loaded === false
            ? `position "${label}" already on the board (seq ${record.seq}) — not rebuilt`
            : `loaded position "${label}" through the seam`
    );
    if (!(await visible(page, BOARD_ROOT, 10_000))) {
        throw new Unreachable(
            `the seam loaded "${label}" but the board did not render within 10s`
        );
    }
    // Park the pointer where it hovers nothing. The board just re-rendered
    // under wherever the last row left the mouse, and a card under it opens
    // its hover preview over the very controls the next walk clicks — the
    // Debug sheet path never met this because its last click was the sheet's
    // own edge toggle.
    await page.mouse.move(0, 0);
    await settle(page);
    return true;
}

/** The archive deck's name, as the builder walk used to type it. */
const SEAM_ARCHIVE_DECK_NAME = "ui-gate archive deck";

/**
 * Save the lane's seat of Limited fixture `label` as a deck through the seam
 * (issue #9272) and land on the Limited Deck Archive. Charged to `position`:
 * it is fixture state, what `openFixtureEvent` is charged to.
 */
async function saveFixtureDeckThroughSeam(
    page: Page,
    ctx: WalkContext,
    label: string
): Promise<void> {
    await chargeSub(walkLedgerOf(page), "position", async () => {
        const path = uiSeamUrl(UI_SEAM_LIMITED_DECK_PATH, {
            [UI_SEAM_FIXTURE_PARAM]: label,
            [UI_SEAM_DECK_NAME_PARAM]: SEAM_ARCHIVE_DECK_NAME,
        });
        if (page.url().startsWith(ctx.baseUrl)) {
            await page.evaluate(inAppNavigateSource(path));
        } else {
            await page.goto(`${ctx.baseUrl}${path}`, {
                waitUntil: "domcontentloaded",
                timeout: NAV_TIMEOUT,
            });
        }
        const landed = await page
            .waitForURL((url) => url.pathname === "/limited/decks", {
                timeout: NAV_TIMEOUT,
            })
            .then(() => true)
            .catch(() => false);
        if (!landed) {
            const refusal = await page
                .locator(SEAM_LIMITED_DECK_ERROR)
                .first()
                .textContent({ timeout: 250 })
                .catch(() => null);
            throw new Unreachable(
                refusal
                    ? `the seam refused to save Limited fixture "${label}"'s deck: ${refusal.trim()}`
                    : `the seam's Limited deck link for "${label}" never reached /limited/decks (at ${page.url()}). ${FIXTURE_SEED_HINT}`
            );
        }
        await page
            .locator("[data-surface-ready]")
            .waitFor({ state: "attached", timeout: NAV_TIMEOUT });
        ctx.log(`saved Limited fixture "${label}"'s deck through the seam`);
    });
}

/** Route the app to a seam URL: in place when it already holds the app (no
 *  bundle boot, no sign-in), by `goto` when it does not. */
async function followSeamPath(
    page: Page,
    ctx: WalkContext,
    path: string
): Promise<void> {
    if (page.url().startsWith(ctx.baseUrl)) {
        await page.evaluate(inAppNavigateSource(path));
    } else {
        await page.goto(`${ctx.baseUrl}${path}`, {
            waitUntil: "domcontentloaded",
            timeout: NAV_TIMEOUT,
        });
    }
}

/** The pathname each Limited seam screen settles on. */
const SEAM_LIMITED_SCREEN_PATH_PATTERN: Record<UiSeamLimitedScreen, RegExp> = {
    event: /^\/limited\/[^/]+$/,
    draft: /^\/limited\/[^/]+\/draft$/,
    build: /^\/limited\/[^/]+\/build$/,
};

/**
 * Land on `screen` of Limited fixture `label` in ONE navigation through the
 * seam (issue #9560): the event page, the Draft Room or the pool builder,
 * addressed by the fixture's label — what `openFixtureEvent` plus a second
 * navigation did through the event list. Charged to `position` like the
 * path it replaces. A deep link proves the screen, never the path to it:
 * `limited-antechamber` and the list rows keep the event list.
 */
async function openFixtureScreenThroughSeam(
    page: Page,
    ctx: WalkContext,
    label: string,
    screen: UiSeamLimitedScreen
): Promise<void> {
    await chargeSub(walkLedgerOf(page), "position", async () => {
        await followSeamPath(
            page,
            ctx,
            uiSeamUrl(UI_SEAM_LIMITED_SCREEN_PATH, {
                [UI_SEAM_FIXTURE_PARAM]: label,
                [UI_SEAM_SCREEN_PARAM]: screen,
            })
        );
        const landed = await page
            .waitForURL(
                (url) =>
                    SEAM_LIMITED_SCREEN_PATH_PATTERN[screen].test(url.pathname),
                { timeout: NAV_TIMEOUT }
            )
            .then(() => true)
            .catch(() => false);
        if (!landed) {
            const refusal = await page
                .locator(SEAM_LIMITED_SCREEN_ERROR)
                .first()
                .textContent({ timeout: 250 })
                .catch(() => null);
            throw new Unreachable(
                refusal
                    ? `the seam refused Limited fixture "${label}"'s ${screen} screen: ${refusal.trim()}`
                    : `the seam's Limited screen link for "${label}" never reached its ${screen} screen (at ${page.url()}). ${FIXTURE_SEED_HINT}`
            );
        }
        await settle(page);
        ctx.log(`opened Limited fixture "${label}" ${screen} through the seam`);
    });
}

/**
 * Put the lane's own solo game's Match at the Bo3 sideboarding gate through
 * the seam (issue #9560) and land on the board, where the Game-Over
 * interstitial offers "Continue to Sideboarding". `false` when the lane holds
 * no solo game in play (the caller deals one and asks again), like
 * `loadScenarioThroughSeam`.
 */
async function forceSideboardingThroughSeam(
    page: Page,
    ctx: WalkContext
): Promise<boolean> {
    return await chargeSub(walkLedgerOf(page), "position", async () => {
        await followSeamPath(
            page,
            ctx,
            uiSeamUrl(UI_SEAM_SIDEBOARDING_PATH, {})
        );
        const landed = await page
            .waitForURL((url) => url.pathname === "/game", {
                timeout: NAV_TIMEOUT,
            })
            .then(() => true)
            .catch(() => false);
        if (landed) return true;
        const refusal = await page
            .locator(SEAM_SIDEBOARDING_ERROR)
            .first()
            .textContent({ timeout: 250 })
            .catch(() => null);
        if (refusal?.includes(UI_SEAM_NO_SOLO_GAME_IN_PLAY)) return false;
        throw new Unreachable(
            refusal
                ? `the seam refused the sideboarding gate: ${refusal.trim()}`
                : `the seam's sideboarding link never reached /game (at ${page.url()})`
        );
    });
}

/** Load the debug scenario `label` into the game currently on screen.
 *
 *  Split from `ensureScenarioBoard` (issue #3652) because the vs-AI surface
 *  reaches its board a different way (`ensureVsAiBoard` — a different lobby
 *  affordance, a different pregame) and owns a different licence flag, but
 *  loads its declared position through exactly these clicks. One copy, so the
 *  two can never drift on the sheet's own selectors. The CALLER checks that
 *  the lane created the game it is about to overwrite. */
async function loadScenarioOnBoard(page: Page, label: string): Promise<void> {
    // The walk's `position` sub-phase (issue #9268).
    await chargeSub(walkLedgerOf(page), "position", () =>
        loadScenarioOnBoardSteps(page, label)
    );
}

async function loadScenarioOnBoardSteps(
    page: Page,
    label: string
): Promise<void> {
    // The debug surface is a SHEET behind a slim « / » edge tab since issue
    // #3403 — `button:has-text('Debug')` addressed the retired seven-button
    // rail and had silently stopped matching anything.
    await openDebugSheet(page);
    if (!(await clickIfVisible(page, "button:has-text('Scenarios')", 6000))) {
        throw new Unreachable("the Debug panel offered no Scenarios button");
    }
    const search = page
        .locator("input[placeholder*='Search scenarios']")
        .first();
    if (
        !(await visible(page, "input[placeholder*='Search scenarios']", 6000))
    ) {
        throw new Unreachable(
            "the Scenarios list did not open (listDebugScenarios is admin-gated — is this account an admin?)"
        );
    }
    await search.fill(label);
    const rowSelector = `button:has-text(${JSON.stringify(label)})`;
    const row = page.locator(rowSelector);
    // Waits for the filtered row rather than sleeping 600ms and counting once:
    // under load the list query answers later than that, and the lane reported
    // a seeded scenario "absent" (issue #3626's runs, load 12-96).
    if (!(await fixtureRowsRendered(page, rowSelector))) {
        throw new Unreachable(
            `debug scenario "${label}" is absent from this deployment — seed it with debugScenarios:seedScenarioDirect (see the PR receipt's scenario field)`
        );
    }
    await row.first().click({ timeout: STEP_TIMEOUT });
    await settle(page);
    // The sheet is SETUP here, not the subject: `game-stress` and
    // `game-card-preview` measure the board, and at `lg` an open sheet takes
    // 480px off it (issue #3493) while at phone width it paints over the very
    // hand card the preview walk right-presses.
    await closeDebugSheet(page);
    await settle(page);
}

/** The debug sheet's slim edge toggle and the sheet it opens
 *  (`debug-sheet.tsx`, issue #3403). The toggle's visible text is a chevron,
 *  so the walk addresses the attributes the component declares, never a
 *  string — and `aria-expanded` is what lets it OPEN the sheet rather than
 *  toggle it blind: the flag is persisted per device
 *  (`tolaria:debugSheetOpen`), so a second surface in the same context can
 *  arrive with it already open, and a blind click would then close the very
 *  thing being measured. */
/** The pile triggers a graveyard can be opened from. Landscape renders the
 *  tile itself (`player-graveyard.tsx`'s `data-zone-drop`); portrait renders
 *  a `GY` chip instead and hides the tile (`board-pile-chips.tsx`). Both
 *  players carry one, and nothing in the DOM names the viewer's — so the walk
 *  tries each and keeps the pile whose dialog offers the CTA. */
const GRAVEYARD_TRIGGERS = [
    // ONE chip selector: a narrower copy scoped to the viewer's bottom bar
    // matched a subset of this one, so a failed attempt re-clicked the same
    // chip under a second name (PR review).
    '[data-testid^="chip-graveyard-"]',
    '[data-zone-drop="graveyard"]',
] as const;
/** A pile tile that carries pile actions opens a context menu first, whose
 *  FIRST item browses the pile (`usePileBrowseMenu`, issue #2345). */
const PILE_BROWSE_ITEM = '[role=menuitem]:has-text("Browse pile…")';
const ZONE_CTA_FLASHBACK = '[role=dialog] button:text-is("Flashback")';

/** Open the viewer's own graveyard until its dialog shows the Flashback CTA
 *  (`game-zone-pile`, issue #3651). Every attempt that opened the WRONG pile
 *  is closed before the next, so the surface never measures two dialogs. */
async function openViewerGraveyard(page: Page): Promise<void> {
    const tried: string[] = [];
    for (const selector of GRAVEYARD_TRIGGERS) {
        const triggers = page.locator(selector);
        const count = await triggers.count();
        for (let i = 0; i < count; i++) {
            const trigger = triggers.nth(i);
            if (!(await trigger.isVisible().catch(() => false))) continue;
            tried.push(`${selector}#${i}`);
            await trigger.click({ timeout: STEP_TIMEOUT });
            await clickIfVisible(page, PILE_BROWSE_ITEM, 1500);
            if (await visible(page, ZONE_CTA_FLASHBACK, 3000)) return;
            await page.keyboard.press("Escape");
            await settle(page);
        }
    }
    throw new Unreachable(
        `no graveyard pile opened on a Flashback CTA (tried ${tried.join(", ") || "nothing — no visible graveyard trigger"}) — the board scenario puts Cabal Therapy in the viewer's graveyard; is it seeded, and is its cast still legal in that position?`
    );
}

const DEBUG_SHEET_TOGGLE = "[data-debug-sheet-toggle]";
const DEBUG_SHEET_TOGGLE_CLOSED =
    '[data-debug-sheet-toggle][aria-expanded="false"]';
const DEBUG_SHEET = "[data-debug-sheet]";

/** A stack row's per-ability **Yield** toggle (`stack-yield-toggle.tsx`), the
 *  stack panel's "Manage yields" control and one row of the box it opens
 *  (issue #3629). */
/** The block declaration's own call to action (issue #3708). With nothing
 *  selected the command slot reads exactly `No Blockers`
 *  (`useControllerActions`), which is what makes this addressable without
 *  selecting anything: the walk MEASURES the block window, it does not play it.
 *
 *  `:has-text()` rather than `:text-is()`, and the asymmetry is the same one
 *  `CONFIRM_CONCEDE` carries: the desktop pod renders this descriptor through
 *  `ActionButton`, which wraps its label in a `<span>`, so `:text-is()` would
 *  match the span and never the button. The substring is safe here — the phase
 *  bar's own stop reads `Declare Blockers`, which does not contain it. */
const BLOCK_DECLARATION_CTA = 'button:has-text("No Blockers")';
/** The priority pass, in the same command slot. `:text-is()` is wrong for the
 *  same reason as above, and a bare `:has-text("Pass")` would also match the
 *  `Pass Turn` side pill — which ends the TURN, not the priority round, and
 *  would walk straight past the resolution this surface exists to reach. The
 *  desktop pod reads `Resolve` over a stack (issue #11645). */
const PASS_PRIORITY_CTA =
    'button:text-is("Pass"), button:has(span:text-is("Pass")), button:has(span:text-is("Resolve"))';
/** The modal card picker a mid-resolution choice opens (`CardsPile` inside a
 *  `GameDialog`, issue #3708). The column is the dialog's own scroll port; the
 *  tiles are the candidates, each carrying its instance id. */
const CHOICE_PICKER = '[data-slot="game-dialog-column"]';
/** Every grid tile wraps its face in `CardTilt3D` (`cards-pile.tsx`), eligible
 *  and dimmed alike, so this counts CANDIDATES — not just the pickable ones.
 *  `data-flight-id` is the COLLAPSED pile's tile seam and is absent from the
 *  grid, which is how the first cut of this row read zero candidates against a
 *  picker that was showing seven. */
const CHOICE_PICKER_CARD = `${CHOICE_PICKER} [data-card-tilt-root]`;
/** `LibrarySearchConfirm`'s plate reads `Done (0/1)` while nothing is picked,
 *  so the label is not a constant — anchored on its stable head. */
const CHOICE_PICKER_CONFIRM = `${CHOICE_PICKER} button:has-text("Done")`;
const STACK_YIELD_TOGGLE = "[data-stack-yield-toggle]";
/** The board's stack panel (`game-stack.tsx`). */
const GAME_STACK = '[data-testid="game-stack"]';
/** A stack row offered as the open `pick-source` choice's candidate (CR
 *  609.7a, `stack-row.tsx`): every row is a `data-arrow-anchor-stack` button,
 *  and only a candidate of the viewer's own choice is enabled while the
 *  choice stands. */
const SOURCE_CHOICE_STACK_CANDIDATE = `${GAME_STACK} [data-arrow-anchor-stack]:enabled`;
const MANAGE_YIELDS_CTA = '[data-manage-yields="panel"]';
const MANAGE_YIELDS_ROW = "[data-manage-yields-row]";
/** The game route's board wrapper (`debug-board-area.tsx`, issue #3493). Its
 *  box IS the acceptance criterion: at `lg` and wider an open sheet takes
 *  exactly its own width off this element, and below `lg` it takes nothing. */
const BOARD_AREA = "[data-board-area]";
/** Open the debug sheet if it is not already open. IDEMPOTENT on purpose: the
 *  open flag is persisted per device (`tolaria:debugSheetOpen`), so a blind
 *  click on the tab is as likely to CLOSE the sheet as to open it. */
async function openDebugSheet(page: Page): Promise<void> {
    if (!(await visible(page, DEBUG_SHEET_TOGGLE, STEP_TIMEOUT))) {
        throw new Unreachable(
            "no debug sheet tab on the board — the signed-in account is neither a tester nor an admin (`canUseDebugSheet`)"
        );
    }
    // Only if it is CLOSED — the flag persists per device, so a blind click is
    // as likely to shut the sheet as to open it (issue #3492's idiom).
    await clickIfVisible(page, DEBUG_SHEET_TOGGLE_CLOSED, 2000);
    await settle(page);
    if (!(await visible(page, DEBUG_SHEET, STEP_TIMEOUT))) {
        throw new Unreachable(
            "the debug sheet tab reports expanded but no `[data-debug-sheet]` mounted"
        );
    }
}

/** Close it again, for the surfaces whose subject is the BOARD.
 *
 *  ESCAPE, not a second click on the tab: the open sheet sits at `z-sheet`
 *  (50) and the tab at `z-dev-overlay` (45), so the sheet PAINTS OVER its own
 *  toggle by design (`debug-sheet.tsx`) — Playwright reads that correctly as
 *  the sheet body intercepting the click, and waits out its timeout. Escape is
 *  the documented close, and `board.tsx`'s `POPUP_SELECTORS` lists the sheet,
 *  so it closes the sheet INSTEAD of popping the pause menu behind it. */
async function closeDebugSheet(page: Page): Promise<void> {
    const toggle = page.locator(DEBUG_SHEET_TOGGLE).first();
    if ((await toggle.count()) === 0) return;
    if ((await toggle.getAttribute("aria-expanded")) !== "true") return;
    await page.keyboard.press("Escape");
    await settle(page);
    if (await visible(page, DEBUG_SHEET, 1500)) {
        throw new Unreachable(
            'Escape did not close the debug sheet — the board\'s `POPUP_SELECTORS` no longer lists `[data-slot="sheet-content"]`?'
        );
    }
}

/**
 * Concede the active match from the lobby banner (`active-game-notice.tsx`).
 *
 * ONLY ever called on a game the lane created itself — ending someone's match
 * is their call, and every other walk here resumes rather than clears. The
 * banner's own control opens a confirm dialog whose destructive plate carries
 * the SAME label, so the second click is scoped to `[role=dialog]`: an
 * unscoped `:has-text('Concede Match')` would re-click the banner button and
 * leave the dialog standing.
 *
 * A waiting room (no opponent yet) offers `Leave` instead of `Concede Match`;
 * a vs-AI game is never in that state, but the branch costs one line and keeps
 * the helper honest about the two states the banner has.
 */
/** `clickIfVisible`, with its `Unreachable` folded into a trace line instead of
 *  thrown. For a retrying sequence that wants the diagnostic AND wants to keep
 *  going: absent reads as `false`, and so does present-but-unclickable, with
 *  the hit target recorded. */
async function pressed(
    page: Page,
    selector: string,
    timeout: number,
    trace: string[],
    pass: number
): Promise<boolean> {
    try {
        return await clickIfVisible(page, selector, timeout);
    } catch (err) {
        trace.push(`pass${pass}: ${(err as Error).message}`);
        return false;
    }
}

async function concedeLaneGame(
    page: Page,
    ctx: WalkContext,
    trace: string[] = []
): Promise<boolean> {
    for (let pass = 0; pass < 2; pass++) {
        await goto(page, ctx, "/");
        if (!(await visible(page, BANNER_RESUME, 4000))) {
            trace.push(`pass${pass}: no active-game banner`);
            return true;
        }
        // `clickIfVisible`, not `clickTransient`: nothing races these two the
        // way the bot races the toss and the mulligan, so an actionability
        // failure here is a real defect and must arrive with `topmostAt`'s hit
        // target rather than as a bare `false` two passes later (PR #3501
        // review). Caught rather than propagated so pass 1 still runs — the
        // banner's control follows the MATCH's status, which trails the
        // game's, so the second pass can succeed where the first could not.
        if (await pressed(page, BANNER_CONCEDE, 3000, trace, pass)) {
            trace.push(`pass${pass}: pressed banner Concede`);
            const dialog = await visible(page, "[role=dialog]", 4000);
            trace.push(
                `pass${pass}: confirm dialog ${dialog ? "open" : "ABSENT"}`
            );
            const confirmed = await pressed(
                page,
                CONFIRM_CONCEDE,
                STEP_TIMEOUT,
                trace,
                pass
            );
            trace.push(
                `pass${pass}: confirm plate ${confirmed ? "pressed" : "NOT PRESSED"}`
            );
        } else if (await pressed(page, BANNER_LEAVE, 3000, trace, pass)) {
            trace.push(`pass${pass}: pressed banner Leave`);
        } else {
            trace.push(`pass${pass}: banner offered neither Concede nor Leave`);
        }
        await settle(page);
        if (!(await visible(page, BANNER_RESUME, 3000))) {
            trace.push(`pass${pass}: banner gone`);
            return true;
        }
        trace.push(`pass${pass}: banner still standing`);
    }
    return false;
}

/**
 * End the game this lane created, so the next walk deals a fresh one — what a
 * `needsGame` surface needs before an Infra Verdict is retried (issue #3644).
 * A game the lane did not create is never touched (the non-destructive rule at
 * the top of this file); with none created there is nothing to do.
 */
export async function recreateLaneGame(
    page: Page,
    ctx: WalkContext
): Promise<void> {
    if (!ctx.createdGame) return;
    const trace: string[] = [];
    if (!(await concedeLaneGame(page, ctx, trace))) {
        throw new Unreachable(
            `could not end the lane's own game before a retry: ${trace.join("; ")}`
        );
    }
    ctx.createdGame = false;
}

/** The pregame gate's own dialog (`pregame-dialog.tsx`): the coin toss, and
 *  the play/draw choice the toss winner owes (CR 103.1). */
const PREGAME_GATE = '[role=dialog]:has-text("Coin toss")';
/** The same layer as PLAIN CSS. `settle.ts` hands its targets to
 *  `querySelectorAll` in the page, which does not know Playwright's
 *  `:has-text()` engine and throws `not a valid selector` — measured, and it
 *  reported the surface UNWALKED. Only one dialog is up at the gate. */
const PREGAME_GATE_BOX = "[role=dialog]";

/**
 * Reach a game STOPPED at its pregame gate (issue #4419).
 *
 * `ensureBoard` above clicks straight THROUGH this dialog — it is in the way
 * of every board row — which is how the one screen every match opens with
 * ended up measured at no viewport, and why the census called it the sharpest
 * row in `DEBT`: a walk that dismisses a layer is not a walk that photographs
 * it.
 *
 * So this is `ensureBoard`'s lobby half WITHOUT the dismissal, and it refuses
 * rather than substitutes: a game already past its pregame cannot be rewound,
 * so the surface reports UNWALKED instead of measuring the board behind it.
 * The row's `cleanup` clicks the gate through afterwards, so the board rows
 * that follow it in this table find exactly the state they always did.
 */
async function ensurePregameGate(page: Page, ctx: WalkContext): Promise<void> {
    if (
        page.url().includes("/game") &&
        (await visible(page, PREGAME_GATE, 2000))
    ) {
        return;
    }
    await goto(page, ctx, "/");
    if (await clickIfVisible(page, BANNER_RESUME, 4000)) {
        ctx.log("resumed the pre-existing active game");
    } else {
        await startSoloThroughFlow(page, ctx);
    }
    await page.waitForURL(/\/game/, { timeout: NAV_TIMEOUT }).catch(() => {
        throw new Unreachable("neither Resume nor Start match routed to /game");
    });
    await settle(page);
    if (!(await visible(page, PREGAME_GATE, 10_000))) {
        throw new Unreachable(
            "reached /game with no pregame gate on screen — the game in progress is already past its coin toss, and rewinding it is not something a walk may do. Finish or concede it, then re-run"
        );
    }
    await settle(page, [PREGAME_GATE_BOX]);
}

/**
 * THE BOARD DIALOG SPECIMENS (issue #4419, slice of the census debt #4402).
 *
 * Seventeen `src/components/board/**` overlays paint a layer over a live game
 * and were measured at no viewport. Reaching each one on a real board would
 * mean reaching the exact position that opens it — a convoke cast with the
 * right pips, an escape cost with the right graveyard — so instead
 * `/admin/design-system` mounts each from fixture props
 * (`src/routes/design-system/sections-board-dialogs.tsx`) and the lane walks
 * ONE ROW PER DIALOG.
 *
 * ONE ROW PER DIALOG, NOT ONE FOR THE SECTION. Every one of these is a real
 * portal overlay at `position: fixed`: mounting them together would stack
 * seventeen scrims and measure whichever landed on top, and a walk that opened
 * each in turn would still photograph only the last — `reachable in
 * principle`, which is the status this census exists to refuse. The cost is
 * seventeen cheap rows (one navigation, one click, no game) and the return is
 * seventeen dialogs held to the Floors at all five viewports.
 *
 * `layer` is the CSS the walk waits on; `layerAssert` is the same layer
 * addressed the way an assertion must be (role+name or a declared `data-*`
 * seam). `entry` is the dialog's own action — what it exists to offer — or,
 * where its controls carry no stable accessible name (a mana pip is an `<img
 * alt="R">`), a `contrast` promise over the layer's own subtree.
 */
interface DialogSpecimen {
    /** Surface id suffix and the value of its section's opener seam. */
    slug: string;
    /** The censused module this row claims in `mounts`, under `src/components/`. */
    module: string;
    /** Human label, for the receipt's surface label. */
    label: string;
    /** CSS the walk waits on and settles against. */
    layer: string;
    layerAssert: NamedAssertion;
    entry: NamedAssertion;
    /** The specimen puts printed card faces on screen (`Surface.cards`,
     *  issue #8321): walked at the DPR 1 desktop viewport too. */
    cards?: boolean;
}

const BOARD_DIALOG_SPECIMENS: readonly DialogSpecimen[] = [
    {
        slug: "activatable-ability",
        module: "board/activatable-ability-menu.tsx",
        label: "Activatable abilities (ActionSheet)",
        layer: "[data-action-sheet]",
        layerAssert: {
            label: "sheet layer",
            locator: { selector: "[data-action-sheet]" },
            check: "visible",
        },
        entry: {
            label: "ability row",
            locator: {
                role: "button",
                name: "Sacrifice this creature: Draw a card.",
            },
            check: "reachable",
        },
    },
    {
        slug: "attack-all",
        module: "board/attack-all-confirm-dialog.tsx",
        label: "Attack with all",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Attack with all",
            locator: { role: "dialog", name: "Attack with all" },
            check: "visible",
        },
        entry: {
            label: "confirm: Attack",
            locator: { role: "button", name: "Attack" },
            check: "reachable",
        },
    },
    {
        slug: "cast-alt-hand-cost",
        cards: true,
        module: "board/cast-alternative-hand-cost-dialog.tsx",
        label: "Alternative hand cost",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Alternative cost",
            locator: { role: "dialog", name: "Alternative cost" },
            check: "visible",
        },
        entry: {
            label: "confirm: Discard 0/1",
            locator: { role: "button", name: "Discard 0/1" },
            check: "visible",
        },
    },
    {
        slug: "cast-exile-cost",
        cards: true,
        module: "board/cast-exile-cost-dialog.tsx",
        label: "Flashback exile cost",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Flashback cost",
            locator: { role: "dialog", name: "Flashback cost" },
            check: "visible",
        },
        entry: {
            label: "confirm: Exile 0/2",
            locator: { role: "button", name: "Exile 0/2" },
            check: "visible",
        },
    },
    {
        slug: "controller-phases",
        module: "board/controller-phase-list.tsx",
        label: "Turn phases",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Turn phases",
            locator: { role: "dialog", name: "Turn phases" },
            check: "visible",
        },
        entry: {
            label: "close phase list",
            locator: { role: "button", name: "Close phase list" },
            check: "reachable",
        },
    },
    {
        slug: "controller-phase-sheet",
        module: "board/controller-phase-sheet.tsx",
        label: "Turn phases (sheet)",
        layer: "[data-phase-sheet]",
        layerAssert: {
            label: "sheet layer",
            locator: { selector: "[data-phase-sheet]" },
            check: "visible",
        },
        entry: {
            label: "close phase list",
            locator: { role: "button", name: "Close phase list" },
            check: "reachable",
        },
    },
    {
        slug: "convoke",
        cards: true,
        module: "board/convoke-creature-dialog.tsx",
        label: "Convoke tapper",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Convoke",
            locator: { role: "dialog", name: "Convoke" },
            check: "visible",
        },
        // `Tap 1/2`, not `0/2`: the tapper opens with the minimum already
        // picked, so this plate is the one confirm in the family that is
        // ENABLED at rest.
        entry: {
            label: "confirm: Tap 1/2",
            locator: { role: "button", name: "Tap 1/2" },
            check: "reachable",
        },
    },
    {
        slug: "discard-cost",
        cards: true,
        module: "board/discard-cost-dialog.tsx",
        label: "Discard cost",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Discard a card",
            locator: { role: "dialog", name: "Discard a card" },
            check: "visible",
        },
        entry: {
            label: "confirm: Discard 0/1",
            locator: { role: "button", name: "Discard 0/1" },
            check: "visible",
        },
    },
    {
        slug: "exile-cost",
        cards: true,
        module: "board/exile-cost-dialog.tsx",
        label: "Exile cost",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Exile from a graveyard",
            locator: { role: "dialog", name: "Exile from a graveyard" },
            check: "visible",
        },
        entry: {
            label: "confirm: Exile 0/1",
            locator: { role: "button", name: "Exile 0/1" },
            check: "visible",
        },
    },
    {
        slug: "game-over",
        module: "board/game-over-dialog.tsx",
        label: "Game Over (Bo3 interstitial)",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Game Over",
            locator: { role: "dialog", name: "Game Over" },
            check: "visible",
        },
        entry: {
            label: "primary: Continue to Sideboarding",
            locator: { role: "button", name: "Continue to Sideboarding" },
            check: "reachable",
        },
    },
    {
        slug: "graveyard-target",
        cards: true,
        module: "board/graveyard-target-dialog.tsx",
        label: "Graveyard target picker",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Lightning Bolt",
            locator: { role: "dialog", name: "Lightning Bolt" },
            check: "visible",
        },
        // The picker's controls are CARD TILES, whose accessible name is a
        // card name the fixture chose — a promise about the fixture, not
        // about the screen. The dialog's own subtree contrast is the promise
        // worth keeping here.
        entry: {
            label: "picker contrast",
            locator: { role: "dialog", name: "Lightning Bolt" },
            check: "contrast",
        },
    },
    {
        slug: "harmonize",
        cards: true,
        module: "board/harmonize-creature-dialog.tsx",
        label: "Harmonize creature picker",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Harmonize",
            locator: { role: "dialog", name: "Harmonize" },
            check: "visible",
        },
        // The creature tiles are named after the fixture's cards; the
        // decline button is the one control the dialog itself names.
        entry: {
            label: "decline: Don't tap a creature",
            locator: { role: "button", name: "Don't tap a creature" },
            check: "reachable",
        },
    },
    {
        slug: "hand-card-actions",
        module: "board/hand-card-action-menu.tsx",
        label: "Hand card actions (ActionSheet)",
        layer: "[data-action-sheet]",
        layerAssert: {
            label: "sheet layer",
            locator: { selector: "[data-action-sheet]" },
            check: "visible",
        },
        entry: {
            label: "primary action row",
            locator: { role: "button", name: "Cast Lightning Bolt" },
            check: "reachable",
        },
    },
    {
        slug: "mana-choice",
        module: "board/mana-choice-picker.tsx",
        label: "Mana choice picker",
        layer: '[data-slot="dialog-content"]',
        layerAssert: {
            label: "picker layer",
            locator: { selector: '[data-slot="dialog-content"]' },
            check: "visible",
        },
        // NOT the `Red` row. Its markup is a pip image beside the colour
        // name, so a browser composes its accessible name as `R Red` — and
        // `alt="R"` is the only thing keeping it from being `Red` alone.
        // happy-dom reads the same row as `Red`, which is how this promise
        // shipped green offline and broke at all five viewports (measured).
        // The layer's own contrast is the promise that holds.
        entry: {
            label: "picker contrast",
            locator: { selector: '[data-slot="dialog-content"]' },
            check: "contrast",
        },
    },
    {
        slug: "mana-loss",
        module: "board/mana-loss-confirm-dialog.tsx",
        label: "Unspent mana",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Unspent mana",
            locator: { role: "dialog", name: "Unspent mana" },
            check: "visible",
        },
        entry: {
            label: "confirm: Pass and lose mana",
            locator: { role: "button", name: "Pass and lose mana" },
            check: "reachable",
        },
    },
    {
        slug: "mana-spend",
        module: "board/mana-spend-choice-dialog.tsx",
        label: "Mana spend chooser",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Choose mana to spend",
            locator: { role: "dialog", name: "Choose mana to spend" },
            check: "visible",
        },
        // Its controls are bare pip images (`<img alt="R">`).
        entry: {
            label: "chooser contrast",
            locator: { role: "dialog", name: "Choose mana to spend" },
            check: "contrast",
        },
    },
    {
        slug: "restricted-x-split",
        module: "board/restricted-x-split-dialog.tsx",
        label: "Restricted X split chooser",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Apply the cost reduction",
            locator: { role: "dialog", name: "Apply the cost reduction" },
            check: "visible",
        },
        entry: {
            label: "chooser contrast",
            locator: { role: "dialog", name: "Apply the cost reduction" },
            check: "contrast",
        },
    },
    {
        slug: "assist-player",
        module: "board/assist-player-dialog.tsx",
        label: "Assist player chooser",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Assist Magma Hellion",
            locator: { role: "dialog", name: "Assist Magma Hellion" },
            check: "visible",
        },
        entry: {
            label: "decline: Pay it yourself",
            locator: { role: "button", name: "Pay it yourself" },
            check: "reachable",
        },
    },
    {
        slug: "manual-game-over",
        module: "board/manual-game-over-dialog.tsx",
        label: "Manual Game Over",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Game Over",
            locator: { role: "dialog", name: "Game Over" },
            check: "visible",
        },
        entry: {
            label: "primary: Back to Lobby",
            locator: { role: "button", name: "Back to Lobby" },
            check: "reachable",
        },
    },
    {
        slug: "manual-verb",
        module: "board/manual-verb-popover.tsx",
        label: "Manual verb prompt",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Draw how many?",
            locator: { role: "dialog", name: "Draw how many?" },
            check: "visible",
        },
        // NOT its `Confirm` plate: the census page's own Panel specimen
        // renders a button of that exact name, and an assertion that can
        // resolve to a control outside the layer it is describing promises
        // nothing about the layer.
        entry: {
            label: "prompt contrast",
            locator: { role: "dialog", name: "Draw how many?" },
            check: "contrast",
        },
    },
    {
        slug: "pause-menu",
        module: "board/pause-menu-dialog.tsx",
        label: "Game Menu (pause)",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Game Menu",
            locator: { role: "dialog", name: "Game Menu" },
            check: "visible",
        },
        entry: {
            label: "menu row: Report a bug",
            locator: { role: "button", name: "Report a bug" },
            check: "reachable",
        },
    },
    {
        slug: "playbook-notice",
        module: "board/playbook-capture-notice.tsx",
        label: "Playbook notice",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Help teach the Bot",
            locator: { role: "dialog", name: "Help teach the Bot" },
            check: "visible",
        },
        entry: {
            label: "answer: Keep my decisions",
            locator: { role: "button", name: "Keep my decisions" },
            check: "reachable",
        },
    },
    {
        slug: "random-reveal-rounds",
        module: "board/random-reveal-overlay.tsx",
        label: "Coin flip rounds (Mana Clash)",
        layer: "[data-random-reveal-specimen]",
        layerAssert: {
            label: "dialog: Coin flip",
            locator: { role: "dialog", name: "Coin flip" },
            check: "visible",
        },
        // A reveal offers no control (no decision, CR 705.2); what it exists
        // to show is the per-seat table and the consequence line.
        entry: {
            label: "table: You / Rival damage",
            locator: { selector: '[data-testid="flip-round-table"]' },
            check: "visible",
        },
    },
    {
        slug: "seat-counters",
        module: "board/seat-counters-sheet.tsx",
        label: "Seat counters sheet",
        layer: "[data-seat-counters-sheet]",
        layerAssert: {
            label: "sheet layer",
            locator: { selector: "[data-seat-counters-sheet]" },
            check: "visible",
        },
        entry: {
            label: "life step: Lose 1 life",
            locator: { role: "button", name: "Lose 1 life" },
            check: "reachable",
        },
    },
    {
        slug: "sideboarding",
        // Printed cards cascade in type columns (issue #9820).
        cards: true,
        module: "board/sideboarding-dialog.tsx",
        label: "Sideboarding",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Sideboarding",
            locator: { role: "dialog", name: "Sideboarding" },
            check: "visible",
        },
        entry: {
            label: "primary: Ready",
            // The CTA's name carries the game / shortfall / opponent
            // ("Ready for game 3", issue #9820); its state attribute is the
            // stable seam.
            locator: { selector: "[data-ready-state]" },
            check: "reachable",
        },
    },
];

/**
 * The cross-cutting overlays (issue #4423, slice of the census debt issue
 * #4402): the legal disclaimer, the bug-report form, the Inspect overlay and
 * the Scenarios page's active-game confirm. Each belongs to no one page and
 * sits behind an opener the lane cannot reach with the state it has (a fresh
 * account, an active game at launch time), so `/admin/design-system` § 17
 * mounts each from fixture props (`src/routes/design-system/sections-overlays.tsx`)
 * and the lane walks them exactly as it walks § 16: one row per overlay.
 * A fifth (issue #6066), the Limited unseated-Start confirm, rides along: the
 * `open` fixture seats the lane, so the real antechamber never shows it.
 */
const OVERLAY_SPECIMENS: readonly DialogSpecimen[] = [
    {
        slug: "opening-hand",
        cards: true,
        module: "board/mulligan-prompt.tsx",
        label: "Opening hand",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Opening hand",
            locator: { role: "dialog", name: "Opening hand" },
            check: "visible",
        },
        entry: {
            label: "confirm: Keep",
            locator: { role: "button", name: "Keep" },
            check: "reachable",
        },
    },
    {
        slug: "disclaimer",
        module: "legal/disclaimer-dialog.tsx",
        label: "Legal & Disclaimer",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Legal & Disclaimer",
            locator: { role: "dialog", name: "Legal & Disclaimer" },
            check: "visible",
        },
        // The dialog's only action is reading it: its body text is what a
        // new account is shown, so the promise is that the text is legible.
        entry: {
            label: "disclaimer text contrast",
            locator: { role: "dialog", name: "Legal & Disclaimer" },
            check: "contrast",
        },
    },
    {
        slug: "bug-report",
        module: "bug-report/bug-report-dialog.tsx",
        label: "Report a bug",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Report a bug",
            locator: { role: "dialog", name: "Report a bug" },
            check: "visible",
        },
        // `Submit` is disabled until the description is filled, which is
        // the state the specimen mounts in — promised `visible`, never
        // `reachable` (the same call as § 16's `0/N` plates).
        entry: {
            label: "primary: Submit",
            locator: { role: "button", name: "Submit" },
            check: "visible",
        },
    },
    {
        slug: "inspect-overlay",
        module: "editing/inspect-overlay.tsx",
        label: "Inspect overlay",
        layer: "[data-inspect-overlay]",
        layerAssert: {
            label: "dialog: Lightning Bolt",
            locator: { role: "dialog", name: "Lightning Bolt" },
            check: "visible",
        },
        entry: {
            label: "primary: Pick",
            locator: { role: "button", name: "Pick" },
            check: "reachable",
        },
    },
    {
        slug: "scenario-active-game",
        module: "admin/scenario-active-game-dialog.tsx",
        label: "Concede active game?",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Concede active game?",
            locator: { role: "dialog", name: "Concede active game?" },
            check: "visible",
        },
        entry: {
            label: "confirm: Concede & Start",
            locator: { role: "button", name: "Concede & Start" },
            check: "reachable",
        },
    },
    {
        // Issue #6066: the `open` fixture seats the lane, so the real
        // antechamber never offers an unseated creator this confirm.
        slug: "limited-start-unseated",
        module: "limited/limited-start-unseated-dialog.tsx",
        label: "Start without playing?",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Start without playing?",
            locator: { role: "dialog", name: "Start without playing?" },
            check: "visible",
        },
        entry: {
            label: "confirm: Start without playing",
            locator: { role: "button", name: "Start without playing" },
            check: "reachable",
        },
    },
    {
        // Issue #12184: the global card search, opened by Mod + K or the nav
        // search icon — a keyboard shortcut the walk does not press.
        slug: "card-search",
        module: "cards/card-search-overlay.tsx",
        label: "Card search",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Card search",
            locator: { role: "dialog", name: "Search cards" },
            check: "visible",
        },
        entry: {
            label: "field: Search cards",
            locator: { role: "combobox", name: "Search cards" },
            check: "reachable",
        },
    },
];

/**
 * THE CAST PICKER SPECIMENS (issue #4420, slice of the census debt #4402).
 *
 * The eight `src/components/cards/**` overlays a cast walks through — the
 * cost, mode and preview pickers — open at one instant of one cast the lane
 * cannot set up on demand. `/admin/design-system` § 18 mounts each from
 * fixture props (`src/routes/design-system/sections-cast-pickers.tsx`), and the
 * lane walks one `pick-*` row per opener, exactly as § 16's `dlg-*` rows.
 *
 * The anchored pickers (`AnchoredPicker`: additional cost, alternative cost,
 * yield preview, mode, Phyrexian) open where the opener was pressed and clamp
 * themselves to the viewport — their failure shape is a body that outgrows a
 * phone. Their rows are a label beside a caption, or mana-symbol images with no
 * alt text, so no row carries an accessible name worth promising: each is
 * addressed by the `data-testid` seam it already declares, or by the layer's
 * own contrast. `selectable-card` is the one inline specimen: a card with its
 * cast affordances rather than a layer.
 */
const ANCHORED = '[data-slot="dialog-content"]';

const CAST_PICKER_SPECIMENS: readonly DialogSpecimen[] = [
    {
        slug: "additional-cost",
        module: "cards/additional-cost-picker.tsx",
        label: "Additional cost picker",
        layer: ANCHORED,
        layerAssert: {
            label: "picker layer",
            locator: { selector: ANCHORED },
            check: "visible",
        },
        entry: {
            label: "leg row: Pay 3 life",
            locator: { selector: '[data-testid="additional-cost-leg-life"]' },
            check: "reachable",
        },
    },
    {
        slug: "alt-cost",
        module: "cards/alt-cost-picker.tsx",
        label: "Alternative cost picker",
        layer: ANCHORED,
        layerAssert: {
            label: "picker layer",
            locator: { selector: ANCHORED },
            check: "visible",
        },
        entry: {
            label: "row: Pay mana cost",
            locator: { role: "button", name: "Pay mana cost" },
            check: "reachable",
        },
    },
    {
        slug: "card-preview-yield",
        module: "cards/card-preview-yield-menu.tsx",
        label: "Card preview with a Yield",
        layer: ANCHORED,
        layerAssert: {
            label: "menu layer",
            locator: { selector: ANCHORED },
            check: "visible",
        },
        entry: {
            label: "row: Preview",
            locator: { selector: '[data-testid="card-preview-menu-preview"]' },
            check: "reachable",
        },
    },
    {
        slug: "cast-cost",
        module: "cards/cast-cost-dialog.tsx",
        label: "Cast cost dialog",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Cast cost specimen",
            locator: { role: "dialog", name: "Cast cost specimen" },
            check: "visible",
        },
        // `visible`, not `reachable`: DISABLED at rest. The dialog mounts
        // `open`, as `useHandCardCommit` mounts it, so its closed→open reset
        // never runs and X opens empty — an invalid announcement until the
        // caster types one. Measured at all five viewports.
        entry: {
            label: "confirm: Cast",
            locator: { role: "button", name: "Cast" },
            check: "visible",
        },
    },
    {
        slug: "mode",
        module: "cards/mode-picker.tsx",
        label: "Mode picker (anchored)",
        layer: ANCHORED,
        layerAssert: {
            label: "picker layer",
            locator: { selector: ANCHORED },
            check: "visible",
        },
        entry: {
            label: "picker contrast",
            locator: { selector: ANCHORED },
            check: "contrast",
        },
    },
    {
        slug: "multi-mode",
        module: "cards/multi-mode-picker.tsx",
        label: "Multi-mode picker",
        layer: "[role=dialog]",
        layerAssert: {
            label: "dialog: Cryptic Command",
            locator: { role: "dialog", name: "Cryptic Command" },
            check: "visible",
        },
        // NOT its `Confirm` plate: the census page renders Panel and Button
        // specimens of that exact name.
        entry: {
            label: "picker contrast",
            locator: { role: "dialog", name: "Cryptic Command" },
            check: "contrast",
        },
    },
    {
        slug: "phyrexian",
        module: "cards/phyrexian-picker.tsx",
        label: "Phyrexian mana picker",
        layer: ANCHORED,
        layerAssert: {
            label: "picker layer",
            locator: { selector: ANCHORED },
            check: "visible",
        },
        entry: {
            label: "picker contrast",
            locator: { selector: ANCHORED },
            check: "contrast",
        },
    },
    {
        slug: "selectable-card",
        module: "cards/selectable-card.tsx",
        label: "Selectable card",
        cards: true,
        layer: "[data-selectable-card-specimen]",
        layerAssert: {
            label: "card specimen",
            locator: { selector: "[data-selectable-card-specimen]" },
            check: "visible",
        },
        entry: {
            label: "printed card face",
            locator: {
                selector:
                    '[data-selectable-card-specimen] [data-card-face="printed"]',
            },
            check: "visible",
        },
    },
];

/** A section of `/admin/design-system` that mounts dialog specimens one at a
 *  time behind openers: the opener seam it declares and how a receipt row
 *  names it. */
interface DialogSpecimenSection {
    /** Surface id prefix: `dlg` (§ 16, § 17) or `pick` (§ 18). */
    idPrefix: string;
    /** The section module that renders the openers and mounts each specimen
     *  from fixture props — `Surface.specimen.section` for every row. */
    module: string;
    /** The `data-*` attribute each opener carries, valued with the slug. */
    seam: string;
    /** Receipt label prefix and the section's `§ N` on the page. */
    title: string;
    index: string;
}

const BOARD_DIALOGS_SECTION: DialogSpecimenSection = {
    module: "src/routes/design-system/sections-board-dialogs.tsx",
    idPrefix: "dlg",
    seam: "data-board-dialog-specimen",
    title: "Board dialog",
    index: "16",
};

const OVERLAYS_SECTION: DialogSpecimenSection = {
    module: "src/routes/design-system/sections-overlays.tsx",
    idPrefix: "dlg",
    seam: "data-overlay-specimen",
    title: "Overlay",
    index: "17",
};

const CAST_PICKERS_SECTION: DialogSpecimenSection = {
    module: "src/routes/design-system/sections-cast-pickers.tsx",
    idPrefix: "pick",
    seam: "data-cast-picker-specimen",
    title: "Cast picker",
    index: "18",
};

/** Every layer a census specimen can mount — the reuse check below counts the
 *  visible ones (`census-page.ts`) — plus the page's own reset seam, mounted
 *  whenever ANY specimen is open, so an open specimen whose layer is not
 *  visible still counts. */
const SPECIMEN_LAYERS = specimenLayerSelector([
    ...[
        ...BOARD_DIALOG_SPECIMENS,
        ...OVERLAY_SPECIMENS,
        ...CAST_PICKER_SPECIMENS,
    ].map((s) => s.layer),
    "[data-specimen-close]",
]);

/**
 * The census page, loaded ONCE per viewport where the rows allow it (issue
 * #4687): when the page is already `/admin/design-system` and no specimen
 * layer is visible, the row presses its opener on the page the previous row
 * left; otherwise — first row, a foreign page, or a layer the previous row's
 * cleanup failed to close — a full navigation, so nothing can leak into this
 * row's measurement. The decision is `censusPageReuse`, pure and tested.
 */
async function gotoCensusPage(page: Page, ctx: WalkContext): Promise<void> {
    const openLayers = await page
        .locator(`:is(${SPECIMEN_LAYERS}):visible`)
        .count()
        .catch(() => -1);
    const decision = censusPageReuse({
        url: page.url(),
        baseUrl: ctx.baseUrl,
        openLayers,
    });
    if (decision.reuse) {
        await waitForSettledScreen(page, {});
        return;
    }
    ctx.log(`census page navigated: ${decision.reason}`);
    await goto(page, ctx, CENSUS_PATH);
}

/**
 * Close the layer a census row opened, on the SAME page, so the next row can
 * reuse it: Escape first (every dialog and anchored picker dismisses on it),
 * then the layer's own close control. Best-effort by design — a layer that
 * stays open is caught by `gotoCensusPage`'s count and costs one navigation,
 * never a leaked measurement. The inline `selectable-card` specimen has no
 * close path and is the section's last row; the count handles it the same way.
 */
async function closeSpecimenLayer(page: Page, layer: string): Promise<void> {
    const target = page.locator(layer).first();
    const gone = () =>
        target
            .waitFor({ state: "hidden", timeout: 1_500 })
            .then(() => true)
            .catch(() => false);
    if ((await target.count()) === 0) return;
    // The census page's own reset first (`overlay-specimens.tsx`, issue
    // #4687): one seam every specimen section renders while a specimen is
    // open. `dispatchEvent`, not `click`: a modal specimen's backdrop sits
    // over the page and would intercept the pointer. Measured before the
    // seam: 9 of 31 rows kept their layer through Escape AND their own
    // footer (plates disabled until a choice), and 2 more navigated away on
    // the footer plate that closed them — 11 reloads per viewport.
    const seam = page.locator("[data-specimen-close]").first();
    if ((await seam.count()) > 0) {
        await seam.dispatchEvent("click").catch(() => {});
        if (await gone()) return;
    }
    // Not a section specimen (the GameDialog live demo): Escape, then its
    // close glyph.
    await page.keyboard.press("Escape");
    if (await gone()) return;
    const closer = target
        .locator(
            "[data-game-dialog-close], [data-action-sheet-close], button[aria-label='Close']"
        )
        .first();
    if ((await closer.count()) > 0) {
        await closer.click({ timeout: 1_500 }).catch(() => {});
        await gone();
    }
}

/** One `dlg-*` row: open the specimen page, press its opener, measure the
 *  layer it mounted. The entries are the design-system route's, as every
 *  other row on that page: the section lives inside it. The row is SCOPED by
 *  its `specimen` section and its mount, not by those entries (issue #4913). */
function dialogSpecimenSurface(
    section: DialogSpecimenSection,
    spec: DialogSpecimen
): Surface {
    return {
        id: `${section.idPrefix}-${spec.slug}`,
        entries: [
            "src/routes/admin/admin-layout.route.tsx",
            "src/routes/design-system.route.tsx",
        ],
        label: `${section.title} — ${spec.label} (/admin/design-system § ${section.index})`,
        asserts: [spec.layerAssert, spec.entry],
        mounts: [`src/components/${spec.module}`],
        specimen: { section: section.module },
        ...(spec.cards ? { cards: true } : {}),
        faceScope: spec.layer,
        settleTargets: [spec.layer],
        async cleanup(page) {
            await closeSpecimenLayer(page, spec.layer);
        },
        async walk(page, ctx) {
            await gotoCensusPage(page, ctx);
            const opener = page
                .locator(`[${section.seam}="${spec.slug}"]`)
                .first();
            try {
                await opener.waitFor({ state: "visible", timeout: 10_000 });
            } catch {
                throw new Unreachable(
                    `/admin/design-system rendered no \`${section.seam}\` opener for "${spec.slug}"`
                );
            }
            await opener.scrollIntoViewIfNeeded({ timeout: STEP_TIMEOUT });
            await opener.click({ timeout: STEP_TIMEOUT });
            // Park the pointer OFF the layer before measuring. The dialog
            // mounts centred, i.e. under the cursor the click left behind,
            // and a card tile under the pointer opens the hover CARD PREVIEW
            // over the dialog — measured: `dlg-discard-cost` and
            // `dlg-cast-exile-cost` broke `cardsSquare` at 390x844x3 on the
            // preview's art crop, which is a different surface's element and
            // a different surface's row.
            await page.mouse.move(2, 2);
            if (!(await visible(page, spec.layer, STEP_TIMEOUT))) {
                throw new Unreachable(
                    `the "${spec.slug}" specimen opened no \`${spec.layer}\` layer within 8s — an import that renders nothing is not a specimen`
                );
            }
            // An inline specimen mounts below the opener grid, possibly off
            // screen; a fixed overlay is already on it, and this is a no-op.
            await page
                .locator(spec.layer)
                .first()
                .scrollIntoViewIfNeeded({ timeout: STEP_TIMEOUT });
            await settle(page, [spec.layer]);
        },
    };
}

/*
 * ── The lobby, deck and banlist LAYERS (issue #4421) ──────────────────────
 *
 * A slice of the coverage census's debt (issue #4402). Eleven overlays around
 * the lobby and the deck surfaces were measured at no viewport, and most of
 * them sit INSIDE pages the lane already walks: `lobby`, `deck-builder` and
 * `deck-detail` measure the page, never the layer a control on it opens. Each
 * row below walks to that control, presses it, and ENDS on the open layer — so
 * the probe photographs it and the row's `mounts` claim is a measurement, not
 * a reachability argument.
 *
 * Nothing here presses a layer's own action. Three of them are DESTRUCTIVE
 * confirms (`Delete "…"?` twice, `Concede match?` once) and every walk stops
 * on the open dialog; the next surface's `goto` is a full navigation, which
 * drops the layer with nothing submitted. The delete confirms open over the
 * deck the lane's account OWNS (`LANE_DECK_NAME`, seeded at bootstrap by
 * `lane-account.ts`), never a preset — one mis-scoped click there would
 * delete a row every account on the deployment plays with.
 */

/** The lane's own deck, at `/decks/<id><suffix>`. */
function laneDeckPath(ctx: WalkContext, suffix = ""): string {
    if (!ctx.laneDeckId) {
        throw new Unreachable(
            `the lane account owns no deck (\`${LANE_DECK_NAME}\` is seeded at bootstrap by lane-account.ts) — read that run's bootstrap output`
        );
    }
    return `/decks/${ctx.laneDeckId}${suffix}`;
}

/** Walk /play/constructed to the Bot deck step (step 5): Arena, Bot, Freeform,
 *  a deck. Shared by the `match-setup` surfaces. */
async function reachBotDeckStep(page: Page, ctx: WalkContext): Promise<void> {
    await openFreshSetupFlow(page, ctx);
    // Four answers at most; the slack absorbs a read that lands
    // before the rail re-renders.
    for (let i = 0; i < 8; i++) {
        const step = await currentSetupStep(page);
        if (step === "opponentDeck") break;
        if (step === "mode") await chooseSetup(page, "Arena");
        else if (step === "opponent") await chooseSetup(page, "Bot");
        else if (step === "format") {
            await chooseSetup(page, "Freeform");
            await confirmSetupStep(page);
        } else if (step === "myDeck") await pickPlayableDeck(page);
        else {
            throw new Unreachable(
                `the setup flow opened on an unexpected step: ${step}`
            );
        }
    }
    const mirror = '[data-setup-choice="mirror"]';
    if (!(await visible(page, mirror, STEP_TIMEOUT))) {
        throw new Unreachable(
            "Arena → Bot → Freeform → a deck did not open the Bot deck step"
        );
    }
    await settle(page);
}

/**
 * Press the VISIBLE button named exactly `name`, optionally inside `scope`.
 *
 * By role and exact name, never `:text-is()`: `ActionButton` wraps its label
 * in a `<span>`, so a text selector matches the span and never the button
 * (the `CONFIRM_CONCEDE` note above). And `visible` because the deck builder
 * renders several of its controls TWICE — `SaveDeckBar` off a phone and
 * `DeckBottomBar` in portrait, a header `Stats` and its compact twin — with
 * one of each pair hidden at any given viewport.
 */
async function pressNamed(
    page: Page,
    name: string,
    what: string,
    scope?: string
): Promise<void> {
    const root = scope ? page.locator(scope) : page;
    const target = root
        .getByRole("button", { name, exact: true })
        .filter({ visible: true })
        .first();
    try {
        await target.waitFor({ state: "visible", timeout: STEP_TIMEOUT });
    } catch {
        throw new Unreachable(
            `${what}: no visible \`${name}\` button within 8s`
        );
    }
    try {
        await target.click({ timeout: STEP_TIMEOUT });
    } catch (err) {
        throw new Unreachable(
            `${what}: \`${name}\` was visible but could not be clicked: ${(err as Error).message.split("\n")[0]}`
        );
    }
}

/** Press one of a surface's contextual-bar actions, wherever the viewport put
 *  it: inline on the bar (or on the surface's own bottom bar), else behind the
 *  bar's `More`, where `AppContextBar` folds them on a phone (issue #11655).
 *
 *  Waits on EITHER first: asking `isVisible` for the action straight after a
 *  navigation reads a page that has not mounted its bar yet as a folded one. */
async function pressBarAction(
    page: Page,
    name: string,
    what: string
): Promise<void> {
    const named = (n: string) =>
        page.getByRole("button", { name: n, exact: true });
    try {
        await named(name)
            .or(named("More"))
            .filter({ visible: true })
            .first()
            .waitFor({ state: "visible", timeout: STEP_TIMEOUT });
    } catch {
        throw new Unreachable(
            `${what}: neither \`${name}\` nor \`More\` was visible within 8s`
        );
    }
    // The bar's actions are portaled into it a commit after the bar itself.
    await settle(page);
    if (!(await named(name).filter({ visible: true }).first().isVisible())) {
        await pressNamed(page, "More", what);
    }
    await pressNamed(page, name, what);
}

/** Wait for the layer a press opened, park the pointer off it, settle on it.
 *
 *  `name` is the layer's accessible name (a GameDialog's title, a
 *  the bottom sheet's `aria-label`): given, the wait is on THAT dialog, so a
 *  different layer opening in its place is Unreachable rather than measured.
 *  The pointer moves for the reason `boardDialogSurface` gives: a dialog
 *  mounts centred, under the cursor the click left behind, and a card tile
 *  under the pointer opens the hover preview over the layer being measured. */
async function settleOnLayer(
    page: Page,
    layer: string,
    what: string,
    name?: string
): Promise<void> {
    await page.mouse.move(2, 2);
    const target = name
        ? page.getByRole("dialog", { name, exact: true })
        : page.locator(layer);
    try {
        await target
            .first()
            .waitFor({ state: "visible", timeout: STEP_TIMEOUT });
    } catch {
        throw new Unreachable(
            `${what} opened no ${name ? `dialog named "${name}"` : `\`${layer}\` layer`} within 8s`
        );
    }
    await settle(page, [layer]);
}

export const SURFACES: readonly Surface[] = [
    {
        id: "auth-sign-in",
        entries: ["src/routes/lobby.route.tsx"],
        label: "Sign in (signed out, /)",
        preAuth: true,
        // The screen every user meets first: the two fields, the submit, and
        // the two ways out of it. Addressed by role+name wherever the control
        // HAS a name a user could read — `input[type=password]` maps to no
        // ARIA role, which is why the password field carries a declared seam
        // instead (`data-auth-password`, `src/components/auth/auth-form.tsx`).
        asserts: [
            {
                label: "email field",
                locator: { role: "textbox", name: "Email" },
                check: "reachable",
            },
            {
                label: "password field",
                locator: { selector: "[data-auth-password]" },
                check: "reachable",
            },
            {
                label: "Sign In submit",
                locator: { role: "button", name: "Sign In" },
                check: "reachable",
            },
            {
                label: "Sign In submit contrast",
                locator: { role: "button", name: "Sign In" },
                check: "contrast",
            },
            {
                label: "sign-up entry",
                locator: { role: "button", name: "No account? Sign up" },
                check: "reachable",
            },
            {
                label: "password-reset entry",
                locator: { role: "button", name: "Forgot password?" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, "/");
            if (!(await visible(page, "input[type=email]", 15_000))) {
                throw new Unreachable(
                    "the app root did not render the sign-in form — is this context already signed in?"
                );
            }
        },
    },
    {
        id: "auth-forgot-password",
        entries: ["src/routes/lobby.route.tsx"],
        label: "Password reset, step 1 (signed out, / → Forgot password?)",
        preAuth: true,
        // Step 1 is the whole walked screen (step 2 needs a real OTP — see the
        // walk below): the address field, the submit, and the way back.
        asserts: [
            {
                label: "email field",
                locator: { role: "textbox", name: "Email" },
                check: "reachable",
            },
            {
                label: "Send Code submit",
                locator: { role: "button", name: "Send Code" },
                check: "reachable",
            },
            {
                label: "back to sign in",
                locator: { role: "button", name: "Back to sign in" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, "/");
            if (!(await visible(page, "input[type=email]", 15_000))) {
                throw new Unreachable(
                    "the app root did not render the sign-in form — is this context already signed in?"
                );
            }
            if (
                !(await clickIfVisible(
                    page,
                    "button:has-text('Forgot password')"
                ))
            ) {
                throw new Unreachable(
                    "no `Forgot password?` control on the sign-in screen"
                );
            }
            if (!(await visible(page, "button:has-text('Send Code')", 6000))) {
                throw new Unreachable(
                    "`Forgot password?` did not swap in the reset form"
                );
            }
            await settle(page);
            // STEP 2 (code + new password) is NOT walked: reaching it needs a
            // live `flow: "reset"` round-trip, which mints a real OTP and
            // spends a real Resend send on every viewport of every run. The
            // step-2 layout is covered by
            // `src/components/auth/__tests__/forgot-password-form.test.tsx`
            // for behaviour and by a hand-driven CDP pass for layout — see
            // `docs/guides/ui-runbooks.md`.
        },
    },
    {
        id: "lobby",
        entries: ["src/routes/lobby.route.tsx"],
        label: "Lobby home (/)",
        /**
         * The lobby home (PRD #5334, issue #5344): Play's two tiles, Your
         * Tables, and the Decks section's controls — every entry point the
         * runbook names (`docs/guides/ui-runbooks.md` § Lobby home).
         *
         * Last Match is NOT promised: it renders only while the context
         * remembers a setup that can be replayed, which depends on what an
         * earlier walk in the same context left in storage — a promise that
         * holds half the time is a promise about neither state. Nor is a Your
         * Tables tile: the lane's account is seated wherever its own game
         * walks left it.
         *
         * `reachable`, not `visible`, for the controls: the home scrolls, and
         * what matters is that a gesture gets there.
         */
        asserts: [
            {
                label: "play: Constructed",
                locator: { selector: '[data-home-play="constructed"]' },
                check: "reachable",
            },
            {
                label: "play: Limited",
                locator: { selector: '[data-home-play="limited"]' },
                check: "reachable",
            },
            {
                label: "Your Tables",
                locator: { selector: '[data-home-section="tables"]' },
                check: "visible",
            },
            {
                label: "decks: Format rail",
                locator: { role: "radiogroup", name: "Format" },
                check: "reachable",
            },
            {
                label: "decks: search",
                locator: { role: "searchbox", name: "Search decks or cards" },
                check: "reachable",
            },
            {
                label: "decks: New Deck",
                locator: { role: "button", name: "+ New Deck" },
                check: "reachable",
            },
            {
                label: "decks: New Deck contrast",
                locator: { role: "button", name: "+ New Deck" },
                check: "contrast",
            },
            {
                label: "decks: first tile",
                locator: { selector: "[data-home-deck]" },
                check: "reachable",
            },
            // One element at any viewport, never two: the profile lives in the
            // header band above a portrait phone and in the bottom nav's `Me`
            // popover on one (`app-shell.tsx` renders exactly one of the two
            // bands), and both carry the seam.
            {
                label: "profile menu entry",
                locator: { selector: "[data-profile-entry]" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, "/");
            if (!(await visible(page, '[data-home-section="decks"]', 10_000))) {
                throw new Unreachable(
                    "the lobby home rendered no Decks section"
                );
            }
        },
    },
    {
        id: "match-setup-join-by-code",
        // The dialog is still open at measurement — the walk ends on it
        // (issue #4421; moved from the retired lobby Loadout to the setup
        // flow's Table step by issue #5344).
        mounts: ["src/components/lobby/join-by-code-dialog.tsx"],
        entries: ["src/routes/match-setup.route.tsx"],
        label: "Join by code dialog (/play/constructed \u2192 Arena \u2192 Join a table \u2192 Join by code)",
        // The code-entry step of joining someone else's table (issue #2649):
        // the field the code goes in and the plate that leaves. `Join table`
        // is deliberately NOT promised — it is disabled until a code is typed,
        // and this walk types none.
        asserts: [
            {
                label: "dialog: Join by code",
                locator: { role: "dialog", name: "Join by code" },
                check: "visible",
            },
            {
                label: "Join code field",
                locator: { role: "textbox", name: "Join code" },
                check: "reachable",
            },
            {
                label: "dialog Cancel",
                locator: { role: "button", name: "Cancel" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await openFreshSetupFlow(page, ctx);
            await chooseSetup(page, "Arena");
            await chooseSetup(page, "Join a table");
            await pressNamed(
                page,
                "Join by code",
                "the setup flow's Table step"
            );
            await settleOnLayer(
                page,
                "[role=dialog]",
                "`Join by code`",
                "Join by code"
            );
        },
    },
    {
        id: "deck-builder",
        cards: true,
        entries: ["src/routes/deck-builder.route.tsx"],
        label: "Constructed deck builder (/decks/create)",
        /**
         * EVERY ENTRY POINT THE BUILDER'S RUNBOOK NAMES (`docs/guides/ui-runbooks.md`
         * § Lobby, deck builder and the Limited list): the way cards get IN
         * (Import), the two zones they land in, the source they are dragged
         * from, and the save surface — the name field and Done.
         *
         * Import is pressed by the WALK, not promised below: a phone folds it
         * into the contextual bar's `More` (issue #11655), so what every
         * viewport renders on the settled screen is `More`, and a viewport
         * that cannot get to Import prints UNWALKED.
         *
         * A PROMISE HOLDS AT ALL FIVE VIEWPORTS OR IT IS NOT ONE. That is the
         * constraint shaping every list below, because an assertion carries no
         * viewport condition: it is evaluated at each of the five and any cell
         * can red the run. The builder's save surface is two different
         * components — `SaveDeckBar` off a phone, `DeckBottomBar` in portrait
         * (`deck-builder-shell.tsx` swaps them, it does not stack them) — so
         * the promises here name what BOTH render: a "Deck name" field and a
         * Done plate. Issue #3650 gave `SaveDeckBar`'s field the explicit
         * `aria-label` its portrait twin already had, so the two are addressed
         * by one rule rather than by an accname fallback on one side.
         *
         * The `contrast` promise points at Done: enabled, with text, in the
         * state this walk measures — axe's `color-contrast` rule skips a
         * disabled control, and a promise that cannot fail is the thing this
         * mechanism exists to replace.
         */
        asserts: [
            {
                label: "overflow menu",
                locator: { role: "button", name: "More" },
                check: "reachable",
            },
            {
                label: "deck name field",
                locator: { role: "textbox", name: "Deck name" },
                check: "reachable",
            },
            {
                label: "primary action: Done",
                locator: { role: "button", name: "Done" },
                check: "reachable",
            },
            {
                label: "Maindeck pane",
                locator: { selector: '[data-deck-pane="maindeck"]' },
                check: "visible",
            },
            {
                label: "Sideboard pane",
                locator: { selector: '[data-deck-pane="sideboard"]' },
                check: "visible",
            },
            // The constructed builder's third pane — the card search results
            // the other two are filled FROM. The Limited builder has no source
            // panel (its cards come from a dealt Pool), which is why its own
            // list below promises only two panes.
            {
                label: "Card source pane",
                locator: { selector: '[data-deck-pane="source"]' },
                check: "visible",
            },
            {
                label: "Done contrast",
                locator: { role: "button", name: "Done" },
                check: "contrast",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, "/decks/create");
            if (!(await visible(page, "input, button", 10_000))) {
                throw new Unreachable("the deck builder rendered no controls");
            }
            // Issue #2671: this walk used to leave both zones empty, which hid
            // a regression class from the probe entirely — `starved` can only
            // fire once a real card TILE exists to compare a shrunk port
            // against (`scripts/ui-gate/probe.js`), and an empty zone has no
            // tile. Importing a tiny decklist seeds both zones without a drag
            // simulation (the same `Import` entry point a player uses).
            const DIALOG_TEXTAREA = '[role="dialog"] textarea';
            const DIALOG_PREVIEW =
                "[role=\"dialog\"] button:has-text('Preview')";
            const DIALOG_CONFIRM = "[role=\"dialog\"] button:has-text('Add ')";
            await pressBarAction(page, "Import", "the deck builder");
            if (!(await visible(page, DIALOG_TEXTAREA, STEP_TIMEOUT))) {
                throw new Unreachable(
                    "the Import decklist dialog did not open"
                );
            }
            // Every card in this builder renders as a member of an OVERLAID
            // Column pile (ADR 0075, `deck-column-pile.tsx`), stacked
            // whenever 2+ cards share a grouping bucket — by design, not a
            // defect, and orthogonal to this issue. A decklist with any
            // duplicate name or two cards of the same mana value would stack
            // a pile and paint the probe's centre-point occlusion check on
            // ITS OWN buried tiles, noise this fixture has no reason to
            // carry. Every line below is both a UNIQUE name and its own
            // distinct mana value (one basic land total, so the "Lands" pile
            // never gets a second member either) — no two cards this walk
            // adds can ever land in the same pile.
            await page
                .locator(DIALOG_TEXTAREA)
                .fill(
                    "Deck\n1 Forest\n1 Llanowar Elves\n1 Grizzly Bears\n\nSideboard\n1 Shivan Dragon\n1 Circle of Protection: Red"
                );
            if (!(await clickIfVisible(page, DIALOG_PREVIEW, STEP_TIMEOUT))) {
                throw new Unreachable(
                    "the Import dialog's Preview button never enabled"
                );
            }
            if (!(await visible(page, DIALOG_CONFIRM, STEP_TIMEOUT))) {
                throw new Unreachable(
                    "the pasted decklist resolved no cards to import"
                );
            }
            await page.locator(DIALOG_CONFIRM).first().click({
                timeout: STEP_TIMEOUT,
            });
            await settle(page);
            // Issue #2671 review round 2 MUST-FIX: this capture used to sit
            // AFTER the "2/15" assertion below, so the one remaining throw
            // site in this walk (the sideboard check) left
            // `ctx.lastCreatedDeckName` unset — the one thing `cleanup()`
            // needs to find and delete the row — and `index.ts`'s cleanup
            // call (now always invoked, happy path or not — see the
            // `measure()` fix) had nothing to act on. The name is unrelated
            // to whether the import verifies: it is `nextDeckName()`'s
            // sequential "Deck N", computed client-side from the deck list at
            // MOUNT (`deck-builder.tsx:268`, `src/lib/userDecks.ts`), before
            // this walk ever opens the Import dialog — reading it here, right
            // after the confirm click, is no less accurate than reading it
            // after the sideboard check, and it moves the capture ahead of
            // every throw site that follows the import.
            //
            // The import above just tripped `useDeckWorkspace`'s autosave
            // (`useDeckWorkspace.ts`), which means a real `userDecks` row now
            // exists (or will, once `cleanup()` navigates away and the
            // flush-on-unmount fires).
            ctx.lastCreatedDeckName = await page
                .locator('input[placeholder="Deck name"]')
                .first()
                .inputValue()
                .catch(() => undefined);
            // "2/15" is this walk's own fixed decklist (Shivan Dragon +
            // Circle of Protection: Red) — a specific count, not just any
            // digit, so this fails loudly if the import silently dropped a
            // card instead of leaving the Sideboard genuinely empty.
            if (!(await visible(page, "text=/2\\/15/", STEP_TIMEOUT))) {
                throw new Unreachable(
                    "the Sideboard still reads empty after importing — the fixture card names may no longer resolve"
                );
            }
        },
        async cleanup(page, ctx) {
            const name = ctx.lastCreatedDeckName;
            if (!name) return;
            ctx.lastCreatedDeckName = undefined;
            // Navigating away unmounts the builder, which is what flushes a
            // still-pending autosave (`useDeckWorkspace`'s flush-on-unmount)
            // — the same mechanism that created the row, now guaranteed to
            // have run before the delete below looks for it.
            await goto(page, ctx, "/");
            const menuSelector = `button[aria-label="More actions for ${name}"]`;
            if (!(await visible(page, menuSelector, STEP_TIMEOUT))) {
                // Nothing to clean up — the row never landed (e.g. the
                // autosave lost a race with something else entirely).
                return;
            }
            await page.locator(menuSelector).first().click();
            const deleteItem = '[role="menuitem"]:has-text("Delete")';
            if (!(await clickIfVisible(page, deleteItem, STEP_TIMEOUT))) return;
            const confirmDelete = '[role="dialog"] button:has-text("Delete")';
            if (!(await clickIfVisible(page, confirmDelete, STEP_TIMEOUT))) {
                return;
            }
            await settle(page);
        },
    },
    {
        id: "deck-builder-import",
        // The import dialog, open with a PREVIEW at measurement (issue #4421).
        // The `deck-builder` row opens the same dialog and confirms through it
        // — this one stops on it, after the preview has filled the body.
        mounts: ["src/components/lobby/deck-builder/deck-import-dialog.tsx"],
        entries: ["src/routes/deck-builder.route.tsx"],
        label: "Deck builder \u2014 Import decklist, previewed (/decks/create \u2192 Import \u2192 Preview)",
        // The dialog, the confirm plate the preview arms (its count is this
        // walk's own five-line decklist), and the exit.
        asserts: [
            {
                label: "dialog: Import decklist",
                locator: { role: "dialog", name: "Import decklist" },
                check: "visible",
            },
            {
                label: "confirm: Add 5 cards",
                locator: { role: "button", name: "Add 5 cards" },
                check: "reachable",
            },
            {
                label: "dialog Cancel",
                locator: { role: "button", name: "Cancel" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, "/decks/create");
            await pressBarAction(page, "Import", "the deck builder");
            const textarea = '[role="dialog"] textarea';
            if (!(await visible(page, textarea, STEP_TIMEOUT))) {
                throw new Unreachable(
                    "the Import decklist dialog did not open"
                );
            }
            // The `deck-builder` row's own fixture, for the reason it gives:
            // five unique names, five distinct mana values. Never confirmed —
            // an import would trip the builder's autosave and write a deck.
            await page
                .locator(textarea)
                .fill(
                    "Deck\n1 Forest\n1 Llanowar Elves\n1 Grizzly Bears\n\nSideboard\n1 Shivan Dragon\n1 Circle of Protection: Red"
                );
            await pressNamed(
                page,
                "Preview",
                "the Import dialog",
                "[role=dialog]"
            );
            await settleOnLayer(
                page,
                "[role=dialog]",
                "the Import dialog's Preview",
                "Import decklist"
            );
        },
    },
    {
        id: "deck-builder-banlist",
        // The Format's official banlist, open at measurement (issue #4421).
        mounts: ["src/components/lobby/deck-builder/deck-banlist-panel.tsx"],
        entries: ["src/routes/deck-builder.route.tsx"],
        label: "Deck builder \u2014 Official banlist (/decks/create?format=premodern \u2192 Banlist)",
        // Premodern because `DeckBanlistPanel` renders nothing for a Format
        // with no DB-backed banlist (`isBanlistFormatId`), and a new deck's
        // Format is whatever `?format=` seeds. The list is deployment data,
        // so the promise is the frame, not a row count.
        asserts: [
            {
                label: "dialog: Official banlist",
                locator: { role: "dialog", name: "Official banlist" },
                check: "visible",
            },
            {
                label: "dialog close control",
                locator: { selector: "[data-game-dialog-close]" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, "/decks/create?format=premodern");
            await pressNamed(page, "Banlist", "the Premodern deck builder");
            await settleOnLayer(
                page,
                "[role=dialog]",
                "`Banlist`",
                "Official banlist"
            );
        },
    },
    {
        id: "deck-builder-printing-picker",
        cards: true,
        // The visual printing picker, open at measurement (issue #4122): a
        // result cell's footer opens a GameDialog grid of the card's printing
        // images, with the Set text filter and the kind chips above it. The
        // printings beyond the catalogue's are `cardPrints` deployment data,
        // so the promise is the frame and its filter, not a tile count —
        // the catalogue's own printing always renders one tile.
        mounts: ["src/components/lobby/deck-builder/printing-picker.tsx"],
        entries: ["src/routes/deck-builder.route.tsx"],
        label: "Deck builder \u2014 printing picker (/decks/create \u2192 search Lightning Bolt \u2192 its printing button)",
        asserts: [
            {
                label: "dialog: Lightning Bolt",
                locator: { role: "dialog", name: "Lightning Bolt" },
                check: "visible",
            },
            {
                label: "Set text filter",
                locator: { role: "searchbox", name: "Filter by set" },
                check: "reachable",
            },
            {
                label: "dialog close control",
                locator: { selector: "[data-game-dialog-close]" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, "/decks/create");
            const search = page
                .getByRole("textbox", { name: "Search cards" })
                .filter({ visible: true })
                .first();
            try {
                await search.waitFor({
                    state: "visible",
                    timeout: STEP_TIMEOUT,
                });
            } catch {
                throw new Unreachable(
                    "the deck builder showed no `Search cards` field within 8s"
                );
            }
            await search.fill("Lightning Bolt");
            // This row measures the DIALOG — a centred portal, independent of
            // the pane its trigger sits in; the trigger is a real click at all
            // five viewports (issue #5316 gave the source pane a height floor).
            const trigger = page
                .getByRole("button", {
                    name: "Choose printing of Lightning Bolt",
                    exact: true,
                })
                .first();
            try {
                await trigger.waitFor({
                    state: "attached",
                    timeout: STEP_TIMEOUT,
                });
            } catch {
                throw new Unreachable(
                    "the deck builder's search results: no `Choose printing of Lightning Bolt` button within 8s"
                );
            }
            await pressNamed(
                page,
                "Choose printing of Lightning Bolt",
                "the deck builder's search results"
            );
            await settleOnLayer(
                page,
                "[role=dialog]",
                "the printing button",
                "Lightning Bolt"
            );
        },
    },
    {
        id: "deck-builder-filters",
        // The card filters, open at measurement (issue #4421). VIEWPORT-SPLIT
        // by design (issue #2585), like `draft-pool-peek`: on a phone
        // `DeckFiltersButton` opens its bottom sheet — the censused layer this
        // row claims — and on anything roomier the same controls in an
        // anchored popover, which the census does not count. The claim is
        // therefore "measured where it exists", the granularity `mounts`
        // documents.
        mounts: ["src/components/lobby/deck-builder/deck-filters-button.tsx"],
        entries: ["src/routes/deck-builder.route.tsx"],
        label: "Deck builder \u2014 card filters open (/decks/create \u2192 Filters)",
        // Controls INSIDE the panel, never the panel's frame: the frame is a
        // sheet on the phone viewports and a popover on the rest, while the
        // colour filters are the same nodes in both — the one promise that
        // holds at all five.
        asserts: [
            {
                label: "filter: Colorless",
                locator: { role: "button", name: "Colorless" },
                check: "reachable",
            },
            {
                label: "filter: Color R",
                locator: { role: "button", name: "Color R" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, "/decks/create");
            await pressNamed(page, "Filters", "the deck builder");
            const sheet = "[data-filters-sheet]";
            const layer = (await visible(page, sheet, 2000))
                ? sheet
                : "[data-filters-popover]";
            await settleOnLayer(page, layer, "`Filters`");
        },
    },
    {
        id: "deck-builder-basics",
        cards: true,
        // The basic-lands sheet, open at measurement where the layout folds
        // the bar into it (issue #4421). VIEWPORT-SPLIT, three regimes
        // (`deck-builder-shell.tsx`): portrait opens `DeckBasicsSheet` from
        // the bottom bar's `Lands`, the source-dock layout from its own `Add
        // Basic`, and every other viewport paints the bar INLINE — where the
        // bar is part of the page this row still measures.
        mounts: ["src/components/deckbuilder/deck-basics-sheet.tsx"],
        entries: ["src/routes/deck-builder.route.tsx"],
        label: "Deck builder \u2014 basic lands (/decks/create \u2192 Lands)",
        // A stepper INSIDE the bar, the same node in the sheet and inline —
        // the one promise that holds in all three regimes.
        asserts: [
            {
                label: "basics stepper: Add one Island",
                locator: { role: "button", name: "Add one Island" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, "/decks/create");
            const stepper = '[aria-label="Add one Island"]';
            let opener: string | null = null;
            // An OPENER, never the fold below: since the fold's `▾` glyph
            // became an icon (issue #11632) its name is a bare `Add Basic`
            // too, the source dock's trigger's own (issue #12663). The fold
            // is a disclosure and carries `aria-expanded`; an opener does not.
            for (const name of ["Lands", "Add Basic"]) {
                const count = await page
                    .getByRole("button", { name, exact: true })
                    .and(page.locator(":not([aria-expanded])"))
                    .filter({ visible: true })
                    .count();
                if (count > 0) {
                    opener = name;
                    break;
                }
            }
            const sheet = "[data-basics-sheet]";
            if (opener !== null) {
                await pressNamed(page, opener, "the deck builder");
                if (!(await visible(page, sheet, STEP_TIMEOUT))) {
                    throw new Unreachable(
                        `\`${opener}\` opened no basic-lands sheet within 8s`
                    );
                }
            }
            // On compact chrome the bar folds its steppers behind its own
            // `Add Basic` disclosure (`CompactChromeDisclosure`, issue
            // #2511) — inside the sheet as much as inline — so the steppers
            // this row promises are one more press away there.
            if (!(await visible(page, stepper, 2000))) {
                await pressNamed(
                    page,
                    "Add Basic",
                    "the basics bar's fold",
                    opener === null ? undefined : sheet
                );
            }
            if (!(await visible(page, stepper, STEP_TIMEOUT))) {
                throw new Unreachable(
                    "the deck builder's basics bar showed no steppers"
                );
            }
            if (opener === null) {
                // The inline regime: nothing to open, the bar is on the page.
                await settle(page, [stepper]);
                return;
            }
            await settleOnLayer(page, sheet, `\`${opener}\``, "Basic lands");
        },
    },
    {
        id: "deck-builder-columns",
        // The Zone's Columns sheet, open at measurement (issue #3677).
        // VIEWPORT-SPLIT like `deck-builder-filters`: the `Columns` trigger
        // (inside the `View` fold on a phone) exists on the coarse surfaces
        // only; a fine pointer keeps the per-Column glyphs, so the claim is
        // "measured where it exists".
        //
        // Walked over the lane's OWN deck (issue #11778): an empty Zone
        // renders no zone controls at all (`deck-zone-surface.tsx`'s
        // `isEmpty` branch), so `/decks/create` has no `Columns` trigger and
        // no `Add Maindeck column` to press. Its Maindeck's tiles print card
        // faces, hence `cards`.
        cards: true,
        mounts: ["src/components/deckbuilder/zone-columns-sheet.tsx"],
        entries: ["src/routes/deck-builder.route.tsx"],
        label: `Deck builder \u2014 Zone columns sheet (/decks/<${LANE_DECK_NAME}>/edit \u2192 Columns)`,
        // The new-column input, the same accessible name in the sheet's
        // footer and in the inline control a fine pointer opens.
        asserts: [
            {
                label: "columns: new column name",
                locator: { role: "textbox", name: "New Maindeck column name" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, laneDeckPath(ctx, "/edit"));
            const sheet = "[data-columns-sheet]";
            const trigger = page
                .getByRole("button", { name: /^Manage .* columns$/ })
                .filter({ visible: true })
                .first();
            if (!(await trigger.isVisible())) {
                const fold = page
                    .getByRole("button", { name: /^View/ })
                    .filter({ visible: true })
                    .first();
                if (await fold.isVisible()) {
                    await fold.click({ timeout: STEP_TIMEOUT });
                }
            }
            if (!(await trigger.isVisible())) {
                // A fine pointer renders no trigger: open the inline add.
                await pressNamed(
                    page,
                    "Add Maindeck column",
                    "the Maindeck zone header"
                );
                await settle(page, ['[aria-label="New Maindeck column name"]']);
                return;
            }
            await trigger.click({ timeout: STEP_TIMEOUT });
            if (!(await visible(page, sheet, STEP_TIMEOUT))) {
                throw new Unreachable(
                    "`Columns` opened no columns sheet within 8s"
                );
            }
            await settleOnLayer(page, sheet, "`Columns`");
        },
    },
    {
        id: "deck-builder-zone-colors",
        // The Zone colour filter sheet, open at measurement (issue #3678).
        // VIEWPORT-SPLIT like `deck-builder-columns`: the `Colors` trigger
        // (inside the `View` fold on a phone) exists on the coarse surfaces
        // only; a fine pointer keeps the five inline toggles, so the claim is
        // "measured where it exists".
        //
        // Walked over the lane's OWN deck, like `deck-builder-columns` and
        // for its reason (issue #11778): an empty Zone has no colour toggles
        // and no `Colors` trigger.
        cards: true,
        mounts: ["src/components/deckbuilder/zone-color-filter-sheet.tsx"],
        entries: ["src/routes/deck-builder.route.tsx"],
        label: `Deck builder \u2014 Zone colour filter sheet (/decks/<${LANE_DECK_NAME}>/edit \u2192 Colors)`,
        // The same accessible name in the sheet and on the inline toggle.
        asserts: [
            {
                label: "zone colours: Maindeck colour R",
                locator: { role: "button", name: "Maindeck colour R" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, laneDeckPath(ctx, "/edit"));
            const sheet = "[data-color-filter-sheet]";
            const trigger = page
                .getByRole("button", { name: /^Maindeck colour filter: / })
                .filter({ visible: true })
                .first();
            if (!(await trigger.isVisible())) {
                const fold = page
                    .getByRole("button", { name: /^View/ })
                    .filter({ visible: true })
                    .first();
                if (await fold.isVisible()) {
                    await fold.click({ timeout: STEP_TIMEOUT });
                }
            }
            if (!(await trigger.isVisible())) {
                // A fine pointer renders no trigger: the inline toggles stand.
                await settle(page, ['[aria-label="Maindeck colour R"]']);
                return;
            }
            await trigger.click({ timeout: STEP_TIMEOUT });
            if (!(await visible(page, sheet, STEP_TIMEOUT))) {
                throw new Unreachable(
                    "`Colors` opened no colour filter sheet within 8s"
                );
            }
            await settleOnLayer(page, sheet, "`Colors`");
        },
    },
    {
        id: "deck-builder-stats",
        // The Stats dialog over the lane's own deck, open at measurement
        // (issue #4421) — a real Maindeck, so the curve, the pips and the type
        // band all paint.
        mounts: ["src/components/deckbuilder/deck-stats-dialog.tsx"],
        entries: ["src/routes/deck-builder.route.tsx"],
        label: `Deck builder \u2014 Deck Statistics (/decks/<${LANE_DECK_NAME}>/edit \u2192 Stats)`,
        asserts: [
            {
                label: "dialog: Deck Statistics",
                locator: { role: "dialog", name: "Deck Statistics" },
                check: "visible",
            },
            {
                label: "section: Mana Curve",
                locator: { role: "heading", name: "Mana Curve" },
                check: "visible",
            },
            {
                label: "dialog close control",
                locator: { selector: "[data-game-dialog-close]" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, laneDeckPath(ctx, "/edit"));
            await pressBarAction(page, "Stats", "the deck builder");
            await settleOnLayer(
                page,
                "[role=dialog]",
                "`Stats`",
                "Deck Statistics"
            );
        },
    },
    {
        id: "deck-builder-delete-confirm",
        // `deck-builder.tsx`'s own inline confirm, open at measurement (issue
        // #4421). It exists only in user-EDIT mode — the route passes
        // `onDelete` nowhere else — hence the lane's own deck.
        mounts: ["src/components/lobby/deck-builder/deck-builder.tsx"],
        entries: ["src/routes/deck-builder.route.tsx"],
        label: `Deck builder delete confirm (/decks/<${LANE_DECK_NAME}>/edit \u2192 Delete)`,
        // The confirm and its safe exit; the destructive plate shares its
        // name with the save bar's opener behind the scrim (see
        // `deck-detail-delete-confirm`).
        asserts: [
            {
                label: "dialog: delete the lane deck",
                locator: {
                    role: "dialog",
                    name: `Delete "${LANE_DECK_NAME}"?`,
                },
                check: "visible",
            },
            {
                label: "dialog Cancel",
                locator: { role: "button", name: "Cancel" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, laneDeckPath(ctx, "/edit"));
            await pressNamed(page, "Delete", "the deck builder's save bar");
            await settleOnLayer(
                page,
                "[role=dialog]",
                "the save bar's Delete",
                `Delete "${LANE_DECK_NAME}"?`
            );
        },
    },
    {
        id: "deck-detail",
        cards: true,
        entries: ["src/routes/deck-detail.route.tsx"],
        label: "Deck detail (/decks/burn)",
        /**
         * The page's two exits: back to the lobby, and the primary plate that
         * makes this deck the active one (issue #2591's Edit/Play row).
         *
         * The plate is addressed by a SEAM, not by its name, and `visible`
         * rather than `reachable`, because it is the same control in two
         * states: it reads "Play" and is enabled until this deck is the
         * lobby's active one, then reads "Selected" and is `disabled`. Which
         * state this walk finds depends on what an EARLIER surface in the same
         * context left in `tolaria:selectedDeckId` (the walks no longer
         * select a deck, but a context can still carry one), so a role+name promise would name an element that exists only
         * half the time and an actionability check would assert the opposite
         * of a legitimate state. `data-deck-detail-play` holds across both.
         *
         * Edit and Delete are deliberately NOT promised: both are `undefined`
         * for a preset viewed by a non-admin (`deck-detail.route.tsx`), and
         * the lane's account is one.
         */
        asserts: [
            {
                label: "back to lobby",
                locator: { role: "button", name: "Back" },
                check: "reachable",
            },
            {
                label: "primary action: Play",
                locator: { selector: "[data-deck-detail-play]" },
                check: "visible",
            },
            {
                label: "back control contrast",
                locator: { role: "button", name: "Back" },
                check: "contrast",
            },
        ],
        async walk(page, ctx) {
            // `burn` is a canonical Premodern list
            // (`data/premodern-metagame-decks.json`) that `seed:preset --all`
            // writes into `presetDecks` on every deployment it seeds — the
            // nightly walk's fresh one included (issue #12435) — so the walk
            // needs no prior create step (issue #2591: curve + legality +
            // Edit/Play). `findDeckBySlug` (`src/lib/deckLookup.ts`) matches
            // `presetId === slug` exactly: the code-only `mono-red-burn` lived
            // on long-lived deployments alone, and the nightly walk could not
            // reach it.
            await goto(page, ctx, "/decks/burn");
            if (!(await visible(page, "h1:has-text('Sligh/Burn')", 10_000))) {
                throw new Unreachable(
                    "/decks/burn did not render the deck detail heading"
                );
            }
        },
    },
    {
        id: "deck-detail-delete-confirm",
        // `deck-detail.tsx`'s own inline confirm, open at measurement (issue
        // #4421), over the lane's own deck: `Delete` renders for a deck the
        // viewer may delete, and the walk never presses the confirm's plate.
        mounts: ["src/components/lobby/deck-detail.tsx"],
        entries: ["src/routes/deck-detail.route.tsx"],
        label: `Deck detail delete confirm (/decks/<${LANE_DECK_NAME}> \u2192 Delete)`,
        asserts: [
            {
                label: "dialog: delete the lane deck",
                locator: {
                    role: "dialog",
                    name: `Delete "${LANE_DECK_NAME}"?`,
                },
                check: "visible",
            },
            {
                label: "dialog Cancel",
                locator: { role: "button", name: "Cancel" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, laneDeckPath(ctx));
            if (
                !(await visible(
                    page,
                    `h1:has-text(${JSON.stringify(LANE_DECK_NAME)})`,
                    10_000
                ))
            ) {
                throw new Unreachable(
                    `the deck page did not render the \`${LANE_DECK_NAME}\` heading`
                );
            }
            await pressNamed(page, "Delete", "the deck page");
            await settleOnLayer(
                page,
                "[role=dialog]",
                "the deck page's Delete",
                `Delete "${LANE_DECK_NAME}"?`
            );
        },
    },
    {
        id: "join-table",
        // The invite antechamber in its JOINABLE state (issue #4670): the
        // run's HOST account opened an unlisted table at bootstrap
        // (`LANE_JOIN_TABLE_NAME`), so this lane — not seated there — gets the
        // `Join game` plate and the deck picker, not the "Can't join game"
        // error panel a lane-hosted table would show its own host. Unlisted,
        // so no other lane's `lobby` measures it. The walk picks the lane's
        // own deck (`LANE_DECK_NAME`, a freeform row the format filter keeps)
        // — client state only, it writes nothing — so the `Join game` plate
        // is live, and it never presses the plate: every lane walks the same
        // table.
        entries: ["src/routes/join.route.tsx"],
        label: `Join a table (/join/<${LANE_JOIN_TABLE_NAME}>)`,
        asserts: [
            {
                label: "antechamber heading",
                locator: { role: "heading", name: "Join game" },
                check: "visible",
            },
            {
                label: "deck picker: Your Decks",
                locator: { role: "heading", name: "Your Decks" },
                check: "visible",
            },
            {
                label: "deck picker: Preset Decks",
                locator: { role: "heading", name: "Preset Decks" },
                check: "visible",
            },
            {
                label: "deck picker: the lane's own deck",
                locator: { role: "button", name: LANE_DECK_NAME },
                check: "visible",
            },
            {
                label: "Join game plate",
                locator: { role: "button", name: "Join game" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            if (!ctx.joinTableId) {
                throw new Unreachable(
                    `the run opened no join table (\`${LANE_JOIN_TABLE_NAME}\` is seeded at bootstrap by lane-account.ts) — read that run's bootstrap output`
                );
            }
            await goto(page, ctx, `/join/${ctx.joinTableId}`);
            if (!(await visible(page, "h1:has-text('Join game')", 10_000))) {
                // The error panel names its reason; a walk over it is not
                // the screen this row measures.
                const reason = await page
                    .locator("[role=alert], p")
                    .first()
                    .textContent()
                    .catch(() => null);
                throw new Unreachable(
                    `/join/${ctx.joinTableId} did not render the joinable antechamber${reason ? ` — ${reason.trim()}` : ""}`
                );
            }
            const deckRow = page
                .getByRole("button", { name: LANE_DECK_NAME, exact: true })
                .first();
            try {
                await deckRow.waitFor({ state: "visible", timeout: 10_000 });
            } catch {
                throw new Unreachable(
                    `the antechamber's deck picker showed no \`${LANE_DECK_NAME}\` row — the lane seeds it at bootstrap (lane-account.ts)`
                );
            }
            await deckRow.click();
            await settle(page);
        },
    },
    {
        id: "design-system",
        entries: [
            "src/routes/admin/admin-layout.route.tsx",
            "src/routes/design-system.route.tsx",
        ],
        label: "Design system census (/admin/design-system)",
        // The census's own heading (the 404 page also renders a `main`, see
        // the walk) and the specimen openers `design-system-dialog` walks
        // through — the page's one interactive entry point.
        asserts: [
            {
                label: "census heading",
                locator: { role: "heading", name: "Design system census" },
                check: "visible",
            },
            {
                label: "specimen opener: Open live demo",
                locator: { role: "button", name: "Open live demo" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            // The permanent census page (ADR 0101 names it the living record
            // of v3). It lives UNDER /admin — it was moved off the guessable
            // top-level path with the other curation surfaces (router.tsx).
            //
            // The reachability check is the census HEADING, not `main`: the
            // 404 page also renders a `main`, so a `main`-only assertion
            // measured the not-found screen and reported PASS. Measured
            // exactly that on the wrong path while writing this walk.
            await gotoCensusPage(page, ctx);
            if (
                !(await visible(
                    page,
                    "h1:has-text('Design system census')",
                    10_000
                ))
            ) {
                throw new Unreachable(
                    "/admin/design-system did not render the census heading"
                );
            }
            // The controller pod never changes size between states (issue
            // #11645): its specimens, one per state, must share one box.
            const boxes: string[] = [];
            for (const pod of await page
                .locator("[data-controller-pod-specimen]")
                .all()) {
                const box = await pod.boundingBox();
                boxes.push(
                    box
                        ? `${box.width.toFixed(1)}x${box.height.toFixed(1)}`
                        : "no box"
                );
            }
            if (boxes.length < 4 || new Set(boxes).size !== 1) {
                throw new Unreachable(
                    `the controller pod's states differ in size: ${boxes.join(", ") || "no specimen rendered"}`
                );
            }
        },
    },
    {
        id: "design-system-dialog",
        entries: [
            "src/routes/admin/admin-layout.route.tsx",
            "src/routes/design-system.route.tsx",
        ],
        label: "GameDialog live demo (/admin/design-system → Open live demo)",
        // The canonical modal language's own anatomy: the named dialog, the
        // footer's primary plate (and its contrast — the one CTA every
        // in-game dialog copies), and the close control.
        asserts: [
            {
                label: "dialog: GameDialog",
                locator: { role: "dialog", name: "GameDialog" },
                check: "visible",
            },
            {
                label: "footer primary: Done",
                locator: { role: "button", name: "Done" },
                check: "reachable",
            },
            {
                label: "footer primary contrast",
                locator: { role: "button", name: "Done" },
                check: "contrast",
            },
            {
                label: "dialog close control",
                locator: { selector: "[data-game-dialog-close]" },
                check: "reachable",
            },
        ],
        async cleanup(page) {
            await closeSpecimenLayer(page, "[role=dialog]");
        },
        async walk(page, ctx) {
            // The lane's only MODAL row. Every in-game dialog is a GameDialog,
            // and the census page opens a real one on demand — so the dialog
            // gets measured at all five viewports without touching a live game
            // (issue #2581; ADR 0101 §2 re-specifies the Panel frame those
            // dialogs are built on).
            await gotoCensusPage(page, ctx);
            // The FIRST "Open live demo" is specimen A (GameDialog); B is the
            // plain shadcn dialog and C the ActionSheet. Wait rather than
            // probe: the census page is long and its sections mount late.
            const opener = page
                .getByRole("button", { name: "Open live demo" })
                .first();
            try {
                await opener.waitFor({ state: "visible", timeout: 10_000 });
            } catch {
                throw new Unreachable(
                    "/admin/design-system rendered no `Open live demo` button"
                );
            }
            await opener.scrollIntoViewIfNeeded({ timeout: STEP_TIMEOUT });
            await opener.click({ timeout: STEP_TIMEOUT });
            if (!(await visible(page, "[role=dialog]", STEP_TIMEOUT))) {
                throw new Unreachable(
                    "`Open live demo` did not open a dialog within 8s"
                );
            }
            await settle(page);
        },
    },
    ...BOARD_DIALOG_SPECIMENS.map((spec) =>
        dialogSpecimenSurface(BOARD_DIALOGS_SECTION, spec)
    ),
    ...OVERLAY_SPECIMENS.map((spec) =>
        dialogSpecimenSurface(OVERLAYS_SECTION, spec)
    ),
    ...CAST_PICKER_SPECIMENS.map((spec) =>
        dialogSpecimenSurface(CAST_PICKERS_SECTION, spec)
    ),
    {
        id: "settings",
        entries: ["src/routes/settings.route.tsx"],
        label: "Settings (/settings)",
        // The one general-user screen in this group, and the only one under
        // no admin gate. Its sections are the shared `RadioGroup`
        // (`role="radiogroup"`, issue #11629) named by an `sr-only` legend
        // (the Panel title already says it), so each is promised by its
        // RADIOGROUP rather than by an option: an option's accessible name is
        // its label AND its description line. A `group` locator matches none
        // of them (issue #12667).
        asserts: [
            {
                label: "page heading",
                locator: { role: "heading", name: "Settings" },
                check: "visible",
            },
            {
                label: "Density group",
                locator: { role: "radiogroup", name: "Density" },
                check: "visible",
            },
            {
                label: "Card preview default group",
                locator: { role: "radiogroup", name: "Card preview default" },
                check: "visible",
            },
            {
                label: "Reset to defaults",
                locator: { role: "button", name: "Reset to defaults" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, "/settings");
            if (!(await visible(page, "h1:has-text('Settings')", 10_000))) {
                throw new Unreachable("/settings did not render its heading");
            }
        },
    },
    {
        id: "match-setup",
        entries: ["src/routes/match-setup.route.tsx"],
        label: "Constructed setup (/play/constructed, Bot deck step)",
        // The Constructed setup flow (PRD #5334, issues #5340/#5341): the
        // recap rail beside the active step. Walked to the LAST step of the
        // Bot branch — Arena, Bot, Freeform, a deck — because step 5 is the
        // widest one (Mirror, the search row and the deck grid
        // under the Match Format admitting every deck); every earlier step
        // stays reachable from the rail it sits beside.
        asserts: [
            {
                label: "page heading",
                locator: { role: "heading", name: "Constructed" },
                check: "visible",
            },
            {
                label: "recap rail",
                locator: { role: "navigation", name: "Setup steps" },
                check: "visible",
            },
            {
                // A selector, not role+name: the choice's accessible name
                // carries its hint line too, and role names match exactly.
                label: "Mirror",
                locator: { selector: '[data-setup-choice="mirror"]' },
                check: "reachable",
            },
            {
                label: "deck search",
                locator: { role: "searchbox", name: "Search decks" },
                check: "reachable",
            },
            {
                label: "Start match",
                locator: { role: "button", name: "Start match" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await reachBotDeckStep(page, ctx);
        },
    },
    {
        id: "match-setup-import",
        // The strict Import deck dialog of steps 4–5 (PRD #5334, issue
        // #5343), opened over the Bot deck step with a refused paste showing.
        mounts: ["src/components/lobby/match-setup/import-deck-dialog.tsx"],
        entries: ["src/routes/match-setup.route.tsx"],
        label: "Constructed setup \u2014 Import deck, refused (/play/constructed \u2192 Import deck)",
        asserts: [
            {
                label: "dialog: Import deck",
                locator: { role: "dialog", name: "Import deck" },
                check: "visible",
            },
            {
                label: "refusal listed",
                locator: { selector: "[data-import-refusal]" },
                check: "visible",
            },
            {
                label: "dialog Cancel",
                locator: { role: "button", name: "Cancel" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await reachBotDeckStep(page, ctx);
            await pressNamed(page, "Import deck", "the Bot deck step");
            const textarea = '[role="dialog"] textarea';
            if (!(await visible(page, textarea, STEP_TIMEOUT))) {
                throw new Unreachable("Import deck did not open its dialog");
            }
            await page.locator(textarea).fill("4 Not A Real Card");
            await page
                .locator('[role="dialog"]')
                .getByRole("button", { name: "Import", exact: true })
                .click({ timeout: STEP_TIMEOUT });
            if (!(await visible(page, "[data-import-refusal]", STEP_TIMEOUT))) {
                throw new Unreachable("a refused paste listed no problem");
            }
            await settle(page);
        },
    },
    {
        id: "limited-list",
        entries: ["src/routes/limited-events.route.tsx"],
        // Issue #2822: the list is walked FILTERED to the seeded fixture
        // (`?label=ui-gate/`). Unfiltered, this row measured however many
        // events the deployment happened to hold — 14 at the time, each one
        // adding interactive controls to the `small` count and pushing
        // `<main>` past the starvation threshold — so the ceiling moved
        // without a line of `src/` changing.
        label: "Limited events list (/limited, fixture-filtered)",
        /**
         * The list's own controls plus the fixture row and the action that
         * ENTERS it — the runbook's `/limited` line (status chips, the New
         * event tile) and the tile's `View`, which every Limited and draft
         * walk below reaches its subject through.
         *
         * The New event tile's "Choose format, seats, timers…" is promised
         * because `canCreateLimitedEvents` keys on "signed in", not on admin
         * (`src/lib/limitedGating.ts`) — the lane's throwaway account sees
         * it, and a regression that put hosting back behind an admin gate is
         * exactly what this line catches.
         */
        asserts: [
            {
                label: "status filter",
                locator: { role: "radiogroup", name: "Filter by status" },
                check: "visible",
            },
            {
                label: "create event",
                locator: {
                    role: "button",
                    name: "Choose format, seats, timers…",
                },
                check: "reachable",
            },
            {
                label: "fixture event row",
                locator: { selector: "[data-limited-event-label]" },
                check: "visible",
            },
            {
                label: "event row: View",
                locator: { role: "button", name: "View" },
                check: "reachable",
            },
            {
                label: "event row View contrast",
                locator: { role: "button", name: "View" },
                check: "contrast",
            },
        ],
        async walk(page, ctx) {
            await reachFixtureList(page, ctx);
        },
    },
    {
        // Issue #5387 (PRD #5383) — the Limited setup route that replaced the
        // create-event dialog (issue #4422's surface). Walked to the Pack
        // Source step, the showcase and the widest step; the walk never
        // presses `Create Event`, so the lane creates no event it would then
        // have to clean up (the NON-DESTRUCTIVE rule every Limited walk here
        // keeps: the only events the lane touches are the fixtures it seeded,
        // and they go away with its account).
        id: "limited-create-event",
        entries: ["src/routes/limited-new.route.tsx"],
        label: "Limited setup (/limited/new, Pack Source step)",
        /**
         * The recap rail beside the step, the showcase's hero and its
         * previous/next controls, the thumbnail strip, and Create — live on
         * arrival because every step has a default, so it is promised
         * `reachable`.
         */
        asserts: [
            {
                label: "page heading",
                locator: { role: "heading", name: "New Limited Event" },
                check: "visible",
            },
            {
                label: "recap rail",
                locator: { role: "navigation", name: "Setup steps" },
                check: "visible",
            },
            {
                label: "Pack Source hero",
                locator: { selector: "[data-pack-source-hero]" },
                check: "visible",
            },
            {
                label: "hero: Next Pack Source",
                locator: { role: "button", name: "Next Pack Source" },
                check: "reachable",
            },
            {
                label: "Pack Source strip",
                locator: { role: "group", name: "Pack Source" },
                check: "visible",
            },
            {
                label: "Create Event",
                locator: { role: "button", name: "Create Event" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await goto(page, ctx, "/limited/new");
            if (
                !(await visible(
                    page,
                    "h1:has-text('New Limited Event')",
                    10_000
                ))
            ) {
                throw new Unreachable(
                    "/limited/new did not render its heading"
                );
            }
            await page
                .locator("[data-setup-step=packSource]")
                .click({ timeout: STEP_TIMEOUT });
            if (
                !(await visible(page, "[data-pack-source-hero]", STEP_TIMEOUT))
            ) {
                throw new Unreachable(
                    "the Pack Source rail step did not open the showcase"
                );
            }
            await settle(page);
        },
    },
    {
        id: "limited-your-events",
        entries: [
            "src/routes/limited-your-events.route.tsx",
            "src/routes/limited-events.route.tsx",
        ],
        // Issue #2590 / #5388: `/limited/events` is a REDIRECT stub to
        // `/limited` — the your-events page it used to render was absorbed
        // into the hub. The walk proves the redirect
        // actually lands somewhere real rather than just checking "a main
        // region exists" (which a stuck redirect's own loading screen would
        // also satisfy).
        label: "Your Limited events redirect (/limited/events → /limited)",
        /**
         * This surface's subject is the REDIRECT, and what proves it landed
         * somewhere real is the hub it lands on: a seeded row and its Enter
         * action. A
         * redirect that dropped `?label=` lands on the unbounded list, where
         * the fixture row promise still holds — the walk's own
         * `fixtureRowsRendered` check is what covers that, and these are the
         * screen's entry points, not a second copy of it.
         */
        asserts: [
            {
                label: "fixture event row",
                locator: { selector: "[data-limited-event-label]" },
                check: "visible",
            },
            {
                label: "event row: View",
                locator: { role: "button", name: "View" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            // The `label` param rides through the redirect (issue #2822, see
            // `limited-your-events.route.tsx`) — a redirect that dropped it
            // would land this surface back on the unbounded list, which is the
            // bug.
            await goto(
                page,
                ctx,
                `/limited/events?label=${ctx.fixtureLabels.prefix}`
            );
            await page
                .waitForURL(/\/limited(\?.*)?$/, { timeout: NAV_TIMEOUT })
                .catch(() => {});
            if (!page.url().includes("/limited")) {
                throw new Unreachable(
                    "/limited/events did not redirect to /limited"
                );
            }
            if (!(await visible(page, "main, [role=main]", 10_000))) {
                throw new Unreachable(
                    "/limited/events redirected, but /limited rendered no main region"
                );
            }
            if (
                !(await fixtureRowsRendered(page, "[data-limited-event-label]"))
            ) {
                throw new Unreachable(
                    `/limited/events redirected, but no seeded fixture row is on the list — either the redirect dropped ?label= or the fixture is missing. ${FIXTURE_SEED_HINT}`
                );
            }
        },
    },
    {
        id: "limited-deck-archive",
        entries: ["src/routes/limited-decks.route.tsx"],
        // Issue #8409. A fresh lane account owns no Limited deck, and a deck of
        // the run's own fixture seat is the honest way to make one: the insert
        // the builder's save runs (`userDecks:create`'s body), reached since
        // issue #9272 through the seam's `saveLimitedFixtureDeck` rather than
        // by driving the builder. The fixture is mid-draft, so the deck cannot
        // open the play phase, and it stays an illegal deck: the row measures
        // its reasons too. Skipped once a viewport has saved it.
        label: "Limited Deck Archive (/limited/decks)",
        asserts: [
            {
                label: "page heading",
                locator: { role: "heading", name: "Limited Deck Archive" },
                check: "visible",
            },
            {
                label: "deck entry",
                locator: { selector: "[data-limited-archive-deck]" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            const ARCHIVE_DECK = "[data-limited-archive-deck]";
            await goto(page, ctx, "/limited/decks");
            await page
                .locator("[data-surface-ready]")
                .waitFor({ state: "attached", timeout: NAV_TIMEOUT });
            if ((await page.locator(ARCHIVE_DECK).count()) === 0) {
                // Issue #9272: the seam saves the fixture seat's deck — the
                // builder's own insert — and routes back here, in one
                // navigation instead of the event list, the builder and a
                // save. The builder itself stays walked by `limited-build`.
                await saveFixtureDeckThroughSeam(
                    page,
                    ctx,
                    ctx.fixtureLabels.draft
                );
            }
            if (!(await visible(page, ARCHIVE_DECK, 10_000))) {
                throw new Unreachable(
                    "/limited/decks listed no deck after the fixture seat saved one"
                );
            }
            await settle(page);
        },
    },
    {
        id: "limited-deck-detached-build",
        cards: true,
        entries: ["src/routes/deck-builder.route.tsx"],
        // ADR 0106: a saved `limited` deck opened by its own URL lands in the
        // pool builder over its Deck Pool, with no Seat involved. A fresh lane
        // account owns no deck, so one is saved from the fixture seat, as
        // `limited-deck-archive` does, and the row's link names it.
        label: "Limited deck, detached pool builder (/decks/<id>/edit)",
        asserts: [
            {
                label: "Maindeck pane",
                locator: { selector: '[data-deck-pane="maindeck"]' },
                check: "visible",
            },
            {
                label: "Pool pane",
                locator: { selector: '[data-deck-pane="sideboard"]' },
                check: "visible",
            },
            {
                label: "pool card tile",
                locator: { selector: "[data-card-tile]" },
                check: "visible",
            },
            {
                label: "deck name field",
                locator: { role: "textbox", name: "Deck name" },
                check: "reachable",
            },
            {
                label: "primary action: Done",
                locator: { role: "button", name: "Done" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            const ARCHIVE_DECK = "[data-limited-archive-deck]";
            await goto(page, ctx, "/limited/decks");
            await page
                .locator("[data-surface-ready]")
                .waitFor({ state: "attached", timeout: NAV_TIMEOUT });
            if ((await page.locator(ARCHIVE_DECK).count()) === 0) {
                await openFixtureScreenThroughSeam(
                    page,
                    ctx,
                    ctx.fixtureLabels.draft,
                    "build"
                );
                const eventId = currentEventId(page);
                if (!(await visible(page, "[data-card-tile]", 10_000))) {
                    throw new Unreachable(
                        `/limited/${eventId}/build rendered no card tile, so no Limited deck can be saved. ${FIXTURE_SEED_HINT}`
                    );
                }
                await page
                    .getByRole("textbox", { name: "Deck name" })
                    .fill("ui-gate detached deck", { timeout: STEP_TIMEOUT });
                await page
                    .getByRole("button", { name: "Done" })
                    .first()
                    .click({ timeout: STEP_TIMEOUT });
                await page
                    .waitForURL(new RegExp(`/limited/${eventId}(\\?.*)?$`), {
                        timeout: NAV_TIMEOUT,
                    })
                    .catch(() => {});
                await goto(page, ctx, "/limited/decks");
            }
            if (!(await visible(page, ARCHIVE_DECK, 10_000))) {
                throw new Unreachable(
                    "/limited/decks listed no deck after the fixture seat saved one"
                );
            }
            const deckPath = await page
                .locator(ARCHIVE_DECK)
                .first()
                .getAttribute("href", { timeout: STEP_TIMEOUT });
            if (!deckPath) {
                throw new Unreachable(
                    "the Limited Deck Archive's deck row links to no deck"
                );
            }
            await goto(page, ctx, `${deckPath}/edit`);
            if (!(await visible(page, "[data-card-tile]", 10_000))) {
                throw new Unreachable(
                    `${deckPath}/edit rendered no card tile — a Limited deck must open over its Deck Pool`
                );
            }
            await settle(page);
        },
    },
    {
        id: "limited-antechamber",
        entries: [
            "src/routes/limited-events.route.tsx",
            "src/routes/limited-event-detail.route.tsx",
        ],
        // Issue #2590: the event detail page — now a compact avatar row +
        // actions, with the Table Ring wired in as a dialog rather than
        // rendered inline. Lands specifically on the "event" case
        // `openLimitedEvent` reports — a drafting seat that gets redirected
        // straight to the Draft Room is a DIFFERENT surface (`draft-pick`
        // below), not this one.
        label: "Limited event antechamber (/limited/<id>)",
        /**
         * The runbook's antechamber: the way back, the Table Ring's opener,
         * and the phase actions this event makes actionable.
         *
         * WHICH ACTIONS THOSE ARE IS FIXED BY THE FIXTURE, not guessed. The
         * lane seeds `ui-gate/<runId>/open` with itself as `createdBy` AND as
         * the occupant of seat 0 (`convex/limitedFixtures.ts` — `seatViewer`
         * over an event inserted with `user._id`), and the event's seating is
         * still open. So `limited-event-detail.tsx` resolves `canLeave`,
         * `canClose` and `canStart` all true and `canJoin` false: the hero's
         * CTA is Start now, and the hero holds Leave Event and the ⋯ menu Cancel Event
         * (issue #5389; asserted by the menu's own opener). A fixture
         * that stopped seating the viewer would red these three promises,
         * which is the correct outcome — every walk below assumes that seat.
         */
        asserts: [
            {
                label: "back to Limited Events",
                locator: { role: "button", name: "Back to Limited Events" },
                check: "reachable",
            },
            {
                // From `md` up the ring is INLINE in this tile; below it the
                // tile holds `View Table` (issue #5390) — so the promise that
                // holds at all five viewports is the tile itself.
                label: "The table tile",
                locator: { selector: '[data-slot="event-table"]' },
                check: "visible",
            },
            {
                label: "Event actions menu",
                locator: { role: "button", name: "Event actions" },
                check: "reachable",
            },
            {
                label: "hero CTA (Start now)",
                locator: { selector: '[data-hero-cta="start"]' },
                check: "reachable",
            },
            {
                label: "hero CTA contrast",
                locator: { selector: '[data-hero-cta="start"]' },
                check: "contrast",
            },
        ],
        async walk(page, ctx) {
            await reachFixtureAntechamber(page, ctx);
        },
    },
    {
        // Issue #4422 — the Table Ring, opened from the antechamber's
        // `View Table` (issue #2590 moved it off the page into a dialog, so
        // `limited-antechamber` measures its OPENER and never the ring).
        // Read-only: the ring lists seats and offers no action.
        id: "limited-table-ring",
        mounts: ["src/components/limited/limited-table-ring.tsx"],
        entries: [
            "src/routes/limited-events.route.tsx",
            "src/routes/limited-event-detail.route.tsx",
        ],
        label: "Table ring (/limited/<id>: inline md+, \u2192 View Table dialog below)",
        /**
         * The dialog by its title and the viewer's own seat row — the
         * `ui-gate/<runId>/open` fixture seats the lane at seat 0 (see
         * `limited-antechamber`), so a ring that rendered no viewer row
         * has lost the one seat every fixture guarantees.
         */
        asserts: [
            {
                label: "table ring",
                locator: { selector: "[data-slot=table-ring]:visible" },
                check: "visible",
            },
            {
                label: "viewer's seat",
                locator: {
                    selector:
                        '[data-slot=table-ring] [data-is-viewer="true"]:visible',
                },
                check: "visible",
            },
        ],
        async walk(page, ctx) {
            await reachFixtureAntechamber(page, ctx);
            // `md` up: the ring is inline in the table tile, already on
            // screen. Below it: `View Table` opens it in a dialog.
            if (await clickIfVisible(page, LIMITED_VIEW_TABLE)) {
                if (
                    !(await visible(
                        page,
                        "[role=dialog] [data-slot=table-ring]"
                    ))
                ) {
                    throw new Unreachable(
                        "`View Table` did not open the Table Ring dialog (no `[data-slot=table-ring]` in a dialog)"
                    );
                }
            } else if (
                !(await visible(
                    page,
                    "[data-slot=table-inline] [data-slot=table-ring]"
                ))
            ) {
                throw new Unreachable(
                    "the antechamber offered neither `View Table` nor the inline ring"
                );
            }
            await settle(page);
        },
    },
    {
        // Issue #4422 — the antechamber's inline confirm
        // (`limited-event-detail.tsx`'s two `GameDialog`s: Leave Event and
        // Cancel/Close Event share one shape, so one of them measures the
        // file). The walk opens `Leave this Seat?` and NEVER confirms it:
        // leaving would unseat the lane from the `open` fixture every later
        // Limited walk assumes it holds.
        id: "limited-leave-seat-confirm",
        mounts: ["src/components/limited/limited-event-detail.tsx"],
        entries: [
            "src/routes/limited-events.route.tsx",
            "src/routes/limited-event-detail.route.tsx",
        ],
        label: "Leave Event confirm (/limited/<id> \u2192 Leave Event)",
        /**
         * The confirm by its title and its safe exit. The destructive
         * `Leave Event` plate is deliberately NOT promised: the antechamber
         * button that opened the dialog carries the same accessible name, so
         * the locator would name two elements — the confirm's layout is what
         * this row measures, and `Cancel` is the only plate unique to it.
         */
        asserts: [
            {
                label: "dialog: Leave this Seat?",
                locator: { role: "dialog", name: "Leave this Seat?" },
                check: "visible",
            },
            {
                label: "dialog Cancel",
                locator: { role: "button", name: "Cancel" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await reachFixtureAntechamber(page, ctx);
            if (!(await clickIfVisible(page, LIMITED_LEAVE_EVENT))) {
                throw new Unreachable(
                    "the antechamber offered no `Leave Event` button — the `open` fixture should seat the lane"
                );
            }
            if (
                !(await visible(
                    page,
                    '[role=dialog]:has-text("Leave this Seat?")'
                ))
            ) {
                throw new Unreachable(
                    "`Leave Event` did not open its confirm dialog"
                );
            }
            await settle(page);
        },
    },
    {
        id: "limited-build",
        cards: true,
        entries: [
            "src/routes/limited-events.route.tsx",
            "src/routes/limited-event-detail.route.tsx",
            "src/routes/limited-draft-room.route.tsx",
            "src/routes/limited-deck-builder.route.tsx",
        ],
        // Issue #2822 lifted this out of `unwalked`. It used to need "an
        // event whose seat offers Build Deck", which no event on the
        // deployment had; the mid-draft fixture supplies one — the builder
        // route needs only a dealt, non-empty pool
        // (`pool-deck-builder.tsx`), which is exactly what
        // `ui-gate/draft`'s seat 0 carries.
        label: "Limited pool builder (/limited/<id>/build)",
        /**
         * The same shell as the constructed builder (`DeckBuilderShell`, via
         * `PoolDeckBuilderForm`), so the same save-surface promises hold — and
         * for the same reason they are worded against BOTH bottom bars.
         *
         * Two panes, not three: this builder passes no source panel, because
         * its cards come from the seat's dealt Pool rather than from a search.
         * The second pane is `data-deck-pane="sideboard"` whatever its visible
         * label says (the form titles it "Pool"), which is why the seam is
         * promised and the tab label is not.
         *
         * The card tile is the promise that separates a rendered builder from
         * `PoolDeckBuilder`'s "No Pool has been generated for your seat yet"
         * empty state — the same distinction the walk itself draws, and the
         * failure actually worth catching here.
         */
        asserts: [
            {
                label: "Maindeck pane",
                locator: { selector: '[data-deck-pane="maindeck"]' },
                check: "visible",
            },
            {
                label: "Pool pane",
                locator: { selector: '[data-deck-pane="sideboard"]' },
                check: "visible",
            },
            {
                label: "pool card tile",
                locator: { selector: "[data-card-tile]" },
                check: "visible",
            },
            {
                label: "deck name field",
                locator: { role: "textbox", name: "Deck name" },
                check: "reachable",
            },
            {
                label: "primary action: Done",
                locator: { role: "button", name: "Done" },
                check: "reachable",
            },
            {
                label: "Done contrast",
                locator: { role: "button", name: "Done" },
                check: "contrast",
            },
        ],
        async walk(page, ctx) {
            // Reached by URL rather than by a click: mid-draft there is no
            // Build Deck control on the event page (it appears once the pool
            // is FINAL), and the id comes from the fixture's own row, so this
            // is still label-addressed.
            await openFixtureScreenThroughSeam(
                page,
                ctx,
                ctx.fixtureLabels.draft,
                "build"
            );
            const eventId = currentEventId(page);
            // A CARD TILE, not a heading: the title lives in the shell's
            // contextual bar (issue #11655), which says nothing about the
            // builder having rendered its zones. A tile also distinguishes the real builder from
            // `PoolDeckBuilder`'s "No Pool has been generated for your seat
            // yet" empty state, which is the failure actually worth catching.
            if (!(await visible(page, "[data-card-tile]", 10_000))) {
                throw new Unreachable(
                    `/limited/${eventId}/build rendered no card tile — the fixture seat's pool may be empty. ${FIXTURE_SEED_HINT}`
                );
            }
        },
    },
    {
        id: "limited-build-split",
        cards: true,
        entries: [
            "src/routes/limited-events.route.tsx",
            "src/routes/limited-event-detail.route.tsx",
            "src/routes/limited-draft-room.route.tsx",
            "src/routes/limited-deck-builder.route.tsx",
        ],
        // Issue #5400. The same screen as `limited-build` with Split
        // creatures ON: portrait cuts the Deck into a Creatures and a
        // Non-creatures pane (three tabs), landscape draws two bands side by
        // side. The promises are pane-agnostic on purpose — the Deck's pane id
        // is `maindeck` in one arrangement and `maindeck-creatures` in the
        // other — so only the tile and the save surface are named.
        label: "Limited pool builder, Split creatures on (/limited/<id>/build)",
        asserts: [
            {
                label: "pool card tile",
                locator: { selector: "[data-card-tile]" },
                check: "visible",
            },
            {
                label: "deck name field",
                locator: { role: "textbox", name: "Deck name" },
                check: "reachable",
            },
            {
                label: "primary action: Done",
                locator: { role: "button", name: "Done" },
                check: "reachable",
            },
            {
                label: "Done contrast",
                locator: { role: "button", name: "Done" },
                check: "contrast",
            },
        ],
        async walk(page, ctx) {
            await openFixtureScreenThroughSeam(
                page,
                ctx,
                ctx.fixtureLabels.draft,
                "build"
            );
            const eventId = currentEventId(page);
            // Client state only — the preference is read on mount, so it is
            // written first and the screen loaded again.
            await page.evaluate(
                (key) => localStorage.setItem(key, "true"),
                SPLIT_CREATURES_KEY
            );
            await goto(page, ctx, `/limited/${eventId}/build`);
            if (!(await visible(page, "[data-card-tile]", 10_000))) {
                throw new Unreachable(
                    `/limited/${eventId}/build rendered no card tile — the fixture seat's pool may be empty. ${FIXTURE_SEED_HINT}`
                );
            }
        },
        async cleanup(page) {
            await page.evaluate(
                (key) => localStorage.removeItem(key),
                SPLIT_CREATURES_KEY
            );
        },
    },
    {
        // WHY NO DECLARED POSITION (ADR 0132 §4, issue #3652). Every GAME
        // surface loads a `ScenarioSpec` so that nothing on screen depends on
        // a deal. The three draft surfaces cannot, and the reason is what a
        // spec IS: a description of a game — zones, phase, turn holder,
        // priority, a stack (`convex/debugScenarioSpec.ts`). A Limited event
        // has none of those; its subject is a pack, a pool and a seat in a
        // `limitedEvents` row, and no loader exists — or should — to push a
        // GameState into one.
        //
        // What plays the declared position's part here is the run's own seeded
        // FIXTURE (`limitedFixtures:seedUiGateFixtures`, issues #2822/#3626):
        // a 15-card pack and a 24-card pool pinned BY NAME, under this run's
        // labels, so the subject is as fixed as a board surface's and no other
        // session's events can reach it. The one thing a fixture cannot pin is
        // a pack mid-ANIMATION, and that is the settle predicate's job (issue
        // #3644): the probe measures only once no measured box has moved for a
        // quiet window.
        id: "draft-pick",
        cards: true,
        settleTargets: [DRAFT_PICK_TILE],
        entries: [
            "src/routes/limited-events.route.tsx",
            "src/routes/limited-event-detail.route.tsx",
            "src/routes/limited-draft-room.route.tsx",
        ],
        label: "Draft Room (/limited/<id>/draft)",
        /**
         * The room's own chrome — it is the ONLY chrome, since the route is
         * registered `ownChrome` — plus the pick affordance itself.
         *
         * THE PICK ACTION IS THE TILE, not a CTA. The runbook names
         * `[data-editing-action="Pick"]`, and that control exists on the two
         * PHONE viewports only: issue #2861 retired the desktop Peek rail, so
         * the tablet/desktop bucket reaches the same `handlePick` through a
         * card menu that opens on click. A promise pointed at either half
         * would red three cells or two by construction. The tile is the one
         * element that means "pick" at all five viewports, and issue #3650
         * gave it `data-draft-pick-tile` rather than leaning on its accessible
         * name — which carries the fixture's card name plus a "(selected)"
         * suffix that `pinDraftSelection` itself toggles.
         *
         * Table and Pool are seams for a different reason (see
         * `limited-draft-bar.tsx`): both render `uppercase`, and their
         * accessible name would then depend on whether the engine folds
         * `text-transform` into name-from-content. `More` keeps a role+name
         * promise because its `aria-label` is authoritative either way.
         *
         * The `contrast` promise points at the pack counter: the bar's own
         * text, always present while a pack is in front of the seat, and —
         * unlike every control beside it — not `uppercase`.
         */
        asserts: [
            {
                label: "room bar",
                locator: { selector: "[data-slot=draft-room-bar]" },
                check: "visible",
            },
            {
                label: "pack tile: the pick affordance",
                locator: { selector: "[data-draft-pick-tile]" },
                check: "reachable",
            },
            {
                label: "Table Ring entry",
                locator: { selector: "[data-draft-table-entry]" },
                check: "reachable",
            },
            {
                label: "Pool toggle",
                locator: { selector: "[data-draft-pool-toggle]" },
                check: "reachable",
            },
            {
                label: "overflow menu",
                locator: { role: "button", name: "More" },
                check: "reachable",
            },
            {
                label: "pack counter contrast",
                locator: { selector: "[data-slot=pack-counter]" },
                check: "contrast",
            },
        ],
        async walk(page, ctx) {
            await reachDraftRoom(page, ctx);
            // AC 1/2 of issue #2588 ("exactly two scroll positions are
            // reachable") is a LAYOUT claim, and happy-dom cannot make it.
            // This is the only place it is asserted against a real scroller.
            await assertTwoSnapStops(page);
            await assertPackRingMatchesImage(page);
        },
    },
    {
        // Fixture, not a declared position — see `draft-pick` above. The state
        // is the END of a draft (issue #9560): seat 0 holds the last card of
        // the last pack over a full-size pool, so picking it completes the
        // draft. Reached through the seam's Limited screen link; the path to a
        // Draft Room stays walked by `limited-antechamber`.
        id: "draft-final-pick",
        cards: true,
        settleTargets: [DRAFT_SNAP_SCROLLER, DRAFT_POOL],
        entries: ["src/routes/limited-draft-room.route.tsx"],
        label: "Draft Room, final pick (/limited/<id>/draft, last card of the last pack)",
        /**
         * The pick screen's promises over a pack of ONE: the bar, the single
         * pack tile and the way to the pool the whole draft built. The tile
         * count is checked by the walk (a pack of more than one is the
         * mid-draft fixture, not this state).
         *
         * The pool is promised by its TOGGLE, not by its pane, as on
         * `draft-pick`: a sideways phone mounts `[data-slot=draft-pool]` at
         * the pool stop only (`draft-landscape-panes.tsx` shows the sneak-peek
         * column at the pack stop), so a `visible` pane is false by design at
         * `844x390x3` and red there on every PR whose scope reaches this row.
         * The pane itself is `draft-pool-stop`'s subject.
         */
        asserts: [
            {
                label: "room bar",
                locator: { selector: "[data-slot=draft-room-bar]" },
                check: "visible",
            },
            {
                label: "final pack tile",
                locator: { selector: "[data-draft-pick-tile]" },
                check: "visible",
            },
            {
                label: "Pool toggle",
                locator: { selector: "[data-draft-pool-toggle]" },
                check: "reachable",
            },
            {
                label: "Table Ring entry",
                locator: { selector: "[data-draft-table-entry]" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await reachDraftRoom(page, ctx, ctx.fixtureLabels.finalPick);
            const tiles = await page.locator(DRAFT_PICK_TILE).count();
            if (tiles !== 1) {
                throw new Unreachable(
                    `the "${ctx.fixtureLabels.finalPick}" fixture's Draft Room shows ${tiles} pack tiles, not the one card of the last pack. ${FIXTURE_SEED_HINT}`
                );
            }
        },
    },
    {
        // Fixture, not a declared position — see `draft-pick` above for why a
        // `ScenarioSpec` cannot describe a draft (ADR 0132 §4, issue #3652).
        id: "draft-pool-stop",
        cards: true,
        settleTargets: [DRAFT_SNAP_SCROLLER, DRAFT_POOL],
        entries: [
            "src/routes/limited-events.route.tsx",
            "src/routes/limited-event-detail.route.tsx",
            "src/routes/limited-draft-room.route.tsx",
        ],
        label: "Draft Room, pool stop (/limited/<id>/draft, swiped)",
        /**
         * The pool stop's subject is the POOL PANE, and the promise that it
         * holds cards is what separates a reached stop from a reached stop
         * over an empty pane — the vacuous green the walk's own fixture guard
         * exists to prevent (`probe.js` has no card-count floor).
         *
         * The pack tile is NOT promised here, though it is still mounted: at
         * this stop the pack pane is scrolled away on a phone, and a
         * `reachable` check scrolls its target back into view — the promise
         * would undo the very gesture this surface measures.
         *
         * `[data-slot=draft-pool]` carries the `contrast` promise because its
         * subtree holds the zone titles; the bar's controls beside it are
         * `uppercase` and its counters are covered by `draft-pick`.
         */
        asserts: [
            {
                label: "room bar",
                locator: { selector: "[data-slot=draft-room-bar]" },
                check: "visible",
            },
            {
                label: "pool pane",
                locator: { selector: "[data-slot=draft-pool]" },
                check: "visible",
            },
            {
                label: "pool card tile",
                locator: {
                    selector: "[data-slot=draft-pool] [data-card-tile]",
                },
                check: "visible",
            },
            {
                label: "Table Ring entry",
                locator: { selector: "[data-draft-table-entry]" },
                check: "reachable",
            },
            {
                label: "Pool toggle",
                locator: { selector: "[data-draft-pool-toggle]" },
                check: "reachable",
            },
            {
                label: "pool pane contrast",
                locator: { selector: "[data-slot=draft-pool]" },
                check: "contrast",
            },
        ],
        async walk(page, ctx) {
            await reachDraftPoolStop(page, ctx);
        },
    },
    {
        // Fixture, not a declared position — see `draft-pick` above for why a
        // `ScenarioSpec` cannot describe a draft (ADR 0132 §4, issue #3652).
        id: "draft-pool-peek",
        cards: true,
        // The Pool's `DeckZonePeek` rail, mounted on the two phone viewports
        // this row is viewport-SPLIT across (issue #2861) — the desktop
        // bucket measures the card menu instead, and the rail's own layout is
        // photographed where it exists (issue #3420).
        mounts: ["src/components/deckbuilder/deck-zone-peek.tsx"],
        settleTargets: [DRAFT_PEEK_PANEL],
        entries: [
            "src/routes/limited-events.route.tsx",
            "src/routes/limited-event-detail.route.tsx",
            "src/routes/limited-draft-room.route.tsx",
        ],
        label: "Draft Room, Pool Peek Panel open (/limited/<id>/draft, pool tile selected)",
        /**
         * The pool stop's promises, with the bar's two controls demoted from
         * `reachable` to `visible` — and the rail this surface is named for
         * deliberately absent from the list. Both follow from the same fact:
         * this is the ONE surface whose measured state is viewport-SPLIT by
         * design (issue #2861). On a phone the gesture mounts the Pool's own
         * `DeckZonePeek`; on the tablet/desktop bucket it opens a card menu
         * instead, and the walk asserts the phone's panel and the desktop's
         * menu on their own branches.
         *
         *  - NO RAIL PROMISE. `[data-peek-panel]` exists on two viewports and
         *    `[role=menu] … "Move to…"` on the other three, so either would
         *    red the cells where the app is behaving exactly as designed. The
         *    branch-specific assertion lives in the walk, where it can ask
         *    which regime it is in; an assertion cannot.
         *  - VISIBLE, NOT REACHABLE, for Table and Pool. On the desktop
         *    branch this walk ENDS with that menu open — it is the subject,
         *    so unlike `pinDraftSelection`'s transient popup it is not
         *    dismissed — and an open menu can take the pointer for the
         *    controls behind it. Requiring actionability of the bar here
         *    would assert that the menu is NOT open, which is the opposite of
         *    what this surface measures.
         */
        asserts: [
            {
                label: "room bar",
                locator: { selector: "[data-slot=draft-room-bar]" },
                check: "visible",
            },
            {
                label: "pool pane",
                locator: { selector: "[data-slot=draft-pool]" },
                check: "visible",
            },
            {
                label: "pool card tile",
                locator: {
                    selector: "[data-slot=draft-pool] [data-card-tile]",
                },
                check: "visible",
            },
            {
                label: "Table Ring entry",
                locator: { selector: "[data-draft-table-entry]" },
                check: "visible",
            },
            {
                label: "Pool toggle",
                locator: { selector: "[data-draft-pool-toggle]" },
                check: "visible",
            },
            {
                label: "pool pane contrast",
                locator: { selector: "[data-slot=draft-pool]" },
                check: "contrast",
            },
        ],
        async walk(page, ctx) {
            await selectDraftPoolTile(page, ctx);
            await settle(page);
        },
    },
    {
        // Issue #4422 — the Pool's `Move to…` column-pin sheet. Fixture, not
        // a declared position (see `draft-pick`). `draft-pool-peek` stops at
        // the selection; this row presses `Move to…` and measures the
        // `ActionSheet` it opens, choosing no column — nothing is pinned.
        //
        // PARTIAL CLAIM, viewport-split like `draft-pool-peek` (issue
        // #2861): off a phone the desktop Pool menu's `Move to…` opens
        // `limited-draft-table.tsx`'s OWN sheet, which is the file claimed
        // here; on the two phone viewports the Peek Panel's `Move to…`
        // opens `deck-zone-peek.tsx`'s sheet instead. Both regimes end on
        // an open `[data-action-sheet]`, so every cell measures the same
        // kind of layer, and the claim is honest on three of five.
        id: "draft-pool-move-sheet",
        cards: true,
        mounts: ["src/components/limited/limited-draft-table.tsx"],
        settleTargets: [ACTION_SHEET],
        entries: [
            "src/routes/limited-events.route.tsx",
            "src/routes/limited-event-detail.route.tsx",
            "src/routes/limited-draft-room.route.tsx",
        ],
        label: "Draft Room, Pool Move to\u2026 sheet (/limited/<id>/draft, pool tile \u2192 Move to\u2026)",
        asserts: [
            {
                label: "Move to\u2026 sheet",
                locator: { selector: ACTION_SHEET },
                check: "visible",
            },
        ],
        async walk(page, ctx) {
            const regime = await selectDraftPoolTile(page, ctx);
            const moveTo =
                regime === "peek"
                    ? DRAFT_POOL_PEEK_CTA
                    : DRAFT_POOL_MENU_MOVE_ITEM;
            if (!(await clickIfVisible(page, moveTo))) {
                throw new Unreachable(
                    `the Pool selection offered \`Move to…\` a moment ago (${moveTo}) but it could not be pressed`
                );
            }
            if (!(await visible(page, ACTION_SHEET))) {
                throw new Unreachable(
                    "`Move to…` did not open the column-pin sheet (no `[data-action-sheet]`)"
                );
            }
            await settle(page, [ACTION_SHEET]);
        },
    },
    {
        // Issue #4419 — THE PREGAME GATE, the first screen of every match and
        // the census's sharpest `DEBT` row: every other game walk clicks
        // through it (`ensureBoard`'s `button:text-is('Play')`), so the one
        // dialog every player meets before any board was photographed at no
        // viewport. Its own row because it is a different SCREEN and a
        // different moment — there is no board to measure yet, and the choice
        // it offers is gone a click later.
        //
        // FIRST among the game rows on purpose: it needs a game at its
        // pregame, and every row below it leaves one past it.
        id: "game-pregame",
        needsGame: true,
        settleTargets: [PREGAME_GATE_BOX],
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Pregame gate — coin toss + play/draw (CR 103.1)",
        asserts: [
            {
                label: "dialog: Coin toss",
                locator: { role: "dialog", name: "Coin toss" },
                check: "visible",
            },
            {
                label: "choice: Play",
                locator: { role: "button", name: "Play" },
                check: "reachable",
            },
            {
                label: "choice: Play contrast",
                locator: { role: "button", name: "Play" },
                check: "contrast",
            },
            {
                label: "choice: Draw",
                locator: { role: "button", name: "Draw" },
                check: "reachable",
            },
        ],
        mounts: ["src/components/board/pregame-dialog.tsx"],
        async walk(page, ctx) {
            await ensurePregameGate(page, ctx);
        },
        // Hand the rest of the run the state it has always had: the gate
        // answered and the mulligans kept. `ensureBoard` recovers on its own
        // if this fails (cleanup failures are swallowed) — it clicks the same
        // two prompts — so this is hygiene, not a dependency.
        async cleanup(page) {
            await clickPromptIfPresent(page, PREGAME_PLAY, 6000);
            for (let seat = 0; seat < 2; seat++) {
                if (!(await clickPromptIfPresent(page, MULLIGAN_KEEP, 6000)))
                    break;
                await settle(page);
            }
            await settle(page);
        },
    },
    {
        // The ORDINARY board — the screen a player looks at for most of a game
        // (issue #3695). It loads its own declared position rather than the
        // stress one on purpose: `game-stress` already measures the 55-card
        // extreme, so sharing that payload would print two identical rows and
        // leave the typical board — three lands, a creature or two, a
        // four-card hand — unmeasured. The two rows are complementary.
        id: "game-board",
        cards: true,
        needsGame: true,
        settleTargets: [HAND_CARD],
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Game board — ordinary mid-game position",
        // The controller's two always-present verbs and the hand. The primary
        // slot is the ACTION variant, not the status pill: the declared
        // position parks priority on the viewer, so a pill here means the
        // board stopped offering the viewer a move.
        asserts: [
            {
                label: "controller primary action",
                locator: { selector: '[data-controller-primary="action"]' },
                check: "reachable",
            },
            {
                label: "controller Pass Turn",
                locator: { role: "button", name: "Pass Turn" },
                check: "reachable",
            },
            {
                label: "hand card",
                locator: { selector: "[data-board-hand-card]" },
                check: "visible",
            },
        ],
        async walk(page, ctx) {
            await ensureScenarioBoard(page, ctx, ctx.boardScenarioLabel);
        },
    },
    {
        id: "game-concede-confirm",
        needsGame: true,
        // The lobby's active-game notice, its `Concede match?` confirm open at
        // measurement (issue #4421). `concedeLaneGame` clicks THROUGH this
        // dialog; this row stops on it, and the next row's navigation drops it
        // with the lane's game intact.
        mounts: ["src/components/lobby/active-game-notice.tsx"],
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Lobby active-game notice \u2014 Concede match? (/ \u2192 Concede Match)",
        asserts: [
            {
                label: "dialog: Concede match?",
                locator: { role: "dialog", name: "Concede match?" },
                check: "visible",
            },
            {
                label: "dialog Cancel",
                locator: { role: "button", name: "Cancel" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            await ensureBoard(page, ctx);
            await goto(page, ctx, "/");
            if (!(await visible(page, BANNER_RESUME, 10_000))) {
                throw new Unreachable(
                    "the lobby showed no active-game notice with the lane's game standing"
                );
            }
            await pressNamed(page, "Concede Match", "the active-game notice");
            await settleOnLayer(
                page,
                "[role=dialog]",
                "the notice's Concede Match",
                "Concede match?"
            );
        },
    },
    {
        // Issue #3651, closing `docs/findings/2900-zone-cta-not-in-check-ui-dom.md`:
        // the viewer's GRAVEYARD, open, holding a card whose zone CTA renders.
        // The eight zone CTAs (Flashback, Activate, Play land, Cast from exile
        // or library, Turn face up, Companion) share one recipe
        // (`V4_ZONE_CTA_PLATE`, `src/lib/board-chrome-v4.ts`), and no other
        // row ever put one on screen — which is how the identity-v4
        // ivory-on-white CTA (issues #2900/#3280) shipped with every surface
        // green. One CTA in a real browser is what turns that recipe into a
        // measured promise; the source-text sweep in `design-tokens.test.ts`
        // stays as the offline half.
        //
        // Its own row, not a step inside `game-board`: the open pile is a
        // DIALOG over the board, and folding it in would stop measuring the
        // ordinary board that row exists for. Same declared position, so the
        // two rows cost one scenario payload.
        //
        // The card is Cabal Therapy (`board-scenario.json`): its flashback
        // cost is a creature sacrifice and no mana, so with priority on the
        // viewer in a main phase the CTA is ENABLED — axe's `color-contrast`
        // rule skips a disabled control, and `contrast` fails closed on a
        // subtree it could not judge.
        id: "game-zone-pile",
        cards: true,
        // `CardsPile` renders the open pile dialog this row measures
        // (issue #3420).
        mounts: ["src/components/board/cards-pile.tsx"],
        needsGame: true,
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Zone pile — viewer's graveyard open, Flashback CTA",
        asserts: [
            {
                label: "zone pile dialog",
                locator: { role: "dialog", name: "Graveyard (2)" },
                check: "visible",
            },
            {
                label: "zone CTA: Flashback",
                locator: { role: "button", name: "Flashback" },
                check: "reachable",
            },
            {
                label: "zone CTA contrast",
                locator: { role: "button", name: "Flashback" },
                check: "contrast",
            },
        ],
        async walk(page, ctx) {
            await ensureScenarioBoard(page, ctx, ctx.boardScenarioLabel);
            await openViewerGraveyard(page);
            await settle(page);
        },
        async cleanup(page) {
            await page.keyboard.press("Escape");
            await settle(page);
        },
    },
    {
        // Issue #2704 — the Card Preview overlay's Engine View tree. Its own
        // surface rather than a step inside `game-board`, because it is a
        // different SCREEN: an anchored panel with its own scroll port, its own
        // dense chip cluster and its own tap targets, none of which exist on the
        // board the `game-board` row measures. Folding it in would have averaged
        // the two into one number nobody could attribute.
        //
        // Right-press, not long-press: the mobile overlay needs a real touch
        // sequence, and `CardPreview`'s gesture code ignores the mouse for good
        // once it has seen one (`sawTouchRef`) — a touch walk would therefore
        // measure a different surface at the two touch viewports than at the
        // three others. The anchored pin renders the SAME full slot (header +
        // tree) at every viewport, which is what makes one budget row per
        // viewport comparable.
        id: "game-card-preview",
        needsGame: true,
        settleTargets: [HAND_CARD, PREVIEW_ANCHORED],
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Card Preview overlay — Engine view (anchored pin)",
        // The pin and the tree it exists to carry — the walk already refuses
        // an EMPTY tree; these keep both promised at every viewport.
        asserts: [
            {
                label: "anchored preview",
                locator: { selector: "[data-card-preview-anchored]" },
                check: "visible",
            },
            {
                label: "Engine View tree",
                locator: { selector: "[data-engine-view-tree]" },
                check: "visible",
            },
        ],
        async walk(page, ctx) {
            // The FIXED stress position, not a dealt solo game — same reason
            // `game-stress` uses it and `game-board` is withdrawn: a preview
            // budget is only meaningful over a card the lane chose.
            await ensureStressBoard(page, ctx);
            // The LAST card in the fan, not the first: hand cards overlap to
            // the right, so every card but the last has a sibling painted over
            // its centre and Playwright's actionability check on it times out
            // (measured — `click: Timeout 8000ms exceeded`). The last card is
            // the one fully on top at every viewport, which is also what makes
            // the measured subject the same one from run to run.
            const card = page.locator(HAND_CARD).last();
            if (!(await visible(page, HAND_CARD, STEP_TIMEOUT))) {
                // Say WHICH of the two failures happened. "No hand card" is
                // ambiguous between an empty hand and a hand that is mounted
                // but not visible (collapsed rail, off-screen fan), and the two
                // have opposite fixes.
                const mounted = await page.locator(HAND_CARD).count();
                throw new Unreachable(
                    `no visible hand card to preview at ${page.url()} — ${mounted} \`${HAND_CARD}\` node(s) mounted. Zero means the seat's hand never dealt; nonzero means the hand is mounted but not visible at this viewport`
                );
            }
            // Right-press at COORDINATES rather than `locator.click()`.
            // `CardPreview` binds the gesture on the card's
            // `[data-card-tilt-root]` ANCESTOR on purpose (a `preserve-3d`
            // wrapper around an `overflow-hidden` box flattens the subtree, so
            // a real right-click hit-tests to that ancestor and never reaches a
            // handler on the card itself — see `card-preview.tsx`). Playwright's
            // actionability check reads that same hit target as an intercepting
            // element and times out, so the lane has to press where a user
            // presses instead of asking the locator's permission.
            const box = await card.boundingBox();
            if (!box) {
                throw new Unreachable(
                    "the topmost hand card has no layout box — it is mounted but occupies no space, so there is nothing to right-press"
                );
            }
            await page.mouse.click(
                box.x + box.width / 2,
                box.y + box.height / 2,
                {
                    button: "right",
                }
            );
            if (!(await visible(page, PREVIEW_ANCHORED, STEP_TIMEOUT))) {
                throw new Unreachable(
                    "right-pressing a hand card opened no anchored preview — the pin gesture is the only one that reaches the FULL Engine View slot at every viewport"
                );
            }
            // A pin that opened without its tree is the #2704 wiring bug, and it
            // is invisible to every offline suite: the panel is on screen, it is
            // just missing the thing this surface exists to measure.
            const tree = page.locator(ENGINE_VIEW_TREE).first();
            if ((await tree.count()) === 0) {
                throw new Unreachable(
                    "the anchored preview mounted without an Engine View slot — issue #2728's `[data-engine-view-tree]` well is absent"
                );
            }
            if ((await tree.locator("> *").count()) === 0) {
                throw new Unreachable(
                    "the Engine View well mounted EMPTY — `buildPreviewBody` is not deriving `engineTree`, or `CardPreviewFace` is not forwarding it (issue #2704)"
                );
            }
            await settle(page);
        },
        // Dismiss the pin once it has been measured. The board's own outside-
        // click handler would close it on the next surface's first click
        // anyway, but "anyway" is how a later walk inherits an overlay it never
        // accounted for — `game-stress` opens the Debug panel immediately after
        // this row.
        async cleanup(page) {
            await page.keyboard.press("Escape");
            await settle(page);
        },
    },
    {
        id: "game-stress",
        needsGame: true,
        settleTargets: [HAND_CARD],
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Game board — UI stress scenario",
        // The same promises as `game-board`, on the position built to crowd
        // them out: a 55-card board is where a controller row gets pushed
        // under the fold or painted over.
        asserts: [
            {
                label: "controller primary action",
                locator: { selector: '[data-controller-primary="action"]' },
                check: "reachable",
            },
            {
                label: "controller Pass Turn",
                locator: { role: "button", name: "Pass Turn" },
                check: "reachable",
            },
            {
                label: "hand card",
                locator: { selector: "[data-board-hand-card]" },
                check: "visible",
            },
        ],
        async walk(page, ctx) {
            await ensureStressBoard(page, ctx);
        },
    },
    {
        // Issue #3708 — the COMBAT DECLARATION screen. Its own row because it
        // is a different SCREEN from `game-board`: a dense control cluster the
        // ordinary board never mounts (the block CTA in the command slot, the
        // attack badges, the arrows between the two battlefields), and the one
        // screen whose controls a phone has to fit UNDER an attacked board.
        //
        // Its position is the only declared one whose `activePlayer` is
        // `"opp"`, and that is load-bearing rather than a slip: the block is a
        // turn-based action owed to the DEFENDING player (CR 509.1a), so a
        // combat the human seat is attacking in would render the opponent's
        // half and measure controls the viewer cannot act on. `priority` stays
        // on the human seat and `computeSoloViewerId` steers to the defender
        // through this whole window, so nothing here depends on the coin toss
        // — which is the property ADR 0132 §4 is actually about, and what
        // `ui-gate-game-scenarios.test.ts` now checks directly by rebuilding
        // each position and asking the engine WHO it owes its input to.
        //
        // The walk does not declare a block. It measures the window; playing
        // it would end the window and leave the next viewport a different
        // board.
        id: "game-combat",
        needsGame: true,
        cards: true,
        // PLAIN CSS, always: a settle target is handed to `querySelectorAll`
        // inside the page (`settle.ts`'s `sampleSource`), which knows nothing
        // of Playwright's `:has-text()` — a pseudo-class here does not narrow
        // the sample, it throws `SyntaxError` from `evaluate` and reports the
        // surface UNWALKED. The text locators below are for LOCATORS only.
        settleTargets: [BOARD_AREA],
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Combat — block declaration owed",
        // What a block window promises: the board still on screen under the
        // attack, and the declaration the defending seat owes, in the
        // controller's centre slot. The primary is asserted through the
        // `"action"` mark rather than by name (issue #3651's seam): a STATUS
        // pill in that slot means the board stopped offering the viewer the
        // decision this position exists to pose, and the two are the same
        // element with different marks.
        asserts: [
            {
                label: "controller primary action",
                locator: { selector: '[data-controller-primary="action"]' },
                check: "reachable",
            },
            {
                label: "block declaration CTA",
                locator: { role: "button", name: "No Blockers" },
                check: "reachable",
            },
            {
                label: "board under the attack",
                locator: { selector: "[data-board-area]" },
                check: "visible",
            },
        ],
        async walk(page, ctx) {
            await ensureScenarioBoard(page, ctx, ctx.combatScenarioLabel);
            if (!(await visible(page, BLOCK_DECLARATION_CTA, STEP_TIMEOUT))) {
                throw new Unreachable(
                    `the combat position loaded but no block-declaration control rendered — the position declares three confirmed attackers with the block owed to the human seat (CR 509.1), so either the viewing seat is not the defender or the command slot is off-screen at this viewport (${await topmostAt(page, "[data-controller-command-row], [data-controller-pod], [data-controller-landscape-strip]")})`
                );
            }
            // PARK THE POINTER before measuring. The walk arrives here having
            // clicked through the debug sheet, and Playwright leaves the mouse
            // wherever the last click put it — resting over a battlefield card
            // that is enough to raise a `CardPreview` panel, whose art paints
            // with square corners and broke the `cardsSquare` Floor at
            // 820x1180x2 (measured: one square corner, the preview's own art,
            // on a board whose cards are all rounded). A stray overlay is not
            // what this row measures, and `game-card-preview` owns that panel
            // deliberately.
            //
            // NO `Escape` HERE, and the omission is the whole point: on a board
            // with nothing open, Escape OPENS the Game Menu (a `z-modal` scrim
            // over the whole viewport). Measured — the run that pressed it
            // reported five green viewports for a screen that was the Game Menu
            // over a blurred board: cards `n0`, seven controls occluded, the
            // cleanup click refused by the scrim, and both rows after this one
            // UNWALKED. Escape is for a surface that HAS a dialog open
            // (`game-card-preview`, `game-manage-yields` below); here it would
            // manufacture one.
            await page.mouse.move(0, 0);
            await settle(page, [BOARD_AREA]);
        },
        // END the block window. The walk measures it; leaving it open hands the
        // next row a board mid-turn-based-action, and `ensureBoard`'s resume
        // branch could not raise a board affordance against one (measured: the
        // two rows after this one both read UNWALKED, at every viewport).
        // `No Blockers` is the legal empty declaration (CR 509.1a), so this
        // ends the window without inventing a block the position did not
        // declare.
        async cleanup(page) {
            await clickIfVisible(page, BLOCK_DECLARATION_CTA, STEP_TIMEOUT);
            await settle(page);
        },
    },
    {
        // Issue #3708 — a mid-resolution CARD CHOICE over the board (CR
        // 608.2). Its own row for the reason `game-card-preview` is one: it is
        // a modal with its own scroll port and its own confirm plate, mounted
        // over a board that keeps rendering underneath, and none of that
        // exists on any other row.
        //
        // The pick is from the OTHER seat's hand on purpose. An own-hand pick
        // toggles the cards in the hand fan — a screen `game-board` already
        // measures — while a pick from someone else's hand opens the modal
        // grid (`HandCardPick`), which is the list this row exists to measure.
        // Seven candidates, five of them eligible under the spell's own
        // filter, so the grid has something to scroll at phone width.
        id: "game-choice-prompt",
        // The modal picker IS `CardsPile` under `forceOpen` (issue #3420) —
        // same module as `game-zone-pile`, a different state of it.
        mounts: ["src/components/board/cards-pile.tsx"],
        needsGame: true,
        cards: true,
        settleTargets: [CHOICE_PICKER],
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Card-choice prompt — modal picker over the board",
        // The three things a card choice has to put on screen: the port the
        // candidates scroll in, a candidate, and the plate that commits the
        // pick. The confirm is addressed by its FULL name — `LibrarySearchConfirm`
        // renders `Done (${selected}/${max})`, and at assertion time (after the
        // walk settles, before its cleanup picks anything) the buffer is empty
        // and `max` is 1, so `Done (0/1)` is exact rather than approximate.
        asserts: [
            {
                label: "choice picker scroll port",
                locator: { selector: '[data-slot="game-dialog-column"]' },
                check: "visible",
            },
            {
                label: "choice candidate tile",
                locator: {
                    selector:
                        '[data-slot="game-dialog-column"] [data-card-tilt-root]',
                },
                check: "visible",
            },
            {
                // VISIBLE, not reachable, and the difference is the app being
                // right rather than the lane being lenient: the plate is
                // `disabled` until the buffer holds `min` cards
                // (`LibrarySearchConfirm`'s `canSubmit`), and at assertion time
                // nothing is picked yet — so `reachable`, which trial-clicks,
                // promises something this screen cannot offer and failed at all
                // five viewports with `not actionable`. Same shape as the
                // lobby's `Loadout primary action`, visible for the same
                // reason (it is disabled with no deck).
                label: "choice confirm plate",
                locator: { role: "button", name: "Done (0/1)" },
                check: "visible",
            },
        ],
        async walk(page, ctx) {
            await ensureScenarioBoard(page, ctx, ctx.choiceScenarioLabel);
            // ONE pass resolves the spell: the position banks the other one
            // (CR 117.4, `passCount: 1`), which is what keeps this walk a
            // single click instead of a solo-mode round of two.
            if (
                !(await clickIfVisible(page, PASS_PRIORITY_CTA, STEP_TIMEOUT))
            ) {
                throw new Unreachable(
                    "the choice position loaded but offered the human seat no Pass control — the spell on the stack resolves on one pass, so without it this surface cannot reach its prompt"
                );
            }
            if (!(await visible(page, CHOICE_PICKER, STEP_TIMEOUT))) {
                throw new Unreachable(
                    "passing resolved the spell but no modal picker opened — a `choose-hand-card` choice over ANOTHER seat's hand is what mounts `HandCardPick`; an own-hand pick would toggle in the hand fan instead and this row would be measuring the board again"
                );
            }
            // EXACTLY seven, not "at least five". The position is declared and
            // deterministic, so a grid that renders six is a regression in the
            // very thing this row measures — and a floor of five would let it
            // through while the message below still claimed seven.
            const candidates = await page.locator(CHOICE_PICKER_CARD).count();
            if (candidates !== 7) {
                throw new Unreachable(
                    `the picker opened with ${candidates} candidate(s) — the position declares seven (five of them eligible under the spell's own filter), and this row exists to measure that list scrolling at phone width`
                );
            }
            await settle(page, [CHOICE_PICKER]);
        },
        // ANSWER the choice. A pending choice is not scenery: the modal is
        // `forceOpen`, so it paints over the debug sheet's edge toggle, and the
        // next row's `ensureScenarioBoard` could not open the sheet to load its
        // own position. Loading a scenario clears mid-flight decisions
        // (`buildStateFromScenario`, issue #3515) — but only once it can be
        // reached, which is exactly what this undoes.
        // BOTH clicks are required, and the second is the one that matters.
        // Picking a tile only toggles the shared buffer: `GridCard` does call
        // `onClose()` beside the pick, but `CardsPile`'s `setIsOpen`
        // short-circuits while `forceOpen` is set, so the dialog stays up and
        // nothing submits on its own — `usePendingChoiceBuffer.submit()` has
        // exactly one caller, `LibrarySearchConfirm`'s Done plate. The picker
        // closes when the server resolves the choice and `HandCardPick` goes
        // inactive, which is what the next row needs: its
        // `ensureScenarioBoard` has to reach the debug sheet's edge toggle,
        // and a `forceOpen` modal paints over it.
        async cleanup(page) {
            try {
                await page
                    .locator(CHOICE_PICKER_CARD)
                    .first()
                    .click({ timeout: STEP_TIMEOUT });
                if (await visible(page, CHOICE_PICKER_CONFIRM, 2000)) {
                    await page
                        .locator(CHOICE_PICKER_CONFIRM)
                        .first()
                        .click({ timeout: STEP_TIMEOUT });
                }
            } catch {
                // Cleanup is hygiene — `index.ts`'s `measure()` swallows a
                // failure here, and the next row reports a picker left standing
                // in its own Unreachable reason.
            }
            await settle(page);
        },
    },
    {
        // Issue #3731 — "a source of your choice" picked ON THE STACK (CR
        // 609.7a: a spell on the stack is a legal source). Its own row because
        // the candidate is not on the board at all: the stack panel's row for
        // the spell turns into a pick control, the one place a resolution
        // choice is answered from the stack, and no other row stages it.
        //
        // The position is a Circle of Protection: Red activation over the
        // other seat's Lightning Bolt. Two red candidates, one per pool — the
        // Bolt on the stack and Gray Ogre on the battlefield — so the stack
        // row is offered BESIDE a board candidate, as it is in play. The
        // ability's own stack row is not a candidate (an ability is not a
        // source), which is why the walk can demand exactly one enabled row.
        id: "game-source-choice",
        cards: true,
        needsGame: true,
        settleTargets: [GAME_STACK],
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Source choice — a spell on the stack as the candidate",
        // The candidate this row exists for, and the prompt's commit plate.
        // The plate is VISIBLE, not reachable: `Done` is disabled until the
        // buffer holds the choice's one pick, and the walk picks nothing
        // before the asserts run (its cleanup does).
        asserts: [
            {
                label: "stack source candidate",
                locator: { selector: SOURCE_CHOICE_STACK_CANDIDATE },
                check: "reachable",
            },
            {
                label: "source choice confirm plate",
                locator: { role: "button", name: "Done" },
                check: "visible",
            },
        ],
        async walk(page, ctx) {
            await ensureScenarioBoard(page, ctx, ctx.sourceChoiceScenarioLabel);
            // ONE pass resolves the ability (CR 117.4, `passCount: 1`) and
            // raises its `pick-source` choice (CR 608.2).
            if (
                !(await clickIfVisible(page, PASS_PRIORITY_CTA, STEP_TIMEOUT))
            ) {
                throw new Unreachable(
                    "the source-choice position loaded but offered the human seat no Pass control — the Circle's ability resolves on one pass, so without it this surface cannot reach its prompt"
                );
            }
            if (
                !(await visible(
                    page,
                    SOURCE_CHOICE_STACK_CANDIDATE,
                    STEP_TIMEOUT
                ))
            ) {
                throw new Unreachable(
                    `passing resolved the ability but no stack row turned into a source pick — the choice's candidates include Lightning Bolt on the stack (CR 609.7a), so either the choice never reached the client or the stack panel is folded or unmounted at this viewport (${await topmostAt(page, GAME_STACK)})`
                );
            }
            // EXACTLY one: the Bolt. The ability's row is not a source, and a
            // second enabled row means the panel offers what the server would
            // refuse.
            const candidates = await page
                .locator(SOURCE_CHOICE_STACK_CANDIDATE)
                .count();
            if (candidates !== 1) {
                throw new Unreachable(
                    `the stack panel offered ${candidates} source pick(s) — the position declares one spell on the stack under the resolving ability, so exactly one row is a candidate`
                );
            }
            await page.mouse.move(0, 0);
            await settle(page, [GAME_STACK]);
        },
        // ANSWER the choice: pick the Bolt, commit it. A standing choice would
        // hand the next row a board mid-resolution, and that row's
        // `ensureScenarioBoard` loads its own position over it.
        async cleanup(page) {
            try {
                await page
                    .locator(SOURCE_CHOICE_STACK_CANDIDATE)
                    .first()
                    .click({ timeout: STEP_TIMEOUT });
                await clickIfVisible(
                    page,
                    'button:text-is("Done")',
                    STEP_TIMEOUT
                );
            } catch {
                // Cleanup is hygiene — `index.ts`'s `measure()` swallows a
                // failure here, and the next row reports what it found.
            }
            await settle(page);
        },
    },
    {
        // Issue #9326 — the stack rows' Targets blocks over a six-object
        // stack: graveyard cards named with their position, a player, and a
        // spell on the stack, the lines the zone-card arrows leave from.
        id: "game-stack-targets",
        cards: true,
        needsGame: true,
        settleTargets: [GAME_STACK],
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Stack targets — rows list their targets (issue #9326)",
        // The Targets block of a row and one of its lines: a graveyard card
        // named with its position, the line its arrow leaves from.
        asserts: [
            {
                label: "stack row Targets block",
                locator: { selector: "[data-stack-targets]" },
                check: "visible",
            },
            {
                label: "stack target line",
                locator: { selector: "[data-stack-target-line]" },
                check: "visible",
            },
        ],
        async walk(page, ctx) {
            await ensureScenarioBoard(page, ctx, ctx.stackTargetsScenarioLabel);
            if (
                !(await visible(page, "[data-stack-target-line]", STEP_TIMEOUT))
            ) {
                throw new Unreachable(
                    "the stack-targets position loaded but no stack row showed a target line — is the stack panel collapsed at this viewport?"
                );
            }
            await settle(page);
        },
    },
    {
        // The Bo3 between-Games gate (issue #9560). The lane's solo game is
        // forced to it through the seam, which shares the Debug panel's body
        // (`forceBo3Sideboarding`); the Game-Over interstitial's "Continue to
        // Sideboarding" is the one click the walk makes, so the dialog is
        // reached the way a player reaches it. The row ENDS the Match it
        // forced (cleanup concedes it): an undecided Match blocks the next
        // row's fresh game.
        id: "game-sideboarding",
        // Printed cards cascade in type columns (issue #9820).
        cards: true,
        mounts: ["src/components/board/sideboarding-dialog.tsx"],
        needsGame: true,
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Sideboarding between Bo3 games (score 0–1)",
        asserts: [
            {
                label: "dialog: Sideboarding",
                locator: { role: "dialog", name: "Sideboarding" },
                check: "visible",
            },
            {
                label: "primary: Ready",
                // Named "Ready for game N" (issue #9820): the state
                // attribute is the stable seam.
                locator: { selector: "[data-ready-state]" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            if (
                !ctx.createdGame ||
                !(await forceSideboardingThroughSeam(page, ctx))
            ) {
                await ensureBoard(page, ctx);
                if (!ctx.createdGame) {
                    throw new Unreachable(
                        "an active game the lane did not create is in progress; forcing its Match to sideboarding would clobber it. Finish or concede it, then re-run"
                    );
                }
                if (!(await forceSideboardingThroughSeam(page, ctx))) {
                    throw new Unreachable(
                        "the seam found no solo game in play to put at the sideboarding gate, right after the lobby reached the lane's board"
                    );
                }
            }
            // The position the last seam load recorded is gone with the game.
            ctx.loadedPosition = undefined;
            if (
                !(await clickIfVisible(
                    page,
                    'button:has-text("Continue to Sideboarding")',
                    10_000
                ))
            ) {
                throw new Unreachable(
                    'the board offered no "Continue to Sideboarding" after the seam forced the gate'
                );
            }
            await settle(page);
        },
        async cleanup(page, ctx) {
            await page.keyboard.press("Escape");
            await settle(page);
            if (!ctx.createdGame) return;
            const trace: string[] = [];
            if (await concedeLaneGame(page, ctx, trace)) {
                ctx.createdGame = false;
                return;
            }
            throw new Error(
                `could not end the Match the sideboarding row forced — the next rows will read as unreachable [${trace.join("; ")}]`
            );
        },
    },
    {
        // Issue #3629 — the "Manage yields" box, open over the board. Its own
        // row because it is a different SCREEN (a dialog with its own scroll
        // body and one remove control per entry), and one that only exists
        // while the viewing seat HOLDS a **Yield**.
        //
        // The yield goes on the BOTTOM of a two-object stack, never the top: a
        // yield on the top object makes the seat holding priority pass at once
        // (`shouldAutoPassYield`), which in solo mode hands the view to the
        // other seat — whose store is empty — and the control is gone before
        // the walk can click it.
        //
        // The LAST game row, so it ENDS the solo game its scenario was loaded
        // into: the lobby rows of the next viewport pass refuse to start while
        // the account still holds a game the lane did not create there.
        id: "game-manage-yields",
        // The yields box is open over the board at measurement (issue #3420).
        mounts: ["src/components/board/manage-yields-dialog.tsx"],
        needsGame: true,
        entries: ["src/routes/lobby.route.tsx", "src/routes/game.route.tsx"],
        label: "Manage yields box — one yield held",
        // The box, the row for the yield the walk just held, and that row's
        // remove action — the one verb this box exists for.
        asserts: [
            {
                label: "manage yields box",
                locator: { selector: "[data-manage-yields-box]" },
                check: "visible",
            },
            {
                label: "yield row",
                locator: { selector: "[data-manage-yields-row]" },
                check: "visible",
            },
            {
                label: "yield row remove action",
                locator: { selector: "[data-manage-yields-remove]" },
                check: "reachable",
            },
        ],
        async walk(page, ctx) {
            // The ONE row that still loads its position through the Debug
            // sheet's clicks (issue #9272): every other row takes the seam's
            // deep link, and a deep link proves the board, never the path a
            // tester loads positions through.
            await ensureScenarioBoard(
                page,
                ctx,
                ctx.yieldsScenarioLabel,
                "sheet"
            );
            const toggles = page.locator(STACK_YIELD_TOGGLE);
            if (!(await visible(page, STACK_YIELD_TOGGLE, STEP_TIMEOUT))) {
                throw new Unreachable(
                    "the yields scenario loaded but no stack row offered a yield toggle — is the stack panel collapsed at this viewport?"
                );
            }
            const count = await toggles.count();
            if (count < 2) {
                throw new Unreachable(
                    `the stack panel shows ${count} yield toggle(s) — the walk needs two objects so it can yield the BOTTOM one without auto-passing`
                );
            }
            await toggles.last().click({ timeout: STEP_TIMEOUT });
            if (
                !(await clickIfVisible(page, MANAGE_YIELDS_CTA, STEP_TIMEOUT))
            ) {
                throw new Unreachable(
                    'holding a yield rendered no visible "Manage yields" control in the stack panel header'
                );
            }
            if (!(await visible(page, MANAGE_YIELDS_ROW, STEP_TIMEOUT))) {
                throw new Unreachable(
                    "the Manage yields box opened without a row for the yield just held"
                );
            }
            await settle(page);
        },
        async cleanup(page, ctx) {
            await page.keyboard.press("Escape");
            await settle(page);
            if (!ctx.createdGame) return;
            const trace: string[] = [];
            if (await concedeLaneGame(page, ctx, trace)) {
                ctx.createdGame = false;
                return;
            }
            throw new Error(
                `could not end the solo game this lane created — the lobby rows of the next viewport will read as unreachable [${trace.join("; ")}]`
            );
        },
    },
];

export const SURFACE_IDS: readonly string[] = SURFACES.map((s) => s.id);
