// Issue #11644 — the one notice queue: alarms on top, news by arrival.
import { describe, it, expect } from "vitest";
import {
    advanceArrival,
    orderNotices,
    type NoticeItem,
} from "~/lib/notice-queue";

const item = (key: string, kind: NoticeItem["kind"]): NoticeItem => ({
    key,
    kind,
    message: key,
    onDismiss: () => {},
});

describe("orderNotices", () => {
    it("puts an alarm above news that arrived before it", () => {
        const items = [item("n1", "news"), item("a1", "alarm")];
        const order = orderNotices(items, ["n1", "a1"]).map((i) => i.key);
        expect(order).toEqual(["a1", "n1"]);
    });

    it("orders news oldest to newest by arrival, whatever the input order", () => {
        const items = [item("n2", "news"), item("n1", "news")];
        const order = orderNotices(items, ["n1", "n2"]).map((i) => i.key);
        expect(order).toEqual(["n1", "n2"]);
    });
});

describe("advanceArrival", () => {
    it("appends new keys, drops gone ones, keeps identity when unchanged", () => {
        const first = advanceArrival([], [item("a", "news")]);
        expect(first).toEqual(["a"]);
        expect(advanceArrival(first, [item("a", "news")])).toBe(first);
        expect(
            advanceArrival(first, [item("b", "news"), item("a", "news")])
        ).toEqual(["a", "b"]);
        expect(advanceArrival(["a", "b"], [item("b", "news")])).toEqual(["b"]);
    });
});
