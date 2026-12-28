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
import AiPlaybookSupport from "../ai-playbook-support";
import CopyDecision from "./copy-decision";
import GapScale, { type GapPoint } from "./gap-scales";
import SearchMoves from "./search-moves";
import { useTraceVariant } from "./trace-variant";

/** The Playbook's move and the next two, as the drawings take them. */
// oxlint-disable-next-line react/only-export-components
export function gapPointsOf({ trace }: AiTraceRecord): GapPoint[] {
    const pb = trace.playbook;
    if (!pb?.policy || pb.proposal === null) return [];
    return [{ label: pb.proposal, margin: 0 }, ...pb.policy.runnersUp].map(
        (p) => ({ ...p, played: p.label === trace.chosen })
    );
}

export default function VariantC({
    records,
    onOpen,
}: {
    records: AiTraceRecord[];
    onOpen?: (record: AiTraceRecord) => void;
}) {
    const variant = useTraceVariant();
    const newest = [...records].reverse();
    const [picked, setPicked] = useState<number | null>(null);
    const open = newest.find((r) => r.id === picked) ?? newest[0];
    if (!open) return null;
    const { trace } = open;
    const reading = trace.playbook ? playbookReading(trace.playbook) : null;
    const weight =
        trace.playbook && trace.playbook.weight > 0
            ? Math.round((trace.playbook.pull ?? 0) * 100)
            : 0;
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
                                onClick={() => {
                                    setPicked(record.id);
                                    onOpen?.(record);
                                }}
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

            <div className="flex items-start gap-3 border-t border-border-subtle pt-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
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
                {suggestion && trace.playbook && (
                    <div className="flex shrink-0 flex-col items-end">
                        <span className="type-label text-text-muted">
                            Weight on search
                        </span>
                        <span
                            className={`text-2xl leading-tight font-bold tabular-nums ${weight > 0 ? "text-parchment" : "text-text-disabled"}`}
                        >
                            {weight}%
                        </span>
                    </div>
                )}
            </div>

            <Tabs key={open.id} defaultValue="playbook">
                <TabsList>
                    <TabsTrigger value="playbook">Playbook</TabsTrigger>
                    <TabsTrigger value="search">Search</TabsTrigger>
                </TabsList>
                <TabsContent value="playbook" className="flex flex-col gap-2">
                    {gapPointsOf(open).length > 0 && (
                        <GapScale
                            points={gapPointsOf(open)}
                            variant={variant}
                        />
                    )}
                    {!suggestion && (
                        <span className="text-text-muted">
                            {reading?.kind === "silent"
                                ? reading.sentence
                                : "The Playbook was not asked."}
                        </span>
                    )}
                    {suggestion && trace.playbook && (
                        <AiPlaybookSupport
                            playbook={trace.playbook}
                            likeness={suggestion.likeness}
                        />
                    )}
                </TabsContent>
                <TabsContent value="search" className="flex flex-col gap-2">
                    <SearchMoves trace={trace} />
                    <AiDecisionNumbers trace={trace} />
                </TabsContent>
            </Tabs>
            <div className="flex flex-wrap items-center gap-1">
                <CopyDecision key={`copy-${open.id}`} record={open} />
                <AiDecisionActions key={`act-${open.id}`} record={open} />
            </div>
        </div>
    );
}
