// `bun run sentry:merge` (issue #15700): the Sentry MCP finds duplicate issues
// and cannot merge them; this is the one write it lacks.
import { describe, expect, it, vi } from "vitest";
import { mergeSentryIssues, parseMergeArgs, readToken } from "../sentry-merge";

const TOKEN = "secret-token";

/** A fake Sentry: short IDs resolve to `groups`, the merge answers `merged`. */
function sentry(
    groups: Record<string, { groupId: string; projectSlug: string }>,
    merged: { status: number; body: string } = {
        status: 200,
        body: JSON.stringify({ merge: { parent: "1", children: ["2"] } }),
    }
) {
    return vi.fn(async (input: string, init?: RequestInit) => {
        const url = new URL(input);
        const short = /\/shortids\/([^/]+)\/$/.exec(url.pathname)?.[1];
        if (init?.method === "PUT")
            return new Response(merged.status === 204 ? null : merged.body, {
                status: merged.status,
            });
        const g = short === undefined ? undefined : groups[short];
        return g
            ? new Response(JSON.stringify(g), { status: 200 })
            : new Response("{}", { status: 404 });
    });
}

const GROUPS = {
    "TOLARIA-1": { groupId: "1", projectSlug: "tolaria" },
    "TOLARIA-2": { groupId: "2", projectSlug: "tolaria" },
    "OTHER-3": { groupId: "3", projectSlug: "other" },
};

const run = (ids: string[], f: ReturnType<typeof sentry>, dryRun = false) =>
    mergeSentryIssues({ ids, dryRun, token: TOKEN, doFetch: f as never });

const puts = (f: ReturnType<typeof sentry>) =>
    f.mock.calls.filter(([, init]) => init?.method === "PUT");

describe("parseMergeArgs", () => {
    it("reads short IDs, upper-cased and deduplicated, and --dry-run", () => {
        expect(
            parseMergeArgs(["tolaria-1", "TOLARIA-2", "TOLARIA-1", "--dry-run"])
        ).toEqual({ ids: ["TOLARIA-1", "TOLARIA-2"], dryRun: true });
    });

    it("refuses fewer than two issues, a bad ID and an unknown flag", () => {
        expect(parseMergeArgs(["TOLARIA-1", "TOLARIA-1"])).toHaveProperty(
            "error"
        );
        expect(parseMergeArgs(["TOLARIA-1", "../x"])).toHaveProperty("error");
        expect(
            parseMergeArgs(["TOLARIA-1", "TOLARIA-2", "--force"])
        ).toHaveProperty("error");
    });
});

describe("readToken", () => {
    it("trims a token, and refuses a malformed one without quoting it", () => {
        expect(readToken(` ${TOKEN}\n`)).toEqual({ token: TOKEN });
        expect(readToken(undefined)).toHaveProperty("error");
        // `fetch` quotes the whole header when a character is not allowed.
        for (const bad of ["sec\nret", "secrèt", "sec ret"]) {
            const r = readToken(bad);
            expect(r).toHaveProperty("error");
            expect(JSON.stringify(r)).not.toContain("sec");
        }
    });
});

describe("mergeSentryIssues", () => {
    it("merges by numeric id and names the surviving issue", async () => {
        const f = sentry(GROUPS);
        expect(await run(["TOLARIA-1", "TOLARIA-2"], f)).toEqual({
            parent: "TOLARIA-1",
            children: ["TOLARIA-2"],
        });
        const [[input, init]] = puts(f);
        expect(new URL(input).searchParams.getAll("id")).toEqual(["1", "2"]);
        expect(JSON.parse(String(init?.body))).toEqual({ merge: true });
    });

    it("writes nothing on a dry run", async () => {
        const f = sentry(GROUPS);
        await run(["TOLARIA-1", "TOLARIA-2"], f, true);
        expect(puts(f)).toHaveLength(0);
    });

    it("refuses issues of different projects, and an unknown one, before any write", async () => {
        for (const other of ["OTHER-3", "TOLARIA-9"]) {
            const f = sentry(GROUPS);
            await expect(run(["TOLARIA-1", other], f)).rejects.toThrow(other);
            expect(puts(f)).toHaveLength(0);
        }
    });

    it("does not report a merge Sentry did not make", async () => {
        // Sentry answers success when an id is out of scope, mutating nothing.
        for (const answer of [
            { status: 204, body: "" },
            { status: 200, body: "{}" },
            {
                status: 200,
                body: JSON.stringify({ merge: { parent: "1", children: [] } }),
            },
        ])
            await expect(
                run(["TOLARIA-1", "TOLARIA-2"], sentry(GROUPS, answer))
            ).rejects.toThrow(/did not merge/);
    });

    it("names a refused token without printing it", async () => {
        const f = sentry(GROUPS, { status: 403, body: `bad ${TOKEN}` });
        const err = await run(["TOLARIA-1", "TOLARIA-2"], f).catch(
            (e: Error) => e.message
        );
        expect(err).toMatch(/403/);
        expect(err).not.toContain(TOKEN);
    });
});
