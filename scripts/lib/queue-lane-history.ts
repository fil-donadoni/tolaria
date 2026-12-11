// GitHub reads `lane:sentinels:refresh` shares with nothing else now: the
// base's `health` history and the `queue-lane` artifact download. Extracted
// from the deleted `scripts/weekly-report.ts` (issue #12424, ADR 0191 §9) —
// the one part of it something still runs.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import { join } from "node:path";
import { gh, netEnv } from "./gh";
import { BASE_BRANCH } from "./branches";
import type { HistoryNode } from "./workflow-trends";

/** The artifact `queue-lane.yml` uploads its `lane.json` as. */
export const QUEUE_LANE_ARTIFACT = "queue-lane-json";
export const QUEUE_WORKFLOW = "queue-lane.yml";

function graphqlPages<T>(query: string, vars: Record<string, string>): T[] {
    const args = [
        "api",
        "graphql",
        "--paginate",
        "--slurp",
        "-f",
        `query=${query}`,
    ];
    for (const [k, v] of Object.entries(vars)) args.push("-F", `${k}=${v}`);
    return JSON.parse(gh(args)) as T[];
}

const HISTORY_QUERY = `query($owner:String!,$name:String!,$ref:String!,$since:GitTimestamp!,$endCursor:String){repository(owner:$owner,name:$name){ref(qualifiedName:$ref){target{... on Commit{history(first:100,since:$since,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{oid committedDate status{context(name:"health"){state description createdAt}}}}}}}}}`;

export function baseHistory(repo: string, since: string): HistoryNode[] {
    const [owner, name] = repo.split("/");
    type Page = {
        data: {
            repository: {
                ref: { target: { history: { nodes: HistoryNode[] } } } | null;
            };
        };
    };
    return graphqlPages<Page>(HISTORY_QUERY, {
        owner,
        name,
        ref: `refs/heads/${BASE_BRANCH}`,
        since,
    }).flatMap((p) => p.data.repository.ref?.target.history.nodes ?? []);
}

const execFileAsync = promisify(execFile);

/** How many `gh run download`s run at once: ~1.2 s each, and a week of the
 *  queue's ceiling is hundreds of runs. */
export const DOWNLOADS_AT_ONCE = 8;

/** `fn` over `items`, at most `n` at a time, results in `items`' order. */
export async function pooled<T, R>(
    items: readonly T[],
    n: number,
    fn: (item: T) => Promise<R>
): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            out[i] = await fn(items[i]);
        }
    };
    await Promise.all(
        Array.from({ length: Math.min(n, items.length) }, worker)
    );
    return out;
}

/** One file of a run's artifact, or `null` when the run has none. A
 *  completed run's artifact never changes, so a file already under `dir` is
 *  read, not downloaded again. */
export async function artifactText(
    dir: string,
    runId: number,
    artifact: string,
    file: string
): Promise<string | null> {
    const into = join(dir, `${artifact}-${runId}`);
    const path = join(into, file);
    if (!existsSync(path)) {
        try {
            await execFileAsync(
                "gh",
                [
                    "run",
                    "download",
                    String(runId),
                    "--name",
                    artifact,
                    "--dir",
                    into,
                ],
                { env: netEnv() }
            );
        } catch {
            return null;
        }
    }
    try {
        return readFileSync(path, "utf8");
    } catch {
        return null;
    }
}
