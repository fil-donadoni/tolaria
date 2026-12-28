/**
 * Shared sub-grammar: the flavor word heading a line.
 *
 * CR 207.2d — a flavor word is italic decoration at the beginning of an
 * ability, "tailored to the specific ability it appears with", with no rules
 * meaning, and the CR does not list them. So there is no census to check a
 * head against, as there is for the CR 207.2c ability words: the reader
 * recognises a flavor word by what it is NOT, and every head that does carry a
 * meaning is named below and kept.
 *
 * Read once, here, for every position a line can take — static, activated,
 * triggered, modal: the router (`router.ts`) hands the headless line to every
 * slot when no slot read the printed one, so the rest of the line must
 * compile whole under a slot of its own. A head this reader does not take
 * leaves the line exactly as printed, and its refusal as it was.
 */

import { MECHANICS_REGISTRY } from "../../../cards/mechanicsRegistry";
import { isAbilityWord } from "./effectClause";

/** How the Oracle separates a flavor word from the ability it heads. */
const FLAVOR_WORD_SEPARATOR = " — ";

/**
 * A head printed as a title: capitalised words, the small words a title keeps
 * lower-case between them, the punctuation of a name (apostrophe, hyphen),
 * and one closing "!" or "?" ("Do You Like Squirrels? —").
 * A head that reads as an instruction ("Target opponent faces a villainous
 * choice —") or holds a cost, a number, a quotation or a sentence break is not
 * a flavor word and is never dropped.
 */
const TITLE_WORD = "[A-Z][A-Za-z'’-]*";
const SMALL_WORD =
    "(?:a|an|and|as|at|by|for|from|in|into|of|on|or|the|to|with)";
const FLAVOR_WORD_HEAD = new RegExp(
    `^${TITLE_WORD}(?: (?:${SMALL_WORD}|${TITLE_WORD}))*[!?]?$`
);

/**
 * CR 715.2a — a chapter symbol's Roman numeral looks like a title and is read
 * by the chapter slot, so it is never dropped. The other heads with a meaning
 * never reach this test: CR 720.3a's "Solved" is a Mechanics Registry row
 * (`opensWithKeyword`), and CR 700.2's "Choose one —" and CR 720.3a's "To
 * solve —" fail the title shape on a lower-case word outside `SMALL_WORD`.
 */
const CHAPTER_NUMERAL_HEAD = /^[IVX]+$/;

/**
 * CR 702.1 / CR 701.1 — a keyword ability or keyword action names a rule, so a
 * head that opens with one ("Max speed —", "Exhaust —", "Escape —", "Craft
 * with …") is that keyword and keeps its meaning. Read from the Mechanics
 * Registry, the single authority on mechanic names, so a keyword the registry
 * learns is kept here without an edit.
 */
const KEYWORD_NAMES: readonly string[] = MECHANICS_REGISTRY.map((row) =>
    row.name.toLowerCase()
);

function opensWithKeyword(head: string): boolean {
    const lower = head.toLowerCase();
    return KEYWORD_NAMES.some(
        (name) => lower === name || lower.startsWith(`${name} `)
    );
}

/**
 * CR 207.2a — reminder text "summarizes a rule that applies to that card".
 * A head the card's own reminder text names ("Power-up — …" beside "(Activate
 * each power-up ability only once. …)") is the name of a rule, a keyword the
 * Mechanics Registry has not learned yet, never a flavor word: no reminder
 * text explains a word with no rules meaning.
 */
function namedByReminder(head: string, oracleText: string): boolean {
    const word = head.toLowerCase();
    for (const reminder of oracleText.matchAll(/\(([^()]*)\)/g))
        if (reminder[1]!.toLowerCase().includes(word)) return true;
    return false;
}

/**
 * CR 207.2d — the line with its leading flavor word removed, or `null` when the
 * head is not one (no separator, not a title, or a head with a meaning).
 * `oracleText` is the card's printed text, reminder text included.
 */
export function withoutFlavorWord(
    line: string,
    oracleText: string
): string | null {
    const at = line.indexOf(FLAVOR_WORD_SEPARATOR);
    if (at === -1) return null;
    const head = line.slice(0, at);
    if (!FLAVOR_WORD_HEAD.test(head)) return null;
    if (CHAPTER_NUMERAL_HEAD.test(head) || opensWithKeyword(head)) return null;
    if (namedByReminder(head, oracleText)) return null;
    // CR 207.2c — an ability word is the slots' own to read: each drops it
    // where it heads the ability, and checks the word against the condition
    // it names where the slot reads one ("Threshold —" before a graveyard
    // count), a check this retry would step around.
    if (isAbilityWord(head)) return null;
    const rest = line.slice(at + FLAVOR_WORD_SEPARATOR.length);
    return rest.length === 0 ? null : rest;
}
