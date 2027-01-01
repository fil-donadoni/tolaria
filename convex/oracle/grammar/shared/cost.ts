/**
 * Shared sub-grammar: ACTIVATION COST (CR 602.1a, CR 118.1).
 *
 * Everything before the colon of "[Cost]: [Effect.]" — a comma-separated list
 * of cost atoms, each of which must be recognised WHOLE.
 *
 * ── Why the cost half fails harder than the effect half ────────────────────
 *
 * A dropped clause in an effect makes a card do too little. A dropped clause in
 * a COST makes an illegal activation legal, which is unbounded: "{T}, Sacrifice
 * this creature: ..." read as "{T}: ..." is an infinite engine. So every atom
 * here either maps onto a declared field of `ActivatedAbility["cost"]` or the
 * whole line is refused — there is no field-less atom, and no atom is dropped
 * because the engine has nowhere to put it.
 *
 * This is also the sub-grammar the MANA ability slot shares (CR 605.1a): a mana
 * ability's cost is an activation cost like any other, and before this file
 * existed the mana slot carried a private two-atom copy that could not read
 * "Sacrifice a Goblin: Add {R}" or "{T}, Pay 1 life: Add {B} or {R}". None of
 * the atoms below moves a card to or from a library except
 * `graveyard-to-library-bottom`, whose `exileFromGraveyard` leg the mana slot's
 * stackless-path guard (`lowerActivated.ts`) has no payment site for and
 * refuses, so CR 605.1a's fourth criterion still holds for everything the
 * mana slot accepts.
 */

import type {
    ActivatedAbility,
    CardType,
    Color,
    EffectCardFilter,
    ManaCost,
    PermanentFilter,
} from "../../../cards/types";
import { waterbendCost } from "../../../cards/abilities/waterbend";
import { DISCARD_HAND_COUNT } from "../../../gre/constants";
import { readManaCost } from "../../manaCost";
import {
    fail,
    listOf,
    ok,
    rule,
    type Rule,
    type RuleContext,
    type RuleResult,
    subGrammar,
} from "../../rule";
import type { ParsedTypeLine, ParseContext } from "../../types";
import { readNumberWord } from "./quantity";
import {
    COLOR_WORDS,
    descriptorRule,
    isSelfPhrase,
    permanentFilterFromDescriptor,
} from "./targetFilter";

export const ACTIVATION_COST = "activation cost";

