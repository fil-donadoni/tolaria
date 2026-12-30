import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import EmptyState from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import LoadingState from "@/components/ui/loading-state";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { groupBotGaps } from "~/lib/corpusCoverage";
import CorpusBotGapGroup from "./corpus-bot-gap-group";

/** The playable cards the Bot does not use, one tab per reason. Mounted for
 *  an admin only; `listBotGaps` asserts the role on the server. */
export default function CorpusBotGapsPanel() {
    const cards = useQuery(api.corpusCoverage.listBotGaps, {});
    const [search, setSearch] = useState("");
    const groups = groupBotGaps(cards ?? [], search);
    return (
        <Panel data-corpus-bot-gaps="">
            <PanelHeader
                title="Playable, not used by the Bot"
                subtitle="Only admins see this list."
            />
            <PanelBody className="gap-5">
                <Input
                    type="search"
                    aria-label="Search cards by name"
                    placeholder="Search by name"
                    value={search}
                    onChange={(e) => setSearch(e.currentTarget.value)}
                />
                {cards === undefined && <LoadingState label="Loading cards" />}
                {cards !== undefined && groups.length === 0 && (
                    <EmptyState message="No card matches." />
                )}
                {groups.length > 0 && (
                    <Tabs defaultValue={groups[0].cause}>
                        <TabsList
                            aria-label="Why the Bot does not use the card"
                            className="flex-wrap"
                        >
                            {groups.map((group) => (
                                <TabsTrigger
                                    key={group.cause}
                                    value={group.cause}
                                >
                                    {group.tab}
                                    <Badge variant="count">
                                        {group.cards.length}
                                    </Badge>
                                </TabsTrigger>
                            ))}
                        </TabsList>
                        {groups.map((group) => (
                            <CorpusBotGapGroup
                                key={group.cause}
                                group={group}
                            />
                        ))}
                    </Tabs>
                )}
            </PanelBody>
        </Panel>
    );
}
