// PROTOTYPE — throwaway. Variant C "By activity": no column sorting. Users are
// grouped by when they were last seen, each on a two-line row that unfolds its
// own detail in place; several can stay open to compare.
import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Panel, PanelBody, PanelHeader } from "~/components/ui/panel";
import SegmentedControl from "~/components/ui/segmented-control";
import {
    COUNTING_SINCE,
    NOW,
    PROTO_USERS,
    type ProtoOpponentKind,
    type ProtoUser,
} from "./proto-data";
import { Facts, GamesTable, RoleBadge, UserAvatar, When } from "./proto-bits";
import { day, exact, visibleUsers, wld } from "./proto-format";

const DAY = 86_400_000;
const GROUPS: { title: string; holds: (u: ProtoUser) => boolean }[] = [
    { title: "Last 24 hours", holds: (u) => age(u) <= DAY },
    { title: "Last 7 days", holds: (u) => age(u) > DAY && age(u) <= 7 * DAY },
    {
        title: "Last 30 days",
        holds: (u) => age(u) > 7 * DAY && age(u) <= 30 * DAY,
    },
    { title: "Longer ago or never", holds: (u) => age(u) > 30 * DAY },
];

function age(u: ProtoUser): number {
    return u.lastSeenAt === null ? Infinity : NOW - u.lastSeenAt;
}

function Count({ label, value }: { label: string; value: number }) {
    return (
        <span className="flex flex-col sm:w-20 sm:items-end">
            <span className="type-panel-title text-text">{value}</span>
            <span className="type-secondary text-text-muted">{label}</span>
        </span>
    );
}

type KindFilter = "all" | ProtoOpponentKind;

function InlineDetail({ user }: { user: ProtoUser }) {
    const [kind, setKind] = useState<KindFilter>("all");
    const games = user.recent.filter((g) => kind === "all" || g.kind === kind);
    return (
        <div className="grid gap-6 border-t border-border-subtle px-3 py-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
            <div className="flex flex-col gap-5">
                <UserAvatar user={user} className="size-32 text-4xl" />
                <Facts
                    rows={[
                        ["Joined", day(user.joinedAt)],
                        ["Last seen", exact(user.lastSeenAt)],
                        ["Last game", exact(user.lastGameAt)],
                        ["Players (W–L–D)", wld(user.record.human)],
                        ["Bot (W–L–D)", wld(user.record.bot)],
                        ["Solo", user.soloGames],
                        ...user.formats.map((f): [string, number] => [
                            f.format,
                            f.games,
                        ]),
                    ]}
                />
            </div>
            <div className="flex min-w-0 flex-col gap-3">
                <SegmentedControl<KindFilter>
                    ariaLabel="Filter games by opponent"
                    className="self-start"
                    value={kind}
                    onChange={setKind}
                    options={[
                        { value: "all", label: "All games" },
                        { value: "human", label: "Players" },
                        { value: "bot", label: "Bot" },
                        { value: "solo", label: "Solo" },
                    ]}
                />
                {games.length === 0 ? (
                    <p className="type-body text-text-muted">
                        No finished games since {day(COUNTING_SINCE)}.
                    </p>
                ) : (
                    <GamesTable games={games} />
                )}
            </div>
        </div>
    );
}

export default function VariantCActivity({ user }: { user: ProtoUser | null }) {
    const [search, setSearch] = useState("");
    const [open, setOpen] = useState<string[]>(user ? [user.id] : []);
    const rows = visibleUsers(PROTO_USERS, search, {
        key: "lastSeenAt",
        direction: "desc",
    });
    const toggle = (id: string) =>
        setOpen((ids) =>
            ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
        );
    return (
        <>
            <Input
                type="text"
                placeholder="Search username or email…"
                aria-label="Search users"
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
                className="max-w-72"
            />
            {GROUPS.map((group) => {
                const members = rows.filter(group.holds);
                if (members.length === 0) return null;
                return (
                    <Panel key={group.title}>
                        <PanelHeader
                            title={`${group.title} (${members.length})`}
                        />
                        <PanelBody className="gap-0">
                            {members.map((u) => {
                                const isOpen = open.includes(u.id);
                                const Icon = isOpen
                                    ? ChevronDown
                                    : ChevronRight;
                                return (
                                    <div
                                        key={u.id}
                                        className="border-b border-border-subtle last:border-b-0"
                                    >
                                        <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3">
                                            <Button
                                                variant="ghost"
                                                size="icon-regular"
                                                aria-expanded={isOpen}
                                                aria-label={`Details of ${u.nickname}`}
                                                onClick={() => toggle(u.id)}
                                            >
                                                <Icon aria-hidden />
                                            </Button>
                                            <UserAvatar
                                                user={u}
                                                className="size-10 text-sm"
                                            />
                                            <span className="flex min-w-48 flex-1 flex-col">
                                                <span className="flex items-center gap-2">
                                                    <span className="truncate type-body font-semibold text-text">
                                                        {u.nickname}
                                                    </span>
                                                    <RoleBadge user={u} />
                                                </span>
                                                <span className="truncate type-secondary text-text-muted">
                                                    {u.email ??
                                                        "No email on file"}
                                                </span>
                                            </span>
                                            <span className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
                                                <Count
                                                    label="games"
                                                    value={u.games}
                                                />
                                                <Count
                                                    label="lim. played"
                                                    value={u.limitedPlayed}
                                                />
                                                <Count
                                                    label="lim. created"
                                                    value={u.limitedCreated}
                                                />
                                                <Count
                                                    label="decks"
                                                    value={u.customDecks}
                                                />
                                            </span>
                                            <span className="flex w-44 flex-col type-secondary text-text-muted">
                                                <span>
                                                    Seen{" "}
                                                    <When at={u.lastSeenAt} />
                                                </span>
                                                <span>
                                                    Last game{" "}
                                                    <When at={u.lastGameAt} />
                                                </span>
                                            </span>
                                        </div>
                                        {isOpen && <InlineDetail user={u} />}
                                    </div>
                                );
                            })}
                        </PanelBody>
                    </Panel>
                );
            })}
        </>
    );
}
