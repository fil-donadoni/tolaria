import { cn } from "~/lib/utils";

/** A share of a whole: label, bar, percentage, and the count under it. */
export default function DeckShareBar({
    label,
    share,
    detail,
    fill,
}: {
    label: string;
    /** 0 to 1. */
    share: number;
    detail: string;
    /** The bar's background class. */
    fill: string;
}) {
    return (
        <span className="grid w-full grid-cols-[4.5rem_minmax(0,1fr)_2.5rem] items-center gap-x-2 text-left">
            <span className="type-secondary text-text-muted">{label}</span>
            <span className="h-2.5 bg-surface-elevated">
                <span
                    className={cn("block h-full rounded-r-sm", fill)}
                    style={{ width: `${share * 100}%` }}
                />
            </span>
            <span className="text-right type-body font-semibold text-parchment tabular-nums">
                {Math.round(share * 100)}%
            </span>
            <span className="col-start-2 col-end-4 type-secondary font-normal text-text-muted">
                {detail}
            </span>
        </span>
    );
}
