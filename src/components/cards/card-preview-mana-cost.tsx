import { formatOracleText } from "~/lib/oracle-text";
import { isCostRaised } from "~/lib/preview-live-cost";

/** A mana cost, and — when the live CR 601.2f cost differs — the live cost as
 *  the primary value with the printed one beside it, the same treatment the
 *  preview gives modified P/T. Equal costs render the printed cost alone. */
export default function CardPreviewManaCost({
    printed,
    live,
    className = "",
}: {
    printed: string;
    live?: string | null;
    className?: string;
}) {
    if (!live) {
        return <span className={className}>{formatOracleText(printed)}</span>;
    }
    const tint = isCostRaised(live, printed)
        ? "text-danger-strong"
        : "text-success-strong";
    return (
        <span
            className={`inline-flex items-baseline gap-1.5 ${className}`}
            data-live-cost
        >
            <span className={tint}>{formatOracleText(live)}</span>
            <span className="text-text-muted text-xs font-normal">
                ({formatOracleText(printed)})
            </span>
        </span>
    );
}
