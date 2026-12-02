// PROTOTYPE (throwaway) — transient surfaces, `?notices=0|A|B`.
//   0  today: nothing drawn here (the app's own surfaces)
//   A  one column top-centre under the opponent plate: collapsed choice,
//      status ("Opponent is thinking"), alarms, then news — queued, same frame
//   B  same column for choice / alarms / news; the status hangs on the
//      controller pod instead
// Both: reveals in a timed, non-blocking box top-left.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Banner } from "@/components/ui/banner";
import { useGameContext } from "~/hooks/useGameContext";
import CardImage from "../../cards/card-image";
import { useGroundProtoParams } from "../board-ground-prototype/ground-proto-params";
import { type Anchors, measureAnchors } from "./notice-anchors";
import {
    closeReveal,
    dismiss,
    REVEAL_MS,
    toggle,
    useNoticeState,
} from "./notice-store";

const ROW = "pointer-events-auto w-full shadow-[0_6px_24px_rgba(0,0,0,0.55)]";

export default function NoticeProto() {
    const { notices, plate } = useGroundProtoParams();
    const { allPlayers } = useGameContext();
    const st = useNoticeState();
    const [a, setA] = useState<Anchors | null>(null);
    useEffect(() => {
        const m = () => setA(measureAnchors());
        const t = window.setTimeout(m, 60);
        window.addEventListener("resize", m);
        return () => {
            window.clearTimeout(t);
            window.removeEventListener("resize", m);
        };
    }, [plate, notices, allPlayers.length]);
    useEffect(() => {
        if (!st.pending) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "c" || e.key === "C") toggle("pending");
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [st.pending]);

    if (!import.meta.env.DEV || notices === "0" || !a) return null;

    const status = st.thinking && (
        <Banner tone="neutral" className={ROW} role="status">
            Opponent is thinking…
        </Banner>
    );
    const alarms = st.news.filter((n) => n.tone === "danger");
    const news = st.news.filter((n) => n.tone !== "danger");
    const sample = allPlayers
        .flatMap((p) => p.battlefield)
        .filter(Boolean)
        .slice(0, 2);

    return createPortal(
        <>
            <div
                data-notice-proto
                className="pointer-events-none fixed z-[1900] flex w-[min(30rem,60vw)] -translate-x-1/2 flex-col items-stretch gap-1.5"
                style={{ left: a.cx, top: a.top }}
            >
                {st.pending && (
                    <button
                        type="button"
                        onClick={() => toggle("pending")}
                        className="pointer-events-auto flex items-center justify-between rounded-sm border border-[var(--color-accent-strong)] bg-surface px-3 py-2 text-sm font-semibold text-text-primary shadow-[0_6px_24px_rgba(0,0,0,0.55)]"
                    >
                        <span>Scry 3 — your choice is waiting</span>
                        <kbd className="rounded border border-[var(--hairline-strong)] px-1.5 text-xs">
                            C
                        </kbd>
                    </button>
                )}
                {notices === "A" && status}
                {[...alarms, ...news].map((n) => (
                    <Banner
                        key={n.id}
                        tone={n.tone}
                        className={ROW}
                        role={n.tone === "danger" ? "alert" : "status"}
                        onClick={() => dismiss(n.id)}
                    >
                        <span className="flex items-start justify-between gap-3">
                            <span>{n.text}</span>
                            {n.ttl === 0 && <span aria-hidden>×</span>}
                        </span>
                    </Banner>
                ))}
            </div>
            {notices === "B" && status && a.pod && (
                <div
                    className="pointer-events-none fixed z-[1900]"
                    style={{
                        left: a.pod.left,
                        width: a.pod.width,
                        bottom: window.innerHeight - a.pod.top + 6,
                    }}
                >
                    {status}
                </div>
            )}
            {st.reveal > 0 && sample.length > 0 && (
                <button
                    key={st.reveal}
                    type="button"
                    onClick={closeReveal}
                    className="fixed left-3 top-24 z-[1900] overflow-hidden rounded-sm border border-[var(--hairline-strong)] bg-surface text-left shadow-[0_10px_36px_rgba(0,0,0,0.65)]"
                >
                    <div className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-widest text-text-secondary">
                        Opponent reveals
                    </div>
                    <div className="flex gap-2 p-3">
                        {sample.map((c) => (
                            <div key={c.id} style={{ width: 150, height: 210 }}>
                                <CardImage card={c} sizes="150px" />
                            </div>
                        ))}
                    </div>
                    <div
                        className="h-[3px] origin-left bg-[var(--color-accent-strong)]"
                        style={{
                            animation: `notice-proto-drain ${REVEAL_MS}ms linear forwards`,
                        }}
                    />
                    <style>{`@keyframes notice-proto-drain{to{transform:scaleX(0)}}`}</style>
                </button>
            )}
        </>,
        document.body
    );
}
