/**
 * Slot: an ALTERNATIVE COST line (CR 118.9) — a hand pitch, a land given up,
 * or a conditional free cast.
 *
 * "You may exile a blue card from your hand rather than pay this spell's mana
 * cost." / "You may discard an Island card and another card rather than pay
 * this spell's mana cost." — a printed line of its own, on instants, sorceries
 * and permanents alike, so it is a slot and not a branch of the spell slot
 * (whose guard refuses a permanent). It is paid as the spell is CAST
 * (CR 601.2b), never on resolution, which is why it is not an effect sentence.
 *
 * ── What is read ───────────────────────────────────────────────────────────
 *
 * Exactly the two HAND legs `CostLegs.hand` can pay (CR 701.9 discard /
 * CR 701.13 exile) in the two shapes the corpus prints:
 *
 *   - "exile a <colour> card from your hand"      (Force of Will family)
 *   - "exile a <colour> card with mana value X from your hand"
 *                                                  (Shoal cycle, CR 107.3a)
 *   - "discard an Island card and another card"   (Foil)
 *
 * the first of them also behind "If it's not your turn, …" (Force of
 * Negation; the engine's `not-your-turn` condition),
 *
 * the GRAVEYARD leg `CostLegs.graveyard` pays (issue #6440):
 *
 *   - "exile the top three black cards of your graveyard"
 *                                                  (Spinning Darkness, CR 701.13)
 *
 * the PERMANENT leg `CostLegs.permanent` pays (issue #4558):
 *
 *   - "sacrifice two Mountains"                   (Fireblast, CR 701.21a)
 *   - "return two Islands you control to their owner's hand" /
 *     "return an Island you control to its owner's hand"
 *                                                  (Gush, Daze, CR 400.3)
 *
 * and CR 118.9's other phrasing, "you may cast this spell without paying its
 * mana cost", on the one condition the corpus prints it with on a two-sided
 * board (the Mercadian Masques Legate cycle, Mogg Salvage):
 *
 *   - "If an opponent controls an Island and you control a Mountain, …"
 *
 * and the REVEAL cost (CR 701.20a) on a hand-contents condition:
 *
 *   - "If you have no land cards in hand, you may reveal your hand rather
 *     than pay this spell's mana cost"             (Land Grant)
 *
 * and a MANA cost on a condition the engine keeps a per-turn tally for:
 *
 *   - "If an opponent cast three or more spells this turn, you may pay {0}
 *     rather than pay this spell's mana cost"      (Mindbreak Trap)
 *   - "If an opponent had three or more cards put into their graveyard from
 *     anywhere this turn, you may pay {0} rather than pay this spell's mana
 *     cost"                                        (Ravenous Trap)
 *
 * ── What is refused, and why ───────────────────────────────────────────────
 *
 * Everything else, fail-closed. In particular the neighbours the engine has no
 * surface for: a graveyard exile leg that is not the topmost N of a colour
 * ("exile a creature card from your graveyard" — the leg selects by position
 * and colour only), a REVEAL cost
 * over a non-type hand condition ("If you have no red cards in hand"), a
 * life-plus-pitch cost and a turn-gated permanent leg (separate printed forms, separate
 * gaps), every other free-cast condition ("If you control a commander"), a
 * mana cost on any other condition ("If an opponent searched their library
 * this turn") or on a NARROWED spell count ("a red instant or sorcery
 * spell", "three or more creature spells") or a narrowed graveyard count
 * ("creature cards", "from their library"), a variable {X} mana cost, and
 * a permanent leg whose count, noun and pronoun disagree ("two Mountain",
 * "an Island … their owner's hand") — a line we have misread.
 */

import {
    COLOR_WORDS,
    descriptorRule,
    permanentFilterFromDescriptor,
} from "../shared/targetFilter";
import { singularControlledFilter } from "../shared/condition";
import { CARD_TYPE_ADJECTIVES } from "../shared/cost";
import { readNumberWord } from "../shared/quantity";
import { readManaCost } from "../../manaCost";
import {
    fail,
    ok,
    rule,
    type Rule,
    type RuleContext,
    type RuleResult,
} from "../../rule";
import type { AlternativeCostIR, SlotIR } from "../ir";

export const ALTERNATIVE_COST_SLOT = "alternative-cost";

