import { useEffect, useRef, useState } from "react";
import {
    advanceArrival,
    orderNotices,
    type NoticeItem,
} from "~/lib/notice-queue";
import { Panel } from "~/components/ui/panel";
import NoticeRow from "./notice-row";

/** The ONE home of every in-game notice (issue #11644, PRD #11621 § C): a
 *  single column, top-centre under the opponent plate, in a single frame.
 *  Alarms (errors) sit on top and stay until dismissed; news lines stack below
 *  in arrival order and dismiss themselves. Replaces the four anchored zones
 *  (error toast, pile / reveal-summary toast, announcement line inside the
 *  reveal popup). Renders nothing while the queue is empty.
 *
 *  Space / Escape dismiss the oldest news line unless `keysSuppressed` (the
 *  viewer is being prompted — the choice owns the keyboard, issue #3425). The
 *  window CAPTURE phase with stopPropagation keeps the keystroke from also
 *  passing priority (`useControllerActions` listens on the bubble phase). An
 *  alarm never takes a key: it is dismissed on purpose. */
export default function NoticeColumn({
    items,
    keysSuppressed = false,
}: {
    items: readonly NoticeItem[];
    keysSuppressed?: boolean;
}) {
    // Arrival order, tracked during render like the board's other derived
    // notices; `advanceArrival` returns the same array when nothing moved.
    const [arrival, setArrival] = useState<readonly string[]>([]);
    const currentArrival = advanceArrival(arrival, items);
    if (currentArrival !== arrival) setArrival(currentArrival);
    const ordered = orderNotices(items, currentArrival);

    const firstNews = ordered.find((item) => item.kind === "news");
    const dismissRef = useRef<(() => void) | undefined>(undefined);
    useEffect(() => {
        dismissRef.current = firstNews?.onDismiss;
    });
    const listening = !!firstNews && !keysSuppressed;

    useEffect(() => {
        if (!listening) return;
        function onKeyDown(e: KeyboardEvent) {
            if (e.code !== "Space" && e.key !== "Escape") return;
            if (e.repeat) return;
            // An open Focused Choice owns Space (issue #15417): one keystroke
            // answers it, and dismisses no notice behind it.
            if (
                e.code === "Space" &&
                document.querySelector("[data-slot='focused-choice-body']")
            )
                return;
            e.preventDefault();
            e.stopPropagation();
            dismissRef.current?.();
        }
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [listening]);

    if (ordered.length === 0) return null;

    return (
        // Never blocks the board: the wrapper takes no pointer events, only
        // the frame does. Mobile (#1819): capped to the viewport minus 1rem
        // each side below `sm`; content-hugging from `sm` up.
        <div
            data-testid="notice-column"
            className="pointer-events-none fixed left-1/2 top-20 z-modal flex -translate-x-1/2 justify-center max-sm:w-[calc(100vw-2rem)] max-sm:max-w-sm sm:top-24"
        >
            <Panel
                density="compact"
                className="pointer-events-auto w-full min-w-0 max-w-md p-0"
            >
                <ul className="flex flex-col divide-y divide-[var(--hairline)]">
                    {ordered.map((item) => (
                        <NoticeRow key={item.key} item={item} />
                    ))}
                </ul>
            </Panel>
        </div>
    );
}
