/**
 * Slot: mana ability (CR 605.1a).
 *
 * Grammar v0 accepts an activated ability written, per CR 113.3b, as
 * "[Cost]: [Effect.]" whose effect is nothing but adding mana:
 *
 *     {T}: Add {G}.
 *     {T}: Add {C}{C}.
 *     {2}, {T}: Add {B} or {R}.
 *     {T}: Add {W}, {U}, or {B}.
 *     {T}: Add one mana of any color.
 *
 * ── Why the CR 605.1a criteria hold by construction ────────────────────────
 *
 * CR 605.1a makes an activated ability a mana ability iff it (a) does not
 * require a target, (b) could add mana on resolution, (c) is not a loyalty
 * ability, and (d) neither its cost nor its effect moves a card to or from a
 * library. Its only effect is "Add", so (b) holds and (a) cannot be violated —
 * "Add" takes no target. The COST is the shared activation-cost sub-grammar
 * (`grammar/shared/cost.ts`), which is what lets this slot read "Sacrifice a
 * Goblin: Add {R}" and "{T}, Pay 1 life: Add {B} or {R}"; every atom that
 * sub-grammar accepts pays with the tap symbol, mana, a permanent, life, a
 * card in hand, a counter or a card in a graveyard, and NONE of them touches a
 * library, so (d) holds, and none of them is a loyalty cost, so (c) does. The
 * classification is therefore still a property of the accepted language, not a
 * check applied to the output — which is why `useStack: false` (CR 605.3b: a
 * mana ability does not go on the stack) is safe to emit. A cost atom that
 * could move a card to or from a library would have to re-open this argument,
 * and the criterion is written out here so that it must be.
 *
 * The one rider that DOES move a card from a library is "Draw a card"
 * (`DRAW_RIDER`): the slot reads it, and `lowerManaAbility` lowers that line as
 * an ordinary stack ability instead, because (d) fails for it.
 *
 * ── What v0 deliberately refuses ───────────────────────────────────────────
 *
 * "Add three mana of any color" and "Add X mana in any combination of colors"
 * need a mana DESCRIPTOR the engine models with `manaColorSource` /
 * `getManaChoices` rather than with a fixed `ManaCost`, so the shared quantity
 * sub-grammar landing in #2697 is necessary but not sufficient for them. They
 * stay `unparsed`, not approximated: a quantity read as a constant is the
 * competitor's documented "for each collapsed to a constant" misparse.
 *
 * "Add one mana of any color" is the ONE member of that family the engine
 * needs no descriptor for (issue #4134): the offered set is the five colours
 * of mana, constant and board-independent (CR 106.1a), which is exactly the
 * `manaChoices` list the hand-written catalogue already ships for it (Birds of
 * Paradise, Phyrexian Altar, Celestial Prism). `anyColorProduction` below
 * reads it; every NEIGHBOUR that restricts or counts the set —
 * "…of any color that a land an opponent controls could produce" (board-
 * derived, `manaColorSource` — `boardChoiceProduction` below reads it),
 * "…in your commander's color identity", "two mana of any one color" — is
 * refused by THIS rule, because each needs a descriptor it does not emit.
 *
 * The painland rider (`SELF_DAMAGE_RIDER` below, issues #3828, #10560) reads
 * the self-referring noun the card's own type line licenses: "This land …" on
 * a land (the painland cycle) and "This artifact …" on an artifact (the
 * Talisman cycle, `cards/abilities/index.ts`'s `makeTalisman` — the
 * byte-identical shape). A noun the card is not ("This artifact" on a land),
 * and every other self-referring noun (`grammar/shared/cost.ts`'s
 * `isSelfPhrase`: "This creature …" is its own gap key), stays unparsed.
 */

import { PERMANENT_TYPES } from "../../../cards/types";
import { isOwnName } from "../shared/ownName";
import type { BoardManaAmountSource, ManaCost } from "../../../cards/types";
import { readManaCost } from "../../manaCost";
import {
    fail,
    listOf,
    map,
    ok,
    oneOf,
    pair,
    rule,
    subGrammar,
    terminated,
    type Rule,
} from "../../rule";
import type { ParseContext } from "../../types";
import { COLORED_MANA_COLORS, MANA_COLORS } from "../../../gre/manaColors";
import { activationCostRule } from "../shared/cost";
import { EXHAUST_HEAD, MAX_SPEED_HEAD } from "./activated";
import { forEachRule, readNumberWord } from "../shared/quantity";
import {
    boardManaFilterFromDescriptor,
    descriptorRule,
} from "../shared/targetFilter";
import type {
    ManaActivationClauseIR,
    ManaProductionIR,
    ManaRiderIR,
    SlotIR,
} from "../ir";

