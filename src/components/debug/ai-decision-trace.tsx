// Debug panel section: the Bot's recent decisions (AI reasoning logging).
//
// A ring of the last decisions (issue #3404) as a list, newest first, and ONE
// of them open under it (issue #15005). It follows the newest until the tester
// opens another or touches the open one: from then on it stays, so a decision
// being read or judged is not swapped away when the Bot moves again. Opening
// the newest follows again.
//
// Reads the client-only trace store; shows nothing until the bot has thought
// once.

import { useState } from "react";
import { useAiTraces } from "~/hooks/useAiTraces";
import { clearAiTraces } from "~/lib/ai/trace-store";
import AiDecisionDetail from "./ai-decision-detail";
import AiDecisionList from "./ai-decision-list";

export default function AiDecisionTrace() {
    const records = useAiTraces();
    const [copied, setCopied] = useState(false);
    /** The decision the tester settled on; `null` follows the newest. */
    const [pinned, setPinned] = useState<number | null>(null);
    const newestFirst = [...records].reverse();
    const open = newestFirst.find((r) => r.id === pinned) ?? newestFirst[0];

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
                            {copied ? "Copied!" : "Copy all"}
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

            {open === undefined ? (
                <span className="text-[11px] text-text-disabled">
                    No bot decision yet.
                </span>
            ) : (
                <div className="type-secondary flex min-w-0 flex-col gap-3">
                    <AiDecisionList
                        records={newestFirst}
                        openId={open.id}
                        onOpen={(id) =>
                            setPinned(id === newestFirst[0].id ? null : id)
                        }
                    />
                    <div
                        onClickCapture={() => setPinned(open.id)}
                        onKeyDownCapture={() => setPinned(open.id)}
                    >
                        <AiDecisionDetail key={open.id} record={open} />
                    </div>
                </div>
            )}
        </div>
    );
}
