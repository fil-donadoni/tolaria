#!/usr/bin/env bun
// `bun run issues:count [area|model|type|status|<label>]` — open-issue counts
// by label family (issue #13707, the owner's `/count-issues`). No argument:
// every family. A family: its rows. A label (`bug`, `game-bot`, `opus`): one
// number. Read-only: one paginated REST listing, pull requests left out.

import { gh } from "./lib/gh";
import {
    ISSUE_FAMILIES,
    countFamily,
    countLabel,
    parseQuery,
    renderFamilies,
} from "./lib/issue-counts";

function openIssueLabels(): string[][] {
    const out = gh([
        "api",
        "--paginate",
        "repos/{owner}/{repo}/issues?state=open&per_page=100",
        "--jq",
        ".[] | select(.pull_request | not) | [.labels[].name] | @json",
    ]);
    return out
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as string[]);
}

const arg = process.argv.slice(2).join(" ");
const issues = openIssueLabels();
const query = parseQuery(arg, issues);

if (query === null) {
    console.error(
        `issues:count: "${arg}" is neither a family (${ISSUE_FAMILIES.join(", ")}) nor a label any open issue wears`
    );
    process.exit(2);
} else if (query.kind === "label") {
    console.log(`${query.label}: ${countLabel(query.label, issues)} open`);
} else {
    const families =
        query.kind === "all" ? [...ISSUE_FAMILIES] : [query.family];
    console.log(
        renderFamilies(
            families.map((f) => countFamily(f, issues)),
            issues.length
        )
    );
}
