// PROTOTYPE (throwaway) — proto toolbar, dev builds only. Only OPEN questions
// have a row; settled ones are baked in (ground Playmat x1.5; action feedback
// x0.75 / 250 ms; seat plate left; news top-centre; pod = status band).
// Row 1: card menu (`?menu=0|A|B`).  Row 2: live fx on/off.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
    JUICE_VARIANTS,
    setJuiceVariant,
    useJuiceVariant,
} from "../juice-prototype/juice-variant";
import {
    PLATE_PROTO_VARIANTS,
    setPlateProto,
    usePlateProto,
} from "../plate-prototype/plate-variant";
import { startRoll } from "../roll-prototype/roll-state";
import { fxSettings } from "./fx-settings";

export default function FxProtoToolbar() {
    const juice = useJuiceVariant();
    const plate = usePlateProto();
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
            className="fixed left-3 top-28 z-[2000] flex flex-col items-start gap-1"
        >
            {open && (
                <div className={row}>
                    <span className={tag}>light &amp; motion</span>
                    {JUICE_VARIANTS.map((o) => (
                        <button
                            key={o.key}
                            type="button"
                            className={`${btn} ${o.key === juice ? on : ""}`}
                            onClick={() => setJuiceVariant(o.key)}
                        >
                            {o.label}
                        </button>
                    ))}
                </div>
            )}
            {open && (
                <div className={row}>
                    <span className={tag}>seat plate</span>
                    {PLATE_PROTO_VARIANTS.map((o) => (
                        <button
                            key={o.key}
                            type="button"
                            className={`${btn} ${o.key === plate.variant ? on : ""}`}
                            onClick={() => setPlateProto({ variant: o.key })}
                        >
                            {o.label}
                        </button>
                    ))}
                    <button
                        type="button"
                        className={`${btn} ${plate.crowded ? on : ""}`}
                        onClick={() =>
                            setPlateProto({ crowded: !plate.crowded })
                        }
                    >
                        six counters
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
                <button type="button" className={btn} onClick={startRoll}>
                    replay opening roll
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
