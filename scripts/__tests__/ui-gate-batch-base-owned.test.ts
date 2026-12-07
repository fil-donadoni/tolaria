import { describe, it, expect } from "vitest";
import type { Readings } from "../ui-gate/floors.ts";
import {
    evaluateRun,
    verdictBlockLines,
    zeroReadings,
    type SurfaceWalk,
} from "../ui-gate/receipt.ts";
import {
    cellProbesOf,
    redSurfacesOf,
    viewportArgv,
} from "../ui-gate/batch-run.ts";
import {
    attributeBatch,
    chargedCells,
    settleAmbiguous,
    settleBaseOwned,
    type PrefixProbe,
} from "../ui-gate/batch-receipt.ts";
import {
    extractVerdictBlock,
    LANE_VOCABULARY,
} from "../ui-gate/verify-receipt.ts";

/**
 * Issue #11848 — a red Surface is charged to a PR only after the base alone
 * has been asked: a surface the base already reads red belongs to no head.
 * Every block is rendered by the real `evaluateRun` / `verdictBlockLines`.
 */

const SURFACES = ["game-board", "game-combat"];

function measured(
    surface: string,
    stranded = 0,
    only?: (viewport: string) => boolean
): SurfaceWalk {
    const viewports = LANE_VOCABULARY.viewportsOf!(surface);
    const labels = LANE_VOCABULARY.assertsBySurface[surface] ?? [];
    return {
        surface,
        status: "measured",
        measurements: viewports.map((viewport) => ({
            viewport,
            readings: (stranded > 0 && (only?.(viewport) ?? true)
                ? { ...zeroReadings(), cardsStranded: stranded }
                : zeroReadings()) as Readings,
            asserts: labels.map((label) => ({ label, ok: true, detail: "" })),
        })),
    };
}

function output(walks: readonly SurfaceWalk[]): string {
    const ev = evaluateRun({
        knownSurfaceIds: SURFACES,
        walks,
        definedSurfaceIds: LANE_VOCABULARY.surfaceIds,
        viewportIds: LANE_VOCABULARY.viewportIds,
        viewportsOf: LANE_VOCABULARY.viewportsOf,
        unwalked: [],
        assertsBySurface: LANE_VOCABULARY.assertsBySurface,
    });
    return verdictBlockLines(ev).join("\n");
}

function attribute(
    walks: readonly SurfaceWalk[],
    scopes: ReadonlyMap<number, readonly string[]>
) {
    const { block } = extractVerdictBlock(output(walks), LANE_VOCABULARY);
    return attributeBatch(SURFACES, block!.rows, block!.assertRows, scopes);
}

/** The base-alone walk of the charged cells, read like the batch reads it. */
function baseProbes(
    a: ReturnType<typeof attribute>,
    walks: readonly SurfaceWalk[]
): Map<string, PrefixProbe> {
    return cellProbesOf(output(walks), chargedCells(a));
}

