// Debug panel section: the Bot's recent decisions (AI reasoning logging).
//
// A ring of the last decisions (issue #3404), newest first, each read in plain
// language by `AiDecisionSummary` with the search's own numbers behind that
// decision's own disclosure: the tester's blunder is two decisions old by the
// time they open the box.
//
// Reads the client-only trace store; shows nothing until the bot has thought
// once.

import { useState } from "react";
import { useAiTraces } from "~/hooks/useAiTraces";
import { clearAiTraces } from "~/lib/ai/trace-store";
import TraceRing from "./trace-prototype/trace-ring";
import TraceSwitcher from "./trace-prototype/trace-switcher";
import { useTraceVariant } from "./trace-prototype/trace-variant";

export default function AiDecisionTrace() {
    const records = useAiTraces();
    const variant = useTraceVariant();
    const [copied, setCopied] = useState(false);

    // The WHOLE ring, not just the newest: the copy is what travels into a bug
    // report or a blade entry, and a ring copied one decision at a time is the
    // sequence the reporter was asked for minus its sequence.
    const copyTraces = () => {
        if (records.length === 0) return;
        void navigator.clipboard.writeText(JSON.stringify(records, null, 2));
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };

    return (
        <div className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2">
                <span className="text-label">
                    Bot · last decisions
                    {records.length > 0 ? ` (${records.length})` : ""}
                </span>
                {records.length > 0 && (
                    <span className="flex items-baseline gap-2">
                        <button
                            onClick={copyTraces}
                            className="rounded-sm border border-border-strong px-1.5 py-0.5 text-[10px] text-text-muted transition-colors hover:border-accent hover:text-parchment"
                        >
                            {copied ? "Copied!" : "Copy"}
                        </button>
                        <button
                            onClick={clearAiTraces}
                            className="rounded-sm border border-border-strong px-1.5 py-0.5 text-[10px] text-text-muted transition-colors hover:border-accent hover:text-parchment"
                        >
                            Clear
                        </button>
                    </span>
                )}
            </div>

            {records.length === 0 ? (
                <span className="text-[11px] text-text-disabled">
                    No bot decision yet.
                </span>
            ) : (
                // PROTOTYPE (throwaway, issue #15005): `?trace=A|B|C`.
                <>
                    <TraceRing records={[...records]} variant={variant} />
                    <TraceSwitcher />
                </>
            )}
        </div>
    );
}
