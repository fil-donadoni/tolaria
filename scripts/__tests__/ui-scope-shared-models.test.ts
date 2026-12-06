// A diff to a shared model walks its specimen plus one control page, never
// every importer (issue #11640, PRD #11621 § E, ADR 0131 amendment). The
// first block runs over a fixture tree shaped like the app; the second over
// the real tree, the real surface table and the real `SHARED_MODEL_SCOPE`,
// through `landingDiffScope` — the one derivation `check:ui` and `land:ready`
// share.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createImportGraph } from "../lib/import-graph";
import {
    computeUiScope,
    type ScopeSurface,
    type SharedModelScope,
} from "../lib/ui-scope";
import { SHARED_MODEL_SCOPE } from "../ui-gate/shared-models";
import { SURFACES, SURFACE_IDS } from "../ui-gate/surfaces";
import { landingDiffScope } from "../ui-gate/verify-receipt";

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ui-shared-model-"));
afterAll(() => fs.rmSync(fixtureRoot, { recursive: true, force: true }));

const HEADER = "src/components/ui/page-header.tsx";
const TITLE = "src/components/ui/page-title.tsx";
const BUTTON = "src/components/ui/button.tsx";
const BANNER = "src/components/ui/banner.tsx";

const FILES: Record<string, string> = {
    "src/main.tsx": `import { router } from "./router";\nimport { Chrome } from "./chrome";\n`,
    "src/chrome.tsx": `import { Banner } from "~/components/ui/banner";\n`,
    "src/router.tsx": [
        `import Settings from "./routes/settings.route";`,
        `import Archive from "./routes/archive.route";`,
        `import Lobby from "./routes/lobby.route";`,
        `import Census from "./routes/census.route";`,
    ].join("\n"),
    // The page header: a shared model every page renders, with a module of
    // its own closure (the title) that is NOT the declared model.
    [HEADER]: `import { Title } from "./page-title";\nexport const PageHeader = 1;\n`,
    [TITLE]: `export const Title = 1;\n`,
    // A shared primitive no row declares: placed by its importers.
    [BUTTON]: `export const Button = 1;\n`,
    // A model the shell renders: FULL through the shell rule, declared or not.
    [BANNER]: `export const Banner = 1;\n`,
    "src/routes/settings.route.tsx": `import { PageHeader } from "~/components/ui/page-header";\nimport { Button } from "~/components/ui/button";\n`,
    "src/routes/archive.route.tsx": `import { PageHeader } from "~/components/ui/page-header";\nimport { Banner } from "~/components/ui/banner";\n`,
    "src/routes/lobby.route.tsx": `import { PageHeader } from "~/components/ui/page-header";\nimport { Button } from "~/components/ui/button";\nimport { Shelf } from "~/components/shelf";\n`,
    "src/components/shelf.tsx": `export const Shelf = 1;\n`,
    "src/routes/census.route.tsx": `import { PageModelSection } from "./census/sections-page-model";\n`,
    "src/routes/census/sections-page-model.tsx": `import { PageHeader } from "~/components/ui/page-header";\n`,
};
for (const [rel, body] of Object.entries(FILES)) {
    fs.mkdirSync(path.join(fixtureRoot, path.dirname(rel)), {
        recursive: true,
    });
    fs.writeFileSync(path.join(fixtureRoot, rel), body);
}

const FIXTURE_SURFACES: ScopeSurface[] = [
    { id: "settings", entries: ["src/routes/settings.route.tsx"] },
    { id: "archive", entries: ["src/routes/archive.route.tsx"] },
    { id: "lobby", entries: ["src/routes/lobby.route.tsx"] },
    { id: "census", entries: ["src/routes/census.route.tsx"] },
];

const HEADER_ROW: SharedModelScope = {
    module: HEADER,
    specimen: "census",
    control: "settings",
};

function fixtureScope(
    changed: string[],
    sharedModels: readonly SharedModelScope[] = [HEADER_ROW]
) {
    return computeUiScope({
        changed,
        surfaces: FIXTURE_SURFACES,
        graph: createImportGraph({ root: fixtureRoot }),
        sharedModels,
    });
}

