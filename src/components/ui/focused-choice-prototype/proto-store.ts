// PROTOTYPE (issue #15260), never ships. Three layouts of the Focused Choice,
// switchable with `?fcProto=1&variant=A|B|C`, on every real Focused Choice of a
// game and, with `&scene=`, on six fixed screens over whatever page is open.
import { useSyncExternalStore } from "react";

export const VARIANTS = [
    { key: "A", name: "Action bar" },
    { key: "B", name: "Side column" },
    { key: "C", name: "Answer plates" },
    { key: "0", name: "Today" },
] as const;
export type Variant = (typeof VARIANTS)[number]["key"];

export const SCENES = [
    { key: "keep", name: "Keep or mulligan" },
    { key: "bottom", name: "Mulligan bottoming" },
    { key: "order", name: "Arrange the top (Ponder)" },
    { key: "kicker", name: "One kicker" },
    { key: "offspring", name: "One offspring" },
    { key: "costs", name: "Several costs and X" },
    { key: "kickers", name: "Two kickers (Cetavolver)" },
    { key: "modes", name: "Choose three (Mystic Confluence)" },
    { key: "scry", name: "Scry 3" },
    { key: "surveil", name: "Surveil 2 (key S)" },
] as const;
export type Scene = (typeof SCENES)[number]["key"];

type Proto = { variant: Variant; scene: Scene | null };
const KEY = "proto-focused-choice";
const listeners = new Set<() => void>();

function read(): Proto | null {
    if (!import.meta.env.DEV) return null;
    const q = new URLSearchParams(window.location.search);
    if (q.has("fcProto"))
        return {
            variant: (q.get("variant") as Variant) ?? "A",
            scene: q.get("scene") as Scene | null,
        };
    try {
        return JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Proto;
    } catch {
        return null;
    }
}
let current = read();
if (current) sessionStorage.setItem(KEY, JSON.stringify(current));

export function setProto(next: Proto) {
    current = next;
    sessionStorage.setItem(KEY, JSON.stringify(next));
    const q = new URLSearchParams(window.location.search);
    q.set("fcProto", "1");
    q.set("variant", next.variant);
    if (next.scene) q.set("scene", next.scene);
    else q.delete("scene");
    window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}?${q}`
    );
    listeners.forEach((l) => l());
}

export function useProto(): Proto | null {
    return useSyncExternalStore(
        (l) => {
            listeners.add(l);
            return () => listeners.delete(l);
        },
        () => current
    );
}

/** The layout to draw, null for today's. */
export function useProtoVariant(): "A" | "B" | "C" | null {
    const v = useProto()?.variant;
    return v === "A" || v === "B" || v === "C" ? v : null;
}
