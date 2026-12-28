// PROTOTYPE (throwaway, issue #15005) — the ring drawn as one variant.
import type { AiTraceRecord } from "~/lib/ai/trace-store";
import AiDecisionSummary from "../ai-decision-summary";
import type { TraceVariant } from "./trace-variant";
import VariantB from "./variant-b";
import VariantC from "./variant-c";

export default function TraceRing({
    records,
    variant,
}: {
    records: AiTraceRecord[];
    variant: TraceVariant;
}) {
    if (variant === "C") return <VariantC records={records} />;
    const Item = variant === "B" ? VariantB : AiDecisionSummary;
    return (
        <div className="flex flex-col gap-2">
            {[...records].reverse().map((record) => (
                <Item key={record.id} record={record} />
            ))}
        </div>
    );
}
