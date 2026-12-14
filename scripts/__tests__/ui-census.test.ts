// The `check:ui` coverage census (issue #3420).
//
// The UI gate walks a hand-written list of surfaces. Nothing connected that
// list to the app's real UI inventory, so adding a screen or a modal added no
// coverage and reddened nothing — an expensive gate quietly becoming a partial
// one. This test is the missing third input: `scripts/lib/ui-census.ts`
// enumerates the censused UI elements from the source tree, resolves each
// against what the lane actually MEASURES, and anything neither measured nor
// reviewed reds here — offline, inside `check:all`, with no browser and no
// deployment.
//
// The full rationale, the two censused kinds and the recorded boundary live in
// `scripts/lib/ui-census.ts`; the operator-facing rules in
// `docs/guides/browser-verification.md` § The coverage census.
import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import {
    scanCensusElements,
    scanSpecimenFiles,
    resolveCensus,
    SPECIMEN_ROUTE,
    SPECIMEN_SECTION_DIR,
    exemptionFault,
    debtFault,
    type CensusRow,
    scanCatalogue,
    readCatalogueBaseline,
    applyCatalogueExceptions,
    compareCatalogueBaseline,
    catalogueExceptionFault,
    countCatalogueOffenders,
    surfaceFormFaults,
    scanSurfaceFormFaults,
    CATALOGUE_ENTITIES,
    type CatalogueCounts,
} from "../lib/ui-census";
import { isStaffOnlyRouteEntry } from "../lib/ui-staff-routes";
import { SURFACES } from "../ui-gate/surfaces";
import { UNWALKED_SURFACES } from "../ui-gate/floors";

const REPO_ROOT = path.resolve(__dirname, "..", "..");

/** Staff-only tooling is out of `check:ui`'s scope — the owner's ruling (issue
 *  #5075, ADR 0131 amendment): the admin pages, Draft Lab, the tester debug
 *  sheet and the dialog only the admin banlist page opens. Not a product
 *  screen, so no surface walks it. */
const STAFF_ONLY_REASON =
    "staff-only tooling, out of check:ui's scope by the owner's ruling (issue #5075, ADR 0131 amendment)";

/** Every staff-only route module — the same predicate the scoper places by
 *  (`isStaffOnlyRouteEntry`), so a new admin page is exempt here exactly when
 *  its files stop forcing a full walk there. */
function staffOnlyExemptions(): Record<string, string> {
    return Object.fromEntries(
        scanCensusElements(REPO_ROOT)
            .filter((e) => e.kind === "route" && isStaffOnlyRouteEntry(e.file))
            .map((e) => [e.file, STAFF_ONLY_REASON])
    );
}

/**
 * EXEMPT — reviewed, and genuinely owed no measurement.
 *
 * The reason must name WHY the element paints no layout of its own, never
 * where it lives: "it lives on the board" is not an exemption, it is a routing
 * instruction to the design-system specimen page. A locational reason is
 * refused mechanically below.
 */
