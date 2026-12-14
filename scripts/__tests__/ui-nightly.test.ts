import {
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
    parseMarker,
    type OpenHealthIssue,
    type RunContext,
} from "../lib/health-issues";
import { encodePng, type RgbaImage } from "../lib/png";
import {
    compareShotDirs,
    planUiNightly,
    renderReportHtml,
    surfaceFamily,
    UI_SURFACE_FAMILIES,
    UI_WALK_STEP,
    uiWalkFailures,
    writeVisualReport,
    type WalkReport,
} from "../lib/ui-nightly";
import { SURFACE_IDS } from "../ui-gate/surfaces";

// The nightly UI walk (ADR 0191 §6, issue #12435): a Floor above zero opens
// one issue per surface family through Scheduled Health's filer, and the
// report shows what changed on screen since the previous night.

const dirs: string[] = [];
afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tmp(): string {
    const d = mkdtempSync(join(tmpdir(), "ui-nightly-"));
    dirs.push(d);
    return d;
}

function ctx(sha: string, at: string): RunContext {
    return { sha, at, repo: "owner/repo", lastGreen: null };
}

/** A night where every cell passed except `failing` (surface, viewport). */
function night(
    failing: readonly [string, string][],
    extra: Partial<WalkReport> = {}
): WalkReport {
    const cells: [string, string][] = [
        ["game-board", "390x844"],
        ["game-board", "1440x900"],
        ["game-combat", "390x844"],
        ["lobby", "390x844"],
    ];
    const bad = new Set(failing.map(([s, v]) => `${s}@${v}`));
    return {
        rows: cells.map(([surface, viewport]) =>
            bad.has(`${surface}@${viewport}`)
                ? {
                      surface,
                      viewport,
                      verdict: "FAIL" as const,
                      detail: "broken floor: occluded 3",
                  }
                : {
                      surface,
                      viewport,
                      verdict: "PASS" as const,
                      detail: "every floor at zero",
                  }
        ),
        assertFailures: [],
        ...extra,
    };
}

describe("surface families", () => {
    it("places every walked surface in a declared family", () => {
        for (const id of SURFACE_IDS)
            expect(UI_SURFACE_FAMILIES).toContain(surfaceFamily(id));
    });

    it("groups by the longest declared prefix", () => {
        expect(surfaceFamily("deck-builder-import")).toBe("deck-builder");
        expect(surfaceFamily("deck-detail-delete-confirm")).toBe("deck-detail");
        expect(surfaceFamily("match-setup-join-by-code")).toBe("match-setup");
        expect(surfaceFamily("game-stack-targets")).toBe("game");
        expect(surfaceFamily("lobby")).toBe("lobby");
    });
});

describe("uiWalkFailures", () => {
    it("names a broken cell under its family and the walk as judged", () => {
        const f = uiWalkFailures(night([["game-combat", "390x844"]]));
        expect(f.tests).toEqual([
            expect.objectContaining({
                step: UI_WALK_STEP,
                group: "game",
                name: "game-combat @ 390x844",
            }),
        ]);
        expect(f.tests[0].excerpt).toContain("occluded 3");
        expect(f.judged).toEqual([UI_WALK_STEP]);
        // `lobby` walked green; `game` did not.
        expect(f.passedFiles).toEqual(["lobby"]);
    });

    it("counts a failed Named Assertion and an unwalked surface, never an INFRA cell", () => {
        const f = uiWalkFailures({
            rows: [
                {
                    surface: "lobby",
                    viewport: null,
                    verdict: "UNWALKED",
                    detail: "no deck shelf",
                },
                {
                    surface: "settings",
                    viewport: "390x844",
                    verdict: "INFRA",
                    detail: "navigation timeout, load 9",
                },
                {
                    surface: "game-board",
                    viewport: "390x844",
                    verdict: "PASS",
                    detail: "every floor at zero",
                },
            ],
            assertFailures: [
                {
                    surface: "game-board",
                    viewport: "390x844",
                    label: "pass priority",
                    detail: "not visible",
                },
            ],
        });
        expect(f.tests.map((t) => t.name).sort()).toEqual([
            "game-board @ 390x844: assert pass priority",
            "lobby @ every viewport",
        ]);
        // An INFRA cell is unproven: its family is neither red nor green.
        expect(f.passedFiles).toEqual([]);
    });
});

