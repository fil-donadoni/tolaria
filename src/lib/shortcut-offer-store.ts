import { useSyncExternalStore } from "react";
import type { ShortcutOffer } from "@convex/gre/types";

/** The certified shortcut on offer to the viewer (CR 733.2a) and the call
 *  that proposes it. Published by `ShortcutOfferSync`, the one component that
 *  talks to the server; read by `useControllerActions`, which only draws it.
 *  Keeping the two apart leaves the controller's action list free of any
 *  server read of its own. */
export type ShortcutOfferView = {
    offer: ShortcutOffer | null;
    propose: () => Promise<void>;
};

const NONE: ShortcutOfferView = {
    offer: null,
    propose: async () => {},
};

let current: ShortcutOfferView = NONE;
const listeners = new Set<() => void>();

export function publishShortcutOffer(next: ShortcutOfferView | null): void {
    current = next ?? NONE;
    listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useShortcutOfferView(): ShortcutOfferView {
    return useSyncExternalStore(
        subscribe,
        () => current,
        () => current
    );
}
