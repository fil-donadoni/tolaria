/**
 * Reading a vitest run's output: the FAIL lines, the failing test names, the
 * crash and unhandled-error lines (issue #5589). The Batch Gate
 * (`lib/gate-plan.ts`) and Scheduled Health's issues (`lib/health-issues.ts`)
 * read a failure through these.
 *
 * Why both label forms: vitest prints a project label two ways —
 * `|node-tooling|` without colour, ` node-tooling ` on a coloured background
 * with it (`formatProjectName`) — and under a colour-forcing environment
 * (`FORCE_COLOR`, `CI`) a parser that knew only the first matched no FAIL
 * line at all.
 *
 * Pure, node builtins only.
 */

export function stripAnsi(output: string): string {
    // oxlint-disable-next-line no-control-regex -- stripping the ANSI colour codes
    return output.replace(/\u001b\[[0-9;]*m/g, "");
}

/**
 * One vitest FAIL line, either label form: `FAIL  |proj| path > test`
 * (no colour) or `FAIL   proj  path > test` (colour stripped). Group 1 is
 * the project when there is one (group 2 in the coloured form), group 3 the
 * test file, group 4 the test's name — its describe chain and its own name,
 * joined by ` > ` — when the line names a test rather than a whole file.
 */
export const VITEST_FAIL_LINE =
    /^\s*(?:[❯>×✗]\s*)?FAIL\s+(?:\|([^|\n]+)\|\s+|([\w@.:/-]+)\s+(?=\S+\.(?:test|spec)\.[cm]?[jt]sx?\b))?(\S+\.(?:test|spec)\.[cm]?[jt]sx?)\b(?: > ([^\n]*\S))?/gm;

export interface FailLine {
    /** The vitest project, when the line names one. */
    project?: string;
    file: string;
    /** The test's name (`suite > test`), when the line names one — a FAIL
     *  line for a whole file (a suite that failed to load) names none. */
    name?: string;
}

/** The FAIL lines of a vitest run's output, in order, colours stripped. */
export function failLines(output: string): FailLine[] {
    const out: FailLine[] = [];
    for (const m of stripAnsi(output).matchAll(VITEST_FAIL_LINE)) {
        const project = (m[1] ?? m[2])?.trim();
        const name = m[4]?.trim();
        out.push({
            ...(project ? { project } : {}),
            file: m[3],
            ...(name ? { name } : {}),
        });
    }
    return out;
}

/** One failing test as the lane prints and matches it: the FILE and the name
 *  together, so a same-named test in another file is another test. */
function testName(file: string, name: string): string {
    return `${file} > ${name}`;
}

/** The failing tests a vitest run's FAIL lines name (`file > suite > test`),
 *  sorted, unique. A FAIL line for a whole file adds nothing. */
export function failingTestNames(output: string): string[] {
    const names = new Set<string>();
    for (const l of failLines(output))
        if (l.name !== undefined) names.add(testName(l.file, l.name));
    return [...names].sort();
}

/** Anchored to the forms vitest, node and the shell print — never a bare
 *  phrase, which a test NAME or a passing test's console output can carry. */
export const CRASH_LINE =
    /^.*⎯{3,}\s*Unhandled Errors?\s*⎯{3,}.*$|^\s*Vitest caught \d+ unhandled errors?.*$|^\s*(?:Error: )?\[?vitest-pool\]?.*Worker exited unexpectedly.*$|^\s*Error: Worker exited unexpectedly.*$|^.*FATAL ERROR: .*JavaScript heap out of memory.*$|^\s*(?:Segmentation fault|Aborted \(core dumped\)|Killed)\b.*$/m;

/** Vitest's own report of an unhandled error: the `⎯⎯⎯ Unhandled Errors ⎯⎯⎯`
 *  section header or the `Vitest caught N unhandled errors` line. Anchored,
 *  never a bare phrase: a test NAME printed with its console output
 *  (`stdout | …console-ring.test.ts > … an unhandled rejection`) matched the
 *  old case-insensitive search and refused the re-run on 97 of 98 RED
 *  evidences in the 2026-10-28..11-03 census (issue #8073). */
export const UNHANDLED_ERROR_LINE =
    /^.*⎯{3,}\s*Unhandled (?:Errors?|Rejections?)\s*⎯{3,}.*$|^\s*Vitest caught \d+ unhandled (?:errors?|rejections?).*$/m;