export type CostAtomIR =
    /** CR 701.61a — "Forage": exile three cards from your graveyard or
     *  sacrifice a Food. Lowers to `cost.forage`. */
    | { readonly kind: "forage" }
    /** CR 107.5 — the tap symbol: tap the source permanent. */
    | { readonly kind: "tap" }
    | { readonly kind: "mana"; readonly mana: ManaCost }
    /** CR 701.21a — sacrifice: "Sacrifice this creature". */
    | { readonly kind: "sacrifice-self" }
    /** CR 602.1 / 118.5 — "Sacrifice a creature", a chosen permanent. */
    | {
          readonly kind: "sacrifice-other";
          readonly filter: PermanentFilter;
          readonly count: number;
      }
    /** CR 118.3 / 701.26a — "Tap two untapped creatures you control": tap
     *  `count` OTHER untapped permanents matching `filter`. The source is never
     *  a candidate (`tapOtherCostCandidates`, `gre/activation.ts`), so
     *  `activationCostRule` refuses the line whenever the source could have
     *  paid with itself. */
    | {
          readonly kind: "tap-other";
          readonly filter: PermanentFilter;
          readonly count: number;
      }
    /** CR 119.4 — "Pay 2 life". */
    | { readonly kind: "pay-life"; readonly amount: number }
    /** CR 701.9a — discard: "Discard a card", a chosen card (CR 118.3). */
    | {
          readonly kind: "discard";
          readonly filter: EffectCardFilter;
          readonly count: number;
      }
    /** CR 601.2b / 701.9a — "Discard X cards": X is announced by the caster
     *  (CR 107.3a), any card qualifies. Only a spell's additional cost can
     *  carry it (`additionalCosts.discard.count: "X"`); an activation cost has
     *  no announced X, so `lowerActivationCost` refuses it. */
    | { readonly kind: "discard-x" }
    /** CR 701.9a — discard: "Discard a card at random". */
    | { readonly kind: "discard-at-random"; readonly count: number }
    /** CR 122.1 — "Remove a charge counter from this artifact". */
    | {
          readonly kind: "remove-counter";
          readonly counter: string;
          readonly count: number;
      }
    /** CR 122.1 / 118.1 — "Put a -1/-1 counter on this creature" as a cost. */
    | {
          readonly kind: "add-counter";
          readonly counter: string;
          readonly count: number;
      }
    /** CR 701.13a — exile: "Exile two cards from your graveyard" (CR 118.5). */
    | {
          readonly kind: "exile-from-graveyard";
          readonly count: number;
          readonly cardType?: CardType;
          readonly owner?: "you";
      }
    /** CR 701.59a — "Collect evidence 3": exile any number of cards from your
     *  graveyard with total mana value 3 or greater. The X form has no encoding
     *  on an activated ability, so it reads as no atom at all. */
    | { readonly kind: "collect-evidence"; readonly minTotalManaValue: number }
    /** CR 401.4 / 118.3 — "Put three cards from your graveyard on the bottom
     *  of your library" (Battlefield Scrounger). The exile-from-graveyard
     *  picker with a different destination, so it lowers onto the same
     *  `cost.exileFromGraveyard` leg with `destination: "library-bottom"`. */
    | {
          readonly kind: "graveyard-to-library-bottom";
          readonly count: number;
      }
    /** CR 107.3a / 701.13a — "Exile X blue cards from your graveyard": X is
     *  announced by the caster and the cost exiles exactly that many cards.
     *  Only a flashback cost carries it (`additionalCosts.flashbackExileFromGraveyard`);
     *  an activation cost has no announced X, so `lowerActivationCost` refuses it. */
    | { readonly kind: "exile-x-from-graveyard"; readonly color?: Color }
    /** CR 701.13a — exile: "Exile this artifact" as a cost (CR 118.1). */
    | { readonly kind: "exile-self" }
    /** CR 118.1 / 701.13a — "Exile the top card of your library" as a cost:
     *  the card is fixed by the library's order, so no count and no filter. */
    | { readonly kind: "exile-top-of-library" }
    /** CR 113.6m — "Exile this card from your hand" (Elvish Spirit Guide): the
     *  cost moves the card out of the HAND, so the ability functions only
     *  there. Lowers to `cost.exileThis` + `activateFromHand`, which only the
     *  slot can set — `lowerActivationCost` emits the leg, the slot the zone. */
    | { readonly kind: "exile-self-from-hand" }
    /** CR 113.6m / 701.9a — "Discard this card" (Colossal Skyturtle's two
     *  channel abilities): a card is discarded from the HAND, so the ability
     *  functions only there. Lowers to `cost.discardThis` + `activateFromHand`;
     *  the leg is `lowerActivationCost`'s, the zone the activated slot's
     *  (`lowerActivatedAbility`). */
    | { readonly kind: "discard-self" }
    /** CR 113.6m — "Exile this card from your graveyard" (Seasoned
     *  Pyromancer): the cost moves the card out of the GRAVEYARD, so the
     *  ability functions only there. Lowers to `cost.exileThis` +
     *  `activateFromGraveyard`; the leg is `lowerActivationCost`'s, the zone
     *  the activated slot's (`lowerActivatedAbility`). */
    | { readonly kind: "exile-self-from-graveyard" }
    /** CR 701.67a — "Waterbend {3}": pay the generic cost, tapping an untapped
     *  artifact or creature you control for any of its generic mana. Fixed
     *  generic only: "Waterbend {X}" has no announced X on an activated
     *  ability, so it reads as no atom. Lowers to `waterbendCost`. */
    | { readonly kind: "waterbend"; readonly generic: number }
    /** CR 701.68a — "Blight 2": put two -1/-1 counters on a creature you
     *  control. A fixed N only: "Blight X" announces an X no cost site reads,
     *  so it reads as no atom. */
    | { readonly kind: "blight"; readonly amount: number }
    /** CR 602.1a — "Return this enchantment to its owner's hand" as a cost
     *  (Attunement). Self only: a return cost naming any OTHER object is a
     *  different leg this grammar deliberately does not read. */
    | { readonly kind: "return-self" }
    /** CR 606.4 — the loyalty symbol: `+N` puts N loyalty counters on the
     *  source, `−N` removes N, `0` is neutral. `amount` is the signed value. */
    | { readonly kind: "loyalty"; readonly amount: number }
    /** CR 602.1a / 118.1 — "Return an Elf you control to its owner's hand" as
     *  a cost (Wirewood Symbiote): the payer picks ONE matching permanent they
     *  control (CR 109.2 — the source may be it). Lowers to
     *  `cost.returnToHandFilter`, which holds exactly one permanent, so a
     *  count other than one is refused. */
    | {
          readonly kind: "return-other";
          readonly filter: PermanentFilter;
      }
    /** CR 602.1a / 701.13a — "Exile a creature you control" as a cost (City
     *  of Shadows): the payer picks ONE matching permanent they control and
     *  exiles it while activating. Lowers to `cost.exileFilter`, which holds
     *  exactly one permanent, so a count other than one is refused. */
    | {
          readonly kind: "exile-other";
          readonly filter: PermanentFilter;
      };