const EXEMPT: Record<string, string> = {
    ...staffOnlyExemptions(),
    "src/components/debug/debug-sheet.tsx": STAFF_ONLY_REASON,
    "src/components/lobby/banlist-cards-dialog.tsx": STAFF_ONLY_REASON,
    "src/components/admin/card-profiles/card-profile-focus-dialog.tsx":
        STAFF_ONLY_REASON,
    "src/components/admin/pick-ratings/pick-ratings-dialog.tsx":
        STAFF_ONLY_REASON,
    // Issue #9271, ADR 0180: the check:ui seam's echo page.
    "src/routes/ui-seam/ui-seam-echo.route.tsx":
        "a test-only seam page no user reaches: registered under import.meta.env.DEV only and absent from production builds, it prints a parameter for the lane to read",
    // Issue #9272: the seam's deep links. Each runs one server shortcut and
    // routes on to the screen the lane measures (the board, the Limited Deck
    // Archive); the page itself is a status line nobody sees for long.
    "src/routes/ui-seam/ui-seam-position.route.tsx":
        "a test-only seam page no user reaches: registered under import.meta.env.DEV only and absent from production builds, it loads a declared position and routes to /game, which the game surfaces measure",
    "src/routes/ui-seam/ui-seam-limited-deck.route.tsx":
        "a test-only seam page no user reaches: registered under import.meta.env.DEV only and absent from production builds, it saves a Limited fixture seat's deck and routes to /limited/decks, which limited-deck-archive measures",
    // Issue #9560: the Limited screen link and the sideboarding gate link.
    "src/routes/ui-seam/ui-seam-limited-screen.route.tsx":
        "a test-only seam page no user reaches: registered under import.meta.env.DEV only and absent from production builds, it opens a Limited fixture event and routes to its event, draft or build screen, which the Limited surfaces measure",
    "src/routes/ui-seam/ui-seam-sideboarding.route.tsx":
        "a test-only seam page no user reaches: registered under import.meta.env.DEV only and absent from production builds, it forces the lane's solo game to the Bo3 sideboarding gate and routes to it, which game-sideboarding measures",
};

/**
 * DEBT — reviewed, DOES owe a measurement, and has none.
 *
 * This is the shape HEAD honestly had when the census shipped: an element the
 * lane cannot photograph today, recorded against the issue that owns closing
 * it. It is frozen and shrink-only — an entry that becomes covered, or whose
 * file disappears, reds as stale. Nothing may be added here to silence a NEW
 * element: give it a specimen on `/admin/design-system`, or a `mounts` line on
 * the surface that measures it.
 */
const DEBT: Record<string, string> = {
    // The one row of issue #4419's nineteen that its slice could not pay. Its
    // cards come from `useQuery(api.gameReads.getManualLibraryTop, { gameId, … })`
    // with no `"skip"` branch once a peek is open, and `useQuery` THROWS on a
    // query error — so a fixture `gameId` takes the whole census page down
    // rather than mounting a specimen. Paying it means a Manual Board surface
    // (a `format: "manual"` deck, the Cockatrice-mode lobby, a live manual
    // game), which is a slice of its own: `docs/findings/`.
    "src/components/board/manual-peek-dialog.tsx":
        "the Manual Game library peek — a live `getManualLibraryTop` on a real manual game, so no fixture-prop specimen mounts it (#4402)",
};

/**
 * Every file `DEBT` may ever hold. GROWING `DEBT` means naming a file here,
 * which is a line a reviewer sees; a row quietly added to the dictionary is
 * not, and "frozen, shrink-only" was prose until this set.
 *
 * It is a CEILING SET, not a count, and it is never edited when debt is paid
 * (issue #4687): the count this replaced, `DEBT_AT_LANDING`, was one line
 * every census-debt slice rewrote, so two slices in flight conflicted on it
 * and the loser rebased mid-receipt. A paid row lives on here harmlessly —
 * re-adding it to `DEBT` while its element is covered reds as stale below —
 * and each slice now touches only the `DEBT` rows it removes.
 *
 * Shrank 55 → 13 across issue #4402's slices (#4418, #4419, #4423, #4420,
 * #4422). When the last child lands, this set, `DEBT` and the tests below go.
 */
const DEBT_CEILING: ReadonlySet<string> = new Set([
    "src/components/board/manual-peek-dialog.tsx",
    "src/components/deckbuilder/deck-basics-sheet.tsx",
    "src/components/deckbuilder/deck-stats-dialog.tsx",
    "src/components/lobby/active-game-notice.tsx",
    "src/components/lobby/banlist-cards-dialog.tsx",
    "src/components/lobby/deck-builder/deck-banlist-panel.tsx",
    "src/components/lobby/deck-builder/deck-builder.tsx",
    "src/components/lobby/deck-builder/deck-filters-button.tsx",
    "src/components/lobby/deck-builder/deck-import-dialog.tsx",
    "src/components/lobby/deck-detail.tsx",
    "src/components/lobby/join-by-code-dialog.tsx",
    "src/components/lobby/lobby.tsx",
    "src/routes/join.route.tsx",
]);

