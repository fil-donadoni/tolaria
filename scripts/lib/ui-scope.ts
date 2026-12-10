/**
 * Which `check:ui` surfaces a diff can reach.
 *
 * THE ARGUMENT. A surface's rendered layout is a function of three inputs:
 *   1. its route module's import closure — scoped EXACTLY, by `import-graph.ts`;
 *   2. the global styling inputs (stylesheets, design tokens, the shell
 *      every route renders inside, the catalogue gate it mounts) — which
 *      always force the full run, because they can move every surface. A
 *      shared UI primitive (`src/components/ui/**`) is NOT one of them: it
 *      moves only the surfaces that render it, so its closure places it like
 *      any module (issue #10230, ADR 0131 Amendment);
 *   3. deployment data — pinned by the per-run lane account.
 *
 * FAIL-CLOSED, like `check:lane`'s `classifyPath`: a changed path narrows the
 * run only when a rule affirmatively places it. Anything no rule places and no
 * entry closure contains forces `full`. "Unknown" means "run everything".
 *
 * A path is placed, in this order:
 *   - the `check:ui` lane itself (`scripts/ui-gate/**`: walks, probe, floors)
 *     → `full`: it changes what every surface's measurement means — EXCEPT
 *     `surfaces.ts`, whose hunks inside `SURFACES` elements select exactly the
 *     surfaces they edit (`ui-surface-edits.ts`); a hunk in a
 *     shared helper, selector or table there is still `full`;
 *   - the router or the shell's route table, when the diff only registers a
 *     new static route (`ui-route-registration-edits.ts`) →
 *     contributes nothing: the new route module is placed by its own closure;
 *   - in the BUILD configuration's closure (`vite.config.ts` and what it
 *     imports, e.g. `scripts/lib/build-define.ts`) → `full`: it shapes the
 *     bundle every route is served from — EXCEPT `vite.config.ts` itself when
 *     every changed line is render-inert (its dev-server proxy table, issue
 *     #10616, `ui-boot-config-regions.ts`);
 *   - NON-DOM (tests, scripts, markdown) → contributes nothing;
 *   - a RENDER-INERT module — every changed line, on both sides, a comment,
 *     an event handler's body or an import only handlers read
 *     (`ui-render-inert.ts`) → contributes nothing: no hunk of
 *     it can move a pixel, so neither its closure nor any rule below applies;
 *   - reachable from the shell, the build or a surface ONLY through
 *     `import type` / `export type` statements → contributes nothing: the
 *     build erases those, so no code of it runs on any screen
 *     (a type change that matters fails `check:ts`, not a walk);
 *   - a STYLESHEET whose every changed line sits in a class-only rule (or a
 *     `@keyframes` such a rule names, or a comment) → the surfaces whose
 *     closure holds a module writing those classes; an owner in the shell
 *     → `full` (`ui-stylesheet-scope.ts`, issue #9295);
 *   - GLOBAL (`globalReason`) → `full`;
 *   - in the app SHELL's closure (`src/main.tsx`, not descending into route
 *     modules, the catalogue gate nor a closed-by-default shell overlay,
 *     `SHELL_DEFERRED_OVERLAYS`) → `full`: the shell renders around every
 *     surface — EXCEPT a module the shell reaches only through an import
 *     the `Sentry.init` options alone read (`bootConfigOnlyModules`, issue
 *     #10474): placed by the surface closures that hold it, else nothing;
 *   - reached from the shell only through the CATALOGUE GATE (the lazy chunk
 *     that loads the catalogue into the card registry) → selects
 *     every surface that reads that registry, or `full` if none does;
 *   - a SHARED MODEL (`SharedModelScope`: a page model or catalogue component
 *     declared in `scripts/ui-gate/shared-models.ts`) whose module both its
 *     specimen surface and its control surface hold in their closures →
 *     selects exactly those two, never every importer (ADR 0131's
 *     shared-model amendment); a declaration either closure contradicts
 *     falls through to the rule below. Only the declared module narrows: a module in its
 *     closure is placed by its own importers;
 *   - in one or more surfaces' closures → selects those surfaces;
 *   - in no closure at all, and SERVER-ONLY (`isServerOnlyPath`: `convex/**`
 *     or `data/**` outside `convex/_generated/`) → contributes nothing: the
 *     walk runs the tree's frontend against whatever functions the shared
 *     deployment serves, and never pushes Convex functions (ADR 0131
 *     amendment). A module the frontend DOES import is in a
 *     closure and was placed above;
 *   - in no closure at all, but reachable ONLY from a STAFF-ONLY route entry
 *     (`isStaffOnlyRouteEntry`: the admin pages, `/admin/draft-lab`) →
 *     contributes nothing: staff tooling is out of `check:ui`'s scope, so no
 *     surface walks it and its private modules must not force `full` (ADR 0131
 *     amendment, owner ruling). A module an admin page SHARES with
 *     a product surface is in that surface's closure and was placed above;
 *   - otherwise → `full`.
 *
 * The tester debug sheet needs no rule of its own: `game.route.tsx` imports it,
 * so its whole subtree sits in the game surfaces' closures and a change there
 * still walks them (they render its edge toggle).
 *
 * A SURFACE'S CLOSURE is its route entries' import closure — except for a
 * SPECIMEN row. `/admin/design-system` mounts ~30 dialogs and
 * pickers one at a time behind openers, and every one of those rows declared
 * the page's route as its entry, so any file in that page's closure walked all
 * of them: one PR changed one admin hook and paid 34 surfaces × 5 viewports.
 * A specimen row (`ScopeSurface.specimen`) is selected by the closure of what
 * it measures instead — three parts, each taken from the same graph:
 *   1. the PAGE scaffolding: its entries' closure, not descending into any
 *      SECTION module of the page — a specimen section, or a sibling module
 *      named like one (`sections-*.tsx` beside `sections-overlays.tsx`):
 *      the frame every row shares is the layout and the census page's own
 *      controls, never the swatches another section renders;
 *   2. its SECTION's closure, not descending into any row's mount (the openers
 *      and fixture props of that section: a change there selects every row of
 *      the section, and no other section's);
 *   3. its own `mounts` closure — the module the probe photographs.
 * The soundness argument is re-made at this granularity in ADR 0131's
 * amendment; the residual it accepts (a mount a section renders
 * unconditionally, a sibling section's frame under an open layer) only the
 * full `check:ui --all` walk sees — run by hand, with no
 * automated backstop.
 *
 * An empty `scoped` result is valid: a test-only diff owes no browser time.
 *
 * ACCEPTED HOLE — Tailwind's class scan. `src/index.css` declares no `@source`,
 * so Tailwind v4 builds its utilities from class names found in every
 * non-ignored file. Deleting the LAST literal occurrence of a class from a
 * file outside a surface's closure (a test, another route) can drop a rule a
 * surface only ever assembles at runtime. A class written literally in the
 * surface's own components is in its closure and keeps the rule alive, so the
 * hole is limited to runtime-built class strings; it is recorded, not closed.
 */
