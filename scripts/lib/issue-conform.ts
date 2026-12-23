// Issue conformance — the pure half of `bun run issue:conform` (issue #13719).
//
// Every filing path — a skill, a script, the web UI, an MCP tool, a label
// added later — ends at the same issue, so the conventions are enforced there,
// once, by the workflow that runs this on every `opened` / `edited` /
// `labeled` event. The client-side guard (`deny-guard` § 8) stays as early
// feedback; this is the authority.
//
// What is mechanical is rewritten in place:
//   - a plain `Target files:` line → the `## Target files` section the
//     planner reads (docs/agents/triage-labels.md, issue #8937);
//   - a bare card name → its Scryfall link (docs/agents/
//     issue-tracker.md § Card names are Scryfall links), from the links the
//     caller resolved; a name with no resolved link stays bare.
// What needs a human is owed, in ONE comment the script keeps up to date:
//   - a `ready-for-agent` issue with no readable radius leaves the queue for
//     `needs-triage` (an unknown radius runs solo and can hold every slot
//     below P0 — issue #13719); a claimed one keeps its labels;
//   - a missing `area:*` or type label (triage-labels.md § Every new issue is
//     stamped) sends an issue nobody has triaged yet to `needs-triage`.

import { fencedLines, isKeySection, machineLines } from "./declared-section";
import {
    declaresTargetFiles,
    isEpithetTail,
    unlinkedCardNames,
} from "./queue-lint";

export const CONFORM_MARKER = "<!-- issue-conform -->";

const TYPE_LABELS = ["bug", "enhancement", "prd", "user-report"];
/** Labels that already say where the issue stands: triage is not added. */
const STATUS_LABELS = [
    "needs-triage",
    "needs-info",
    "needs-design",
    "ready-for-agent",
    "in-progress",
    "ready-for-human",
    "wontfix",
];
const QUEUE_LABEL = "ready-for-agent";
const CLAIM_LABELS = ["in-progress", "pr-open"];
const TRIAGE_LABEL = "needs-triage";
/** Scheduled Health's repairs: a P0 base-red fix the planner runs solo when
 *  its radius is unknown — never taken out of the queue. */
const HEALTH_LABEL = "health-red";

export type ConformIssue = { number: number; body: string; labels: string[] };

export type ConformContext = {
    /** Every card name to look for (`loadCardNames`), playable or not. */
    cardNames: readonly string[];
    /** Name → ready Markdown link, for the names the caller resolved. */
    cardLinks: ReadonlyMap<string, string>;
};

export type ConformPlan = {
    /** The rewritten body, or `null` when nothing changed. */
    body: string | null;
    fixed: string[];
    owed: string[];
    addLabels: string[];
    removeLabels: string[];
};

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Never rewritten: HTML comments (a marker carries JSON a script parses
 *  back), Markdown inline and reference links, autolinks and URLs, HTML tags,
 *  and code spans — except a single-backtick span holding exactly one card
 *  name. */
