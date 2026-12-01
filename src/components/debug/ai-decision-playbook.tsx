// The Playbook's proposal for one bot decision (ADR 0187 Decision 2): one
// sentence, then the entries behind it behind a disclosure.

import type { PlaybookTrace } from "@convex/gre";
import { playbookEntryLine, playbookSentence } from "~/lib/ai/playbook-phrases";

export default function AiDecisionPlaybook({
    playbook,
}: {
    playbook: PlaybookTrace;
}) {
    return (
        <div className="flex min-w-0 flex-col">
            <span className="break-words text-text-muted">
                {playbookSentence(playbook)}
            </span>
            {playbook.entries.length > 0 && (
                <ul className="flex flex-col gap-0.5 pl-2 text-text-disabled">
                    {playbook.entries.map((entry) => (
                        <li key={entry.entryId} className="break-words">
                            {playbookEntryLine(entry)}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
