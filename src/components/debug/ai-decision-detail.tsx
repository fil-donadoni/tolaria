// The one open decision (issue #3404, issue #15005): what the Playbook wanted
// and what the Bot did, then the two sides as tabs, then what a tester can do
// about it — copy it, judge it, report it — always in reach.

import type { AiTraceRecord } from "~/lib/ai/trace-store";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import AiDecisionActions from "./ai-decision-actions";
import AiDecisionCopy from "./ai-decision-copy";
import AiDecisionHeadline from "./ai-decision-headline";
import AiDecisionNumbers from "./ai-decision-numbers";
import AiDecisionPlaybook from "./ai-decision-playbook";
import AiDecisionSearch from "./ai-decision-search";

export default function AiDecisionDetail({
    record,
}: {
    record: AiTraceRecord;
}) {
    const { trace } = record;
    return (
        <article
            data-ai-decision=""
            className="type-secondary flex min-w-0 flex-col gap-3"
        >
            <AiDecisionHeadline record={record} />
            {/* A decision the Playbook had no part in opens on the search. */}
            <Tabs defaultValue={trace.playbook ? "playbook" : "search"}>
                <TabsList>
                    <TabsTrigger value="playbook">Playbook</TabsTrigger>
                    <TabsTrigger value="search">Search</TabsTrigger>
                </TabsList>
                <TabsContent value="playbook">
                    <AiDecisionPlaybook trace={trace} />
                </TabsContent>
                <TabsContent value="search" className="flex flex-col gap-3">
                    <AiDecisionSearch trace={trace} />
                    <AiDecisionNumbers trace={trace} />
                </TabsContent>
            </Tabs>
            <div className="flex flex-wrap items-center gap-1">
                <AiDecisionCopy record={record} />
                <AiDecisionActions record={record} />
            </div>
        </article>
    );
}
