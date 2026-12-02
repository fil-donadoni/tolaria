// PROTOTYPE (throwaway) — action-feedback toolbar, dev builds only.
// Arm an effect, then click any permanent on the real board: the effect plays
// on that card in the current grammar (`?fx=A|B|C`). Alt+click a permanent to
// make it the SOURCE of the next damage. Nothing reaches the engine.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FxKind } from "./fx-dom";
import {
    FX_GRAMMARS,
    FX_KEYS,
    FX_KINDS,
    type FxGrammar,
    PERMANENT,
    playFx,
} from "./fx-play";

const SPEEDS = [1, 0.5, 0.25] as const;

function readGrammar(): FxGrammar {
    const g = new URLSearchParams(window.location.search).get("fx");
    return FX_KEYS.includes(g as FxGrammar) ? (g as FxGrammar) : "A";
}

function writeGrammar(g: FxGrammar) {
    const p = new URLSearchParams(window.location.search);
    p.set("fx", g);
    window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}?${p.toString()}`
    );
}

export default function FxProtoToolbar() {
    const [grammar, setGrammar] = useState<FxGrammar>(readGrammar);
    const [armed, setArmed] = useState<FxKind | null>(null);
    const [speed, setSpeed] = useState<number>(1);
    const [last, setLast] = useState("—");
    const source = useRef<HTMLElement | null>(null);
    const live = useRef({ grammar, armed, speed });
    useEffect(() => {
        live.current = { grammar, armed, speed };
    });

    const pick = (g: FxGrammar) => {
        writeGrammar(g);
        setGrammar(g);
    };

    useEffect(() => {
        const swallow = (e: Event) => {
            const { armed, grammar, speed } = live.current;
            if (!armed) return;
            const card = (e.target as HTMLElement | null)?.closest<HTMLElement>(
                PERMANENT
            );
            if (!card) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.type !== "click") return;
            if ((e as MouseEvent).altKey) {
                if (source.current) source.current.style.outline = "";
                source.current = card;
                card.style.outline = "2px dashed #ffe45c";
                setLast("source set");
                return;
            }
            playFx(grammar, armed, card, speed, source.current);
            setLast(`${armed} · grammar ${grammar} · ×${speed}`);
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

    const demo = () => {
        const cards = [...document.querySelectorAll<HTMLElement>(PERMANENT)]
            .filter((c) => c.getBoundingClientRect().width > 0)
            .sort(() => Math.random() - 0.5)
            .slice(0, FX_KINDS.length);
        cards.forEach((card, i) =>
            window.setTimeout(
                () => playFx(grammar, FX_KINDS[i], card, speed, null),
                (i * 800) / speed
            )
        );
        setLast(`demo ×4 · grammar ${grammar} · ×${speed}`);
    };

    if (!import.meta.env.DEV) return null;

    const btn =
        "rounded-full px-2.5 py-1 text-xs font-semibold hover:bg-black/10";
    const on = "bg-black text-[#ffe45c] hover:bg-black";
    return createPortal(
        <div
            data-fx-proto-toolbar
            className="fixed left-3 top-[96px] z-[2000] flex items-center gap-1 rounded-full bg-[#ffe45c] px-2 py-1 text-black shadow-[0_4px_18px_rgba(0,0,0,0.6)]"
        >
            <span className="px-1 text-[10px] font-bold uppercase tracking-widest">
                proto · fx
            </span>
            {FX_KEYS.map((g) => (
                <button
                    key={g}
                    type="button"
                    title={FX_GRAMMARS[g].NAME}
                    className={`${btn} ${g === grammar ? on : ""}`}
                    onClick={() => pick(g)}
                >
                    {g}
                </button>
            ))}
            <span className="w-[13.5rem] truncate text-xs font-semibold">
                {FX_GRAMMARS[grammar].NAME}
            </span>
            <span className="opacity-40">|</span>
            {FX_KINDS.map((k) => (
                <button
                    key={k}
                    type="button"
                    className={`${btn} ${k === armed ? on : ""}`}
                    onClick={() => setArmed(k === armed ? null : k)}
                >
                    {k}
                </button>
            ))}
            <span className="opacity-40">|</span>
            <button type="button" className={btn} onClick={demo}>
                demo ×4
            </button>
            <button
                type="button"
                className={btn}
                onClick={() =>
                    setSpeed(
                        SPEEDS[
                            (SPEEDS.indexOf(speed as (typeof SPEEDS)[number]) +
                                1) %
                                SPEEDS.length
                        ]
                    )
                }
            >
                speed ×{speed}
            </button>
            <span className="max-w-[14rem] truncate px-1 text-[10px] opacity-70">
                {armed ? "click a card · Alt+click = source · Esc" : last}
            </span>
        </div>,
        document.body
    );
}