const PROTECTED =
    /<!--.*?-->|!?\[(?:\\.|[^\]\\])*\](?:\([^)]*\)|\[[^\]]*\])|<https?:[^>]*>|https?:\/\/\S+|<[a-zA-Z][^>]*>|``[^`]*``|`[^`\n]*`/g;

/** The bare card names `unlinkedCardNames` finds, each replaced by its link
 *  wherever it stands bare: outside fences, outside the `## Cards`
 *  and `## Unlocks` declarations, outside what a script owns (`machineLines`: HTML comments and
 *  marker-delimited blocks it regenerates — rewriting one starts a tug of war
 *  with its writer), outside links and URLs. One pass per line, longest name
 *  first, so a link just written is never scanned again. */
export function linkCardNames(
    body: string,
    cardNames: readonly string[],
    links: ReadonlyMap<string, string>
): string {
    const names = unlinkedCardNames(body, cardNames)
        .filter((n) => links.has(n))
        .sort((a, b) => b.length - a.length);
    if (names.length === 0) return body;
    const alt = new RegExp(
        `(?<![\\w'’-])(?:${names.map(escapeRegExp).join("|")})(?![\\w-])`,
        "g"
    );
    const link = (name: string, at: number, text: string) =>
        isEpithetTail(text.slice(0, at)) ? name : links.get(name)!;
    const lines = body.split("\n");
    const fenced = fencedLines(lines);
    const owned = machineLines(lines);
    let inKeys = false;
    return lines
        .map((line, i) => {
            if (fenced.has(i) || owned.has(i)) return line;
            if (/^#{1,6}\s+/.test(line.trim()))
                inKeys = isKeySection(line.trim());
            if (inKeys) return line;
            let out = "";
            let last = 0;
            for (const m of line.matchAll(PROTECTED)) {
                out += line.slice(last, m.index).replace(alt, link);
                const code = /^`([^`]*)`$/.exec(m[0]);
                out +=
                    code && links.has(code[1]!) ? links.get(code[1]!)! : m[0];
                last = m.index! + m[0].length;
            }
            return out + line.slice(last).replace(alt, link);
        })
        .join("\n");
}

/** The body with every card name the tree can resolve linked — what
 *  `gaps:sync` renders its issues through, so that this job finds nothing left
 *  to rewrite in them and the two never undo each other. */
export function offlineCardLinker(
    cardNames: readonly string[],
    linkOf: (name: string) => string | null
): (body: string) => string {
    return (body) => {
        const links = new Map<string, string>();
        for (const name of unlinkedCardNames(body, cardNames)) {
            const link = linkOf(name);
            if (link !== null) links.set(name, link);
        }
        return linkCardNames(body, cardNames, links);
    };
}

const PATH_TOKEN = /^`?([\w.*@[\]{}-]+\/[\w.*@/[\]{}-]*|[\w*@-]+\.\w+)`?$/;

/** A plain `Target files:` line (unread: only the heading and the bold label
 *  are) rewritten into the `## Target files` section — the paths on its own
 *  line become list items, the path lines under it stay as they are. `null`
 *  when there is no such line, or when the rewrite would still declare
 *  nothing (prose after the colon). */
export function readableTargetFiles(body: string): string | null {
    if (declaresTargetFiles(body)) return null;
    const lines = body.split("\n");
    const fenced = fencedLines(lines);
    const at = lines.findIndex(
        (l, i) => !fenced.has(i) && /^\s*target files\s*:/i.test(l)
    );
    if (at === -1) return null;
    const rest = lines[at]!.replace(/^\s*target files\s*:\s*/i, "").trim();
    const tokens = rest === "" ? [] : rest.split(/[,\s]+/).filter(Boolean);
    if (tokens.some((t) => !PATH_TOKEN.test(t))) return null;
    const items = tokens.map((t) => `- \`${PATH_TOKEN.exec(t)![1]}\``);
    // Inline paths followed at once by more text: a blank line closes the
    // section, so what follows is not read as target files.
    const after = lines[at + 1];
    const gap = items.length > 0 && after !== undefined && after.trim() !== "";
    const out = [
        ...lines.slice(0, at),
        "## Target files",
        "",
        ...items,
        ...(gap ? [""] : []),
        ...lines.slice(at + 1),
    ].join("\n");
    return declaresTargetFiles(out) ? out : null;
}

export function conformIssue(
    issue: ConformIssue,
    ctx: ConformContext
): ConformPlan {
    const fixed: string[] = [];
    const owed: string[] = [];
    let body = issue.body;

    const radius = readableTargetFiles(body);
    if (radius !== null) {
        body = radius;
        fixed.push(
            "rewrote the plain `Target files:` line into the `## Target files` section the planner reads"
        );
    }
    const linked = linkCardNames(body, ctx.cardNames, ctx.cardLinks);
    if (linked !== body) {
        const names = unlinkedCardNames(body, ctx.cardNames).filter((n) =>
            ctx.cardLinks.has(n)
        );
        body = linked;
        fixed.push(`linked card name(s) to Scryfall: ${names.join(", ")}`);
    }

    const has = (l: string) => issue.labels.includes(l);
    const queued = has(QUEUE_LABEL);
    const claimed = CLAIM_LABELS.some(has);
    const addLabels: string[] = [];
    const removeLabels: string[] = [];

    if (queued && !declaresTargetFiles(body)) {
        owed.push(
            "a `## Target files` section listing the paths or globs the work touches (coarse is fine): without it the radius is unknown, the issue runs only with nothing in flight and a P0 holds every slot below it"
        );
        if (!claimed && !has(HEALTH_LABEL)) {
            removeLabels.push(QUEUE_LABEL);
            addLabels.push(TRIAGE_LABEL);
        }
    }
    const typeless = !TYPE_LABELS.some(has);
    if (issue.labels.filter((l) => l.startsWith("area:")).length !== 1)
        owed.push("exactly one `area:*` label");
    // `needs-triage` IS the declaration "a human must type this"
    // (triage-labels.md § Every new issue is stamped): no type is owed then.
    if (typeless && !has(TRIAGE_LABEL))
        owed.push(
            `a type label: one of ${TYPE_LABELS.map((t) => `\`${t}\``).join(", ")}`
        );
    const unstamped = owed.length > 0 && !STATUS_LABELS.some(has);
    if (unstamped && !addLabels.includes(TRIAGE_LABEL))
        addLabels.push(TRIAGE_LABEL);

    return {
        body: body === issue.body ? null : body,
        fixed,
        owed,
        addLabels,
        removeLabels,
    };
}

/** The ONE comment the script keeps on an issue: what a human still owes —
 *  nothing about what it rewrote, so a second run renders the same text and
 *  edits nothing. `null` when nothing is owed — the caller deletes a standing
 *  comment then, so a conforming issue carries none. */
export function renderComment(p: { owed: readonly string[] }): string | null {
    if (p.owed.length === 0) return null;
    const lines = [
        CONFORM_MARKER,
        "**Issue conventions** (`bun run issue:conform`, docs/agents/issue-tracker.md § Issue conformance)",
        "",
        "Still owed — edit the issue; this comment updates itself:",
        ...p.owed.map((o) => `- [ ] ${o}`),
    ];
    return lines.join("\n");
}
