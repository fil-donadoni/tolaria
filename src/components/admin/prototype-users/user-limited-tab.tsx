// PROTOTYPE — throwaway. The Limited Events the user sat in, newest first.
import { Badge } from "~/components/ui/badge";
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
import type { ProtoUser } from "./proto-data";
import { When } from "./proto-bits";

const HEADS = [
    "Started",
    "Event",
    "Type",
    "Table",
    "Status",
    "Record",
    "Place",
];

export default function UserLimitedTab({ user }: { user: ProtoUser }) {
    return (
        <Panel>
            <PanelBody className="mt-0">
                <p className="type-secondary text-text-muted">
                    {user.limitedPlayed} played, {user.limitedCreated} created
                </p>
                {user.events.length === 0 ? (
                    <EmptyState
                        className="py-10"
                        message="No Limited events."
                    />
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
                            {user.events.map((e) => (
                                <TableRow key={e.id}>
                                    <TableCell className="text-text-muted">
                                        <When at={e.startedAt} />
                                    </TableCell>
                                    <TableCell>
                                        <span className="flex items-center gap-2">
                                            {e.name}
                                            {e.created && (
                                                <Badge>Created</Badge>
                                            )}
                                        </span>
                                    </TableCell>
                                    <TableCell>{e.kind}</TableCell>
                                    <TableCell className="text-text-muted">
                                        {e.players}
                                    </TableCell>
                                    <TableCell className="text-text-muted">
                                        {e.status}
                                    </TableCell>
                                    <TableCell className="tabular-nums">
                                        {e.record}
                                    </TableCell>
                                    <TableCell className="tabular-nums">
                                        {e.place ?? "—"}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
                {user.events.length < user.limitedPlayed && (
                    <Button variant="secondary" className="self-center">
                        Load more
                    </Button>
                )}
            </PanelBody>
        </Panel>
    );
}
