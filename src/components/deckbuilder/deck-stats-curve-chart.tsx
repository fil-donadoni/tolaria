import { CURVE_LABELS } from "~/lib/deckStats";
import { ControlTooltip } from "~/components/ui/control-tooltip";

export interface DeckStatsCurveChartProps {
    /** `DeckStats.curve` as-is — lands already excluded, `{X}` already 0
     *  (`computeDeckStats`, `src/lib/deckStats.ts`). This component does no
     *  counting, only bar-height layout. */
    curve: number[];
}

/**
 * The Maindeck's mana curve (PRD #1617 § "Stats dialog"): one bar per
 * {@link CURVE_LABELS} bucket (mana value 0..6, plus a 7+ catch-all), height
 * proportional to the bucket's count. All counting already happened in
 * `computeDeckStats` — the only arithmetic here is the bar height as a
 * fraction of the tallest bucket.
 */
export default function DeckStatsCurveChart({
    curve,
}: DeckStatsCurveChartProps) {
    const max = Math.max(1, ...curve);

    return (
        // `role="group"` rather than `role="img"` (issue #1631 fixup F5):
        // `img` removes every descendant from the accessibility tree, so a
        // screen-reader user got the chart's existence and none of its
        // per-bucket counts (the `title` attributes below are sighted-hover
        // only). `group` keeps the label AND exposes each bar's own
        // accessible text.
        <div
            role="group"
            aria-label="Mana curve by mana value, lands excluded"
            // `--curve-h`: the bar-height budget (72px, halved to 36px under
            // `short-viewport:`) as a custom property so a short viewport
            // can shrink it without touching the per-bar inline style below
            // (issue #2586). Tailwind can't see a runtime template string,
            // so the budget lives ONLY here — never a raw chromatic value,
            // only layout arithmetic (PRD #1617, issue #1631) — instead of
            // also being duplicated into a JS constant with no other
            // reader.
            className="flex items-end gap-1.5 [--curve-h:72px] short-viewport:[--curve-h:36px]"
        >
            {curve.map((count, i) => (
                <ControlTooltip
                    key={CURVE_LABELS[i]}
                    label={`Mana value ${CURVE_LABELS[i]}: ${count} card${count === 1 ? "" : "s"}`}
                    trigger={
                        <div className="flex flex-1 flex-col items-center gap-1">
                            <span className="text-xs text-text-muted">
                                {count}
                            </span>
                            <div
                                className="w-full rounded-t-sm bg-accent"
                                style={{
                                    height: `calc(${count} / ${max} * var(--curve-h))`,
                                }}
                            />
                            <span className="type-secondary tracking-wide text-text-muted">
                                {CURVE_LABELS[i]}
                            </span>
                        </div>
                    }
                />
            ))}
        </div>
    );
}
