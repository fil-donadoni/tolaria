/**
 * Shared sub-grammar: the source named in the possessive — "Kitsa's power",
 * "this creature's power". Its own file because both an effect clause and a
 * characteristic-setting static read it.
 */

import { shortNameOf } from "../../normalize";
import type { ParseContext } from "../../types";
import { isSelfPhrase } from "./cost";

/**
 * The permanent itself, by its printed name or the shortened name a legend's
 * own text uses for it (CR 201.5, 201.5c). The possessive keeps either out of
 * `normalize`'s substitution, so the name is compared here.
 */
export function isOwnName(subject: string, ctx: unknown): boolean {
    // "This token's power …" opens its sentence with a capital.
    if (isSelfPhrase(subject.replace(/^This /, "this "))) return true;
    const card = (ctx as Partial<ParseContext> | undefined)?.card;
    if (card === undefined) return false;
    return (
        subject === card.name ||
        subject === shortNameOf(card.name, card.typeLine)
    );
}
