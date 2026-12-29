// PROTOTYPE A — at rest, the corner peek of today, with the counters on its
// badge. Pointing at the part you SEE (or tapping it) lays every attachment
// out beside the host at full card size; each one is the real card. Nothing
// on the board moves: the spread floats, to the RIGHT of the host
// (spread-placement.ts).
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import CardImage from "~/components/cards/card-image";
import ProtoCounters from "./proto-counters";
import type { AttachedVariantProps } from "./att-proto-types";
import { useTargetingSession } from "~/hooks/useTargetingSession";
import { useArrowHighlight } from "~/hooks/arrowHighlightContext";
import BoardFocusLayer from "../board-focus-layer";
import { SPREAD_GAP, spreadPlacement } from "./spread-placement";

/** Brushing past the peek must not flash the whole board. */
const OPEN_DWELL_MS = 120;
const CLOSE_GRACE_MS = 220;
/** Where the pointer still belongs to the open spread, outside its box. */
const OWN_SURFACES =
    "[data-card-preview-dock],[data-card-preview-anchored],[role=menu],[role=dialog]";

/** The host's box as SEEN: a tapped card is turned a quarter. */
function seenBox(r: DOMRect, tapped: boolean): DOMRect {
    if (!tapped) return r;
    const d = (r.height - r.width) / 2;
    return new DOMRect(r.left - d, r.top + d, r.height, r.width);
}

