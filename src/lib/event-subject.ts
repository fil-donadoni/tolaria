import { tryGetDefinition } from "@convex/cards";

/** The name a prompt or a stack row gives the permanent a trigger's event
 *  named. Both read it from the id the server decided is public (CR 708.2), so
 *  they cannot disagree; a face-down permanent has no id and so no name. */
export function eventSubjectName(
    cardId: string | undefined
): string | undefined {
    return cardId === undefined ? undefined : tryGetDefinition(cardId)?.name;
}