/** What to do about an uncensused element, in the terms of its own kind. */
function fix(row: CensusRow): string {
    if (row.kind === "route") {
        return "a screen with no measurement at any viewport. Add a surface to `scripts/ui-gate/surfaces.ts` declaring it in `entries`, or — if it is not a screen a user reaches — say why in EXEMPT";
    }
    return "an overlay with no measurement at any viewport. Give it a live specimen on /admin/design-system (`sections-panels-dialogs.tsx`), or declare it in the `mounts` of the walked surface whose probe photographs it, or — only if it paints no layout of its own — add it to EXEMPT with why";
}

function census(): CensusRow[] {
    const unwalked = new Set(UNWALKED_SURFACES.map((u) => u.surface));
    return resolveCensus({
        elements: scanCensusElements(REPO_ROOT),
        surfaces: SURFACES.map((s) => ({
            id: s.id,
            entries: s.entries,
            mounts: s.mounts,
            walked: !unwalked.has(s.id),
        })),
        specimens: scanSpecimenFiles(REPO_ROOT),
        exempt: EXEMPT,
        debt: DEBT,
    });
}

describe("check:ui coverage census (issue #3420)", () => {
    it("every censused UI element is measured, exempt or recorded debt", () => {
        const open = census().filter((r) => r.status === "uncensused");
        expect(
            open.map((r) => `${r.file} (${r.kind})`),
            open.map((r) => `${r.file} — ${fix(r)}`).join("\n")
        ).toEqual([]);
    });

    it("no EXEMPT entry is stale (the element still exists and is still uncovered)", () => {
        const rows = census();
        const exempted = new Set(
            rows.filter((r) => r.status === "exempt").map((r) => r.file)
        );
        const stale = Object.keys(EXEMPT).filter((f) => !exempted.has(f));
        expect(
            stale,
            stale
                .map((f) => `${f} — EXEMPT entry matches nothing: remove it`)
                .join("\n")
        ).toEqual([]);
    });

    it("DEBT has not grown — a NEW uncovered element may not be recorded as debt", () => {
        const grown = Object.keys(DEBT).filter((f) => !DEBT_CEILING.has(f));
        expect(
            grown,
            grown
                .map(
                    (f) =>
                        `${f} — a new DEBT row. A new element does not belong here — give it a specimen or a \`mounts\` claim`
                )
                .join("\n")
        ).toEqual([]);
    });

    it("no DEBT entry is stale — a covered element must lose its row", () => {
        const rows = census();
        const owed = new Set(
            rows.filter((r) => r.status === "debt").map((r) => r.file)
        );
        const stale = Object.keys(DEBT).filter((f) => !owed.has(f));
        expect(
            stale,
            stale
                .map(
                    (f) =>
                        `${f} — DEBT entry matches nothing: it is measured now, or the file is gone. Delete the row`
                )
                .join("\n")
        ).toEqual([]);
    });

    it("every EXEMPT reason is admissible — non-empty, and WHY rather than where", () => {
        const faults = Object.entries(EXEMPT)
            .map(([file, reason]) => exemptionFault(file, reason))
            .filter((f): f is string => f !== null);
        expect(faults, faults.join("\n")).toEqual([]);
    });

    it("every DEBT reason is admissible — non-empty, and names its owning issue", () => {
        const faults = Object.entries(DEBT)
            .map(([file, reason]) => debtFault(file, reason))
            .filter((f): f is string => f !== null);
        expect(faults, faults.join("\n")).toEqual([]);
    });

    it("every surface `mounts` entry is a real, censused overlay", () => {
        const overlays = new Set(
            scanCensusElements(REPO_ROOT)
                .filter((e) => e.kind === "overlay")
                .map((e) => e.file)
        );
        for (const surface of SURFACES) {
            for (const mount of surface.mounts ?? []) {
                expect(
                    fs.existsSync(path.join(REPO_ROOT, mount)),
                    `${surface.id}: mounts ${mount}, which does not exist`
                ).toBe(true);
                expect(
                    overlays.has(mount),
                    `${surface.id}: mounts ${mount}, which the census does not see as an overlay — it renders no censused layer, so the claim measures nothing`
                ).toBe(true);
            }
        }
    });

    it("an unwalked surface covers nothing it claims", () => {
        const unwalked = new Set(UNWALKED_SURFACES.map((u) => u.surface));
        const claimed = SURFACES.filter((s) => unwalked.has(s.id)).flatMap(
            (s) => s.mounts ?? []
        );
        const covered = new Set(
            census()
                .filter((r) => r.status === "walked")
                .map((r) => r.file)
        );
        // An unwalked surface's claim may coincide with a walked surface's —
        // what must never happen is the unwalked one being the ONLY reason a
        // file reads as covered.
        const byUnwalked = claimed
            .filter((file) => covered.has(file))
            .map((file) => ({
                file,
                by: census().find((r) => r.file === file)?.by ?? "",
            }))
            .filter(({ by }) => unwalked.has(by))
            .map(
                ({ file, by }) =>
                    `${file} reads as covered by ${by}, a surface declared UNWALKED`
            );
        expect(byUnwalked).toEqual([]);
    });
});

