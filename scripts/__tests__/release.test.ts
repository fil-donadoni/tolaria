// The release is a fast-forward, a deploy and one check that the app answers
// (ADR 0191 §4, issue #12434): no suite, no health verdict. These tests pin
// the pure parts — the flags, the production URL, the one check, and the
// issue a failure files.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
    APP_MOUNT_MARKER,
    RELEASE_ISSUE_LABELS,
    appAnswerRefusal,
    checkAppAnswers,
    checkLobbyLoads,
    convexUrl,
    lobbyAnswerRefusal,
    parseReleaseArgs,
    productionUrl,
    releaseIssueBody,
    releasePushArgs,
    releaseIssueTitle,
} from "../release";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const PAGE = `<html><body><div ${APP_MOUNT_MARKER}></div></body></html>`;

describe("parseReleaseArgs", () => {
    it("reads --dry-run and --deploy-only", () => {
        expect(parseReleaseArgs([])).toEqual({
            dryRun: false,
            deployOnly: false,
        });
        expect(parseReleaseArgs(["--dry-run", "--deploy-only"])).toEqual({
            dryRun: true,
            deployOnly: true,
        });
    });

    it("reads --pick with its commit, and refuses it without one or beside --deploy-only", () => {
        expect(parseReleaseArgs(["--pick", "abc1234"])).toMatchObject({
            pick: "abc1234",
        });
        expect(parseReleaseArgs(["--pick"])).toHaveProperty("error");
        expect(parseReleaseArgs(["--pick", "--dry-run"])).toHaveProperty(
            "error"
        );
        expect(
            parseReleaseArgs(["--pick", "abc1234", "--deploy-only"])
        ).toHaveProperty("error");
    });

    it("refuses a flag the release no longer has, instead of pushing", () => {
        for (const old of ["--no-fix", "--gate-only", "--sha=abcdef1"])
            expect(parseReleaseArgs([old])).toHaveProperty("error");
    });
});

describe("releasePushArgs", () => {
    it("fast-forwards without the pre-push suite, and never forces", () => {
        const args = releasePushArgs(SHA, "main");
        expect(args).toContain("--no-verify");
        expect(args).toContain(`${SHA}:refs/heads/main`);
        expect(args.some((a) => a.startsWith("--force") || a === "-f")).toBe(
            false
        );
    });
});

describe("productionUrl", () => {
    it("needs PRODUCTION_URL, as an http(s) URL", () => {
        expect(productionUrl(undefined)).toHaveProperty("error");
        expect(productionUrl("  ")).toHaveProperty("error");
        expect(productionUrl("not a url")).toHaveProperty("error");
        expect(productionUrl("ftp://example.com")).toHaveProperty("error");
        expect(productionUrl("https://example.com")).toEqual({
            url: "https://example.com/",
        });
    });
});

