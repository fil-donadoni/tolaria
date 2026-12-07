import type { ComponentProps } from "react";
import { AnimatePresence } from "motion/react";
import type { MulliganState } from "~/types/game";
import { useMotionAllowed } from "~/hooks/useMotionAllowed";
import MulliganPrompt from "./mulligan-prompt";

/** Whether the opening-hand scene is up: through declarations and bottoming
 *  (CR 103.5), closed for the opening-hand action window (CR 103.6), whose
 *  picks are made from the hand zone. */
function isOpeningHandSceneOpen(
    mulligan: MulliganState | undefined
): mulligan is MulliganState {
    return !!mulligan && !mulligan.openingHand;
}

/** Mounts the scene and lets it leave by dealing the hand down; with motion
 *  off it opens and closes with no transition at all. */
export default function OpeningHandScene({
    mulligan,
    gameOver,
    ...props
}: Omit<ComponentProps<typeof MulliganPrompt>, "mulligan"> & {
    mulligan: MulliganState | undefined;
    gameOver: boolean;
}) {
    const motionAllowed = useMotionAllowed();
    const scene = !gameOver && isOpeningHandSceneOpen(mulligan) && (
        <MulliganPrompt key="opening-hand" mulligan={mulligan} {...props} />
    );
    if (!motionAllowed) return scene || null;
    return <AnimatePresence>{scene}</AnimatePresence>;
}
