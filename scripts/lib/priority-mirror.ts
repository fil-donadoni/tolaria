// The Priority mirror (issue #13737): the owner sets the board `Priority` of
// TOP-LEVEL issues by hand, and every open descendant takes its root's value.
//
// Every computed band is retired with it: no Target ranking, no `## Band`
// section, no inherited follow-up band, no P0-by-label rule. The ONE thing a
// script still writes on the board is this copy, from a parent the owner
// prioritised onto the children it holds, so the board column says what the
// queue already reads (`queue:plan`'s parent-governs, one level, at pick time).
//
// The rule, per open issue with a parent:
//
//   - walk up its OPEN ancestors to the top one (no parent) — the ROOT;
//   - its Priority must equal the root's: set when they differ, CLEARED when
//     the root has none (an exact mirror, owner's ruling);
//   - an issue whose chain reaches a CLOSED (or unlisted) ancestor has no
//     root and is left alone: a closed umbrella's children are the orphan
//     refusal's business (`queue:plan`), not this pass's.
//
// A top-level issue is never written: it is the owner's.
//
// FAIL CLOSED. A degraded board read (rate limit, truncated pagination) comes
// back as a partial map, and reading a missing value as "no Priority" would
// CLEAR every child under it. So the board read throws on any error, the
// issue list throws when it may be truncated, and nothing is written unless
// both reads are whole.

import { gh } from "./gh";
import {
    fetchBoardPriority,
    type BoardPriority,
    type BoardPriorityTarget,
} from "./board-priority";

/** One OPEN issue and its native parent, as `gh issue list` reports it. */
export interface TreeIssue {
    readonly number: number;
    readonly parent: number | null;
}

/** One board write the mirror plans: `to` null = clear. */
export interface MirrorWrite {
    readonly issue: number;
    readonly root: number;
    readonly from: BoardPriority | null;
    readonly to: BoardPriority | null;
}

/** The top-level OPEN ancestor of `issue`, or null when its chain reaches a
 *  parent that is not an open issue (closed, or another repo), or loops. */
export function rootOf(
    issue: number,
    parentOf: ReadonlyMap<number, number | null>
): number | null {
    const seen = new Set<number>();
    let at = issue;
    for (;;) {
        if (seen.has(at)) return null;
        seen.add(at);
        const parent = parentOf.get(at);
        if (parent === undefined) return null;
        if (parent === null) return at;
        at = parent;
    }
}

/**
 * The writes that make every open descendant's board Priority equal its
 * root's — sorted by issue number, so a run prints in a stable order. Pure:
 * the reads are the caller's.
 */
export function planPriorityMirror(
    open: readonly TreeIssue[],
    board: Readonly<Record<number, BoardPriority>>
): MirrorWrite[] {
    const parentOf = new Map(open.map((i) => [i.number, i.parent] as const));
    const writes: MirrorWrite[] = [];
    for (const { number, parent } of open) {
        if (parent === null) continue;
        const root = rootOf(number, parentOf);
        if (root === null) continue;
        const from = board[number] ?? null;
        const to = board[root] ?? null;
        if (from !== to) writes.push({ issue: number, root, from, to });
    }
    return writes.sort((a, b) => a.issue - b.issue);
}

/** Write one planned value: `item-add` first when the issue has no value on
 *  the board yet (idempotent, and an issue the board automation has not
 *  picked up has no item to edit), then set or clear the field. A clear, or
 *  a set over an existing value, already has its item. Throws on a failed
 *  `gh` call. */
export function writeMirror(
    write: MirrorWrite,
    target: BoardPriorityTarget,
    run: (args: string[]) => string = gh
): void {
    const url = `https://github.com/${target.repo}/issues/${write.issue}`;
    const item = ["--owner", target.owner, "--url", url];
    if (write.to !== null && write.from === null)
        run(["project", "item-add", target.projectNumber, ...item]);
    run([
        "project",
        "item-edit",
        target.projectNumber,
        ...item,
        "--field",
        "Priority",
        ...(write.to === null ? ["--clear"] : ["--value", write.to]),
    ]);
}