export default function VariantASpread({
    host,
    rows,
    renderCard,
}: AttachedVariantProps) {
    const box = useRef<HTMLDivElement>(null);
    const spread = useRef<HTMLDivElement>(null);
    const timer = useRef<number | undefined>(undefined);
    const [anchor, setAnchor] = useState<DOMRect | null>(null);
    const tapped = host.isTapped === true;
    const isOpen = anchor !== null;
    const channel = useArrowHighlight();
    // An open target choice already dims the board around its legal targets.
    const targeting = useTargetingSession() !== null;
    const [byTouch, setByTouch] = useState(false);
    const hostNode = useMemo(() => new Set([host.id]), [host.id]);
    // The relationship, for the board's own highlight: rings on its cards,
    // everything else dimmed.
    const setGroup = channel?.setGroup;
    const groupKey = [host.id, ...rows.map((r) => r.card.id)].join(",");
    useEffect(() => {
        if (!isOpen || !setGroup) return;
        setGroup(new Set(groupKey.split(",")));
        return () => setGroup(null);
    }, [isOpen, setGroup, groupKey]);
    const spot =
        anchor &&
        spreadPlacement(
            seenBox(anchor, tapped),
            rows.length,
            rows.some((r) => r.depth > 0),
            { width: window.innerWidth, height: window.innerHeight },
            window.matchMedia("(hover: hover)").matches,
            document
                .querySelector(
                    "[data-controller-pod],[data-controller-landscape-strip],[data-controller-bottom-bar]"
                )
                ?.getBoundingClientRect() ?? null
        );

    const open = (touch: boolean) => {
        window.clearTimeout(timer.current);
        setByTouch(touch);
        setAnchor(box.current?.getBoundingClientRect() ?? null);
    };
    const openSoon = () => {
        window.clearTimeout(timer.current);
        if (isOpen) return;
        timer.current = window.setTimeout(() => open(false), OPEN_DWELL_MS);
    };
    useEffect(() => () => window.clearTimeout(timer.current), []);
    // The mouse keeps it open anywhere in the box around peek, host and spread:
    // the way to a card crosses the host or the board beside it.
    useEffect(() => {
        if (!isOpen || byTouch) return;
        let pending = false;
        const keep = () => {
            pending = false;
            window.clearTimeout(timer.current);
        };
        const leave = () => {
            if (pending) return;
            pending = true;
            timer.current = window.setTimeout(
                () => setAnchor(null),
                CLOSE_GRACE_MS
            );
        };
        const onMove = (e: PointerEvent) => {
            const els = [
                spread.current,
                ...(box.current?.parentElement?.querySelectorAll(
                    "[data-att-hot],[data-att-badge],[data-tap-visual]"
                ) ?? []),
            ];
            const rects = els.flatMap((el) =>
                el ? [el.getBoundingClientRect()] : []
            );
            const within =
                e.clientX >= Math.min(...rects.map((q) => q.left)) &&
                e.clientX <= Math.max(...rects.map((q) => q.right)) &&
                e.clientY >= Math.min(...rects.map((q) => q.top)) &&
                e.clientY <= Math.max(...rects.map((q) => q.bottom));
            const own =
                e.target instanceof Element && e.target.closest(OWN_SURFACES);
            if (within || own) keep();
            else leave();
        };
        document.addEventListener("pointermove", onMove, true);
        document.documentElement.addEventListener("mouseleave", leave);
        return () => {
            document.removeEventListener("pointermove", onMove, true);
            document.documentElement.removeEventListener("mouseleave", leave);
        };
    }, [isOpen, byTouch]);
    // Touch has no "leave": a tap anywhere else closes it.
    useEffect(() => {
        if (!isOpen) return;
        const onDown = (e: PointerEvent) => {
            const t = e.target as Element;
            if (spread.current?.contains(t) || box.current?.contains(t)) return;
            if (t.closest("[role=menu],[role=dialog],[data-att-backdrop]"))
                return;
            setAnchor(null);
        };
        const onResize = () => setAnchor(null);
        document.addEventListener("pointerdown", onDown, true);
        window.addEventListener("resize", onResize);
        return () => {
            document.removeEventListener("pointerdown", onDown, true);
            window.removeEventListener("resize", onResize);
        };
    }, [isOpen]);

    const hot = {
        onPointerEnter: (e: React.PointerEvent) =>
            e.pointerType === "mouse" && openSoon(),
        onPointerLeave: () => {
            if (!isOpen) window.clearTimeout(timer.current);
        },
        onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            open((e.nativeEvent as PointerEvent).pointerType === "touch");
        },
    };
    const top = rows.filter((r) => r.depth === 0).slice(0, 5);

    return (
        <>
            <div ref={box} className="pointer-events-none absolute inset-0 z-0">
                {[...top].reverse().map((r, ri) => {
                    const out = 12 + (top.length - 1 - ri) * 3;
                    return (
                        <div
                            key={r.card.id}
                            // The outermost and the innermost span them all.
                            data-focus-node={
                                ri === 0 || ri === top.length - 1
                                    ? host.id
                                    : undefined
                            }
                            className={`absolute overflow-hidden card-corner shadow-resting ${r.ringClass}`}
                            style={{
                                top: `-${out}%`,
                                left: `-${out}%`,
                                width: "58%",
                                height: "58%",
                            }}
                        >
                            <CardImage
                                card={r.card}
                                sizes="70px"
                                includeThumb
                            />
                        </div>
                    );
                })}
            </div>
            {/* The hit area is what shows, tapped or not. */}
            <div
                {...hot}
                data-att-hot
                className="absolute z-20 cursor-pointer"
                style={{
                    top: "-14%",
                    left: "-14%",
                    width: "60%",
                    height: tapped ? "28%" : "14%",
                }}
            />
            <div
                {...hot}
                data-att-hot
                className="absolute z-20 cursor-pointer"
                style={{ top: 0, left: "-14%", width: "14%", height: "46%" }}
            />
            <div
                {...hot}
                data-att-badge
                data-focus-node={host.id}
                className="absolute -top-3 -left-3 z-20 flex cursor-pointer gap-0.5"
            >
                <Badge variant="count" className="h-5 min-w-5 px-1">
                    ×{rows.length}
                </Badge>
                {rows.map((r) => (
                    <ProtoCounters key={r.card.id} card={r.card} />
                ))}
            </div>
            {spot && (
                <BoardFocusLayer
                    boardRef={box}
                    nodes={hostNode}
                    veil={!targeting}
                >
                    {() => (
                        <>
                            {/* Touch: the dimmed board is a dismiss surface, never a
                        way to play a card you cannot read. */}
                            {byTouch && (
                                <div
                                    data-att-backdrop
                                    className="fixed inset-0 z-modal"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setAnchor(null);
                                    }}
                                />
                            )}
                            <div
                                ref={spread}
                                data-att-spread={spot.side}
                                className="fixed z-modal grid"
                                style={{
                                    left: spot.left,
                                    top: spot.top,
                                    gap: SPREAD_GAP,
                                    gridTemplateColumns: `repeat(${spot.perRow}, ${spot.w}px)`,
                                }}
                            >
                                {rows.map((r) => (
                                    <div key={r.card.id}>
                                        <div
                                            className="card-corner shadow-floating"
                                            style={{
                                                width: spot.w,
                                                height: spot.h,
                                            }}
                                        >
                                            {renderCard(r.card)}
                                        </div>
                                        {r.depth > 0 && (
                                            <div className="mt-0.5 truncate rounded-control bg-surface-base px-1 type-secondary text-text-muted">
                                                on {r.on}
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </BoardFocusLayer>
            )}
        </>
    );
}