export interface ActivationCostIR {
    readonly atoms: readonly CostAtomIR[];
}

export { isSelfPhrase } from "./targetFilter";

const PAY_LIFE = /^Pay (\d+) life$/;
// CR 606.4 — the loyalty symbol, read AFTER normalisation (`normalize.ts`
// folds U+2212 to "-"). `-X` is NOT matched here: a variable loyalty cost is a
// separate refused form.
const LOYALTY_SYMBOL = /^(?:([+-])(\d+)|0)$/;
const DISCARD_X = /^Discard X cards$/;
const DISCARD_HAND = /^Discard your hand$/;
const DISCARD_SELF = "Discard this card";
const DISCARD_RANDOM = /^Discard (\S+) cards? at random$/;
const REMOVE_COUNTER = /^Remove (\S+) (\S+) counters? from (.+)$/;
const ADD_COUNTER = /^Put (\S+) (\S+) counters? on (.+)$/;
const EXILE_GRAVEYARD =
    /^Exile (\S+) (?:(\S+) )?cards? from (your graveyard|a single graveyard)$/;

const GRAVEYARD_TO_LIBRARY_BOTTOM =
    /^Put (\S+) cards? from your graveyard on the bottom of your library$/;

/** CR 701.59a — "Collect evidence N", a fixed threshold only. */
const COLLECT_EVIDENCE_COST = /^Collect evidence (\d+)$/;

// CR 701.67a — the cost is a fixed generic amount; a coloured or variable
// waterbend cost is a separate refused form.
const WATERBEND_COST = /^Waterbend \{(\d+)\}$/;
/** CR 701.68a — "Blight N", a fixed N. */
const BLIGHT_COST = /^Blight (\d+)$/;

const TAP_OTHER = /^Tap (\S+) (untapped .+)$/;

/**
 * "Tap two untapped creatures you control" — CR 118.3 (an already-tapped
 * permanent cannot be tapped to pay a cost) and CR 701.26a. The payer taps
 * OTHER permanents, which is not the `{T}` symbol (CR 107.5): CR 302.6's
 * summoning-sickness rule binds a creature's own `{T}` ability only, so the
 * tapped creatures need no continuous control since the turn began.
 *
 * Read from the shared object descriptor so "untapped" and "you control" mean
 * what they mean at every other site; the descriptor refuses a trailing
 * qualifier ("… that share a creature type") on its own. A colour ("three
 * untapped white creatures") is admitted: both payment paths match the
 * permanent's live colours (CR 105.2) — the activation's `tapOtherCandidates`
 * through the layered permanent view, a flashback cast's permanent-cost
 * selection through `sacrificeCandidates`. The noun must agree with the count
 * word ("two … creatures").
 */
function readTapOtherAtom(
    span: string,
    ctx: RuleContext
): RuleResult<CostAtomIR> {
    const match = span.match(TAP_OTHER);
    if (match === null) return fail("not a tap cost this grammar knows", span);
    const count = readNumberWord(match[1]!);
    if (count === null) return fail(`"${match[1]}" is not a count`, span);
    const descriptor = descriptorRule.run(match[2]!, ctx);
    if (!descriptor.ok) return descriptor;
    // `tapped` is always "untapped" here (`TAP_OTHER` requires the word), and
    // the engine's pool is untapped-only by construction, so it is dropped.
    const { controller, ...rest } = descriptor.value;
    if (controller !== "you")
        return fail("a tap cost taps permanents its payer controls", span);
    if ((rest.plural === true) !== count > 1)
        return fail(`"${match[1]}" does not agree with the noun`, span);
    const filter = permanentFilterFromDescriptor(
        { ...rest, tapped: undefined },
        { colors: true }
    );
    if (!filter.ok) return filter;
    return ok({
        kind: "tap-other" as const,
        filter: { ...filter.value, controllerRelation: "you" as const },
        count,
    });
}

/**
 * CR 602.1a / 701.13a — "Exile a creature you control" / "Exile another
 * artifact you control" as an activation cost (City of Shadows): ONE chosen
 * permanent the payer controls. CR 109.5 — a cost is paid with the payer's own
 * permanents, so the printed "you control" is REQUIRED and is the scope, not a
 * filter field. `exileFilter` holds exactly one permanent: any other count is
 * refused, never dropped.
 */
