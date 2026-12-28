// The Bot trace across a refresh (issue #15034). A refresh is a fresh module
// over the same localStorage: `reload()` imports the store again.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DecisionTrace } from "@convex/gre";
import type { AiTraceSource } from "../trace-store";

const KEY = "tolaria:botTrace:v1";
const TRACE = (chosen: string) =>
    ({ chosen, candidates: [] }) as unknown as DecisionTrace;
const SOURCE = {
    state: { seq: 7 },
    botId: "u-p2",
} as unknown as AiTraceSource;

async function reload() {
    vi.resetModules();
    return {
        ...(await import("../trace-store")),
        ...(await import("../trace-persistence")),
    };
}
const chosen = (page: Awaited<ReturnType<typeof reload>>) =>
    page.getAiTraces().map((r) => r.trace.chosen);

beforeEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
});

describe("the Bot trace across a refresh", () => {
    it("comes back with its positions and its judgements, and later ids land above", async () => {
        const before = await reload();
        before.keepAiTraces("g1");
        before.pushAiTrace(TRACE("a"), "worker", SOURCE);
        before.pushAiTrace(TRACE("b"), "worker");
        const [a] = before.getAiTraces();
        before.markAiTraceJudged(a.id, "Ada");

        const after = await reload();
        after.keepAiTraces("g1");
        expect(chosen(after)).toEqual(["a", "b"]);
        expect(after.getAiTraces()[0].judged?.author).toBe("Ada");
        expect(after.getAiTraceSource(a.id)).toEqual(SOURCE);
        after.pushAiTrace(TRACE("c"), "worker");
        const ids = after.getAiTraces().map((r) => r.id);
        expect(new Set(ids).size).toBe(3);
    });

    it("survives the board leaving the page, which empties the ring", async () => {
        const page = await reload();
        const leave = page.keepAiTraces("g1");
        page.pushAiTrace(TRACE("a"), "worker");
        leave();
        expect(chosen(page)).toEqual([]);
        page.keepAiTraces("g1");
        expect(chosen(page)).toEqual(["a"]);
    });

    it("is removed when a game with another id starts", async () => {
        const page = await reload();
        page.keepAiTraces("g1")();
        const first = page.keepAiTraces("g1");
        page.pushAiTrace(TRACE("a"), "worker");
        first();
        page.keepAiTraces("g2");
        expect(chosen(page)).toEqual([]);
        expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("is removed at the end of the game, and nothing is stored after it", async () => {
        const page = await reload();
        page.keepAiTraces("g1");
        page.pushAiTrace(TRACE("a"), "worker");
        expect(localStorage.getItem(KEY)).not.toBeNull();
        page.forgetStoredAiTraces("g1");
        expect(localStorage.getItem(KEY)).toBeNull();
        // The board that is still open keeps showing it.
        expect(chosen(page)).toEqual(["a"]);
        page.pushAiTrace(TRACE("b"), "worker");
        expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("is removed when a game without a Bot starts, and left alone by its own board", async () => {
        const page = await reload();
        page.keepAiTraces("g1");
        page.pushAiTrace(TRACE("a"), "worker");
        page.dropOtherAiTraces("g1");
        expect(localStorage.getItem(KEY)).not.toBeNull();
        page.dropOtherAiTraces("g2");
        expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("survives another tab's game ending", async () => {
        const page = await reload();
        page.keepAiTraces("g1");
        page.pushAiTrace(TRACE("a"), "worker");
        page.forgetStoredAiTraces("g2");
        expect(localStorage.getItem(KEY)).not.toBeNull();
    });

    it("never fills the storage the sign-in shares", async () => {
        const page = await reload();
        page.keepAiTraces("g1");
        const big = "x".repeat(page.TRACE_STORAGE_MAX_CHARS * 0.6);
        page.pushAiTrace(TRACE("a" + big), "worker");
        page.pushAiTrace(TRACE("b" + big), "worker");
        const { entries } = JSON.parse(localStorage.getItem(KEY)!);
        expect(entries).toHaveLength(1);
        expect(entries[0].record.trace.chosen[0]).toBe("b");
    });

    it("is removed by Clear", async () => {
        const page = await reload();
        page.keepAiTraces("g1");
        page.pushAiTrace(TRACE("a"), "worker");
        page.clearAiTraces();
        expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("ignores text it did not write, and a store from another build", async () => {
        const page = await reload();
        page.keepAiTraces("g1");
        page.pushAiTrace(TRACE("a"), "worker");
        const stored = JSON.parse(localStorage.getItem(KEY)!);
        for (const text of [
            "{not json",
            JSON.stringify({ ...stored, build: "older" }),
            JSON.stringify({ ...stored, entries: [{ record: { id: 1 } }] }),
        ]) {
            localStorage.setItem(KEY, text);
            const after = await reload();
            after.keepAiTraces("g1");
            expect(chosen(after)).toEqual([]);
            expect(localStorage.getItem(KEY)).toBeNull();
        }
    });

    it("over the browser's quota, keeps the newest decisions that fit", async () => {
        const page = await reload();
        page.keepAiTraces("g1");
        const real = localStorage;
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => real.getItem(key),
            removeItem: (key: string) => real.removeItem(key),
            setItem: (key: string, value: string) => {
                if (JSON.parse(value).entries.length > 1)
                    throw new DOMException("full", "QuotaExceededError");
                real.setItem(key, value);
            },
        });
        page.pushAiTrace(TRACE("a"), "worker");
        page.pushAiTrace(TRACE("b"), "worker");
        const { entries } = JSON.parse(localStorage.getItem(KEY)!);
        expect(
            entries.map(
                (e: { record: { trace: DecisionTrace } }) =>
                    e.record.trace.chosen
            )
        ).toEqual(["b"]);
    });
});
