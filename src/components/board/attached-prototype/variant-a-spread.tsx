// PROTOTYPE A — at rest, the corner peek of today, with the counters on its
// badge. Pointing at the part you SEE (or tapping it) lays every attachment
// out beside the host at full card size; each one is the real card. Nothing
// on the board moves: the spread floats, to the RIGHT of the host
// (spread-placement.ts).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Badge } from "@/components/ui/badge";
import CardImage from "~/components/cards/card-image";
import ProtoCounters from "./proto-counters";
import type { AttachedVariantProps } from "./att-proto-types";
import { SPREAD_GAP, spreadPlacement } from "./spread-placement";

const CLOSE_GRACE_MS = 220;
/** The way from the peek to the spread crosses the host: more time for it. */
const CROSS_HOST_MS = 600;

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

    const open = () => {
        window.clearTimeout(timer.current);
        setAnchor(box.current?.getBoundingClientRect() ?? null);
    };
    const closeSoon = (ms = CLOSE_GRACE_MS) => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setAnchor(null), ms);
    };
    useEffect(() => () => window.clearTimeout(timer.current), []);
    // Touch has no "leave": a tap anywhere else closes it.
    useEffect(() => {
        if (!isOpen) return;
        const onDown = (e: PointerEvent) => {
            const t = e.target as Element;
            if (spread.current?.contains(t) || box.current?.contains(t)) return;
            if (t.closest("[role=menu],[role=dialog]")) return;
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
            e.pointerType === "mouse" && open(),
        onPointerLeave: (e: React.PointerEvent) =>
            e.pointerType === "mouse" &&
            closeSoon(
                box.current?.parentElement?.contains(e.relatedTarget as Node)
                    ? CROSS_HOST_MS
                    : CLOSE_GRACE_MS
            ),
        onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            open();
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
                className="absolute -top-3 -left-3 z-20 flex cursor-pointer gap-0.5"
            >
                <Badge variant="count" className="h-5 min-w-5 px-1">
                    ×{rows.length}
                </Badge>
                {rows.map((r) => (
                    <ProtoCounters key={r.card.id} card={r.card} />
                ))}
            </div>
            {spot &&
                createPortal(
                    <div
                        ref={spread}
                        data-att-spread={spot.side}
                        onPointerEnter={() =>
                            window.clearTimeout(timer.current)
                        }
                        onPointerLeave={(e) =>
                            e.pointerType === "mouse" && closeSoon()
                        }
                        className="fixed z-stack grid"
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
                                    style={{ width: spot.w, height: spot.h }}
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
                    </div>,
                    document.body
                )}
        </>
    );
}