describe("computeUiScope — a shared model walks specimen + control (issue #11640)", () => {
    it("a mapped model selects its specimen and its control page, not every importer", () => {
        expect(fixtureScope([HEADER])).toEqual({
            kind: "scoped",
            surfaces: ["settings", "census"],
        });
    });

    it("with no table the same diff walks every importer (today's behaviour)", () => {
        expect(fixtureScope([HEADER], [])).toEqual({
            kind: "scoped",
            surfaces: ["settings", "archive", "lobby", "census"],
        });
    });

    it("an unmapped shared file keeps its closure placement", () => {
        expect(fixtureScope([BUTTON])).toEqual({
            kind: "scoped",
            surfaces: ["settings", "lobby"],
        });
    });

    it("a module in the model's closure is placed by its own importers, not narrowed", () => {
        expect(fixtureScope([TITLE])).toEqual({
            kind: "scoped",
            surfaces: ["settings", "archive", "lobby", "census"],
        });
    });

    it("a mixed diff — the model plus a page-local module — unions the two placements", () => {
        expect(fixtureScope([HEADER, "src/components/shelf.tsx"])).toEqual({
            kind: "scoped",
            surfaces: ["settings", "lobby", "census"],
        });
    });

    it("a mixed diff — the model plus an unmapped shared file — unions the two placements", () => {
        expect(fixtureScope([HEADER, BUTTON])).toEqual({
            kind: "scoped",
            surfaces: ["settings", "lobby", "census"],
        });
    });

    it("a row whose control page does not render the model falls back to every importer", () => {
        const stale = { ...HEADER_ROW, control: "no-such-surface" };
        expect(fixtureScope([HEADER], [stale])).toEqual({
            kind: "scoped",
            surfaces: ["settings", "archive", "lobby", "census"],
        });
    });

    it("a row whose specimen does not render the model falls back to every importer", () => {
        // `census` never renders the button: the row is contradicted.
        const wrong = { module: BUTTON, specimen: "census", control: "lobby" };
        expect(fixtureScope([BUTTON], [wrong])).toEqual({
            kind: "scoped",
            surfaces: ["settings", "lobby"],
        });
    });

    it("a mapped model the shell renders stays FULL", () => {
        const row = { module: BANNER, specimen: "census", control: "archive" };
        expect(fixtureScope([BANNER], [row]).kind).toBe("full");
    });
});

describe("the real SHARED_MODEL_SCOPE (issue #11640)", () => {
    const root = path.resolve(__dirname, "../..");
    const graph = createImportGraph({ root });
    const closure = (id: string): Set<string> => {
        const surface = SURFACES.find((s) => s.id === id);
        const files = new Set<string>();
        for (const entry of surface?.entries ?? [])
            for (const file of graph.closureOf(entry)) files.add(file);
        return files;
    };

    it.each(SHARED_MODEL_SCOPE.map((row) => [row.module, row] as const))(
        "%s: an existing module, rendered by its specimen and its control surface",
        (module, row) => {
            expect(fs.existsSync(path.join(root, module))).toBe(true);
            expect(SURFACE_IDS).toContain(row.specimen);
            expect(SURFACE_IDS).toContain(row.control);
            expect(row.specimen).not.toBe(row.control);
            expect(closure(row.specimen).has(module)).toBe(true);
            expect(closure(row.control).has(module)).toBe(true);
        }
    );

    it("declares each module once", () => {
        const modules = SHARED_MODEL_SCOPE.map((row) => row.module);
        expect(new Set(modules).size).toBe(modules.length);
    });

    it("a diff to the page header walks two surfaces, through the derivation land:ready re-runs", () => {
        // live-walk: the claim IS the scope `land:ready` re-derives over the
        // real tree, surface table and shared-model table.
        const scope = landingDiffScope(
            ["src/components/ui/page-header.tsx"],
            root
        );
        expect(scope).toEqual({
            kind: "scoped",
            surfaces: ["design-system", "settings"],
        });
    });
});
