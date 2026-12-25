import { useMemo } from "react";
import type { VerdictJudgement } from "@convex/gre/ai/verdicts/identity";
import ScenarioSpecBoard from "@/components/debug/scenario-spec-board";
import StaticBoardView from "@/components/board/static-board-view";
import { cn } from "@/lib/utils";
import { useDefinitionsResident } from "~/hooks/useDefinitionsResident";
import { useVerdictPositionView } from "~/hooks/useVerdictPositionView";
import { publicStateDefinitionIds } from "~/lib/publicStateDefinitionIds";
import type { StaticBoardState } from "~/lib/static-game-context";
import { decidingSeatLabels } from "./verdict-review-model";

/**
 * A Verdict's position as the real game board, read-only (issue #11452): the
 * position AFTER its setup steps — the one the player answered and the model
 * was asked about — rebuilt on the server (`verdictPositionView.positionView`)
 * and drawn by the board a game uses, the deciding seat at the bottom with its
 * hand face up. Piles open; nothing acts.
 *
 * When the position cannot be built the text board stands in, with the
 * builder's reason, so a ruling is never blocked on the picture.
 */
export default function VerdictRealBoard({
    judgement,
    fill = false,
}: {
    judgement: Pick<VerdictJudgement, "spec" | "setup" | "seat"> &
        Partial<Pick<VerdictJudgement, "candidates">>;
    /** Take the parent's whole height on a desktop, edge to edge, instead of
     *  the framed fixed box a reading page wants. */
    fill?: boolean;
}) {
    const view = useVerdictPositionView(judgement);
    const built = view?.ok ? view : null;
    // The board must not draw a card whose definition is not resident
    // (`getDefinition` throws): the same hold the live board applies.
    const ids = useMemo(
        () =>
            built
                ? publicStateDefinitionIds(built.state as StaticBoardState)
                : null,
        [built]
    );
    const residence = useDefinitionsResident(ids);

    if (view === undefined) {
        return <p className="text-sm text-text-muted">Building the board…</p>;
    }
    if (!view.ok) {
        return (
            <div className="flex flex-col gap-2">
                <p className="text-sm text-danger-strong">
                    The board could not be rebuilt ({view.reason}); the spec
                    before its setup steps is listed instead.
                </p>
                <ScenarioSpecBoard
                    spec={judgement.spec}
                    revealedHands={[judgement.seat]}
                    seatLabels={decidingSeatLabels(judgement.seat)}
                />
            </div>
        );
    }
    if (residence.error) {
        return (
            <p className="text-sm text-danger-strong">
                The cards of this board could not be loaded (
                {residence.error.message}).
            </p>
        );
    }
    if (!residence.ready) {
        return <p className="text-sm text-text-muted">Loading cards…</p>;
    }
    return (
        <div
            data-testid="verdict-real-board"
            className={cn(
                "relative h-[max(420px,min(80dvh,760px))] min-h-[420px] w-full overflow-hidden",
                fill ? "lg:h-full" : "rounded-sm border border-border-subtle"
            )}
        >
            <StaticBoardView
                state={view.state as StaticBoardState}
                deciderId={view.deciderId}
                badgedIds={view.badgedIds}
            />
        </div>
    );
}
