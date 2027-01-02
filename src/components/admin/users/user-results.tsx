import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import type { AdminUserDetail } from "@/lib/adminUsers";

function winRate(t: AdminUserDetail["human"]): string {
    const matches = t.win + t.loss + t.draw;
    return matches === 0 ? "—" : `${Math.round((t.win / matches) * 100)}%`;
}

/** Won, lost and drawn, against players and against the Bot. */
export default function UserResults({ user }: { user: AdminUserDetail }) {
    const rows = [
        ["Players", user.human],
        ["Bot", user.bot],
    ] as const;
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead className="type-label">Against</TableHead>
                    {["Won", "Lost", "Drawn", "Win rate"].map((h) => (
                        <TableHead key={h} className="type-label text-right">
                            {h}
                        </TableHead>
                    ))}
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map(([label, t]) => (
                    <TableRow key={label}>
                        <TableCell className="text-text-muted">
                            {label}
                        </TableCell>
                        {[t.win, t.loss, t.draw, winRate(t)].map((value, i) => (
                            <TableCell
                                key={i}
                                className="text-right tabular-nums"
                            >
                                {value}
                            </TableCell>
                        ))}
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}
