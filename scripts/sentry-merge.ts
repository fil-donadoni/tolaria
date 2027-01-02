#!/usr/bin/env bun
// `bun run sentry:merge <SHORT-ID> <SHORT-ID>… [--dry-run]` — merges Sentry
// issues that are the same error (issue #15700).
//
// The Sentry MCP finds duplicates and has no operation to merge them, so this
// calls the REST API. Sentry chooses the surviving issue, and a merge is undone
// only by hand in its UI, so the caller decides that two issues are one error
// before running this. It refuses issues of different projects.
//
// `SENTRY_AUTH_TOKEN` (`.env.local`, which bun loads): a personal token or an
// internal integration's, with the `event:write` scope. It is never printed,
// and neither is an error body. `SENTRY_ORG` overrides the organization.

const API = "https://sentry.io/api/0";
const DEFAULT_ORG = "filippo-donadoni";
const TIMEOUT_MS = 30_000;
const SHORT_ID = /^[A-Z0-9][A-Z0-9_-]*-[A-Z0-9]+$/;

export interface MergeArgs {
    ids: string[];
    dryRun: boolean;
}

/** The arguments, pure. */
export function parseMergeArgs(
    argv: readonly string[]
): MergeArgs | { error: string } {
    const unknown = argv.find((a) => a.startsWith("-") && a !== "--dry-run");
    if (unknown !== undefined) return { error: `unknown flag ${unknown}` };
    const ids = [
        ...new Set(
            argv.filter((a) => !a.startsWith("-")).map((a) => a.toUpperCase())
        ),
    ];
    const bad = ids.find((id) => !SHORT_ID.test(id));
    if (bad !== undefined)
        return { error: `${JSON.stringify(bad)} is not a Sentry short ID` };
    if (ids.length < 2) return { error: "name at least two different issues" };
    return { ids, dryRun: argv.includes("--dry-run") };
}

/** The token from the environment, or why not. A malformed one is refused here:
 *  `fetch` would quote the whole header in its error. */
export function readToken(
    raw: string | undefined
): { token: string } | { error: string } {
    const token = raw?.trim() ?? "";
    if (token === "")
        return {
            error: "SENTRY_AUTH_TOKEN is not set — add a Sentry token with the event:write scope to .env.local",
        };
    if (!/^[\x21-\x7e]+$/.test(token))
        return {
            error: "SENTRY_AUTH_TOKEN holds a space, a line break or a non-ASCII character",
        };
    return { token };
}

export interface MergeResult {
    /** The issue that survives; null on a dry run (Sentry chooses it). */
    parent: string | null;
    children: string[];
}

export async function mergeSentryIssues(o: {
    ids: readonly string[];
    dryRun: boolean;
    token: string;
    org?: string;
    doFetch?: typeof fetch;
}): Promise<MergeResult> {
    const doFetch = o.doFetch ?? fetch;
    const orgUrl = `${API}/organizations/${encodeURIComponent(o.org ?? DEFAULT_ORG)}`;
    const call = async (url: string, what: string, init: RequestInit = {}) => {
        const res = await doFetch(url, {
            ...init,
            headers: {
                authorization: `Bearer ${o.token}`,
                "content-type": "application/json",
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!res.ok)
            throw new Error(`${what}: Sentry answered HTTP ${res.status}`);
        return res;
    };

    const byGroup = new Map<string, string>();
    let project: string | undefined;
    for (const id of o.ids) {
        const res = await call(`${orgUrl}/shortids/${id}/`, id);
        const row = (await res.json()) as {
            groupId: string;
            projectSlug: string;
        };
        project ??= row.projectSlug;
        if (row.projectSlug !== project)
            throw new Error(
                `${id} belongs to ${row.projectSlug}, the others to ${project}`
            );
        byGroup.set(String(row.groupId), id);
    }
    if (byGroup.size < 2)
        throw new Error("these short IDs already name one issue");
    if (o.dryRun) return { parent: null, children: [...byGroup.values()] };

    const query = new URLSearchParams(
        [...byGroup.keys()].map((g) => ["id", g])
    );
    const res = await call(`${orgUrl}/issues/?${query}`, "merge", {
        method: "PUT",
        body: JSON.stringify({ merge: true }),
    });
    // Sentry answers success when an id is out of scope and mutates nothing,
    // so only the answer's own account of the merge counts.
    const text = await res.text();
    const merge = text
        ? (
              JSON.parse(text) as {
                  merge?: { parent: string; children: string[] };
              }
          ).merge
        : undefined;
    const touched = new Set(
        merge ? [merge.parent, ...merge.children].map(String) : []
    );
    const missing = [...byGroup].filter(([g]) => !touched.has(g));
    if (merge === undefined || missing.length > 0)
        throw new Error(
            `Sentry did not merge ${missing.map(([, id]) => id).join(", ")}`
        );
    return {
        parent: byGroup.get(String(merge.parent)) ?? String(merge.parent),
        children: merge.children.map((g) => byGroup.get(String(g)) ?? g),
    };
}

async function main(): Promise<void> {
    const args = parseMergeArgs(process.argv.slice(2));
    if ("error" in args) {
        console.error(
            `sentry:merge: ${args.error} (usage: sentry:merge <SHORT-ID> <SHORT-ID>… [--dry-run])`
        );
        process.exit(2);
    }
    const auth = readToken(process.env.SENTRY_AUTH_TOKEN);
    if ("error" in auth) {
        console.error(`sentry:merge: ${auth.error}`);
        process.exit(2);
    }
    try {
        const r = await mergeSentryIssues({
            ...args,
            token: auth.token,
            org: process.env.SENTRY_ORG,
        });
        console.log(
            r.parent === null
                ? `sentry:merge: --dry-run — would merge ${r.children.join(", ")}`
                : `sentry:merge: ${r.children.join(", ")} → ${r.parent}`
        );
    } catch (err) {
        console.error(`sentry:merge: ${(err as Error).message}`);
        process.exit(1);
    }
}

if (import.meta.main) await main();