const ALTERNATIVE_COST =
    /^You may (.+) rather than pay this spell's mana cost\.$/;

/** CR 701.13 — "exile a <colour> card from your hand", and the Shoal cycle's
 *  "exile a <colour> card with mana value X from your hand": an X in an
 *  alternative cost is the value announced for the spell (CR 107.3a). */
const EXILE_COLOURED =
    /^exile an? (\w+) card( with mana value X)? from your hand$/;

/** CR 701.13 — "exile two <colour> cards from your hand". */
const EXILE_COLOURED_MANY = /^exile ([a-z]+) (\w+) cards from your hand$/;

/** CR 701.13 / 404.2 — "exile the top three black cards of your graveyard". */
const EXILE_GRAVEYARD_TOP =
    /^exile the top ([a-z]+) (\w+) cards of your graveyard$/;

/** CR 701.9 — Foil's two-requirement discard, Island first (see the greedy-
 *  ordering constraint on `CostLegs.hand`). */
const DISCARD_ISLAND_AND_CARD = "discard an Island card and another card";

function readBody(body: string): AlternativeCostIR | null {
    if (body === DISCARD_ISLAND_AND_CARD)
        return {
            id: "pitch-discard-island-and-card",
            description: "Discard an Island card and another card",
            hand: {
                action: "discard",
                requirements: [
                    { filter: { subtype: "Island" }, count: 1 },
                    { filter: {}, count: 1 },
                ],
            },
        };
    const exile = EXILE_COLOURED.exec(body);
    if (exile !== null) {
        const colour = COLOR_WORDS.get(exile[1]!);
        if (colour === undefined) return null;
        const announcedX = exile[2] !== undefined;
        return {
            id: `pitch-exile-${exile[1]}${announcedX ? "-mana-value-x" : ""}`,
            description: `Exile ${body.slice("exile ".length)}`,
            hand: {
                action: "exile",
                requirements: [
                    {
                        filter: announcedX
                            ? { color: colour, manaValueEquals: { X: true } }
                            : { color: colour },
                        count: 1,
                    },
                ],
            },
        };
    }
    const many = EXILE_COLOURED_MANY.exec(body);
    if (many !== null) {
        const count = readNumberWord(many[1]!);
        const colour = COLOR_WORDS.get(many[2]!);
        // "cards" is plural: a count of one is a line we have misread.
        if (count === null || count < 2 || colour === undefined) return null;
        return {
            id: `pitch-exile-${many[1]}-${many[2]}`,
            description: `Exile ${body.slice("exile ".length)}`,
            hand: {
                action: "exile",
                requirements: [{ filter: { color: colour }, count }],
            },
        };
    }
    const graveyard = EXILE_GRAVEYARD_TOP.exec(body);
    if (graveyard !== null) {
        const count = readNumberWord(graveyard[1]!);
        const colour = COLOR_WORDS.get(graveyard[2]!);
        // "cards" is plural: a count of one is a line we have misread.
        if (count === null || count < 2 || colour === undefined) return null;
        return {
            id: `exile-top-${graveyard[1]}-${graveyard[2]}`,
            description: body.charAt(0).toUpperCase() + body.slice(1),
            graveyard: {
                action: "exile",
                filter: { color: colour },
                count,
                position: "top",
            },
        };
    }
    return null;
}

/** CR 118.9 — a pitch gated on the turn: "If it's not your turn, you may
 *  <hand leg> rather than pay this spell's mana cost" (the Force cycle). */
const NOT_YOUR_TURN_PITCH =
    /^If it's not your turn, you may (.+) rather than pay this spell's mana cost\.$/;

const SACRIFICE_LEG = /^sacrifice (\S+) (.+)$/;
const RETURN_LEG =
    /^return (\S+) (.+) you control to (its|their) owner's hand$/;
const FREE_CAST =
    /^If an opponent controls (.+?) and you control (.+), you may cast this spell without paying its mana cost\.$/;

/** CR 118.9 — "If <condition>, you may pay <mana> rather than pay this
 *  spell's mana cost." */
const CONDITIONAL_MANA =
    /^If (.+), you may pay ((?:\{[^}]+\})+) rather than pay this spell's mana cost\.$/;

/** CR 118.9 — "an opponent cast <N> or more spells this turn": one opponent's
 *  own cast tally (`opponent-cast-spells-this-turn`). */
