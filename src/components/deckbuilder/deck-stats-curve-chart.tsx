import { cn } from "~/lib/utils";
import DeckStatsCurveColumn from "./deck-stats-curve-column";
import DeckStatsCurveLine from "./deck-stats-curve-line";

export interface DeckStatsCurveChartProps {
    /** `DeckStats.curve` as-is — lands already excluded, `{X}` already 0
     *  (`computeDeckStats`, `src/lib/deckStats.ts`). This component does no
     *  counting, only bar-height layout. */
    curve: readonly number[];
    /** The bucket in the spotlight; the others dim. */
    lit?: number | null;
    /** Makes every bar that holds a card a button (the deck page). */
    onPick?: (bucket: number) => void;
    /** Sets `--curve-h`, the tallest bar's height. */
    className?: string;
}

/**
 * THE mana curve (PRD #1617 § "Stats dialog"; look: issue #15161): one bar per
 * `CURVE_LABELS` bucket, standing on one unbroken line, its count in the row
 * above, and the curve itself drawn through the tops of the bars. The deckbuilder's Stats dialog reads it, the deck page also picks from
 * it. All counting already happened — the only arithmetic here is the bar
 * height as a fraction of the tallest bucket.
 */
export default function DeckStatsCurveChart({
    curve,
    lit = null,
    onPick,
    className = "[--curve-h:72px] short-viewport:[--curve-h:36px]",
}: DeckStatsCurveChartProps) {
    const max = Math.max(1, ...curve);

    return (
        // `role="group"` rather than `role="img"` (issue #1631 fixup F5):
        // `img` removes every descendant from the accessibility tree, so a
        // screen-reader user got the chart's existence and none of its
        // per-bucket counts. `group` keeps the label AND exposes each bar's
        // own accessible text.
        <div
            role="group"
            aria-label="Mana curve by mana value, lands excluded"
            // `--curve-h`: the bar-height budget as a custom property, so a
            // short viewport can shrink it without touching the per-bar
            // inline style (issue #2586).
            className={cn("relative grid grid-cols-8", className)}
        >
            <span
                aria-hidden
                className="absolute inset-x-0 top-0 bottom-6 border-b border-border-strong"
            />
            {curve.map((count, i) => (
                <DeckStatsCurveColumn
                    key={i}
                    index={i}
                    count={count}
                    max={max}
                    lit={lit}
                    onPick={onPick}
                />
            ))}
            <DeckStatsCurveLine curve={curve} max={max} />
        </div>
    );
}