/**
 * The rules, exercised on inputs of their own rather than on whatever shape
 * HEAD happens to have. A rule that only ever sees the tree it was written
 * against is a rule nobody has watched work: `EXEMPT` is empty today, so
 * every assertion about an exemption above passes vacuously.
 */
describe("ui-census — the coverage rules themselves", () => {
    const overlay = {
        file: "src/components/board/x-dialog.tsx",
        kind: "overlay" as const,
        evidence: "<GameDialog>",
    };
    const route = {
        file: "src/routes/x.route.tsx",
        kind: "route" as const,
        evidence: "route module",
    };
    const base = {
        specimens: new Set<string>(),
        exempt: {},
        debt: {},
    };

    it("an element whose ONLY home is an UNWALKED surface is uncensused, never covered", () => {
        const [row] = resolveCensus({
            ...base,
            elements: [overlay],
            surfaces: [
                {
                    id: "game-stress",
                    entries: ["src/routes/game.route.tsx"],
                    mounts: [overlay.file],
                    walked: false,
                },
            ],
        });
        expect(row.status).toBe("uncensused");
        expect(row.by).toBe("");
    });

    it("the same claim from a WALKED surface covers it", () => {
        const [row] = resolveCensus({
            ...base,
            elements: [overlay],
            surfaces: [
                {
                    id: "game-board",
                    entries: ["src/routes/game.route.tsx"],
                    mounts: [overlay.file],
                    walked: true,
                },
            ],
        });
        expect(row).toMatchObject({ status: "walked", by: "game-board" });
    });

    it("a route that renders its own overlay yields BOTH rows — the route's coverage cannot hide the layer", () => {
        const rows = resolveCensus({
            ...base,
            elements: [route, { ...overlay, file: route.file }],
            surfaces: [{ id: "s", entries: [route.file], walked: true }],
        });
        expect(rows.map((r) => [r.kind, r.status])).toEqual([
            ["route", "walked"],
            ["overlay", "uncensused"],
        ]);
    });

    it("a route in a walked surface's entries is covered; an overlay in them is not", () => {
        const rows = resolveCensus({
            ...base,
            elements: [
                route,
                {
                    ...overlay,
                    file: route.file.replace(".route.tsx", "-dialog.tsx"),
                },
            ],
            surfaces: [{ id: "s", entries: [route.file], walked: true }],
        });
        expect(rows[0]).toMatchObject({ status: "walked", by: "s" });
        expect(rows[1].status).toBe("uncensused");
    });

    it("a file the design-system census page mounts is covered by its specimen", () => {
        const [row] = resolveCensus({
            ...base,
            elements: [overlay],
            surfaces: [],
            specimens: new Set([overlay.file]),
        });
        expect(row.status).toBe("specimen");
    });

    it("EXEMPT and DEBT are read only when nothing measures the element", () => {
        const [exempt] = resolveCensus({
            ...base,
            elements: [overlay],
            surfaces: [],
            exempt: { [overlay.file]: "renders no layout of its own" },
        });
        expect(exempt.status).toBe("exempt");
        const [debt] = resolveCensus({
            ...base,
            elements: [overlay],
            surfaces: [],
            debt: { [overlay.file]: "owed a specimen (#4402)" },
        });
        expect(debt.status).toBe("debt");
    });

    it("the SCAN itself emits both rows for a route module that renders its own dialog", () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), "ui-census-"));
        try {
            fs.mkdirSync(path.join(root, "src", "routes"), { recursive: true });
            fs.writeFileSync(
                path.join(root, "src", "routes", "x.route.tsx"),
                "export default () => <GameDialog open />;\n"
            );
            expect(
                scanCensusElements(root).map((e) => [e.kind, e.evidence])
            ).toEqual([
                ["route", "route module"],
                ["overlay", "<GameDialog>"],
            ]);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it.each(["~/", "@/"])(
        "a specimen imported through the %s alias registers — both tsconfig aliases resolve",
        (alias) => {
            const root = fs.mkdtempSync(path.join(os.tmpdir(), "ui-census-"));
            try {
                fs.mkdirSync(
                    path.join(root, "src", "routes", "design-system"),
                    { recursive: true }
                );
                fs.mkdirSync(path.join(root, "src", "components"), {
                    recursive: true,
                });
                fs.writeFileSync(
                    path.join(root, SPECIMEN_ROUTE),
                    'import { S } from "./design-system/sections-x";\n'
                );
                fs.writeFileSync(
                    path.join(root, SPECIMEN_SECTION_DIR, "sections-x.tsx"),
                    `import X from "${alias}components/x-dialog";\nexport const S = X;\n`
                );
                fs.writeFileSync(
                    path.join(root, "src", "components", "x-dialog.tsx"),
                    "export default () => <GameDialog open />;\n"
                );
                expect(
                    scanSpecimenFiles(root).has("src/components/x-dialog.tsx")
                ).toBe(true);
            } finally {
                fs.rmSync(root, { recursive: true, force: true });
            }
        }
    );

    it("an EXEMPT reason that is empty, or that says where rather than why, is refused", () => {
        expect(exemptionFault("a.tsx", "   ")).toMatch(/empty EXEMPT reason/);
        expect(exemptionFault("a.tsx", "it lives on the board")).toMatch(
            /says where the element lives/
        );
        expect(
            exemptionFault("a.tsx", "board-only, opened from a tile")
        ).toMatch(/says where the element lives/);
        expect(
            exemptionFault(
                "a.tsx",
                "a pure wrapper — it renders no layout of its own"
            )
        ).toBeNull();
    });

    it("a DEBT reason that is empty, or that names no owning issue, is refused", () => {
        expect(debtFault("a.tsx", "")).toMatch(/empty DEBT reason/);
        expect(debtFault("a.tsx", "owed a specimen")).toMatch(
            /names no owning issue/
        );
        expect(debtFault("a.tsx", "owed a specimen (#4402)")).toBeNull();
    });
});

