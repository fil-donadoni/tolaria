import type { CardInstance, PendingChoice } from "~/types/game";

type ReplacementOrderOption = NonNullable<PendingChoice["options"]>[number];

/** CR 702.52a — the graveyard card a `replacement-order` option acts from
 *  (dredge), found in the chooser's graveyard by the instance id the option
 *  carries; `undefined` for an effect of a permanent, for "Draw normally",
 *  and for a card no longer there. */
export function replacementOptionSourceCard(
    option: ReplacementOrderOption,
    graveyard: readonly CardInstance[]
): CardInstance | undefined {
    if (option.sourceZone !== "graveyard" || !option.sourceInstanceId)
        return undefined;
    return graveyard.find((c) => c.id === option.sourceInstanceId);
}
