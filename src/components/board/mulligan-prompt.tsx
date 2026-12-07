// surface-form: focused-choice
import { motion, useIsPresent } from "motion/react";
import type { Id } from "@convex/_generated/dataModel";
import type {
    CardInstance,
    MulliganState,
    PendingChoice,
    Player,
} from "~/types/game";
import { useMotionAllowed } from "~/hooks/useMotionAllowed";
import { openingHandStatus } from "~/lib/opening-hand";
import { SCENE_EXIT_S, SCENE_FADE_S } from "~/lib/opening-hand-motion";
import { Button } from "~/components/ui/button";
import MulliganDeclaration from "./mulligan-declaration";
import OpeningHandBottom from "./opening-hand-bottom";
import OpeningHandCards from "./opening-hand-cards";

/** The keep-or-mulligan decision as its own scene (CR 103.5, London
 *  mulligan; issue #11682): the board dimmed, the hand large, the opponent's
 *  status live, and the bottoming pick made in the same place. Shown from the
 *  first declaration until the last card is bottomed; `OpeningHandScene` owns
 *  when that is.
 *
 *  It sits one rung under `z-modal`, so the Game Menu, the notices, the
 *  offline banner and the card preview all paint over it.
 *
 *  It covers the controller, so `onOpenMenu` keeps the Game Menu (concede,
 *  report a bug) within reach. */
export default function MulliganPrompt({
    gameId,
    viewerId,
    mulligan,
    allPlayers,
    pendingChoices = [],
    onOpenMenu,
}: {
    gameId: Id<"games">;
    viewerId: string;
    mulligan: MulliganState;
    allPlayers: Player[];
    pendingChoices?: PendingChoice[];
    onOpenMenu?: () => void;
}) {
    // False while the deal-down plays: the scene is inert and
    // takes no input.
    const isPresent = useIsPresent();
    const motionAllowed = useMotionAllowed();
    const viewerIdx = allPlayers.findIndex((p) => p.id === viewerId);
    const viewerMulls = viewerIdx >= 0 ? mulligan.mulligansTaken[viewerIdx] : 0;
    const opponentIdx = allPlayers.findIndex((p) => p.id !== viewerId);
    const opponent = allPlayers[opponentIdx];
    const cards = (allPlayers[viewerIdx]?.hand ?? []).filter(
        (c): c is CardInstance => c !== null
    );

    const head = pendingChoices[0];
    const bottomChoice =
        head?.kind === "mulligan-bottom" && head.playerId === viewerId
            ? head
            : undefined;
    const isDeclarer =
        !mulligan.bottoming && mulligan.declaringPlayerId === viewerId;
    const waitingForId = mulligan.bottoming
        ? head?.playerId
        : mulligan.declaringPlayerId;
    const waitingFor = allPlayers.find((p) => p.id === waitingForId);

    return (
        <motion.div
            role="dialog"
            aria-label="Opening hand"
            inert={!isPresent}
            initial={motionAllowed ? { opacity: 0 } : false}
            animate={{ opacity: 1 }}
            exit={{
                opacity: 0,
                transition: {
                    delay: SCENE_EXIT_S - SCENE_FADE_S,
                    duration: SCENE_FADE_S,
                },
            }}
            transition={{ duration: SCENE_FADE_S }}
            className={`fixed inset-0 z-chip flex flex-col items-center gap-3 bg-background/85 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] ${
                isPresent ? "" : "pointer-events-none"
            }`}
        >
            <div className="flex flex-col items-center gap-1">
                <p className="text-display text-xl text-text">Mulligan</p>
                <p className="text-xs text-text-muted">
                    {viewerMulls > 0
                        ? `you have taken ${viewerMulls} mulligan${viewerMulls === 1 ? "" : "s"}`
                        : "review your opening hand"}
                </p>
                {opponent && (
                    <p role="status" className="text-sm text-text-muted">
                        {`Opponent: ${openingHandStatus(mulligan, opponentIdx, opponent.id, pendingChoices)}`}
                    </p>
                )}
            </div>

            {bottomChoice ? (
                <OpeningHandBottom cards={cards} choice={bottomChoice} />
            ) : (
                <>
                    <OpeningHandCards cards={cards} />
                    {isDeclarer ? (
                        <MulliganDeclaration
                            gameId={gameId}
                            viewerId={viewerId}
                            mulligansTaken={viewerMulls}
                        />
                    ) : (
                        <p className="text-sm text-text-muted">
                            Waiting for{" "}
                            <span className="text-display text-text">
                                {waitingFor?.name ?? "opponent"}
                            </span>
                        </p>
                    )}
                </>
            )}

            {onOpenMenu && (
                <Button type="button" variant="ghost" onClick={onOpenMenu}>
                    Game menu
                </Button>
            )}
        </motion.div>
    );
}
