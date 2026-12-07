import { useState } from "react";
import { useIsPresent } from "motion/react";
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
    // The buffer empties the moment the choice is answered, while the scene
    // is still leaving: keep the last pick so only the KEPT hand is dealt down.
    const isPresent = useIsPresent();
    const [lastPick, setLastPick] = useState(buffer);
    if (isPresent && lastPick !== buffer) setLastPick(buffer);
    const max = pendingChoiceMax(choice.count);
    const ready =
        !isPending && isZonePickConfirmEnabled(choice.count, buffer.length);
    return (
        <>
            <OpeningHandCards
                cards={
                    isPresent
                        ? cards
                        : cards.filter((c) => !lastPick.includes(c.id))
                }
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
