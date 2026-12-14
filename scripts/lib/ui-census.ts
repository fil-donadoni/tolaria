import * as fs from "fs";
import * as path from "path";
// The route-module naming has ONE definition (`check:ui`'s own scoper); a
// second copy here would let the census and the scoper disagree about what a
// screen is.
import { isRouteModulePath, isStaffOnlyRouteEntry } from "./ui-staff-routes";

/**
 * The `check:ui` coverage census (issue #3420).
 *
 * THE HOLE THIS CLOSES. The UI gate walks a hand-written list of surfaces
 * (`scripts/ui-gate/surfaces.ts`). Nothing connected that list to the app's
 * real UI inventory, so adding a screen or a modal added no coverage and
 * reddened nothing: the gate stayed green while the new element was measured
 * at no viewport. Observed on the resolve-time Cast/Decline prompt — it gained
 * a card image, the gate was green, and the regression class the gate exists
 * to catch (a clipped or occluded element at a small viewport) was
 * unobservable by construction.
 *
 * This module is the third input those two lists never had: a mechanical
 * enumeration of the app's censused UI elements, resolved against what the
 * lane actually measures. It is a pure scan in the `raw-card-display-scan.ts`
 * mould — no browser, no deployment, no network — so its guard
 * (`scripts/__tests__/ui-census.test.ts`) runs offline inside `check:all`.
 *
 * ── THE TWO CENSUSED KINDS ───────────────────────────────────────────────
 *
 * `route` — a `src/routes/**\/*.route.tsx` module: a SCREEN. The router
 *   mounts it, a user can be standing on it, and nothing else in the tree
 *   describes its layout.
 *
 * `overlay` — a component that paints a layer of its OWN over the page:
 *   `GameDialog`, a shadcn `DialogContent`/`SheetContent`, `ActionSheet`,
 *   `BottomSheet`, `AnchoredPicker`, `CommandDialog`, or a literal
 *   `role="dialog"`. These are censused because their layout is a function of
 *   the VIEWPORT rather than of the page that opened them — the failure shape
 *   is a body that outgrows a phone screen, a footer plate pushed off the
 *   bottom, a scroll port with no room to scroll.
 *
 * ── THE BOUNDARY, STATED RATHER THAN LEFT SILENT ─────────────────────────
 *
 * `Popover`, `Tooltip` and `ContextMenu` are NOT censused. They are anchored
 * to a trigger and sized by their content: they carry no independent
 * viewport-scale layout, and their risk class is hit-testing (does the anchor
 * land on screen), which the Floors already measure through the trigger on
 * its own surface. This is a recorded boundary, not an oversight — widen it
 * by adding the primitive to `OVERLAY_PRIMITIVES` and paying the debt the
 * scan then reports, never by quietly reading this list as exhaustive.
 * (They ARE in this module's second half, the engagement guard below, which
 * asks every surface to declare a form rather than to be measured.)
 *
 * ── WHAT COUNTS AS COVERED ───────────────────────────────────────────────
 *
 * Coverage means MEASURED, never "reachable in principle":
 *
 *   `walked`   — a surface the lane walks declares the file in `mounts`: it
 *                is on screen when the probe measures. A surface listed in
 *                `UNWALKED_SURFACES` covers NOTHING — an element whose only
 *                home is an unwalked surface is uncovered, and this scan says
 *                so. That is the whole point: declared debt must not launder
 *                itself into coverage.
 *   `specimen` — the design-system census page mounts it. That page is walked
 *                at all five viewports with no live game, which is why "it
 *                lives on the board" routes an element TO a specimen rather
 *                than out of the census.
 *   `exempt`   — reviewed: the element needs no measurement because it paints
 *                no layout of its own. The reason must say WHY, never where.
 *   `debt`     — reviewed: it DOES need measurement and has none, recorded
 *                against the issue that owns closing it. Frozen at the shape
 *                HEAD honestly had; it may shrink, never grow.
 *
 * Anything else is `uncensused` and reds the guard.
 *
 * The import closure of a walked surface's route is deliberately NOT a
 * coverage signal. The game route imports every board dialog; taking that as
 * coverage would report the whole board censused while measuring one screen,
 * which is precisely the false green this module exists to remove.
 */

/** JSX tags that paint an independent layer. See the boundary note above. */
export const OVERLAY_PRIMITIVES = [
    "GameDialog",
    "DialogContent",
    "SheetContent",
    "ActionSheet",
    "BottomSheet",
    "AnchoredPicker",
    "CommandDialog",
] as const;

