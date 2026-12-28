// PROTOTYPE (throwaway, issue #15005) — which Bot trace layout is on screen.
// Three variants of the Bot trace box, switchable via `?trace=A|B|C`, in the
// debug sheet of a vs-AI game and on `/admin/design-system?trace=all`.
import { useSyncExternalStore } from "react";

export type TraceVariant = "A" | "B" | "C" | "all";
export const TRACE_VARIANTS: { key: TraceVariant; label: string }[] = [
    { key: "A", label: "A · Card" },
    { key: "B", label: "B · Side by side" },
    { key: "C", label: "C · List + detail" },
];
const EVENT = "trace-variant";

export function readTraceVariant(): TraceVariant {
    const v = new URLSearchParams(window.location.search).get("trace");
    return v === "B" || v === "C" || v === "all" ? v : "A";
}
export function setTraceVariant(v: TraceVariant): void {
    const url = new URL(window.location.href);
    url.searchParams.set("trace", v);
    window.history.replaceState(window.history.state, "", url);
    window.dispatchEvent(new Event(EVENT));
}
export function useTraceVariant(): TraceVariant {
    return useSyncExternalStore((cb) => {
        window.addEventListener(EVENT, cb);
        return () => window.removeEventListener(EVENT, cb);
    }, readTraceVariant);
}