const OPPONENT_CAST_SPELLS =
    /^an opponent cast ([a-z]+) or more spells this turn$/;

/** CR 118.9 — "an opponent had <N> or more cards put into their graveyard from
 *  anywhere this turn": one opponent's own arrival tally
 *  (`opponent-cards-put-into-graveyard-this-turn`). */
const OPPONENT_CARDS_PUT_INTO_GRAVEYARD =
    /^an opponent had ([a-z]+) or more cards put into their graveyard from anywhere this turn$/;

/** The "<N> or more this turn" conditions, each with the engine condition its
 *  count is a minimum of. */
const OPPONENT_TALLIES = [
    { pattern: OPPONENT_CAST_SPELLS, kind: "opponent-cast-spells-this-turn" },
    {
        pattern: OPPONENT_CARDS_PUT_INTO_GRAVEYARD,
        kind: "opponent-cards-put-into-graveyard-this-turn",
    },
] as const;

const REVEAL_HAND =
    /^If you have no (\w+) cards in hand, you may reveal your hand rather than pay this spell's mana cost\.$/;

/**
 * CR 118.9 / 701.20a — "If you have no <type> cards in hand, you may reveal
 * your hand rather than pay this spell's mana cost" (Land Grant): the cost
 * is the reveal alone, gated on the hand holding no card of the named card
 * type. A word that is not a card type ("If you have no red cards") is
 * refused — a colour or subtype condition is a different printed form.
 */
function readRevealHand(
    match: RegExpExecArray,
    span: string
): RuleResult<AlternativeCostIR> {
    const type = CARD_TYPE_ADJECTIVES.get(match[1]!);
    if (type === undefined)
        return fail(`"${match[1]}" is not a card type (CR 205.2a)`, span);
    return ok({
        id: `reveal-hand-no-${match[1]}-cards`,
        description: "Reveal your hand",
        condition: { kind: "no-hand-cards", filter: { type } },
        revealHand: true,
    });
}

/** The per-turn opponent count `text` names, its number word read (`min` null
 *  when the word is no number); null when `text` is another condition. */
function readOpponentTally(text: string) {
    for (const { pattern, kind } of OPPONENT_TALLIES) {
        const word = pattern.exec(text)?.[1];
        if (word !== undefined)
            return { kind, word, min: readNumberWord(word) };
    }
    return null;
}

/**
 * CR 118.9 — a mana cost paid instead of the printed one, on a cast condition
 * read here. The conditions read are the per-turn counts of one opponent
 * (`OPPONENT_TALLIES`); every other condition is refused. The id and the
 * description name the printed mana ("pay-0" / "Pay {0}").
 */
function readConditionalMana(
    match: RegExpExecArray,
    span: string
): RuleResult<AlternativeCostIR> {
    const condition = readOpponentTally(match[1]!);
    if (condition === null)
        return fail(
            `"${match[1]}" is not a cast condition this grammar reads (CR 118.9)`,
            span
        );
    if (condition.min === null)
        return fail(`"${condition.word}" is not a count`, span);
    const printed = match[2]!;
    const read = readManaCost(printed);
    if (!read.ok) return fail(read.reason, read.fragment);
    if (read.cost.X === "X" || read.cost.xFactor !== undefined)
        return fail(
            "a variable {X} alternative cost has no announced X",
            printed
        );
    return ok({
        id: `pay-${printed.replace(/[{}]/g, "").toLowerCase()}`,
        description: `Pay ${printed}`,
        mana: read.cost,
        condition: { kind: condition.kind, min: condition.min },
    });
}

/**
 * CR 701.21a / 400.3 — the permanent leg: "sacrifice two Mountains", "return
 * an Island you control to its owner's hand". The count word and the noun
 * must agree ("two Mountains", "an Island"), as must the pronoun ("its" for
 * one, "their" for several). The id names the action and the printed object
 * ("sacrifice-two-mountains", "return-an-island"); the description is the
 * clause as the caster reads it on the cast option.
 */
