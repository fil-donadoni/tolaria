import type { CardInstance } from "~/types/game";
import { COUNTER_TONE_CLASS, getCounterDisplays } from "~/lib/counters";
import { Badge } from "@/components/ui/badge";

/** Counter icons (CR 122) stacked at the top-left of a battlefield card.
 *  Each badge shows the counter token and, when more than one, its count
 *  (e.g. "+1/+1 ×3"). Renders nothing when the card has no counters. Sits
 *  opposite the badge index (top-right) and the P/T stack (bottom-right). */
export default function CounterBadges({ card }: { card: CardInstance }) {
    const counters = getCounterDisplays(card);
    if (counters.length === 0) return null;

    return (
        <div className="absolute top-1/2 left-1/2 -translate-1/2 flex flex-col items-start gap-0.5 pointer-events-none z-20">
            {counters.map((c) => (
                <Badge
                    key={c.type}
                    variant="count"
                    className={`${COUNTER_TONE_CLASS[c.tone]} h-auto flex-col gap-0.5 py-1`}
                >
                    <span>{c.short}</span>
                    {c.count > 1 && (
                        <span className="opacity-80">×{c.count}</span>
                    )}
                </Badge>
            ))}
        </div>
    );
}
