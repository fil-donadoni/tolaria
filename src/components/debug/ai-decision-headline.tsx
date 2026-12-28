// What the open decision comes down to: the Playbook's move, what the Bot did
// about it, and how hard the Playbook pushed. With no suggestion, the move.

import type { AiTraceRecord } from "~/lib/ai/trace-store";
import { playbookReading } from "~/lib/ai/playbook-phrases";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import AiMoveLabel from "./ai-move-label";

export default function AiDecisionHeadline({
    record: { trace, via },
}: {
    record: AiTraceRecord;
}) {
    const reading = trace.playbook ? playbookReading(trace.playbook) : null;
    const suggestion = reading?.kind === "suggestion" ? reading : null;
    return (
        <div
            data-ai-headline=""
            className="flex items-start gap-3 border-t border-border-subtle pt-2"
        >
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span
                    className={`type-label ${
                        suggestion === null
                            ? "text-text-disabled"
                            : suggestion.followed
                              ? "text-signal-self"
                              : "text-signal-pending"
                    }`}
                >
                    {suggestion === null
                        ? "Played"
                        : suggestion.followed
                          ? "Playbook suggests · played"
                          : "Playbook suggests · not played"}
                </span>
                <span className="type-panel-title break-words text-parchment">
                    <AiMoveLabel
                        label={suggestion?.move ?? trace.chosen}
                        suggested={suggestion !== null}
                        played={suggestion?.followed ?? true}
                    />
                </span>
                {suggestion && !suggestion.followed && (
                    <span className="type-body break-words text-text">
                        The Bot played{" "}
                        <b className="font-bold">
                            <AiMoveLabel
                                label={trace.chosen}
                                suggested={false}
                                played
                            />
                        </b>
                    </span>
                )}
                {via !== "worker" && (
                    // Issue #3040 — the search ran on the main thread under
                    // whatever budget survived: not evidence about the Bot's
                    // preferences the way a normal decision is.
                    <ControlTooltip
                        label="This decision did not come from the Brain worker — it ran inline on the main thread, because the worker was unavailable, had exhausted its respawn budget, or does not exist in this environment."
                        trigger={
                            <span className="w-fit border border-signal-pending px-1 text-signal-pending">
                                fallback
                            </span>
                        }
                    />
                )}
            </div>
            {suggestion && (
                <ControlTooltip
                    label={
                        suggestion.weightNote ??
                        "How hard the Playbook pushed the search towards its move: 0% is not at all, 100% as hard as it can."
                    }
                    trigger={
                        <div
                            data-ai-weight=""
                            className="flex shrink-0 flex-col items-end"
                        >
                            <span className="type-label text-text-muted">
                                Weight on search
                            </span>
                            <span
                                className={`text-2xl leading-tight font-bold tabular-nums ${
                                    suggestion.weight > 0
                                        ? "text-parchment"
                                        : "text-text-disabled"
                                }`}
                            >
                                {suggestion.weight}%
                            </span>
                        </div>
                    }
                />
            )}
        </div>
    );
}
