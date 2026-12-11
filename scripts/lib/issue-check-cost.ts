// Estimate the load an issue's checks will bring, BEFORE any diff exists
// (ADR 0156 Amendment X, issue #12059). The dispatcher weighs it before
// claiming; the admission is a sibling ticket.
//
// The estimate reads what the issue declares — its `## Target files` — and
// classifies each path with the SAME classifier `check:lane` runs on a real
// diff (`classifyPath`), never a second copy. Without readable Target files
// the `area:*` label is the fallback hypothesis.

import { classifyPath } from "../check-lane";
import { matchesBotGlob } from "./bot-globs";
import { owedByPath } from "./ui-owed-by-path";

/** 1 = light (docs, cards), 2 = engine, 3 = heavy (Chrome + Vite, Bot, full). */
export type CheckWeight = 1 | 2 | 3;

export interface IssueCheckCost {
    weight: CheckWeight;
    /** The deciding glob or label, for the dispatcher log. */
    why: string;
}

export interface IssueCheckCostInput {
    labels: readonly string[];
    /** Declared Target files globs, or `null` / `[]` when unreadable. */
    targetFiles: readonly string[] | null;
}

const HEAVY_AREA_LABELS: ReadonlySet<string> = new Set([
    "area:ui-ux",
    "area:game-bot",
    "area:limited-bot",
]);

/** The weight one Target-files glob brings, with the reason. */
export function pathCheckCost(path: string): IssueCheckCost {
    // `queue:plan` hands over NORMALISED paths: a trailing `/**` or `/` is
    // already stripped, so a bare directory stands for its whole subtree.
    if (matchesBotGlob(path) || matchesBotGlob(`${path}/**`)) {
        return { weight: 3, why: `${path} (Bot glob)` };
    }
    const cls = classifyPath(path);
    switch (cls) {
        case "docs":
        case "cards":
            return { weight: 1, why: `${path} (${cls})` };
        case "engine":
        case "data":
            return { weight: 2, why: `${path} (${cls})` };
        case "full":
            return { weight: 3, why: `${path} (full)` };
        case "skin": {
            // A wildcard names files we cannot read: it may reach layout.
            const base = path.slice(path.lastIndexOf("/") + 1);
            if (/[*?{]/.test(path) || !base.includes(".")) {
                return {
                    weight: 3,
                    why: `${path} (skin glob or directory, may reach layout)`,
                };
            }
            const owed = owedByPath(path);
            return owed === null
                ? { weight: 2, why: `${path} (skin, no layout)` }
                : { weight: 3, why: `${path} (skin: ${owed} owes check:ui)` };
        }
    }
}

/** The weight an `area:*` label alone implies. */
export function labelCheckCost(labels: readonly string[]): IssueCheckCost {
    const areas = labels.filter((l) => l.startsWith("area:"));
    const heavy = areas.find((l) => HEAVY_AREA_LABELS.has(l));
    if (heavy !== undefined) return { weight: 3, why: heavy };
    const other = areas.find((l) => l !== "area:docs");
    if (other !== undefined) return { weight: 2, why: other };
    if (areas.length > 0) return { weight: 1, why: areas[0] };
    return { weight: 2, why: "no area label" };
}

/** The heaviest declared file wins; no readable files → the area label. */
export function issueCheckCost(issue: IssueCheckCostInput): IssueCheckCost {
    const files = issue.targetFiles ?? [];
    if (files.length === 0) return labelCheckCost(issue.labels);
    let best: IssueCheckCost | null = null;
    for (const file of files) {
        const cost = pathCheckCost(file);
        if (best === null || cost.weight > best.weight) best = cost;
        if (best.weight === 3) break;
    }
    return best as IssueCheckCost;
}