export const MANA_ABILITY_SLOT = "mana-ability";

/** A run of mana symbols, e.g. `"{G}"`, `"{C}{C}"`, `"{2}"` (CR 107.4). */
const manaSymbols: Rule<ManaCost> = rule("mana symbols", (span) => {
    const read = readManaCost(span);
    return read.ok ? ok(read.cost) : fail(read.reason, read.fragment);
});

const fixedProduction: Rule<ManaProductionIR> = map(manaSymbols, (mana) => ({
    kind: "fixed" as const,
    mana,
}));

/**
 * `"{B} or {R}"` / `"{W}, {U}, or {B}"`.
 *
 * The two shapes are told apart by a SYNTACTIC marker (`", or "`) rather than
 * by trying both and taking whichever matches first: `", or "` contains `" or "`
 * as a substring, so an `oneOf` over the two would report every three-way list
 * as ambiguous. Dispatching on the marker keeps the choice deterministic and
 * still leaves each branch all-consuming.
 */
const choiceProduction: Rule<ManaProductionIR> = rule(
    "mana choice",
    (span, ctx) => {
        const inner: Rule<ManaCost[]> = span.includes(", or ")
            ? pair(
                  "oxford mana list",
                  ", or ",
                  listOf("mana list head", ", ", manaSymbols, { min: 2 }),
                  manaSymbols,
                  (head, last) => [...head, last]
              )
            : pair("mana pair", " or ", manaSymbols, manaSymbols, (a, b) => [
                  a,
                  b,
              ]);
        const parsed = inner.run(span, ctx);
        if (!parsed.ok) return parsed;
        return ok({ kind: "choice" as const, options: parsed.value });
    }
);

/** The sub-grammar the attribution diagnostic names for this slot. */
export const MANA_PRODUCTION = "mana production";

/**
 * CR 106.1a — "one mana of any color": the five COLOURS of mana (not the six
 * types — colorless is not a colour), one of which the activating player picks
 * at activation. `ManaCost` objects are minted fresh per parse because the
 * lowering hands the array straight to `ActivatedAbility.manaChoices` and the
 * painland merge spreads it into a longer list; a module-level literal would
 * be one object shared by every compiled card.
 */
function anyColorOptions(): ManaCost[] {
    return [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }];
}

/**
 * CR 605.1a / 106.1a — "Add one mana of any color."
 *
 * Lowered as a CHOICE production, i.e. the same IR "Add {B} or {R}" produces,
 * because to the engine the two ARE the same thing: a list of `ManaCost`
 * options the activator picks from (`manaChoices`), which is how every
 * hand-written twin of this line already ships it. Sharing the IR node also
 * means the painland rider composes for free — "Add one mana of any color.
 * This land deals N damage to you." (Grand Coliseum, Tarnished Citadel) is
 * read by `addEffect`'s existing rider branch, which fires only on a choice.
 *
 * Fail-closed on the exact span: anything AFTER "color" restricts the offered
 * set (a board-derived filter, a commander's colour identity) or counts it,
 * and would need a descriptor this rule does not emit — refused, with the
 * neighbours pinned by `manaAnyColor.test.ts`.
 */
const ANY_COLOR_SPAN = "one mana of any color";

const anyColorProduction: Rule<ManaProductionIR> = rule(
    "mana any color",
    (span) =>
        span === ANY_COLOR_SPAN
            ? ok({ kind: "choice" as const, options: anyColorOptions() })
            : fail(`production is not "${ANY_COLOR_SPAN}"`, span)
);

/**
 * CR 106.1a / 605.1a — "Add three mana of any one color" (Lion's Eye Diamond,
 * Diamond Lion): the activator picks ONE of the five colours and all three
 * mana are that colour, i.e. a CHOICE production whose options are the five
 * triples `{W:3} … {G:3}` — exactly the `manaChoices` list the hand-written
 * twin ships. "three mana of any color" (each mana picked separately) and
 * other counts are different mana descriptors and stay refused.
 */
const ANY_ONE_COLOR_TRIPLE_SPAN = "three mana of any one color";

