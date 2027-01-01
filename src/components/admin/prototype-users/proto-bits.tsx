// PROTOTYPE — throwaway. Small pieces every variant uses (several in one file,
// prototype only). Layout is NOT shared: each variant owns its own.
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import PlayerAvatar from "~/components/avatar/player-avatar";
import { Badge } from "~/components/ui/badge";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "~/components/ui/table";
import type { ProtoGame, ProtoResult, ProtoUser } from "./proto-data";
import { ago, exact } from "./proto-format";

export type VariantKey = "A" | "B" | "C";

export function UserAvatar({
    user,
    className,
}: {
    user: ProtoUser;
    className: string;
}) {
    return (
        <span
            className={`relative flex shrink-0 items-center justify-center rounded-round border border-border-accent bg-surface-elevated font-semibold text-parchment ${className}`}
        >
            <PlayerAvatar
                avatar={user.avatar}
                initial={user.nickname.charAt(0).toUpperCase()}
            />
        </span>
    );
}

export function UserLink({
    variant,
    userId,
    className = "",
    children,
}: {
    variant: VariantKey;
    /** `undefined` closes the detail. */
    userId: string | undefined;
    className?: string;
    children: ReactNode;
}) {
    return (
        <Link
            to="/admin/users"
            search={{ variant, user: userId }}
            resetScroll={false}
            className={className}
        >
            {children}
        </Link>
    );
}

export function RoleBadge({ user }: { user: ProtoUser }) {
    return user.role ? <Badge>{user.role}</Badge> : null;
}

export function When({ at }: { at: number | null }) {
    return (
        <ControlTooltip
            label={exact(at)}
            iconOnly={false}
            trigger={
                <span className={at === null ? "text-text-disabled" : ""}>
                    {ago(at)}
                </span>
            }
        />
    );
}

const RESULT: Record<ProtoResult, { label: string; className: string }> = {
    win: { label: "Win", className: "text-success-strong" },
    loss: { label: "Loss", className: "text-danger-strong" },
    draw: { label: "Draw", className: "text-text-muted" },
    none: { label: "—", className: "text-text-disabled" },
};

export function ResultText({ result }: { result: ProtoResult }) {
    const r = RESULT[result];
    return <span className={`font-medium ${r.className}`}>{r.label}</span>;
}

export function GamesTable({ games }: { games: ProtoGame[] }) {
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    {[
                        "Finished",
                        "Result",
                        "Opponent",
                        "Format",
                        "Deck",
                        "Match",
                    ].map((h) => (
                        <TableHead key={h} className="type-label">
                            {h}
                        </TableHead>
                    ))}
                    <TableHead className="type-label text-right">
                        Turns
                    </TableHead>
                    <TableHead className="type-label text-right">
                        Length
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {games.map((game) => (
                    <TableRow key={game.id}>
                        <TableCell className="text-text-muted">
                            <When at={game.finishedAt} />
                        </TableCell>
                        <TableCell>
                            <ResultText result={game.result} />
                        </TableCell>
                        <TableCell>{game.opponent}</TableCell>
                        <TableCell>{game.format}</TableCell>
                        <TableCell>{game.deck}</TableCell>
                        <TableCell className="text-text-muted">
                            {game.match}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                            {game.turns}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                            {game.minutes} min
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

/** Label/value rows. */
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
    return (
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 type-body">
            {rows.map(([label, value]) => (
                <div key={label} className="contents">
                    <dt className="text-text-muted">{label}</dt>
                    <dd className="text-right tabular-nums">{value}</dd>
                </div>
            ))}
        </dl>
    );
}
