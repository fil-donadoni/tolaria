// Copies one whole decision — Playbook and search — for a debugging session.

import { useState } from "react";
import { Button } from "~/components/ui/button";
import { decisionDebugText } from "~/lib/ai/decision-copy";
import type { AiTraceRecord } from "~/lib/ai/trace-store";

export default function AiDecisionCopy({ record }: { record: AiTraceRecord }) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        await navigator.clipboard.writeText(decisionDebugText(record));
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };
    return (
        <Button onClick={() => void copy()}>
            {copied ? "Copied" : "Copy decision"}
        </Button>
    );
}