function exileOtherAtom(
    object: string,
    span: string,
    ctx: RuleContext
): RuleResult<CostAtomIR> {
    // CR 109.2 — "another creature" is "an other creature": the source is
    // excluded by the descriptor's own "other".
    const counted = object.startsWith("another ")
        ? { count: 1, rest: `other ${object.slice("another ".length)}` }
        : splitCount(object);
    if (counted === null) return fail("exile cost has no count word", span);
    if (counted.count !== 1)
        return fail(
            "an exile cost of more than one permanent has no encoding",
            span
        );
    const descriptor = descriptorRule.run(counted.rest, ctx);
    if (!descriptor.ok) return descriptor;
    const { controller, ...scoped } = descriptor.value;
    if (controller !== "you")
        return fail(
            'an exile cost names its permanent with "you control"',
            span
        );
    const filter = permanentFilterFromDescriptor(scoped, {
        excludeSource: true,
    });
    if (!filter.ok) return filter;
    return ok({ kind: "exile-other" as const, filter: filter.value });
}

/**
 * True when the source could be one of the permanents it taps itself.
 *
 * The engine's candidate pool excludes the source (`tapOtherCostCandidates`),
 * but "Tap two untapped creatures you control" on a creature lets that creature
 * pay with itself (CR 302.6 binds only its own `{T}`). Compiling that line
 * would silently refuse legal activations, so the cost is refused instead.
 * Conservative on purpose: any type, subtype or supertype the source shares
 * with the filter counts, and a Vehicle counts as a creature (CR 301.7 — it is
 * one whenever crewed). A type line that names only the host's TYPE (a granted
 * ability's host, `hostTypeOnly`) says nothing about its subtypes and
 * supertypes, so those terms can neither rule the source in nor out: the
 * source may be a Goblin or legendary, and the line is refused. Printed type
 * lines only — an effect that makes a non-Vehicle permanent a creature is not
 * modelled (docs/findings/4140-tap-other-pool-excludes-source.md).
 *
 * CR 111.1 — a token is a permanent not represented by a card, so a printed
 * card is never one of the "untapped tokens" its own cost taps. A granted
 * ability's host (`hostTypeOnly`) may be a token, so it stays refused. A token
 * COPY of the printed card is the same unmodelled class as the animated land.
 */
function sourceCouldPayItself(
    filter: PermanentFilter,
    typeLine: ParsedTypeLine
): boolean {
    if (filter.isToken === true && typeLine.hostTypeOnly !== true) return false;
    const types: readonly string[] = typeLine.subtypes.includes("Vehicle")
        ? [...typeLine.types, "Creature"]
        : typeLine.types;
    const unknown = typeLine.hostTypeOnly === true;
    const shares = (
        wanted: string | readonly string[] | undefined,
        have: readonly string[],
        haveIsKnown = true
    ): boolean =>
        wanted === undefined ||
        !haveIsKnown ||
        [wanted].flat().some((word) => have.includes(word));
    const excluded = (
        unwanted: string | readonly string[] | undefined,
        have: readonly string[],
        haveIsKnown = true
    ): boolean =>
        haveIsKnown &&
        unwanted !== undefined &&
        [unwanted].flat().some((word) => have.includes(word));
    return (
        shares(filter.types, types) &&
        shares(filter.subtypes, typeLine.subtypes, !unknown) &&
        shares(filter.supertypes, typeLine.supertypes, !unknown) &&
        !excluded(filter.excludeTypes, types) &&
        !excluded(filter.excludeSubtypes, typeLine.subtypes, !unknown) &&
        !excluded(filter.excludeSupertypes, typeLine.supertypes, !unknown)
    );
}

/**
 * One cost atom, consumed whole.
 *
 * Written as a single rule with an explicit cascade rather than as `oneOf` over
 * ten alternatives: the alternatives here are told apart by their FIRST WORD
 * ("Sacrifice", "Exile", "Return", "Pay", "Discard", "Remove"), so a
 * unique-alternation would run every rule to reject every first word and report
 * the near-misses in every gap reason. The cascade is still all-consuming —
 * each branch matches an anchored pattern or an exact phrase, never a prefix.
 */
