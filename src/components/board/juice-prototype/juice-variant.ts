// PROTOTYPE (throwaway) — `?juice=0|A|B` reader, see juice-proto.tsx.
import { useSyncExternalStore } from "react";

export type JuiceVariant = "0" | "A" | "B";
export const JUICE_VARIANTS: { key: JuiceVariant; label: string }[] = [
    { key: "0", label: "0 · today" },
    { key: "A", label: "A · discreet" },
    { key: "B", label: "B · marked" },
];
const read = (): JuiceVariant => {
    const v = new URLSearchParams(window.location.search).get("juice");
    return v === "0" || v === "B" ? v : "A";
};
const subscribe = (cb: () => void) => {
    window.addEventListener("juice-proto", cb);
    return () => window.removeEventListener("juice-proto", cb);
};
export const useJuiceVariant = (): JuiceVariant =>
    useSyncExternalStore(subscribe, read);
export function setJuiceVariant(v: JuiceVariant) {
    const u = new URL(window.location.href);
    u.searchParams.set("juice", v);
    window.history.replaceState(window.history.state, "", u);
    window.dispatchEvent(new Event("juice-proto"));
}
