// surface-form: focused-choice
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { AssistChoice, Player } from "~/types/game";
import FocusedChoice from "~/components/ui/focused-choice";
import SegmentedControl from "~/components/ui/segmented-control";
import { useLocalFocusedChoice } from "~/hooks/useLocalFocusedChoice";

const SELF = "self";

/** CR 702.132a — Assist's first step: the caster may choose another player, who
 *  may then pay any amount of the spell's generic mana. One answer is picked in
 *  the body and confirmed in the footer; Cancel cancels the cast, like every
 *  other cast picker. */
export default function AssistPlayerDialog({
    choice,
    allPlayers,
    gameId,
    playerId,
}: {
    choice: AssistChoice;
    allPlayers: Player[];
    gameId: Id<"games">;
    playerId: string;
}) {
    const selectAssistPlayer = useMutation(api.game.selectAssistPlayer);
    const cancelCast = useMutation(api.game.cancelCast);
    const [isPending, setIsPending] = useState(false);
    const [answer, setAnswer] = useState<string>(SELF);
    const { collapsed, collapse } = useLocalFocusedChoice("Assist");

    async function run(action: () => Promise<unknown>) {
        if (isPending) return;
        setIsPending(true);
        try {
            await action();
        } finally {
            setIsPending(false);
        }
    }

    const options = [
        ...choice.candidateIds.map((id) => ({
            value: id,
            label: `Ask ${allPlayers.find((p) => p.id === id)?.name ?? "opponent"}`,
        })),
        { value: SELF, label: "Pay it yourself" },
    ];

    return (
        <FocusedChoice
            collapsed={collapsed}
            onCollapse={collapse}
            title={`Assist ${choice.spell.spellName}`}
            subtitle="You may choose another player, who can pay any amount of this spell's generic mana."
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
                        selectAssistPlayer(
                            answer === SELF
                                ? { gameId, playerId }
                                : { gameId, playerId, assistPlayerId: answer }
                        )
                    ),
            }}
        >
            <div className="flex justify-center px-4">
                <SegmentedControl
                    ariaLabel="Who pays the generic mana"
                    options={options}
                    value={answer}
                    onChange={setAnswer}
                    disabled={isPending}
                />
            </div>
        </FocusedChoice>
    );
}