const costAtom: Rule<CostAtomIR> = rule<CostAtomIR>(
    "cost atom",
    (span, ctx) => {
        if (span === "{T}") return ok({ kind: "tap" as const });
        if (span === "Forage") return ok({ kind: "forage" as const });
        const loyalty = span.match(LOYALTY_SYMBOL);
        if (loyalty !== null) {
            // CR 606.2 — only a planeswalker has loyalty abilities.
            const typeLine = (ctx as Partial<ParseContext>).typeLine;
            if (!typeLine?.types.includes("Planeswalker"))
                return fail(
                    "a loyalty cost on a non-planeswalker (CR 606.2)",
                    span
                );
            const magnitude = Number(loyalty[2] ?? 0);
            return ok({
                kind: "loyalty" as const,
                amount: loyalty[1] === "-" ? -magnitude : magnitude,
            });
        }
        if (span.startsWith("{")) {
            const read = readManaCost(span);
            return read.ok
                ? ok({ kind: "mana" as const, mana: read.cost })
                : fail(read.reason, read.fragment);
        }

        if (span.startsWith("Sacrifice ")) {
            const object = span.slice("Sacrifice ".length);
            if (isSelfPhrase(object))
                return ok({ kind: "sacrifice-self" as const });
            // CR 109.2 — "another creature" is "an other creature": one
            // permanent on the battlefield, any but the source, read by the
            // descriptor's own "other".
            const counted = object.startsWith("another ")
                ? { count: 1, rest: `other ${object.slice("another ".length)}` }
                : splitCount(object);
            if (counted === null)
                return fail("sacrifice cost has no count word", span);
            const descriptor = descriptorRule.run(counted.rest, ctx);
            if (!descriptor.ok) return descriptor;
            const filter = permanentFilterFromDescriptor(descriptor.value, {
                excludeSource: true,
            });
            if (!filter.ok) return filter;
            // CR 205.3m — "an Eldrazi Scion" is ONE permanent with both
            // subtypes; the filter's `subtypes` is any-of, which only "an Orc
            // or Goblin" means.
            if (
                [filter.value.subtypes ?? []].flat().length > 1 &&
                !counted.rest.includes(" or ")
            )
                return fail(
                    "stacked subtypes are an intersection a sacrifice filter cannot express",
                    span
                );
            return ok({
                kind: "sacrifice-other" as const,
                filter: filter.value,
                count: counted.count,
            });
        }

        const evidence = span.match(COLLECT_EVIDENCE_COST);
        if (evidence !== null)
            return ok({
                kind: "collect-evidence" as const,
                minTotalManaValue: Number(evidence[1]),
            });

        if (span.startsWith("Exile ")) {
            if (isSelfPhrase(span.slice("Exile ".length)))
                return ok({ kind: "exile-self" as const });
            if (span === "Exile the top card of your library")
                return ok({ kind: "exile-top-of-library" as const });
            const fromHand = " from your hand";
            if (
                span.endsWith(fromHand) &&
                isSelfPhrase(span.slice("Exile ".length, -fromHand.length))
            )
                return ok({ kind: "exile-self-from-hand" as const });
            const fromGraveyard = " from your graveyard";
            if (
                span.endsWith(fromGraveyard) &&
                isSelfPhrase(span.slice("Exile ".length, -fromGraveyard.length))
            )
                return ok({ kind: "exile-self-from-graveyard" as const });
            const youControl = " you control";
            if (span.endsWith(youControl))
                return exileOtherAtom(span.slice("Exile ".length), span, ctx);
            const match = span.match(EXILE_GRAVEYARD);
            if (match === null)
                return fail("not an exile cost this grammar knows", span);
            if (match[1] === "X") {
                // CR 107.3a — X is announced by the caster; only the caster's
                // own graveyard is a source the flashback exile picker reads.
                if (match[3] !== "your graveyard")
                    return fail("an X exile cost needs your graveyard", span);
                if (match[2] === undefined)
                    return ok({ kind: "exile-x-from-graveyard" as const });
                const color = COLOR_WORDS.get(match[2]);
                return color === undefined
                    ? fail(`"${match[2]}" is not a colour`, span)
                    : ok({ kind: "exile-x-from-graveyard" as const, color });
            }
            const count = readNumberWord(match[1]!);
            if (count === null)
                return fail(`"${match[1]}" is not a count`, span);
            const atom: {
                kind: "exile-from-graveyard";
                count: number;
                cardType?: CardType;
                owner?: "you";
            } = { kind: "exile-from-graveyard", count };
            if (match[2] !== undefined) {
                const type = CARD_TYPE_ADJECTIVES.get(match[2]);
                if (type === undefined)
                    return fail(`"${match[2]}" is not a card type`, span);
                atom.cardType = type;
            }
            if (match[3] === "your graveyard") atom.owner = "you";
            return ok(atom);
        }

        if (span.startsWith("Return ")) {
            const object = span.slice("Return ".length);
            const suffix = " to its owner's hand";
            if (
                object.endsWith(suffix) &&
                isSelfPhrase(object.slice(0, -suffix.length))
            )
                return ok({ kind: "return-self" as const });
            if (!object.endsWith(suffix))
                return fail("not a return cost this grammar knows", span);
            const counted = splitCount(object.slice(0, -suffix.length));
            if (counted === null)
                return fail("return cost has no count word", span);
            // `returnToHandFilter` returns exactly one permanent.
            if (counted.count !== 1)
                return fail(
                    "a return cost of more than one permanent has no encoding",
                    span
                );
            const descriptor = descriptorRule.run(counted.rest, ctx);
            if (!descriptor.ok) return descriptor;
            // CR 109.5 — a cost is paid with the payer's own permanents; the
            // printed "you control" is that scope, so it is REQUIRED (an
            // unscoped or opponent-scoped noun is a line we misread) and is
            // not a field the permanent filter carries.
            const { controller, ...scoped } = descriptor.value;
            if (controller !== "you")
                return fail(
                    'a return cost names its permanent with "you control"',
                    span
                );
            const filter = permanentFilterFromDescriptor(scoped, {
                excludeSource: true,
            });
            if (!filter.ok) return filter;
            return ok({ kind: "return-other" as const, filter: filter.value });
        }

        if (span.startsWith("Pay ")) {
            const match = span.match(PAY_LIFE);
            return match === null
                ? fail("not a life payment this grammar knows", span)
                : ok({ kind: "pay-life" as const, amount: Number(match[1]) });
        }

        if (span.startsWith("Discard ")) {
            const random = span.match(DISCARD_RANDOM);
            if (random !== null) {
                const count = readNumberWord(random[1]!);
                return count === null
                    ? fail(`"${random[1]}" is not a count`, span)
                    : ok({ kind: "discard-at-random" as const, count });
            }
            if (DISCARD_X.test(span)) return ok({ kind: "discard-x" as const });
            if (span === DISCARD_SELF) {
                // A quoted ability (`hostTypeOnly`) is granted to a permanent,
                // which is no card in a hand to discard.
                const { typeLine } = ctx as Partial<ParseContext>;
                return typeLine?.hostTypeOnly === true
                    ? fail("a granted ability cannot discard its host", span)
                    : ok({ kind: "discard-self" as const });
            }
            if (DISCARD_HAND.test(span))
                return ok({
                    kind: "discard-at-random" as const,
                    count: DISCARD_HAND_COUNT,
                });
            const rest = span.slice("Discard ".length);
            const counted = splitCount(rest);
            if (counted === null)
                return fail("discard cost has no count word", span);
            if (counted.rest === "card" || counted.rest === "cards")
                return ok({
                    kind: "discard" as const,
                    filter: {},
                    count: counted.count,
                });
            const typed = counted.rest.match(/^(\S+) cards?$/);
            if (typed === null)
                return fail("not a discard cost this grammar knows", span);
            const type = CARD_TYPE_ADJECTIVES.get(typed[1]!);
            return type === undefined
                ? fail(`"${typed[1]}" is not a card type`, span)
                : ok({
                      kind: "discard" as const,
                      filter: { type },
                      count: counted.count,
                  });
        }

        if (span.startsWith("Remove ")) {
            const match = span.match(REMOVE_COUNTER);
            if (match === null)
                return fail(
                    "not a counter-removal cost this grammar knows",
                    span
                );
            const count = readNumberWord(match[1]!);
            if (count === null)
                return fail(`"${match[1]}" is not a count`, span);
            if (!isSelfPhrase(match[3]!))
                return fail(
                    "counters can only be removed from the source in grammar v0",
                    span
                );
            return ok({
                kind: "remove-counter" as const,
                counter: match[2]!,
                count,
            });
        }

        if (span.startsWith("Put ")) {
            const toLibrary = span.match(GRAVEYARD_TO_LIBRARY_BOTTOM);
            if (toLibrary !== null) {
                const count = readNumberWord(toLibrary[1]!);
                if (count === null)
                    return fail(`"${toLibrary[1]}" is not a count`, span);
                return ok({
                    kind: "graveyard-to-library-bottom" as const,
                    count,
                });
            }
            const match = span.match(ADD_COUNTER);
            if (match === null)
                return fail(
                    "not a counter-placement cost this grammar knows",
                    span
                );
            const count = readNumberWord(match[1]!);
            if (count === null)
                return fail(`"${match[1]}" is not a count`, span);
            if (!isSelfPhrase(match[3]!))
                return fail(
                    "counters can only be put on the source in grammar v0",
                    span
                );
            return ok({
                kind: "add-counter" as const,
                counter: match[2]!,
                count,
            });
        }

        if (span.startsWith("Tap ")) return readTapOtherAtom(span, ctx);

        if (span.startsWith("Blight ")) {
            const match = span.match(BLIGHT_COST);
            return match === null
                ? fail("not a blight cost this grammar knows", span)
                : ok({ kind: "blight" as const, amount: Number(match[1]) });
        }

        if (span.startsWith("Waterbend ")) {
            const match = span.match(WATERBEND_COST);
            return match === null
                ? fail("not a waterbend cost this grammar knows", span)
                : ok({
                      kind: "waterbend" as const,
                      generic: Number(match[1]),
                  });
        }

        return fail("not a cost atom this grammar knows", span);
    }
);