/**
 * THE ENGAGEMENT GUARD (issue #11622, PRD #11621 §E, §I): every off-catalogue
 * construct, counted per entity per file, held against the recorded baseline
 * in `scripts/lib/ui-catalogue-baseline.json`. A count may only fall, and a
 * fall is recorded (the ratchet) so paid debt cannot grow back. The reference
 * text is `docs/guides/design-system-catalogue.md`.
 */
describe("engagement guard — the off-catalogue census (issue #11622)", () => {
    /** The census against the recorded file, recomputed per check. */
    function guard() {
        const recorded = readCatalogueBaseline();
        const { counts, unmatched } = applyCatalogueExceptions(
            scanCatalogue(REPO_ROOT),
            recorded.exceptions
        );
        const drift = compareCatalogueBaseline(counts, recorded.baseline);
        return { recorded, unmatched, drift };
    }

    it("no off-catalogue count is above its baseline — a new offender uses the catalogue", () => {
        const { drift } = guard();
        expect(
            drift.above.map((d) => `${d.file} ${d.entity}`),
            drift.above.map((d) => d.fix).join("\n")
        ).toEqual([]);
    });

    it("no count is below its baseline — paid debt lowers the recorded row (ratchet)", () => {
        const { drift } = guard();
        expect(
            drift.below.map((d) => `${d.file} ${d.entity}`),
            drift.below.map((d) => d.fix).join("\n")
        ).toEqual([]);
    });

    it("every exception names an entity and carries a reason", () => {
        const faults = readCatalogueBaseline()
            .exceptions.map(catalogueExceptionFault)
            .filter((f): f is string => f !== null);
        expect(faults, faults.join("\n")).toEqual([]);
    });

    it("no exception is stale — each still excuses a construct in its file", () => {
        const { unmatched } = guard();
        expect(
            unmatched.map((e) => `${e.file} (${e.entity})`),
            unmatched
                .map(
                    (e) =>
                        `${e.file} (${e.entity}) — exception matches nothing: remove it from scripts/lib/ui-catalogue-baseline.json`
                )
                .join("\n")
        ).toEqual([]);
    });

    it("every surface-form declaration names one known form on a real surface", () => {
        const faults = scanSurfaceFormFaults(REPO_ROOT);
        expect(faults, faults.join("\n")).toEqual([]);
    });

    it("the baseline records only known entities", () => {
        const unknown = Object.keys(readCatalogueBaseline().baseline).filter(
            (e) => !(CATALOGUE_ENTITIES as readonly string[]).includes(e)
        );
        expect(unknown).toEqual([]);
    });
});

