// PROTOTYPE (throwaway) — action-feedback toolbar, dev builds only.
// Row 1: LIVE (the grammar plays on the real game: cast, attack, block…),
//        speed, sequence gap.
// Row 2: preview one mark by hand — arm it, click a permanent (nothing
//        reaches the engine; the card comes back).
// Row 3: desktop seat plate position (`?plate=0|A|B`).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
    GALLERY_CASES,
    GALLERY_VARIANTS,
    PLATE_VARIANTS,
    setGroundParams,
    useGroundProtoParams,
} from "../board-ground-prototype/ground-proto-params";
import { ARMABLE, type ArmedKind, PERMANENT, playFx } from "./fx-play";
import { fxSettings } from "./fx-settings";

const SPEEDS = [0.75, 0.5, 0.25, 1] as const;
const GAPS = [250, 400, 110, 60] as const;

function next<T>(list: readonly T[], cur: T): T {
    return list[(list.indexOf(cur) + 1) % list.length];
}

export default function FxProtoToolbar() {
    const { plate, gallery, gcase } = useGroundProtoParams();
    const [open, setOpen] = useState(true);
    const [live, setLive] = useState(fxSettings.live);
    const [armed, setArmed] = useState<ArmedKind | null>(null);
    const [speed, setSpeed] = useState<number>(fxSettings.speed);
    const [gap, setGap] = useState<number>(fxSettings.gap);
    const [last, setLast] = useState("—");
    const state = useRef({ armed, speed });
    useEffect(() => {
        state.current = { armed, speed };
        fxSettings.live = live;
        fxSettings.speed = speed;
        fxSettings.gap = gap;
    });
    useEffect(() => {
        const t = window.setInterval(() => setLast(fxSettings.last), 300);
        return () => window.clearInterval(t);
    }, []);

    useEffect(() => {
        const swallow = (e: Event) => {
            const { armed, speed } = state.current;
            if (!armed) return;
            const card = (e.target as HTMLElement | null)?.closest<HTMLElement>(
                PERMANENT
            );
            if (!card) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.type === "click") playFx(armed, card, speed);
        };
        const types = [
            "pointerdown",
            "mousedown",
            "pointerup",
            "mouseup",
            "click",
            "contextmenu",
        ];
        for (const t of types) document.addEventListener(t, swallow, true);
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setArmed(null);
        };
        window.addEventListener("keydown", onKey);
        return () => {
            for (const t of types)
                document.removeEventListener(t, swallow, true);
            window.removeEventListener("keydown", onKey);
        };
    }, []);

    if (!import.meta.env.DEV) return null;

    const row =
        "flex items-center gap-1 rounded-full bg-[#ffe45c] px-2 py-1 text-black shadow-[0_4px_18px_rgba(0,0,0,0.6)]";
    const btn =
        "rounded-full px-2.5 py-1 text-xs font-semibold hover:bg-black/10";
    const on = "bg-black text-[#ffe45c] hover:bg-black";
    const tag = "px-1 text-[10px] font-bold uppercase tracking-widest";

    return createPortal(
        <div
            data-fx-proto-toolbar
            className="fixed left-[340px] top-2 z-[2000] flex flex-col items-start gap-1"
        >
            <div className={row}>
                <button
                    type="button"
                    className={tag}
                    onClick={() => setOpen(!open)}
                >
                    proto {open ? "▾" : "▸"}
                </button>
                <button
                    type="button"
                    className={`${btn} ${live ? on : ""}`}
                    onClick={() => setLive(!live)}
                >
                    live fx {live ? "on" : "off (today)"}
                </button>
                <button
                    type="button"
                    className={btn}
                    onClick={() => setSpeed(next(SPEEDS, speed))}
                >
                    speed ×{speed}
                </button>
                <button
                    type="button"
                    className={btn}
                    onClick={() => setGap(next(GAPS, gap))}
                >
                    gap {gap} ms
                </button>
                <span
                    data-fx-last
                    className="max-w-[20rem] truncate px-1 text-[10px] opacity-70"
                >
                    {armed ? "click a card · Esc" : last}
                </span>
            </div>
            {open && (
                <div className={row}>
                    <span className={tag}>preview</span>
                    {ARMABLE.map((k) => (
                        <button
                            key={k}
                            type="button"
                            className={`${btn} ${k === armed ? on : ""}`}
                            onClick={() => setArmed(k === armed ? null : k)}
                        >
                            {k}
                        </button>
                    ))}
                </div>
            )}
            {open && (
                <div className={row}>
                    <span className={tag}>seat plate</span>
                    {PLATE_VARIANTS.map((v) => (
                        <button
                            key={v.key}
                            type="button"
                            className={`${btn} ${v.key === plate ? on : ""}`}
                            onClick={() => setGroundParams({ plate: v.key })}
                        >
                            {v.key} · {v.name}
                        </button>
                    ))}
                </div>
            )}
            {open && (
                <div className={row}>
                    <span className={tag}>card gallery</span>
                    {GALLERY_VARIANTS.map((v) => (
                        <button
                            key={v.key}
                            type="button"
                            title={v.name}
                            className={`${btn} ${v.key === gallery ? on : ""}`}
                            onClick={() => setGroundParams({ gallery: v.key })}
                        >
                            {v.key === "off" ? "off" : `${v.key} · ${v.name}`}
                        </button>
                    ))}
                    <span className={tag}>case</span>
                    {GALLERY_CASES.map((c) => (
                        <button
                            key={c}
                            type="button"
                            className={`${btn} ${c === gcase ? on : ""}`}
                            onClick={() => setGroundParams({ gcase: c })}
                        >
                            {c}
                        </button>
                    ))}
                </div>
            )}
        </div>,
        document.body
    );
}