import * as fs from "node:fs";
import * as nodePath from "node:path";
import {
    APP_ALIASES,
    resolveSpecifier,
    type ImportGraph,
} from "./import-graph";
import { additiveRegistrationsSinceBase } from "./ui-route-registration-edits";
import { isStaffOnlyRouteEntry } from "./ui-staff-routes";
import {
    bootConfigImports,
    renderInertSinceBase,
    type RenderInert,
} from "./ui-render-inert";
import { stylesheetOwnersSinceBase } from "./ui-stylesheet-scope";
import type { SurfaceEdits } from "./ui-surface-edits";

/** The module that boots the app; its closure, minus route modules, is the shell. */
export const SHELL_ENTRY = "src/main.tsx";
/** The module that mounts every route. A surface entry must be one of its imports. */
export const ROUTER_MODULE = "src/router.tsx";
/** The build configuration; its closure shapes every route's bundle. */
export const BUILD_CONFIG = "vite.config.ts";
/** The loading gate the shell mounts, as a lazy chunk, around every route
 *  that is not a `lightSurface`; it fetches the catalogue into the registry. */
export const CATALOGUE_GATE = "src/components/ui/catalogue-gate.tsx";
/** The card registry the gate fills: the only way a surface reads what the
 *  gate loads. */
export const CARD_REGISTRY = "convex/cards/registry.ts";
/** The lane's own walks, probe and floors. */
export const UI_GATE_DIR = "scripts/ui-gate/";
/** The one lane file that also holds per-surface definitions. */
export const SURFACES_FILE = "scripts/ui-gate/surfaces.ts";

/** A surface as the scoper sees it: an id, its declared route entry modules
 *  and, for a specimen row, what it measures (`Surface` in `surfaces.ts`). */
export interface ScopeSurface {
    id: string;
    entries: readonly string[];
    /** The modules on screen when the probe measures this surface. Read
     *  only for a specimen row; a route surface is its entries' closure. */
    mounts?: readonly string[];
    /** A specimen row (issue #4913): one `mounts` module opened from the
     *  page's `section` module. Scoped by mounts + section + page scaffolding,
     *  never by the whole route closure every row on that page shares. */
    specimen?: { readonly section: string };
}

/**
 * A SHARED MODEL and the two surfaces a diff to it walks (issue #11640, ADR
 * 0131 amendment): a page model or catalogue component most pages render, so
 * its closure placement would walk every importer. Its `specimen` (the
 * `/admin/design-system` surface that shows it in isolation) and one real
 * `control` page (a route that renders it in context) stand for them. The
 * table is `SHARED_MODEL_SCOPE` (`scripts/ui-gate/shared-models.ts`).
 */
export interface SharedModelScope {
    /** Repo-relative path of the model's module. */
    module: string;
    /** Surface id of its specimen on the design-system page. */
    specimen: string;
    /** Surface id of the one real page that renders it in context. */
    control: string;
}

/**
 * Three outcomes (issue #6144). `full` is CERTAINTY: the path is a global input
 * (a stylesheet, the shell, the build config, the lane's own tooling) and every
 * surface can move. `undecided` is DOUBT: no rule places the path, or the
 * scope could not be computed — a question a person answers in seconds, which
 * a 9–22 minute walk must not answer by default. Neither walks anything on its
 * own: `check:ui` prints the impact / the doubt and exits
 * `UI_SCOPE_UNDECIDED_EXIT`; only `--all` or `--surface=` spends browser time.
 */
export type UiScope =
    | { kind: "scoped"; surfaces: string[] }
    | { kind: "full"; reason: string }
    | { kind: "undecided"; reasons: string[] };

/** `check:ui`'s exit when the scope is full or undecided and nobody chose a
 *  walk (issue #6144): nothing ran, no browser started. Distinct from 0–4
 *  and from `INFRA_EXIT`. */
export const UI_SCOPE_UNDECIDED_EXIT = 5;

/** The AFK marker: an `afk-pass` job sets `TOLARIA_LOOP_DRAIN` and
 *  `GITHUB_ACTIONS`; `session-origin` reads the first (issue #3144). */
export function isAfkSession(env: NodeJS.ProcessEnv = process.env): boolean {
    return Boolean(env.TOLARIA_LOOP_DRAIN) || env.GITHUB_ACTIONS === "true";
}

export { isStaffOnlyRouteEntry } from "./ui-staff-routes";

/** `src/routes/**\/*.route.tsx` — the naming the router's route modules carry. */
export function isRouteModulePath(path: string): boolean {
    return /^src\/routes\/(?:[^/]+\/)*[^/]+\.route\.tsx$/.test(path);
}

/** Paths that cannot reach the DOM at all. Anchored narrowly on purpose. */
export function isNonDomPath(path: string): boolean {
    return (
        /(?:^|\/)__tests__\//.test(path) ||
        /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path) ||
        /^scripts\//.test(path) ||
        // CI workflows and actions: run by GitHub, bundled into no page
        // (owner ruling, issue #9000).
        path.startsWith(".github/") ||
        // The headless self-play harness: run by scripts and bot tests, imported
        // by no route (issue #6941).
        path.startsWith("src/lib/ai/selfplay/") ||
        /\.md$/.test(path)
    );
}

/** `data/` directories the client loads through `import.meta.glob` (`?url`,
 *  eager): the import graph follows no glob, so they sit in no closure yet
 *  ship the card data every screen renders. */
const GLOB_LOADED_DATA_DIRS = ["data/catalogue/", "data/full-catalogue/"];

/** The REGENERATED card-catalogue artefacts (`catalogue:pack` /
 *  `derive:regenerate`), rewritten by every PR that adds or graduates a card.
 *  Owner ruling (issue #3219): they place on no surface — the data changes
 *  which cards exist, never a layout, and the UI that renders a new card's
 *  affordance is a `src/` file the diff places on its own. */
const REGENERATED_CATALOGUE_DIR = "data/catalogue/";

