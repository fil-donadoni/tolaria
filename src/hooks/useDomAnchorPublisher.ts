import { useEffect, useRef, type RefObject } from "react";
import { ANCHORS_REPOSITION_EVENT } from "~/hooks/anchor-reposition";
import { useArrowAnchors, type AnchorKind } from "~/hooks/arrowAnchorContext";
import { visibleRect } from "~/lib/visible-rect";

/** `data-arrow-anchor-*` attribute name per anchor kind. */
const ANCHOR_ATTR: Record<AnchorKind, string> = {
    stack: "data-arrow-anchor-stack",
    permanent: "data-arrow-anchor-permanent",
    player: "data-arrow-anchor-player",
    graveyard: "data-arrow-anchor-graveyard",
    stackTarget: "data-arrow-anchor-stack-target",
};

/** Kinds that live inside the stack panel's scroll container (issue #9326):
 *  a row scrolled out of the panel still has a full-size rect, OUTSIDE the
 *  panel, so its raw rect would start an arrow from nowhere. These kinds are
 *  measured by their VISIBLE part ({@link visibleRect}) — nothing visible, no
 *  anchor, no arrow. */
const CLIPPED_KINDS: ReadonlySet<AnchorKind> = new Set([
    "stack",
    "stackTarget",
]);

/** Where on its box an anchor sits: the centre, except a target line, whose
 *  arrow leaves its LEFT edge (issue #9326 — the arrows run from the line out
 *  across the board, never across the line's own text). */
