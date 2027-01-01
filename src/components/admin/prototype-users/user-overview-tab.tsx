// PROTOTYPE — throwaway. Overview: the list's numbers, then how the games went
// and in which formats, then the last five games.
import { Button } from "~/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "~/components/ui/panel";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "~/components/ui/table";
import { COUNTING_SINCE, type ProtoUser } from "./proto-data";
import { Facts, GamesTable } from "./proto-bits";
import { day } from "./proto-format";
import type { DetailTab } from "./proto-search";

function winRate(r: { w: number; l: number; d: number }): string {
    const games = r.w + r.l + r.d;
    return games === 0 ? "—" : `${Math.round((r.w / games) * 100)}%`;
}

function Results({ user }: { user: ProtoUser }) {
    const rows = [
        ["Players", user.record.human],
        ["Bot", user.record.bot],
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
                {rows.map(([label, r]) => (
                    <TableRow key={label}>
                        <TableCell className="text-text-muted">
                            {label}
                        </TableCell>
                        {[r.w, r.l, r.d, winRate(r)].map((value, i) => (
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

export default function UserOverviewTab({
    user,
    onShow,
}: {
    user: ProtoUser;
    onShow: (tab: DetailTab) => void;
}) {
    const numbers: [string, number][] = [
        ["Games played", user.games],
        ["Limited played", user.limitedPlayed],
        ["Limited created", user.limitedCreated],
        ["Decks", user.customDecks],
        ["Limited decks", user.limitedDecks],
        ["Reports sent", user.reportCount],
    ];
    return (
        <div className="flex flex-col gap-6">
            <Panel>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
                    {numbers.map(([label, value]) => (
                        <div key={label} className="flex flex-col-reverse">
                            <dt className="type-secondary text-text-muted">
                                {label}
                            </dt>
                            <dd className="type-page-title text-parchment">
                                {value}
                            </dd>
                        </div>
                    ))}
                </dl>
            </Panel>
            {user.games === 0 ? (
                <Panel>
                    <p className="type-body text-text-muted">
                        No finished games since {day(COUNTING_SINCE)}.
                    </p>
                </Panel>
            ) : (
                <>
                    <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
                        <Panel>
                            <PanelHeader title="Results" />
                            <PanelBody>
                                <Results user={user} />
                                <p className="type-secondary text-text-muted">
                                    Plus {user.soloGames} solo games, which have
                                    no winner.
                                </p>
                            </PanelBody>
                        </Panel>
                        <Panel>
                            <PanelHeader title="Games per format" />
                            <PanelBody>
                                <Facts
                                    rows={user.formats.map((f) => [
                                        f.format,
                                        f.games,
                                    ])}
                                />
                            </PanelBody>
                        </Panel>
                    </div>
                    <Panel>
                        <PanelHeader title="Latest games" />
                        <PanelBody>
                            <GamesTable games={user.recent.slice(0, 5)} />
                            <Button
                                variant="secondary"
                                className="self-start"
                                onClick={() => onShow("games")}
                            >
                                All games
                            </Button>
                        </PanelBody>
                    </Panel>
                </>
            )}
        </div>
    );
}