export const CARD_TYPE_ADJECTIVES: ReadonlyMap<string, CardType> = new Map<
    string,
    CardType
>([
    ["artifact", "Artifact"],
    ["creature", "Creature"],
    ["enchantment", "Enchantment"],
    ["instant", "Instant"],
    ["land", "Land"],
    ["planeswalker", "Planeswalker"],
    ["sorcery", "Sorcery"],
]);

/** `"a creature"` → `{ count: 1, rest: "creature" }` (CR 107.1). */
function splitCount(span: string): { count: number; rest: string } | null {
    const at = span.indexOf(" ");
    if (at === -1) return null;
    const count = readNumberWord(span.slice(0, at));
    return count === null ? null : { count, rest: span.slice(at + 1) };
}

/**
 * CR 113.6m — a cost atom that moves the source card out of the HAND, so the
 * ability it belongs to functions only there.
 */
export function isHandSelfMove(atom: CostAtomIR): boolean {
    return atom.kind === "exile-self-from-hand" || atom.kind === "discard-self";
}

/**
 * CR 602.1a — the activation cost is everything before the colon; atoms are
 * comma-separated. Each KIND may appear at most once: two tap symbols or two
 * mana runs in one cost is a line we have misread, not a cost we should merge.
 */
export const activationCostRule: Rule<ActivationCostIR> = subGrammar(
    ACTIVATION_COST,
    rule(ACTIVATION_COST, (span, ctx) => {
        const atoms = listOf("cost atoms", ", ", costAtom).run(span, ctx);
        if (!atoms.ok) return atoms;
        const seen = new Set<string>();
        for (const atom of atoms.value) {
            if (seen.has(atom.kind))
                return fail(`cost atom "${atom.kind}" appears twice`, span);
            seen.add(atom.kind);
        }
        // CR 701.61a — the chosen half flattens onto the sacrifice or the
        // graveyard-exile leg (`flattenForageCost`), so neither may be taken.
        if (
            seen.has("forage") &&
            (seen.has("sacrifice-other") ||
                seen.has("exile-from-graveyard") ||
                seen.has("exile-x-from-graveyard") ||
                seen.has("collect-evidence"))
        )
            return fail(
                "a forage cost beside a sacrifice or graveyard-exile leg has no encoding",
                span
            );
        // CR 606.4 — the loyalty symbol IS the whole cost of a loyalty ability;
        // beside another atom it is a line we have misread.
        if (seen.has("loyalty") && atoms.value.length > 1)
            return fail("a loyalty cost stands alone (CR 606.4)", span);
        // CR 113.6m — with the card in hand, the rest of the cost is paid
        // without it: mana is the one companion leg this grammar reads (a tap,
        // a counter or another self-move names a permanent the card is not).
        const handMove = atoms.value.find(isHandSelfMove);
        if (
            handMove !== undefined &&
            atoms.value.some(
                (atom) => atom !== handMove && atom.kind !== "mana"
            )
        )
            return fail(
                "a cost paid from the hand reads only mana beside moving the card (CR 113.6m)",
                span
            );
        // CR 113.6m — with the card in the graveyard, mana is the one
        // companion leg this grammar reads beside exiling it: a tap, a
        // counter or a sacrifice of the source names a permanent the card is
        // not, and no corpus line prints another leg beside it.
        if (
            seen.has("exile-self-from-graveyard") &&
            atoms.value.some(
                (atom) =>
                    atom.kind !== "exile-self-from-graveyard" &&
                    atom.kind !== "mana"
            )
        )
            return fail(
                "a cost paid from the graveyard reads only mana beside exiling the card (CR 113.6m)",
                span
            );
        // CR 701.67a — a waterbend cost owns the ability's whole mana leg and
        // its tap-other leg (`waterbendCost`): beside another mana atom or a
        // tap-other atom it would collide on those fields, and no corpus line
        // prints either beside it.
        if (
            seen.has("waterbend") &&
            (seen.has("mana") || seen.has("tap-other"))
        )
            return fail(
                "a waterbend cost beside another mana or tap-other atom has no encoding",
                span
            );
        // CR 118.3 — with `{T}` in the cost the source is already tapped, so it
        // cannot also be one of the untapped permanents it taps. Without it the
        // source may pay with itself, which the engine's pool cannot express.
        // The waterbend pool (artifact or creature you control, CR 701.67a)
        // excludes the source the same way, so it takes the same refusal.
        const tapOther = atoms.value.find(
            (atom) => atom.kind === "tap-other" || atom.kind === "waterbend"
        );
        if (tapOther !== undefined && !seen.has("tap")) {
            const typeLine = (ctx as Partial<ParseContext>).typeLine;
            const tapFilter =
                tapOther.kind === "waterbend"
                    ? waterbendCost(tapOther.generic).tapOtherFilter!.filter
                    : tapOther.kind === "tap-other"
                      ? tapOther.filter
                      : undefined;
            if (
                tapFilter === undefined ||
                typeLine === undefined ||
                sourceCouldPayItself(tapFilter, typeLine)
            )
                return fail(
                    "the source could tap itself to pay this cost, which the engine's tap-other pool excludes",
                    span
                );
        }
        return ok({ atoms: atoms.value });
    })
);

