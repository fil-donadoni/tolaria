#!/usr/bin/env bun
// `bun run issue:conform <N…> | --open [--dry-run]` — bring issues to the
// conventions (issue #13719). The decisions are in lib/issue-conform.ts; this
// file reads GitHub, resolves card links and writes what the plan says:
//
//   - the rewritten body (a readable `## Target files`, Scryfall card links);
//   - the label moves (a queued issue with no radius → `needs-triage`; an
//     unstamped one → `needs-triage`);
//   - ONE comment, marked, kept in step: created when something is owed,
//     edited when what is owed changes, deleted once nothing is.
//
// Run by `.github/workflows/issue-conform.yml` on every issue `opened`,
// `edited` and `labeled`, with the job token; its writes start no workflow,
// so the run never re-triggers itself. `--open` sweeps every open issue (the
// one-off backlog pass, or by hand). `--dry-run` prints the plans, writes
// nothing. Idempotent: a second run over the same state writes nothing.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
    fetchScryfallCard,
    formatCardLink,
    loadCardIndexNames,
    loadCardLinkSources,
    resolveCard,
} from "./lib/card-link";
import { gh } from "./lib/gh";
import {
    CONFORM_MARKER,
    conformIssue,
    readableTargetFiles,
    renderComment,
    type ConformPlan,
} from "./lib/issue-conform";
import { unlinkedCardNames } from "./lib/queue-lint";

type RestIssue = {
    number: number;
    body: string | null;
    state: string;
    labels: { name: string }[];
    pull_request?: unknown;
};
type RestComment = { id: number; body: string };

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const open = argv.includes("--open");
const explicit = argv.filter((a) => /^\d+$/.test(a)).map(Number);
if (!open && explicit.length === 0) {
    console.error("usage: bun run issue:conform <issue…> | --open [--dry-run]");
    process.exit(2);
}

const cardNames = loadCardIndexNames();
const sources = loadCardLinkSources();
const linkCache = new Map<string, string | null>();

async function linkFor(name: string): Promise<string | null> {
    if (!linkCache.has(name)) {
        let link: string | null = null;
        // Scryfall asks for 50–100 ms between requests; the cache makes this
        // once per name per run.
        await new Promise((r) => setTimeout(r, 100));
        try {
            const card = await resolveCard(name, sources, fetchScryfallCard);
            link = card === null ? null : formatCardLink(card);
        } catch (err) {
            // Unreachable Scryfall is not "unknown card": the name stays bare
            // this run and the next event retries.
            console.error(`issue:conform: ${name}: ${(err as Error).message}`);
        }
        linkCache.set(name, link);
    }
    return linkCache.get(name)!;
}

function readIssue(n: number): RestIssue {
    return JSON.parse(gh(["api", `repos/{owner}/{repo}/issues/${n}`]));
}

function openIssues(): RestIssue[] {
    const out = gh([
        "api",
        "--paginate",
        "repos/{owner}/{repo}/issues?state=open&per_page=100",
        "--jq",
        ".[] | select(.pull_request | not) | @json",
    ]);
    return out
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as RestIssue);
}

function conformComment(n: number): RestComment | null {
    const out = gh([
        "api",
        "--paginate",
        `repos/{owner}/{repo}/issues/${n}/comments?per_page=100`,
        "--jq",
        `.[] | select(.body | contains("${CONFORM_MARKER}")) | {id, body} | @json`,
    ]);
    const first = out.split("\n").find((l) => l.trim() !== "");
    return first ? (JSON.parse(first) as RestComment) : null;
}

async function planFor(issue: RestIssue): Promise<ConformPlan> {
    const body = issue.body ?? "";
    // Names are read off the body as it will stand after the radius rewrite,
    // which never touches prose, so the set is the same either way.
    const names = unlinkedCardNames(
        readableTargetFiles(body) ?? body,
        cardNames
    );
    const links = new Map<string, string>();
    for (const name of names) {
        const link = await linkFor(name);
        if (link !== null) links.set(name, link);
    }
    return conformIssue(
        { number: issue.number, body, labels: issue.labels.map((l) => l.name) },
        { cardNames, cardLinks: links }
    );
}

function apply(n: number, plan: ConformPlan, readBody: string): string[] {
    const did: string[] = [];
    const scratch = mkdtempSync(join(tmpdir(), "issue-conform-"));
    try {
        // A body edited since it was read (a person typing, while Scryfall
        // answered) is left alone: that edit fires its own event and run.
        const current = plan.body === null ? null : (readIssue(n).body ?? "");
        if (plan.body !== null && current !== readBody) {
            did.push("body changed since read: left for the next run");
        } else if (plan.body !== null) {
            const file = join(scratch, "body.md");
            writeFileSync(file, plan.body);
            if (!dryRun) gh(["issue", "edit", String(n), "--body-file", file]);
            did.push("body rewritten");
        }
        if (plan.addLabels.length + plan.removeLabels.length > 0) {
            if (!dryRun)
                gh([
                    "issue",
                    "edit",
                    String(n),
                    ...plan.addLabels.flatMap((l) => ["--add-label", l]),
                    ...plan.removeLabels.flatMap((l) => ["--remove-label", l]),
                ]);
            did.push(
                [
                    ...plan.addLabels.map((l) => `+${l}`),
                    ...plan.removeLabels.map((l) => `-${l}`),
                ].join(" ")
            );
        }
        const text = renderComment(plan);
        const standing = conformComment(n);
        if (text === null && standing !== null) {
            if (!dryRun)
                gh([
                    "api",
                    "-X",
                    "DELETE",
                    `repos/{owner}/{repo}/issues/comments/${standing.id}`,
                ]);
            did.push("comment removed: nothing owed");
        } else if (text !== null && standing?.body.trim() !== text.trim()) {
            const file = join(scratch, "comment.json");
            writeFileSync(file, JSON.stringify({ body: text }));
            if (!dryRun)
                gh(
                    standing === null
                        ? [
                              "api",
                              "-X",
                              "POST",
                              `repos/{owner}/{repo}/issues/${n}/comments`,
                              "--input",
                              file,
                          ]
                        : [
                              "api",
                              "-X",
                              "PATCH",
                              `repos/{owner}/{repo}/issues/comments/${standing.id}`,
                              "--input",
                              file,
                          ]
                );
            did.push(standing === null ? "comment posted" : "comment updated");
        }
    } finally {
        rmSync(scratch, { recursive: true, force: true });
    }
    return did;
}

const issues = open ? openIssues() : explicit.map(readIssue);
let touched = 0;
let failed = 0;
for (const issue of issues) {
    if (issue.pull_request !== undefined || issue.state !== "open") continue;
    let plan: ConformPlan;
    let did: string[];
    try {
        plan = await planFor(issue);
        did = apply(issue.number, plan, issue.body ?? "");
    } catch (err) {
        // One issue's failure (a body past GitHub's size cap, a transient API
        // error) never stops a sweep: the next event on it retries.
        failed++;
        console.error(`#${issue.number}: failed — ${(err as Error).message}`);
        continue;
    }
    if (did.length === 0) continue;
    touched++;
    console.log(
        `#${issue.number}: ${did.join("; ")}${plan.owed.length > 0 ? ` — owed: ${plan.owed.length}` : ""}`
    );
}
console.log(
    `issue:conform: ${touched} of ${issues.length} issue(s) ${dryRun ? "would change (dry run)" : "changed"}${failed > 0 ? `, ${failed} failed` : ""}`
);
if (failed > 0) process.exit(1);
