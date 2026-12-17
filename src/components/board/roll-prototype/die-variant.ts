// PROTOTYPE (throwaway, issue #11680) — `?die=0|A|B|C`: which twenty-sided die
// the opening roll throws. Same throw for A, B and C, so the owner judges the
// die and not the motion.
//   0  today      flat ivory, fixed shades (CSS)
//   A  ivory      carved, inked numerals; lit every frame (CSS 3D)
//   B  obsidian   polished black stone, ivory inlay (WebGL, no dependency)
//   C  glass      cut glass in the seat's colour, refracting (WebGL)
import { useSyncExternalStore } from "react";

export type DieVariant = "0" | "A" | "B" | "C";
export const DIE_VARIANTS: { key: DieVariant; label: string }[] = [
    { key: "0", label: "0 · today" },
    { key: "A", label: "A · carved ivory" },
    { key: "B", label: "B · obsidian" },
    { key: "C", label: "C · cut glass" },
];
const read = (): DieVariant => {
    const v = new URLSearchParams(window.location.search).get("die");
    return v === "0" || v === "B" || v === "C" ? v : "A";
};
const subscribe = (cb: () => void) => {
    window.addEventListener("die-proto", cb);
    return () => window.removeEventListener("die-proto", cb);
};
export const useDieVariant = (): DieVariant =>
    useSyncExternalStore(subscribe, read);
export function setDieVariant(v: DieVariant) {
    const u = new URL(window.location.href);
    u.searchParams.set("die", v);
    window.history.replaceState(window.history.state, "", u);
    window.dispatchEvent(new Event("die-proto"));
}
export function cycleDieVariant(delta: number) {
    const i = DIE_VARIANTS.findIndex((v) => v.key === read());
    const n = DIE_VARIANTS.length;
    setDieVariant(DIE_VARIANTS[(i + delta + n) % n].key);
}