const OVERLAY_TAG_RE = new RegExp(`<(${OVERLAY_PRIMITIVES.join("|")})[\\s/>]`);
const ROLE_DIALOG_RE = /role=["']dialog["']/;

/**
 * The modules that DEFINE the overlay vocabulary. They are the census's own
 * nouns — counting them as occurrences would make the primitive a permanent
 * entry describing itself rather than a screen. Each is measured through the
 * design-system specimen that mounts it.
 */
export const OVERLAY_PRIMITIVE_MODULES = new Set([
    "src/components/ui/game-dialog.tsx",
    "src/components/ui/dialog.tsx",
    "src/components/ui/sheet.tsx",
    "src/components/ui/action-sheet.tsx",
    "src/components/ui/bottom-sheet.tsx",
    "src/components/ui/anchored-picker.tsx",
    "src/components/ui/command.tsx",
]);

/**
 * The `src/` path aliases, as every `tsconfig*.json` in the repo declares them
 * (`"~/*"` and `"@/*"` both map to `./src/*`). BOTH, from one table: `~/` is
 * the prevailing convention and `@/` the minority one, so resolving only the
 * one the census page happens to use today would make the next specimen wired
 * up the ordinary way register as no specimen at all — and the guard would
 * then tell its author to add the specimen that already exists.
 */
const SRC_ALIASES = ["~/", "@/"] as const;

/** The census page whose direct imports are its live specimens. */
export const SPECIMEN_ROUTE = "src/routes/design-system.route.tsx";
/** Where that page's section modules live; their imports are specimens too. */
export const SPECIMEN_SECTION_DIR = "src/routes/design-system/";

export type CensusKind = "route" | "overlay";

export interface CensusElement {
    /** Repo-relative, forward-slash separated. */
    file: string;
    kind: CensusKind;
    /** What made it censused — the primitive tag, or the route naming. */
    evidence: string;
}

export type CensusStatus =
    | "walked"
    | "specimen"
    | "exempt"
    | "debt"
    | "uncensused";

export interface CensusRow {
    file: string;
    kind: CensusKind;
    status: CensusStatus;
    /** Who covers it, or why it is excused. Empty for `uncensused`. */
    by: string;
}

function walkSrc(dir: string, out: string[]): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "__tests__" || entry.name === "node_modules") {
            continue;
        }
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            walkSrc(full, out);
        } else if (
            entry.name.endsWith(".tsx") &&
            !entry.name.endsWith(".test.tsx")
        ) {
            out.push(full);
        }
    }
}

function rel(repoRoot: string, file: string): string {
    return path.relative(repoRoot, file).split(path.sep).join("/");
}

/**
 * Enumerate the censused UI elements of `src/`.
 *
 * A file that is BOTH a route and an overlay host — a route module rendering
 * its own dialog — yields TWO rows, because a walked surface naming the route
 * in `entries` photographs the screen and not the modal over it. Reporting
 * only the route would let the route's coverage hide the layer, which is the
 * exact fail-open this census exists to remove. No route module does this
 * today (one component per file sends the dialog to its own file); the second
 * row is what makes the first one to try it visible.
 */
export function scanCensusElements(repoRoot: string): CensusElement[] {
    const files: string[] = [];
    walkSrc(path.join(repoRoot, "src"), files);
    const out: CensusElement[] = [];
    for (const file of files.sort()) {
        const name = rel(repoRoot, file);
        const isRoute = isRouteModulePath(name);
        if (isRoute) {
            out.push({ file: name, kind: "route", evidence: "route module" });
        }
        if (!isRoute && OVERLAY_PRIMITIVE_MODULES.has(name)) continue;
        const text = fs.readFileSync(file, "utf8");
        const tag = OVERLAY_TAG_RE.exec(text);
        if (tag) {
            out.push({ file: name, kind: "overlay", evidence: `<${tag[1]}>` });
        } else if (ROLE_DIALOG_RE.test(text)) {
            out.push({
                file: name,
                kind: "overlay",
                evidence: `role="dialog"`,
            });
        }
    }
    return out;
}

const IMPORT_RE = /from\s+["']([^"']+)["']/g;

/**
 * The files the design-system census page mounts as live specimens: its own
 * direct imports and those of its section modules, `@/`-resolved.
 *
 * DIRECT imports only, never a closure: the page's job is to MOUNT what it
 * imports, and a transitive import is something a specimen happens to use, not
 * a specimen. A closure here would re-open the false green this scan closes.
 */
