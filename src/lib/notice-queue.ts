// Issue #11644 (PRD #11621 § C) — the one queue behind every in-game notice.
// Two kinds share one column: an ALARM (an error the player must act on or
// dismiss) is sticky and sits above; NEWS (a confirmation of something that
// already happened) times out by itself and stacks in arrival order below.
import type { ReactNode } from "react";

/** How long a news line stays up when its source names no duration. */
export const NOTICE_NEWS_MS = 5000;

export type NoticeKind = "alarm" | "news";

export type NoticeItem = {
    /** Identity of the notice — a news timer restarts per key. */
    key: string;
    kind: NoticeKind;
    /** Text of the notice; `{T}` / `{1}` / `{G}` render as symbols. */
    message: string;
    /** News only: ms before it dismisses itself ({@link NOTICE_NEWS_MS}). */
    durationMs?: number;
    /** An action beside the text (the alarm's Copy button). */
    trailing?: ReactNode;
    onDismiss: () => void;
};

/** The column's display order: every alarm first (sticky, never buried), then
 *  news oldest to newest by first appearance in `arrival` (a key list the
 *  caller keeps; a key it has not seen yet sorts after the known ones).
 *  Alarms keep their given order. */
export function orderNotices(
    items: readonly NoticeItem[],
    arrival: readonly string[]
): NoticeItem[] {
    const rank = (item: NoticeItem) => {
        const at = arrival.indexOf(item.key);
        return at === -1 ? arrival.length : at;
    };
    const alarms = items.filter((item) => item.kind === "alarm");
    const news = items
        .filter((item) => item.kind === "news")
        .sort((a, b) => rank(a) - rank(b));
    return [...alarms, ...news];
}

/** `arrival` extended with every key of `items` it has not seen, and trimmed
 *  of keys no longer shown. Returns `arrival` itself when nothing changed. */
export function advanceArrival(
    arrival: readonly string[],
    items: readonly NoticeItem[]
): readonly string[] {
    const live = new Set(items.map((item) => item.key));
    const kept = arrival.filter((key) => live.has(key));
    const added = items
        .map((item) => item.key)
        .filter((key) => !kept.includes(key));
    if (added.length === 0 && kept.length === arrival.length) return arrival;
    return [...kept, ...added];
}
