// PROTOTYPE — throwaway. The reports the user sent with the in-app button. The
// description links to the report's own page (here, to the page's index: the
// reports are invented).
import { Link } from "@tanstack/react-router";
import { Button } from "~/components/ui/button";
import EmptyState from "~/components/ui/empty-state";
import { Panel, PanelBody } from "~/components/ui/panel";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "~/components/ui/table";
import BugReportStateBadge from "../bug-report-state-badge";
import type { ProtoReport, ProtoUser } from "./proto-data";
import { When } from "./proto-bits";

const HEADS = ["Sent", "Report", "Status", "Issue", "Attached"];

function attached(r: ProtoReport): string {
    const parts = [
        r.hasSnapshot ? "Board" : null,
        r.hasAttachment ? "File" : null,
    ].filter((p) => p !== null);
    return parts.length === 0 ? "—" : parts.join(", ");
}

export default function UserReportsTab({ user }: { user: ProtoUser }) {
    return (
        <Panel>
            <PanelBody className="mt-0">
                {user.reports.length === 0 ? (
                    <EmptyState className="py-10" message="No reports sent." />
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                {HEADS.map((h) => (
                                    <TableHead key={h} className="type-label">
                                        {h}
                                    </TableHead>
                                ))}
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {user.reports.map((r) => (
                                <TableRow key={r.id}>
                                    <TableCell className="text-text-muted">
                                        <When at={r.filedAt} />
                                    </TableCell>
                                    <TableCell className="w-full max-w-0 min-w-64">
                                        <Link
                                            to="/admin/bug-reports"
                                            className="block truncate text-text hover:text-parchment hover:underline"
                                        >
                                            {r.text}
                                        </Link>
                                    </TableCell>
                                    <TableCell>
                                        <BugReportStateBadge state={r.state} />
                                    </TableCell>
                                    <TableCell className="text-text-muted tabular-nums">
                                        {r.issueNumber === null
                                            ? "—"
                                            : `#${r.issueNumber}`}
                                    </TableCell>
                                    <TableCell className="text-text-muted">
                                        {attached(r)}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
                {user.reports.length < user.reportCount && (
                    <Button variant="secondary" className="self-center">
                        Load more
                    </Button>
                )}
            </PanelBody>
        </Panel>
    );
}
