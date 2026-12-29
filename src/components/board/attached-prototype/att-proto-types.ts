// PROTOTYPE — the props every variant receives.
import type { ReactNode } from "react";
import type { CardInstance } from "~/types/game";

export type AttachedRow = {
    card: CardInstance;
    name: string;
    /** 0 = on the host; 1+ = an Aura on an Aura (CR 303.4). */
    depth: number;
    /** What THIS one is attached to. */
    on: string;
    /** The ring the real card would wear now, "" for none. */
    ringClass: string;
};

export type AttachedVariantProps = {
    host: CardInstance;
    hostName: string;
    rows: AttachedRow[];
    /** The real, fully wired board card (click, Card Menu, preview). */
    renderCard: (card: CardInstance) => ReactNode;
    openPile: () => void;
};
