// Queue lint — is this issue well-formed enough to be worked?
// (issue #2188, PRD #2180)
//
// The loop assumes every issue in the queue declares its target files, hangs off
// its parent, and states a verifiable outcome. Nothing enforced it, so the
// defects were only ever discovered downstream: a ticket with no acceptance
// criteria burns a full implement + review cycle (median 105k tokens) before
// anyone notices there was nothing to verify against, and a slice with no parent
// edge sorts on its own number and starves at the back of the queue forever
// without anyone noticing at all.
//
// Pure: an issue in, findings out. Two callers, at opposite ends — the intake
// skills before publishing (so quality is enforced at WRITE time, where the
// author is still in context) and the planner before admitting (so a
// pre-existing defect cannot poison a batch).
//
// **Severity is calibrated against the live queue, not against an ideal.** A
// rule that would send half the backlog to `needs-info` is not a quality gate,
// it is an outage. Only defects that make the issue genuinely unworkable — or
// that are already a contradiction in the data — block; everything else is
// advisory and names the one-line fix. See the per-rule notes.

import {
    CARDS_HEADING,
    HTML_COMMENT,
    fencedLines,
    machineLines,
} from "./declared-section";
import { priorityRank, type BoardPriority } from "./queue-plan";

export interface LintableIssue {
    number: number;
    title: string;
    labels: string[];
    /** The native GitHub sub-issue edge, or null. */
    parentNumber: number | null;
    /**
     * The native GitHub blocked-by edges — the dependency GRAPH, which is a
     * different store from the `## Blocked by` prose in the body (issue
     * #3794).
     *
     * `null` means UNREAD, not empty, and the two must never collapse: a
     * caller that has not paid the REST round-trip knows nothing about the
     * edges, while `[]` is the positive statement "GitHub says there are
     * none". Read as empty, an unread set would report every body dependency
     * in the queue as a missing native edge.
     */
    blockedByNative: number[] | null;
    body: string;
}

export type Severity =
    /** Keep it out of the batch and send it back: working it would waste a cycle. */
    | "blocking"
    /** Report it; the loop can still work the issue. */
    | "advisory";

export interface Finding {
    /** Stable kebab id — callers key off this, never off the message. */
    rule: string;
    severity: Severity;
    /** What is wrong. */
    message: string;
    /** What would fix it — a finding with no remedy is just a complaint. */
    fix: string;
}

const HEADING = /^#{1,6}\s+/;

/**
 * The `Target files` section label, in BOTH forms the queue actually contains
 * (issue #3535).
 *
 * The Agent Brief template emits every other section as a bold label, and its
 * `Target files` section was no exception; this lint's own fix hint, and the
 * planner's reader, matched a markdown HEADING only. Template, lint and reader
 * therefore disagreed three ways, and an author following the intake skill
 * verbatim silently lost batching: 77 of the 200 open `ready-for-agent` issues
 * declared a real list of paths under the bold label and every one of them was
 * read as "unknown blast radius" and scheduled solo.
 *
 * This constant is the single authority on what is accepted. The planner's
 * `parseTargetFiles` imports it rather than re-stating the pattern, so the
 * drift cannot come back by editing one copy.
 *
 * The HEADING form stays canonical for issues written from now on — it is what
 * `TARGET_FILES_FIX` tells an author to write and what the intake template now
 * emits — but an existing bold label is read, not corrected.
 */
