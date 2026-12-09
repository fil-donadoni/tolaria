// Last Match (PRD #5334 stories 1–4, issue #5344): the remembered setup as
// the home's first, widest tile — both decks' art split by a diagonal, "X vs
// Y", the setup as a small uppercase line, then "Play again" (starts it as
// is) and "change setup" (opens the flow on it).
import type { LastMatchView } from "~/lib/lobbyHome";
import HomeArtCard from "./home-art-card";
import { Button } from "~/components/ui/button";
import { ArrowRight } from "lucide-react";
import { ControlTooltip } from "~/components/ui/control-tooltip";

interface LastMatchTileProps {
    view: LastMatchView;
    onPlayAgain: () => void;
    onChangeSetup: () => void;
    busy: boolean;
    /** One active game per user (#155): the server refuses a second. */
    blocked: boolean;
    className?: string;
}

export default function LastMatchTile({
    view,
    onPlayAgain,
    onChangeSetup,
    busy,
    blocked,
    className,
}: LastMatchTileProps) {
    return (
        <HomeArtCard
            art={
                view.opponentArt === undefined
                    ? { deck: view.myArt }
                    : { split: [view.myArt, view.opponentArt] }
            }
            title={view.title}
            meta={`Last Match · ${view.setupLine}`}
            titleClass="type-section-title md:type-page-title"
            className={className}
            seam={{ "data-home-section": "last-match" }}
        >
            <span className="mt-2 flex w-full items-center justify-between gap-3">
                <ControlTooltip
                    disabledHost={busy || blocked ? "inline-flex" : undefined}
                    label={
                        blocked
                            ? "Finish or leave your active game first"
                            : undefined
                    }
                    trigger={
                        <Button
                            variant="primary"
                            type="button"
                            data-home-play-again
                            onClick={onPlayAgain}
                            disabled={busy || blocked}
                        >
                            {busy ? (
                                "Starting…"
                            ) : (
                                <>
                                    Play again
                                    <ArrowRight aria-hidden />
                                </>
                            )}
                        </Button>
                    }
                />
                <Button
                    variant="ghost"
                    size="small"
                    type="button"
                    onClick={onChangeSetup}
                >
                    change setup
                </Button>
            </span>
        </HomeArtCard>
    );
}
