// A resolving object keeps the cards its `choice` Ops picked by instance id
// (`StackItem.collectedChoices`). While another player still chooses, a pick
// from a hand or a library is unknown to them (CR 101.4a), and an instance id
// is minted in decklist order (`gre/setup.ts`), so the id alone tells a card
// apart. The wire projection rewrites such an id here.
//
// Ids are plain numerals, like the powers and counts stored beside them, so a
// value is never classified by its look: only the answers a `choice` Op of the
// object's own script declares are read. An imperative body, a granted ability,
// a chosen mode's script and an Op that asks under a fixed id of its own
// declare none, and their answers pass through.

import type { EffectOp } from "../cards/types";
import { childOpArrays } from "./ai/effectOpChildren";
import { unscopedBindingName } from "./effects/interpreter";
import { effectScriptOfStackItem } from "./stackItemScript";
import type { StackItem } from "./state";

/** What a viewer reads in place of the id of a card they may not see. No
 *  instance carries it, so a reader finds no such card. */
export const HIDDEN_PICK = "#hidden-pick";

/** Adds every name a `choice` Op of `script` stores its answer under. */
function collectPickNames(
    script: readonly EffectOp[],
    names: Set<string>
): void {
    for (let i = 0; i < script.length; i++) {
        const op = script[i];
        if (op.op === "choice") {
            names.add(op.bind);
            if (op.id !== undefined) names.add(op.id);
        }
        const childList = childOpArrays(op);
        for (let j = 0; j < childList.length; j++) {
            collectPickNames(childList[j], names);
        }
    }
}

/** `choices`, the answers of `item`, as a viewer may read them: each picked id
 *  in `withheld` becomes {@link HIDDEN_PICK}, the number of picks stays.
 *  Returns the input itself when nothing is hidden. */
export function redactHiddenPicks(
    item: Pick<StackItem, "card" | "abilityId" | "triggeredAbilityId">,
    choices: Record<string, string[]>,
    withheld: ReadonlySet<string>
): Record<string, string[]> {
    const script = effectScriptOfStackItem(item);
    if (!script || withheld.size === 0) return choices;
    const names = new Set<string>();
    collectPickNames(script, names);
    let out = choices;
    const keys = Object.keys(choices);
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        // `${step}:${choiceId}`, the id possibly scoped to an iteration.
        const name = unscopedBindingName(key.slice(key.indexOf(":") + 1));
        if (!names.has(name)) continue;
        if (!choices[key].some((id) => withheld.has(id))) continue;
        out = {
            ...out,
            [key]: choices[key].map((id) =>
                withheld.has(id) ? HIDDEN_PICK : id
            ),
        };
    }
    return out;
}
