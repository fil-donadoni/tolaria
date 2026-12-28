// PROTOTYPE (throwaway, issue #15005) — the yellow bar that flips `?trace=`.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import {
    setTraceVariant,
    TRACE_VARIANTS,
    useTraceVariant,
    type TraceVariant,
} from "./trace-variant";

export default function TraceSwitcher({
    withAll = false,
}: {
    withAll?: boolean;
}) {
    const current = useTraceVariant();
    useEffect(() => {
        const keys: TraceVariant[] = [
            ...(withAll ? (["all"] as const) : []),
            ...TRACE_VARIANTS.map((v) => v.key),
        ];
        const onKey = (e: KeyboardEvent) => {
            if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
            const el = e.target as HTMLElement | null;
            if (
                el?.closest?.(
                    "input, textarea, [contenteditable], [role=tablist]"
                )
            )
                return;
            const step =
                e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
            if (!step) return;
            const at = Math.max(0, keys.indexOf(current));
            setTraceVariant(keys[(at + step + keys.length) % keys.length]);
            e.preventDefault();
            e.stopPropagation();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [current, withAll]);
    if (!import.meta.env.DEV) return null;
    const items = withAll
        ? [{ key: "all" as const, label: "All" }, ...TRACE_VARIANTS]
        : TRACE_VARIANTS;
    return createPortal(
        <div className="fixed bottom-4 left-1/2 z-[2001] flex -translate-x-1/2 items-center gap-1 rounded-2xl bg-[#ffe45c] px-2 py-1 text-black shadow-[0_4px_18px_rgba(0,0,0,0.6)]">
            <span className="px-1 text-[10px] font-bold tracking-widest uppercase">
                trace ← →
            </span>
            {items.map((v) => (
                <button
                    key={v.key}
                    type="button"
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${v.key === current ? "bg-black text-[#ffe45c]" : "hover:bg-black/10"}`}
                    onClick={() => setTraceVariant(v.key)}
                >
                    {v.label}
                </button>
            ))}
        </div>,
        document.body
    );
}
