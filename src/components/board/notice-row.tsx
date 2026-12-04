import { useEffect } from "react";
import { X } from "lucide-react";
import { Button } from "~/components/ui/button";
import { withSymbols } from "~/lib/oracle-text";
import { NOTICE_NEWS_MS, type NoticeItem } from "~/lib/notice-queue";

/** One line of the notice column (issue #11644). An alarm is `role="alert"`,
 *  carries its action and stays until dismissed; news is a polite
 *  `role="status"` that dismisses itself after its duration — the timer
 *  restarts per notice key, so two notices reading the same text each get
 *  their full time. */
export default function NoticeRow({ item }: { item: NoticeItem }) {
    const alarm = item.kind === "alarm";
    const durationMs = item.durationMs ?? NOTICE_NEWS_MS;

    useEffect(() => {
        if (alarm) return;
        const timer = setTimeout(item.onDismiss, durationMs);
        return () => clearTimeout(timer);
        // onDismiss is a fresh closure every render; the timer is per notice.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [alarm, item.key, durationMs]);

    return (
        <li data-testid="notice-row" data-kind={item.kind}>
            <div
                role={alarm ? "alert" : "status"}
                aria-live={alarm ? "assertive" : "polite"}
                className="flex min-w-0 items-center gap-2 px-2 py-1.5 sm:gap-3 sm:px-3 sm:py-2"
            >
                <span
                    aria-hidden
                    className={`size-2 shrink-0 rounded-full ${alarm ? "bg-danger-strong" : "bg-success-strong"}`}
                />
                <p
                    className={`min-w-0 flex-1 line-clamp-3 text-xs sm:text-sm ${alarm ? "text-display text-danger-strong" : "text-text"}`}
                >
                    {withSymbols(item.message)}
                </p>
                {item.trailing}
                <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={item.onDismiss}
                    aria-label={alarm ? "Dismiss error" : "Dismiss notice"}
                    className="min-h-[max(var(--touch-min),1.5rem)] min-w-[max(var(--touch-min),1.5rem)] px-1"
                >
                    <X aria-hidden className="size-4" />
                </Button>
            </div>
        </li>
    );
}