/**
 * A path only the server or tooling reads: `convex/**` or `data/**`, minus
 * `convex/_generated/**` (the frontend imports `api` from it) and the
 * glob-loaded catalogue artifacts. Meaningful only for a path no closure
 * contains — the closure rules run first.
 */
export function isServerOnlyPath(path: string): boolean {
    if (path.startsWith("convex/_generated/")) return false;
    if (GLOB_LOADED_DATA_DIRS.some((dir) => path.startsWith(dir))) return false;
    return path.startsWith("convex/") || path.startsWith("data/");
}

/**
 * Why `path` can move every surface, or `null`. These are the inputs no import
 * closure accounts for (a stylesheet is applied by the cascade, a public asset
 * by URL) or that every route shares by construction. A module some surfaces
 * import is never listed here: its closure membership is its scope.
 */
export function globalReason(path: string): string | null {
    if (path === "index.html") return "the HTML document every route loads";
    if (path.startsWith("public/")) return "a public asset, served by URL";
    if (/\.css$/.test(path)) return "a stylesheet";
    if (path === "src/lib/design-tokens.ts") return "a design-token source";
    // A shared UI primitive (`src/components/ui/**`) is NOT global (issue
    // #10230, ADR 0131 Amendment): it moves only the surfaces that render it,
    // and rendering means importing, so the closures below place it. The one
    // primitive every route renders without importing it is the catalogue
    // gate the shell mounts lazily.
    if (path === CATALOGUE_GATE) {
        return "the catalogue gate, mounted around every route";
    }
    if (path === SHELL_ENTRY || path === "src/app-router.tsx") {
        return "the app shell";
    }
    if (path === ROUTER_MODULE) return "the router";
    return null;
}

/**
 * Shell overlays that render NOTHING until opened (issue #10230, ADR 0131
 * Amendment). The shell mounts each one on every route, closed: a closed
 * base-ui dialog mounts no portal and no DOM, so nothing in its closure can
 * move a walked surface — which the walk never opens it on. Each is opened
 * and measured by the specimen row that names it in `mounts`
 * (`ui-scope-shell.test.ts` pins that every entry has one), so its closure
 * places it there instead of forcing FULL through the shell.
 *
 * Criterion for a new row, reviewed like any scoper rule: (1) the shell's
 * only use of the module is that closed-by-default mount; (2) closed, it
 * renders no element at all (no trigger, no placeholder); (3) a specimen
 * row mounts it. The opener (a floating button, a header item) stays in the
 * shell closure and still forces FULL.
 */
export const SHELL_DEFERRED_OVERLAYS: readonly string[] = [
    "src/components/bug-report/bug-report-dialog.tsx",
    "src/components/cards/card-search-overlay.tsx",
];

/**
 * Display tables the shell reaches whose shell rendering a Set-table edit
 * cannot move (issue #11858, owner ruling 2026-12-05). The shell reads them
 * only through `app-return-banner` → `limitedEventName` → `limitedOrigin`,
 * which prints the name of a Limited event's own Sets — names `set-meta-sync`
 * regenerates verbatim from Scryfall. Their closures place them instead
 * (the deck builder's Set filter, the Limited surfaces), so a `set-meta-sync`
 * diff walks those, not all 84 surfaces.
 *
 * Criterion for a new row, reviewed like any scoper rule: (1) data, no
 * component; (2) the shell renders only text it looks up for a key the shell
 * already holds; (3) a surface's closure contains it.
 */
export const SHELL_DISPLAY_TABLES: readonly string[] = [
    "convex/cards/setMeta.ts",
    "data/set-meta.json",
];

/**
 * Public assets placed by the module that builds their URL (issue #11858):
 * a vendored Set icon is served by URL, so no import edge reaches it, but
 * only `set-symbol.tsx` names `/set-icons/` — the surfaces whose closure
 * contains it are the ones an icon can move. Any other `public/` path stays
 * global.
 */
export const PUBLIC_ASSET_OWNERS: readonly { prefix: string; owner: string }[] =
    [
        {
            prefix: "public/set-icons/",
            owner: "src/components/lobby/deck-builder/set-symbol.tsx",
        },
    ];

/** The module that places a public asset, or `null` for a global one. */
export function publicAssetOwner(path: string): string | null {
    return (
        PUBLIC_ASSET_OWNERS.find((r) => path.startsWith(r.prefix))?.owner ??
        null
    );
}

/** What renders around every surface: the shell entry's runtime closure, not
 *  descending into route modules, the lazily-loaded catalogue gate (which
 *  `computeUiScope` places on its own) nor a closed-by-default shell overlay
 *  (`SHELL_DEFERRED_OVERLAYS`, placed by its specimen row). */
export function shellClosure(graph: ImportGraph): Set<string> {
    return graph.closureOf(SHELL_ENTRY, { prune: prunedFromShell });
}

/** Where the shell closure stops: a route module, the catalogue gate, a
 *  closed-by-default shell overlay. */
function prunedFromShell(path: string): boolean {
    return (
        isRouteModulePath(path) ||
        path === CATALOGUE_GATE ||
        SHELL_DEFERRED_OVERLAYS.includes(path)
    );
}

/** What a module the shell reaches only through boot configuration may not
 *  be: a component file (`.tsx`) or a non-module (a stylesheet, an asset). */
const BOOT_ONLY_MODULE = /\.(?:[cm]?[jt]s)$/;

/**
 * The modules the app shell reaches ONLY through a boot-configuration import
 * of `SHELL_ENTRY` (issue #10474): an import whose every binding is read only
 * inside the `Sentry.init` options (`bootConfigImports`,
 * `ui-boot-config-regions.ts`) — the sampler and the send filter PR #10452
 * moved into `~/lib/diagnostics/tracing`. The SDK calls them on its own
 * events; render never reads what they return, so such a module renders
 * around no surface and must not force FULL through the shell rule.
 *
 * Fail-closed — the set is EMPTY (every shell module stays FULL) when the
 * entry cannot be read or parsed, names a module through a template
 * `import()`, or when any module in the set is a component file (`.tsx`), a
 * stylesheet or an asset. A target the entry ALSO names any other way (a
 * second import, an `export … from`, a dynamic import) is no target, and a
 * module reached through some other shell path stays in the shell.
 *
 * ACCEPTED RESIDUAL: such a module's top level runs once at boot; a plain
 * `.ts` module with a DOM side effect at load is not recognised.
 */