export function scanSpecimenFiles(repoRoot: string): Set<string> {
    const roots = [path.join(repoRoot, SPECIMEN_ROUTE)];
    const sectionDir = path.join(repoRoot, SPECIMEN_SECTION_DIR);
    if (fs.existsSync(sectionDir)) {
        for (const entry of fs.readdirSync(sectionDir)) {
            if (entry.endsWith(".tsx") || entry.endsWith(".ts")) {
                roots.push(path.join(sectionDir, entry));
            }
        }
    }
    const out = new Set<string>();
    for (const root of roots) {
        if (!fs.existsSync(root)) continue;
        const text = fs.readFileSync(root, "utf8");
        for (const m of text.matchAll(IMPORT_RE)) {
            const resolved = resolveSrcImport(repoRoot, root, m[1]);
            if (resolved) out.add(rel(repoRoot, resolved));
        }
    }
    return out;
}

/** An import specifier of `fromFile`, resolved to an existing absolute path
 *  when it names a `src/` module (alias or relative), else `null`. */
function resolveSrcImport(
    repoRoot: string,
    fromFile: string,
    spec: string
): string | null {
    let base: string | null = null;
    const alias = SRC_ALIASES.find((a) => spec.startsWith(a));
    if (alias) {
        base = path.join(repoRoot, "src", spec.slice(alias.length));
    } else if (spec.startsWith(".")) {
        base = path.resolve(path.dirname(fromFile), spec);
    }
    if (!base) return null;
    for (const ext of [".tsx", ".ts", "/index.tsx", "/index.ts"]) {
        const candidate = base.endsWith(ext) ? base : base + ext;
        if (fs.existsSync(candidate)) return candidate;
    }
    return null;
}

/** A surface as the census sees it (`scripts/ui-gate/surfaces.ts`). */
export interface CensusSurface {
    id: string;
    entries: readonly string[];
    /** Files ON SCREEN when the probe measures this surface. */
    mounts?: readonly string[];
    /** False for a surface declared in `UNWALKED_SURFACES`. */
    walked: boolean;
}

export interface ResolveCensusInput {
    elements: readonly CensusElement[];
    surfaces: readonly CensusSurface[];
    specimens: ReadonlySet<string>;
    /** `<file>` → why it paints no layout of its own. */
    exempt: Readonly<Record<string, string>>;
    /** `<file>` → the recorded debt (reason + owning issue). */
    debt: Readonly<Record<string, string>>;
}

export function resolveCensus({
    elements,
    surfaces,
    specimens,
    exempt,
    debt,
}: ResolveCensusInput): CensusRow[] {
    const walked = surfaces.filter((s) => s.walked);
    const byRoute = new Map<string, string>();
    const byMount = new Map<string, string>();
    for (const surface of walked) {
        for (const entry of surface.entries) {
            if (!byRoute.has(entry)) byRoute.set(entry, surface.id);
        }
        for (const mount of surface.mounts ?? []) {
            if (!byMount.has(mount)) byMount.set(mount, surface.id);
        }
    }
    return elements.map(({ file, kind }) => {
        const mount = byMount.get(file);
        if (mount) return { file, kind, status: "walked" as const, by: mount };
        if (kind === "route") {
            const route = byRoute.get(file);
            if (route) {
                return { file, kind, status: "walked" as const, by: route };
            }
        }
        if (specimens.has(file)) {
            return {
                file,
                kind,
                status: "specimen" as const,
                by: SPECIMEN_ROUTE,
            };
        }
        if (file in exempt) {
            return { file, kind, status: "exempt" as const, by: exempt[file] };
        }
        if (file in debt) {
            return { file, kind, status: "debt" as const, by: debt[file] };
        }
        return { file, kind, status: "uncensused" as const, by: "" };
    });
}

/**
 * A reason that says WHERE the element lives instead of WHY it needs no
 * measurement. "It lives on the board" is not an exemption — it is a routing
 * instruction to the design-system specimen page, which measures a modal at
 * all five viewports with no live game.
 */
const LOCATIONAL_RE =
    /\b(?:lives? (?:on|in)|only (?:on|in) the|board-only|it is (?:on|in) the)\b/i;

/** Why this EXEMPT row is not admissible, or `null`. */
export function exemptionFault(file: string, reason: string): string | null {
    if (reason.trim() === "") return `${file}: empty EXEMPT reason`;
    if (LOCATIONAL_RE.test(reason)) {
        return `${file}: "${reason}" says where the element lives, not why it paints no layout of its own`;
    }
    return null;
}

/** Why this DEBT row is not admissible, or `null`. Recorded debt names its owner. */
export function debtFault(file: string, reason: string): string | null {
    if (reason.trim() === "") return `${file}: empty DEBT reason`;
    if (!/#\d+/.test(reason)) {
        return `${file}: "${reason}" names no owning issue`;
    }
    return null;
}

