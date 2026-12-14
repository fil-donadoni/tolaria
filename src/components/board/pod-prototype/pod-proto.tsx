// PROTOTYPE (throwaway) — controller pod redesign, `?pod=0|C`.
// Verdict 2026-12-02: layout C (status band on top). This is its second pass:
// tighter band, real icons, labelled service buttons.
// Mounted INSIDE the real pod (absolute, z 45): it covers the pod's own
// content while the real phase/stop panel — a child of the pod at z-sheet 50
// — keeps opening above it.
// Drawn OVER the real pod at its exact rect: every band has a fixed height, so
// the box never changes size between states (no layout shift).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
    Bug,
    ChevronRight,
    FastForward,
    Hand,
    Keyboard,
    Menu,
} from "lucide-react";
import { useGameContext } from "~/hooks/useGameContext";
import { useViewportMode } from "~/hooks/useViewportMode";
import { useGroundProtoParams } from "../board-ground-prototype/ground-proto-params";
import { realPod, realPhaseButton } from "../notice-prototype/notice-anchors";
import {
    startGuide,
    toggle,
    useNoticeState,
} from "../notice-prototype/notice-store";
import { ACCENT, BLOCKING, podView, SELF } from "./pod-model";
import PodTip from "./pod-tip";

const INK = "#14161a";
const SQUARE =
    "flex size-12 shrink-0 items-center justify-center rounded-md border border-[var(--hairline-strong)] bg-white/[0.04] text-text-primary hover:bg-white/10";
const UTIL =
    "flex size-9 items-center justify-center rounded-md text-text-secondary hover:bg-white/10 hover:text-text-primary";

const BAND = {
    waiting: {
        eyebrow: "Waiting",
        bg: "linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.03))",
        fg: "#c9cdd4",
        dot: "#8b919b",
    },
    go: {
        eyebrow: "Your turn",
        bg: "linear-gradient(180deg, rgba(52,211,153,0.26), rgba(52,211,153,0.10))",
        fg: "#eafff6",
        dot: SELF,
    },
    blocked: {
        eyebrow: "The game waits for you",
        bg: `linear-gradient(180deg, #f7c665, ${ACCENT})`,
        fg: INK,
        dot: INK,
    },
} as const;

