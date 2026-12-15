import type { CapabilitySampleFile } from "@convex/gre/ai/capabilities/sample";
import { Panel } from "~/components/ui/panel";
import { sampleVerdictText } from "./card-profiles-model";

interface CardProfileSampleVerdictProps {
    sample: CapabilitySampleFile;
    cardId: string;
}

/** The derivator's answer for the open card of a Capability Sample (ADR
 *  0192, Decision 6): what it said, and how the owner answers — the
 *  Capability's own checkbox on the sample's side, then "Mark reviewed &
 *  next". */
export default function CardProfileSampleVerdict({
    sample,
    cardId,
}: CardProfileSampleVerdictProps) {
    const text = sampleVerdictText(sample, cardId);
    if (text === null) return null;
    return (
        <Panel
            density="compact"
            data-capability-sample-verdict={cardId}
            className="flex flex-col gap-0.5 px-3 py-2 text-sm leading-snug text-text"
        >
            <span className="text-label">
                Capability Sample · {sample.capability} ({sample.relation})
            </span>
            <span>{text.derived}</span>
            <span className="text-xs text-text-muted">{text.howTo}</span>
        </Panel>
    );
}
