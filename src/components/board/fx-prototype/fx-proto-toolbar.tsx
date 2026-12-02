// PROTOTYPE (throwaway) — proto toolbar, dev builds only. Only OPEN questions
// have a row; settled ones are baked in (ground = Playmat x1.5; action
// feedback = live, speed x0.75, gap 250 ms — one switch left to compare with
// today).
// Row 1: live fx on/off.
// Row 2: seat plate position (`?plate=0|A|B`) — still undecided.
// Row 3: transient surfaces (`?notices=0|A|B`) + sample triggers.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
    NOTICE_VARIANTS,
    PLATE_VARIANTS,
    setGroundParams,
    useGroundProtoParams,
} from "../board-ground-prototype/ground-proto-params";
import {
    fire,
    reveal,
    SAMPLES,
    type SampleKey,
    toggle,
    useNoticeState,
} from "../notice-prototype/notice-store";
import { fxSettings } from "./fx-settings";

export default function FxProtoToolbar() {
    const { plate, notices } = useGroundProtoParams();
    const st = useNoticeState();
    const [open, setOpen] = useState(true);
    const [live, setLive] = useState(fxSettings.live);
    useEffect(() => {
        fxSettings.live = live;
    });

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
            className="fixed bottom-2 left-12 z-[2000] flex flex-col items-start gap-1"
        >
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
                    <span className={tag}>notices</span>
                    {NOTICE_VARIANTS.map((v) => (
                        <button
                            key={v.key}
                            type="button"
                            className={`${btn} ${v.key === notices ? on : ""}`}
                            onClick={() => setGroundParams({ notices: v.key })}
                        >
                            {v.key} · {v.name}
                        </button>
                    ))}
                    <span className={tag}>fire</span>
                    {(Object.keys(SAMPLES) as SampleKey[]).map((k) => (
                        <button
                            key={k}
                            type="button"
                            className={btn}
                            onClick={() => fire(k)}
                        >
                            {k}
                        </button>
                    ))}
                    <button type="button" className={btn} onClick={reveal}>
                        reveal
                    </button>
                    <button
                        type="button"
                        className={`${btn} ${st.thinking ? on : ""}`}
                        onClick={() => toggle("thinking")}
                    >
                        thinking
                    </button>
                    <button
                        type="button"
                        className={`${btn} ${st.pending ? on : ""}`}
                        onClick={() => toggle("pending")}
                    >
                        choice waiting
                    </button>
                </div>
            )}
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
            </div>
        </div>,
        document.body
    );
}