export function bootConfigOnlyModules(graph: ImportGraph): Set<string> {
    let source: string;
    try {
        source = fs.readFileSync(
            nodePath.join(graph.root, SHELL_ENTRY),
            "utf8"
        );
    } catch {
        return new Set();
    }
    const read = bootConfigImports(SHELL_ENTRY, source);
    if (read === null || read.admitted.length === 0) return new Set();
    const resolve = (spec: string) =>
        resolveSpecifier(SHELL_ENTRY, spec, APP_ALIASES, graph.isFile);
    const elsewhere = new Set(read.others.map(resolve));
    const targets = new Set<string>();
    for (const spec of read.admitted) {
        const target = resolve(spec);
        if (target !== null && !elsewhere.has(target)) targets.add(target);
    }
    if (targets.size === 0) return new Set();
    // The shell without the entry's EDGES to the targets (never the target
    // files themselves: one another shell module imports stays in).
    const full = shellClosure(graph);
    const narrowed = new Set([SHELL_ENTRY]);
    for (const dep of graph.importsOf(SHELL_ENTRY)) {
        if (targets.has(dep) || prunedFromShell(dep)) continue;
        for (const p of graph.closureOf(dep, { prune: prunedFromShell })) {
            narrowed.add(p);
        }
    }
    const only = new Set([...full].filter((p) => !narrowed.has(p)));
    for (const p of only) {
        if (!BOOT_ONLY_MODULE.test(p) || p.endsWith(".d.ts")) return new Set();
    }
    return only;
}

export interface ComputeUiScopeInput {
    changed: readonly string[];
    surfaces: readonly ScopeSurface[];
    graph: ImportGraph;
    /** Which surfaces a diff to `SURFACES_FILE` edits, when the caller could
     *  derive it. Absent or `shared` keeps that file a full-lane path. */
    surfaceEdits?: SurfaceEdits | null;
    /** Changed paths whose diff only registers a new static route (issue
     *  #8409). Absent: derived from git at the graph's root. */
    additiveRegistrations?: ReadonlySet<string>;
    /** Changed stylesheets whose every changed line is confined to class
     *  rules, each with the modules that own those classes (issue #9295).
     *  Absent: derived from git at the graph's root. */
    stylesheetOwners?: ReadonlyMap<string, readonly string[]>;
    /** Changed modules whose every changed line is render-inert (issue
     *  #10393, `ui-render-inert.ts`): they select no surface. Absent:
     *  derived from git at the graph's root. */
    renderInert?: ReadonlySet<string>;
    /** Modules the shell reaches only through a boot-configuration import
     *  (issue #10474, `bootConfigOnlyModules`): outside the shell. Absent:
     *  derived from `SHELL_ENTRY` at the graph's root. */
    bootConfigOnly?: ReadonlySet<string>;
    /** The shared models a diff walks by specimen + control page instead of
     *  by every importer (issue #11640). Absent: none — every module is
     *  placed by its closure. */
    sharedModels?: readonly SharedModelScope[];
}

/** A JS/TS module: what an `import` names, so what `tsc` resolves. */
const MODULE_PATH = /\.(?:[cm]?[jt]sx?)$/;

/** Does a DELETED path — a changed path missing from the graph's tree, so
 *  deleted or renamed away by the diff — need no placement of its own (owner
 *  rule, issue #7459)? A deleted module is in no closure, so it would always read as a
 *  doubt; but every module that imported it must change in the same diff or
 *  `tsc` fails on the dangling import (`check:lane` runs it), and THOSE
 *  importers are placed by their own closures. So the surfaces it reached are
 *  selected through its importers, and a module nothing imported reached
 *  none.
 *
 *  Fail-closed wherever that premise breaks — the path stays a doubt:
 *   - not a JS/TS module: an asset or stylesheet is named by a string `tsc`
 *     never resolves (an `import.meta.glob`, too, names only data artefacts
 *     today, which this excludes);
 *   - a declaration file (`.d.ts`): ambient, imported by no specifier;
 *   - a SIBLING still resolves the same specifier (`foo.ts` deleted beside
 *     `foo/index.ts` or `foo.tsx`): every importer compiles unchanged and now
 *     runs a different module;
 *   - a template `import()` pattern can name it: that edge is in no
 *     importer's text. */
export function placedThroughImporters(
    path: string,
    graph: ImportGraph
): boolean {
    return (
        MODULE_PATH.test(path) &&
        !path.endsWith(".d.ts") &&
        !graph.isFile(path) &&
        !siblingResolves(path, graph) &&
        !graph.namedByPattern(path)
    );
}

const MODULE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];

/** Whether another file still answers the specifier `path` was resolved
 *  from: `stem.<ext>`, `stem/index.<ext>`, and — for `dir/index.<ext>` —
 *  `dir.<ext>`. */
function siblingResolves(path: string, graph: ImportGraph): boolean {
    const stem = path.replace(MODULE_PATH, "");
    const stems = [stem, `${stem}/index`];
    if (stem.endsWith("/index")) stems.push(stem.slice(0, -"/index".length));
    return stems.some((s) =>
        MODULE_EXTENSIONS.some((ext) => graph.isFile(`${s}${ext}`))
    );
}