export default function PodProto() {
    const { pod, plate } = useGroundProtoParams();
    const { allPlayers } = useGameContext();
    const st = useNoticeState();
    // Desktop only (issue #11698): on a phone the Pass button's fixed ancestor
    // is the portrait bar, so the pod drawn over it hid the real phone bar.
    const desktop = useViewportMode() === "desktop";
    const [host, setHost] = useState<HTMLElement | null>(null);
    useEffect(() => {
        const m = () => setHost(realPod());
        const t = window.setTimeout(m, 60);
        window.addEventListener("resize", m);
        return () => {
            window.clearTimeout(t);
            window.removeEventListener("resize", m);
        };
    }, [plate, pod, allPlayers.length]);
    useEffect(() => {
        if (!st.pending) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "c" || e.key === "C") toggle("pending");
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [st.pending]);

    if (!import.meta.env.DEV || pod === "0" || !host || !desktop) return null;

    const v = podView(st);
    const blocking = BLOCKING(v.mode);
    const band = blocking ? BAND.blocked : BAND[v.mode as "waiting" | "go"];
    const act = () => {
        if (v.mode === "collapsed") toggle("pending");
        else if (v.mode === "request") startGuide(null);
    };

    return createPortal(
        <div
            key={v.mode}
            data-pod-proto
            data-mode={v.mode}
            className="absolute inset-0 z-[45] flex flex-col overflow-hidden rounded-lg bg-surface shadow-[0_14px_40px_rgba(0,0,0,0.6)]"
            style={{
                border: `1px solid ${blocking ? ACCENT : "var(--hairline-strong)"}`,
                animation: blocking
                    ? "pod-proto-pulse 700ms ease-out 1"
                    : undefined,
            }}
        >
            <style>{`@keyframes pod-proto-pulse{0%{box-shadow:0 0 0 0 ${ACCENT}}100%{box-shadow:0 0 0 16px transparent}}`}</style>

            {/* status band — fixed height, two lines of message at most */}
            <div
                className="flex h-[76px] shrink-0 flex-col justify-center gap-0.5 px-3.5"
                style={{ background: band.bg, color: band.fg }}
            >
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] opacity-75">
                    <span
                        className="size-1.5 rounded-full"
                        style={{ background: band.dot }}
                    />
                    {band.eyebrow}
                    {v.count && (
                        <span className="ml-auto rounded-full bg-black/20 px-2 py-0.5 text-[11px] tracking-normal">
                            {v.count}
                        </span>
                    )}
                </div>
                <div className="line-clamp-2 text-[17px] font-bold leading-[1.15]">
                    {v.message}
                </div>
            </div>

            {/* phase line + service buttons */}
            <div className="flex h-11 shrink-0 items-center gap-1 border-b border-[var(--hairline)] pl-3.5 pr-1.5">
                <button
                    type="button"
                    onClick={() => realPhaseButton()?.click()}
                    className="flex min-w-0 flex-1 items-center gap-1 text-left text-sm font-semibold text-text-primary"
                >
                    <span className="text-[11px] font-bold uppercase tracking-widest text-text-secondary">
                        T1
                    </span>
                    <span className="truncate">Main Phase 1</span>
                    <ChevronRight className="size-4 shrink-0 text-text-secondary" />
                </button>
                <PodTip tip="Report a bug">
                    <button type="button" className={UTIL}>
                        <Bug className="size-5" />
                    </button>
                </PodTip>
                <PodTip tip="Keyboard shortcuts">
                    <button type="button" className={UTIL}>
                        <Keyboard className="size-5" />
                    </button>
                </PodTip>
                <PodTip tip="Menu">
                    <button type="button" className={UTIL}>
                        <Menu className="size-5" />
                    </button>
                </PodTip>
            </div>

            {/* action row — the primary button never moves */}
            <div className="flex min-h-0 flex-1 items-center gap-2 px-3.5">
                {v.primary ? (
                    <PodTip
                        tip={
                            v.mode === "go"
                                ? "Pass priority · Space"
                                : `${v.primary.label} · ${v.primary.kbd}`
                        }
                        className="min-w-0 flex-1"
                    >
                        <button
                            type="button"
                            disabled={v.primary.disabled}
                            data-pod-primary
                            onClick={act}
                            className="flex h-12 w-full items-center justify-center gap-2 rounded-md text-base font-bold shadow-[inset_0_-2px_0_rgba(0,0,0,0.18)] disabled:opacity-40"
                            style={{
                                background: blocking ? ACCENT : "#efe9dc",
                                color: INK,
                            }}
                        >
                            {v.primary.label}
                            <kbd className="rounded border border-black/30 px-1.5 text-[11px] font-semibold opacity-75">
                                {v.primary.kbd}
                            </kbd>
                        </button>
                    </PodTip>
                ) : (
                    <div className="flex h-12 flex-1 items-center justify-center rounded-md border border-dashed border-[var(--hairline)] text-sm text-text-secondary">
                        Not your move
                    </div>
                )}
                {v.cancel && (
                    <button
                        type="button"
                        onClick={() => startGuide(null)}
                        className="h-12 shrink-0 rounded-md border border-[var(--hairline-strong)] px-4 text-sm font-semibold text-text-primary hover:bg-white/10"
                    >
                        Cancel
                    </button>
                )}
                {v.mode === "go" && (
                    <>
                        <PodTip tip="Pass Turn">
                            <button type="button" className={SQUARE}>
                                <FastForward className="size-5" />
                            </button>
                        </PodTip>
                        <PodTip tip="Pass Until Action">
                            <button type="button" className={SQUARE}>
                                <Hand className="size-5" />
                            </button>
                        </PodTip>
                    </>
                )}
            </div>
        </div>,
        host
    );
}
