import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { PendingChoice } from "~/types/game";
import { useGameContext } from "~/hooks/useGameContext";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";

/** CR 732.2b — the other player's answer to a proposed shortcut, presented
 *  once: accept it, or "shorten it by naming a place where they will make a
 *  game choice that's different than what's been proposed". Deviating asks
 *  for the repetition (1..N, N from the server's certificate on the choice);
 *  `respondToShortcut` re-validates it. View only: the proposal is read off
 *  `choice.shortcut`, never recomputed. */
export default function ShortcutResponsePrompt({
    choice,
    playerId,
    gameId,
}: {
    choice: PendingChoice;
    playerId: string;
    gameId: Id<"games">;
}) {
    const { allPlayers } = useGameContext();
    const respond = useMutation(api.game.respondToShortcut);
    const [isBusy, setIsBusy] = useState(false);
    const [deviating, setDeviating] = useState(false);
    const [at, setAt] = useState(1);

    const proposal = choice.shortcut;
    if (!proposal) return null;
    const n = proposal.repetitions;
    const proposer =
        allPlayers.find((p) => p.id === proposal.proposerId)?.name ??
        "Opponent";
    const chosen = Math.min(Math.max(at, 1), n);

    const submit = async (deviateAt?: number) => {
        if (isBusy) return;
        setIsBusy(true);
        try {
            await respond({ gameId, playerId, deviateAt });
        } finally {
            setIsBusy(false);
        }
    };

    return (
        <div
            data-shortcut-response
            className="pointer-events-none fixed inset-x-0 top-1/3 z-40 flex justify-center px-3"
        >
            <Panel
                density="compact"
                className="pointer-events-auto flex max-w-full flex-col items-center gap-2 px-5 py-3"
            >
                <p className="type-body text-center">
                    {proposer} proposes repeating the loop ×{n}
                </p>
                {deviating ? (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                        <span className="type-secondary">
                            I will act differently in repetition
                        </span>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-regular"
                            aria-label="Earlier repetition"
                            disabled={isBusy || chosen <= 1}
                            onClick={() => setAt(chosen - 1)}
                        >
                            −
                        </Button>
                        <span
                            data-shortcut-deviate-at
                            className="min-w-8 text-center tabular-nums"
                        >
                            {chosen}
                        </span>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-regular"
                            aria-label="Later repetition"
                            disabled={isBusy || chosen >= n}
                            onClick={() => setAt(chosen + 1)}
                        >
                            +
                        </Button>
                        <Button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void submit(chosen)}
                        >
                            Deviate at {chosen}
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            disabled={isBusy}
                            onClick={() => setDeviating(false)}
                        >
                            Back
                        </Button>
                    </div>
                ) : (
                    <div className="flex items-center gap-2">
                        <Button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void submit()}
                        >
                            Accept
                        </Button>
                        <Button
                            type="button"
                            variant="secondary"
                            disabled={isBusy}
                            onClick={() => setDeviating(true)}
                        >
                            Deviate…
                        </Button>
                    </div>
                )}
            </Panel>
        </div>
    );
}
