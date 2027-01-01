// PROTOTYPE (issue #15260): one optional cost of a cast, as the variants draw it.
import type { ReactNode } from "react";

export type CostLine = {
    key: string;
    label: string;
    kind: "toggle" | "count";
    value: string;
    onChange: (next: string) => void;
    min?: number;
    max?: number;
    note?: string;
    /** What paying it gives, in the card's own words. */
    effect?: string;
    /** More to choose once paid (the distinct colours of a kicked X). */
    extra?: ReactNode;
};

export const isPaid = (l: CostLine) => l.value !== "0" && l.value !== "";

export function stateText(l: CostLine): string {
    if (l.key === "x") return l.value ? `X is ${l.value}` : "Choose a number";
    if (!isPaid(l)) return "Not paying";
    return l.kind === "count" ? `Paying ${l.value}×` : "Paying";
}
