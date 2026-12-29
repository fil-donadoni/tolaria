// PROTOTYPE C — each attachment is a round art medallion straddling the
// host's left edge, IN FRONT of it, with its counters beside it. An Aura on
// an Aura is a smaller medallion hanging from its own host. A medallion is
// the attachment: click, menu, preview.
import ProtoArt from "./proto-art";
import ProtoCounters from "./proto-counters";
import ProtoHit from "./proto-hit";
import { ringShadow } from "./ring-color";
import type { AttachedVariantProps } from "./att-proto-types";

/** Medallions that fit: one on a landscape phone (43px-wide cards). */
const maxMedallions = () => (window.innerHeight < 500 ? 1 : 4);

export default function VariantCMedallions({
    host,
    rows,
    renderCard,
    openPile,
}: AttachedVariantProps) {
    const max = maxMedallions();
    const over = rows.length > max;
    const shown = over ? rows.slice(0, max - 1) : rows;
    const tapped = host.isTapped === true;
    return (
        <div
            data-att-rail
            className="pointer-events-none absolute z-20 flex items-start gap-1"
            style={{
                // Down the left edge; along the TOP edge of a tapped host, whose
                // power/toughness sits bottom-left once it is drawn turned.
                flexDirection: tapped ? "row" : "column",
                left: tapped ? "-16%" : -14,
                top: tapped ? "calc(14% - 16px)" : "10%",
            }}
        >
            {shown.map((r) => {
                const size = r.depth ? 24 : 32;
                return (
                    <div
                        key={r.card.id}
                        data-att-row
                        className="pointer-events-auto relative flex items-center"
                        style={{ marginLeft: tapped ? 0 : r.depth * 16 }}
                    >
                        <span
                            className="relative shrink-0 overflow-hidden rounded-round border border-[var(--hairline-strong)] bg-surface-base shadow-raised"
                            style={{
                                width: size,
                                height: size,
                                boxShadow: ringShadow(r.ringClass),
                            }}
                        >
                            <ProtoArt card={r.card} />
                        </span>
                        <span className="relative z-10 -ml-2 flex gap-0.5">
                            <ProtoCounters card={r.card} />
                        </span>
                        <ProtoHit>{renderCard(r.card)}</ProtoHit>
                    </div>
                );
            })}
            {over && (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        openPile();
                    }}
                    className="pointer-events-auto flex size-8 cursor-pointer items-center justify-center rounded-round border border-[var(--hairline-strong)] bg-surface-base type-secondary font-bold text-parchment shadow-raised"
                >
                    {shown.length
                        ? `+${rows.length - shown.length}`
                        : `×${rows.length}`}
                </button>
            )}
        </div>
    );
}
