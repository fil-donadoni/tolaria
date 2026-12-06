import type { LimitedEventView, PackSourceInfo } from "~/hooks/useLimitedEvent";
import { limitedEventChips } from "~/lib/limited/limitedEventHero";
import LimitedHubArt from "./limited-hub/limited-hub-art";

/** The event page's banner (PRD #5383, issue #5389): the Pack Source's Feature
 *  Card as the backdrop and the event's chips (type · Pack Source, Games
 *  Format, seats, timer). The event name and the ⋯ menu live in the page
 *  header now (issue #11636): this banner is the art and the chips only. */
export default function LimitedEventHeader({
    event,
    source,
}: {
    event: LimitedEventView;
    source: PackSourceInfo | undefined;
}) {
    return (
        <div
            data-testid="event-header"
            className="relative isolate flex min-h-32 flex-col justify-end gap-2 rounded-panel border border-accent/50 bg-surface p-4"
        >
            <div className="absolute inset-0 overflow-hidden rounded-panel">
                <LimitedHubArt source={source} />
            </div>
            <ul className="flex flex-wrap gap-1.5">
                {limitedEventChips(event, source?.name).map((chip) => (
                    <li
                        key={chip}
                        className="rounded-sm border border-accent/40 bg-surface/70 px-1.5 py-0.5 type-label font-semibold text-accent"
                    >
                        {chip}
                    </li>
                ))}
            </ul>
        </div>
    );
}
