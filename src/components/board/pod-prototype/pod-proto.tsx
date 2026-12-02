// PROTOTYPE (throwaway) — controller pod redesign, `?pod=0|A|B|C`.
// Drawn OVER the real pod at its exact rect: the box never changes size
// between states (no layout shift) — every band has a fixed height.
//   A  three bands: context line / message / action. State = frame intensity.
//   B  the button is the box: one huge primary; message as its caption.
//   C  status band: a coloured band on top carries the message and grows the
//      loudest when the game is blocked on you.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useGameContext } from "~/hooks/useGameContext";
import { useGroundProtoParams } from "../board-ground-prototype/ground-proto-params";
import { measureAnchors } from "../notice-prototype/notice-anchors";
import {
    startGuide,
    toggle,
    useNoticeState,
} from "../notice-prototype/notice-store";
import { ACCENT, BLOCKING, podView, SELF } from "./pod-model";
import PodTip from "./pod-tip";

const KBD =
    "rounded border border-current/40 px-1.5 text-[11px] font-semibold opacity-80";
const ROUND =
    "flex size-11 shrink-0 items-center justify-center rounded-full border border-[var(--hairline-strong)] text-base text-text-primary hover:bg-white/10";
const UTIL =
    "flex h-7 w-9 items-center justify-center rounded-sm border border-[var(--hairline)] text-xs text-text-secondary hover:bg-white/10";

