// Picks which completed Draft event to reconstruct (issue #1613). Only
// `completed` Draft events are offered — a running event's `seed` isn't on
// the wire yet (`eventProjection.ts`), and Sealed events have no picks to
// replay.
import type { LimitedEventSummaryView } from "@/hooks/useLimitedEvent";
import SelectField from "~/components/ui/select-field";

export default function DraftLabReplayEventPicker({
    events,
    selectedEventId,
    onSelect,
}: {
    events: LimitedEventSummaryView[] | undefined;
    selectedEventId: string | null;
    onSelect: (eventId: string | null) => void;
}) {
    if (events === undefined) {
        return (
            <p className="text-[11px] text-text-disabled">
                Loading your completed Draft events…
            </p>
        );
    }

    if (events.length === 0) {
        return (
            <p className="text-[11px] text-text-disabled">
                No completed Draft events yet — play one through to a full Deck
                on every seat, then come back here to replay it.
            </p>
        );
    }

    return (
        <label className="flex flex-col gap-1 text-[11px] text-text-muted">
            Completed Draft event
            <SelectField
                value={selectedEventId ?? ""}
                onValueChange={(next) => onSelect(next || null)}
                options={[
                    { value: "", label: "Select an event…" },
                    ...events.map((event) => ({
                        value: event._id as string,
                        label: `${event.packSlots.join(", ")} — ${event.seatCount} seats — ${new Date(event.createdAt).toLocaleString()}`,
                    })),
                ]}
                className="text-xs"
            />
        </label>
    );
}
