// PROTOTYPE (throwaway) — preview one mark on one card, by hand.
import { type FxCtx, type FxKind, rotationOf } from "./fx-dom";
import { counter, token } from "./fx-events";
import * as D from "./fx-variant-d";

export { PERMANENT } from "./fx-selectors";

export const ARMABLE = [
    "damage",
    "counter",
    "destroy",
    "sacrifice",
    "exile",
    "bounce",
    "token",
] as const;
export type ArmedKind = FxKind | (typeof ARMABLE)[number];

export function playFx(kind: ArmedKind, card: HTMLElement, speed: number) {
    const rect = card.getBoundingClientRect();
    const mid = document.querySelector("[data-board-mid-line]");
    const midY = mid ? mid.getBoundingClientRect().top : window.innerHeight / 2;
    const ctx: FxCtx = {
        card,
        rect,
        mine: rect.top + rect.height / 2 > midY,
        source: rect,
        ms: (n) => n / speed,
        rot: rotationOf(card),
    };
    if (kind === "counter") return counter(ctx);
    if (kind === "token") return token(ctx);
    D[kind](ctx);
}
