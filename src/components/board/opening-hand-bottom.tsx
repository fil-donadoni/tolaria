import type { CardInstance, PendingChoice } from "~/types/game";
import { usePendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import {
    isZonePickConfirmEnabled,
    pendingChoiceMax,
} from "~/lib/pending-choice-confirm";
import { Button } from "~/components/ui/button";
import OpeningHandCards from "./opening-hand-cards";

/** Bottoming inside the opening-hand scene (CR 103.5): the same client buffer
 *  and `submitResolutionChoice` path (ADR 0007) as every other hand pick. */
export default function OpeningHandBottom({
    cards,
    choice,
}: {
    cards: CardInstance[];
    choice: PendingChoice;
}) {
    const { buffer, toggle, submit, isPending } = usePendingChoiceBuffer();
    const max = pendingChoiceMax(choice.count);
    const ready =
        !isPending && isZonePickConfirmEnabled(choice.count, buffer.length);
    return (
        <>
            <OpeningHandCards
                cards={cards}
                picked={buffer}
                onToggle={(id) => {
                    if (buffer.includes(id) || buffer.length < max) toggle(id);
                }}
            />
            <p className="text-center text-sm text-text">{choice.prompt}</p>
            <Button
                type="button"
                variant="primary"
                disabled={!ready}
                onClick={() => void submit()}
            >
                {`Put on bottom (${buffer.length}/${max})`}
            </Button>
        </>
    );
}
