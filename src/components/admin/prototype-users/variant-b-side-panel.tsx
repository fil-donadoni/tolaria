// PROTOTYPE — throwaway. Variant B "Side panel": the table stays on screen;
// opening a user narrows it to the key columns and puts the detail beside it,
// with previous / next to walk the sorted list.
import { useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import AdminSortableHead from "~/components/admin/tool/admin-sortable-head";
import { Input } from "~/components/ui/input";
import { Panel, PanelBody } from "~/components/ui/panel";
import { Separator } from "~/components/ui/separator";
import {
    Table,
    TableBody,
    TableCell,
    TableHeader,
    TableRow,
} from "~/components/ui/table";
import { nextSort, type SortState } from "~/lib/adminTableSort";
import { COUNTING_SINCE, PROTO_USERS, type ProtoUser } from "./proto-data";
import {
    Facts,
    ResultText,
    RoleBadge,
    UserAvatar,
    UserLink,
    When,
} from "./proto-bits";
import {
    day,
    exact,
    USER_COLUMNS,
    visibleUsers,
    wld,
    type UserSortKey,
} from "./proto-format";

const OPEN_COLUMNS: UserSortKey[] = ["nickname", "games", "lastSeenAt"];
const NAV =
    "flex size-8 min-h-[var(--touch-min)] min-w-[var(--touch-min)] items-center justify-center rounded-control text-text-muted hover:text-parchment";

function SidePanel({ user, order }: { user: ProtoUser; order: ProtoUser[] }) {
    const at = order.findIndex((u) => u.id === user.id);
    const previous = order[at - 1] ?? order[order.length - 1] ?? user;
    const next = order[at + 1] ?? order[0] ?? user;
    return (
        <Panel className="lg:sticky lg:top-4">
            <PanelBody className="mt-0 gap-5">
                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 items-center gap-4">
                        <UserAvatar user={user} className="size-16 text-xl" />
                        <div className="flex min-w-0 flex-col gap-1">
                            <h2 className="type-section-title break-all text-parchment">
                                {user.nickname}
                            </h2>
                            <p className="truncate type-secondary text-text-muted">
                                {user.email ?? "No email on file"}
                            </p>
                            <RoleBadge user={user} />
                        </div>
                    </div>
                    <div className="flex shrink-0 self-end sm:self-start">
                        <UserLink
                            variant="B"
                            userId={previous.id}
                            className={NAV}
                        >
                            <ChevronLeft className="size-4" aria-hidden />
                            <span className="sr-only">Previous user</span>
                        </UserLink>
                        <UserLink variant="B" userId={next.id} className={NAV}>
                            <ChevronRight className="size-4" aria-hidden />
                            <span className="sr-only">Next user</span>
                        </UserLink>
                        <UserLink
                            variant="B"
                            userId={undefined}
                            className={NAV}
                        >
                            <X className="size-4" aria-hidden />
                            <span className="sr-only">Close</span>
                        </UserLink>
                    </div>
                </div>
                <Facts
                    rows={[
                        ["Joined", day(user.joinedAt)],
                        ["Last seen", exact(user.lastSeenAt)],
                        ["Last game", exact(user.lastGameAt)],
                    ]}
                />
                <Separator />
                <Facts
                    rows={[
                        ["Games", user.games],
                        ["Vs players (W–L–D)", wld(user.record.human)],
                        ["Vs Bot (W–L–D)", wld(user.record.bot)],
                        ["Solo", user.soloGames],
                        ["Limited played", user.limitedPlayed],
                        ["Limited created", user.limitedCreated],
                        ["Decks", user.customDecks],
                    ]}
                />
                {user.formats.length > 0 && (
                    <p className="type-secondary text-text-muted">
                        {user.formats
                            .map((f) => `${f.format} ${f.games}`)
                            .join(" · ")}
                    </p>
                )}
                <Separator />
                <div className="flex flex-col gap-3">
                    <h3 className="type-panel-title text-parchment">
                        Recent games
                    </h3>
                    {user.recent.length === 0 && (
                        <p className="type-body text-text-muted">
                            No finished games since {day(COUNTING_SINCE)}.
                        </p>
                    )}
                    <ul className="flex flex-col gap-3">
                        {user.recent.slice(0, 10).map((g) => (
                            <li
                                key={g.id}
                                className="grid grid-cols-[3rem_1fr_auto] gap-x-3 type-body"
                            >
                                <ResultText result={g.result} />
                                <div className="min-w-0">
                                    <p className="truncate">
                                        {g.deck}{" "}
                                        <span className="text-text-muted">
                                            vs {g.opponent}
                                        </span>
                                    </p>
                                    <p className="type-secondary text-text-muted">
                                        {g.format} · {g.match} · {g.turns} turns
                                        · {g.minutes} min
                                    </p>
                                </div>
                                <span className="type-secondary text-text-muted">
                                    <When at={g.finishedAt} />
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            </PanelBody>
        </Panel>
    );
}

export default function VariantBSidePanel({
    user,
}: {
    user: ProtoUser | null;
}) {
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState<SortState<UserSortKey>>({
        key: "lastSeenAt",
        direction: "desc",
    });
    const rows = visibleUsers(PROTO_USERS, search, sort);
    const columns = USER_COLUMNS.filter(
        (c) => user === null || OPEN_COLUMNS.includes(c.key)
    );
    return (
        <div
            className={
                user
                    ? "grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
                    : ""
            }
        >
            {user && (
                <div className="min-w-0 lg:order-2">
                    <SidePanel user={user} order={rows} />
                </div>
            )}
            <div className="flex min-w-0 flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <Input
                        type="text"
                        placeholder="Search username or email…"
                        aria-label="Search users"
                        value={search}
                        onChange={(e) => setSearch(e.currentTarget.value)}
                        className="max-w-72"
                    />
                    <p className="type-secondary text-text-muted">
                        {rows.length} of {PROTO_USERS.length} users
                    </p>
                </div>
                <Table>
                    <TableHeader>
                        <TableRow>
                            {columns.map((c) => (
                                <AdminSortableHead
                                    key={c.key}
                                    label={c.label}
                                    direction={
                                        sort.key === c.key
                                            ? sort.direction
                                            : null
                                    }
                                    onSort={() =>
                                        setSort(nextSort(sort, c.key))
                                    }
                                />
                            ))}
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {rows.map((u) => (
                            <TableRow
                                key={u.id}
                                data-state={
                                    u.id === user?.id ? "selected" : undefined
                                }
                            >
                                {columns.map((c) => (
                                    <TableCell
                                        key={c.key}
                                        className={
                                            c.numeric
                                                ? "tabular-nums"
                                                : undefined
                                        }
                                    >
                                        {c.key === "nickname" ? (
                                            <UserLink
                                                variant="B"
                                                userId={u.id}
                                                className="block max-w-64 truncate font-semibold text-text hover:text-parchment hover:underline"
                                            >
                                                {u.nickname}
                                            </UserLink>
                                        ) : c.key === "email" ? (
                                            <span className="block max-w-64 truncate text-text-muted">
                                                {u.email ?? "—"}
                                            </span>
                                        ) : c.key === "lastSeenAt" ||
                                          c.key === "lastGameAt" ? (
                                            <When at={u[c.key]} />
                                        ) : (
                                            u[c.key]
                                        )}
                                    </TableCell>
                                ))}
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </div>
        </div>
    );
}
