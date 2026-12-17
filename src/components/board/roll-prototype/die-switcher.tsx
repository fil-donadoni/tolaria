// PROTOTYPE (throwaway, issue #11680) — the yellow bar that flips `?die=`.
// ← / → change the die, R rolls again.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import {
    cycleDieVariant,
    DIE_VARIANTS,
    setDieVariant,
    useDieVariant,
} from "./die-variant";

type DieSwitcherProps = { onRoll: () => void };

export default function DieSwitcher({ onRoll }: DieSwitcherProps) {
    const die = useDieVariant();
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
            if (e.key === "ArrowLeft") cycleDieVariant(-1);
            else if (e.key === "ArrowRight") cycleDieVariant(1);
            else if (e.key === "r") onRoll();
            else return;
            e.preventDefault();
            e.stopPropagation();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [onRoll]);
    const btn =
        "whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold";
    return createPortal(
        <div
            data-die-switcher
            onClick={(e) => e.stopPropagation()}
            className="fixed bottom-4 left-1/2 z-[2001] flex max-w-[96vw] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-2xl bg-[#ffe45c] px-2 py-1 text-black shadow-[0_4px_18px_rgba(0,0,0,0.6)]"
        >
            <span className="px-1 text-[10px] font-bold uppercase tracking-widest">
                die ← →
            </span>
            {DIE_VARIANTS.map((v) => (
                <button
                    key={v.key}
                    type="button"
                    className={`${btn} ${v.key === die ? "bg-black text-[#ffe45c]" : "hover:bg-black/10"}`}
                    onClick={() => setDieVariant(v.key)}
                >
                    {v.label}
                </button>
            ))}
            <button
                type="button"
                className={`${btn} hover:bg-black/10`}
                onClick={onRoll}
            >
                roll again (R)
            </button>
        </div>,
        document.body
    );
}
