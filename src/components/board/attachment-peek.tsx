import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import CardImage from "~/components/cards/card-image";
import { useArrowHighlight } from "~/hooks/arrowHighlightContext";
import { useAttachmentSpread } from "~/hooks/useAttachmentSpread";
import { peekGroups } from "~/lib/attachment";
import type { AttachmentRow } from "~/types/battlefield";
import type { CardInstance } from "~/types/game";
import AttachmentSpread from "./attachment-spread";
import CardsPile from "./cards-pile";
import CounterChips from "./counter-chips";

/** Overhang of the front attachment, the step of each one behind it, and
 *  their size: % of the host's box. */
const BASE_OUT_PCT = 12;
const STEP_PCT = 3;
const SIZE_PCT = 58;
/** A handful is enough to read "several"; the badge carries the true count. */
const MAX_PEEK = 5;

type AttachmentPeekProps = {
    host: CardInstance;
    hostName: string;
    /** Never empty. */
    rows: readonly AttachmentRow[];
    /** The host's own combat lift: the peek moves with it. */
    lift: { className: string; translate: string | undefined };
    /** The fully wired board card. */
    renderCard: (card: CardInstance) => ReactNode;
    onPileCardClick: (card: CardInstance) => void;
    pileCaptionFor: (card: CardInstance) => string | null;
};

/**
 * The attachments of a host at rest (CR 303.4 Auras, CR 301.5 Equipment, issue
 * #15124): a corner peek behind it, and in front the count with every
 * attachment's counters. Pointing at the part that shows, or tapping it, lays
 * them out beside the host ({@link AttachmentSpread}).
 *
 * The peek is inert art. It still publishes every attachment's arrow anchor,
 * so a focus, a feedback mark or a popover finds them while the spread is
 * closed.
 */
export default function AttachmentPeek({
    host,
    hostName,
    rows,
    lift,
    renderCard,
    onPileCardClick,
    pileCaptionFor,
}: AttachmentPeekProps) {
    const lit = useArrowHighlight()?.nodes ?? null;
    const spread = useAttachmentSpread({
        nodeKey: [host.id, ...rows.map((r) => r.card.id)].join(" "),
        count: rows.length,
        captioned: rows.some((r) => r.depth > 0),
        tapped: host.isTapped === true,
    });
    const focusNode = spread.spot ? host.id : undefined;
    const peek = peekGroups(rows, MAX_PEEK);
    const layer = `pointer-events-none absolute inset-0 ${lift.className} transition duration-250`;

    return (
        <>
            <div
                ref={spread.boxRef}
                className={`${layer} z-0`}
                style={{ translate: lift.translate }}
            >
                {/* Back to front, so the first attachment ends up on top. */}
                {peek
                    .map(({ row, carries }, i) => {
                        const out = BASE_OUT_PCT + i * STEP_PCT;
                        const id = row.card.id;
                        const dimmed =
                            lit !== null &&
                            ![id, ...carries].some((x) => lit.has(x));
                        // The innermost and the outermost span them all.
                        const edge = i === 0 || i === peek.length - 1;
                        return (
                            <div
                                key={id}
                                data-arrow-anchor-permanent={id}
                                data-focus-node={edge ? focusNode : undefined}
                                className={`absolute overflow-hidden card-corner shadow-resting transition-opacity duration-250 ${row.ringClass}`}
                                style={{
                                    top: `-${out}%`,
                                    left: `-${out}%`,
                                    width: `${SIZE_PCT}%`,
                                    height: `${SIZE_PCT}%`,
                                    opacity: dimmed ? 0.4 : 1,
                                }}
                            >
                                <CardImage
                                    card={row.card}
                                    sizes="70px"
                                    includeThumb
                                />
                                {carries.map((carried) => (
                                    <span
                                        key={carried}
                                        data-arrow-anchor-permanent={carried}
                                        className="absolute inset-0"
                                    />
                                ))}
                            </div>
                        );
                    })
                    .reverse()}
            </div>
            <div
                ref={spread.triggerRef}
                className={`${layer} z-20`}
                style={{ translate: lift.translate }}
            >
                {/* What shows of the peek, whether the host is turned or not:
                    the host's own box never turns and would take the click. */}
                <div
                    {...spread.triggerProps}
                    className="pointer-events-auto absolute cursor-pointer"
                    style={{
                        top: "-14%",
                        left: "-14%",
                        width: "60%",
                        height: host.isTapped ? "28%" : "14%",
                    }}
                />
                <div
                    {...spread.triggerProps}
                    className="pointer-events-auto absolute cursor-pointer"
                    style={{
                        top: 0,
                        left: "-14%",
                        width: "14%",
                        height: "46%",
                    }}
                />
                <button
                    type="button"
                    {...spread.triggerProps}
                    data-focus-node={focusNode}
                    aria-label={`${rows.length} attached to ${hostName}`}
                    aria-expanded={spread.spot !== null}
                    className="pointer-events-auto absolute -top-3 -left-3 flex cursor-pointer gap-0.5"
                >
                    <Badge variant="count" className="h-5 min-w-5 px-1">
                        ×{rows.length}
                    </Badge>
                    {rows.map((r) => (
                        <CounterChips key={r.card.id} card={r.card} />
                    ))}
                </button>
            </div>
            {spread.spot && (
                <AttachmentSpread
                    hostId={host.id}
                    hostName={hostName}
                    rows={rows}
                    spot={spread.spot}
                    // An open target choice already dims the board, and its
                    // arrow must stay visible.
                    veil={!spread.targeting}
                    byTouch={spread.byTouch}
                    boxRef={spread.boxRef}
                    spreadRef={spread.spreadRef}
                    renderCard={renderCard}
                    onDismiss={spread.close}
                />
            )}
            <CardsPile
                cards={rows.map((r) => r.card)}
                title={`Attached to ${hostName}`}
                layout="grid"
                open={spread.pileOpen}
                onOpenChange={spread.setPileOpen}
                onCardClick={onPileCardClick}
                captionFor={pileCaptionFor}
            />
        </>
    );
}
