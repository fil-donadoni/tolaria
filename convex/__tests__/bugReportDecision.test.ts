// The Bot decision of an anomaly report (issue #15034): stored beside the
// report row, read back by the detail reads, never in the public issue.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    BOT_DECISION_MAX_BYTES,
    boundedBotDecision,
} from "../bugReportConsent";
import { createReportRow, getReport, submitBugReport } from "../bugReports";
import { makeInMemoryDb } from "./fixtures/inMemoryDb.fixture";

type Handler = { _handler: (ctx: unknown, args: unknown) => Promise<unknown> };
const run = (fn: unknown, ctx: unknown, args: unknown) =>
    (fn as Handler)._handler(ctx, args);

const DECISION = {
    log: "Bot decision: SECRET-LOG",
    seq: 7,
    position: '{"state":"SECRET-HAND"}',
};
const REPORT = { name: "Ada", email: "a@b.c", description: "odd play" };

describe("the decision's own row", () => {
    it("is written with the report, off the report row, and read back with it", async () => {
        const db = makeInMemoryDb({
            users: [{ _id: "u1" }],
            bugReports: [],
            bugReportDecisions: [],
        });
        const ctx = {
            ...db.ctx,
            auth: { getUserIdentity: async () => ({ subject: "u1|s" }) },
        };
        const reportId = await run(createReportRow, ctx, {
            ...REPORT,
            botDecision: DECISION,
        });
        expect(db.tables.bugReports[0]).not.toHaveProperty("botDecision");
        expect(db.tables.bugReportDecisions).toHaveLength(1);
        expect(await run(getReport, ctx, { reportId })).toMatchObject({
            description: "odd play",
            botDecision: DECISION,
        });
    });

    it("is absent from a report about anything else", async () => {
        const db = makeInMemoryDb({
            users: [{ _id: "u1" }],
            bugReports: [],
            bugReportDecisions: [],
        });
        const ctx = {
            ...db.ctx,
            auth: { getUserIdentity: async () => ({ subject: "u1|s" }) },
        };
        await run(createReportRow, ctx, REPORT);
        expect(db.tables.bugReportDecisions).toEqual([]);
    });
});

describe("submitBugReport with a decision", () => {
    let posted: string;
    const mutations: Record<string, unknown>[] = [];
    const ctx = {
        auth: { getUserIdentity: async () => ({ subject: "u1|s" }) },
        runQuery: async () => null,
        runMutation: async (_ref: unknown, args: Record<string, unknown>) => {
            mutations.push(args);
            return "report-1";
        },
        scheduler: { runAfter: async () => undefined },
    };
    beforeEach(() => {
        mutations.length = 0;
        vi.stubEnv("GITHUB_TOKEN", "t");
        vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
            posted = init.body;
            return {
                ok: true,
                json: async () => ({ html_url: "https://x/1", number: 1 }),
            };
        });
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it("stores it privately; the public issue carries only the command that reads it", async () => {
        await run(submitBugReport, ctx, {
            ...REPORT,
            diagnosticsConsent: true,
            botDecision: DECISION,
        });
        expect(mutations[0].botDecision).toEqual(DECISION);
        expect(posted).toContain(
            "bun run bug-report:pull report-1 --prod --decision"
        );
        expect(posted).not.toContain("SECRET");
    });

    it("drops it when the reporter declined, and the issue names none", async () => {
        await run(submitBugReport, ctx, {
            ...REPORT,
            diagnosticsConsent: false,
            botDecision: DECISION,
        });
        expect(mutations[0].botDecision).toBeUndefined();
        expect(posted).not.toContain("--decision");
    });
});

describe("boundedBotDecision", () => {
    const bytes = (d: object) => new TextEncoder().encode(JSON.stringify(d));

    it("returns a decision that fits as it is", () => {
        expect(boundedBotDecision(DECISION)).toBe(DECISION);
    });

    it("drops the position first and says so in the log", () => {
        const out = boundedBotDecision({
            ...DECISION,
            position: "x".repeat(BOT_DECISION_MAX_BYTES),
        });
        expect(out.position).toBeUndefined();
        expect(out.seq).toBe(7);
        expect(out.log).toContain("SECRET-LOG");
        expect(out.log).toContain("position left out");
    });

    it("cuts a log too large on its own, multi-byte text included", () => {
        const out = boundedBotDecision({
            log: "→".repeat(BOT_DECISION_MAX_BYTES),
        });
        expect(bytes(out).length).toBeLessThan(BOT_DECISION_MAX_BYTES + 1000);
        expect(out.log).toContain("[cut:");
    });
});
