// The Playbook's suggestion for one bot decision (ADR 0187 Decision 2, issue
// #15005) — the first thing the box says.
//
// The suggested move is the largest line, marked played or not; under it the
// candidates the Policy ranked next, each with how far behind it was. How hard
// it steered is one line, and what stands behind it is a disclosure.

import type { PlaybookTrace } from "@convex/gre";
import { Check, X } from "lucide-react";
import { playbookReading } from "~/lib/ai/playbook-phrases";
import AiPlaybookSupport from "./ai-playbook-support";

export default function AiDecisionPlaybook({
    playbook,
}: {
    playbook: PlaybookTrace;
}) {
    const reading = playbookReading(playbook);

    if (reading.kind === "silent") {
        return (
            <section
                data-ai-playbook="silent"
                className="flex min-w-0 flex-col border-l-2 border-border-strong pl-2"
            >
                <span className="type-label text-text-disabled">Playbook</span>
                <span className="type-secondary break-words text-text-muted">
                    {reading.sentence}
                </span>
            </section>
        );
    }

    const { followed } = reading;
    const VerdictIcon = followed ? Check : X;
    const tone = followed ? "text-signal-self" : "text-signal-pending";

    return (
        <section
            data-ai-playbook={followed ? "played" : "not-played"}
            className={`flex min-w-0 flex-col gap-1 border-l-2 bg-surface-elevated py-1.5 pr-2 pl-2 ${
                followed ? "border-signal-self" : "border-signal-pending"
            }`}
        >
            <div className="flex items-center justify-between gap-2">
                <span className="type-label text-text-muted">
                    Playbook suggests
                </span>
                <span
                    className={`type-label flex shrink-0 items-center gap-1 font-semibold ${tone}`}
                >
                    <VerdictIcon aria-hidden className="size-3" />
                    {followed ? "Played" : "Not played"}
                </span>
            </div>
            <span
                data-ai-playbook-move=""
                className="type-body font-semibold break-words text-parchment"
            >
                {reading.move}
            </span>

            {reading.runnersUp.length > 0 && (
                <ol
                    aria-label="Next best for the Playbook"
                    className="type-secondary flex flex-col gap-0.5"
                >
                    {reading.runnersUp.map((runnerUp, i) => (
                        <li
                            key={`${runnerUp.label}-${i}`}
                            className="flex items-baseline gap-2"
                        >
                            <span className="w-6 shrink-0 text-text-disabled">
                                {i === 0 ? "2nd" : "3rd"}
                            </span>
                            <span className="min-w-0 flex-1 break-words text-text">
                                {runnerUp.label}
                            </span>
                            <span className="shrink-0 font-semibold text-text tabular-nums">
                                {runnerUp.margin}
                            </span>
                        </li>
                    ))}
                </ol>
            )}

            <span className="type-secondary break-words text-text-muted">
                {reading.steering}
            </span>
            <AiPlaybookSupport
                playbook={playbook}
                likeness={reading.likeness}
            />
        </section>
    );
}
