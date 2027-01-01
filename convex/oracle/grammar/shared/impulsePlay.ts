/**
 * Shared sub-grammar: IMPULSE PLAY — "You may play that card this turn" /
 * "Until the end of your next turn, you may play that card" / "Until the end
 * of your next turn, you may play those cards" / "… you may play them"
 * (CR 601.2 + CR 305.1).
 *
 * The sentence after an exile that turns the just-exiled card(s) into cards
 * their controller may play from exile for a window. It points at the exile
 * before it ("that card", "those cards"), so alone it names nothing:
 * `assembleSentences` folds it onto a frame chain whose one library-top exile
 * moves exactly the number of cards the referent names — one for "that card",
 * more than one (or an unprinted X) for "those cards" — and refuses it
 * anywhere else. "Choose one of them." between the two narrows an exile of
 * several to the one card "that card" names. The plural is read in the leading
 * "until the end of your next turn" and "until your next end step" forms and
 * in the trailing "until your next end step" and "this turn" ones, those a
 * fixture pins; the
 * other trailing and this-turn neighbours stay unread until a card earns them.
 */

import { fail, ok, type RuleResult } from "../../rule";

/** The windows the `grantCastFromExile` Op can express. */
export type ImpulseWindowIR =
    | "this-turn"
    | "until-end-of-your-next-turn"
    | "until-next-end-step";

/** How many exiled cards the sentence names: "that card" / "it" name one,
 *  "those cards" / "them" name every card the exile moved (CR 608.2c).
 *  "exiled-card" is "the exiled card": the one card a split of a library
 *  window exiled, read only after that split. */
export type ImpulseReferentIR = "one" | "several" | "exiled-card";

export interface ImpulsePlayIR {
    readonly window: ImpulseWindowIR;
    readonly referent: ImpulseReferentIR;
}

/**
 * CR 608.2d — "Choose one of them.": the pick among the cards the exile before
 * it moved, made as the effect is applied. Alone it names nothing;
 * `assembleSentences` folds it onto that exile.
 */
export const CHOOSE_ONE_OF_THEM = "Choose one of them";

const WINDOWS: ReadonlyMap<string, ImpulseWindowIR> = new Map([
    ["this turn", "this-turn"],
    ["until end of turn", "this-turn"],
    ["until the end of your next turn", "until-end-of-your-next-turn"],
]);

/** "You may play that card <window>" — the window trails the clause. */
const TRAILING = /^You may play (?:that card|it) (.+)$/;
/** "You may play the exiled card <window>" — the card a window split exiled. */
const TRAILING_EXILED = /^You may play the exiled card (.+)$/;
/** "<Window>, you may play that card" — the window leads the clause. */
const LEADING = /^(Until .+?|This turn), you may play (?:that card|it)$/;
/** "Until the end of your next turn, you may play those cards" / "… play
 *  them" — the plural referent, in the windows read with it, each paired with
 *  the referents and the word order the corpus prints in it. */
const PLURAL: ReadonlyArray<readonly [RegExp, ImpulseWindowIR]> = [
    [
        /^Until the end of your next turn, you may play (?:those cards|them)$/,
        "until-end-of-your-next-turn",
    ],
    // CR 513.1 — "your next end step" is the grantee's own end step: the one
    // still ahead this turn, or the one of their next turn.
    [
        /^(?:Until your next end step, you may play those cards|You may play those cards until your next end step)$/,
        "until-next-end-step",
    ],
    // CR 608.2c — "those cards" are every card the exile before it moved,
    // playable until the turn ends.
    [/^You may play those cards this turn$/, "this-turn"],
];

/** CR 305.1 — "play" (not "cast"): a land among the exiled cards is playable too. */
export function readImpulsePlaySentence(
    span: string
): RuleResult<ImpulsePlayIR> | null {
    const plural = PLURAL.find(([form]) => form.test(span));
    if (plural !== undefined)
        return ok({ window: plural[1], referent: "several" });
    const exiled = span.match(TRAILING_EXILED);
    if (exiled !== null) {
        const window = WINDOWS.get(exiled[1]!.toLowerCase());
        if (window === undefined)
            return fail(`"${exiled[1]}" is not an impulse-play window`, span);
        return ok({ window, referent: "exiled-card" });
    }
    const trailing = span.match(TRAILING);
    const leading = trailing === null ? span.match(LEADING) : null;
    if (trailing === null && leading === null) return null;
    const phrase = (trailing?.[1] ?? leading![1]!).toLowerCase();
    const window = WINDOWS.get(phrase);
    if (window === undefined)
        return fail(`"${phrase}" is not an impulse-play window`, span);
    return ok({ window, referent: "one" });
}
