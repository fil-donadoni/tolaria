// PROTOTYPE — throwaway. Variant A "Ledger": one full-width sortable table
// with all eight columns; a user opens as a PAGE of its own in place of it.
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import AdminSortableHead from "~/components/admin/tool/admin-sortable-head";
import { Input } from "~/components/ui/input";
import { Panel, PanelBody, PanelHeader } from "~/components/ui/panel";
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
    GamesTable,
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

function UserPage({ user }: { user: ProtoUser }) {
    return (
        <div className="flex flex-col gap-6">
            <UserLink
                variant="A"
                userId={undefined}
                className="text-link type-body self-start"
            >
                <ArrowLeft
                    aria-hidden
                    className="inline size-3.5 align-text-bottom"
                />{" "}
                All users
            </UserLink>
            <div className="flex flex-wrap items-center gap-5">
                <UserAvatar user={user} className="size-24 text-3xl" />
                <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-3">
                        <h2 className="type-page-title break-all text-parchment">
                            {user.nickname}
                        </h2>
                        <RoleBadge user={user} />
                    </div>
                    <p className="type-body text-text-muted">
                        {user.email ?? "No email on file"}
                    </p>
                    <p className="type-secondary text-text-muted">
                        Joined {day(user.joinedAt)} · last seen{" "}
                        {user.lastSeenAt === null
                            ? "never"
                            : exact(user.lastSeenAt)}
                    </p>
                </div>
            </div>
            <div className="grid gap-6 lg:grid-cols-3">
                <Panel>
                    <PanelHeader title="Games" />
                    <PanelBody>
                        <Facts
                            rows={[
                                ["Total", user.games],
                                ["Vs players (W–L–D)", wld(user.record.human)],
                                ["Vs Bot (W–L–D)", wld(user.record.bot)],
                                ["Solo", user.soloGames],
                                ["Last finished", exact(user.lastGameAt)],
                            ]}
                        />
                    </PanelBody>
                </Panel>
                <Panel>
                    <PanelHeader title="Formats" />
                    <PanelBody>
                        {user.formats.length === 0 ? (
                            <p className="type-body text-text-muted">
                                No finished games.
                            </p>
                        ) : (
                            <Facts
                                rows={user.formats.map((f) => [
                                    f.format,
                                    f.games,
                                ])}
                            />
                        )}
                    </PanelBody>
                </Panel>
                <Panel>
                    <PanelHeader title="Limited and decks" />
                    <PanelBody>
                        <Facts
                            rows={[
                                ["Events played", user.limitedPlayed],
                                ["Events created", user.limitedCreated],
                                ["Decks", user.customDecks],
                                ["Limited decks", user.limitedDecks],
                            ]}
                        />
                    </PanelBody>
                </Panel>
            </div>
            <Panel>
                <PanelHeader title="Recent games" />
                <PanelBody>
                    {user.recent.length === 0 ? (
                        <p className="type-body text-text-muted">
                            No finished games since {day(COUNTING_SINCE)}.
                        </p>
                    ) : (
                        <GamesTable games={user.recent} />
                    )}
                </PanelBody>
            </Panel>
        </div>
    );
}

export default function VariantALedger({ user }: { user: ProtoUser | null }) {
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState<SortState<UserSortKey>>({
        key: "lastSeenAt",
        direction: "desc",
    });
    if (user) return <UserPage user={user} />;
    const rows = visibleUsers(PROTO_USERS, search, sort);
    return (
        <Panel>
            <PanelBody className="mt-0">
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
                        {rows.length} of {PROTO_USERS.length} users · games
                        counted since {day(COUNTING_SINCE)}
                    </p>
                </div>
                <Table>
                    <TableHeader>
                        <TableRow>
                            {USER_COLUMNS.map((c) => (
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
                            <TableRow key={u.id}>
                                <TableCell>
                                    <UserLink
                                        variant="A"
                                        userId={u.id}
                                        className="flex items-center gap-2.5 font-semibold text-text hover:text-parchment hover:underline"
                                    >
                                        <UserAvatar
                                            user={u}
                                            className="size-7 text-xs"
                                        />
                                        <span className="max-w-56 truncate">
                                            {u.nickname}
                                        </span>
                                        <RoleBadge user={u} />
                                    </UserLink>
                                </TableCell>
                                <TableCell className="text-text-muted">
                                    <span className="block max-w-64 truncate">
                                        {u.email ?? "—"}
                                    </span>
                                </TableCell>
                                <TableCell className="tabular-nums">
                                    {u.games}
                                </TableCell>
                                <TableCell className="tabular-nums">
                                    {u.limitedPlayed}
                                </TableCell>
                                <TableCell className="tabular-nums">
                                    {u.limitedCreated}
                                </TableCell>
                                <TableCell className="tabular-nums">
                                    {u.customDecks}
                                </TableCell>
                                <TableCell>
                                    <When at={u.lastSeenAt} />
                                </TableCell>
                                <TableCell>
                                    <When at={u.lastGameAt} />
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </PanelBody>
        </Panel>
    );
}