export function computeUiScope({
    changed,
    surfaces,
    graph,
    surfaceEdits = null,
    additiveRegistrations = additiveRegistrationsSinceBase(changed, graph.root),
    stylesheetOwners = stylesheetOwnersSinceBase(changed, graph.root),
    renderInert = inertPaths(renderInertSinceBase(changed, graph.root)),
    bootConfigOnly = bootConfigOnlyModules(graph),
    sharedModels = [],
}: ComputeUiScopeInput): UiScope {
    const modelByModule = new Map(sharedModels.map((m) => [m.module, m]));
    const shell = shellClosure(graph);
    // Reached only through the Sentry.init options (issue #10474): not the
    // shell. Placed below by surface closures, else nothing.
    for (const file of bootConfigOnly) shell.delete(file);
    const build = graph.closureOf(BUILD_CONFIG);
    const specimens = specimenIndex(surfaces);
    const closures = surfaces.map((surface) => ({
        id: surface.id,
        files: surfaceClosure(surface, graph, specimens),
    }));
    // What only the catalogue gate reaches (issue #5379): the catalogue it
    // loads into the registry. A surface observes it solely by reading that
    // registry, and a load that breaks breaks every gated surface alike — so
    // the registry's readers carry it, and with no reader it stays `full`.
    const gateOnly = graph.closureOf(CATALOGUE_GATE);
    for (const file of shell) gateOnly.delete(file);
    const registryReaders = closures
        .filter((c) => c.files.has(CARD_REGISTRY))
        .map((c) => c.id);
    // A path the app names ONLY through type-only edges: in the type-inclusive
    // closure of the roots below and NOT in their runtime closure — taken
    // once, and only when a path lands in no surface's closure. The runtime
    // half is what keeps this fail-closed: the same roots reach, at runtime,
    // a route module no surface declares (the shell's closure is pruned at
    // route modules), and a file under such a route must still force FULL,
    // not read as "nothing runs it".
    let reach: { runtime: Set<string>; typed: Set<string> } | null = null;
    const typeOnlyReachable = (path: string): boolean => {
        if (reach === null) {
            const roots = [
                SHELL_ENTRY,
                BUILD_CONFIG,
                ...surfaces.flatMap((s) => [
                    ...s.entries,
                    ...(s.mounts ?? []),
                    ...(s.specimen ? [s.specimen.section] : []),
                ]),
            ];
            reach = { runtime: new Set(), typed: new Set() };
            for (const entry of roots) {
                for (const file of graph.closureOf(entry))
                    reach.runtime.add(file);
                for (const file of graph.closureOf(entry, { types: true }))
                    reach.typed.add(file);
            }
        }
        return reach.typed.has(path) && !reach.runtime.has(path);
    };

    // Everything the staff-only routes reach, type-only edges included — a
    // type change that matters fails `check:ts`, not a walk — MINUS whatever
    // any other router import reaches at runtime: a module an undeclared
    // (orphan) route also renders is walked by nothing and must stay `full`.
    // Built on first use, and only for a path no surface closure contains.
    let staffOnly: Set<string> | null = null;
    const staffOnlyReachable = (path: string): boolean => {
        if (staffOnly === null) {
            staffOnly = new Set();
            const other = new Set<string>();
            for (const entry of graph.importsOf(ROUTER_MODULE)) {
                if (isStaffOnlyRouteEntry(entry)) {
                    for (const file of graph.closureOf(entry, {
                        types: true,
                    })) {
                        staffOnly.add(file);
                    }
                } else {
                    for (const file of graph.closureOf(entry)) other.add(file);
                }
            }
            for (const file of other) staffOnly.delete(file);
        }
        return staffOnly.has(path);
    };

    const selected = new Set<string>();
    // DOUBT, collected: a certain-global path later in the diff still wins.
    const doubts: string[] = [];
    for (const path of [...changed].sort()) {
        if (additiveRegistrations.has(path)) continue;
        if (path === SURFACES_FILE && surfaceEdits?.kind === "surfaces") {
            for (const id of surfaceEdits.ids) selected.add(id);
            continue;
        }
        if (
            path === SURFACES_FILE &&
            surfaceEdits?.kind === "shared" &&
            surfaceEdits.unreadable
        ) {
            doubts.push(`${path}: ${surfaceEdits.reason}`);
            continue;
        }
        if (path.startsWith(UI_GATE_DIR)) {
            return {
                kind: "full",
                reason: `${path} is the check:ui lane itself (walks, probe, floors)${
                    path === SURFACES_FILE && surfaceEdits?.kind === "shared"
                        ? ` — ${surfaceEdits.reason}`
                        : ""
                }`,
            };
        }
        // The build configuration ITSELF, every changed line in its
        // dev-server proxy table or trivia (issue #10616): it shapes no
        // bundle. A module in its closure stays FULL.
        if (
            build.has(path) &&
            !(path === BUILD_CONFIG && renderInert.has(path))
        ) {
            return {
                kind: "full",
                reason: `${path} is in the build configuration's closure (${BUILD_CONFIG})`,
            };
        }
        if (isNonDomPath(path)) continue;
        // Every changed line render-inert (issue #10393): neither its closure
        // nor any rule below applies — nothing it changed can move a pixel.
        if (renderInert.has(path)) continue;
        const owners = stylesheetOwners.get(path);
        if (owners !== undefined) {
            // A class-confined stylesheet diff (issue #9295): placed by the
            // modules that write its classes, each like a changed module.
            for (const owner of owners) {
                if (shell.has(owner)) {
                    return {
                        kind: "full",
                        reason: `${path} restyles a class written by the app shell (${owner})`,
                    };
                }
                const ownerHits = closures.filter((c) => c.files.has(owner));
                for (const hit of ownerHits) selected.add(hit.id);
                if (ownerHits.length > 0) continue;
                if (staffOnlyReachable(owner)) continue;
                doubts.push(
                    `${path} restyles a class written by ${owner}, which is in no surface's closure`
                );
            }
            continue;
        }
        const assetOwner = publicAssetOwner(path);
        if (assetOwner !== null) {
            const ownerHits = closures.filter((c) => c.files.has(assetOwner));
            for (const hit of ownerHits) selected.add(hit.id);
            if (ownerHits.length === 0)
                doubts.push(
                    `${path} is placed by ${assetOwner}, which is in no surface's closure`
                );
            continue;
        }
        const global = globalReason(path);
        if (global) return { kind: "full", reason: `${path} is ${global}` };
        if (shell.has(path) && !SHELL_DISPLAY_TABLES.includes(path)) {
            return {
                kind: "full",
                reason: `${path} is imported by the app shell (${SHELL_ENTRY}) outside any route module`,
            };
        }
        const hits = closures.filter((c) => c.files.has(path));
        if (gateOnly.has(path)) {
            if (registryReaders.length === 0) {
                doubts.push(
                    `${path} is loaded by the catalogue gate (${CATALOGUE_GATE}) and no surface reads ${CARD_REGISTRY}`
                );
                continue;
            }
            for (const id of registryReaders) selected.add(id);
        }
        if (hits.length === 0) {
            if (gateOnly.has(path)) continue;
            if (bootConfigOnly.has(path)) continue;
            if (typeOnlyReachable(path)) continue;
            if (staffOnlyReachable(path)) continue;
            if (isServerOnlyPath(path)) continue;
            if (path.startsWith(REGENERATED_CATALOGUE_DIR)) continue;
            if (placedThroughImporters(path, graph)) continue;
            doubts.push(
                `${path} is in no surface's closure and no rule places it`
            );
            continue;
        }
        const model = sharedModelSurfaces(modelByModule.get(path), hits);
        if (model !== null) {
            for (const id of model) selected.add(id);
            continue;
        }
        for (const hit of hits) selected.add(hit.id);
    }
    if (doubts.length > 0) return { kind: "undecided", reasons: doubts };
    return {
        kind: "scoped",
        surfaces: surfaces.map((s) => s.id).filter((id) => selected.has(id)),
    };
}

