import type { CapabilitySampleFile } from "@convex/gre/ai/capabilities/sample";
import { Panel } from "~/components/ui/panel";
import { sampleVerdictText } from "./card-profiles-model";

interface CardProfileSampleVerdictProps {
    sample: CapabilitySampleFile;
    cardId: string;
}

/** The derivator's answer for the open card of a Capability Sample (ADR
 *  0192, Decision 6): the one thing the owner compares their own answer to,
 *  so it is the largest text of the dialog. How to answer lives in the
 *  footer's key hint, not here. */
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
            className="flex items-baseline gap-3 px-4 py-3"
        >
            <span className="text-2xl font-semibold text-text">
                Derivator says{" "}
                <span
                    className={
                        text.answer === "YES"
                            ? "text-success-strong"
                            : "text-danger-strong"
                    }
                >
                    {text.answer}
                </span>
            </span>
            {text.detail !== null && (
                <span className="text-sm text-text-muted">{text.detail}</span>
            )}
        </Panel>
    );
}
