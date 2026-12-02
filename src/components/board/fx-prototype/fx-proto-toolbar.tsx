// PROTOTYPE (throwaway) — proto toolbar, dev builds only. Only OPEN questions
// have a row; settled ones are baked in (ground Playmat x1.5; action feedback
// x0.75 / 250 ms; seat plate left; news top-centre; pod = status band).
// Row 1: card menu (`?menu=0|A|B`).  Row 2: live fx on/off.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
    MENU_VARIANTS,
    setGroundParams,
    useGroundProtoParams,
} from "../board-ground-prototype/ground-proto-params";
import { fxSettings } from "./fx-settings";

export default function FxProtoToolbar() {
    const { menu } = useGroundProtoParams();
    const [open, setOpen] = useState(true);
    const [live, setLive] = useState(fxSettings.live);
    const [oneClick, setOneClick] = useState(fxSettings.oneClick);
    useEffect(() => {
        fxSettings.live = live;
        fxSettings.oneClick = oneClick;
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
            className="fixed left-3 top-28 z-[2000] flex flex-col items-start gap-1"
        >
            {open && (
                <div className={row}>
                    <span className={tag}>card menu</span>
                    {MENU_VARIANTS.map((v) => (
                        <button
                            key={v.key}
                            type="button"
                            className={`${btn} ${v.key === menu ? on : ""}`}
                            onClick={() => setGroundParams({ menu: v.key })}
                        >
                            {v.key} · {v.name}
                        </button>
                    ))}
                    <span className={tag}>preference</span>
                    <button
                        type="button"
                        className={`${btn} ${oneClick ? on : ""}`}
                        onClick={() => setOneClick(!oneClick)}
                    >
                        lone ability:{" "}
                        {oneClick ? "fires on click" : "shows its bar"}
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