const anyOneColorTripleProduction: Rule<ManaProductionIR> = rule(
    "mana three of any one color",
    (span) =>
        span === ANY_ONE_COLOR_TRIPLE_SPAN
            ? ok({
                  kind: "choice" as const,
                  options: COLORED_MANA_COLORS.map(
                      (c) => ({ [c]: 3 }) as ManaCost
                  ),
              })
            : fail(`production is not "${ANY_ONE_COLOR_TRIPLE_SPAN}"`, span)
);

/**
 * CR 106.1a / 605.1a — "Add two mana in any combination of colors": each of the
 * two is picked separately, so the options are every unordered PAIR of the five
 * colours, a repeated colour included (fifteen). Other counts stay refused.
 */
const ANY_COMBINATION_PAIR_SPAN = "two mana in any combination of colors";

const anyCombinationPairProduction: Rule<ManaProductionIR> = rule(
    "mana two in any combination",
    (span) => {
        if (span !== ANY_COMBINATION_PAIR_SPAN)
            return fail(
                `production is not "${ANY_COMBINATION_PAIR_SPAN}"`,
                span
            );
        const options: ManaCost[] = [];
        COLORED_MANA_COLORS.forEach((first, i) => {
            COLORED_MANA_COLORS.slice(i).forEach((second) => {
                options.push(
                    first === second
                        ? ({ [first]: 2 } as ManaCost)
                        : ({ [first]: 1, [second]: 1 } as ManaCost)
                );
            });
        });
        return ok({ kind: "choice" as const, options });
    }
);

/**
 * CR 608.2h / 605.1a — "{G} for each creature you control", "{G} for each Elf
 * on the battlefield" (Gaea's Cradle, Serra's Sanctum, Priest of Titania):
 * one unit of mana per permanent the descriptor names when the ability
 * resolves, lowered to `manaAmountSource` (issue #5195) — never to a constant,
 * which is the "for each collapsed to a constant" misparse `quantity.ts`'s
 * header names.
 *
 * The descriptor is `forEachRule`'s, read whole, and its clauses are the
 * engine's to evaluate: `boardManaFilterFromDescriptor` refuses every clause
 * the board-derived filter cannot carry. Two scopes and only two: "you
 * control" (CR 109.5), and "on the battlefield" (CR 109.2 — every player's
 * permanents, so it may carry no controller clause of its own).
 *
 * The unit is ONE mana of ONE type: the engine scales `manaProduced` and every
 * single-colour consumer reads `mana[color]` off it.
 */
const FOR_EACH = " for each ";
const ON_THE_BATTLEFIELD = " on the battlefield";

const forEachProduction: Rule<ManaProductionIR> = rule(
    "mana for each",
    (span, ctx) => {
        const at = span.indexOf(FOR_EACH);
        if (at === -1)
            return fail('production is not "<mana> for each …"', span);
        const unit = manaSymbols.run(span.slice(0, at), ctx);
        if (!unit.ok) return unit;
        const produced = Object.entries(unit.value).filter(
            ([, n]) => n !== undefined
        );
        if (
            produced.length !== 1 ||
            !(MANA_COLORS as readonly string[]).includes(produced[0]![0]) ||
            produced[0]![1] !== 1
        )
            return fail(
                "a for-each unit is one mana of one type",
                span.slice(0, at)
            );
        let counted = span.slice(at + 1);
        const wholeBoard = counted.endsWith(ON_THE_BATTLEFIELD);
        if (wholeBoard) counted = counted.slice(0, -ON_THE_BATTLEFIELD.length);
        const each = forEachRule.run(counted, ctx);
        if (!each.ok) return each;
        if (each.value.kind !== "for-each")
            return fail("not a counted set of permanents", counted);
        const filter = boardManaFilterFromDescriptor(
            each.value.per,
            wholeBoard ? "wholeBoard" : "you"
        );
        if (!filter.ok) return filter;
        return ok({
            kind: "for-each" as const,
            unit: unit.value,
            filter: filter.value,
        });
    }
);

/** One of the five colours, picked at activation, times a counted amount. */
function scaledAnyColor(amount: BoardManaAmountSource): ManaProductionIR {
    return { kind: "scaled-choice", options: anyColorOptions(), amount };
}

/**
 * CR 608.2h + CR 208.1 — "X mana of any one color, where X is <self>'s power"
 * (Helga, Skittish Seer; Heronblade Elite): the source's own power, so the
 * card must be a creature — a source printed without a power defines no X.
 * "…in any combination of colors" picks each mana apart, and "the greatest
 * power among …" reads other objects: both stay refused.
 */
