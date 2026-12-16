import type { PendingChoice } from "~/types/game";

type ChoiceShape = Pick<
    PendingChoice,
    "kind" | "playerId" | "putOnTop" | "destination" | "randomizeRest"
>;

/** A `look-distribute` whose rest needs no ORDERING (it goes to the graveyard
 *  or to exile, or the server randomizes it) is a plain pick over a grid, not
 *  the two-zone arrangement. */
export function isLookDistributeGrid(
    choice: Pick<ChoiceShape, "kind" | "destination" | "randomizeRest">
): boolean {
    return (
        choice.kind === "look-distribute" &&
        (choice.destination === "graveyard" ||
            choice.destination === "exile" ||
            choice.randomizeRest === true)
    );
}

/** Whether `choice` is asked in the Focused Choice container (PRD issue
 *  #11621 § B, issue #11648). Such a choice is answered entirely inside the
 *  container, so nothing on the board is ever part of the answer. A choice
 *  migrated to the container joins this list in the same change; one answered
 *  by clicking the board (a battlefield or in-hand pick) never does. */
export function isFocusedChoice(
    choice: Omit<ChoiceShape, "playerId">
): boolean {
    switch (choice.kind) {
        case "order-top":
        case "reorder-library":
        case "graveyard-order":
            return true;
        case "look-distribute":
            return !isLookDistributeGrid(choice);
        case "choose-hand-card":
            return !!choice.putOnTop;
        default:
            return false;
    }
}

/** Whether `viewerId`'s board is LOOK-ONLY: they owe a Focused Choice, open or
 *  collapsed. Previews work; no click, gesture or hotkey acts on the game
 *  until the choice is answered. */
export function isBoardLookOnly(
    choices: readonly ChoiceShape[] | undefined,
    viewerId: string
): boolean {
    const head = choices?.[0];
    return !!head && head.playerId === viewerId && isFocusedChoice(head);
}

/** The container's title and subtitle out of an engine prompt. A prompt that
 *  opens by naming its action ("Scry — drag cards to …") is split there;
 *  any other prompt is the subtitle under `fallbackTitle`. */
export function focusedChoiceHeading(
    prompt: string,
    fallbackTitle: string
): { title: string; subtitle: string } {
    const named = /^([^—.]{1,32}) — (.+)$/s.exec(prompt);
    if (!named) return { title: fallbackTitle, subtitle: prompt };
    const rest = named[2];
    return { title: named[1], subtitle: rest[0].toUpperCase() + rest.slice(1) };
}
