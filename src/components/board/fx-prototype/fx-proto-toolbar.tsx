// PROTOTYPE (throwaway) — proto toolbar, dev builds only. Only OPEN questions
// have a row; settled ones are baked in (ground Playmat x1.5; action feedback
// x0.75 / 250 ms; seat plate left; news top-centre; pod = status band).
// Row 1: card menu (`?menu=0|A|B`).  Row 2: live fx on/off.
// Arrows row (`?arrows=0|A|B`, `?grey=1`): issue #11687.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
    JUICE_VARIANTS,
    setJuiceVariant,
    useJuiceVariant,
} from "../juice-prototype/juice-variant";
import { useViewportMode } from "~/hooks/useViewportMode";
import {
    PHONE_PROTO_VARIANTS,
    PLATE_PROTO_VARIANTS,
    setPlateProto,
    usePlateProto,
} from "../plate-prototype/plate-variant";
import { startRoll } from "../roll-prototype/roll-state";
import { fxSettings } from "./fx-settings";
import {
    ARROW_PROTO_VARIANTS,
    setArrowProto,
    useArrowProto,
} from "./arrow-proto-variant";

export default function FxProtoToolbar() {
    const juice = useJuiceVariant();
    const plate = usePlateProto();
    const [open, setOpen] = useState(true);
    const [live, setLive] = useState(fxSettings.live);
    const phone = useViewportMode() !== "desktop";
    const arrows = useArrowProto();
    useEffect(() => {
        fxSettings.live = live;
    });
    // Issue #11687: the whole page greyed, to judge the arrow kinds without hue.
    useEffect(() => {
        document.documentElement.style.filter = arrows.grey
            ? "grayscale(1)"
            : "";
    }, [arrows.grey]);

    if (!import.meta.env.DEV) return null;

    const row =
        "flex items-center gap-1 rounded-full bg-[#ffe45c] px-2 py-1 text-black shadow-[0_4px_18px_rgba(0,0,0,0.6)]";
    const btn =
        "rounded-full px-2.5 py-1 text-xs font-semibold hover:bg-black/10";
    const on = "bg-black text-[#ffe45c] hover:bg-black";
    const tag = "px-1 text-[10px] font-bold uppercase tracking-widest";

    // Phones (issue #11698): one compact column, only the phone seat question,
    // parked mid-left so it covers neither hand nor the bar; ▸ folds it.
    if (phone)
        return createPortal(
            <div
                data-fx-proto-toolbar
                className="fixed left-[4.5rem] top-[42%] z-[2000] flex flex-col items-start gap-1"
            >
                {open && (
                    <div className="flex flex-col gap-0.5 rounded-xl bg-[#ffe45c] p-1 text-black shadow-[0_4px_18px_rgba(0,0,0,0.6)]">
                        {PHONE_PROTO_VARIANTS.map((o) => (
                            <button
                                key={o.key}
                                type="button"
                                className={`${btn} text-left ${o.key === plate.phone ? on : ""}`}
                                onClick={() => setPlateProto({ phone: o.key })}
                            >
                                {o.label}
                            </button>
                        ))}
                        <button
                            type="button"
                            className={`${btn} text-left ${plate.crowded ? on : ""}`}
                            onClick={() =>
                                setPlateProto({ crowded: !plate.crowded })
                            }
                        >
                            six counters
                        </button>
                    </div>
                )}
                <button
                    type="button"
                    className={`${row} ${tag}`}
                    onClick={() => setOpen(!open)}
                >
                    phone seat {open ? "▾" : "▸"}
                </button>
            </div>,
            document.body
        );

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
                    <span className={tag}>arrows</span>
                    {ARROW_PROTO_VARIANTS.map((o) => (
                        <button
                            key={o.key}
                            type="button"
                            className={`${btn} ${o.key === arrows.variant ? on : ""}`}
                            onClick={() => setArrowProto({ variant: o.key })}
                        >
                            {o.label}
                        </button>
                    ))}
                    <button
                        type="button"
                        className={`${btn} ${arrows.grey ? on : ""}`}
                        onClick={() => setArrowProto({ grey: !arrows.grey })}
                    >
                        greyscale
                    </button>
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
