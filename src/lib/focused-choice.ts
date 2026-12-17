import type { PendingChoice, PendingTarget } from "~/types/game";
import { isGraveyardTargetForViewer } from "~/lib/graveyard-targets";

type ChoiceShape = Pick<
    PendingChoice,
    | "kind"
    | "playerId"
    | "putOnTop"
    | "destination"
    | "randomizeRest"
    | "zone"
    | "zoneOwnerId"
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

/** A choice answered by ARRANGING cards inside the container (scry, ordering,
 *  putting cards back): the answer lives in the picker, never in the choice
 *  buffer. */
export function isOrderingChoice(choice: ChoiceShape): boolean {
    switch (choice.kind) {
        case "order-top":
        case "reorder-library":
        case "graveyard-order":
        case "divide-piles":
        case "pick-pile":
            return true;
        case "look-distribute":
            return !isLookDistributeGrid(choice);
        case "choose-hand-card":
            return !!choice.putOnTop;
        default:
            return false;
    }
}

/** A choice answered by PICKING cards from a grid or fan of a zone the board
 *  does not show you (a search, a look, a reveal, another player's hand) or
 *  from a pile it shows too small to read (graveyard, exile): the picks go
 *  to the choice buffer and the container's footer submits them. */
export function isPilePickChoice(choice: ChoiceShape): boolean {
    switch (choice.kind) {
        case "search-library":
        case "draw-look-keep":
        case "choose-library-card":
        case "choose-outside-game-card":
        case "choose-graveyard-card":
        case "choose-exile-card":
        case "meld-arrange":
        case "reveal-hand":
            return true;
        case "look-distribute":
            return isLookDistributeGrid(choice);
        // The yes/no pay choice, only on the leg that returns cards from the
        // graveyard (CR 118.12a); every other leg is answered on the board.
        case "may-pay":
            return choice.zone === "graveyard";
        // The chooser picks from ANOTHER player's revealed hand (Thoughtseize,
        // Mind Warp); an own-hand pick is made on the board.
        case "choose-hand-card":
        case "discard-hand":
            return (
                choice.zone === "hand" &&
                !!choice.zoneOwnerId &&
                choice.zoneOwnerId !== choice.playerId
            );
        default:
            return false;
    }
}

/** Whether `choice` is asked in the Focused Choice container (PRD issue
 *  #11621 § B, issues #11648 and #11650). Such a choice is answered entirely
 *  inside the container, so nothing on the board is ever part of the answer.
 *  A choice migrated to the container joins one of the two lists above in
 *  the same change; one answered by clicking the board (a battlefield or
 *  in-hand pick) never does. */
export function isFocusedChoice(choice: ChoiceShape): boolean {
    return isOrderingChoice(choice) || isPilePickChoice(choice);
}

/** Whether `viewerId`'s board is LOOK-ONLY: they owe a Focused Choice — a
 *  pending choice asked in the container, or a target picked out of a
 *  graveyard — open or collapsed. Previews work; no click, gesture or hotkey
 *  acts on the game until it is answered. */
export function isBoardLookOnly(
    view: {
        pendingChoices?: readonly ChoiceShape[];
        pendingTarget?: PendingTarget;
    },
    viewerId: string
): boolean {
    const head = view.pendingChoices?.[0];
    return (
        (!!head && head.playerId === viewerId && isFocusedChoice(head)) ||
        isGraveyardTargetForViewer(view.pendingTarget, viewerId)
    );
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
