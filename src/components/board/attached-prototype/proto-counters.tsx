// PROTOTYPE — an attachment's counters as the board's own chips, in a row.
import { Badge } from "@/components/ui/badge";
import { COUNTER_TONE_CLASS, getCounterDisplays } from "~/lib/counters";
import type { CardInstance } from "~/types/game";

export default function ProtoCounters({ card }: { card: CardInstance }) {
    return getCounterDisplays(card).map((c) => (
        <Badge
            key={c.type}
            variant="count"
            className={`${COUNTER_TONE_CLASS[c.tone]} h-5 min-w-5 px-1`}
        >
            {c.short}
            {c.count > 1 && <span className="opacity-80">×{c.count}</span>}
        </Badge>
    ));
}
