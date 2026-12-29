import { tryGetDefinition } from "@convex/cards";
import type { OffBoardSourceCandidate } from "@convex/gre/damageSourceChoice";
import { useGameContext } from "~/hooks/useGameContext";
import { usePendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import CardImage from "~/components/cards/card-image";
import { offBoardSourceLabel } from "~/lib/off-board-source";
import { pickerRingClass } from "~/lib/picker-ring";
import BoardEmblem from "./board-emblem";

/** CR 609.7a — the candidates of a "source of your choice" pick with no board
 *  object to click: a sacrificed creature whose ability is on the stack, a
 *  resolved spell a waiting effect still refers to, an emblem. Each is its card
 *  over where it is now, and feeds the same pending-choice buffer a click on a
 *  permanent or a spell does. */
export default function OffBoardSourcePicker({
    candidates,
}: {
    candidates: readonly OffBoardSourceCandidate[];
}) {
    const { emblems } = useGameContext();
    const { buffer, toggle, isPending } = usePendingChoiceBuffer();
    return (
        <div className="flex max-w-md flex-wrap justify-center gap-3">
            {candidates.map(({ id, cardId, location }) => {
                const emblem = emblems?.find((e) => e.id === id);
                const name =
                    emblem?.name ?? tryGetDefinition(cardId)?.name ?? "Source";
                const where = offBoardSourceLabel(location);
                const picked = buffer.includes(id);
                return (
                    <button
                        key={id}
                        type="button"
                        disabled={isPending}
                        aria-pressed={picked}
                        aria-label={`${name} — ${where}`}
                        onClick={() => toggle(id)}
                        className="flex w-20 cursor-pointer flex-col items-center gap-1 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <span
                            className={`relative block aspect-5/7 w-full overflow-hidden ${pickerRingClass(picked)}`}
                        >
                            {emblem ? (
                                <BoardEmblem emblem={emblem} />
                            ) : (
                                <CardImage
                                    card={{ id: cardId }}
                                    sizes="80px"
                                    includeThumb={false}
                                />
                            )}
                        </span>
                        <span className="text-text-muted text-xs">{where}</span>
                    </button>
                );
            })}
        </div>
    );
}