/** The open-issue page size; a full page may hide more, so it is refused. */
export const OPEN_ISSUE_LIMIT = 5000;

/** Every OPEN issue with its native parent, in ONE list call. Throws when the
 *  page came back full — a partial tree would plan a partial mirror. */
export function readOpenTree(
    repo: string,
    run: (args: string[]) => string = gh
): TreeIssue[] {
    const rows = JSON.parse(
        run([
            "issue",
            "list",
            "--repo",
            repo,
            "--state",
            "open",
            "--json",
            "number,parent",
            "--limit",
            String(OPEN_ISSUE_LIMIT),
        ])
    ) as { number: number; parent: { number: number } | null }[];
    if (rows.length >= OPEN_ISSUE_LIMIT)
        throw new Error(
            `the open-issue list filled its ${OPEN_ISSUE_LIMIT}-row page — it may be truncated, so no Priority is mirrored`
        );
    return rows.map((r) => ({
        number: r.number,
        parent: r.parent?.number ?? null,
    }));
}

/** The board this repo's queue reads — overridable like `queue:plan`'s. */
export function boardTarget(): BoardPriorityTarget {
    return {
        owner: process.env.TOLARIA_PROJECT_OWNER ?? "fil-donadoni",
        projectNumber: process.env.TOLARIA_PROJECT_NUMBER ?? "2",
        repo: process.env.TOLARIA_PROJECT_REPO ?? "fil-donadoni/tolaria",
    };
}

/** Read the board, fail-closed: any degraded read throws. */
export function readBoardStrict(
    target: BoardPriorityTarget
): Record<number, BoardPriority> {
    return fetchBoardPriority({
        ...target,
        onError: (message) => {
            throw new Error(message.split("\n")[0]);
        },
    });
}

/** One printed line per write. */
export function describeWrite(w: MirrorWrite, dryRun: boolean): string {
    const verb = dryRun ? "would set" : "set      ";
    return `priority   ${verb} issue #${w.issue}: ${w.from ?? "none"} -> ${w.to ?? "none"} (root #${w.root})`;
}

/** The reads and the write `mirrorPriorities` runs — a seam for its test. */
export interface MirrorDeps {
    readTree: (target: BoardPriorityTarget) => TreeIssue[];
    readBoard: (target: BoardPriorityTarget) => Record<number, BoardPriority>;
    write: (write: MirrorWrite, target: BoardPriorityTarget) => void;
}

const LIVE_DEPS: MirrorDeps = {
    readTree: (target) => readOpenTree(target.repo),
    readBoard: readBoardStrict,
    write: (w, target) => writeMirror(w, target),
};

/**
 * The whole pass: read the tree and the board, plan, write (unless
 * `dryRun`), logging each write as it lands. Throws on a failed read, before
 * any write. A failed WRITE (an issue transferred or deleted meanwhile) is
 * logged and skipped, and the pass throws at the end naming how many failed:
 * the next run re-plans from the board as it is then. Returns the writes
 * planned.
 */
export function mirrorPriorities(opts: {
    dryRun: boolean;
    log: (line: string) => void;
    target?: BoardPriorityTarget;
    deps?: MirrorDeps;
}): number {
    const target = opts.target ?? boardTarget();
    const deps = opts.deps ?? LIVE_DEPS;
    const open = deps.readTree(target);
    const board = deps.readBoard(target);
    const writes = planPriorityMirror(open, board);
    let failed = 0;
    for (const w of writes) {
        try {
            if (!opts.dryRun) deps.write(w, target);
            opts.log(describeWrite(w, opts.dryRun));
        } catch (err) {
            failed += 1;
            opts.log(
                `priority   FAILED issue #${w.issue}: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`
            );
        }
    }
    opts.log(
        `priority   ${writes.length - failed} child Priority value(s) ${opts.dryRun ? "would be " : ""}mirrored from their top-level issue`
    );
    if (failed > 0)
        throw new Error(
            `${failed} Priority write(s) failed — re-planned next run`
        );
    return writes.length;
}