/**
 * Cost IR → `ActivatedAbility["cost"]`.
 *
 * The key insertion order matches the hand-written catalogue so a lockfile row
 * reads like the cards beside it; equality is key-order-insensitive either way
 * (`gold.ts` sorts keys before comparing).
 */
export function lowerActivationCost(
    ir: ActivationCostIR
): RuleResult<ActivatedAbility["cost"]> {
    const cost: Record<string, unknown> = {};
    for (const atom of ir.atoms) {
        switch (atom.kind) {
            case "tap":
                cost.tap = true;
                break;
            case "forage":
                cost.forage = true;
                break;
            case "mana":
                cost.mana = atom.mana;
                break;
            case "sacrifice-self":
                cost.sacrifice = true;
                break;
            case "sacrifice-other":
                cost.sacrificeFilter = atom.filter;
                if (atom.count !== 1) cost.sacrificeFilterCount = atom.count;
                break;
            case "tap-other":
                cost.tapOtherFilter = {
                    filter: atom.filter,
                    count: atom.count,
                };
                break;
            case "waterbend": {
                // CR 701.67a — mana leg + substitution picker, one authority.
                const waterbend = waterbendCost(atom.generic);
                cost.mana = waterbend.mana;
                cost.tapOtherFilter = waterbend.tapOtherFilter;
                break;
            }
            case "pay-life":
                cost.life = atom.amount;
                break;
            case "discard":
                cost.discardFilter = { filter: atom.filter, count: atom.count };
                break;
            case "discard-x":
                // CR 107.3a — the engine announces X for a spell's additional cost only
                // (`discardFilter.count` is a fixed number): refuse, never
                // drop the cost.
                return fail(
                    "a discard-X cost has no encoding on an activated ability",
                    "Discard X cards"
                );
            case "discard-at-random":
                cost.discardAtRandom = atom.count;
                break;
            case "remove-counter":
                cost.removeCounter = {
                    type: atom.counter,
                    count: atom.count,
                };
                break;
            case "add-counter":
                cost.addCounter = { type: atom.counter, count: atom.count };
                break;
            case "exile-from-graveyard": {
                const value: Record<string, unknown> = { count: atom.count };
                if (atom.cardType !== undefined) value.cardType = atom.cardType;
                if (atom.owner !== undefined) value.owner = atom.owner;
                cost.exileFromGraveyard = value;
                break;
            }
            case "collect-evidence":
                // CR 701.59a — your own graveyard, any number of cards.
                cost.exileFromGraveyard = {
                    count: 1,
                    owner: "you",
                    minTotalManaValue: atom.minTotalManaValue,
                };
                break;
            case "graveyard-to-library-bottom":
                cost.exileFromGraveyard = {
                    count: atom.count,
                    owner: "you",
                    destination: "library-bottom",
                };
                break;
            case "exile-x-from-graveyard":
                // CR 107.3a — no announced X on an activated ability: refuse,
                // never drop the cost.
                return fail(
                    "an exile-X cost has no encoding on an activated ability",
                    "Exile X cards from your graveyard"
                );
            case "exile-self":
            case "exile-self-from-hand":
            case "exile-self-from-graveyard":
                cost.exileThis = true;
                break;
            case "discard-self":
                cost.discardThis = true;
                break;
            case "exile-top-of-library":
                cost.exileTopOfLibrary = true;
                break;
            case "return-self":
                cost.returnThisToHand = true;
                break;
            case "return-other":
                cost.returnToHandFilter = atom.filter;
                break;
            case "exile-other":
                cost.exileFilter = atom.filter;
                break;
            case "loyalty":
                cost.loyalty = atom.amount;
                break;
            case "blight":
                // CR 701.68a — only a cast's cost entry carries a blight leg
                // (`BlightCostLeg`): refuse, never drop the cost.
                return fail(
                    "a blight cost has no encoding on an activated ability",
                    `Blight ${atom.amount}`
                );
            default: {
                const never: never = atom;
                return fail(
                    `no lowering for cost atom ${JSON.stringify(never)}`,
                    "cost"
                );
            }
        }
    }
    return ok(cost as ActivatedAbility["cost"]);
}