describe("settleBaseOwned (issue #11848)", () => {
    const scopes = new Map<number, readonly string[]>([[50, SURFACES]]);

    it("a single-owner FAIL the base alone reads the same is base-owned, not charged", () => {
        const walks = [measured("game-board", 2), measured("game-combat")];
        const a = attribute(walks, scopes);
        expect(a.red.has(50)).toBe(true);
        const settled = settleBaseOwned(a, baseProbes(a, walks));
        expect(settled.attribution.red.size).toBe(0);
        expect(settled.baseOwned.map((b) => [b.surface, b.owners])).toEqual([
            ["game-board", [50]],
        ]);
        // The PR passes nothing on that surface: unproven, never clean.
        expect(settled.attribution.clean).toEqual([]);
    });

    it("a single-owner FAIL that PASSes on the base alone stays charged", () => {
        const a = attribute(
            [measured("game-board", 2), measured("game-combat")],
            scopes
        );
        const settled = settleBaseOwned(
            a,
            baseProbes(a, [measured("game-board"), measured("game-combat")])
        );
        expect(settled.attribution.red.has(50)).toBe(true);
        expect(settled.baseOwned).toEqual([]);
    });

    it("a base failing with DIFFERENT readings does not absolve the PR", () => {
        const a = attribute(
            [measured("game-board", 5), measured("game-combat")],
            scopes
        );
        const settled = settleBaseOwned(
            a,
            baseProbes(a, [measured("game-board", 2), measured("game-combat")])
        );
        expect(settled.attribution.red.has(50)).toBe(true);
        expect(settled.baseOwned).toEqual([]);
    });

    it("a base walk that measured nothing never lifts a charge and never adds one", () => {
        const a = attribute(
            [measured("game-board", 2), measured("game-combat")],
            scopes
        );
        for (const probes of [
            new Map<string, PrefixProbe>(),
            new Map<string, PrefixProbe>([
                ["game-board", { verdict: "unsettled" }],
            ]),
        ]) {
            const settled = settleBaseOwned(a, probes);
            expect(settled.attribution.red).toEqual(a.red);
            expect(settled.baseOwned).toEqual([]);
        }
    });

    it("an ambiguous surface red on every solo walk AND on the base is charged to no candidate", () => {
        const two = new Map<number, readonly string[]>([
            [60, ["game-board"]],
            [61, ["game-board"]],
        ]);
        const walks = [measured("game-board", 2), measured("game-combat")];
        const a = attribute(walks, two);
        expect(a.ambiguous.map((x) => x.surface)).toEqual(["game-board"]);
        const solo = new Map([
            [60, redSurfacesOf(output(walks))],
            [61, redSurfacesOf(output(walks))],
        ]);
        const charged = settleAmbiguous(a, solo);
        expect([...charged.red.keys()].sort()).toEqual([60, 61]);
        const settled = settleBaseOwned(charged, baseProbes(charged, walks));
        expect(settled.attribution.red.size).toBe(0);
        expect(settled.baseOwned[0].owners).toEqual([60, 61]);
    });

    it("only the base-owned surface is lifted; a PR's other red stays", () => {
        const both = new Map<number, readonly string[]>([[70, SURFACES]]);
        const batch = [measured("game-board", 2), measured("game-combat", 3)];
        const a = attribute(batch, both);
        const settled = settleBaseOwned(
            a,
            baseProbes(a, [measured("game-board", 2), measured("game-combat")])
        );
        expect(settled.baseOwned.map((b) => b.surface)).toEqual(["game-board"]);
        const lines = settled.attribution.red.get(70)!;
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.every((l) => l.includes("game-combat"))).toBe(true);
    });
});

describe("an unmeasured batch red re-walks every viewport (issue #11966)", () => {
    const two = new Map<number, readonly string[]>([
        [80, ["game-board"]],
        [81, ["game-board"]],
    ]);
    const unreachable: SurfaceWalk = {
        surface: "game-board",
        status: "unreachable",
        reason: "an active game the lane did not create is in progress",
    };

    it("an ambiguous surface the batch could not reach is charged at every viewport, not at none", () => {
        const a = attribute([unreachable, measured("game-combat")], two);
        expect(a.ambiguous.map((x) => x.surface)).toEqual(["game-board"]);
        const solo = new Map<number, string[]>([
            [80, redSurfacesOf(output([measured("game-board", 2)]))],
            [81, []],
        ]);
        const charged = settleAmbiguous(a, solo);
        expect([...charged.red.keys()]).toEqual([80]);
        expect(chargedCells(charged)).toEqual([
            { surface: "game-board", viewports: null },
        ]);
        // The base-alone walk then reads the surface at every viewport.
        const probes = baseProbes(charged, [
            measured("game-board", 2),
            measured("game-combat"),
        ]);
        expect(probes.get("game-board")?.verdict).toBe("fail");
    });

    it("the walk argv never carries a bare --viewport=", () => {
        for (const cells of [
            [],
            [[]],
            [[], []],
            [null],
            [[], null],
            [["1440x900x2"], null],
        ] as (string[] | null)[][])
            expect(viewportArgv(cells)).toEqual([]);
        expect(
            viewportArgv([["1440x900x2"], [], ["390x844x3", "1440x900x2"]])
        ).toEqual(["--viewport=1440x900x2,390x844x3"]);
    });
});
