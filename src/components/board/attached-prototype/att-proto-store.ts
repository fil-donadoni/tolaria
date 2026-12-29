// PROTOTYPE (attached permanents: counters readable, clicks that land) —
// throwaway, branch prototype/attached-permanents, never merged.
//   /game/<id>?attProto=1&variant=<0|A|B|C>   (dev builds only)
import { useSyncExternalStore } from "react";

const EVENT = "attproto:change";

export const ATT_PROTO_VARIANTS = [
    { key: "0", name: "Today" },
    { key: "A", name: "Spread on hover / tap" },
    { key: "B", name: "Shelf on the host" },
    { key: "C", name: "Medallions on the edge" },
] as const;

export function readAttProtoVariant(): string | null {
    if (!import.meta.env.DEV) return null;
    const q = new URLSearchParams(window.location.search);
    return q.has("attProto") ? (q.get("variant") ?? "A") : null;
}

export function writeAttProtoVariant(variant: string) {
    const q = new URLSearchParams(window.location.search);
    q.set("attProto", "1");
    q.set("variant", variant);
    window.history.replaceState(null, "", `${window.location.pathname}?${q}`);
    window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
    window.addEventListener(EVENT, cb);
    return () => window.removeEventListener(EVENT, cb);
}

export function useAttProtoVariant(): string | null {
    return useSyncExternalStore(subscribe, readAttProtoVariant, () => null);
}