export const TARGET_FILES_LABEL =
    /^(?:#{1,6}\s+target files|\*\*\s*target files\s*:?\s*\*\*\s*:?\s*)/i;

/**
 * Where a section ENDS: the next heading, or the next bold label.
 *
 * A bold-labelled section has no `#` to stop at, so without the second
 * alternative a `**Target files:**` with nothing under it would swallow the
 * list items of whatever section came after it.
 */
export const SECTION_BREAK = /^(?:#{1,6}\s+|\*\*[^*]+\*\*:?\s*$)/;

/**
 * Does the body DECLARE a file set — a `Target files` label with at least one
 * list item under it?
 *
 * A label with nothing under it is not a declaration: the planner reads it as
 * absent (unknown blast radius, scheduled solo), so the lint must say the same
 * thing rather than let an author believe an empty section bought them
 * batching.
 */
export function declaresTargetFiles(body: string): boolean {
    return (targetFilesSection(body) ?? []).some((l) =>
        isTargetFilesItem(l.trim())
    );
}

/**
 * ONE definition of a `Target files` item (issue #8406), shared by the lint and
 * the planner's reader so they cannot disagree: a `- `/`* ` list line, or a
 * bare line that is a path or glob (backticked or not). A bare line is a path
 * only when it is a single token with a separator, an extension, or the
 * whole-repo marker — prose has spaces, so it never becomes an item.
 */
export function isTargetFilesItem(line: string): boolean {
    const trimmed = line.trim();
    if (/^[-*]\s+/.test(trimmed)) return true;
    const bare = trimmed.replace(/`/g, "");
    if (bare === "" || /\s/.test(bare)) return false;
    return bare.includes("/") || /\.\w+$/.test(bare) || /^\*{1,2}$/.test(bare);
}

/**
 * A `Target files:` line that is neither heading nor bold label — the shape
 * issue #8709 used, which the reader skips (issue #8937). Named so the lint
 * and the filing gate can say WHY the radius reads as unknown.
 */
export function hasPlainTargetFilesLine(body: string): boolean {
    return body.split("\n").some((l) => /^\s*target files\s*:?\s*$/i.test(l));
}

/** The one sentence that names the accepted forms, shared by the fix hint. */
export const TARGET_FILES_FIX =
    "add a `## Target files` section listing the modules/globs it touches (coarse is fine) — the template's `**Target files:**` label is read too";

function hasSection(body: string, name: RegExp): boolean {
    return body.split("\n").some((l) => name.test(l.trim()));
}

/**
 * The raw lines of the `Target files` section, in either accepted form, or
 * `null` when the section is ABSENT.
 *
 * `null` is not the same as `[]`, and the planner's whole scheduling decision
 * hangs off the difference: absent means the blast radius is unknown and the
 * issue runs solo; empty would mean "declares it touches nothing", which is
 * never what a label with no list under it is saying.
 */
export function targetFilesSection(body: string): string[] | null {
    const lines = body.split("\n");
    const start = lines.findIndex((l) => TARGET_FILES_LABEL.test(l.trim()));
    if (start === -1) return null;
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => SECTION_BREAK.test(l.trim()));
    const under = end === -1 ? rest : rest.slice(0, end);
    return [...inlineDeclarations(lines[start]), ...under];
}

/**
 * The third shape the live queue contains: the whole declaration on the label
 * line itself — `` **Target files:** `a.ts`, `b.ts` `` — with nothing under it.
 * Six open issues write it this way, and a reader that only looks at the lines
 * BELOW the label discards every one of them.
 *
 * Only BACKTICKED spans count. That is what keeps this from becoming the prose
 * inference the planner refuses: a remainder with no code spans declares
 * nothing and the section falls back to the lines under the label, so
 * `**Target files:** see the table above` stays honestly unknown rather than
 * contributing a guess.
 */
function inlineDeclarations(label: string): string[] {
    const remainder = label.trim().replace(TARGET_FILES_LABEL, "");
    return [...remainder.matchAll(/`([^`]+)`/g)]
        .map((m) => m[1].trim())
        .filter(looksLikePath)
        .map((path) => `- \`${path}\``);
}

/**
 * A code span on the label line is a PATH, not a symbol.
 *
 * The inline form annotates its paths — ``convex/limited/botDrafter.ts`
 * (`capabilityFitTerm`)`` — and a function name harvested as a path is not
 * merely noise: it classifies to a lane of its own and can force the whole
 * issue out of a batch it belongs in. A path has a separator, an extension, or
 * is the whole-repo marker; nothing else here does.
 */
function looksLikePath(span: string): boolean {
    return span.includes("/") || span.includes(".") || /^\*{1,2}$/.test(span);
}

/** Lines of the named section, up to the next heading or bold section label. */
function section(body: string, name: RegExp): string[] {
    const lines = body.split("\n");
    const start = lines.findIndex((l) => name.test(l.trim()));
    if (start === -1) return [];
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => SECTION_BREAK.test(l.trim()));
    return end === -1 ? rest : rest.slice(0, end);
}

const DEPENDENCY_KEYWORDS =
    /(blocked by|depends on|depend on|requires|after)\s*:?\s*#(\d+)/gi;

/**
 * Read every issue this one declares a dependency on IN ITS BODY.
 *
 * Two shapes, because tickets use both: the prose keyword form ("depends on
 * #999") and the template's `## Blocked by` section, whose refs sit on their
 * own list lines with no keyword anywhere near them. Reading only the keyword
 * form would miss every ticket this project's own intake skill emits.
 *
 * A `## Parent` reference is deliberately NOT a dependency — an umbrella is
 * context for its slice, not a blocker.
 *
 * It lives HERE, beside the `dependency-parity` rule, rather than in the
 * planner it was written for (issue #3794). Parity compares this set against
 * the native blocked-by edges, and the comparison is worthless unless the body
 * half of it is computed by the planner's OWN reader: the ad-hoc read-back the
 * three intake skills carried matched `## Blocked by` and ignored the inline
 * keyword form, so it reported parity on bodies the planner read as blocked.
 * `./queue-plan` re-exports it, so nothing that imported it from there moved.
 */
export function parseDependencies(body: string, self: number): number[] {
    const found = new Set<number>();

    for (const match of body.matchAll(DEPENDENCY_KEYWORDS)) {
        found.add(Number(match[2]));
    }

    const lines = body.split("\n");
    const start = lines.findIndex((l) => /^#{1,6}\s+blocked by/i.test(l));
    if (start !== -1) {
        for (const line of lines.slice(start + 1)) {
            if (HEADING.test(line)) break;
            const trimmed = line.trim();
            if (trimmed === "") continue;
            if (!/^[-*]\s+/.test(trimmed)) break;
            // `PR #N` names the change that landed a blocker, not a blocker
            // (issue #13719: twenty slices cited `(PR #11549)` and read as
            // blocked by it, red on dependency parity for good).
            for (const m of trimmed.matchAll(/(?<!\bPR\s?)#(\d+)/gi))
                found.add(Number(m[1]));
        }
    }

    found.delete(self);
    return [...found].sort((a, b) => a - b);
}

/**
 * The `Acceptance criteria` section label, in BOTH forms the queue contains
 * (issue #5381). The heading is canonical — every issue-authoring template
 * writes it — but the Agent Brief template used to emit a bold label, and 104
 * open issues carry it; they are read, not rewritten. Sessions also head the
 * section `## Acceptance`, `## Definition of done` or `## Done when` (issue
 * #13719: 15 of the 127 flagged on 2026-12-20): the heading alone, read too.
 */
export const ACCEPTANCE_LABEL =
    /^(?:#{1,6}\s+.*acceptance criteria|#{1,6}\s+(?:acceptance|definition of done|done when)\s*:?\s*$|\*\*\s*acceptance criteria\s*:?\s*\*\*\s*:?\s*)/i;
const ACCEPTANCE = ACCEPTANCE_LABEL;
const PARENT = /^#{1,6}\s+parent/i;

/** Words that mean a human has to look at it. Deliberately narrow: the cost of a
 *  false positive here is telling an author their HITL flag is wrong when it is
 *  not, which erodes trust in every other finding. */
const HUMAN_JUDGMENT =
    /\b(browser|visually|visual|looks right|screenshot|by hand|manually|manual|design review|judgement|judgment|decide|chrome)\b/i;

/** One native blocker of the issue, with the board facts `blocker-band` needs. */
export interface BlockerBand {
    number: number;
    /** A CLOSED blocker blocks nothing, so it is never compared. */
    open: boolean;
    /** The blocker's effective band (`effectivePriority`), null when unprioritised. */
    band: BoardPriority | null;
}

/** The board facts behind the `blocker-band` rule, read by the caller. */
export interface BandContext {
    /** The linted issue's effective band, null when unprioritised. */
    band: BoardPriority | null;
    blockers: readonly BlockerBand[];
}

/** What the lint knows beyond the issue itself. Optional, so a caller that
 *  only wants the blocking rules (the planner) pays nothing for it. */
export interface LintContext {
    /** Every card name the catalogue knows (`data/card-index.json`) — the
     *  vocabulary of `unlinked-card-name`. Absent → that rule is not run. */
    cardNames?: readonly string[];
    /**
     * Reads the `gh` token's OAuth scopes (`ghTokenScopes`), called lazily and
     * only when an issue targets `.github/workflows/**`. `null` (unreadable)
     * and an absent reader both keep `unmergeable-ci-config` blocking: the
     * rule fails closed, and clears only on positive evidence of `workflow`.
     */
    readTokenScopes?: () => readonly string[] | null;
    /**
     * Board bands of the issue and its native blockers (issue #6709). Absent →
     * `blocker-band` is not run: the board read is a GraphQL call a caller
     * that only wants the blocking rules (the planner) does not pay.
     */
    bands?: BandContext;
}

/** An inline or image Markdown link, title included: the linked form is the
 *  convention itself, and its tooltip is a type line, never a name. */
const MARKDOWN_LINK = /!?\[(?:\\.|[^\]\\])*\]\([^)]*\)/g;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The body minus what is not prose an author wrote a card name into: fenced
 * code (a log, a spec, a quoted template — `fencedLines` owns the fence rules)
 * the `## Cards` section, whose items are bare lockfile names BY CONTRACT
 * because `backlog:triage` reads them (issue #4086), and what a script owns —
 * HTML comments and marker-delimited blocks (`machineLines`, issue #13719).
 */
function cardNameProse(body: string): string {
    const lines = body.split("\n");
    const fenced = fencedLines(lines);
    const owned = machineLines(lines);
    const kept: string[] = [];
    let inCards = false;
    lines.forEach((line, i) => {
        if (fenced.has(i) || owned.has(i)) return;
        const trimmed = line.trim();
        if (HEADING.test(trimmed)) inCards = CARDS_HEADING.test(trimmed);
        if (!inCards) kept.push(line);
    });
    return kept.join("\n").replace(HTML_COMMENT, "").replace(MARKDOWN_LINK, "");
}

/**
 * The catalogue card names the body writes as bare text — outside a link,
 * outside a code fence, outside the `## Cards` declaration (issue #3666).
 * Inline code is NOT exempt: a card name in backticks is exactly the form the
 * convention replaces.
 *
 * A `Front // Back` card is matched by its full name or by its front face.
 *
 * Tuned for noise, not recall: case-sensitive, whole words only, and
 * single-word names (Island, Fog, Shock, Counterspell …) are skipped — they
 * collide with ordinary English and with engine identifiers, and a lint that
 * cries wolf on "Shock" is one nobody reads.
 */
export function unlinkedCardNames(
    body: string,
    cardNames: readonly string[]
): string[] {
    const prose = cardNameProse(body);
    const found = new Set<string>();
    // A possessive follows a name (`Lightning Bolt's`, `…’s`), so the
    // lookahead refuses only a word character or a hyphen; the lookbehind also
    // refuses an apostrophe, which would make the match the tail of a word.
    const bare = (name: string) =>
        /\s/.test(name.trim()) &&
        prose.includes(name) &&
        [
            ...prose.matchAll(
                new RegExp(`(?<![\\w'’-])${escapeRegExp(name)}(?![\\w-])`, "g")
            ),
        ].some((m) => !isEpithetTail(prose.slice(0, m.index)));
    for (const name of cardNames) {
        if (bare(name)) {
            found.add(name);
            continue;
        }
        // A double-faced or split card is indexed as `Front // Back`, and
        // prose names its front face — the name `card:link` resolves too.
        const front = name.split(" // ")[0]!;
        if (front !== name && bare(front)) found.add(front);
    }
    return [...found].sort();
}

/**
 * Is a card name standing right after `The Title, ` — the tail of a longer
 * `The Title, Name` card (`The Theorist, Jace Beleren`) the index may not yet
 * know? Then it is not the shorter card (issue #13719: the linker turned it
 * into a link to `Jace Beleren`). Narrow on purpose: a list of cards
 * (`Lightning Bolt, Serra Angel`) never starts with `The`.
 */
export function isEpithetTail(before: string): boolean {
    return /\bThe(?: [A-Z][\w'’-]*){1,3}, $/.test(before);
}

/** How many names a finding lists before it summarises the rest. */
const UNLINKED_SHOWN = 5;

export function lintIssue(
    issue: LintableIssue,
    context: LintContext = {}
): Finding[] {
    const findings: Finding[] = [];
    const body = issue.body ?? "";
    const labels = issue.labels;

    // ── Contradictions in the data — always blocking ────────────────────────
    // These are not "the author could have written more"; they are states that
    // cannot be right, and each one silently costs the loop something specific.

    if (labels.includes("prd") && labels.includes("ready-for-agent")) {
        findings.push({
            rule: "prd-with-ready-for-agent",
            severity: "blocking",
            message:
                "a PRD is a spec umbrella, not a work item — the loop skips it on every pass forever, and because it is never claimed it permanently falsifies the stop condition (“no unclaimed ready-for-agent issues”)",
            fix: `gh issue edit ${issue.number} --remove-label ready-for-agent`,
        });
    }

    if (body.trim().length < 80) {
        findings.push({
            rule: "empty-body",
            severity: "blocking",
            message:
                "the body is too short to be a spec — an implementer would be guessing, and a reviewer would have nothing to judge against",
            fix: "write what to build and how it will be verified, then re-label ready-for-agent",
        });
    }

    // An issue no agent can land: it is not malformed, it is misrouted, and
    // claiming it burns a full implement + review cycle before failing at push.
    for (const raw of targetFilesSection(body) ?? []) {
        const t = raw
            .trim()
            .replace(/^[-*]\s+/, "")
            .replace(/`/g, "");
        if (!t) continue;
        if (t.startsWith(".github/workflows")) {
            if (context.readTokenScopes?.()?.includes("workflow")) continue;
            findings.push({
                rule: "unmergeable-ci-config",
                severity: "blocking",
                message:
                    "touches `.github/workflows/**`, which needs the `workflow` OAuth scope, and the `gh` token does not carry it (or its scopes could not be read) — an agent implements it and then fails at `git push`",
                fix: `gh auth refresh -h github.com -s workflow   # interactive; or: gh issue edit ${issue.number} --remove-label ready-for-agent --add-label ready-for-human`,
            });
            break;
        }
        if (t.startsWith("~") || t.startsWith("/") || t.startsWith("..")) {
            findings.push({
                rule: "unmergeable-outside-repo",
                severity: "blocking",
                message: `target \`${t}\` lives outside the repository — no PR can carry the change`,
                fix: `move the file into the repo, or: gh issue edit ${issue.number} --remove-label ready-for-agent --add-label ready-for-human`,
            });
            break;
        }
    }

    // ── Quality, not correctness — advisory ─────────────────────────────────

    if (!hasSection(body, ACCEPTANCE)) {
        // NOT blocking, and the reason is measured rather than principled: at
        // the time this rule was written a large share of the open queue
        // predated the convention, and blocking would have emptied the backlog
        // into `needs-info` in one pass. An outage is not a quality gate.
        // Revisit the severity once the advisory count is near zero.
        findings.push({
            rule: "no-acceptance-criteria",
            severity: "advisory",
            message:
                "no `Acceptance criteria` section — nothing states what “done” means, so the implementer guesses and the reviewer cannot falsify",
            fix: "add an `## Acceptance criteria` section with one checkbox per verifiable outcome",
        });
    }

    if (!declaresTargetFiles(body)) {
        // Blocking (issue #8406): an unknown radius is not free. The planner
        // admits it only when nothing is in flight; once in flight it blocks
        // no other pick (issue #8934), so it is not scheduled against files.
        const labelled = (targetFilesSection(body) ?? null) !== null;
        findings.push({
            rule: "no-target-files",
            severity: "blocking",
            message: labelled
                ? "a `Target files` section with no readable path — list items or bare path lines count, prose does not; the radius reads as unknown, so the planner runs this issue only with nothing in flight, and cannot schedule it against other issues' files"
                : hasPlainTargetFilesLine(body)
                  ? "a plain `Target files:` line, which is not read — only a `## Target files` heading or the bold `**Target files:**` label is; the radius is unknown: the issue runs only with nothing in flight, and cannot be scheduled against other issues' files"
                  : "no `Target files` section — the planner will not guess a file set, so the radius is unknown: the issue runs only with nothing in flight, and cannot be scheduled against other issues' files",
            fix: TARGET_FILES_FIX,
        });
    }

    if (issue.parentNumber === null && hasSection(body, PARENT)) {
        // The body claims a parent, the edge is missing. This one is invisible
        // and permanent: the loop sorts on `parent.number ?? number`, so the
        // slice sorts on its own number and lands at the BACK of the queue
        // while its umbrella never converges.
        const referenced = /#(\d+)/.exec(section(body, PARENT).join("\n"))?.[1];
        findings.push({
            rule: "missing-parent-edge",
            severity: "advisory",
            message:
                "the body names a parent but the native sub-issue edge is missing — the lineage sort will place this slice at the back of the queue and its umbrella will never converge",
            fix: referenced
                ? `gh issue edit ${issue.number} --parent ${referenced}   # then read it back: the API no-ops silently under rapid fire`
                : `gh issue edit ${issue.number} --parent <umbrella>`,
        });
    }

    // A dependency has TWO stores and TWO consumers, and when they drift each
    // side fails silently (issue #3794). The board and its "blocked" icon read
    // the native edge; the planner reads the body. A body-only edge shows as
    // ready work on the board — PRD #3772 shipped nine slices with every
    // dependency as prose and not one native edge — and a native-only edge is
    // invisible to the planner, which is the more expensive half: it picks the
    // issue and the session bounces off an unmerged prerequisite.
    //
    // `null` is UNREAD and produces nothing: a caller that did not pay the REST
    // round-trip has no evidence of disagreement, and inventing one would flag
    // the whole queue.
    if (issue.blockedByNative !== null) {
        const inBody = parseDependencies(body, issue.number);
        const native = [...new Set(issue.blockedByNative)]
            .filter((n) => n !== issue.number)
            .sort((a, b) => a - b);
        const missingEdge = inBody.filter((n) => !native.includes(n));
        const missingProse = native.filter((n) => !inBody.includes(n));
        if (missingEdge.length > 0 || missingProse.length > 0) {
            const half = (label: string, refs: number[]) =>
                refs.length > 0
                    ? `${label}: ${refs.map((n) => `#${n}`).join(", ")}`
                    : null;
            const fixes = [
                missingEdge.length > 0
                    ? `gh issue edit ${issue.number} --add-blocked-by ${missingEdge.join(",")}   # then read it back: the exit code lies in both directions when an edge already exists`
                    : null,
                missingProse.length > 0
                    ? `add under a \`## Blocked by\` heading: ${missingProse.map((n) => `\`- #${n}\``).join(" ")}`
                    : null,
            ].filter((f): f is string => f !== null);
            findings.push({
                rule: "dependency-parity",
                severity: "advisory",
                message: `the body's dependencies and the native blocked-by edges disagree — ${[
                    half("no native edge for", missingEdge),
                    half("not stated in the body", missingProse),
                ]
                    .filter((h): h is string => h !== null)
                    .join(
                        "; "
                    )}. The board reads the edges and the planner reads the body, so whichever side is missing fails silently (a ref to a PR cannot carry a native edge — reword it if that is what this is)`,
                fix: fixes.join("   AND   "),
            });
        }
    }

    // A blocker never sits in a lower board band than what it blocks (owner
    // rule 2026-10-24, triage-labels.md). `queue:plan` already competes a
    // blocker in the band of what it blocks (issue #4752), so the pick order
    // is right either way — this makes the board say the same. An unprioritised
    // blocker ranks below every named band (`priorityRank`), so it is weaker
    // too; an issue with no band of its own has nothing to be weaker than.
    if (context.bands && context.bands.band !== null) {
        const own = context.bands.band;
        const weaker = context.bands.blockers.filter(
            (b) => b.open && priorityRank(b.band) > priorityRank(own)
        );
        if (weaker.length > 0) {
            findings.push({
                rule: "blocker-band",
                severity: "advisory",
                message: `a blocker sits in a lower board band than the issue it blocks (this issue: ${own}) — ${weaker
                    .map((b) => `#${b.number} is ${b.band ?? "unprioritised"}`)
                    .join(
                        ", "
                    )}. queue:plan lifts it at pick time, but the board should say the same (docs/agents/triage-labels.md § A blocker never sits in a lower band than what it blocks)`,
                fix: weaker
                    .map(
                        (b) =>
                            `detach #${b.number} from its lower-band parent (if any), then: bun run issue:inherit-band ${issue.number} ${b.number}`
                    )
                    .join("   AND   "),
            });
        }
    }

    const modelLabels = labels.filter((l) => l.startsWith("model:"));
    if (modelLabels.length > 1) {
        findings.push({
            rule: "multiple-model-labels",
            severity: "advisory",
            message: `carries ${modelLabels.length} model labels (${modelLabels.join(", ")}) — the planner will take the most capable and report the ambiguity`,
            fix: "leave exactly one, or none for the default tier",
        });
    }

    if (/⚠️\s*HITL|\bHITL\b/.test(body) && hasSection(body, ACCEPTANCE)) {
        const criteria = section(body, ACCEPTANCE).join("\n");
        if (criteria.trim() && !HUMAN_JUDGMENT.test(criteria)) {
            findings.push({
                rule: "hitl-machine-checkable",
                severity: "advisory",
                message:
                    "flagged HITL, but no acceptance criterion needs a human to look at anything — an HITL flag stops the PR being merged, so a wrong one parks finished work indefinitely (heuristic: no human-judgment wording found)",
                fix: "drop the HITL flag, or state the criterion that genuinely needs a person",
            });
        }
    }

    if (context.cardNames) {
        const bare = unlinkedCardNames(body, context.cardNames);
        if (bare.length > 0) {
            const shown = bare.slice(0, UNLINKED_SHOWN);
            const more =
                bare.length > shown.length
                    ? ` … and ${bare.length - shown.length} more`
                    : "";
            findings.push({
                rule: "unlinked-card-name",
                severity: "advisory",
                message: `card name(s) written as bare text: ${shown.join(", ")}${more} — a reader has to search Scryfall by hand (convention: docs/agents/issue-tracker.md § Card names are Scryfall links)`,
                fix: `bun run card:link ${bare.map((n) => `"${n}"`).join(" ")}   # paste the printed links in place of the bare names`,
            });
        }
    }

    return findings;
}

export const isBlocking = (findings: Finding[]): boolean =>
    findings.some((f) => f.severity === "blocking");