describe("appAnswerRefusal", () => {
    it("accepts a 200 carrying the app's mount point", () => {
        expect(appAnswerRefusal({ status: 200, body: PAGE })).toBeNull();
    });

    it("refuses a non-200 and a 200 that is not the app", () => {
        expect(appAnswerRefusal({ status: 500, body: PAGE })).toMatch(/500/);
        expect(appAnswerRefusal({ status: 404, body: PAGE })).toMatch(/404/);
        expect(
            appAnswerRefusal({ status: 200, body: "<html>Vercel error</html>" })
        ).toMatch(/without the app's page/);
    });
});

describe("checkAppAnswers", () => {
    const answer = (status: number, body: string) =>
        vi.fn(async () => new Response(body, { status })) as never;

    it("makes exactly one request and passes on the app's page", async () => {
        const f = answer(200, PAGE);
        expect(await checkAppAnswers("https://x.test/", f)).toBeNull();
        expect(f).toHaveBeenCalledTimes(1);
    });

    it("names an HTTP failure and a network failure", async () => {
        expect(
            await checkAppAnswers("https://x.test/", answer(502, ""))
        ).toMatch(/502/);
        const down = vi.fn(async () => {
            throw new Error("ECONNREFUSED");
        }) as never;
        expect(await checkAppAnswers("https://x.test/", down)).toMatch(
            /ECONNREFUSED/
        );
    });
});

describe("convexUrl", () => {
    it("reads the production deployment URL, or why not", () => {
        expect(convexUrl(undefined)).toHaveProperty("error");
        expect(convexUrl("nope")).toHaveProperty("error");
        expect(convexUrl("https://prod.convex.cloud/")).toEqual({
            url: "https://prod.convex.cloud",
        });
    });
});

describe("lobbyAnswerRefusal", () => {
    const ok = (value: unknown) => JSON.stringify({ status: "success", value });
    it("passes a non-empty list", () => {
        expect(
            lobbyAnswerRefusal({ status: 200, body: ok([{ id: 1 }]) })
        ).toBeNull();
    });
    it("refuses an empty list, an error body and an HTTP failure", () => {
        expect(lobbyAnswerRefusal({ status: 200, body: ok([]) })).toMatch(
            /empty/
        );
        expect(
            lobbyAnswerRefusal({
                status: 200,
                body: JSON.stringify({
                    status: "error",
                    errorMessage: "Function timed out",
                }),
            })
        ).toMatch(/timed out/);
        expect(lobbyAnswerRefusal({ status: 503, body: "" })).toMatch(/503/);
        expect(lobbyAnswerRefusal({ status: 200, body: "<html>" })).toMatch(
            /not JSON/
        );
    });
});

describe("checkLobbyLoads", () => {
    const good = JSON.stringify({ status: "success", value: [{ id: 1 }] });
    const reply = (status: number, body: string) =>
        vi.fn(async () => new Response(body, { status }));
    const opts = { retries: 2, delayMs: 0 };

    it("calls decks:list once, unauthenticated, and passes", async () => {
        const f = reply(200, good);
        expect(
            await checkLobbyLoads("https://p.test", f as never, opts)
        ).toBeNull();
        expect(f).toHaveBeenCalledTimes(1);
        const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe("https://p.test/api/query");
        expect(JSON.parse(String(init.body)).path).toBe("decks:list");
        expect(new Headers(init.headers).has("authorization")).toBe(false);
        expect(init.signal).toBeInstanceOf(AbortSignal);
    });

    it("fails on a persistent error answer", async () => {
        const f = reply(
            200,
            JSON.stringify({ status: "error", errorMessage: "boom" })
        );
        expect(
            await checkLobbyLoads("https://p.test", f as never, opts)
        ).toMatch(/boom/);
        expect(f).toHaveBeenCalledTimes(3);
    });

    it("names a function failure answered as HTTP 560", async () => {
        const f = reply(
            560,
            JSON.stringify({ status: "error", errorMessage: "Too slow" })
        );
        expect(
            await checkLobbyLoads("https://p.test", f as never, opts)
        ).toMatch(/560.*Too slow/);
    });

    it("fails on a persistent empty list", async () => {
        const f = reply(200, JSON.stringify({ status: "success", value: [] }));
        expect(
            await checkLobbyLoads("https://p.test", f as never, opts)
        ).toMatch(/empty/);
    });

    it("fails on a persistent timeout", async () => {
        const f = vi.fn(async () => {
            throw new DOMException("timed out", "TimeoutError");
        });
        expect(
            await checkLobbyLoads("https://p.test", f as never, opts)
        ).toMatch(/timed out/);
        expect(f).toHaveBeenCalledTimes(3);
    });

    it("retries one dropped answer before it counts as red", async () => {
        const f = vi
            .fn()
            .mockRejectedValueOnce(new Error("ECONNRESET"))
            .mockResolvedValueOnce(new Response(good, { status: 200 }));
        expect(
            await checkLobbyLoads("https://p.test", f as never, opts)
        ).toBeNull();
        expect(f).toHaveBeenCalledTimes(2);
    });
});

describe("the issue a failure files", () => {
    it("is one title per release sha, naming the sha, top-of-queue labelled", () => {
        expect(releaseIssueTitle(SHA)).toBe(releaseIssueTitle(SHA));
        expect(releaseIssueTitle(SHA)).toContain(SHA.slice(0, 8));
        expect(releaseIssueTitle(SHA)).not.toBe(
            releaseIssueTitle("f".repeat(40))
        );
        expect(RELEASE_ISSUE_LABELS).toContain("ready-for-agent");
        expect(releaseIssueBody(SHA, "production answered HTTP 502")).toContain(
            SHA
        );
        expect(releaseIssueBody(SHA, "production answered HTTP 502")).toContain(
            "HTTP 502"
        );
    });
});

describe("the release depends on no health verdict", () => {
    it("names no health gate, verdict store or fixer", () => {
        const text = readFileSync(join(__dirname, "..", "release.ts"), "utf8");
        const code = text
            .split("\n")
            .filter((l) => !l.trimStart().startsWith("//"))
            .join("\n");
        expect(code).not.toMatch(
            /health-main|health-verdict|health-fix|verdictStore|--force/
        );
    });

    it("runs on a hosted runner and no lane runner", () => {
        const yml = readFileSync(
            join(__dirname, "..", "..", ".github", "workflows", "release.yml"),
            "utf8"
        );
        expect(yml).toContain("runs-on: ubuntu-24.04");
        expect(yml).not.toMatch(/self-hosted/);
    });
});
