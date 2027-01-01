// surface-form: focused-choice
import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { PublicMatch } from "@convex/matches";
import { Button } from "~/components/ui/button";
import { useOpeningRoll } from "~/hooks/useOpeningRoll";
import { openingRoll } from "~/lib/opening-roll";
import {
    interstitialChoiceState,
    openingRollResult,
    viewerSeatOf,
} from "~/lib/play-draw-choice";
import FocusedChoice from "~/components/ui/focused-choice";
import { useLocalFocusedChoice } from "~/hooks/useLocalFocusedChoice";
import OpeningRollScene from "./opening-roll-scene";

/** How long the result stays up when the Bot won and nobody has to choose. */
const BOT_RESULT_MS = 2200;

/** The opening roll of one Match and what follows it (CR 103.1):
 *  - this client's seat won (or the user holds both, Solo): Play / Draw;
 *  - the Bot won: the server makes it play first, so the game starts by itself
 *    after a pause to read the result (Continue skips the pause, and retries a
 *    start that failed);
 *  - the human opponent won: wait for their choice. */
export default function PregameRoll({
    match,
    chooserId,
    viewerId,
}: {
    match: PublicMatch;
    chooserId: string;
    viewerId: string;
}) {
    const chooseFirstPlayer = useMutation(api.game.chooseFirstPlayer);
    const [submitting, setSubmitting] = useState(false);
    // The automatic start fires at most once, and never after a Continue.
    const started = useRef(false);
    const { landed, skip } = useOpeningRoll(match.matchId);

    const submit = async (choice?: "play" | "draw") => {
        if (submitting) return;
        started.current = true;
        setSubmitting(true);
        try {
            // When the Match flips to "playing" the route swaps this scene for
            // the board.
            await chooseFirstPlayer({ matchId: match.matchId, choice });
        } catch {
            // A race (the opponent resolved it, the match advanced) is corrected
            // by the reactive query; re-enable in case the scene stays.
            setSubmitting(false);
        }
    };

    const kind = interstitialChoiceState(match, viewerId).kind;
    const choiceOpen = kind === "prompt" && landed;
    const { collapsed, collapse, restore } = useLocalFocusedChoice(
        "Play or draw",
        choiceOpen
    );
    useEffect(() => {
        if (kind !== "auto" || !landed) return;
        const timer = setTimeout(() => {
            if (!started.current) void submit();
        }, BOT_RESULT_MS);
        return () => clearTimeout(timer);
        // oxlint-disable-next-line react/exhaustive-deps
    }, [kind, landed]);

    const me = viewerSeatOf(match, viewerId);
    const opponent = match.players.find((p) => p.id !== me.id) ?? me;
    const chooser = chooserId === me.id ? me : opponent;
    const roll = openingRoll(match.matchId, chooserId);

    return (
        <>
            <OpeningRollScene
                me={me}
                opponent={opponent}
                chooserId={chooserId}
                roll={roll}
                landed={landed}
                result={openingRollResult(match, viewerId, roll)}
                onSkip={skip}
                focusElsewhere={kind === "prompt"}
            >
                {choiceOpen && collapsed && (
                    <Button
                        type="button"
                        variant="pending"
                        size="large"
                        onClick={restore}
                    >
                        Back to the choice
                    </Button>
                )}
                {kind === "auto" && (
                    <Button
                        type="button"
                        variant="primary"
                        size="large"
                        disabled={submitting}
                        onClick={() => void submit()}
                    >
                        Continue
                    </Button>
                )}
                {kind === "waiting" && (
                    <p className="type-secondary text-text-muted">
                        {`Waiting for ${chooser.name} to choose to play or draw…`}
                    </p>
                )}
            </OpeningRollScene>

            {/* The choice itself rides the shared container once the dice are
            down (PRD issue #11621 § B, issue #11651). */}
            {choiceOpen && (
                <FocusedChoice
                    collapsed={collapsed}
                    onCollapse={collapse}
                    title="Play or draw?"
                    subtitle={openingRollResult(match, viewerId, roll)}
                    alternative={{
                        label: "Draw first",
                        disabled: submitting,
                        onClick: () => void submit("draw"),
                    }}
                    confirm={{
                        label: "Play first",
                        disabled: submitting,
                        onClick: () => void submit("play"),
                    }}
                >
                    <div />
                </FocusedChoice>
            )}
        </>
    );
}
