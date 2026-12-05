// `check:ui --surface= --viewport=` with no cell between them refuses before
// any bootstrap (issue #11849): it measured `0/0 surfaces`, printed
// `✓ check:ui passed` and exited 0 — read as green on a tree carrying a red.
import { spawnSync } from "node:child_process";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { DEPLOYMENT_DOWN_EXIT } from "../lib/convex-reachable";
import { SURFACES } from "../ui-gate/surfaces";
import {
    VIEWPORTS,
    requestedSurfaceCoverage,
    viewportIdsFor,
} from "../ui-gate/viewports";

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const DPR1 = VIEWPORTS.filter((v) => v.cardsOnly);
const PLAIN = SURFACES.find((s) => s.id === "design-system")!;
const CARDS = SURFACES.find((s) => s.cards === true)!;

describe("a --surface= subset meeting a --viewport= subset (issue #11849)", () => {
    it("the fixture holds: design-system owes no cell at the cardsOnly desktop, a cards surface does", () => {
        expect(DPR1.map((v) => v.id)).toEqual(["1440x900x1"]);
        expect(viewportIdsFor(PLAIN, DPR1)).toEqual([]);
        expect(viewportIdsFor(CARDS, DPR1)).toEqual(["1440x900x1"]);
    });

    it("refuses an empty intersection, naming the viewports each surface is walked at", () => {
        const c = requestedSurfaceCoverage(["design-system"], [PLAIN], DPR1);
        expect(c.kind).toBe("refuse");
        if (c.kind !== "refuse") return;
        expect(c.message).toContain("--viewport=1440x900x1");
        expect(c.message).toContain(
            `design-system is walked at ${viewportIdsFor(PLAIN).join(", ")}`
        );
    });

    it("a partial intersection walks the surfaces that hold a cell and names the skipped ones", () => {
        const c = requestedSurfaceCoverage(
            ["design-system", CARDS.id],
            [PLAIN, CARDS],
            DPR1
        );
        expect(c.kind).toBe("walk");
        if (c.kind !== "walk") return;
        expect(c.skipped).toEqual(["design-system"]);
        expect(c.warning).toContain("skipped: design-system is walked at");
        expect(c.warning).not.toContain(`${CARDS.id} is walked at`);
    });

    it("a declared-unwalked surface holding a cell covers nothing: the rest still refuses", () => {
        const unwalkedCards = { id: "zz-unwalked-cards", cards: true };
        const c = requestedSurfaceCoverage(
            ["design-system", unwalkedCards.id],
            [PLAIN, unwalkedCards],
            DPR1,
            new Set([unwalkedCards.id])
        );
        expect(c.kind).toBe("refuse");
    });

    it("only declared-unwalked surfaces named: nothing to walk, the receipt says so", () => {
        const c = requestedSurfaceCoverage(
            ["design-system"],
            [PLAIN],
            DPR1,
            new Set(["design-system"])
        );
        expect(c).toEqual({ kind: "walk", skipped: [], warning: null });
    });

    it("decides nothing without --surface=: an empty SCOPED diff keeps its receipt (ADR 0131)", () => {
        expect(requestedSurfaceCoverage(null, [PLAIN], DPR1)).toEqual({
            kind: "walk",
            skipped: [],
            warning: null,
        });
    });

    it("a full intersection walks without a warning", () => {
        const c = requestedSurfaceCoverage(
            ["design-system"],
            [PLAIN],
            VIEWPORTS
        );
        expect(c).toEqual({ kind: "walk", skipped: [], warning: null });
    });
});

// The real process, once: the refusal comes before the bootstrap. The
// deployment URL points at a closed port, so a run that got past argument
// resolution exits DEPLOYMENT_DOWN_EXIT at its first bootstrap step instead
// of walking — the exit code tells the two apart without ever starting a
// browser.
function checkUi(...args: string[]) {
    return spawnSync(
        "bun",
        ["scripts/ui-gate/index.ts", "--base=HEAD", ...args],
        {
            cwd: REPO_ROOT,
            encoding: "utf8",
            timeout: 60_000,
            env: { ...process.env, VITE_CONVEX_URL: "http://127.0.0.1:1" },
        }
    );
}

describe("check:ui — the empty intersection refuses before any bootstrap (issue #11849)", () => {
    it("exits 2 naming design-system's viewports; the deployment is never probed", () => {
        const r = checkUi("--surface=design-system", "--viewport=1440x900x1");
        const out = `${r.stdout}${r.stderr}`;
        expect(r.status).toBe(2);
        expect(out).toContain(
            `design-system is walked at ${viewportIdsFor(PLAIN).join(", ")}`
        );
        expect(out).not.toContain("did not answer");
        expect(out).not.toContain("check:ui passed");
    });

    it("a partial intersection warns, then goes on to the bootstrap", () => {
        const r = checkUi(
            `--surface=design-system,${CARDS.id}`,
            "--viewport=1440x900x1"
        );
        const out = `${r.stdout}${r.stderr}`;
        expect(out).toContain("skipped: design-system is walked at");
        expect(r.status).toBe(DEPLOYMENT_DOWN_EXIT);
    });
});
