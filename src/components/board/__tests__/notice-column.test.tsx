// Issue #11644 — the one notice column: one position, one frame, alarms
// sticky on top, news self-dismissing, brace tokens drawn as symbols.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
    render,
    screen,
    fireEvent,
    cleanup,
    act,
} from "@testing-library/react";
import NoticeColumn from "../notice-column";
import { NOTICE_NEWS_MS, type NoticeItem } from "~/lib/notice-queue";

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const news = (key: string, over: Partial<NoticeItem> = {}): NoticeItem => ({
    key,
    kind: "news",
    message: `news ${key}`,
    onDismiss: () => {},
    ...over,
});
const alarm = (key: string, over: Partial<NoticeItem> = {}): NoticeItem => ({
    key,
    kind: "alarm",
    message: `alarm ${key}`,
    onDismiss: () => {},
    ...over,
});

describe("NoticeColumn (issue #11644)", () => {
    it("renders nothing for an empty queue", () => {
        const { container } = render(<NoticeColumn items={[]} />);
        expect(container.firstChild).toBeNull();
    });

    it("anchors one column top-centre, taking no pointer events itself", () => {
        render(<NoticeColumn items={[news("a")]} />);
        const col = screen.getByTestId("notice-column");
        expect(col.className).toContain("fixed");
        expect(col.className).toContain("left-1/2");
        expect(col.className).toContain("-translate-x-1/2");
        expect(col.className).toContain("top-");
        expect(col.className).not.toContain("bottom-");
        expect(col.className).toContain("pointer-events-none");
    });

    it("lists an alarm above news that arrived earlier, in one frame", () => {
        const { rerender } = render(<NoticeColumn items={[news("a")]} />);
        rerender(<NoticeColumn items={[news("a"), alarm("e")]} />);
        const rows = screen.getAllByTestId("notice-row");
        expect(rows.map((r) => r.getAttribute("data-kind"))).toEqual([
            "alarm",
            "news",
        ]);
        expect(screen.getAllByRole("list")).toHaveLength(1);
        expect(screen.getByRole("alert").textContent).toContain("alarm e");
    });

    it("keeps news in arrival order", () => {
        const { rerender } = render(<NoticeColumn items={[news("a")]} />);
        rerender(<NoticeColumn items={[news("b"), news("a")]} />);
        const text = screen
            .getAllByTestId("notice-row")
            .map((r) => r.textContent);
        expect(text[0]).toContain("news a");
        expect(text[1]).toContain("news b");
    });

    it("news dismisses itself after its duration; an alarm never does", () => {
        vi.useFakeTimers();
        const onNews = vi.fn();
        const onAlarm = vi.fn();
        render(
            <NoticeColumn
                items={[
                    news("a", { onDismiss: onNews }),
                    alarm("e", { onDismiss: onAlarm }),
                ]}
            />
        );
        act(() => {
            vi.advanceTimersByTime(NOTICE_NEWS_MS - 1);
        });
        expect(onNews).not.toHaveBeenCalled();
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(onNews).toHaveBeenCalledTimes(1);
        act(() => {
            vi.advanceTimersByTime(60_000);
        });
        expect(onAlarm).not.toHaveBeenCalled();
    });

    it("dismisses on the × of each row", () => {
        const onNews = vi.fn();
        const onAlarm = vi.fn();
        render(
            <NoticeColumn
                items={[
                    news("a", { onDismiss: onNews }),
                    alarm("e", { onDismiss: onAlarm }),
                ]}
            />
        );
        fireEvent.click(screen.getByLabelText("Dismiss notice"));
        fireEvent.click(screen.getByLabelText("Dismiss error"));
        expect(onNews).toHaveBeenCalledTimes(1);
        expect(onAlarm).toHaveBeenCalledTimes(1);
    });

    it("Space dismisses the oldest news and swallows the keystroke, never an alarm", () => {
        const passSpy = vi.fn();
        window.addEventListener("keydown", passSpy);
        const onNews = vi.fn();
        const onAlarm = vi.fn();
        render(
            <NoticeColumn
                items={[
                    news("a", { onDismiss: onNews }),
                    alarm("e", { onDismiss: onAlarm }),
                ]}
            />
        );
        fireEvent.keyDown(document.body, { code: "Space", key: " " });
        expect(onNews).toHaveBeenCalledTimes(1);
        expect(onAlarm).not.toHaveBeenCalled();
        expect(passSpy).not.toHaveBeenCalled();
        window.removeEventListener("keydown", passSpy);
    });

    it("leaves keys alone for a prompted viewer or an alarm-only queue", () => {
        const onNews = vi.fn();
        const { rerender } = render(
            <NoticeColumn
                items={[news("a", { onDismiss: onNews })]}
                keysSuppressed
            />
        );
        fireEvent.keyDown(document.body, { code: "Space", key: " " });
        expect(onNews).not.toHaveBeenCalled();
        const onAlarm = vi.fn();
        rerender(<NoticeColumn items={[alarm("e", { onDismiss: onAlarm })]} />);
        fireEvent.keyDown(document.body, { key: "Escape" });
        expect(onAlarm).not.toHaveBeenCalled();
    });

    it("renders brace tokens as symbols and keeps a public card list intact", () => {
        render(
            <NoticeColumn
                items={[
                    news("a", {
                        message:
                            "Alice surveilled 3: 2 into the graveyard (Island, Forest), 1 on top. {T}: add {G}{1}",
                    }),
                ]}
            />
        );
        const row = screen.getByTestId("notice-row");
        expect(row.textContent).toContain("(Island, Forest)");
        expect(row.querySelectorAll("img[data-symbol]")).toHaveLength(3);
        expect(row.textContent).not.toContain("{T}");
    });

    it("shows a row's trailing action", () => {
        render(
            <NoticeColumn
                items={[alarm("e", { trailing: <button>Copy</button> })]}
            />
        );
        expect(screen.getByText("Copy")).toBeTruthy();
    });

    it("leaves Space to an open Focused Choice (issue #15417)", () => {
        const onDismiss = vi.fn();
        const body = document.createElement("div");
        body.dataset.slot = "focused-choice-body";
        document.body.append(body);
        render(<NoticeColumn items={[news("a", { onDismiss })]} />);
        fireEvent.keyDown(document.body, { code: "Space", key: " " });
        expect(onDismiss).not.toHaveBeenCalled();
        body.remove();
        fireEvent.keyDown(document.body, { code: "Space", key: " " });
        expect(onDismiss).toHaveBeenCalledTimes(1);
    });
});