/** The two surfaces a shared model's diff walks (issue #11640): its specimen
 *  and its control page — but only when BOTH hold the module in their
 *  closures. A declaration a closure contradicts (a renamed surface, a page
 *  that stopped rendering the model) is no evidence that the two still show
 *  it, so the module falls back to its closure placement: fail-closed, it
 *  walks more, never less. */
function sharedModelSurfaces(
    model: SharedModelScope | undefined,
    hits: readonly { id: string }[]
): string[] | null {
    if (model === undefined) return null;
    const ids = new Set(hits.map((h) => h.id));
    if (!ids.has(model.specimen) || !ids.has(model.control)) return null;
    return [model.specimen, model.control];
}

/** The paths a `renderInertSinceBase` map clears. */
export function inertPaths(
    verdicts: ReadonlyMap<string, RenderInert>
): Set<string> {
    return new Set(
        [...verdicts].filter(([, v]) => v.inert).map(([path]) => path)
    );
}

/** Whether a module is a SECTION of a specimen page — a specimen section, or
 *  a sibling named like one — and the union of the mounts each specimen
 *  section's rows open. */
interface SpecimenIndex {
    isPageSection: (path: string) => boolean;
    mountsBySection: ReadonlyMap<string, ReadonlySet<string>>;
}

/** `src/routes/design-system/sections-overlays.tsx` → the family every
 *  `src/routes/design-system/sections-*` module belongs to: its directory and
 *  the basename up to and including the first `-`. The convention assumes a
 *  specimen section's stem names sections only: a section named `use-foo.tsx`
 *  would prune every `use-*` sibling from its rows' scaffolding. */
function sectionFamily(path: string): string {
    const slash = path.lastIndexOf("/");
    const dash = path.indexOf("-", slash + 1);
    return dash === -1 ? path : path.slice(0, dash + 1);
}

function specimenIndex(surfaces: readonly ScopeSurface[]): SpecimenIndex {
    const sections = new Set<string>();
    const families = new Set<string>();
    const mountsBySection = new Map<string, Set<string>>();
    for (const surface of surfaces) {
        if (!surface.specimen) continue;
        const { section } = surface.specimen;
        sections.add(section);
        families.add(sectionFamily(section));
        const mounts = mountsBySection.get(section) ?? new Set<string>();
        for (const mount of surface.mounts ?? []) mounts.add(mount);
        mountsBySection.set(section, mounts);
    }
    return {
        isPageSection: (p) => sections.has(p) || families.has(sectionFamily(p)),
        mountsBySection,
    };
}

/**
 * The files a change to which can move `surface`'s measurement: its entries'
 * closure, or — for a specimen row — the three-part closure the header
 * describes (page scaffolding, its section, its own mounts).
 */
function surfaceClosure(
    surface: ScopeSurface,
    graph: ImportGraph,
    { isPageSection, mountsBySection }: SpecimenIndex
): Set<string> {
    const files = new Set<string>();
    const add = (closure: Iterable<string>) => {
        for (const file of closure) files.add(file);
    };
    if (!surface.specimen) {
        for (const entry of surface.entries) add(graph.closureOf(entry));
        return files;
    }
    const { section } = surface.specimen;
    for (const entry of surface.entries) {
        add(graph.closureOf(entry, { prune: isPageSection }));
    }
    const rowMounts = mountsBySection.get(section) ?? new Set<string>();
    add(graph.closureOf(section, { prune: (p) => rowMounts.has(p) }));
    for (const mount of surface.mounts ?? []) add(graph.closureOf(mount));
    return files;
}

/** Seconds one surface × viewport cell costs, the per-cell figure the impact
 *  estimate multiplies. Derived from the measured uncontended full receipt
 *  (27–30 min over ~155 cells, `ui-gate/phase-timing.ts`): an ESTIMATE, and
 *  printed as one. */
export const ESTIMATED_CELL_SECONDS = 11;

/** What walking `surfaceIds` at `viewportCount` viewports would cost. */
export function walkImpact(
    surfaceIds: readonly string[],
    viewportCount: number
): { surfaces: number; cells: number; minutes: number } {
    const cells = surfaceIds.length * viewportCount;
    return {
        surfaces: surfaceIds.length,
        cells,
        minutes: Math.round((cells * ESTIMATED_CELL_SECONDS) / 60),
    };
}

/**
 * The exit `check:ui` takes BEFORE any browser, decided from the derived scope
 * alone (issue #6144, issue #7884 — pure, so the claim is tested over an
 * injected scope instead of a real process over the live tree): `0` for
 * `--scope-only` (print and stop), `UI_SCOPE_UNDECIDED_EXIT` for a `full` or
 * `undecided` scope nobody chose to walk, `null` when the run proceeds.
 */
export function scopeStopExit(
    scope: UiScope,
    opts: { scopeOnly: boolean; all: boolean; surfaces: boolean }
): number | null {
    if (opts.scopeOnly) return 0;
    if (scope.kind !== "scoped" && !opts.all && !opts.surfaces) {
        return UI_SCOPE_UNDECIDED_EXIT;
    }
    return null;
}

/** The lines `check:ui` prints when it starts no browser on a `full` or
 *  `undecided` scope (issue #6144): the question, the impact, the ways out. */
export function renderScopeDecision(
    scope: Exclude<UiScope, { kind: "scoped" }>,
    surfaceIds: readonly string[],
    viewportCount: number,
    afk: boolean
): string {
    const impact = walkImpact(surfaceIds, viewportCount);
    const what =
        scope.kind === "full"
            ? `FULL (${scope.reason})`
            : `UNDECIDED (${scope.reasons.join("; ")})`;
    const cost = `walking everything = ${impact.surfaces} surfaces × ${viewportCount} viewports = ${impact.cells} cells, ~${impact.minutes} min (estimated, ${ESTIMATED_CELL_SECONDS}s/cell)`;
    const lines = [`check:ui: ${what} — no browser started`, `  ${cost}`];
    if (afk) {
        lines.push(
            `  AFK pass: walk nothing; the PR body states \`check:ui: scope undecided, not walked (${scope.kind === "full" ? scope.reason : scope.reasons.join("; ")})\``
        );
    } else {
        lines.push(
            '  attended: ask the owner — "reaches no UI" / "reaches these surfaces" (encode the answer as a scoper rule in this PR, then re-run) or "walk everything" (`--all`, encodes nothing; `--surface=a,b` walks a subset as a DIAGNOSTIC)'
        );
    }
    return lines.join("\n");
}

