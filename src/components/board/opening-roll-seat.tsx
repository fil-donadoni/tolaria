import PlayerAvatar from "~/components/avatar/player-avatar";
import { useSeatAvatar } from "~/hooks/useSeatAvatar";
import { seatRingStyle } from "~/lib/board-chrome-v4";
import { cn } from "~/lib/utils";
import GlassD20 from "./glass-d20";

/** One seat of the opening roll (issue #11681): name, portrait, die. The name
 *  sits ABOVE the portrait and the portrait paints over the die, so the die
 *  drops out from behind it and never crosses text. */
export default function OpeningRollSeat({
    seatId,
    name,
    seat,
    value,
    landed,
    won,
    delayMs,
    compact,
}: {
    seatId: string;
    name: string;
    seat: "self" | "opponent";
    value: number;
    landed: boolean;
    won: boolean;
    delayMs: number;
    /** A sideways phone: everything smaller, to fit its height. */
    compact: boolean;
}) {
    const avatar = useSeatAvatar(seatId);
    const lit = landed && won;
    return (
        <div
            data-opening-roll-seat={seat}
            className={cn(
                "flex w-41 flex-col items-center transition-opacity duration-(--motion-slow) sm:w-56",
                compact ? "gap-1.5" : "gap-3",
                landed && !won && "opacity-60"
            )}
        >
            <span className="max-w-full truncate type-label text-text">
                {name}
            </span>
            <span
                aria-hidden
                data-opening-roll-ring={lit ? seat : "none"}
                className={cn(
                    "relative z-10 flex items-center justify-center rounded-round border-[3px] bg-surface-elevated type-section-title text-text-muted",
                    compact ? "size-14" : "size-26"
                )}
                style={seatRingStyle(lit ? seat : null)}
            >
                <PlayerAvatar
                    avatar={avatar}
                    initial={(name.trim()[0] ?? "?").toUpperCase()}
                />
            </span>
            <GlassD20
                value={value}
                seat={seat}
                size={compact ? 116 : 164}
                landed={landed}
                won={won}
                delayMs={delayMs}
            />
        </div>
    );
}
