// The light, hover and press responses of a hand-rolled tile or control
// (PRD #11670, issue #11693). Shared `Button`s answer through `.btn-base`
// (`src/index.css`); a surface that is its own `<button>` reads these.
// Transforms and shadows only, so nothing around the element moves.

/** Token-driven, so reduced motion (OS or Settings) lands each state at once. */
export const RESPONSE_MOTION =
    "transition duration-(--motion-fast) ease-(--motion-ease-standard)";

/** Sinks 1px under the pointer, like every `Button`. */
export const PRESS_RESPONSE = "not-disabled:active:translate-y-px";

/** A clickable tile: rests on the surface, lifts under the pointer, sinks on
 *  press. */
export const TILE_RESPONSE = `${RESPONSE_MOTION} shadow-resting not-disabled:hover:-translate-y-0.5 not-disabled:hover:shadow-raised ${PRESS_RESPONSE}`;