/** The lines `check:ui` prints at the start of every run. */
export function renderUiScope(scope: UiScope, base: string): string {
    const head = `scope (diff base ${base}):`;
    if (scope.kind === "full") return `${head} FULL — ${scope.reason}`;
    if (scope.kind === "undecided") {
        return [
            `${head} UNDECIDED — ${scope.reasons.length} unplaced path(s); no browser started`,
            ...scope.reasons.map((r) => `  · ${r}`),
        ].join("\n");
    }
    if (scope.surfaces.length === 0) {
        return `${head} SCOPED — 0 surfaces (nothing in this diff reaches a walked route)`;
    }
    return [
        `${head} SCOPED — ${scope.surfaces.length} surface(s)`,
        ...scope.surfaces.map((id) => `  · ${id}`),
    ].join("\n");
}

/**
 * Whether a `src/**` diff OWES a `check:ui` walk (issue #5459, PRD #5454): it
 * does only when it can move layout. A measured 6.8 min per scoped run and 57%
 * red (30/53) over 14 days is too dear for a diff that cannot — a leaf
 * component's copy, a handler, a test.
 *
 * FAIL-CLOSED like `computeUiScope`: a path no rule clears but a rule cannot
 * read (a deleted file) is owed. A path is owed by, in this order:
 *   - PATH: a stylesheet, `index.html`, a public asset or the design tokens;
 *     the shell and chrome (`src/components/chrome/`, `main.tsx`, the
 *     routers); a layout component (`*layout*`); a shared UI primitive
 *     (`src/components/ui/`); an overlay / portal / popover / dialog family
 *     component (by name); a viewport or responsive module (by name);
 *   - CONTENT: the changed file declares a `z-index` (`z-10`, `z-[60]`,
 *     `zIndex`), a scroll container (`overflow-auto`, `overflow-y: scroll`,
 *     `ScrollArea`) or a responsive rule (`@media`, `@container`,
 *     `matchMedia`, `useMediaQuery`, `useViewport`). A `.json` file is DATA
 *     and is never content-read (issue #6143): a word in it — "a fixed search
 *     budget" in `tolaria.config.json`'s `$comment` — is prose, not a class
 *     or a style, and owed every diff that touched the config a walk.
 * Tests, markdown, scripts and server-only paths cannot reach the DOM and owe
 * nothing. Content rules read the diff's CHANGED LINES — added or removed —
 * never what an untouched part of the file already declares (owner ruling:
 * the walk is too dear to owe for content the diff never touched). A handler
 * or a string edited in a file that has a `z-index` elsewhere owes no walk;
 * adding or removing a marker does. A new file's every line is changed.
 * Two diffs owe nothing whatever the path: a module whose
 * changed lines are only one-line `import type` / `export type … from`
 * statements — the build erases them, as the scope rule above already says —
 * and a DELETED module, which renders nowhere: a deletion something still
 * imports fails `check:ts`, not a walk. A deleted stylesheet or asset stays
 * owed by its path. HUNKS, NOT FILES: a module the hunk
 * classifier (`ui-render-inert.ts`) clears — every changed line render-inert —
 * owes nothing by PATH nor by CONTENT; a module it cannot clear keeps both
 * rules, and the path rule's verdict names the hunk that reaches rendering.
 * `land` and `check:ui -- --scope-only` both call this.
 */
export type WalkOwed =
    | { owed: true; rule: string; path: string }
    | {
          owed: false;
          reason: string;
          /** The modules cleared as render-inert (issue #10393), each with
           *  what placed its changed lines — the audit `--scope-only` prints. */
          inert?: readonly { path: string; reason: string }[];
      };

const OVERLAY_NAME =
    /(?:dialog|modal|popover|overlay|portal|sheet|drawer|tooltip|dropdown|menu|toast)/i;
