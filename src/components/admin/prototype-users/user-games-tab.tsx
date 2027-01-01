// PROTOTYPE — throwaway. Every finished game, newest first, by opponent kind.
import { useState } from "react";
import EmptyState from "~/components/ui/empty-state";
import { Button } from "~/components/ui/button";
import { Panel, PanelBody } from "~/components/ui/panel";
import SegmentedControl from "~/components/ui/segmented-control";
import {
    COUNTING_SINCE,
    type ProtoOpponentKind,
    type ProtoUser,
} from "./proto-data";
import { GamesTable } from "./proto-bits";
import { day } from "./proto-format";

type KindFilter = "all" | ProtoOpponentKind;

export default function UserGamesTab({ user }: { user: ProtoUser }) {
    const [kind, setKind] = useState<KindFilter>("all");
    const sum = (r: { w: number; l: number; d: number }) => r.w + r.l + r.d;
    const totals: Record<KindFilter, number> = {
        all: user.games,
        human: sum(user.record.human),
        bot: sum(user.record.bot),
        solo: user.soloGames,
    };
    const games = user.recent.filter((g) => kind === "all" || g.kind === kind);
    return (
        <Panel>
            <PanelBody className="mt-0">
                <SegmentedControl<KindFilter>
                    ariaLabel="Filter games by opponent"
                    className="self-start"
                    value={kind}
                    onChange={setKind}
                    options={[
                        { value: "all", label: `All ${totals.all}` },
                        { value: "human", label: `Players ${totals.human}` },
                        { value: "bot", label: `Bot ${totals.bot}` },
                        { value: "solo", label: `Solo ${totals.solo}` },
                    ]}
                />
                {games.length === 0 ? (
                    <EmptyState
                        className="py-10"
                        message="No finished games."
                        description={`Games are counted since ${day(COUNTING_SINCE)}.`}
                    />
                ) : (
                    <GamesTable games={games} />
                )}
                {games.length > 0 && games.length < totals[kind] && (
                    <Button variant="secondary" className="self-center">
                        Load more
                    </Button>
                )}
            </PanelBody>
        </Panel>
    );
}
