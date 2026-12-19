// Paradigm (CR 702.192).
//
// CR 702.192a — "Paradigm represents two spell abilities, one of which creates
//               a delayed triggered ability. Paradigm means 'If this is the
//               first time a spell you control with this spell's name has
//               resolved this game, at the beginning of each of your precombat
//               main phases for the rest of the game, create a copy of this
//               object in exile. You may cast the copy without paying its mana
//               cost' and 'Exile this spell.'"
//
// Both abilities are the spell's last instructions, so they run at the end of
// `finalizeSpellResolution`: a spell that never resolves (countered, or every
// target illegal, CR 608.2b) does neither.
//
// "The first time … has resolved this game" is read off the delayed triggers
// themselves: the first resolution creates one for the rest of the game, and
// nothing removes it, so a paradigm trigger of that name under that controller
// exists exactly when such a spell already resolved for them.
//
// The trigger is an ordinary inline-body delayed trigger on the repeating
// `each-own-precombat-main` timing. Its body is `castDuringResolution` (CR
// 707.12: the copy is cast while the trigger resolves, so timing is ignored and
// a sorcery copy is fine), reading the copy through a payload binding the
// resolution fills first (`createParadigmCopy`): the copy is created as the
// trigger resolves, never while it waits on the stack, where CR 704.5e would
// make it cease to exist. The copy is made from the card's definition — the
// copiable values of the spell (CR 707.2) — so it does not depend on the
// exiled card still being in exile. Declined or uncastable, the copy ceases to
// exist (CR 704.5e, `checkCardCopySBA`). Cast, it is a spell copy with paradigm
// (`onCardCopyCast`); it resolves as the second resolution of its name, so it
// schedules nothing, and "Exile this spell" on a copy is the copy ceasing to
// exist (CR 707.10a).

import { tryGetDefinition } from "../cards";
import type { EffectOp } from "../cards/types";
import { createCardCopyInExile } from "./castCopy";
import type {
    CardInstanceState,
    GameState,
    StackItem,
} from "./state/declarations";

export const PARADIGM_KEYWORD = "paradigm";

/** The payload binding the trigger's body casts (stored without the `$` sigil,
 *  which `runDelayedTriggerBody` restores). */
const PARADIGM_COPY_BINDING = "paradigmCopy";

/** CR 702.192a's delayed triggered ability, for the stack tile. */
export const PARADIGM_TRIGGER_TEXT =
    "At the beginning of your precombat main phase, create a copy of this spell in exile. You may cast the copy without paying its mana cost.";

/** CR 702.192a / 707.12 — "You may cast the copy without paying its mana
 *  cost": the copy `createParadigmCopy` put in exile. */
const PARADIGM_CAST_COPY: EffectOp = {
    op: "castDuringResolution",
    player: "controller",
    card: { ref: `$${PARADIGM_COPY_BINDING}` },
    source: "exile",
    free: true,
};

/** CR 702.192a — whether `object` has paradigm. Read off the object, as epic
 *  is: a copy of a paradigm spell has it too (CR 707.10). */
export function hasParadigm(object: { staticAbilities?: string[] }): boolean {
    return object.staticAbilities?.includes(PARADIGM_KEYWORD) ?? false;
}

function nameOf(cardId: string): string | undefined {
    return tryGetDefinition(cardId)?.name;
}

/** CR 702.192a — whether a spell named `name` that `controllerId` controlled
 *  has already resolved this game: its paradigm trigger exists. */
function paradigmNameResolvedBefore(
    state: GameState,
    controllerId: string,
    name: string
): boolean {
    const triggers = state.delayedTriggers ?? [];
    for (let i = 0; i < triggers.length; i++) {
        const t = triggers[i];
        if (t.triggerId !== PARADIGM_KEYWORD) continue;
        if (t.controller !== controllerId) continue;
        if (nameOf(t.sourceCardId) === name) return true;
    }
    return false;
}

/** CR 702.192a — the paradigm abilities of `spell`, which has just resolved.
 *  Creates the delayed trigger on the first resolution of the name under its
 *  controller (CR 603.7d: the trigger's controller is the spell's controller
 *  as it resolved). Returns whether the spell has paradigm, so the caller
 *  exiles it ("Exile this spell"). */
export function applyParadigmAbilities(
    state: GameState,
    spell: StackItem
): boolean {
    if (!hasParadigm(spell)) return false;
    const cardId = (spell.card as { id?: string }).id ?? "";
    const name = nameOf(cardId);
    const controller = spell.controllerId;
    if (
        name !== undefined &&
        !paradigmNameResolvedBefore(state, controller, name)
    ) {
        state.nextDelayedSeq = (state.nextDelayedSeq ?? 0) + 1;
        state.delayedTriggers = (state.delayedTriggers ?? []).concat([
            {
                id: `delayed-${state.nextDelayedSeq}`,
                sourceCardId: cardId,
                triggerId: PARADIGM_KEYWORD,
                controller,
                timing: "each-own-precombat-main",
                targetPlayerId: controller,
                payload: {},
                effects: [PARADIGM_CAST_COPY],
                oracleText: PARADIGM_TRIGGER_TEXT,
            },
        ]);
    }
    return true;
}

/** CR 702.192a — "create a copy of this object in exile", the first half of
 *  the trigger's resolution, ahead of its body. The copy is owned by the
 *  trigger's controller (CR 112.2a) and bound for the body; a resume of a
 *  suspended body finds the binding already filled and creates nothing. */
export function createParadigmCopy(state: GameState, item: StackItem): void {
    if (item.delayedTriggerId !== PARADIGM_KEYWORD) return;
    if (item.delayedPayload?.[PARADIGM_COPY_BINDING] !== undefined) return;
    const def = tryGetDefinition((item.card as { id?: string }).id ?? "");
    if (!def) return;
    const copiable: CardInstanceState = {
        id: "",
        card: { id: def.id },
        types: def.types.slice(),
        subtypes: (def.subtypes ?? []).slice(),
        staticAbilities: (def.staticAbilities ?? []).slice(),
        controllerId: item.controllerId,
        ownerId: item.controllerId,
        zone: "exile",
        isTapped: false,
    };
    const copyId = createCardCopyInExile(state, copiable, item.controllerId);
    item.delayedPayload = {
        ...(item.delayedPayload ?? {}),
        [PARADIGM_COPY_BINDING]: [copyId],
    };
}
