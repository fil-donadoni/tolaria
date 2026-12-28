// The Playbook's side of one bot decision (ADR 0187 Decision 2, issue #15005):
// its move and the next two with their gaps drawn, then what stands behind it.

import type { DecisionTrace } from "@convex/gre";
import { playbookReading } from "~/lib/ai/playbook-phrases";
import AiPlaybookLadder from "./ai-playbook-ladder";
import AiPlaybookSupport from "./ai-playbook-support";

export default function AiDecisionPlaybook({
    trace: { playbook, chosen },
}: {
    trace: DecisionTrace;
}) {
    const reading = playbook && playbookReading(playbook);
    if (!reading || reading.kind === "silent") {
        return (
            <p className="type-secondary break-words text-text-muted">
                {reading?.sentence ??
                    "The Playbook was not asked about this decision."}
            </p>
        );
    }
    return (
        <div className="flex min-w-0 flex-col gap-2">
            <AiPlaybookLadder
                rungs={[
                    { label: reading.move, margin: 0 },
                    ...reading.runnersUp,
                ]}
                played={chosen}
            />
            {reading.weightNote && (
                <p className="type-secondary break-words text-text-muted">
                    {reading.weightNote}
                </p>
            )}
            <AiPlaybookSupport
                playbook={playbook}
                likeness={reading.likeness}
            />
        </div>
    );
}
