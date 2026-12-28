// PROTOTYPE (throwaway, issue #15005) — round two. The layout is settled (C,
// list + detail); what is open is how the Playbook's gaps are drawn:
// `?trace=1|2|3|4`, in the debug sheet and on `/admin/design-system?trace=1`.
import { useSyncExternalStore } from "react";

export type TraceVariant = "1" | "2" | "3" | "4";
export const TRACE_VARIANTS: { key: TraceVariant; label: string }[] = [
    { key: "1", label: "1 · Ruler" },
    { key: "2", label: "2 · Ladder" },
    { key: "3", label: "3 · Gap bars" },
    { key: "4", label: "4 · Podium" },
];
const EVENT = "trace-variant";

export function readTraceVariant(): TraceVariant {
    const v = new URLSearchParams(window.location.search).get("trace");
    return TRACE_VARIANTS.find((t) => t.key === v)?.key ?? "2";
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
