#!/usr/bin/env bun
// `bun run queue:lint` — is an issue well-formed enough to be worked?
//
// Two callers at opposite ends of the queue's life: the intake skills before
// publishing (quality enforced at WRITE time, while the author is still in
// context) and the planner before admitting (a pre-existing defect cannot
// poison a batch).
//
// Usage:
//   bun run queue:lint 2188 2190       # specific issues
//   bun run queue:lint --all           # the whole ready-for-agent queue
//   bun run queue:lint --all --json    # machine-readable
//
// Exits 1 when any BLOCKING finding is present, 0 otherwise — so an intake
// skill can gate on it without parsing anything.

import { gh, ghTokenScopes, issueBlockedBy } from "./lib/gh";
import {
    lintIssue,
    isBlocking,
    type Finding,
    type LintableIssue,
} from "./lib/queue-lint";
import { loadCardIndexNames } from "./lib/card-link";
import { fetchBoardPriority } from "./lib/board-priority";
import { effectivePriority } from "./lib/queue-plan";
import type { BandContext } from "./lib/queue-lint";

const argv = process.argv.slice(2);
const asJson = argv.includes("--json");
const all = argv.includes("--all");
const explicit = argv.filter((a) => /^\d+$/.test(a)).map(Number);

if (!all && explicit.length === 0) {
    console.error("usage: bun run queue:lint <issue…> | --all [--json]");
    process.exit(2);
}

const numbers = all
    ? (
          JSON.parse(
              gh([
                  "issue",
                  "list",
                  "--label",
                  "ready-for-agent",
                  "--state",
                  "open",
                  "--json",
                  "number",
                  // The whole queue, never its first page (issue #13719: at
                  // 100 the `--all` run read 100 of 191 and missed 13 issues
                  // with no radius).
                  "--limit",
                  "1000",
              ])
          ) as { number: number }[]
      ).map((i) => i.number)
    : explicit;

const PROJECT_OWNER = process.env.TOLARIA_PROJECT_OWNER ?? "fil-donadoni";
const PROJECT_NUMBER = process.env.TOLARIA_PROJECT_NUMBER ?? "2";
const PROJECT_REPO = process.env.TOLARIA_PROJECT_REPO ?? "fil-donadoni/tolaria";

// The board is read once for the whole run (issue #6709). A degraded read
// skips `blocker-band` with one warning: the rule is advisory, and the other
// rules do not need the board.
let board: ReturnType<typeof fetchBoardPriority> | null = null;
try {
    board = fetchBoardPriority({
        owner: PROJECT_OWNER,
        projectNumber: PROJECT_NUMBER,
        repo: PROJECT_REPO,
        onError: (message) => {
            throw new Error(message.split("\n")[0]);
        },
    });
} catch (err) {
    console.error(
        `queue:lint: board unreadable, blocker-band skipped (${(err as Error).message})`
    );
}

interface IssueEdges {
    state: string;
    parent: { number: number; state: string } | null;
}

const readEdges = (n: number): IssueEdges =>
    JSON.parse(gh(["issue", "view", String(n), "--json", "state,parent"]));

const bandedParent = (parent: IssueEdges["parent"]) =>
    parent
        ? {
              number: parent.number,
              state:
                  parent.state === "CLOSED"
                      ? ("CLOSED" as const)
                      : ("OPEN" as const),
          }
        : null;

function bandContext(
    n: number,
    parent: IssueEdges["parent"],
    blockedBy: number[]
): BandContext | undefined {
    if (board === null) return undefined;
    const bandOf = (num: number, p: IssueEdges["parent"]) =>
        effectivePriority({ number: num, parent: bandedParent(p) }, board!);
    return {
        band: bandOf(n, parent),
        blockers: blockedBy.map((b) => {
            const edges = readEdges(b);
            return {
                number: b,
                open: edges.state === "OPEN",
                band: bandOf(b, edges.parent),
            };
        }),
    };
}

const results: { issue: LintableIssue; findings: Finding[] }[] = [];
const cardNames = loadCardIndexNames();

for (const n of numbers) {
    const raw = JSON.parse(
        gh([
            "issue",
            "view",
            String(n),
            "--json",
            "number,title,labels,parent,body",
        ])
    ) as {
        number: number;
        title: string;
        labels: { name: string }[];
        parent: { number: number; state: string } | null;
        body: string;
    };
    const issue: LintableIssue = {
        number: raw.number,
        title: raw.title,
        labels: raw.labels.map((l) => l.name),
        parentNumber: raw.parent?.number ?? null,
        // The native dependency graph — a second round-trip per issue, and the
        // only way to see it: `gh issue view --json` carries no such field
        // (issue #3794). Intake is where this is worth paying for, because the
        // author who can fix a missing edge in one command is still in context.
        blockedByNative: issueBlockedBy(n),
        body: raw.body ?? "",
    };
    results.push({
        issue,
        findings: lintIssue(issue, {
            cardNames,
            readTokenScopes: ghTokenScopes,
            bands: bandContext(n, raw.parent, issue.blockedByNative ?? []),
        }),
    });
}

if (asJson) {
    process.stdout.write(
        JSON.stringify(
            results.map((r) => ({
                number: r.issue.number,
                findings: r.findings,
            })),
            null,
            2
        ) + "\n"
    );
} else {
    let blocking = 0;
    let advisory = 0;
    for (const { issue, findings } of results) {
        if (findings.length === 0) continue;
        console.log(`\n#${issue.number} ${issue.title.slice(0, 70)}`);
        for (const f of findings) {
            const tag = f.severity === "blocking" ? "BLOCKING" : "advisory";
            if (f.severity === "blocking") blocking++;
            else advisory++;
            console.log(`  [${tag}] ${f.rule}: ${f.message}`);
            console.log(`      fix: ${f.fix}`);
        }
    }
    const clean = results.filter((r) => r.findings.length === 0).length;
    console.log(
        `\n${results.length} issue(s): ${clean} clean, ${blocking} blocking finding(s), ${advisory} advisory`
    );
}

process.exit(results.some((r) => isBlocking(r.findings)) ? 1 : 0);
