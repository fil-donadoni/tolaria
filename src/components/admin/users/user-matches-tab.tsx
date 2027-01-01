// Every recorded Match, newest first, by opponent kind.
import { useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { getRouteApi } from "@tanstack/react-router";
import { api } from "@convex/_generated/api";
import type { MatchOpponentKind } from "@convex/lib/userActivityTypes";
import EmptyState from "@/components/ui/empty-state";
import { Panel, PanelBody } from "@/components/ui/panel";
import SegmentedControl from "@/components/ui/segmented-control";
import { countingNote, type AdminUserDetail } from "@/lib/adminUsers";
import LoadMore from "./load-more";
import MatchPanel from "./match-panel";
import MatchesTable from "./matches-table";

type KindFilter = "all" | MatchOpponentKind;
const route = getRouteApi("/admin/users");
const PAGE = 25;

export default function UserMatchesTab({ user }: { user: AdminUserDetail }) {
    const { match } = route.useSearch();
    const [kind, setKind] = useState<KindFilter>("all");
    const { results, status, loadMore } = usePaginatedQuery(
        api.adminUsers.listUserMatches,
        { userId: user._id, ...(kind === "all" ? {} : { kind }) },
        { initialNumItems: PAGE }
    );
    const sum = (t: AdminUserDetail["human"]) => t.win + t.loss + t.draw;
    return (
        <div className="flex flex-col gap-6">
            {match && <MatchPanel userId={user._id} recordId={match} />}
            <Panel>
                <PanelBody className="mt-0">
                    <SegmentedControl<KindFilter>
                        ariaLabel="Filter matches by opponent"
                        className="self-start"
                        value={kind}
                        onChange={setKind}
                        options={[
                            { value: "all", label: `All ${user.matches}` },
                            {
                                value: "human",
                                label: `Players ${sum(user.human)}`,
                            },
                            { value: "bot", label: `Bot ${sum(user.bot)}` },
                            { value: "solo", label: `Solo ${user.solo}` },
                        ]}
                    />
                    {results.length > 0 ? (
                        <MatchesTable matches={results} selected={match} />
                    ) : (
                        status !== "LoadingFirstPage" && (
                            <EmptyState
                                className="py-10"
                                message="No finished matches."
                                description={countingNote(user.countingSince)}
                            />
                        )
                    )}
                    <LoadMore status={status} onMore={() => loadMore(PAGE)} />
                </PanelBody>
            </Panel>
        </div>
    );
}
