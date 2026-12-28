// PROTOTYPE (throwaway, issue #15005) — copy one decision for debugging.
import { useState } from "react";
import { decisionDebugText } from "~/lib/ai/decision-copy";
import type { AiTraceRecord } from "~/lib/ai/trace-store";
import DebugButton from "../debug-button";

export default function CopyDecision({ record }: { record: AiTraceRecord }) {
    const [copied, setCopied] = useState(false);
    return (
        <DebugButton
            variant="primary"
            onClick={() => {
                void navigator.clipboard
                    .writeText(decisionDebugText(record))
                    .then(() => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                    });
            }}
        >
            {copied ? "Copied" : "Copy decision"}
        </DebugButton>
    );
}
