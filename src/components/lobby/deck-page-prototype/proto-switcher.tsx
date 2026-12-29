// PROTOTYPE — throwaway. Not part of the design: exempt from the design system.
import { useEffect } from "react";

export default function ProtoSwitcher({
    items,
    current,
    onChange,
}: {
    items: readonly { key: string; name: string }[];
    current: string;
    onChange: (key: string) => void;
}) {
    const at = Math.max(
        0,
        items.findIndex((i) => i.key === current)
    );
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            // An open card preview owns the arrows (Live text / Printed / Rulings).
            if (
                document.querySelector(
                    "[data-card-preview-anchored],[data-inspect-overlay]"
                )
            )
                return;
            if (
                e.target instanceof Element &&
                e.target.closest(
                    "input,textarea,[contenteditable],[role=radio],[role=tab],[role=dialog]"
                )
            )
                return;
            const d = e.key === "ArrowRight" ? 1 : -1;
            onChange(items[(at + d + items.length) % items.length].key);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [at, items, onChange]);
    if (import.meta.env.PROD) return null;
    const go = (d: number) =>
        onChange(items[(at + d + items.length) % items.length].key);
    return (
        <div
            data-proto-switcher
            className="fixed bottom-36 left-1/2 z-modal flex -translate-x-1/2 items-center gap-1 rounded-full bg-fuchsia-600 px-2 py-1 text-sm font-semibold whitespace-nowrap text-white shadow-floating md:bottom-4"
        >
            <button
                className="size-9"
                onClick={() => go(-1)}
                aria-label="Previous variant"
            >
                ←
            </button>
            <span>
                {items[at].key} · {items[at].name}
            </span>
            <button
                className="size-9"
                onClick={() => go(1)}
                aria-label="Next variant"
            >
                →
            </button>
        </div>
    );
}
