/**
 * The review line (issue #12430, PRD issue #12421, ADR 0191 §5): the §4 review
 * of `/next-ticket` ends by writing ONE line into the PR body,
 *
 *     review: <level> · <model> · blocking N · minor M
 *
 * One reviewer on every PR that changes code, none on a docs-only diff. The
 * owner counts these lines after a month to decide which diffs may skip a
 * review, so the line is exact: this module is its only parser, the hand-off
 * refusal and the counting script both read it.
 */
import { changedPaths, classifyPath } from "../check-lane";
import { ORIGIN_BASE } from "./branches";

/** The reviewer's effort level — the same five values `Agent`'s `effort` takes. */
export const REVIEW_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
export type ReviewLevel = (typeof REVIEW_LEVELS)[number];

export interface ReviewLine {
    level: ReviewLevel;
    model: string;
    blocking: number;
    minor: number;
}

export type ReviewLineParse =
    | { kind: "ok"; line: ReviewLine }
    | { kind: "missing" }
    | { kind: "malformed"; reason: string };

/** The line's shape, for the refusal text and the skill. */
export const REVIEW_LINE_SHAPE =
    "review: <level> · <model> · blocking N · minor M";

const REVIEW_PREFIX_RE = /^review:/im;
const REVIEW_FIELDS_RE =
    /^review: (\S+) · (\S+) · blocking (\d+) · minor (\d+)[ \t]*$/m;

/** Names the first thing wrong with a line that starts `review:` but is not
 *  the shape — a missing field must say WHICH. */
function malformedReason(text: string): string {
    const parts = text
        .replace(/^review:\s*/i, "")
        .split("·")
        .map((p) => p.trim());
    const [level, model, blocking, minor] = parts;
    if (parts.length < 4) {
        const missing = ["level", "model", "blocking N", "minor M"].slice(
            parts.filter((p) => p !== "").length
        );
        return `field missing (${missing.join(", ")})`;
    }
    if (parts.length > 4) return "extra fields after `minor M`";
    if (!(REVIEW_LEVELS as readonly string[]).includes(level))
        return `level \`${level}\` is not one of ${REVIEW_LEVELS.join(", ")}`;
    if (!/^\S+$/.test(model)) return "model is not a single token";
    if (!/^blocking \d+$/.test(blocking))
        return "`blocking N` needs a whole number";
    if (!/^minor \d+$/.test(minor)) return "`minor M` needs a whole number";
    return "not the line's shape";
}

/** Reads the review line out of a PR body (the first `review:` line). */
export function parseReviewLine(body: string): ReviewLineParse {
    const prefix = REVIEW_PREFIX_RE.exec(body);
    if (prefix === null) return { kind: "missing" };
    const m = REVIEW_FIELDS_RE.exec(body);
    if (m !== null) {
        const [, level, model, blocking, minor] = m;
        if ((REVIEW_LEVELS as readonly string[]).includes(level))
            return {
                kind: "ok",
                line: {
                    level: level as ReviewLevel,
                    model,
                    blocking: Number(blocking),
                    minor: Number(minor),
                },
            };
    }
    const text = body.slice(prefix.index).split("\n", 1)[0];
    return { kind: "malformed", reason: malformedReason(text) };
}

/** A diff with no path to review: nothing changed, or every path is prose. */
export function isDocsOnly(paths: readonly string[]): boolean {
    return paths.length > 0 && paths.every((p) => classifyPath(p) === "docs");
}

/** A diff with no code to review: prose and `data/**` only. The scheduled
 *  refresh jobs (corpus re-pin, bot-cost and lane-sentinel refreshes) open
 *  generated data PRs with bodies no reviewer ever sees. */
export function owesReviewLine(paths: readonly string[]): boolean {
    return !(
        paths.length > 0 &&
        paths.every((p) => ["docs", "data"].includes(classifyPath(p)))
    );
}

/** The hand-off refusal: a code PR owes the line, a docs-only PR owes none.
 *  null = passes. */
export function reviewLineRefusal(
    body: string,
    owesReview: boolean
): string | null {
    if (!owesReview) return null;
    const parsed = parseReviewLine(body);
    if (parsed.kind === "ok") return null;
    const why =
        parsed.kind === "missing"
            ? "the body has no `review:` line"
            : `the \`review:\` line is malformed — ${parsed.reason}`;
    return `a PR that changes code owes the review line (issue #12430, ADR 0191 §5): ${why}. Add \`${REVIEW_LINE_SHAPE}\` on its own line.`;
}

export interface ReviewTotals {
    /** PRs whose body carried a well-formed line. */
    counted: number;
    /** PRs with no line, or a malformed one. */
    uncounted: number;
    byLevel: Record<string, { prs: number; blocking: number; minor: number }>;
    byModel: Record<string, { prs: number; blocking: number; minor: number }>;
}

/** Totals over PR bodies, by level and by model. */
export function countReviewLines(bodies: readonly string[]): ReviewTotals {
    const totals: ReviewTotals = {
        counted: 0,
        uncounted: 0,
        byLevel: {},
        byModel: {},
    };
    const add = (
        into: ReviewTotals["byLevel"],
        key: string,
        l: ReviewLine
    ): void => {
        const row = (into[key] ??= { prs: 0, blocking: 0, minor: 0 });
        row.prs += 1;
        row.blocking += l.blocking;
        row.minor += l.minor;
    };
    for (const body of bodies) {
        const p = parseReviewLine(body);
        if (p.kind !== "ok") {
            totals.uncounted += 1;
            continue;
        }
        totals.counted += 1;
        add(totals.byLevel, p.line.level, p.line);
        add(totals.byModel, p.line.model, p.line);
    }
    return totals;
}

/** The refusal on a real diff (`origin/<base>...HEAD` of `cwd`), tolerant like
 *  the other body checks: a diff that cannot be read passes with a warning. */
export function safeReviewLineRefusal(
    cwd: string,
    prBody: string
): string | null {
    let owes = false;
    try {
        owes = owesReviewLine(changedPaths(ORIGIN_BASE, cwd, true));
    } catch (err) {
        console.warn(
            `review-line: could not classify the diff (${(err as Error).message}) — not refusing`
        );
    }
    return reviewLineRefusal(prBody, owes);
}
