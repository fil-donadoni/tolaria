// PROTOTYPE (throwaway) — transient surfaces (verdicts 2026-12-02):
// news + alarms queue in ONE column top-centre under the opponent plate;
// reveals in a timed, non-blocking box top-left. Status, board guidance and
// the collapsed choice live in the controller pod (see pod-prototype).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Banner } from "@/components/ui/banner";
import { withSymbols } from "~/lib/oracle-text";
import { useGameContext } from "~/hooks/useGameContext";
import CardImage from "../../cards/card-image";
import { useGroundProtoParams } from "../board-ground-prototype/ground-proto-params";
import { type Anchors, measureAnchors } from "./notice-anchors";
import {
    closeReveal,
    dismiss,
    pick,
    REVEAL_MS,
    useNoticeState,
} from "./notice-store";

const ROW = "pointer-events-auto w-full shadow-[0_6px_24px_rgba(0,0,0,0.55)]";

export default function NoticeProto() {
    const { plate } = useGroundProtoParams();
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
    }, [plate, allPlayers.length]);
    // a click on a permanent counts as a pick while a request sample runs
    useEffect(() => {
        if (!st.guide) return;
        const onClick = (e: MouseEvent) => {
            const hit = (e.target as HTMLElement | null)?.closest(
                "[data-arrow-anchor-permanent]"
            );
            if (!hit) return;
            e.preventDefault();
            e.stopPropagation();
            pick();
        };
        document.addEventListener("click", onClick, true);
        return () => document.removeEventListener("click", onClick, true);
    }, [st.guide]);

    if (!import.meta.env.DEV || !a) return null;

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
                {[...alarms, ...news].map((n) => (
                    <Banner
                        key={n.id}
                        tone={n.tone}
                        className={ROW}
                        role={n.tone === "danger" ? "alert" : "status"}
                        onClick={() => dismiss(n.id)}
                    >
                        <span className="flex items-start justify-between gap-3">
                            <span>{withSymbols(n.text)}</span>
                            {n.ttl === 0 && <span aria-hidden>×</span>}
                        </span>
                    </Banner>
                ))}
            </div>
            {st.guide && (
                <style>{`[data-arrow-anchor-permanent]{outline:2px solid var(--color-accent-strong);outline-offset:2px;cursor:pointer}`}</style>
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
