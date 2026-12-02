// PROTOTYPE (throwaway) — action-feedback toolbar, dev builds only.
// Row 1: grammar (`?fx=D|A|B|C`), speed, sequence gap.
// Row 2: arm an effect, then click any permanent on the real board.
//        Alt+click a permanent = SOURCE of the next damage (grammar B only).
// Row 3: events that need no card — they play at once.
// Nothing reaches the engine.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cast, combat, draw, life, wrath } from "./fx-events";
import {
    type ArmedKind,
    FX_GRAMMARS,
    FX_KEYS,
    FX_KINDS,
    type FxGrammar,
    PERMANENT,
    playFx,
} from "./fx-play";

const SPEEDS = [1, 0.5, 0.25] as const;
const GAPS = [60, 110, 180, 0] as const;
const ARMABLE: ArmedKind[] = [
    "damage",
    "counter",
    "destroy",
    "sacrifice",
    "exile",
    "bounce",
    "token",
];

function readGrammar(): FxGrammar {
    const g = new URLSearchParams(window.location.search).get("fx");
    return FX_KEYS.includes(g as FxGrammar) ? (g as FxGrammar) : "D";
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

function next<T>(list: readonly T[], cur: T): T {
    return list[(list.indexOf(cur) + 1) % list.length];
}

export default function FxProtoToolbar() {
    const [grammar, setGrammar] = useState<FxGrammar>(readGrammar);
    const [armed, setArmed] = useState<ArmedKind | null>(null);
    const [speed, setSpeed] = useState<number>(1);
    const [gap, setGap] = useState<number>(110);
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
            setLast(`${armed} · ×${speed}`);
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

    const ms = (n: number) => n / speed;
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
        setLast(`demo ×4 · grammar ${grammar}`);
    };

    if (!import.meta.env.DEV) return null;

    const row =
        "flex items-center gap-1 rounded-full bg-[#ffe45c] px-2 py-1 text-black shadow-[0_4px_18px_rgba(0,0,0,0.6)]";
    const btn =
        "rounded-full px-2.5 py-1 text-xs font-semibold hover:bg-black/10";
    const on = "bg-black text-[#ffe45c] hover:bg-black";
    const tag = "px-1 text-[10px] font-bold uppercase tracking-widest";
    const instants: [string, () => unknown][] = [
        ["life −3", () => life(true, -3, ms)],
        ["life +3", () => life(true, 3, ms)],
        ["opp −3", () => life(false, -3, ms)],
        ["draw", () => draw(true, ms)],
        ["opp draw", () => draw(false, ms)],
        ["cast → permanent", () => cast("battlefield", ms)],
        ["cast → spell", () => cast("graveyard", ms)],
        ["combat", () => combat(gap, ms)],
        ["wrath", () => wrath(gap, ms)],
    ];

    return createPortal(
        <div
            data-fx-proto-toolbar
            className="fixed left-3 top-[52px] z-[2000] flex flex-col items-start gap-1"
        >
            <div className={row}>
                <span className={tag}>proto · fx</span>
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
                <span className="w-[12.5rem] truncate text-xs font-semibold">
                    {FX_GRAMMARS[grammar].NAME}
                </span>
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
                    gap {gap === 0 ? "0 (all at once)" : `${gap} ms`}
                </button>
                <span className="max-w-[16rem] truncate px-1 text-[10px] opacity-70">
                    {armed ? "click a card · Esc" : last}
                </span>
            </div>
            <div className={row}>
                <span className={tag}>on a card</span>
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
                <button type="button" className={btn} onClick={demo}>
                    demo ×4
                </button>
            </div>
            <div className={row}>
                <span className={tag}>play</span>
                {instants.map(([label, run]) => (
                    <button
                        key={label}
                        type="button"
                        className={btn}
                        onClick={() => {
                            const out = run();
                            setLast(
                                out
                                    ? `${label} ${JSON.stringify(out)}`
                                    : `${label} · ×${speed}`
                            );
                        }}
                    >
                        {label}
                    </button>
                ))}
            </div>
        </div>,
        document.body
    );
}