/* ══════════════════════════════════════════════════════════════════════════
 * THE ENGAGEMENT GUARD — the off-catalogue census (issue #11622, PRD #11621
 * §E, §I).
 *
 * The coverage census above asks "is this surface MEASURED". This half asks
 * "is it built from the catalogue": it counts, per file, every construct the
 * entity catalogue replaces — a raw `<button>`, a native `title=` tooltip, an
 * arbitrary `text-[…]` size, a hand-rolled frame, a surface that declares no
 * form, a page outside the page model — and the guard
 * (`scripts/__tests__/ui-census.test.ts`) holds each count against the
 * recorded baseline in `ui-catalogue-baseline.json`: above reds (a new
 * offender), below reds until the baseline is lowered (a ratchet, so paid
 * debt cannot silently come back). Same walk, same purity, same offline
 * budget as the coverage census: no browser, no deployment.
 *
 * The reference text every failure points to is
 * `docs/guides/design-system-catalogue.md`.
 *
 * A static census is an APPROXIMATION by construction, chosen for cost: each
 * entity's predicate is stated beside it, and what it does not see is said
 * there rather than left silent. Its job is a count that can only fall, not a
 * parse of JSX.
 * ══════════════════════════════════════════════════════════════════════ */

/** The off-catalogue entities, in report order. */
export const CATALOGUE_ENTITIES = [
    "rawButton",
    "rawFormControl",
    "handRolledChoice",
    "nativeTooltip",
    "arbitraryTextSize",
    "arbitraryRadius",
    "arbitraryShadow",
    "glyphIcon",
    "iconSize",
    "handRolledFrame",
    "surfaceWithoutForm",
    "pageOutsideModel",
] as const;

export type CatalogueEntity = (typeof CATALOGUE_ENTITIES)[number];

/** The one-line fix per entity: what the catalogue offers instead. */
export const CATALOGUE_FIX: Readonly<Record<CatalogueEntity, string>> = {
    rawButton: "use the shared `Button` (`src/components/ui/button.tsx`)",
    rawFormControl:
        "use the shared form control (`Input`, `Textarea`, `Checkbox`, `NumberStepper`, …) under `src/components/ui/`",
    handRolledChoice:
        "use the shared `Tabs` (`src/components/ui/tabs.tsx`) for sibling views, the shared `SegmentedControl` (`src/components/ui/segmented-control.tsx`) for a single-choice pill group",
    nativeTooltip:
        "use the shared `Tooltip` (`src/components/ui/tooltip.tsx`), never a native `title=`",
    arbitraryTextSize: "use a named text step, never `text-[…]`",
    arbitraryRadius: "use a radius token, never `rounded-[…]`",
    arbitraryShadow: "use a shadow level, never `shadow-[…]`",
    glyphIcon:
        "draw the icon from the icon library (lucide-react), never a text glyph",
    iconSize:
        "size a library icon with `size-3`, `size-3.5` or `size-4` (`size-5` for a service icon), never `h-*`/`w-*`, `size={…}` or an arbitrary size",
    handRolledFrame:
        "use the shared `Panel` (`src/components/ui/panel.tsx`) instead of a bordered, rounded, filled container",
    surfaceWithoutForm:
        "declare the surface's form with a `surface-form: <form>` comment (card-menu, board-guidance, focused-choice, dialog)",
    pageOutsideModel:
        "render the page through the page container (`PAGE_MODEL_PRIMITIVES`)",
};

/** The four surface forms (PRD #11621 §B). A surface declares exactly one. */
export const SURFACE_FORMS = [
    "card-menu",
    "board-guidance",
    "focused-choice",
    "dialog",
] as const;

export type SurfaceForm = (typeof SURFACE_FORMS)[number];

/**
 * The tags that make a file a choice SURFACE for the form census: the
 * coverage census's overlays plus the anchored layers that census leaves out
 * on purpose (`PopoverContent`, `ContextMenuContent`). Context menus and
 * popovers are measured through their trigger, so they stay out of the
 * coverage census; but they DO ask the player something, so they declare a
 * form like any dialog.
 */
export const SURFACE_PRIMITIVES = [
    ...OVERLAY_PRIMITIVES,
    "PopoverContent",
    "ContextMenuContent",
] as const;

/** The modules defining the surface vocabulary: never surfaces themselves. */
export const SURFACE_PRIMITIVE_MODULES = new Set([
    ...OVERLAY_PRIMITIVE_MODULES,
    "src/components/ui/popover.tsx",
    "src/components/ui/context-menu.tsx",
]);

