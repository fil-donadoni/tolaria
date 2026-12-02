// PROTOTYPE (throwaway) — floating switcher, dev builds only.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import {
    ART_COUNT,
    GROUND_VARIANTS,
    INTENSITIES,
    setGroundParams,
    useGroundProtoParams,
} from "./ground-proto-params";

function isTyping(target: EventTarget | null) {
    const el = target as HTMLElement | null;
    return Boolean(el?.closest("input, textarea, select, [contenteditable]"));
}

export default function GroundProtoSwitcher() {
    const { ground, art, intensity } = useGroundProtoParams();
    const index = GROUND_VARIANTS.findIndex((v) => v.key === ground);
    const usesArt = ground === "A" || ground === "C";

    const cycle = (delta: number) => {
        const n = GROUND_VARIANTS.length;
        setGroundParams({
            ground: GROUND_VARIANTS[(index + delta + n) % n].key,
        });
    };
    const cycleArt = (delta: number) =>
        setGroundParams({
            art: ((art - 1 + delta + ART_COUNT) % ART_COUNT) + 1,
        });
    const cycleIntensity = () => {
        const i = INTENSITIES.indexOf(
            intensity as (typeof INTENSITIES)[number]
        );
        setGroundParams({
            intensity: INTENSITIES[(i + 1) % INTENSITIES.length],
        });
    };

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey)
                return;
            // Shift+arrows so the board's own arrow/hotkeys stay untouched.
            if (!e.shiftKey) return;
            if (e.key === "ArrowLeft") cycle(-1);
            else if (e.key === "ArrowRight") cycle(1);
            else if (e.key === "ArrowUp") cycleArt(1);
            else if (e.key === "ArrowDown") cycleArt(-1);
            else return;
            e.preventDefault();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });

    if (!import.meta.env.DEV) return null;

    const btn =
        "rounded-full px-2.5 py-1 text-xs font-semibold hover:bg-black/10";
    return createPortal(
        <div
            data-ground-proto-switcher
            className="fixed left-3 top-2 z-[2000] flex items-center gap-1 rounded-full bg-[#ffe45c] px-2 py-1 text-black shadow-[0_4px_18px_rgba(0,0,0,0.6)]"
        >
            <span className="px-1 text-[10px] font-bold uppercase tracking-widest">
                proto · ground
            </span>
            <button type="button" className={btn} onClick={() => cycle(-1)}>
                ←
            </button>
            <span className="min-w-[17rem] text-center text-xs font-semibold">
                {ground} · {GROUND_VARIANTS[index].name}
            </span>
            <button type="button" className={btn} onClick={() => cycle(1)}>
                →
            </button>
            <button
                type="button"
                className={btn}
                disabled={!usesArt}
                style={{ opacity: usesArt ? 1 : 0.35 }}
                onClick={() => cycleArt(1)}
            >
                art {art}/{ART_COUNT}
            </button>
            <button type="button" className={btn} onClick={cycleIntensity}>
                intensity ×{intensity}
            </button>
        </div>,
        document.body
    );
}
