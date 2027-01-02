// The reports the User sent with the in-app button. The text opens the report's
// own page, the Match the Match it was sent from.
import { usePaginatedQuery } from "convex/react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { api } from "@convex/_generated/api";
import EmptyState from "@/components/ui/empty-state";
import { Panel, PanelBody } from "@/components/ui/panel";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import type { AdminUserDetail } from "@/lib/adminUsers";
import BugReportStateBadge from "../bug-report-state-badge";
import LoadMore from "./load-more";
import TextHeadRow from "./text-head-row";
import When from "./when";

const HEADS = ["Sent", "Report", "Status", "Issue", "Attached", "Match"];
/** Small: a report row is read whole, board snapshot included. */
const PAGE = 10;
const route = getRouteApi("/admin/users");

function attached(r: { hasSnapshot: boolean; hasAttachment: boolean }): string {
    const parts = [
        r.hasSnapshot ? "Board" : null,
        r.hasAttachment ? "File" : null,
    ].filter((p) => p !== null);
    return parts.length === 0 ? "—" : parts.join(", ");
}

export default function UserReportsTab({ user }: { user: AdminUserDetail }) {
    const search = route.useSearch();
    const { results, status, loadMore } = usePaginatedQuery(
        api.adminUsers.listUserReports,
        { userId: user._id },
        { initialNumItems: PAGE }
    );
    return (
        <Panel>
            <PanelBody className="mt-0">
                {results.length > 0 ? (
                    <Table>
                        <TextHeadRow heads={HEADS} />
                        <TableBody>
                            {results.map((r) => (
                                <TableRow key={r._id}>
                                    <TableCell className="text-text-muted">
                                        <When at={r.filedAt} />
                                    </TableCell>
                                    <TableCell className="w-full max-w-0 min-w-64">
                                        <Link
                                            to="/admin/bug-reports"
                                            search={{ report: r._id } as never}
                                            className="block truncate text-text hover:text-parchment hover:underline"
                                        >
                                            {r.text}
                                        </Link>
                                    </TableCell>
                                    <TableCell>
                                        <BugReportStateBadge
                                            state={r.githubState}
                                        />
                                    </TableCell>
                                    <TableCell className="text-text-muted tabular-nums">
                                        {r.issueNumber === null
                                            ? "—"
                                            : `#${r.issueNumber}`}
                                    </TableCell>
                                    <TableCell className="text-text-muted">
                                        {attached(r)}
                                    </TableCell>
                                    <TableCell>
                                        {r.matchRecordId === null ? (
                                            <span className="text-text-disabled">
                                                —
                                            </span>
                                        ) : (
                                            <Link
                                                to="/admin/users"
                                                search={{
                                                    ...search,
                                                    tab: "matches",
                                                    match: r.matchRecordId,
                                                }}
                                                className="text-link"
                                            >
                                                Open match
                                            </Link>
                                        )}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                ) : (
                    status !== "LoadingFirstPage" && (
                        <EmptyState
                            className="py-10"
                            message="No reports sent."
                        />
                    )
                )}
                <LoadMore status={status} onMore={() => loadMore(PAGE)} />
            </PanelBody>
        </Panel>
    );
}