const SURFACE_TAG_RE = new RegExp(`<(${SURFACE_PRIMITIVES.join("|")})[\\s/>]`);
const ROLE_SURFACE_RE = /role=["'](?:dialog|menu)["']/;
/** The declaration, read from the RAW text: it lives in a comment. */
const SURFACE_FORM_RE = /\bsurface-form:\s*([a-z][a-z-]*)/g;

/**
 * The page container's tag (PRD #11621 §E, page model 1). A non-admin route
 * module uses the page model when it, or a module it imports DIRECTLY,
 * renders one of these: `src/components/ui/page-container.tsx` (issue
 * #11635), which carries the one `PageHeader`.
 */
export const PAGE_MODEL_PRIMITIVES = ["PageContainer"] as const;

const PAGE_MODEL_TAG_RE = new RegExp(
    `<(${PAGE_MODEL_PRIMITIVES.join("|")})[\\s/>]`
);

/** Admin pages are out of the page model by the PRD's own scope ("every
 *  non-admin page"): the admin tree and the staff-only route modules. */
export function isAdminRoute(file: string): boolean {
    return file.startsWith("src/routes/admin/") || isStaffOnlyRouteEntry(file);
}

/**
 * Drop `/* … *\/` and `// …` comments, keeping line count (a block comment
 * keeps its newlines). A `//` preceded by `:` is a URL scheme, not a comment.
 * Prose describing a construct ("the bare "✕" glyph") must never count as
 * the construct.
 */
export function stripComments(text: string): string {
    return text.replace(COMMENT_RE, (m, lead: string | undefined) =>
        lead === undefined ? m.replace(/[^\n]/g, " ") : lead
    );
}

/**
 * Both comment kinds in ONE left-to-right pass, so a `/*` inside a line
 * comment (`// unlike /prototype/* spikes`) is part of that comment rather
 * than the start of a block running to the next `*\/` in the file. A `/*`
 * right after a word character, `/`, `*` or `.` is a path glob in prose or
 * JSX text (`debug/* — dev tooling`), never a comment opener.
 */
const COMMENT_RE = /(?<![\w/*.])\/\*[\s\S]*?\*\/|(^|[^:\\])\/\/.*$/gm;

export interface OpeningTag {
    tag: string;
    /** Everything between the tag name and the closing `>`. */
    attrs: string;
}

/**
 * Every JSX opening tag: `<name` then forward to the `>` that closes it,
 * skipping `>` inside `{…}` expressions and quoted strings. A TypeScript
 * generic (`useState<boolean>`) reads as a tag with no attributes — harmless,
 * since no entity predicate fires on an empty attribute list of a name no
 * HTML control carries.
 */
export function scanOpeningTags(text: string): OpeningTag[] {
    const out: OpeningTag[] = [];
    const re = /<([A-Za-z][\w.-]*)/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
        let i = re.lastIndex;
        let depth = 0;
        let quote: string | null = null;
        for (; i < text.length; i++) {
            const c = text[i];
            if (quote) {
                if (c === "\\") i++;
                else if (c === quote) quote = null;
            } else if (c === '"' || c === "'" || c === "`") {
                quote = c;
            } else if (c === "{") depth++;
            else if (c === "}") depth--;
            else if (c === ">" && depth <= 0) break;
            else if (c === "<" && depth <= 0) break;
        }
        out.push({ tag: m[1], attrs: text.slice(re.lastIndex, i) });
    }
    return out;
}

/** `title=` as an attribute at the tag's own level, never inside `{…}`. */
function hasTopLevelTitle(attrs: string): boolean {
    let depth = 0;
    let quote: string | null = null;
    for (let i = 0; i < attrs.length; i++) {
        const c = attrs[i];
        if (quote) {
            if (c === "\\") i++;
            else if (c === quote) quote = null;
            continue;
        }
        if (c === '"' || c === "'" || c === "`") quote = c;
        else if (c === "{") depth++;
        else if (c === "}") depth--;
        else if (
            depth === 0 &&
            /\s/.test(attrs[i - 1] ?? " ") &&
            attrs.startsWith("title=", i)
        ) {
            return true;
        }
    }
    return false;
}

const FORM_CONTROL_TAGS = new Set(["input", "select", "textarea"]);

/** Shared components that spread `title` onto their DOM element, so a
 *  `title=` on them is the native tooltip all the same. Any other component's
 *  `title` is its own prop (a dialog's heading) and is not counted. */
const DOM_TITLE_COMPONENTS = new Set([
    "Button",
    "Badge",
    "Input",
    "Textarea",
    "SelectField",
    "Link",
    "PopoverTrigger",
    "ContextMenuTrigger",
]);
const FRAME_TAGS = new Set([
    "div",
    "section",
    "aside",
    "article",
    "header",
    "footer",
    "nav",
    "main",
    "form",
    "fieldset",
    "ul",
    "ol",
    "li",
    "figure",
    "details",
]);

/** The utility name with its variant prefixes (`sm:`, `hover:`, `!`) dropped. */
function utilityTokens(attrs: string): string[] {
    return attrs
        .split(/[\s"'`{}(),]+/)
        .filter(Boolean)
        .map((t) => t.slice(t.lastIndexOf(":") + 1).replace(/^!/, ""));
}

/**
 * A HAND-ROLLED FRAME: a block container whose own class list carries a full
 * border, a radius and a fill — the Panel's three ingredients, mixed by hand.
 * Seen only when the three utilities sit in the tag's own attributes; a class
 * string built in a helper is not followed.
 */
function isHandRolledFrame(attrs: string): boolean {
    const tokens = utilityTokens(attrs);
    const border = tokens.some((t) => /^border(?:-\d+|-\[[^\]]+\])?$/.test(t));
    const radius = tokens.some((t) => /^rounded(?!-none$)/.test(t));
    const fill = tokens.some(
        (t) => t.startsWith("bg-") && !/^bg-(?:transparent|none)$/.test(t)
    );
    return border && radius && fill;
}

/** A literal tab or radio role, written by hand: the shared components wire
 *  their own (and their keyboard). A computed `role={…}` is not followed. */
const CHOICE_ROLE_RE = /\srole=["'](?:tab|tablist|radio|radiogroup)["']/;
/** The pill recipe used outside the segmented control. */
const SEGMENT_PILL_RE = /(?<![\w.-])segment-pill(?![\w-])/g;

/** An arbitrary SIZE (`text-[10px]`, `text-[0.6rem]`, `text-[length:…]`,
 *  `text-[clamp(…)]`) — never an arbitrary colour (`text-[#…]`). */
const ARBITRARY_TEXT_SIZE_RE =
    /(?<![\w-])text-\[(?:[\d.]|length:|clamp\(|calc\(|min\(|max\()/g;
const ARBITRARY_RADIUS_RE =
    /(?<![\w-])rounded(?:-(?:[trblse]|tl|tr|br|bl|ss|se|es|ee|x|y))?-\[/g;
/** `drop-shadow-[…]` is a filter, not the shadow scale. */
const ARBITRARY_SHADOW_RE = /(?<![\w-])shadow-\[/g;

/** Glyphs that stand in for an icon (PRD #11621 §I: → ✕ ▾ ✓ ⋯ and kin).
 *  `…` is typography ("Loading…"), not an icon, and is never counted. */
export const ICON_GLYPHS = "→←↑↓✕×✓✔✗▾▸▴▲▼►◀◂⋯☰⚙✎✏ⓘ↻⟳⚠★☆";
const G = `[${ICON_GLYPHS}]`;
/** A glyph standing alone in a JSX text node or a string literal, or one
 *  set apart by whitespace at the edge of either ("Next →", `"✓ "`). */
const GLYPH_ICON_RES = [
    new RegExp(`>\\s*${G}\\s*<`, "g"),
    new RegExp(`>\\s*${G}\\s+[^\\s<{]`, "g"),
    new RegExp(`[^\\s>}]\\s+${G}\\s*<`, "g"),
    new RegExp(`(["'\`])\\s*${G}\\s*\\1`, "g"),
];

/** The one icon size syntax: three sizes plus the service-icon size. */
const ICON_SIZES = new Set(["size-3", "size-3.5", "size-4", "size-5"]);
const LUCIDE_IMPORT_RE = /import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g;

/** The local names a file draws library icons under. */
function lucideNames(code: string): Set<string> {
    return new Set(
        [...code.matchAll(LUCIDE_IMPORT_RE)].flatMap((m) =>
            m[1]
                .split(",")
                .map(
                    (n) =>
                        n
                            .trim()
                            .split(/\s+as\s+/)
                            .pop() ?? ""
                )
                .filter(Boolean)
        )
    );
}

/** A library icon sized off the scale, read from the tag's own attributes: a
 *  class string built in a helper, or an unsized icon, is not counted. */
function isOffScaleIcon(attrs: string): boolean {
    return (
        /\ssize=/.test(attrs) ||
        utilityTokens(attrs).some(
            (t) => /^(?:h|w|size)-/.test(t) && !ICON_SIZES.has(t)
        )
    );
}

function countMatches(text: string, re: RegExp): number {
    return text.match(re)?.length ?? 0;
}

/** Per-file entity counts (every entity but the page model). Zero rows
 *  omitted. `text` is the file's raw source. */
export function countCatalogueOffenders(
    file: string,
    text: string
): Partial<Record<CatalogueEntity, number>> {
    const code = stripComments(text);
    const counts: Partial<Record<CatalogueEntity, number>> = {};
    const add = (entity: CatalogueEntity, n: number) => {
        if (n > 0) counts[entity] = (counts[entity] ?? 0) + n;
    };
    const icons = lucideNames(code);
    for (const { tag, attrs } of scanOpeningTags(code)) {
        if (icons.has(tag) && isOffScaleIcon(attrs)) add("iconSize", 1);
        if (tag === "button") add("rawButton", 1);
        if (FORM_CONTROL_TAGS.has(tag)) add("rawFormControl", 1);
        if (CHOICE_ROLE_RE.test(attrs)) add("handRolledChoice", 1);
        if (
            (/^[a-z]/.test(tag) || DOM_TITLE_COMPONENTS.has(tag)) &&
            hasTopLevelTitle(attrs)
        ) {
            add("nativeTooltip", 1);
        }
        if (FRAME_TAGS.has(tag) && isHandRolledFrame(attrs)) {
            add("handRolledFrame", 1);
        }
    }
    add("handRolledChoice", countMatches(code, SEGMENT_PILL_RE));
    add("arbitraryTextSize", countMatches(code, ARBITRARY_TEXT_SIZE_RE));
    add("arbitraryRadius", countMatches(code, ARBITRARY_RADIUS_RE));
    add("arbitraryShadow", countMatches(code, ARBITRARY_SHADOW_RE));
    add(
        "glyphIcon",
        GLYPH_ICON_RES.reduce((n, re) => n + countMatches(code, re), 0)
    );
    if (file.endsWith(".tsx") && !SURFACE_PRIMITIVE_MODULES.has(file)) {
        const isSurface =
            SURFACE_TAG_RE.test(code) || ROLE_SURFACE_RE.test(code);
        if (isSurface && declaredSurfaceForms(text).length === 0) {
            add("surfaceWithoutForm", 1);
        }
    }
    return counts;
}

/** Every `surface-form:` declaration in a file's raw text. */
export function declaredSurfaceForms(text: string): string[] {
    return [...text.matchAll(SURFACE_FORM_RE)].map((m) => m[1]);
}

/** Why a file's form declarations are inadmissible, or `[]`. */
export function surfaceFormFaults(file: string, text: string): string[] {
    const forms = declaredSurfaceForms(text);
    if (forms.length === 0) return [];
    const faults: string[] = [];
    const code = stripComments(text);
    const isSurface =
        !SURFACE_PRIMITIVE_MODULES.has(file) &&
        (SURFACE_TAG_RE.test(code) || ROLE_SURFACE_RE.test(code));
    if (!isSurface) {
        faults.push(
            `${file}: declares surface-form "${forms.join(", ")}" but renders no surface — delete the declaration`
        );
    }
    if (forms.length > 1) {
        faults.push(
            `${file}: declares ${forms.length} surface forms (${forms.join(", ")}) — a surface has exactly one`
        );
    }
    for (const form of forms) {
        if (!(SURFACE_FORMS as readonly string[]).includes(form)) {
            faults.push(
                `${file}: surface-form "${form}" is not one of ${SURFACE_FORMS.join(", ")}`
            );
        }
    }
    return faults;
}

function walkSources(dir: string, out: string[]): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "__tests__" || entry.name === "node_modules") {
            continue;
        }
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            walkSources(full, out);
        } else if (
            /\.tsx?$/.test(entry.name) &&
            !/\.(?:test|spec)\.tsx?$/.test(entry.name) &&
            !entry.name.endsWith(".d.ts")
        ) {
            out.push(full);
        }
    }
}

/** `entity` → `file` → count, zero rows omitted, keys sorted. */
export type CatalogueCounts = Partial<
    Record<CatalogueEntity, Record<string, number>>
>;

/**
 * The census over `src/`: every entity per file, plus each non-admin route
 * module that reaches no page-model container (its own text or a direct
 * import's).
 */
export function scanCatalogue(repoRoot: string): CatalogueCounts {
    const files: string[] = [];
    const srcDir = path.join(repoRoot, "src");
    if (fs.existsSync(srcDir)) walkSources(srcDir, files);
    const counts: CatalogueCounts = {};
    const put = (entity: CatalogueEntity, file: string, n: number) => {
        (counts[entity] ??= {})[file] = n;
    };
    for (const abs of files.sort()) {
        const file = rel(repoRoot, abs);
        const text = fs.readFileSync(abs, "utf8");
        const own = countCatalogueOffenders(file, text);
        for (const entity of CATALOGUE_ENTITIES) {
            const n = own[entity];
            if (n) put(entity, file, n);
        }
        if (isRouteModulePath(file) && !isAdminRoute(file)) {
            const reached = [abs, ...directImports(repoRoot, abs)].some((f) =>
                PAGE_MODEL_TAG_RE.test(
                    stripComments(fs.readFileSync(f, "utf8"))
                )
            );
            if (!reached) put("pageOutsideModel", file, 1);
        }
    }
    return counts;
}

/** A module's direct `src/` imports, resolved to absolute paths. */
function directImports(repoRoot: string, abs: string): string[] {
    const out: string[] = [];
    const text = fs.readFileSync(abs, "utf8");
    for (const m of text.matchAll(IMPORT_RE)) {
        const resolved = resolveSrcImport(repoRoot, abs, m[1]);
        if (resolved) out.push(resolved);
    }
    return out;
}

/** An exception: one file's offenders of one entity, excused with a reason. */
export interface CatalogueException {
    entity: string;
    file: string;
    reason: string;
}

export interface CatalogueBaselineFile {
    exceptions: CatalogueException[];
    baseline: CatalogueCounts;
}

/** The baseline's file name; the guard reads it beside this module. */
export const CATALOGUE_BASELINE_FILE = "ui-catalogue-baseline.json";

export function readCatalogueBaseline(): CatalogueBaselineFile {
    return JSON.parse(
        fs.readFileSync(path.join(__dirname, CATALOGUE_BASELINE_FILE), "utf8")
    ) as CatalogueBaselineFile;
}

/** Why this exception is inadmissible, or `null`. */
export function catalogueExceptionFault(e: CatalogueException): string | null {
    const where = `${e.file ?? "?"} (${e.entity ?? "?"})`;
    if (!(CATALOGUE_ENTITIES as readonly string[]).includes(e.entity)) {
        return `${where}: exception names no entity of ${CATALOGUE_ENTITIES.join(", ")}`;
    }
    if (typeof e.reason !== "string" || e.reason.trim() === "") {
        return `${where}: exception carries no reason — say why this file may keep the construct`;
    }
    return null;
}

/** Counts with each exception's offenders removed, and the exceptions that
 *  excused nothing (stale: the construct is gone, or the file is). */
export function applyCatalogueExceptions(
    counts: CatalogueCounts,
    exceptions: readonly CatalogueException[]
): { counts: CatalogueCounts; unmatched: CatalogueException[] } {
    const out: CatalogueCounts = {};
    for (const [entity, rows] of Object.entries(counts)) {
        out[entity as CatalogueEntity] = { ...rows };
    }
    const unmatched: CatalogueException[] = [];
    for (const e of exceptions) {
        const rows = out[e.entity as CatalogueEntity];
        if (rows && rows[e.file]) delete rows[e.file];
        else unmatched.push(e);
    }
    return { counts: out, unmatched };
}

export interface CatalogueDrift {
    entity: CatalogueEntity;
    file: string;
    count: number;
    baseline: number;
    /** The one-line fix. */
    fix: string;
}

/**
 * Hold `counts` against `baseline`. ABOVE: a new offender — the fix is the
 * catalogue entity, never a higher number. BELOW: debt was paid — the fix is
 * lowering the recorded row so it cannot grow back.
 */
export function compareCatalogueBaseline(
    counts: CatalogueCounts,
    baseline: CatalogueCounts
): { above: CatalogueDrift[]; below: CatalogueDrift[] } {
    const above: CatalogueDrift[] = [];
    const below: CatalogueDrift[] = [];
    for (const entity of CATALOGUE_ENTITIES) {
        const now = counts[entity] ?? {};
        const was = baseline[entity] ?? {};
        const files = [
            ...new Set([...Object.keys(now), ...Object.keys(was)]),
        ].sort();
        for (const file of files) {
            const count = now[file] ?? 0;
            const base = was[file] ?? 0;
            if (count > base) {
                above.push({
                    entity,
                    file,
                    count,
                    baseline: base,
                    fix: `${file}: ${entity} ${count} > baseline ${base} — ${CATALOGUE_FIX[entity]} (docs/guides/design-system-catalogue.md); a construct that must stay takes an exception with its reason`,
                });
            } else if (count < base) {
                below.push({
                    entity,
                    file,
                    count,
                    baseline: base,
                    fix:
                        count === 0
                            ? `${file}: ${entity} 0 < baseline ${base} — delete baseline.${entity}["${file}"] in scripts/lib/${CATALOGUE_BASELINE_FILE}`
                            : `${file}: ${entity} ${count} < baseline ${base} — set baseline.${entity}["${file}"] to ${count} in scripts/lib/${CATALOGUE_BASELINE_FILE}`,
                });
            }
        }
    }
    return { above, below };
}

/** Every inadmissible `surface-form:` declaration under `src/`. */
export function scanSurfaceFormFaults(repoRoot: string): string[] {
    const files: string[] = [];
    const srcDir = path.join(repoRoot, "src");
    if (fs.existsSync(srcDir)) walkSources(srcDir, files);
    return files
        .sort()
        .flatMap((abs) =>
            surfaceFormFaults(rel(repoRoot, abs), fs.readFileSync(abs, "utf8"))
        );
}