/** The census predicates, on purpose-built offenders rather than HEAD's
 *  tree — a rule only ever run against the shape it was written for is a
 *  rule nobody has watched fire. */
describe("engagement guard — the entity predicates themselves", () => {
    const count = (src: string, file = "src/components/x/y.tsx") =>
        countCatalogueOffenders(file, src);

    it("a raw <button> counts; the shared <Button> does not", () => {
        expect(
            count(`export const A = () => <button onClick={f}>Go</button>;`)
                .rawButton
        ).toBe(1);
        expect(
            count(`export const A = () => <Button onClick={f}>Go</Button>;`)
                .rawButton
        ).toBeUndefined();
    });

    it("raw <input>, <select> and <textarea> each count", () => {
        expect(
            count(
                `const A = () => (<><input value={v} /><select>{o}</select><textarea /></>);`
            ).rawFormControl
        ).toBe(3);
    });

    it("a native title= counts on an element and on a DOM-forwarding component, never as a component's own prop", () => {
        expect(
            count(`const A = () => <span title="Hint">x</span>;`).nativeTooltip
        ).toBe(1);
        expect(
            count(`const A = () => <Button title={hint}>x</Button>;`)
                .nativeTooltip
        ).toBe(1);
        expect(
            count(`const A = () => <GameDialog title="Scry" open />;`)
                .nativeTooltip
        ).toBeUndefined();
        expect(
            count(`const A = () => <div data-x={{ title: "y" }} />;`)
                .nativeTooltip
        ).toBeUndefined();
    });

    it("arbitrary text sizes count; an arbitrary text colour does not", () => {
        const c = count(
            `const A = () => <p className="text-[10px] sm:text-[0.7rem] text-[#fff]">x</p>;`
        );
        expect(c.arbitraryTextSize).toBe(2);
    });

    it("arbitrary radii and shadows count; drop-shadow and tokens do not", () => {
        const c = count(
            `const A = () => <p className="rounded-[3px] rounded-tl-[2px] rounded-md shadow-[0_0_2px_black] drop-shadow-[0_1px_0_red] shadow-lg">x</p>;`
        );
        expect(c.arbitraryRadius).toBe(2);
        expect(c.arbitraryShadow).toBe(1);
    });

    it("counts a library icon sized off the one syntax (issue #11632)", () => {
        const icon = (attrs: string) =>
            count(
                `import { X } from "lucide-react";\nconst A = () => <X ${attrs} />;`
            ).iconSize ?? 0;
        expect(icon(`className="h-4 w-4"`)).toBe(1);
        expect(icon(`size={14}`)).toBe(1);
        expect(icon(`className="size-[11px]"`)).toBe(1);
        expect(icon(`className="size-8"`)).toBe(1);
        expect(icon(`aria-hidden className="size-3.5 sm:size-4"`)).toBe(0);
        expect(
            count(`const A = () => <X className="h-4 w-4" />;`).iconSize
        ).toBeUndefined();
    });

    it("a glyph standing in for an icon counts; prose and typography do not", () => {
        expect(
            count(`const A = () => <span aria-hidden>✕</span>;`).glyphIcon
        ).toBe(1);
        expect(
            count(`const A = () => <b>{open ? "▾" : "▸"}</b>;`).glyphIcon
        ).toBe(2);
        expect(count(`const A = () => <a>Back to lobby ←</a>;`).glyphIcon).toBe(
            1
        );
        expect(
            count(`// the bare "✕" glyph\nconst A = () => <p>Loading…</p>;`)
                .glyphIcon
        ).toBeUndefined();
    });

    it("a /* inside a line comment or a path in JSX text opens no block comment that hides code", () => {
        expect(
            count(
                `// unlike /prototype/* spikes\nconst A = () => <button />;\n/* real */`
            ).rawButton
        ).toBe(1);
        expect(
            count(
                `const A = () => <p>debug/* tools</p>;\nconst B = () => <button />;\n// x */`
            ).rawButton
        ).toBe(1);
    });

    it("a hand-written tab or radio role, or a borrowed pill class, counts; the shared components do not", () => {
        expect(
            count(
                `const A = () => <div role="tablist"><Button role="tab" /></div>;`
            ).handRolledChoice
        ).toBe(2);
        expect(
            count(`const A = () => <span className="segment-pill">x</span>;`)
                .handRolledChoice
        ).toBe(1);
        expect(
            count(
                `const A = () => <Tabs><TabsList><TabsTrigger value="a" /></TabsList><SegmentedControl role="group" /></Tabs>;`
            ).handRolledChoice
        ).toBeUndefined();
    });

    it("a block container with border, radius and fill is a hand-rolled frame", () => {
        expect(
            count(
                `const A = () => <div className="rounded-md border bg-surface p-2">x</div>;`
            ).handRolledFrame
        ).toBe(1);
        expect(
            count(
                `const A = () => <div className="rounded-md bg-surface p-2">x</div>;`
            ).handRolledFrame
        ).toBeUndefined();
    });

    it("a surface without a surface-form declaration counts; a declared one does not", () => {
        const body = `export const A = () => <PopoverContent>x</PopoverContent>;`;
        expect(count(body).surfaceWithoutForm).toBe(1);
        expect(
            count(`// surface-form: card-menu\n${body}`).surfaceWithoutForm
        ).toBeUndefined();
        expect(
            count(`const A = () => <div role="menu" />;`).surfaceWithoutForm
        ).toBe(1);
    });

    it("a form declaration on no surface, an unknown form, or two forms is refused", () => {
        expect(
            surfaceFormFaults("a.tsx", `// surface-form: dialog\nconst A = 1;`)
        ).toEqual([expect.stringMatching(/renders no surface/)]);
        expect(
            surfaceFormFaults(
                "a.tsx",
                `// surface-form: modal\nconst A = () => <GameDialog />;`
            )
        ).toEqual([expect.stringMatching(/not one of/)]);
        expect(
            surfaceFormFaults(
                "a.tsx",
                `// surface-form: dialog\n// surface-form: card-menu\nconst A = () => <GameDialog />;`
            )
        ).toEqual([expect.stringMatching(/exactly one/)]);
    });

    it("a non-admin route reaching no page container is outside the page model; one importing it directly is inside", () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), "ui-catalogue-"));
        try {
            fs.mkdirSync(path.join(root, "src", "routes", "admin"), {
                recursive: true,
            });
            fs.mkdirSync(path.join(root, "src", "components"), {
                recursive: true,
            });
            fs.writeFileSync(
                path.join(root, "src", "components", "home.tsx"),
                'export default () => <PageContainer title="Home" />;\n'
            );
            fs.writeFileSync(
                path.join(root, "src", "routes", "home.route.tsx"),
                'import Home from "~/components/home";\nexport default Home;\n'
            );
            fs.writeFileSync(
                path.join(root, "src", "routes", "bare.route.tsx"),
                "export default () => <main>x</main>;\n"
            );
            fs.writeFileSync(
                path.join(root, "src", "routes", "admin", "x.route.tsx"),
                "export default () => <main>x</main>;\n"
            );
            expect(scanCatalogue(root).pageOutsideModel).toEqual({
                "src/routes/bare.route.tsx": 1,
            });
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });
});

