// PROTOTYPE (throwaway) — `?empty=0|A|B|C` reader, see empty-proto.tsx.
import { useSyncExternalStore } from "react";

export type EmptyVariant = "0" | "A" | "B" | "C";
const read = (): EmptyVariant => {
    const v = new URLSearchParams(window.location.search).get("empty");
    return v === "0" || v === "A" || v === "B" ? v : "C"; // verdict: C
};
const subscribe = (cb: () => void) => {
    window.addEventListener("empty-proto", cb);
    return () => window.removeEventListener("empty-proto", cb);
};
export const useEmptyVariant = (): EmptyVariant =>
    useSyncExternalStore(subscribe, read);