const RESPONSIVE_NAME = /(?:viewport|responsive|breakpoint|media-?query)/i;
const Z_INDEX_CONTENT =
    /(?:^|[\s"'`{:!])-?z-(?:\[|\(|\d|auto\b)|\bz-index\b|\bzIndex\b/;
const POSITIONED_CONTENT =
    /(?:^|[\s"'`{:!])(?:fixed|sticky)(?=[\s"'`])|\bposition\s*:\s*["']?(?:fixed|sticky)\b|\bcreatePortal\b/;
const SCROLL_CONTAINER_CONTENT =
    /\boverflow(?:-[xy])?-(?:auto|scroll)\b|\boverflow(?:-?[xyXY])?\s*:\s*["']?(?:auto|scroll)\b|\bScrollArea\b/;
const RESPONSIVE_CONTENT =
    /@media\b|@container\b|\bmatchMedia\b|\buseMediaQuery\b|\buseViewport\w*\b/;

/** The rule that owes a walk for `path` by its name alone, or `null`. */
export function owedByPath(path: string): string | null {
    if (/\.css$/.test(path)) return "a stylesheet";
    if (path === "index.html") return "the HTML document every route loads";
    if (path.startsWith("public/")) return "a public asset";
    if (path === "src/lib/design-tokens.ts") return "a design-token source";
    if (
        path === SHELL_ENTRY ||
        path === "src/app-router.tsx" ||
        path === ROUTER_MODULE ||
        path.startsWith("src/components/chrome/")
    ) {
        return "the app shell / chrome";
    }
    const base = path.slice(path.lastIndexOf("/") + 1);
    if (/layout/i.test(base)) return "a layout component";
    if (path.startsWith("src/components/ui/")) return "a shared UI primitive";
    if (OVERLAY_NAME.test(base))
        return "an overlay / popover / dialog component";
    if (RESPONSIVE_NAME.test(base)) return "a viewport / responsive module";
    return null;
}

/** `source` without its comment-only lines (`//`, `/*`, ` * `). Prose such as
 *  "a fixed count" is not a positioning rule (issue #6941: `bot-view.ts`
 *  owed a walk on the word "fixed" in a JSDoc). Trailing comments stay: a
 *  line that also holds code is never dropped. */
function withoutCommentLines(source: string): string {
    return source
        .split("\n")
        .filter((line) => !/^\s*(?:\/\/|\/\*|\*)/.test(line))
        .join("\n");
}

/** The rule the changed CONTENT of a file trips, or `null`. `rawSource` is
 *  the diff's added and removed lines (or a whole new file). */
export function owedByContent(rawSource: string): string | null {
    const source = withoutCommentLines(rawSource);
    if (Z_INDEX_CONTENT.test(source)) return "declares a z-index";
    if (POSITIONED_CONTENT.test(source)) {
        return "declares fixed / sticky positioning or a portal";
    }
    if (SCROLL_CONTAINER_CONTENT.test(source))
        return "declares a scroll container";
    if (RESPONSIVE_CONTENT.test(source))
        return "declares a viewport / responsive rule";
    return null;
}

/** A TypeScript module: the only paths a type-only edit or a deletion can
 *  clear. */
function isModulePath(path: string): boolean {
    return /\.tsx?$/.test(path);
}

/** One changed line the build erases: a one-line `import type` or
 *  `export type … from` statement, or a blank line. */
const TYPE_ONLY_LINE =
    /^\s*(?:(?:import|export)\s+type\s[^;]*\bfrom\s+["'][^"']+["'];?\s*)?$/;

/** The changed lines hold at least one type-only statement and nothing else
 *  (comment-only lines aside): nothing of the edit survives the build. */
function onlyTypeImports(changed: string): boolean {
    const lines = withoutCommentLines(changed)
        .split("\n")
        .filter((l) => l.trim() !== "");
    return lines.length > 0 && lines.every((l) => TYPE_ONLY_LINE.test(l));
}

/** A file whose content is data, never markup or style: no content rule
 *  applies to it (`owedByPath` still does — a `public/` JSON is owed). */
function isDataPath(path: string): boolean {
    return /\.json$/.test(path);
}

/** `changedLines(path)` returns the path's added and removed lines (a new
 *  file's whole content), or `null` when the diff cannot be read;
 *  `deleted(path)` says the diff removes the path; `renderInert(path)` is the
 *  hunk classifier's verdict (`ui-render-inert.ts`, issue #10393), `null`
 *  when it could not judge the path — which then stays owed as before. */
export function uiWalkOwed(
    changed: readonly string[],
    changedLines: (path: string) => string | null,
    deleted: (path: string) => boolean = () => false,
    renderInert: (path: string) => RenderInert | null = () => null
): WalkOwed {
    const reachable = domReachablePaths([...changed].sort());
    const inert: { path: string; reason: string }[] = [];
    for (const path of reachable) {
        if (isModulePath(path) && deleted(path)) continue;
        const byPath = owedByPath(path);
        if (byPath && !isModulePath(path)) {
            return { owed: true, rule: byPath, path };
        }
        if (isDataPath(path)) continue;
        const source = changedLines(path);
        if (source !== null && onlyTypeImports(source)) continue;
        // Every changed line render-inert: neither the name rule nor the
        // content rules apply — no hunk of it can move a pixel.
        const hunks = isModulePath(path) ? renderInert(path) : null;
        if (hunks?.inert) {
            inert.push({ path, reason: hunks.reason });
            continue;
        }
        if (byPath) {
            return {
                owed: true,
                rule: hunks ? `${byPath} — ${hunks.at}` : byPath,
                path,
            };
        }
        if (source === null) {
            return {
                owed: true,
                rule: "diff unreadable, so its changed lines cannot be cleared",
                path,
            };
        }
        const byContent = owedByContent(source);
        if (byContent) return { owed: true, rule: byContent, path };
    }
    return {
        owed: false,
        reason:
            reachable.length === 0
                ? "no changed path can reach the DOM"
                : inert.length > 0
                  ? "every other changed path is no stylesheet, shell, layout or overlay path and adds or removes no z-index, positioning, scroll container or responsive rule; the render-inert modules below change no line rendering reaches"
                  : "no stylesheet, shell, layout or overlay path, and no changed line adds or removes a z-index, positioning, scroll container or responsive rule",
        ...(inert.length > 0 ? { inert } : {}),
    };
}

/** `check:ui -- --scope-only`'s verdict line, then one audit line per
 *  module cleared as render-inert. */
export function renderWalkOwed(result: WalkOwed): string {
    if (result.owed) return `walk: owed — ${result.path}: ${result.rule}`;
    return [
        `walk: not owed — ${result.reason}`,
        ...(result.inert ?? []).map(
            (f) => `  · ${f.path}: render-inert — ${f.reason}`
        ),
    ].join("\n");
}

/**
 * The PR-body line an AFK pass states when the scope is `undecided` (or the
 * certain-global `full` one) and nothing was walked (issue #6144). `land`
 * accepts it only against a re-derived scope of those kinds — never for a
 * `scoped` diff that owes a walk.
 */
const SCOPE_UNDECIDED_LINE =
    /^check:ui: scope undecided, not walked \([ \t]*[^\s<)][^)\n]*\)[ \t]*$/m;
export function hasScopeUndecidedLine(prBody: string): boolean {
    return SCOPE_UNDECIDED_LINE.test(prBody);
}

/** The PR-body line that stands in for a receipt when no walk is owed. */
const NO_WALK_OWED_LINE =
    /^check:ui: no walk owed \([ \t]*[^\s<)][^)\n]*\)[ \t]*$/m;
export function hasNoWalkOwedLine(prBody: string): boolean {
    return NO_WALK_OWED_LINE.test(prBody);
}

/**
 * The PR-body line that stands in for a receipt on the RED ladder's revert
 * (issue #6071, ADR 0156 Amendment II): it names the reverted commit, and
 * `land` accepts it only after checking that every DOM-reachable changed path
 * is byte-identical to that commit's parent — the files return to a state
 * that already landed. A claim nobody checks would be the old no-walk line.
 */
export function revertRestoresLine(culpritSha: string): string {
    return `check:ui: revert of ${culpritSha} restores its parent on every DOM path`;
}
const REVERT_RESTORES_LINE =
    /^check:ui: revert of ([0-9a-f]{40}) restores its parent on every DOM path[ \t]*$/m;
/** Every full sha a `revertRestoresLine` names — one per reverted commit of
 *  a revert set (issue #6766) — in body order. */
export function revertedCommitsOf(prBody: string): string[] {
    return [
        ...prBody.matchAll(new RegExp(REVERT_RESTORES_LINE.source, "gm")),
    ].map((m) => m[1]);
}
/** The full sha a `revertRestoresLine` names, or `null` when there is none. */
export function revertedCommitOf(prBody: string): string | null {
    return REVERT_RESTORES_LINE.exec(prBody)?.[1] ?? null;
}

/** The changed paths a walk could care about: the ones `uiWalkOwed` reads. */
export function domReachablePaths(changed: readonly string[]): string[] {
    return changed.filter((p) => !isNonDomPath(p) && !isServerOnlyPath(p));
}
