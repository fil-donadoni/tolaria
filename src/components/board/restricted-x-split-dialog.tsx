// surface-form: focused-choice
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { RestrictedXSplitChoice } from "~/types/game";
import FocusedChoice from "~/components/ui/focused-choice";
import SegmentedControl from "~/components/ui/segmented-control";
import { useLocalFocusedChoice } from "~/hooks/useLocalFocusedChoice";

/** CR 601.2f — "Spend only [colour] mana on X" under a cost reduction or delve:
 *  which generic the covered points remove. Parked server-side only when the
 *  spell reads the mana spent on X and at least two splits are affordable
 *  (`buildRestrictedXSplitChoice`). One option is picked and confirmed; `pointsOnX` is how
 *  many covered points go back onto X, off the fixed generic. Cancelling rolls
 *  the cast back through `cancelCast`, like every other cast picker. */
export default function RestrictedXSplitDialog({
    choice,
    gameId,
    playerId,
}: {
    choice: RestrictedXSplitChoice;
    gameId: Id<"games">;
    playerId: string;
}) {
    const selectRestrictedXSplit = useMutation(api.game.selectRestrictedXSplit);
    const cancelCast = useMutation(api.game.cancelCast);
    const [isPending, setIsPending] = useState(false);
    const [picked, setPicked] = useState<string>(String(choice.options[0]));
    const { collapsed, collapse } = useLocalFocusedChoice("Cost reduction");

    async function run(action: () => Promise<unknown>) {
        if (isPending) return;
        setIsPending(true);
        try {
            await action();
        } finally {
            setIsPending(false);
        }
    }

    const options = choice.options.map((pointsOnX) => ({
        value: String(pointsOnX),
        label:
            pointsOnX === 0
                ? "Reduce X first"
                : `Move ${pointsOnX} to the fixed cost`,
    }));

    return (
        <FocusedChoice
            collapsed={collapsed}
            onCollapse={collapse}
            title="Apply the cost reduction"
            subtitle="Reducing X leaves a cheaper-to-pay cost. Reducing the fixed cost leaves more of X to pay with mana, which this spell counts."
            cancel={{
                label: "Cancel",
                disabled: isPending,
                onClick: () => void run(() => cancelCast({ gameId, playerId })),
            }}
            confirm={{
                label: "Confirm",
                disabled: isPending,
                onClick: () =>
                    void run(() =>
                        selectRestrictedXSplit({
                            gameId,
                            playerId,
                            pointsOnX: Number(picked),
                        })
                    ),
            }}
        >
            <div className="flex justify-center px-4">
                <SegmentedControl
                    ariaLabel="Where the cost reduction applies"
                    options={options}
                    value={picked}
                    onChange={setPicked}
                    disabled={isPending}
                />
            </div>
        </FocusedChoice>
    );
}
