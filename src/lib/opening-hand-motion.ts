/** Motion of the opening-hand scene (issue #11682). The scene only animates
 *  inside an `AnimatePresence` the caller mounts when motion is allowed, so
 *  nothing here reads the preference. */

/** Seconds; mirrors `--motion-slow` / `--motion-base` (`src/index.css`). */
const DEAL_DURATION_S = 0.32;
const DEAL_STAGGER_S = 0.03;
export const SCENE_FADE_S = 0.2;

/** How far below its place a card travels to reach the hand zone. */
const DEAL_DROP = "40vh";

/** One card of the scene: at rest while the scene is up, dealt down into the
 *  hand zone (smaller, fading) as it leaves. */
export function openingHandCardMotion(index: number, leaving: boolean) {
    return {
        initial: false,
        animate: leaving
            ? { y: DEAL_DROP, scale: 0.5, opacity: 0 }
            : { y: 0, scale: 1, opacity: 1 },
        transition: {
            duration: DEAL_DURATION_S,
            delay: leaving ? index * DEAL_STAGGER_S : 0,
            ease: "easeIn" as const,
        },
    };
}

/** The whole dealing, last card included — how long the scene must stay. */
export const SCENE_EXIT_S = DEAL_DURATION_S + 7 * DEAL_STAGGER_S;
