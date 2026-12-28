// PROTOTYPE (throwaway, issue #15005) — C, list + detail: every decision is
// one line, one is open. The open one leads with the Playbook's move and the
// gap to the next two drawn to scale; search and numbers are tabs.
import { Check, Minus, X } from "lucide-react";
import { useState } from "react";
import type { AiTraceRecord } from "~/lib/ai/trace-store";
import { playbookReading } from "~/lib/ai/playbook-phrases";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import AiDecisionActions from "../ai-decision-actions";
import AiDecisionNumbers from "../ai-decision-numbers";
import AiDecisionSearch from "../ai-decision-search";
import AiPlaybookSupport from "../ai-playbook-support";
import MarginScale from "./margin-scale";

export default function VariantC({ records }: { records: AiTraceRecord[] }) {
    const newest = [...records].reverse();
    const [picked, setPicked] = useState<number | null>(null);
    const open = newest.find((r) => r.id === picked) ?? newest[0];
    if (!open) return null;
    const { trace } = open;
    const reading = trace.playbook ? playbookReading(trace.playbook) : null;
    const suggestion = reading?.kind === "suggestion" ? reading : null;

    return (
        <div className="type-secondary flex min-w-0 flex-col gap-3">
            <ol className="flex flex-col">
                {newest.map((record) => {
                    const pb = record.trace.playbook;
                    const said = pb ? playbookReading(pb) : null;
                    const agree =
                        said?.kind === "suggestion" ? said.followed : null;
                    const Icon = agree === null ? Minus : agree ? Check : X;
                    return (
                        <li key={record.id}>
                            <button
                                type="button"
                                onClick={() => setPicked(record.id)}
                                aria-current={record === open}
                                className={`flex w-full items-baseline gap-2 border-l-2 px-2 py-1 text-left ${record === open ? "border-accent bg-surface-elevated" : "border-transparent hover:bg-surface-elevated/60"}`}
                            >
                                <Icon
                                    className={`size-3 shrink-0 self-center ${agree === null ? "text-text-disabled" : agree ? "text-signal-self" : "text-signal-pending"}`}
                                />
                                <span className="min-w-0 flex-1 truncate text-text">
                                    {record.trace.chosen}
                                </span>
                                {said?.kind === "suggestion" &&
                                    !said.followed && (
                                        <span className="max-w-[45%] truncate text-signal-pending">
                                            not {said.move}
                                        </span>
                                    )}
                            </button>
                        </li>
                    );
                })}
            </ol>

            <div className="flex min-w-0 flex-col gap-1 border-t border-border-subtle pt-2">
                <span
                    className={`type-label ${suggestion ? (suggestion.followed ? "text-signal-self" : "text-signal-pending") : "text-text-disabled"}`}
                >
                    {suggestion
                        ? suggestion.followed
                            ? "Playbook suggests · played"
                            : "Playbook suggests · not played"
                        : "Played"}
                </span>
                <span className="type-panel-title break-words text-parchment">
                    {suggestion ? suggestion.move : trace.chosen}
                </span>
                {suggestion && !suggestion.followed && (
                    <span className="type-body break-words text-text">
                        The Bot played <b>{trace.chosen}</b>
                    </span>
                )}
            </div>

            <Tabs key={open.id} defaultValue="playbook">
                <TabsList>
                    <TabsTrigger value="playbook">Playbook</TabsTrigger>
                    <TabsTrigger value="search">Search</TabsTrigger>
                </TabsList>
                <TabsContent value="playbook" className="flex flex-col gap-2">
                    {suggestion && trace.playbook?.policy && (
                        <MarginScale
                            move={suggestion.move}
                            played={trace.chosen}
                            runnersUp={trace.playbook.policy.runnersUp}
                        />
                    )}
                    <span className="text-text-muted">
                        {reading === null
                            ? "The Playbook was not asked."
                            : reading.kind === "silent"
                              ? reading.sentence
                              : reading.steering}
                    </span>
                    {suggestion && trace.playbook && (
                        <AiPlaybookSupport
                            playbook={trace.playbook}
                            likeness={suggestion.likeness}
                        />
                    )}
                </TabsContent>
                <TabsContent value="search" className="flex flex-col gap-2">
                    <AiDecisionSearch trace={trace} />
                    <AiDecisionNumbers trace={trace} />
                </TabsContent>
            </Tabs>
            <AiDecisionActions key={`act-${open.id}`} record={open} />
        </div>
    );
}
