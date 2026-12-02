// PROTOTYPE (throwaway) — dispatch one effect, in one grammar, on one card.
import { type FxCtx, type FxKind, playReduced, reducedMotion } from "./fx-dom";
import * as A from "./fx-variant-a";
import * as B from "./fx-variant-b";
import * as C from "./fx-variant-c";
import * as D from "./fx-variant-d";

export const FX_GRAMMARS = { D, A, B, C } as const;
export type FxGrammar = keyof typeof FX_GRAMMARS;
export const FX_KEYS = Object.keys(FX_GRAMMARS) as FxGrammar[];
export const FX_KINDS: FxKind[] = ["damage", "destroy", "exile", "bounce"];

export const PERMANENT = "[data-arrow-anchor-permanent]";

function midY() {
    const mid = document.querySelector("[data-board-mid-line]");
    return mid ? mid.getBoundingClientRect().top : window.innerHeight / 2;
}

export function playFx(
    grammar: FxGrammar,
    kind: FxKind,
    card: HTMLElement,
    speed: number,
    sourceEl: HTMLElement | null
) {
    const rect = card.getBoundingClientRect();
    const mine = rect.top + rect.height / 2 > midY();
    // No explicit source: the cause comes from the opposing seat's plate.
    const plates = [
        ...document.querySelectorAll<HTMLElement>("[data-seat-plate]"),
    ]
        .map((e) => e.getBoundingClientRect())
        .sort((a, b) => a.top - b.top);
    const fallback =
        (mine ? plates[0] : plates[plates.length - 1]) ??
        new DOMRect(window.innerWidth / 2, mine ? 0 : window.innerHeight, 1, 1);
    const ctx: FxCtx = {
        card,
        rect,
        mine,
        source: sourceEl?.isConnected
            ? sourceEl.getBoundingClientRect()
            : fallback,
        ms: (n) => n / speed,
    };
    if (reducedMotion()) playReduced(kind, ctx);
    else FX_GRAMMARS[grammar][kind](ctx);
}