function anchorPoint(
    kind: AnchorKind,
    r: { left: number; top: number; width: number; height: number }
): { x: number; y: number } {
    return kind === "stackTarget"
        ? { x: r.left, y: r.top + r.height / 2 }
        : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Marker attribute identifying the spatial board root — the coordinate space
 *  every published anchor point lives in. */
const BOARD_ROOT_SELECTOR = "[data-board-root]";

type Published = { kind: AnchorKind; id: string };

/**
 * Publishes board-coordinate centers for the DOM-positioned arrow anchors that
 * have no shared layout placement — the stack panel (arrow source / spell
 * targets), player edge anchors, and graveyard piles (PRD #249, slice #257).
 *
 * These surfaces are discrete panels, not continuously spring-animating cards,
 * so reading their `getBoundingClientRect` is acceptable (the issue allows
 * anchors "only where a placement isn't available"). Battlefield permanents —
 * the cards that DO animate continuously — are published from layout placements
 * by {@link useZoneAnchorPublisher} instead, never measured here.
 *
 * Re-scans on resize (window and board root), scroll, and the shared reposition event
 * (which the stack panel already dispatches as it is dragged), so dragging the
 * stack keeps its arrows attached. It only ever unpublishes anchors it
 * published itself (tracked in a ref), so it never fights the zone publishers
 * over a shared bucket.
 *
 * `extraRootSelector` (#1815 review fixup round 2): every anchor used to live
 * inside `data-board-root`, the coordinate space `board.getBoundingClientRect()`
 * measures from — but `ControllerBottomBar` (the portrait bar) mounts as a
 * SIBLING of that root in `board.tsx`, outside both it and
 * `ArrowAnchorProvider`. The viewer's compact zone-chip anchor
 * (`data-arrow-anchor-graveyard` on the bar's GY chip, `pile-chip.tsx`) lives
 * there, so a scan scoped to `board` alone never finds it — no arrow ever
 * reached a graveyard-card target on the viewer's own graveyard on portrait.
 * An optional second selector, resolved against `document` and merged into the
 * same coordinate space (both rects are viewport-relative from
 * `getBoundingClientRect()`, so subtracting the same `rootRect` origin works
 * regardless of which root an anchor element lives under), closes that gap
 * without moving the chip or duplicating the scan logic per caller.
 */
export function useDomAnchorPublisher(
    boardRef: RefObject<Element | null>,
    kinds: AnchorKind[],
    /** Bump this when the set of anchored elements changes (e.g. stack length)
     *  so freshly-mounted anchors get measured. */
    revision: unknown,
    /** CSS selector for a second root to scan for anchor elements, in addition
     *  to `data-board-root` — e.g. `"[data-controller-bottom-bar]"` for the
     *  portrait bar's inline zone chips, which mount outside the board root. */
    extraRootSelector?: string
): void {
    const registry = useArrowAnchors();
    // `publish` / `unpublish` are stable (defined with empty-dep useCallback in
    // the provider), so depending on them does not re-run the effect on every
    // anchor move — only `revision` / the ref / kind list drive re-subscription.
    const publish = registry?.publish;
    const unpublish = registry?.unpublish;
    // Ids this publisher owns, so cleanup only removes its own anchors.
    const ownedRef = useRef<Published[]>([]);
    const kindsKey = kinds.join(",");

    useEffect(() => {
        const self = boardRef.current;
        if (!self || !publish || !unpublish) return;
        // The passed ref lives inside the board root; anchors are siblings
        // elsewhere in the board, so resolve and query the root itself.
        const board =
            self.closest<HTMLElement>(BOARD_ROOT_SELECTOR) ??
            (self.parentElement as HTMLElement | null);
        if (!board) return;

        const measure = () => {
            const rootRect = board.getBoundingClientRect();
            const nextOwned: Published[] = [];
            const seen: Record<string, Set<string>> = {};
            for (const kind of kinds) {
                seen[kind] = new Set();
                const attr = ANCHOR_ATTR[kind];
                // Merge the board root's own anchors with any published under
                // the optional second root (e.g. the portrait bottom bar) —
                // both rects are viewport-relative, so subtracting the SAME
                // `rootRect` origin below works for either source.
                const els = [
                    ...board.querySelectorAll<HTMLElement>(`[${attr}]`),
                    ...(extraRootSelector
                        ? document.querySelectorAll<HTMLElement>(
                              `${extraRootSelector} [${attr}]`
                          )
                        : []),
                ];
                els.forEach((el) => {
                    const id = el.getAttribute(attr);
                    if (!id) return;
                    // PROTOTYPE (issue #11687) — the seat medallion hides
                    // the nameplate: a player arrow lands on its ring.
                    const ring =
                        kind === "player"
                            ? document.querySelector<HTMLElement>(
                                  `[data-proto-player-ring="${id}"]`
                              )
                            : null;
                    // PROTOTYPE (issue #11687, owner verdict): a stack
                    // object's arrows leave from its card image.
                    const art =
                        kind === "stack" || kind === "stackTarget"
                            ? el
                                  .closest("[data-arrow-anchor-stack]")
                                  ?.querySelector<HTMLElement>(
                                      "[data-proto-stack-art]"
                                  )
                            : null;
                    const artRect = art ? visibleRect(art) : null;
                    const r = ring
                        ? ring.getBoundingClientRect()
                        : artRect
                          ? artRect
                          : CLIPPED_KINDS.has(kind)
                            ? visibleRect(el)
                            : el.getBoundingClientRect();
                    // Scrolled out of its panel: no anchor (see CLIPPED_KINDS).
                    if (!r) return;
                    // A `display:none` ancestor (BoardPileChips' hidden dialog
                    // wrapper, the portrait Zones drawer while closed)
                    // collapses this element to an all-zero rect. Publishing
                    // it would draw graveyard-card arrows (Regrowth, Raise
                    // Dead, Animate Dead) to the board's top-left corner — no
                    // anchor beats a wrong anchor, so skip it. If this
                    // publisher previously owned a real anchor for this id,
                    // omitting it from `seen` below lets the vanished-anchor
                    // cleanup unpublish the stale point.
                    if (r.width === 0 && r.height === 0) return;
                    const p = anchorPoint(artRect ? "stack" : kind, r);
                    publish(kind, id, {
                        x: p.x - rootRect.left,
                        y: p.y - rootRect.top,
                    });
                    seen[kind].add(id);
                    nextOwned.push({ kind, id });
                });
            }
            // Drop only the anchors THIS publisher placed last pass that have
            // since vanished (resolved stack item, pile unmounted) — never
            // touch anchors a zone publisher owns.
            for (const prev of ownedRef.current) {
                if (!seen[prev.kind]?.has(prev.id)) {
                    unpublish(prev.kind, prev.id);
                }
            }
            ownedRef.current = nextOwned;
        };

        measure();

        // Settle re-measures. Event-driven measuring alone is not enough: the
        // anchored panels move through motion/react LAYOUT flights (a stack row
        // flies in from the hand via `layoutId`), which fire no
        // resize/scroll/reposition event — measuring once at commit time
        // samples the FLIP START rect (the card's hand position), so the arrow
        // stayed pinned to where the card came from.
        //
        // Deliberately NOT a per-frame rAF loop: publishing every frame
        // re-renders the board mid-flight, which re-projects the running layout
        // animation and visibly DEFORMS the card image. A few re-measures
        // spread across the flight's settle window correct the anchor without
        // touching React state while the card is in motion.
        const settleTimers = [120, 320, 620, 1000].map((ms) =>
            window.setTimeout(measure, ms)
        );

        const onChange = () => measure();
        window.addEventListener("resize", onChange);
        document.addEventListener("scroll", onChange, true);
        window.addEventListener(ANCHORS_REPOSITION_EVENT, onChange);
        // The board root can reflow with no window event (issue #6236): the
        // desktop debug sheet gives up its width through an animated
        // `margin-left` on the board area (issue #3493), which moves every
        // nameplate / stack row / pile inside it. A ResizeObserver delivers at
        // most one callback per frame, only while the root is changing size.
        const rootObserver =
            typeof ResizeObserver === "undefined"
                ? null
                : new ResizeObserver(onChange);
        rootObserver?.observe(board);
        // The second root reflows on its own (the portrait bar's command row
        // wraps), carrying the viewer's zone-chip anchor with it.
        const extraRoot = extraRootSelector
            ? document.querySelector(extraRootSelector)
            : null;
        if (extraRoot) rootObserver?.observe(extraRoot);
        return () => {
            rootObserver?.disconnect();
            for (const t of settleTimers) window.clearTimeout(t);
            window.removeEventListener("resize", onChange);
            document.removeEventListener("scroll", onChange, true);
            window.removeEventListener(ANCHORS_REPOSITION_EVENT, onChange);
            // Release this publisher's anchors on unmount.
            for (const owned of ownedRef.current) {
                unpublish(owned.kind, owned.id);
            }
            ownedRef.current = [];
        };
        // Re-run only when the board ref, the anchored-element set (revision),
        // the kind list, or the extra-root selector changes — NOT on every
        // publish (publish/unpublish are stable).
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [boardRef, revision, kindsKey, extraRootSelector, publish, unpublish]);
}
