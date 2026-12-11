#!/usr/bin/env bun
// `bun run review:count [--limit N]` — counts the `review:` lines of merged
// PRs (issue #12430, ADR 0191 §5) and prints totals by level and by model, so
// the owner can read which diffs could skip a review.
//
//   review: <level> · <model> · blocking N · minor M
//
// A merged PR with no well-formed line counts as `uncounted` (docs-only PRs
// owe none, so this is an upper bound on the unreviewed code PRs).
import { spawnSync } from "node:child_process";
import { countReviewLines, type ReviewTotals } from "./lib/review-line";

export function formatTotals(t: ReviewTotals): string {
    const rows = (title: string, by: ReviewTotals["byLevel"]): string[] => [
        `${title}:`,
        ...Object.entries(by)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(
                ([k, r]) =>
                    `  ${k}: ${r.prs} PR(s), blocking ${r.blocking}, minor ${r.minor}`
            ),
    ];
    return [
        `review lines: ${t.counted} counted, ${t.uncounted} without a well-formed line`,
        ...rows("by level", t.byLevel),
        ...rows("by model", t.byModel),
    ].join("\n");
}

function main(): number {
    const i = process.argv.indexOf("--limit");
    const limit = i >= 0 ? Number(process.argv[i + 1]) : 500;
    if (!Number.isInteger(limit) || limit <= 0) {
        console.error("usage: bun run review:count [--limit N]");
        return 1;
    }
    const r = spawnSync(
        "gh",
        [
            "pr",
            "list",
            "--state",
            "merged",
            "--limit",
            String(limit),
            "--json",
            "body",
            "--jq",
            ".[].body | @json",
        ],
        { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }
    );
    if (r.status !== 0) {
        console.error(`review:count: gh failed — ${r.stderr.trim()}`);
        return 1;
    }
    const bodies = r.stdout
        .split("\n")
        .filter((l) => l !== "")
        .map((l) => JSON.parse(l) as string);
    console.log(formatTotals(countReviewLines(bodies)));
    return 0;
}

if (import.meta.main) process.exit(main());
