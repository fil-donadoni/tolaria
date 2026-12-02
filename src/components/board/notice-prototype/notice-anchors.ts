// PROTOTYPE (throwaway) — where the transient surfaces anchor, measured on the
// live board so the variants follow the seat-plate prototype too.
export interface Anchors {
    /** centre x of the play area and the y the news column starts at */
    cx: number;
    top: number;
    /** the controller pod (variant B hangs the status on its top edge) */
    pod: DOMRect | null;
    /** the Pass button: variant A puts Done / Cancel exactly there */
    pass: DOMRect | null;
}

function fixedAncestor(el: HTMLElement | null): HTMLElement | null {
    for (let n = el; n; n = n.parentElement)
        if (getComputedStyle(n).position === "fixed") return n;
    return null;
}

export function measureAnchors(): Anchors {
    const pass = [...document.querySelectorAll<HTMLElement>("button")].find(
        (b) =>
            /^Pass\b/.test(b.textContent?.trim() ?? "") &&
            !b.closest("[data-pod-proto]")
    );
    const pod = fixedAncestor(pass ?? null)?.getBoundingClientRect() ?? null;
    const right = pod ? pod.left : window.innerWidth;
    const cx = right / 2;
    // the opponent plate = the topmost seat plate; the column starts under it
    // when it sits in the centre, at the top edge when it moved to a corner
    const plates = [
        ...document.querySelectorAll<HTMLElement>("[data-arrow-anchor-player]"),
    ].map((p) => p.getBoundingClientRect());
    const opp = plates.sort((a, b) => a.top - b.top)[0];
    const centred = opp && Math.abs(opp.left + opp.width / 2 - cx) < 160;
    return {
        cx,
        top: centred ? opp.bottom + 8 : 12,
        pod,
        pass: pass?.getBoundingClientRect() ?? null,
    };
}

/** The real pod's phase button (opens the stop menu) — the pod prototype
 *  forwards its phase click there. */
export function realPhaseButton(): HTMLButtonElement | null {
    const pass = [...document.querySelectorAll<HTMLElement>("button")].find(
        (b) =>
            /^Pass\b/.test(b.textContent?.trim() ?? "") &&
            !b.closest("[data-pod-proto]")
    );
    return (
        fixedAncestor(pass ?? null)?.querySelector<HTMLButtonElement>(
            "button[aria-expanded]"
        ) ?? null
    );
}

/** The real pod element: the pod prototype mounts INSIDE it, so the real
 *  phase/stop panel (a child of the pod) keeps stacking above the redesign. */
export function realPod(): HTMLElement | null {
    const pass = [...document.querySelectorAll<HTMLElement>("button")].find(
        (b) =>
            /^Pass\b/.test(b.textContent?.trim() ?? "") &&
            !b.closest("[data-pod-proto]")
    );
    return fixedAncestor(pass ?? null);
}
