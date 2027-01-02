// Finished Matches, newest first, one row each. The whole row opens the Match;
// the time is the real link, for the keyboard.
import { getRouteApi, Link } from "@tanstack/react-router";
import { Bug } from "lucide-react";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import {
    formatName,
    matchEnding,
    matchLength,
    opponentName,
    type AdminUserMatch,
} from "@/lib/adminUsers";
import { isRowClick } from "@/lib/rowClick";
import MatchResult from "./match-result";
import TextHeadRow from "./text-head-row";
import When from "./when";

const route = getRouteApi("/admin/users");
const HEADS = [
    "Finished",
    "Result",
    "Opponent",
    "Format",
    "Deck",
    "Match",
    "Ended",
    "Length",
];

export default function MatchesTable({
    matches,
    selected,
}: {
    matches: readonly AdminUserMatch[];
    selected?: string;
}) {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const open = (match: string) =>
        ({ ...search, tab: "matches", match }) as const;
    return (
        <Table>
            <TextHeadRow heads={HEADS} />
            <TableBody>
                {matches.map((m) => (
                    <TableRow
                        key={m._id}
                        data-match-row={m._id}
                        data-state={m._id === selected ? "selected" : undefined}
                        className="cursor-pointer"
                        onClick={(event) => {
                            if (isRowClick(event))
                                void navigate({
                                    search: open(m._id),
                                    replace: true,
                                });
                        }}
                    >
                        <TableCell className="text-text-muted">
                            <Link
                                to="/admin/users"
                                search={open(m._id)}
                                replace
                            >
                                <When at={m.finishedAt} />
                            </Link>
                        </TableCell>
                        <TableCell>
                            <MatchResult match={m} />
                        </TableCell>
                        <TableCell>{opponentName(m)}</TableCell>
                        <TableCell>{formatName(m.format)}</TableCell>
                        <TableCell>{m.deckName}</TableCell>
                        <TableCell className="text-text-muted">
                            Bo{m.bestOf}
                        </TableCell>
                        <TableCell className="text-text-muted">
                            <span className="flex items-center gap-2">
                                {matchEnding(m)}
                                {m.reportIds.length > 0 && (
                                    <Bug
                                        className="size-3.5 text-accent-strong"
                                        aria-label="Report sent"
                                    />
                                )}
                            </span>
                        </TableCell>
                        <TableCell className="tabular-nums">
                            {matchLength(m)}
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}