const X_OF_ONE_COLOR_BY_POWER =
    /^X mana of any one color, where X is (.+)(?:'|’)s power$/;

const sourcePowerProduction: Rule<ManaProductionIR> = rule(
    "mana of one color by the source's power",
    (span, ctx) => {
        const m = X_OF_ONE_COLOR_BY_POWER.exec(span);
        if (m === null)
            return fail(
                'production is not "X mana of any one color, where X is <self>\'s power"',
                span
            );
        // CR 201.5 — a possessive keeps the printed name out of `normalize`'s
        // substitution, so it is compared here.
        if (!isOwnName(m[1]!, ctx))
            return fail(`"${m[1]}" is not the source`, m[1]!);
        if (!(ctx as ParseContext).typeLine.types.includes("Creature"))
            return fail("the source prints no power (CR 208.1)", span);
        return ok(scaledAnyColor({ characteristic: "source-power" }));
    }
);

/**
 * CR 608.2c + CR 608.2h — "Choose a color. Add an amount of mana of that color
 * equal to the number of <permanents you control>" (Three Tree City): two
 * sentences, one production, the second reading the first's pick. The set is
 * the shared descriptor's, whole; a count of anything but permanents you
 * control ("your devotion to that color", "creature types among …") is
 * refused.
 */
const CHOSEN_COLOR_BY_COUNT =
    /^Choose a color\. Add an amount of mana of that color equal to the number of (.+)$/;

const chosenColorByCount: Rule<ManaProductionIR> = rule(
    "mana of a chosen color by a count",
    (span, ctx) => {
        const m = CHOSEN_COLOR_BY_COUNT.exec(span);
        if (m === null)
            return fail(
                'effect is not "Choose a color. Add an amount of mana of that color equal to the number of …"',
                span
            );
        const descriptor = descriptorRule.run(m[1]!, ctx);
        if (!descriptor.ok) return descriptor;
        const { plural, ...counted } = descriptor.value;
        if (plural !== true)
            return fail('"the number of …" names a plural descriptor', m[1]!);
        const filter = boardManaFilterFromDescriptor(counted, "you");
        if (!filter.ok) return filter;
        return ok(scaledAnyColor({ filter: filter.value }));
    }
);

/**
 * CR 608.2d + CR 118.12a — "Choose a color. Add one mana of that color unless
 * any player pays {1}" (Rhystic Cave): the pick, then the payment that stops
 * the mana. The cost is a printed mana cost without {X}; life ("pays 5 life"),
 * another payer ("unless an opponent pays") and any other amount of mana are
 * other sentences and stay refused.
 */
const CHOSEN_COLOR_UNLESS_ANY_PLAYER_PAYS =
    /^Choose a color\. Add one mana of that color unless any player pays (.+)$/;

const chosenColorUnlessAnyPlayerPays: Rule<ManaProductionIR> = rule(
    "mana of a chosen color unless any player pays",
    (span, ctx) => {
        const m = CHOSEN_COLOR_UNLESS_ANY_PLAYER_PAYS.exec(span);
        if (m === null)
            return fail(
                'effect is not "Choose a color. Add one mana of that color unless any player pays …"',
                span
            );
        const cost = manaSymbols.run(m[1]!, ctx);
        if (!cost.ok) return cost;
        if (typeof cost.value.X === "string")
            return fail("the payment has no announced {X}", m[1]!);
        return ok({
            kind: "chosen-color-unless-any-player-pays" as const,
            cost: cost.value,
        });
    }
);

/**
 * CR 106.7 — "one mana of any type that a land you control could produce"
 * (Reflecting Pool, Naga Vitalist): the offered set is every TYPE of mana the
 * described permanents could produce when the ability resolves, colourless
 * included (CR 106.1b), lowered to a `manaColorSource` with the
 * `"producesType"` read (issue #5195).
 *
 * "one mana of any COLOR that a land an opponent controls could produce"
 * (Fellwar Stone, Exotic Orchard, Quirion Explorer) is the same descriptor
 * read for COLOURS only (CR 106.1a — {C} is not a colour), lowered with the
 * `"produces"` read. Each word picks one axis and the two are not mixed:
 * "type" reads only "you control", "color" only "an opponent controls" —
 * the two pairings the corpus prints; "any color that a land you control
 * could produce" and "any type that a land an opponent controls could
 * produce" stay refused until a card earns them a fixture.
 */
const ANY_TYPE_THAT =
    /^one mana of any (type|color) that an? (.+) could produce$/;

const boardChoiceProduction: Rule<ManaProductionIR> = rule(
    "mana any type a permanent could produce",
    (span, ctx) => {
        const m = ANY_TYPE_THAT.exec(span);
        if (m === null)
            return fail(
                'production is not "one mana of any type|color that … could produce"',
                span
            );
        const read = m[1] === "type" ? ("type" as const) : ("color" as const);
        const descriptor = descriptorRule.run(m[2]!, ctx);
        if (!descriptor.ok) return descriptor;
        if (descriptor.value.plural === true)
            return fail(
                '"a … could produce" names a singular descriptor',
                m[2]!
            );
        const filter = boardManaFilterFromDescriptor(
            descriptor.value,
            read === "type" ? "you" : "opponents"
        );
        if (!filter.ok) return filter;
        return ok({
            kind: "board-choice" as const,
            read,
            filter: filter.value,
        });
    }
);

/**
 * CR 614.12a — "one mana of the chosen color" (Quirion Elves, Sol Grail): the
 * colour the permanent stored as it entered. Exact span: "two mana of the chosen
 * color", "one mana of a chosen color" and "{W} or one mana of the chosen color"
 * are other productions and stay refused.
 */
const CHOSEN_COLOR_SPAN = "one mana of the chosen color";

const chosenColorProduction: Rule<ManaProductionIR> = rule(
    "mana of the chosen color",
    (span) =>
        span === CHOSEN_COLOR_SPAN
            ? ok({ kind: "chosen-color" as const })
            : fail(`production is not "${CHOSEN_COLOR_SPAN}"`, span)
);

const production: Rule<ManaProductionIR> = subGrammar(
    MANA_PRODUCTION,
    oneOf(MANA_PRODUCTION, [
        fixedProduction,
        choiceProduction,
        anyColorProduction,
        anyOneColorTripleProduction,
        anyCombinationPairProduction,
        forEachProduction,
        sourcePowerProduction,
        boardChoiceProduction,
        chosenColorProduction,
    ])
);

/**
 * The attribution sub-grammar of a sentence AFTER a production that parsed —
 * "{T}: Add {R}. This land deals 1 damage to you." (issue #3822). The slot has
 * no rider sentences at all, so the production refuses the whole remainder;
 * the missing rule is the rider, and the diagnostic says so.
 */
export const MANA_ABILITY_RIDER = "mana ability rider";

/**
 * CR 605.1a — "This land deals N damage to you", the painland cycle's rider on
 * a CHOICE production (Adarkar Wastes, the enemy painlands — issue #3828):
 * `cards/types.ts`'s `dealsDamageToControllerOnColoredTap`, fired only on the
 * coloured pick. The identical sentence after a FIXED production is the
 * unconditional `dealsDamageToControllerOnTap` (Ancient Tomb) — a different
 * field this rule does not read; a FIXED production is refused the rider by
 * `addEffect` below rather than by this pattern.
 *
 * "This artifact deals N damage to you" is the same rider on the Talisman
 * cycle (issue #10560), read on a CHOICE production only: no printed card
 * puts it after a fixed production, so `readManaRider` refuses that form.
 */
const SELF_DAMAGE_RIDER = /^This (land|artifact) deals (\S+) damage to you$/;

/** The self-referring noun of the rider, read against the card's own type. */
const SELF_DAMAGE_NOUN_TYPE = { land: "Land", artifact: "Artifact" } as const;

type SelfDamageNoun = keyof typeof SELF_DAMAGE_NOUN_TYPE;

function readSelfDamageRider(
    span: string,
    ctx: ParseContext,
    nouns: readonly SelfDamageNoun[]
): number | null {
    const m = SELF_DAMAGE_RIDER.exec(span);
    if (m === null) return null;
    const noun = m[1] as SelfDamageNoun;
    // CR 700.7 — "this <noun>" names the source; the rule reads it only where
    // the card's own type line prints that noun as a type (fail-closed: no
    // printed card says "This artifact" on a land).
    if (!nouns.includes(noun)) return null;
    if (!ctx.typeLine.types.includes(SELF_DAMAGE_NOUN_TYPE[noun])) return null;
    const damage = readNumberWord(m[2]!);
    // "Deals 0 damage" is not a printed sentence, and the field it would
    // write is a no-op the engine silently accepts — stay fail-closed rather
    // than emit a rider with no effect.
    return damage !== null && damage > 0 ? damage : null;
}

/**
 * CR 121.1 / 605.1a — "Draw a card" after a production (Chromatic Sphere and
 * the Invasion eggs). A draw moves a card from a library, so the line is not a
 * mana ability: `lowerManaAbility` lowers it to a stack ability. Scoped to ONE
 * card: "Draw two cards" is a different count no printed ability needs.
 */
const DRAW_RIDER = "Draw a card";

/**
 * CR 602.5b — "Activate only once each turn." after a production (Wall of
 * Roots): the ability's own `oncePerTurn` gate, checked at activation.
 */
const ONCE_PER_TURN_RIDER = "Activate only once each turn";

/**
 * CR 602.5e — "Activate only as an instant." (Lion's Eye Diamond): the
 * ability's own `instantSpeedOnly` gate. It takes away what CR 605.3a gives
 * every other mana ability, activation while a cost is being paid.
 */
const INSTANT_ONLY_RIDER = "Activate only as an instant";

/** CR 106.6 — the spend restriction a fixed production may print. */
const NOT_NONARTIFACT_RIDER =
    "This mana can't be spent to cast nonartifact spells";

/**
 * CR 106.6 — "Spend this mana only to cast a creature spell." after a fixed
 * production (Rockface Village) or "one mana of any color" (Ancient
 * Ziggurat): a PERMISSION for creature spells only, so the mana pays for no
 * ability either. Read whole: "…of the chosen type", "…, and that spell can't
 * be countered" and the plural "creature spells with …" are different
 * restrictions this sentence does not name.
 */
const CREATURE_SPELL_RIDER = "Spend this mana only to cast a creature spell";

/**
 * CR 106.6 — "Spend this mana only to cast an instant or sorcery spell." after
 * a fixed production or "one mana of any color": a permission for instant and
 * sorcery spells only, so the mana pays for no ability either.
 */
const INSTANT_OR_SORCERY_SPELL_RIDER =
    "Spend this mana only to cast an instant or sorcery spell";

/**
 * CR 106.6 — the two-clause creature permission after a counted production
 * (Helga, Skittish Seer), whole: the mana-value floor is part of the engine's
 * restriction, so any other number is another restriction.
 */
const CREATURE_SPELL_MV4_OR_X_RIDER =
    "Spend this mana only to cast creature spells with mana value 4 or greater or creature spells with {X} in their mana costs";

/**
 * CR 122.1 / 701.21a — "If there are no depletion counters on this land,
 * sacrifice it", the Mercadian Masques depletion lands' second sentence
 * (`sacrificesSourceWhenNoCountersRemain`). The counter kind is read, not
 * assumed (Gemstone Mine prints "mining"); `lowerManaAbility` ties it to the
 * cost's own counter leg.
 */
const NO_COUNTERS_SACRIFICE_RIDER =
    /^If there are no (\S+) counters on this land, sacrifice it$/;

/**
 * CR 502.3 / 605.1a — "During your next untap step, as you untap your
 * permanents, return this land to its owner's hand" (Undiscovered Paradise):
 * the return is part of the activator's next untap turn-based action, armed
 * by the stackless mana-ability script (`manaAbilityEffects`,
 * `returnToHandAtNextUntap`; issue #5509). Read as one fixed sentence: the
 * object is the land itself, the hand its owner's, the step its activator's.
 */
const NEXT_UNTAP_RETURN_RIDER =
    "During your next untap step, as you untap your permanents, return this land to its owner's hand";

/**
 * CR 602.1b — "Activate only if A or if B" after a production, the gated
 * second mana ability of the Bastion lands: "Activate only if this land
 * entered this turn or if you control a basic land." Each clause is read whole
 * from {@link MANA_ACTIVATION_CLAUSES}; any other clause, either half alone or
 * a third one refuses the sentence.
 */
const ACTIVATE_ONLY_IF_EITHER = /^Activate only if (.+) or if (.+)$/;

/**
 * The clauses a mana ability's "Activate only if" rider reads, each with the
 * card types its self-reference needs:
 * - CR 400.7 — "this land entered this turn", the source's entry stamp;
 * - CR 205.4c — "you control a basic land", a land with the Basic supertype.
 */
const MANA_ACTIVATION_CLAUSES: ReadonlyMap<
    string,
    { readonly needs?: "Land"; readonly clause: ManaActivationClauseIR }
> = new Map([
    [
        "this land entered this turn",
        { needs: "Land", clause: { kind: "source-entered-this-turn" } },
    ],
    [
        "you control a basic land",
        {
            clause: {
                kind: "you-control-a",
                filter: { types: ["Land"], supertypes: ["Basic"] },
            },
        },
    ],
]);

/** The "Activate only if A or if B" rider, or `null` for any other span. */
function readActivateOnlyIfEither(
    span: string,
    ctx: ParseContext
): ManaRiderIR | null {
    const match = ACTIVATE_ONLY_IF_EITHER.exec(span);
    if (match === null) return null;
    const clauses: ManaActivationClauseIR[] = [];
    for (const text of [match[1]!, match[2]!]) {
        const entry = MANA_ACTIVATION_CLAUSES.get(text);
        if (entry === undefined) return null;
        if (
            entry.needs !== undefined &&
            !ctx.typeLine.types.includes(entry.needs)
        )
            return null;
        clauses.push(entry.clause);
    }
    return { kind: "activate-only-if-any", clauses };
}

/**
 * CR 605.1a — the rider sentence after a production this grammar reads, for
 * the production it follows. Fail-closed: the sentence must be one of the
 * four printed forms below; the painland damage form is owned by the CHOICE
 * production (`readSelfDamageRider`), the unconditional form by the FIXED one.
 */
function readManaRider(
    head: ManaProductionIR,
    span: string,
    ctx: ParseContext
): ManaProductionIR | null {
    const rider = ((): ManaRiderIR | null => {
        if (span === DRAW_RIDER) return { kind: "draw-card" };
        if (span === ONCE_PER_TURN_RIDER) return { kind: "once-per-turn" };
        if (span === INSTANT_ONLY_RIDER) return { kind: "instant-only" };
        if (span === NOT_NONARTIFACT_RIDER)
            return { kind: "not-nonartifact-spells" };
        if (
            span === CREATURE_SPELL_RIDER &&
            (head.kind === "fixed" || head.kind === "choice")
        )
            return { kind: "creature-spells-only" };
        if (
            span === INSTANT_OR_SORCERY_SPELL_RIDER &&
            (head.kind === "fixed" || head.kind === "choice")
        )
            return { kind: "instant-or-sorcery-spells-only" };
        if (
            span === CREATURE_SPELL_MV4_OR_X_RIDER &&
            head.kind === "scaled-choice"
        )
            return { kind: "creature-spells-mv4-or-x-only" };
        if (span === NEXT_UNTAP_RETURN_RIDER)
            return { kind: "return-source-at-next-untap" };
        const sacrifice = NO_COUNTERS_SACRIFICE_RIDER.exec(span);
        if (sacrifice !== null)
            return {
                kind: "sacrifice-without-counters",
                counter: sacrifice[1]!,
            };
        const gate = readActivateOnlyIfEither(span, ctx);
        if (gate !== null) return gate;
        if (head.kind === "fixed") {
            const damage = readSelfDamageRider(span, ctx, ["land"]);
            if (damage !== null)
                return { kind: "damage-to-controller", amount: damage };
        }
        return null;
    })();
    if (rider === null) return null;
    return { ...head, riders: [rider] };
}

/** CR 701.10f — the one doubling the corpus prints (Doubling Cube): each type,
 *  the activator's own pool. It adds mana (CR 605.1a), so it is a production
 *  without the word "Add"; "Double the amount of red mana …" and another
 *  player's pool are other sentences. */
const DOUBLE_UNSPENT_SPAN =
    "Double the amount of each type of unspent mana you have";

/** {@link chosenColorUnlessAnyPlayerPays} with its rider sentence, or `null`.
 *  The rider is part of the form: offering players a payment while a cost is
 *  being paid has no resolution to suspend, so only an ability CR 602.5e keeps
 *  out of payments is read. */
function readContestedColor(
    span: string,
    ctx: ParseContext
): ManaProductionIR | null {
    const rider = `. ${INSTANT_ONLY_RIDER}`;
    if (!span.endsWith(rider)) return null;
    const head = chosenColorUnlessAnyPlayerPays.run(
        span.slice(0, -rider.length),
        ctx
    );
    return head.ok ? readManaRider(head.value, INSTANT_ONLY_RIDER, ctx) : null;
}

/** CR 106.1 / 605.1a — the effect half: "Add <mana>". */
const addEffect: Rule<ManaProductionIR> = rule("add effect", (span, ctx) => {
    if (span === DOUBLE_UNSPENT_SPAN)
        return ok<ManaProductionIR>({ kind: "double-unspent" });
    const counted = chosenColorByCount.run(span, ctx);
    if (counted.ok) return counted;
    const contested = readContestedColor(span, ctx as ParseContext);
    if (contested !== null) return ok(contested);
    if (!span.startsWith("Add "))
        return fail('effect does not begin with "Add "', span);
    const body = span.slice("Add ".length);
    const r = production.run(body, ctx);
    if (r.ok) return r;
    // Verdict and reason are the production's; only the blame moves, and only
    // when the first sentence alone is a production this grammar reads.
    const stop = body.indexOf(". ");
    if (stop === -1) return r;
    const head = production.run(body.slice(0, stop), ctx);
    if (!head.ok) return r;
    const riderSpan = body.slice(stop + ". ".length);
    const context = ctx as ParseContext;
    if (head.value.kind === "choice") {
        const damage = readSelfDamageRider(riderSpan, context, [
            "land",
            "artifact",
        ]);
        if (damage !== null)
            return ok({
                ...head.value,
                dealsDamageToControllerOnColoredTap: damage,
            });
    }
    const withRider = readManaRider(head.value, riderSpan, context);
    if (withRider !== null) return ok(withRider);
    return fail(r.reason, r.fragment, {
        path: [MANA_ABILITY_RIDER],
        span: riderSpan,
        progress: 1,
    });
});

const manaAbilityBody: Rule<SlotIR> = pair(
    MANA_ABILITY_SLOT,
    ": ",
    activationCostRule,
    addEffect,
    (cost, produces) => ({ kind: "mana-ability" as const, cost, produces })
);

const PERMANENT_TYPE_SET = new Set<string>(PERMANENT_TYPES);

/**
 * CR 702.178a — "Max speed — {T}: Add {R}{R}.": the object has the mana
 * ability only as long as "your" speed is 4. The head is a keyword, not an
 * ability word, so it survives as the ability's gate (`maxSpeed`, lowered to
 * `requiresMaxSpeed`) rather than being dropped.
 */
const maxSpeedManaAbility: Rule<SlotIR> = rule(
    "max speed mana ability",
    (span, ctx) => {
        const body = terminated(".", manaAbilityBody).run(span, ctx);
        if (!body.ok) return body;
        if (body.value.kind !== "mana-ability")
            return fail("max speed behind a non-mana body", span);
        return ok({ ...body.value, maxSpeed: true as const });
    }
);

/**
 * CR 702.177a — "Exhaust — {G}, {T}: Add three mana of any one color.": the
 * mana ability (CR 605.1a), activated only once. A CHOICE production only; no
 * printed exhaust mana ability has a fixed one.
 */
const exhaustManaAbility: Rule<SlotIR> = rule(
    "exhaust mana ability",
    (span, ctx) => {
        const body = terminated(".", manaAbilityBody).run(span, ctx);
        if (!body.ok) return body;
        if (
            body.value.kind !== "mana-ability" ||
            body.value.produces.kind !== "choice"
        )
            return fail("exhaust heads a production that is no choice", span);
        return ok({ ...body.value, exhaust: true as const });
    }
);

/**
 * CR 113.3b — the sentence ends in a full stop, which belongs to the ability.
 *
 * The slot additionally refuses any card that is not a permanent: an activated
 * ability whose cost taps something has no meaning on an instant or sorcery.
 *
 * (Lands with a basic land type are refused a level up, in `compile.ts` — the
 * reason is about the card, not about this line, and their text is usually pure
 * reminder text that never reaches a slot at all.)
 */
export const manaAbilitySlot: Rule<SlotIR> = rule(
    MANA_ABILITY_SLOT,
    (span, ctx) => {
        const context = ctx as ParseContext;
        if (!context.typeLine.types.some((t) => PERMANENT_TYPE_SET.has(t))) {
            return fail("a mana ability needs a permanent (CR 605.1a)", span);
        }
        const maxSpeed = span.match(MAX_SPEED_HEAD);
        if (maxSpeed !== null)
            return maxSpeedManaAbility.run(maxSpeed[1]!, ctx);
        const exhaust = span.match(EXHAUST_HEAD);
        if (exhaust !== null) return exhaustManaAbility.run(exhaust[1]!, ctx);
        return terminated(".", manaAbilityBody).run(span, ctx);
    }
);
