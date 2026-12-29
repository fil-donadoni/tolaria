/**
 * Line GROUPING — the step that decides what "a line" is before the router
 * decides what it means.
 *
 * Everything downstream of `normalize.ts` treats a line as one self-contained
 * ability (CR 113.3a–d), and for almost every card that is exactly what a
 * printed line is. Modal text is the exception the CR itself creates: CR 700.2
 * writes a modal instruction as an introductory clause followed by a BULLETED
 * LIST, and Scryfall newline-separates the bullets — so a modal spell arrives
 * as `["Choose one —", "• Destroy target artifact.", "• Destroy target
 * enchantment."]`, three "lines" that are one ability.
 *
 * Routed as printed, none of the three can ever compile: the head has no verb,
 * and a bullet's meaning ("this is ONE of the things the spell may do") is
 * carried entirely by the line above it. A grammar that read the bullets as
 * three independent abilities would be strictly worse than refusing them — it
 * would compile a "choose one" spell into a spell that does everything.
 *
 * ── The rule is structural, not semantic ───────────────────────────────────
 *
 * A bullet attaches to the line before it. That is a fact about how Oracle
 * text PRINTS a list, and it holds whether or not this grammar understands the
 * head — so the grouping never has to guess, and a modal head the grammar
 * cannot read fails as ONE unconsumed group naming the whole ability rather
 * than as three fragments that each look like a separate gap in the backlog.
 *
 * A leading bullet with nothing in front of it FAILS rather than being dropped
 * or promoted to a line of its own: it means the text is shaped in a way this
 * module does not model, and inventing a head for it is the one thing a
 * fail-closed compiler may not do.
 */

import { withoutAbilityWord } from "./shared/effectClause";

/** The character Scryfall opens a CR 700.2 mode line with. */
export const BULLET = "•";

/**
 * CR 700.2i / 107.18 — a pawprint mode line: one or more {P} symbols, then an
 * em dash, where a bulleted list prints its bullet. Structurally a mode line
 * exactly as a bullet is, so it attaches to the line before it by the same
 * rule; what the symbols WEIGH is the slot grammar's to read.
 */
export const PAWPRINT_MODE_LINE = /^((?:\{P\})+) — /;

/**
 * CR 702.172b — a spree mode line: a plus sign, the mode's additional cost
 * (CR 700.2h), then an em dash. Told apart from a loyalty ability's "+1: " by
 * the space and the braced cost.
 */
export const SPREE_MODE_LINE = /^\+ ((?:\{[^{}]+\})+) — /;

/** Whether `line` opens as a CR 700.2 mode line (a bullet, a pawprint or a
 *  spree plus sign). */
function isModeLine(line: string): boolean {
    return (
        line.startsWith(`${BULLET} `) ||
        PAWPRINT_MODE_LINE.test(line) ||
        SPREE_MODE_LINE.test(line)
    );
}

/**
 * How a grouped line rejoins its parts.
 *
 * `normalize.ts` has already collapsed every run of whitespace inside a line
 * and split on newlines, so no `"\n"` survives into a normalised line — which
 * makes it available here as a separator that cannot collide with the text
 * being separated. The slot grammar splits on it to recover the parts.
 */
export const GROUP_SEPARATOR = "\n";

export type GroupResult =
    | { readonly ok: true; readonly lines: readonly string[] }
    | {
          readonly ok: false;
          readonly reason: string;
          readonly fragment: string;
      };

const MANA_REPLACEMENT_LINE = /^Add (?:\{[WUBRGC]\})+ instead if /;
/** CR 608.2c — "If <condition>, <instruction> instead", the instruction's
 *  "instead" printed at either end. "Would" is a replacement effect's (CR
 *  614.1a), an ability of its own. */
const CONDITIONAL_REPLACEMENT_LINE =
    /^If (?!.* would )[^,]+, (?:instead .+|.+ instead)\.$/;

/**
 * Attach every bullet line to the line it follows (CR 700.2), and every
 * conditional replacement printed on a line of its own to the sentence it
 * replaces.
 *
 * `spellText`: the lines are an instant's or a sorcery's, whose text is one
 * spell ability across its lines (CR 113.3a). On a permanent each line is an
 * ability of its own, and such a line replaces nothing above it.
 */
export function groupLines(
    lines: readonly string[],
    spellText: boolean
): GroupResult {
    const grouped: string[] = [];
    for (const line of lines) {
        // The separator is available BECAUSE `normalize.ts` splits on newlines
        // and then collapses every whitespace run inside a line, so no line it
        // emits can contain one. That is an invariant of another module, and a
        // silent one: if it ever stopped holding, `slots/spell.ts` would split
        // a line at a boundary that is not a mode boundary and read the halves
        // as modes. Asserting it here costs one comparison and makes the
        // coupling fail closed instead of corrupting.
        if (line.includes(GROUP_SEPARATOR))
            return {
                ok: false,
                reason: "a normalised line contains the group separator",
                fragment: line,
            };
        if (!isModeLine(line)) {
            // CR 608.2c — a conditional replacement of mana ("Threshold — Add
            // {B}{B}{B}{B}{B} instead if there are seven or more cards in your
            // graveyard.") is printed as a line of its own but is a SENTENCE of
            // the effect above it: it replaces that "Add {B}{B}{B}". Rejoined
            // with the space the sentence splitter reads as a boundary.
            const headless = withoutAbilityWord(line);
            if (
                grouped.length > 0 &&
                !grouped[grouped.length - 1]!.includes(GROUP_SEPARATOR) &&
                (MANA_REPLACEMENT_LINE.test(headless) ||
                    (spellText && CONDITIONAL_REPLACEMENT_LINE.test(headless)))
            ) {
                grouped[grouped.length - 1] += ` ${line}`;
                continue;
            }
            grouped.push(line);
            continue;
        }
        const head = grouped[grouped.length - 1];
        if (head === undefined)
            return {
                ok: false,
                reason: "a bulleted mode line opens the text with no clause to attach to (CR 700.2)",
                fragment: line,
            };
        grouped[grouped.length - 1] = head + GROUP_SEPARATOR + line;
    }
    return { ok: true, lines: grouped };
}