describe("planUiNightly — one issue per family, found again the next night", () => {
    it("opens one issue for a planted Floor violation, then comments on it", () => {
        const first = planUiNightly({
            ctx: ctx("a".repeat(40), "2026-12-14T02:00:00Z"),
            report: night([
                ["game-board", "390x844"],
                ["game-combat", "390x844"],
            ]),
            open: [],
        });
        expect(first.actions.map((a) => a.kind)).toEqual(["create"]);
        const created = first.actions[0];
        if (created.kind !== "create") throw new Error("unreachable");
        expect(created.title).toMatch(/^UI walk red: game/);
        expect(created.labels).toContain("area:ui-ux");
        expect(created.body).toContain("nightly UI walk");

        const marker = parseMarker(created.body);
        expect(marker?.step).toBe(UI_WALK_STEP);
        const open: OpenHealthIssue[] = [
            { number: 41, createdAt: "2026-12-14T02:10:00Z", marker: marker! },
        ];
        const second = planUiNightly({
            ctx: ctx("b".repeat(40), "2026-12-15T02:00:00Z"),
            report: night([["game-board", "390x844"]]),
            open,
        });
        expect(second.actions).toEqual([
            expect.objectContaining({ kind: "comment", issue: 41 }),
        ]);

        const third = planUiNightly({
            ctx: ctx("c".repeat(40), "2026-12-16T02:00:00Z"),
            report: night([]),
            open,
        });
        expect(third.actions).toEqual([
            expect.objectContaining({ kind: "close", issue: 41 }),
        ]);
    });

    it("leaves Scheduled Health's own issues alone", () => {
        const plan = planUiNightly({
            ctx: ctx("d".repeat(40), "2026-12-14T02:00:00Z"),
            report: night([]),
            open: [
                {
                    number: 7,
                    createdAt: "2026-12-13T00:00:00Z",
                    marker: {
                        fingerprint: "f",
                        step: "test:app",
                        group: "lobby",
                        tests: ["lobby"],
                        lastSha: "e".repeat(40),
                    },
                },
            ],
        });
        expect(plan.actions).toEqual([]);
    });
});

function solid(w: number, h: number, rgb: [number, number, number]): RgbaImage {
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < data.length; i += 4) {
        data[i] = rgb[0];
        data[i + 1] = rgb[1];
        data[i + 2] = rgb[2];
        data[i + 3] = 255;
    }
    return { width: w, height: h, data };
}

function paint(
    img: RgbaImage,
    x0: number,
    y0: number,
    size: number
): RgbaImage {
    const data = img.data.slice();
    for (let y = y0; y < y0 + size; y++)
        for (let x = x0; x < x0 + size; x++) {
            const i = (y * img.width + x) * 4;
            data[i] = 255;
            data[i + 1] = 0;
            data[i + 2] = 0;
        }
    return { ...img, data };
}

function shoot(dir: string, file: string, img: RgbaImage): void {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, file), encodePng(img));
}

describe("the visual diff against the previous night", () => {
    it("shows a diff for a changed surface and none for an unchanged one", () => {
        const root = tmp();
        const prev = join(root, "prev");
        const cur = join(root, "cur");
        const base = solid(100, 80, [240, 240, 240]);
        shoot(prev, "lobby__390x844.png", base);
        shoot(cur, "lobby__390x844.png", base);
        shoot(prev, "game-board__390x844.png", base);
        shoot(cur, "game-board__390x844.png", paint(base, 10, 10, 20));
        // Anti-aliasing noise below the tolerance is no change.
        const noisy = base.data.slice();
        noisy[0] = 236;
        shoot(prev, "settings__390x844.png", base);
        shoot(cur, "settings__390x844.png", { ...base, data: noisy });
        shoot(cur, "match-setup__390x844.png", base);

        const compares = compareShotDirs(prev, cur);
        const by = new Map(compares.map((c) => [c.surface, c]));
        expect(by.get("game-board")?.status).toBe("changed");
        expect(by.get("game-board")?.changedRatio).toBeCloseTo(400 / 8000);
        expect(by.get("lobby")?.status).toBe("unchanged");
        expect(by.get("settings")?.status).toBe("unchanged");
        expect(by.get("match-setup")?.status).toBe("new");

        const out = join(root, "report");
        writeVisualReport(out, compares, {
            sha: "a".repeat(40),
            previousSha: "b".repeat(40),
        });
        const html = readFileSync(join(out, "index.html"), "utf8");
        expect(html).toContain("changed/game-board__390x844.diff.png");
        expect(html).toContain("changed/game-board__390x844.prev.png");
        expect(html).not.toContain("lobby__390x844.diff.png");
        expect(html).not.toContain("settings__390x844.diff.png");
        // The diff image itself is written, red where the screen moved.
        readFileSync(join(out, "changed", "game-board__390x844.diff.png"));
    });

    it("says so when there is no previous night", () => {
        const root = tmp();
        shoot(join(root, "cur"), "lobby__390x844.png", solid(4, 4, [0, 0, 0]));
        const compares = compareShotDirs(null, join(root, "cur"));
        expect(compares.map((c) => c.status)).toEqual(["new"]);
        const html = renderReportHtml(compares, {
            sha: "a".repeat(40),
            previousSha: null,
        });
        expect(html).toContain("no previous night");
    });
});
