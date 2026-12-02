// PROTOTYPE (throwaway) — `?lj=0|A` (page light & motion), `?decks=0|A|B`.
import { useSyncExternalStore } from "react";

export type DecksVariant = "0" | "A" | "B";
export const DECKS_VARIANTS: { key: DecksVariant; label: string }[] = [
    { key: "0", label: "0 · today" },
    { key: "A", label: "A · format bar" },
    { key: "B", label: "B · format rail" },
];
const snap = () => {
    const p = new URLSearchParams(window.location.search);
    const d = p.get("decks");
    return `${p.get("lj") === "0" ? 0 : 1}|${d === "0" || d === "B" ? d : "A"}`;
};
const subscribe = (cb: () => void) => {
    window.addEventListener("lobby-proto", cb);
    return () => window.removeEventListener("lobby-proto", cb);
};
export function useLobbyProto(): { juice: boolean; decks: DecksVariant } {
    const [j, d] = useSyncExternalStore(subscribe, snap).split("|");
    return { juice: j === "1", decks: d as DecksVariant };
}
export function setLobbyProto(next: { juice?: boolean; decks?: DecksVariant }) {
    const u = new URL(window.location.href);
    if (next.juice !== undefined)
        u.searchParams.set("lj", next.juice ? "A" : "0");
    if (next.decks) u.searchParams.set("decks", next.decks);
    window.history.replaceState(window.history.state, "", u);
    window.dispatchEvent(new Event("lobby-proto"));
}
