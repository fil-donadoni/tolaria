import { hasMaxSpeed } from "@convex/gre/speed";
import { ControlTooltip } from "~/components/ui/control-tooltip";

type PlayerSpeedProps = {
    /** The player's speed (CR 702.179b). Absent hides the badge: having no
     *  speed is a different state from any number, and shows as nothing. */
    speed: number | undefined;
    /** Portrait compact nameplate — mirrors `PlayerPoisonCounters`' `compact`:
     *  inline in the same row, spacing from the parent row's `gap`. */
    compact?: boolean;
};

/** A player's speed under the name in `PlayerNameplate` (CR 702.179), naming
 *  max speed (CR 702.179e) because that is the value cards ask about. */
export default function PlayerSpeed({
    speed,
    compact = false,
}: PlayerSpeedProps) {
    if (!speed) return null;
    const label = hasMaxSpeed({ speed }) ? "Max speed" : `Speed ${speed}`;

    return (
        <ControlTooltip
            label={`${label} (raised once on each of your turns when an opponent loses life)`}
            trigger={
                <div
                    className={`${compact ? "" : "mt-0.5"} inline-flex items-center gap-0.5 type-secondary font-semibold leading-none text-accent-strong`}
                    aria-label={label}
                    data-testid="player-speed"
                >
                    <SpeedGlyph />
                    <span className="tabular-nums">{speed}</span>
                </div>
            }
        />
    );
}

/** The speed glyph — a gauge needle over an arc (CR 702.179). `currentColor`. */
function SpeedGlyph() {
    return (
        <svg
            viewBox="0 0 16 16"
            width="11"
            height="11"
            role="img"
            aria-hidden="true"
            fill="none"
        >
            <path
                d="M2.5 12a5.5 5.5 0 1 1 11 0"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
            />
            <path
                d="M8 12 11 6.5"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
            />
        </svg>
    );
}
