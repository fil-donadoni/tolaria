// PROTOTYPE (throwaway) — `?medal=0|A|B` (desktop, plate-proto.tsx),
// `?phone=A|B|C` (phones, phone-plate-proto.tsx), `mc=1` six counters.
import { useEffect, useState, useSyncExternalStore } from "react";

export type PlateVariant = "0" | "A" | "B";
export const PLATE_PROTO_VARIANTS: { key: PlateVariant; label: string }[] = [
    { key: "0", label: "0 · today" },
    { key: "A", label: "A · medallion" },
    { key: "B", label: "B · plaque" },
];
export type PhoneVariant = "A" | "B" | "C";
export const PHONE_PROTO_VARIANTS: { key: PhoneVariant; label: string }[] = [
    { key: "A", label: "A · ring in the bar" },
    { key: "B", label: "B · ring by the hand" },
    { key: "C", label: "C · counters only" },
];
const snap = (): string => {
    const p = new URLSearchParams(window.location.search);
    const v = p.get("medal");
    const ph = p.get("phone");
    return `${v === "0" || v === "B" ? v : "A"}|${p.get("mc") === "1" ? 1 : 0}|${ph === "B" || ph === "C" ? ph : "A"}`;
};
const subscribe = (cb: () => void) => {
    window.addEventListener("plate-proto", cb);
    return () => window.removeEventListener("plate-proto", cb);
};
export function usePlateProto(): {
    variant: PlateVariant;
    crowded: boolean;
    phone: PhoneVariant;
} {
    const [v, c, ph] = useSyncExternalStore(subscribe, snap).split("|");
    return {
        variant: v as PlateVariant,
        crowded: c === "1",
        phone: ph as PhoneVariant,
    };
}
export function setPlateProto(next: {
    variant?: PlateVariant;
    crowded?: boolean;
    phone?: PhoneVariant;
}) {
    const u = new URL(window.location.href);
    if (next.variant) u.searchParams.set("medal", next.variant);
    if (next.phone) u.searchParams.set("phone", next.phone);
    if (next.crowded !== undefined)
        u.searchParams.set("mc", next.crowded ? "1" : "0");
    window.history.replaceState(window.history.state, "", u);
    window.dispatchEvent(new Event("plate-proto"));
}

/** Whose turn it is, read off the real pod's strip (prototype shortcut). */
export function useMyTurn(): boolean {
    const [mine, setMine] = useState(true);
    useEffect(() => {
        const read = () => {
            const t = document.querySelector(
                "[data-controller-turn-strip]"
            )?.textContent;
            if (t) setMine(/your turn/i.test(t));
        };
        read();
        const id = window.setInterval(read, 400);
        return () => window.clearInterval(id);
    }, []);
    return mine;
}
