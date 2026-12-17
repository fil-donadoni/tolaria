import { Badge } from "@/components/ui/badge";
import { poisonCounterSentence } from "~/lib/seat-counter-rows";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { SEAT_COUNTER_CHIP } from "~/lib/board-chrome-v4";

/** Poison counters badge shown under the player name in {@link PlayerNameplate}.
 *  CR 122 (counters on a player) / CR 704.5c (ten or more loses). Rendered only
 *  when the count is greater than zero. Uses the official poison glyph (the
 *  Phyrexian-style toxic droplet, as on New Phyrexia poison cards) inline as an
 *  SVG, on the one seat-counter chip (`SEAT_COUNTER_CHIP`). */
type PlayerPoisonCountersProps = {
    /** Poison counters on the player. Absent / zero hides the badge. */
    count: number | undefined;
    /** Inline in a row whose `gap` supplies the spacing: no own `mt-0.5`. */
    compact?: boolean;
};

export default function PlayerPoisonCounters({
    count,
    compact = false,
}: PlayerPoisonCountersProps) {
    if (!count || count <= 0) return null;

    return (
        <ControlTooltip
            label={poisonCounterSentence(count)}
            trigger={
                <Badge
                    variant="count"
                    className={`${compact ? "" : "mt-0.5"} ${SEAT_COUNTER_CHIP}`}
                    aria-label={`${count} poison counters`}
                >
                    <PoisonGlyph />
                    <span className="tabular-nums">{count}</span>
                </Badge>
            }
        />
    );
}

/** The toxic droplet glyph — a downward droplet enclosing the Phyrexian "Φ"
 *  cross, the symbol MTG prints for poison/toxic. `currentColor` so it inherits
 *  the chip's text colour. */
function PoisonGlyph() {
    return (
        <svg
            viewBox="0 0 16 16"
            width="11"
            height="11"
            role="img"
            aria-hidden="true"
            fill="none"
        >
            {/* Droplet outline (CR poison/toxic teardrop). */}
            <path
                d="M8 1.5c2.4 3 5 5.6 5 8.3a5 5 0 0 1-10 0c0-2.7 2.6-5.3 5-8.3Z"
                fill="currentColor"
                opacity="0.22"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinejoin="round"
            />
            {/* Phyrexian cross inside the droplet. */}
            <path
                d="M8 6.4v5M6 9.4h4"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
            />
        </svg>
    );
}
