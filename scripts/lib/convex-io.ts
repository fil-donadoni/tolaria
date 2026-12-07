// Does a diff reach Convex data, so the PR body owes its `Convex I/O:` line
// (ADR 0188, issue #11454)? A pure predicate over the diff; the content of the
// analysis stays a review judgment.

export interface ConvexDiff {
    /** Every changed path, deletions included. */
    paths: readonly string[];
    /** The lines the diff ADDS, by path. */
    added: ReadonlyMap<string, readonly string[]>;
}

const SCHEMA = "convex/schema.ts";

/** Engine, card data and codegen never touch a document. `convex/limited/**` is
 *  NOT here: query shells sit beside its pure cores, so content decides. */
const PURE_DIRS = ["convex/gre/", "convex/cards/", "convex/_generated/"];

const TEST_PATH_RE = /(^|\/)__tests__\/|\.test\.tsx?$/;
const COMMENT_LINE_RE = /^\s*(\/\/|\/\*|\*)/;

/** A document read or write, or a Convex function definition. `ctx.db` has no
 *  trailing dot: prettier breaks the chain right after it. */
const SERVER_RE =
    /\bctx\.db\b|\.withIndex\(|\.collect\(\)|\.take\(|\b(query|mutation|action|internalQuery|internalMutation|internalAction|httpAction)\(/;

/** A new client subscription. */
const CLIENT_RE = /\buse(Query|Queries|PaginatedQuery)\b\s*[(<]/;

function patternFor(path: string): RegExp | null {
    if (TEST_PATH_RE.test(path)) return null;
    if (path.startsWith("src/")) return CLIENT_RE;
    if (!path.startsWith("convex/")) return null;
    return PURE_DIRS.some((d) => path.startsWith(d)) ? null : SERVER_RE;
}

/** The first path that reaches Convex data, or null when none does. */
export function convexDataReach(diff: ConvexDiff): string | null {
    if (diff.paths.includes(SCHEMA)) return SCHEMA;
    for (const [path, lines] of diff.added) {
        const re = patternFor(path);
        if (re && lines.some((l) => !COMMENT_LINE_RE.test(l) && re.test(l)))
            return path;
    }
    return null;
}

/** The added lines of a `git diff -U0` (default `a/` `b/` prefixes). */
export function addedLinesByPath(diff: string): Map<string, string[]> {
    const out = new Map<string, string[]>();
    let lines: string[] | null = null;
    let inHunk = false;
    for (const l of diff.split("\n")) {
        if (l.startsWith("diff --git ")) {
            lines = null;
            inHunk = false;
        } else if (!inHunk && l.startsWith("+++ b/")) {
            lines = [];
            // git ends a header path holding a space with a TAB.
            out.set(l.slice("+++ b/".length).replace(/\t$/, ""), lines);
        } else if (l.startsWith("@@")) inHunk = true;
        else if (inHunk && l.startsWith("+")) lines?.push(l.slice(1));
    }
    return out;
}