function readPermanentLeg(
    body: string,
    span: string,
    ctx: RuleContext
): RuleResult<AlternativeCostIR> {
    const sacrifice = SACRIFICE_LEG.exec(body);
    const returned = sacrifice === null ? RETURN_LEG.exec(body) : null;
    const match = sacrifice ?? returned;
    if (match === null)
        return fail(
            `"${body}" is not an alternative cost this grammar reads (CR 118.9)`,
            span
        );
    const count = readNumberWord(match[1]!);
    if (count === null) return fail(`"${match[1]}" is not a count`, span);
    if (returned !== null && (returned[3] === "its") !== (count === 1))
        return fail(
            `"${returned[3]} owner's hand" disagrees with the count`,
            span
        );
    const descriptor = descriptorRule.run(match[2]!, ctx);
    if (!descriptor.ok) return descriptor;
    if ((descriptor.value.plural === true) !== count > 1)
        return fail("the count and the noun disagree in number", span);
    // CR 701.21a — only a permanent the caster controls is sacrificed, and the
    // return leg already said "you control": a second controller clause is
    // refused by the converter.
    const filter = permanentFilterFromDescriptor(descriptor.value);
    if (!filter.ok) return filter;
    const action = sacrifice !== null ? "sacrifice" : "return";
    return ok({
        id: `${action}-${match[1]}-${match[2]}`
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-"),
        description: body.charAt(0).toUpperCase() + body.slice(1),
        permanent: { action, filter: filter.value, count },
    });
}

/**
 * CR 118.9 — "You may cast [this object] without paying its mana cost" on a
 * two-sided board condition, each side the same singular controls clause an
 * intervening "if" reads.
 */
function readFreeCast(
    match: RegExpExecArray,
    span: string,
    ctx: RuleContext
): RuleResult<AlternativeCostIR> {
    const theirs = singularControlledFilter(match[1]!, span, ctx);
    if (!theirs.ok) return theirs;
    const mine = singularControlledFilter(match[2]!, span, ctx);
    if (!mine.ok) return mine;
    return ok({
        id: "cast-without-paying",
        description: "Cast without paying its mana cost",
        condition: {
            kind: "all",
            of: [
                { kind: "opponent-control", filter: theirs.value },
                { kind: "control", filter: mine.value },
            ],
        },
    });
}

export const alternativeCostSlot: Rule<SlotIR> = rule<SlotIR>(
    ALTERNATIVE_COST_SLOT,
    (span, ctx) => {
        const reveal = REVEAL_HAND.exec(span);
        if (reveal !== null) {
            const cost = readRevealHand(reveal, span);
            return cost.ok
                ? ok({ kind: "alternative-cost" as const, cost: cost.value })
                : cost;
        }
        const conditionalMana = CONDITIONAL_MANA.exec(span);
        if (conditionalMana !== null) {
            const cost = readConditionalMana(conditionalMana, span);
            return cost.ok
                ? ok({ kind: "alternative-cost" as const, cost: cost.value })
                : cost;
        }
        const notYourTurn = NOT_YOUR_TURN_PITCH.exec(span);
        if (notYourTurn !== null) {
            // Only a hand pitch is read behind the gate: a permanent leg or a
            // life-plus-pitch on a turn condition is a different printed form.
            const pitch = readBody(notYourTurn[1]!);
            // A turn-gated pitch of mana value X is a form no card prints.
            if (
                pitch === null ||
                pitch.hand === undefined ||
                pitch.hand.requirements.some(
                    (r) => r.filter.manaValueEquals !== undefined
                )
            )
                return fail(
                    `"${notYourTurn[1]}" is not a hand pitch this grammar reads behind "If it's not your turn" (CR 118.9)`,
                    span
                );
            return ok({
                kind: "alternative-cost" as const,
                cost: { ...pitch, condition: { kind: "not-your-turn" } },
            });
        }
        const free = FREE_CAST.exec(span);
        if (free !== null) {
            const cost = readFreeCast(free, span, ctx);
            return cost.ok
                ? ok({ kind: "alternative-cost" as const, cost: cost.value })
                : cost;
        }
        const match = ALTERNATIVE_COST.exec(span);
        if (match === null)
            return fail(`does not match ${ALTERNATIVE_COST_SLOT}`, span);
        const pitch = readBody(match[1]!);
        if (pitch !== null)
            return ok({ kind: "alternative-cost" as const, cost: pitch });
        const leg = readPermanentLeg(match[1]!, span, ctx);
        return leg.ok
            ? ok({ kind: "alternative-cost" as const, cost: leg.value })
            : leg;
    }
);
