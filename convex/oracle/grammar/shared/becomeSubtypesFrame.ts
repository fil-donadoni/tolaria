/**
 * The `becomeSubtypes` Verb Frame's reader — the rung of a level ladder:
 * "{self} becomes a Kithkin Spirit with base power and toughness 2/2.", "…
 * becomes a Ferengi Scout with base power and toughness 3/4 and gains
 * \"Whenever {self} becomes tapped, surveil 2.\"", "… becomes a Ferengi
 * Officer and gains \"You may play lands from your graveyard\" and \"You may
 * play an additional land on each of your turns.\"".
 *
 * CR 205.1a — the printed creature types are the object's new creature types
 * whole; CR 613.4b — the base P/T is set; CR 113.1a — each quoted ability is
 * granted; CR 611.2a — no duration is printed, so the change lasts.
 *
 * Fail-closed: a member with a card type, a keyword, a duration or any tail
 * the three slots above do not name is refused, attributed to this frame.
 */

import { readQuotedAbilityOf } from "./quotedAbilityReader";
import { CREATURE_SUBTYPES, isPermanentSubtype } from "./subtypes";
import type { QuotedAbilityIR } from "./staticClause";
import type { ParseContext } from "../../types";
import type { FrameIR } from "./verbFrames";

/** One ability the rung grants. */
export type BecomeGrantIR =
    /** CR 113.1a — a quoted activated or triggered ability, lowered as a
     *  template on the card exactly as if it were printed on the source. */
    | {
          readonly kind: "quoted";
          readonly text: string;
          readonly ability: QuotedAbilityIR;
      }
    /** CR 305.1 — "You may play lands from your graveyard". */
    | { readonly kind: "graveyard-land-play" }
    /** CR 305.2 — "You may play an additional land on each of your turns". */
    | { readonly kind: "additional-land-drop" };

const BECOMES =
    /^(?:\{self\}|[Tt]his creature) becomes (an?) (.+?)(?: with base power and toughness (\d+)\/(\d+))?(?: and gains (.+))?$/;

/** CR 305.1 / 305.2 — the two land-play statics, by exact spelling. */
const LAND_STATICS: ReadonlyMap<string, BecomeGrantIR> = new Map([
    [
        "You may play lands from your graveyard",
        { kind: "graveyard-land-play" as const },
    ],
    [
        "You may play an additional land on each of your turns",
        { kind: "additional-land-drop" as const },
    ],
]);

/**
 * A word of the new type line. CR 205.3m lists the creature types, and the
 * vendored list (ADR 0098) lags the newest sets until the next `cr:sync`, so a
 * capitalised word that NO subtype table knows is read as a creature type —
 * here only, where the frame's position (what a creature source becomes,
 * before its base P/T) leaves it no other reading. A word another table owns
 * (an artifact, land or enchantment type) is refused.
 */
function isCreatureTypeWord(word: string): boolean {
    if (CREATURE_SUBTYPES.has(word)) return true;
    return /^[A-Z][a-z]+$/.test(word) && !isPermanentSubtype(word);
}

/** The quoted abilities of "gains "<a>"[ and "<b>"]", or null. */
function quotedList(span: string): string[] | null {
    const out: string[] = [];
    let rest = span;
    for (;;) {
        const quote = rest.match(/^"([^"]+)"(.*)$/);
        if (quote === null) return null;
        out.push(quote[1]!);
        rest = quote[2]!;
        if (rest === "" || rest === ".") return out;
        if (!rest.startsWith(" and ")) return null;
        rest = rest.slice(" and ".length);
    }
}

export function readBecomeSubtypesFrame(
    member: string,
    ctx: unknown
): Extract<FrameIR, { frame: "becomeSubtypes" }> | { refused: string } {
    const m = member.match(BECOMES);
    if (m === null)
        return {
            refused: `"${member}" — only "<this creature> becomes a <creature types>[ with base power and toughness N/N][ and gains "<ability>"]" is read`,
        };
    const subtypes = m[2]!.split(" ");
    if (!subtypes.every(isCreatureTypeWord))
        return {
            refused: `"${m[2]}" is not a list of creature types (CR 205.3m)`,
        };
    if ((m[1] === "an") !== /^[AEIOU]/.test(subtypes[0]!))
        return { refused: `"${m[1]}" does not agree with "${subtypes[0]}"` };
    const grants: BecomeGrantIR[] = [];
    if (m[5] !== undefined) {
        const quoted = quotedList(m[5]);
        if (quoted === null)
            return {
                refused: `"${m[5]}" — only quoted abilities are read as what the source gains`,
            };
        for (const raw of quoted) {
            const text = raw.endsWith(".") ? raw.slice(0, -1) : raw;
            const land = LAND_STATICS.get(text);
            if (land !== undefined) {
                grants.push(land);
                continue;
            }
            const ability = readQuotedAbilityOf(
                `${text}.`,
                ctx as ParseContext
            );
            if (!ability.ok)
                return {
                    refused: `"${raw}" is not an ability the quoted-ability reader reads`,
                };
            if (ability.value.kind === "mana-ability")
                return { refused: "a granted mana ability is not read here" };
            grants.push({
                kind: "quoted",
                text: `${text}.`,
                ability: ability.value,
            });
        }
    }
    return {
        frame: "becomeSubtypes",
        subtypes,
        ...(m[3] !== undefined
            ? {
                  basePT: {
                      power: Number(m[3]),
                      toughness: Number(m[4]),
                  },
              }
            : {}),
        grants,
    };
}