export default function PodProto() {
    const { pod, plate } = useGroundProtoParams();
    const { allPlayers } = useGameContext();
    const st = useNoticeState();
    const [rect, setRect] = useState<DOMRect | null>(null);
    useEffect(() => {
        const m = () => setRect(measureAnchors().pod);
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

    if (!import.meta.env.DEV || pod === "0" || !rect) return null;

    const v = podView(st);
    const blocking = BLOCKING(v.mode);
    const act = () => {
        if (v.mode === "collapsed") toggle("pending");
        else if (v.mode === "request") startGuide(null);
    };
    const tone = blocking ? ACCENT : v.mode === "go" ? SELF : "#6b7280";

    const context = (
        <button
            type="button"
            className="flex w-full items-center gap-2 text-left text-[11px] font-semibold uppercase tracking-widest text-text-secondary"
        >
            <span
                className="size-2 rounded-full"
                style={{ background: tone }}
            />
            Your turn · T1 · Main 1<span className="ml-auto text-sm">›</span>
        </button>
    );
    const utils = (
        <div className="flex gap-1.5">
            <span className={UTIL}>⚙</span>
            <span className={UTIL}>⌨</span>
            <span className={UTIL}>≡</span>
        </div>
    );
    // the two pass shortcuts exist only on your priority; their slot stays
    // reserved in every state so nothing moves
    const extras = (
        <div
            className="flex shrink-0 gap-2"
            style={{ visibility: v.mode === "go" ? "visible" : "hidden" }}
        >
            <PodTip tip="Pass until end of turn · Shift+Space">
                <button type="button" className={ROUND}>
                    »
                </button>
            </PodTip>
            <PodTip tip="Stop: hold priority at every step · S">
                <button type="button" className={ROUND}>
                    ✋
                </button>
            </PodTip>
        </div>
    );
    const cancel = v.cancel && (
        <button
            type="button"
            onClick={() => startGuide(null)}
            className="h-full shrink-0 rounded-sm border border-[var(--hairline-strong)] px-4 text-sm font-semibold text-text-primary hover:bg-white/10"
        >
            Cancel
        </button>
    );
    const primary = (cls: string) =>
        v.primary ? (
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
                    onClick={act}
                    className={`flex w-full items-center justify-center gap-2 rounded-sm font-bold disabled:opacity-40 ${cls}`}
                    style={{
                        background: blocking ? ACCENT : "#efe9dc",
                        color: "#14161a",
                    }}
                >
                    {v.primary.label}
                    <kbd className={KBD}>{v.primary.kbd}</kbd>
                </button>
            </PodTip>
        ) : (
            <div
                className={`flex flex-1 items-center justify-center rounded-sm border border-dashed border-[var(--hairline)] text-sm text-text-secondary ${cls}`}
            >
                Not your move
            </div>
        );

    const frame = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
    };
    const shell =
        "fixed z-[1900] flex flex-col overflow-hidden rounded-sm bg-surface";
    const pulse = blocking ? "pod-proto-pulse 700ms ease-out 1" : undefined;
    const css = (
        <style>{`@keyframes pod-proto-pulse{0%{box-shadow:0 0 0 0 ${ACCENT}}100%{box-shadow:0 0 0 14px transparent}}`}</style>
    );

    let body;
    if (pod === "A")
        body = (
            <div
                key={v.mode}
                data-pod-proto
                className={`${shell} gap-3 p-4`}
                style={{
                    ...frame,
                    border: `${blocking ? 2 : 1}px solid ${blocking ? ACCENT : "var(--hairline-strong)"}`,
                    opacity: v.mode === "waiting" ? 0.82 : 1,
                    animation: pulse,
                }}
            >
                {context}
                <div className="flex min-h-0 flex-1 flex-col justify-center">
                    <div
                        className={`font-semibold leading-tight text-text-primary ${blocking ? "text-xl" : "text-base"}`}
                    >
                        {v.message}
                    </div>
                    <div
                        className="mt-1 h-5 text-sm font-bold"
                        style={{ color: ACCENT }}
                    >
                        {v.count}
                    </div>
                </div>
                <div className="flex h-12 items-stretch gap-2">
                    {primary("h-full text-base")}
                    {cancel}
                    {!v.cancel && extras}
                </div>
                {utils}
            </div>
        );
    else if (pod === "B")
        body = (
            <div
                key={v.mode}
                data-pod-proto
                className={`${shell} gap-2 p-3`}
                style={{
                    ...frame,
                    border: "1px solid var(--hairline-strong)",
                    animation: pulse,
                }}
            >
                <div className="flex items-center justify-between">
                    <div className="flex gap-1">
                        {["Beg", "M1", "Cmb", "M2", "End"].map((p, i) => (
                            <span
                                key={p}
                                className="rounded-sm px-1.5 py-0.5 text-[10px] font-bold uppercase"
                                style={{
                                    background:
                                        i === 1 ? "#efe9dc" : "transparent",
                                    color: i === 1 ? "#14161a" : "#8b919b",
                                }}
                            >
                                {p}
                            </span>
                        ))}
                    </div>
                    {utils}
                </div>
                <div
                    className="h-5 truncate text-sm font-semibold"
                    style={{ color: blocking ? ACCENT : "#c9cdd4" }}
                >
                    {v.message}
                    {v.count && ` · ${v.count}`}
                </div>
                <div className="flex min-h-0 flex-1 items-stretch gap-2">
                    {primary("h-full text-2xl")}
                    {cancel}
                </div>
                <div className="flex h-11 items-center justify-end">
                    {extras}
                </div>
            </div>
        );
    else
        body = (
            <div
                key={v.mode}
                data-pod-proto
                className={shell}
                style={{
                    ...frame,
                    border: `1px solid ${blocking ? ACCENT : "var(--hairline-strong)"}`,
                    animation: pulse,
                }}
            >
                <div
                    className="flex h-[46%] shrink-0 flex-col justify-center px-4"
                    style={{
                        background: blocking
                            ? ACCENT
                            : v.mode === "go"
                              ? "color-mix(in srgb, #3ecf8e 22%, transparent)"
                              : "rgba(255,255,255,0.05)",
                        color: blocking ? "#14161a" : "#e8eaed",
                    }}
                >
                    <div className="text-[10px] font-bold uppercase tracking-widest opacity-70">
                        {blocking
                            ? "The game waits for you"
                            : v.mode === "go"
                              ? "Your turn"
                              : "Waiting"}
                    </div>
                    <div
                        className={`font-bold leading-tight ${blocking ? "text-lg" : "text-base"}`}
                    >
                        {v.message}
                        {v.count && ` · ${v.count}`}
                    </div>
                </div>
                <div className="flex min-h-0 flex-1 flex-col justify-between gap-2 p-3">
                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-widest text-text-secondary">
                        <span>T1 · Main Phase 1 ›</span>
                        {utils}
                    </div>
                    <div className="flex h-12 items-stretch gap-2">
                        {primary("h-full text-base")}
                        {cancel}
                        {!v.cancel && extras}
                    </div>
                </div>
            </div>
        );

    return createPortal(
        <>
            {css}
            {body}
        </>,
        document.body
    );
}
