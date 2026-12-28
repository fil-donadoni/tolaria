// The Bot's last decisions, newest first, one line each (issue #15005). A line
// names what the Bot did; when the Playbook wanted something else, that move
// stands beside it, so a disagreement is found without opening anything.

import type { AiTraceRecord } from "~/lib/ai/trace-store";
import { Button } from "~/components/ui/button";
import AiMoveLabel from "./ai-move-label";

export default function AiDecisionList({
    records,
    openId,
    onOpen,
}: {
    /** Newest first. */
    records: readonly AiTraceRecord[];
    openId: number;
    onOpen: (id: number) => void;
}) {
    return (
        <ol
            aria-label="Last decisions"
            className="flex max-h-32 flex-col overflow-y-auto"
        >
            {records.map(({ id, trace }) => {
                const proposal = trace.playbook?.proposal ?? null;
                const followed =
                    proposal !== null && !!trace.playbook?.followed;
                return (
                    <li key={id}>
                        <Button
                            variant="ghost"
                            size="small"
                            onClick={() => onOpen(id)}
                            aria-current={id === openId}
                            className={`type-secondary h-6 w-full justify-start gap-2 rounded-none border-0 border-l-2 px-2 text-left font-sans font-normal tracking-normal ${
                                id === openId
                                    ? "border-accent bg-surface-elevated"
                                    : "border-transparent hover:bg-surface-elevated/60"
                            }`}
                        >
                            <span className="min-w-0 flex-1 truncate text-text">
                                <AiMoveLabel
                                    label={trace.chosen}
                                    suggested={followed}
                                    played
                                />
                            </span>
                            {proposal !== null && !followed && (
                                <span className="max-w-[45%] truncate text-signal-pending">
                                    <AiMoveLabel
                                        label={proposal}
                                        suggested
                                        played={false}
                                    />
                                </span>
                            )}
                        </Button>
                    </li>
                );
            })}
        </ol>
    );
}
