// PROTOTYPE (throwaway) — arrow colours on a crowded combat (issue #11687),
// `?arrows=0|A|B` + `?grey=1`. Read by the board's arrow layer.
//   0  today: every arrow the gold filament
//   A  colour by decider + kind told by the LINE: attack solid, block dashed,
//      target dotted
//   B  colour by decider + kind told by the END: attack arrowhead, block a
//      flat bar (it stops the attacker), target a ring (a sight)
// `grey=1` greys the whole page: the kinds must still read without hue
// (PRD #11670 story 61, colour-vision deficiency).
import { useSyncExternalStore } from "react";

export type ArrowProtoVariant = "0" | "A" | "B";
export const ARROW_PROTO_VARIANTS: { key: ArrowProtoVariant; label: string }[] =
    [
        { key: "0", label: "0 · today (gold)" },
        { key: "A", label: "A · line style" },
        { key: "B", label: "B · arrow ends" },
    ];

const EVENT = "arrow-proto";
const read = (): string => {
    const q = new URLSearchParams(window.location.search);
    const v = q.get("arrows");
    const variant = v === "0" || v === "B" ? v : "A";
    return `${variant}|${q.get("grey") === "1" ? 1 : 0}`;
};
const subscribe = (cb: () => void) => {
    window.addEventListener(EVENT, cb);
    return () => window.removeEventListener(EVENT, cb);
};

export function useArrowProto(): {
    variant: ArrowProtoVariant;
    grey: boolean;
} {
    const [v, g] = useSyncExternalStore(subscribe, read).split("|");
    return { variant: v as ArrowProtoVariant, grey: g === "1" };
}

export function setArrowProto(p: {
    variant?: ArrowProtoVariant;
    grey?: boolean;
}) {
    const u = new URL(window.location.href);
    if (p.variant) u.searchParams.set("arrows", p.variant);
    if (p.grey !== undefined) u.searchParams.set("grey", p.grey ? "1" : "0");
    window.history.replaceState(window.history.state, "", u);
    window.dispatchEvent(new Event(EVENT));
}
