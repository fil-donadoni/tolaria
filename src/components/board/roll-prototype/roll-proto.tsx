// PROTOTYPE (throwaway) — ritual moment 1: who starts. Branch
// prototype/board-ground, "replay opening roll" in the proto toolbar.
// Both medallions come to the centre, each rolls a CSS 3D d20, the higher
// lights its ring and chooses play or draw (CR 103.1). The engine already
// tosses and lets the winner choose; the dice only SHOW that toss.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { artSrc } from "../board-ground-prototype/ground-proto-params";
import Die from "./die";
import DieSwitcher from "./die-switcher";
import { useDieVariant } from "./die-variant";
import { endRoll, startRoll, useRoll } from "./roll-state";

const SELF = "#34d399";
const OPP = "#fb7185";
const SETTLE = 1900;
const CSS = `
.d20-tumble{animation:d20-tumble 1700ms cubic-bezier(.15,.7,.2,1) both}
.d20-drop{animation:d20-drop 1700ms cubic-bezier(.3,0,.4,1) both}
@keyframes d20-tumble{from{transform:rotateX(1260deg) rotateY(-900deg) rotateZ(540deg)}to{transform:none}}
@keyframes d20-drop{0%{transform:translateY(-260px) scale(.7);opacity:0}12%{opacity:1}45%{transform:translateY(0) scale(1)}60%{transform:translateY(-46px)}75%{transform:translateY(0)}86%{transform:translateY(-12px)}100%{transform:translateY(0)}}
@keyframes roll-in{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion: reduce){.d20-tumble,.d20-drop{animation-duration:1ms}}
`;

type RollProtoProps = { me?: string; them?: string };

export default function RollProto({ me, them }: RollProtoProps) {
    const roll = useRoll();
    const die = useDieVariant();
    const [settled, setSettled] = useState(0);
    useEffect(() => {
        if (!roll) return;
        const t = window.setTimeout(() => setSettled(roll.n), SETTLE);
        return () => window.clearTimeout(t);
    }, [roll]);

    if (!import.meta.env.DEV || !roll) return null;
    const done = settled === roll.n;
    const iWin = roll.mine > roll.theirs;
    const seats = [
        {
            name: them ?? "Opponent",
            hue: OPP,
            art: artSrc(6),
            value: roll.theirs,
            won: !iWin,
            delay: 180,
        },
        {
            name: me ?? "You",
            hue: SELF,
            art: artSrc(3),
            value: roll.mine,
            won: iWin,
            delay: 0,
        },
    ];
    const btn =
        "h-12 rounded-md px-6 text-base font-bold shadow-[inset_0_-2px_0_rgba(0,0,0,0.18)]";

    return createPortal(
        <div
            key={roll.n}
            data-roll-proto
            className="fixed inset-0 z-[1960] flex flex-col items-center justify-center gap-6"
            style={{
                background:
                    "radial-gradient(60% 50% at 50% 45%, rgba(20,23,28,0.86), rgba(11,13,17,0.97))",
            }}
            onClick={() => !done && setSettled(roll.n)}
        >
            <style>{CSS}</style>
            <DieSwitcher onRoll={startRoll} />
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-text-secondary">
                Who goes first
            </div>
            <div className="flex items-start gap-3 sm:gap-24">
                {seats.map((s) => {
                    const lit = done && s.won;
                    return (
                        <div
                            key={s.hue}
                            className="flex w-[10.5rem] flex-col sm:w-56 items-center gap-3"
                            style={{
                                opacity: done && !s.won ? 0.55 : 1,
                                transition: "opacity 400ms ease",
                            }}
                        >
                            <div
                                className="size-[104px] rounded-full p-[3px]"
                                style={{
                                    background: lit
                                        ? s.hue
                                        : "rgba(239,233,218,0.3)",
                                    boxShadow: lit
                                        ? `0 0 34px ${s.hue}99`
                                        : "0 12px 26px -6px rgba(0,0,0,0.85)",
                                    transition: "all 500ms ease",
                                }}
                            >
                                <img
                                    src={s.art}
                                    alt=""
                                    className="size-full rounded-full border-2 border-[#0b0d11] object-cover"
                                />
                            </div>
                            <div className="max-w-full truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-text-primary">
                                {s.name}
                            </div>
                            <Die
                                key={die}
                                variant={die}
                                value={s.value}
                                hue={s.hue}
                                side={s.hue === SELF ? 1 : -1}
                                delay={s.delay}
                                landed={done}
                                lit={lit}
                            />
                        </div>
                    );
                })}
            </div>
            <div className="flex h-24 flex-col items-center gap-3">
                {done && (
                    <div
                        className="flex flex-col items-center gap-3"
                        style={{ animation: "roll-in 300ms ease-out both" }}
                    >
                        <div className="px-4 text-center text-xl font-semibold text-text-primary">
                            {iWin
                                ? `You rolled ${roll.mine} against ${roll.theirs} — your choice`
                                : `${seats[0].name} rolled ${roll.theirs} against ${roll.mine} and plays first`}
                        </div>
                        <div className="flex gap-2">
                            {iWin ? (
                                <>
                                    <button
                                        type="button"
                                        className={btn}
                                        style={{
                                            background: "#efe9dc",
                                            color: "#14161a",
                                        }}
                                        onClick={endRoll}
                                    >
                                        Play first
                                    </button>
                                    <button
                                        type="button"
                                        className={`${btn} border border-[var(--hairline-strong)] text-text-primary hover:bg-white/10`}
                                        onClick={endRoll}
                                    >
                                        Draw first
                                    </button>
                                </>
                            ) : (
                                <button
                                    type="button"
                                    className={btn}
                                    style={{
                                        background: "#efe9dc",
                                        color: "#14161a",
                                    }}
                                    onClick={endRoll}
                                >
                                    Continue
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}
