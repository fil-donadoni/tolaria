// PROTOTYPE (throwaway) — seat plate redesign, `?medal=0|A|B`, branch
// prototype/board-ground. Style-PRD question: what shape is a PLAYER on the
// board?
//   0  today (a box with an initial)
//   A  medallion: round portrait in a ring, life hooked to it, counters as
//      pills orbiting; the ring lights in the player's colour on their turn
//   B  plaque: today's rectangle in relief, square portrait, bigger life
// `mc=1` shows six counters at once (the crowded case). Portraits are stand-in
// art; the real one is the player's chosen avatar (Bot: its planeswalker).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useGameContext } from "~/hooks/useGameContext";
import { useViewportMode } from "~/hooks/useViewportMode";
import { repositionAnchors } from "~/hooks/anchor-reposition";
import { artSrc } from "../board-ground-prototype/ground-proto-params";
import PodTip from "../pod-prototype/pod-tip";
import { counterSpecimens } from "./counter-specimens";
import { useMyTurn, usePlateProto } from "./plate-variant";

const SELF = "#34d399";
const OPP = "#fb7185";
const HIDE = `[data-arrow-anchor-player]{background:none!important;box-shadow:none!important;border-color:transparent!important}[data-arrow-anchor-player]>*{visibility:hidden}`;

type Spot = {
    id: string;
    left: number;
    top: number;
    bottom: number;
    self: boolean;
};

export default function PlateProto() {
    const { variant, crowded } = usePlateProto();
    const { allPlayers } = useGameContext();
    const mine = useMyTurn();
    // Desktop only: on a phone the floating medallion covered the board
    // (issue #11676); the phone layouts are `?phone=`, phone-plate-proto.tsx.
    const desktop = useViewportMode() === "desktop";
    const [spots, setSpots] = useState<Spot[]>([]);
    useEffect(() => {
        const m = () =>
            setSpots(
                [
                    ...document.querySelectorAll<HTMLElement>(
                        "[data-arrow-anchor-player]"
                    ),
                ].map((e) => {
                    const r = e.getBoundingClientRect();
                    return {
                        id: e.getAttribute("data-arrow-anchor-player") ?? "",
                        left: r.left,
                        top: r.top,
                        bottom: r.bottom,
                        self: r.top > window.innerHeight / 2,
                    };
                })
            );
        const t = window.setInterval(m, 500);
        m();
        return () => window.clearInterval(t);
    }, [variant, allPlayers.length]);

    // Issue #11687: player arrows land on the ring — re-measure once it moved.
    const spotKey = spots.map((s) => `${s.id}@${s.left},${s.top}`).join("|");
    useEffect(() => {
        const t = window.setTimeout(repositionAnchors, 50);
        return () => window.clearTimeout(t);
    }, [spotKey, variant]);

    if (!import.meta.env.DEV || variant === "0" || !desktop) return null;
    const pills = counterSpecimens(crowded);

    return createPortal(
        <>
            <style>{HIDE}</style>
            {spots.map((s) => {
                const p = allPlayers.find((x) => x.id === s.id);
                if (!p) return null;
                const active = s.self ? mine : !mine;
                const hue = s.self ? SELF : OPP;
                const ring = active ? hue : "rgba(239,233,218,0.35)";
                const art = artSrc(s.self ? 3 : 6);
                const chips = (
                    <div className="flex max-w-[190px] flex-wrap gap-1">
                        {pills.map((c) => (
                            <PodTip
                                key={c.tip}
                                tip={c.tip}
                                place={
                                    s.self
                                        ? "bottom-full left-0 mb-2"
                                        : "top-full left-0 mt-2"
                                }
                            >
                                <span className="flex h-6 items-center gap-1 rounded-full border border-[var(--hairline-strong)] bg-surface px-2 text-xs font-semibold text-text-primary shadow-[0_3px_8px_rgba(0,0,0,0.6)]">
                                    <c.icon className="size-3.5" />
                                    {c.n}
                                </span>
                            </PodTip>
                        ))}
                    </div>
                );
                if (variant === "B")
                    return (
                        <div
                            key={s.id}
                            data-plate-proto
                            className="fixed z-[46] flex flex-col gap-1.5"
                            style={
                                s.self
                                    ? {
                                          left: s.left,
                                          bottom:
                                              window.innerHeight -
                                              s.bottom +
                                              10,
                                      }
                                    : { left: s.left, top: s.top }
                            }
                        >
                            {s.self && chips}
                            <div
                                className="flex items-center gap-3 rounded-lg bg-surface py-2 pl-2 pr-4"
                                style={{
                                    border: `1px solid ${ring}`,
                                    backgroundImage:
                                        "linear-gradient(180deg,rgba(255,255,255,0.06),transparent 40%)",
                                    boxShadow: `inset 0 1px 0 rgba(255,255,255,0.12), 0 14px 30px -10px rgba(0,0,0,0.8)${active ? `, 0 0 18px ${hue}55` : ""}`,
                                }}
                            >
                                <img
                                    src={art}
                                    alt=""
                                    className="size-14 rounded-md object-cover"
                                />
                                <div className="flex flex-col">
                                    <span className="max-w-[130px] truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-text-secondary">
                                        {p.name}
                                    </span>
                                    <span className="text-4xl font-semibold leading-none tabular-nums text-text-primary">
                                        {p.life}
                                    </span>
                                </div>
                            </div>
                            {!s.self && chips}
                        </div>
                    );
                return (
                    <div
                        key={s.id}
                        data-plate-proto
                        className="fixed z-[46] flex items-center gap-3"
                        style={
                            s.self
                                ? {
                                      left: s.left,
                                      bottom:
                                          window.innerHeight - s.bottom + 10,
                                  }
                                : { left: s.left, top: s.top }
                        }
                    >
                        <div className="relative shrink-0">
                            <div
                                data-proto-player-ring={s.id}
                                className="size-[88px] rounded-full p-[3px]"
                                style={{
                                    background: `conic-gradient(from 210deg, ${ring}, rgba(239,233,218,0.12), ${ring})`,
                                    boxShadow: `0 12px 26px -6px rgba(0,0,0,0.85)${active ? `, 0 0 22px ${hue}77` : ""}`,
                                    transition: "box-shadow 600ms ease",
                                }}
                            >
                                <img
                                    src={art}
                                    alt=""
                                    className="size-full rounded-full border-2 border-[#0b0d11] object-cover"
                                />
                            </div>
                            <div
                                className="absolute -bottom-2 left-1/2 flex h-9 min-w-[52px] -translate-x-1/2 items-center justify-center rounded-full bg-surface px-3 text-2xl font-semibold tabular-nums text-text-primary"
                                style={{
                                    border: `1px solid ${ring}`,
                                    boxShadow:
                                        "inset 0 1px 0 rgba(255,255,255,0.14), 0 6px 14px rgba(0,0,0,0.7)",
                                }}
                            >
                                {p.life}
                            </div>
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <span className="max-w-[170px] truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-text-primary [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
                                {p.name}
                            </span>
                            {chips}
                        </div>
                    </div>
                );
            })}
        </>,
        document.body
    );
}