describe("engagement guard — the ratchet and the exceptions themselves", () => {
    const file = "src/components/x.tsx";

    it("above the baseline reds with the catalogue fix; a new file's baseline is zero", () => {
        const { above, below } = compareCatalogueBaseline(
            { rawButton: { [file]: 2, "src/new.tsx": 1 } },
            { rawButton: { [file]: 1 } }
        );
        expect(below).toEqual([]);
        expect(above.map((d) => [d.file, d.count, d.baseline])).toEqual([
            ["src/components/x.tsx", 2, 1],
            ["src/new.tsx", 1, 0],
        ]);
        expect(above[0].fix).toMatch(/shared `Button`/);
    });

    it("below the baseline reds with the one-line lowering; a paid row is deleted", () => {
        const { above, below } = compareCatalogueBaseline(
            { nativeTooltip: { [file]: 1 } },
            { nativeTooltip: { [file]: 3 }, glyphIcon: { [file]: 2 } }
        );
        expect(above).toEqual([]);
        expect(below.map((d) => d.fix)).toEqual([
            `${file}: nativeTooltip 1 < baseline 3 — set baseline.nativeTooltip["${file}"] to 1 in scripts/lib/ui-catalogue-baseline.json`,
            `${file}: glyphIcon 0 < baseline 2 — delete baseline.glyphIcon["${file}"] in scripts/lib/ui-catalogue-baseline.json`,
        ]);
    });

    it("an exception removes its file's count for its entity only, and one excusing nothing is reported", () => {
        const counts: CatalogueCounts = {
            rawButton: { [file]: 2 },
            glyphIcon: { [file]: 1 },
        };
        const { counts: left, unmatched } = applyCatalogueExceptions(counts, [
            { entity: "rawButton", file, reason: "the primitive itself" },
            { entity: "rawButton", file: "src/gone.tsx", reason: "stale" },
        ]);
        expect(left).toEqual({ rawButton: {}, glyphIcon: { [file]: 1 } });
        expect(unmatched.map((e) => e.file)).toEqual(["src/gone.tsx"]);
        expect(counts.rawButton).toEqual({ [file]: 2 });
    });

    it("an exception with no reason, or naming no entity, is refused", () => {
        expect(
            catalogueExceptionFault({ entity: "rawButton", file, reason: " " })
        ).toMatch(/carries no reason/);
        expect(
            catalogueExceptionFault({ entity: "button", file, reason: "x" })
        ).toMatch(/names no entity/);
        expect(
            catalogueExceptionFault({ entity: "rawButton", file, reason: "x" })
        ).toBeNull();
    });
});
