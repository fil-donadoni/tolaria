// PROTOTYPE (throwaway) — the live rects the phone seat layouts anchor to,
// measured off the real board twice a second (the prototype never edits the
// board's own band arithmetic; it lays its pieces into space the CSS of each
// variant makes).
import { useEffect, useState } from "react";

export type Rect = { left: number; top: number; right: number; bottom: number };

export type PhoneGeometry = {
    vw: number;
    vh: number;
    oppHand: Rect | null;
    selfHand: Rect | null;
    /** the portrait bar's life tab ("You") */
    lifeTab: Rect | null;
    oppPlate: Rect | null;
    selfPlate: Rect | null;
};

const rect = (el: Element | null | undefined): Rect | null => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
};

const hand = (owner: string) =>
    rect(
        document.querySelector(
            `[data-zone-drop="hand"][data-zone-owner="${owner}"]`
        )
    );

export function usePhoneGeometry(
    selfId: string | undefined,
    oppId: string | undefined,
    active: boolean
): PhoneGeometry | null {
    const [g, setG] = useState<PhoneGeometry | null>(null);
    useEffect(() => {
        if (!active || !selfId || !oppId) return;
        const m = () =>
            setG({
                vw: window.innerWidth,
                vh: window.innerHeight,
                oppHand: hand(oppId),
                selfHand: hand(selfId),
                lifeTab: rect(
                    document
                        .querySelector("[data-controller-self-life]")
                        ?.closest("button")
                ),
                oppPlate: rect(
                    document.querySelector(
                        `[data-arrow-anchor-player="${oppId}"]`
                    )
                ),
                selfPlate: rect(
                    document.querySelector(
                        `[data-arrow-anchor-player="${selfId}"]`
                    )
                ),
            });
        m();
        const t = window.setInterval(m, 500);
        return () => window.clearInterval(t);
    }, [active, selfId, oppId]);
    return active ? g : null;
}
