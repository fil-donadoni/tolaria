// The Limited Events the User sits in, newest first.
import { usePaginatedQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { LimitedEventStatus } from "@convex/limited/eventStatus";
import { Badge } from "@/components/ui/badge";
import EmptyState from "@/components/ui/empty-state";
import { Panel, PanelBody } from "@/components/ui/panel";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { originName, type AdminUserDetail } from "@/lib/adminUsers";
import LoadMore from "./load-more";
import TextHeadRow from "./text-head-row";
import When from "./when";

const HEADS = ["Created", "Event", "Table", "Status", "Record", "Place"];
const PAGE = 20;
const STATUS: Record<LimitedEventStatus, string> = {
    open: "Waiting for players",
    started: "Drafting or building",
    playing: "Rounds running",
    finished: "Finished",
};

function tableOf(humans: number, seats: number): string {
    const people = `${humans} ${humans === 1 ? "player" : "players"}`;
    return humans === seats ? people : `${people} of ${seats} seats`;
}

export default function UserLimitedTab({ user }: { user: AdminUserDetail }) {
    const { results, status, loadMore } = usePaginatedQuery(
        api.adminUsers.listUserEvents,
        { userId: user._id },
        { initialNumItems: PAGE }
    );
    return (
        <Panel>
            <PanelBody className="mt-0">
                <p className="type-secondary text-text-muted">
                    {user.limitedPlayed} played, {user.limitedCreated} created
                </p>
                {results.length > 0 ? (
                    <Table>
                        <TextHeadRow heads={HEADS} />
                        <TableBody>
                            {results.map((e) => (
                                <TableRow key={e._id}>
                                    <TableCell className="text-text-muted">
                                        <When at={e.startedAt} />
                                    </TableCell>
                                    <TableCell>
                                        <span className="flex items-center gap-2">
                                            {originName(e.origin)}
                                            {e.created && (
                                                <Badge>Created</Badge>
                                            )}
                                        </span>
                                    </TableCell>
                                    <TableCell className="text-text-muted">
                                        {tableOf(e.humans, e.seats)}
                                    </TableCell>
                                    <TableCell className="text-text-muted">
                                        {STATUS[e.status]}
                                    </TableCell>
                                    <TableCell className="tabular-nums">
                                        {e.record
                                            ? `${e.record.win}–${e.record.loss}–${e.record.draw}`
                                            : "—"}
                                    </TableCell>
                                    <TableCell className="tabular-nums">
                                        {e.place === null
                                            ? "—"
                                            : `${e.place} of ${e.seats}`}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                ) : (
                    status !== "LoadingFirstPage" && (
                        <EmptyState
                            className="py-10"
                            message="No Limited events."
                        />
                    )
                )}
                <LoadMore status={status} onMore={() => loadMore(PAGE)} />
            </PanelBody>
        </Panel>
    );
}
