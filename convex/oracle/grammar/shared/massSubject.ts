/**
 * Shared sub-grammar: MASS SUBJECT — "all enchantments", "all lands you
 * control", "all other creatures you control", "each artifact, creature, and
 * enchantment with mana value X or less" (CR 109.2, CR 110.1).
 *
 * A mass subject names every permanent a descriptor matches, WITHOUT
 * announcing a target: nothing is chosen (CR 115.1), so the whole of its
 * lowering is a `forEach` over the battlefield rather than a target slot. It
 * reads the SAME descriptor a target does (`descriptorRule`) and adds only what
 * the determiner contributes, which is why it lives beside `targetFilter.ts`
 * and not as a second noun grammar.
 *
 * ── Three determiners, each with a fixture ─────────────────────────────────
 *
 * `all <plural>`, `all other <plural>` and `each <singular list>`. The number
 * of the noun is checked against the determiner — "all enchantment" and "each
 * enchantments" are not English, and a grammar that read them would be
 * accepting a sentence nobody printed. (For a noun LIST the descriptor reports
 * plural if ANY member is, so agreement is only enforced on a single noun; the
 * lowering of a list is the same either way.)
 *
 * "other" is the source excluding itself — the object the ability is printed
 * on — the same reflexive exclusion `forEach`'s `excludeSource` names.
 *
 * ── What is refused, and why it is not a gap in the reader ─────────────────
 *
 * The `forEach` selector expresses type, subtype, negated type, negated
 * subtype ("non-Aura", CR 205.3), ONE colour (CR 105.1), a printed mana-value
 * ceiling (CR 202.3), token-ness ("tokens", "nontoken", CR 111.1) and "you
 * control" — the
 * descriptor fields whose engine meaning is one-to-one — and, for the one verb
 * that opts in ({@link creatureSweepRecipientRule}), "without <keyword>" and
 * "with <keyword>". A
 * field outside them (several colours, a keyword, a combat role, a power
 * bound, another controller) is refused HERE, by name, rather than dropped: a
 * sweep that silently ignored "attacking" would destroy every creature, and
 * that is the fail-open shape this compiler exists to prevent (ADR 0105). Each
 * refusal stays in the backlog under its own gap key.
 *
 * ── "with mana value X or less" ────────────────────────────────────────────
 *
 * (and "… equal to the number of <kind> counters on this <source>", CR 122.1,
 * the same `if` against the source's live tally.) Read HERE, not by the descriptor: the X is the announced {X} of the ability
 * (CR 107.3), a fact the descriptor's numeric bound cannot carry, and reading
 * it there would widen every target site to a form no fixture covers. It
 * lowers to an `if` over the iterated permanent's mana value inside the sweep,
 * using only the four frozen constructs (ADR 0045).
 *
 * A PRINTED ceiling ("with mana value 3 or less", CR 202.3) is the
 * descriptor's to read: a literal is the sweep filter's `manaValueAtMost` 1:1,
 * so it rides the selector that every consumer of a mass subject passes on
 * whole. A floor and an exact "mana value X" stay refused by name.
 */

import { PERMANENT_TYPES } from "../../../cards/types";
import type { CardType, EffectForEachSelector } from "../../../cards/types";
import {
    fail,
    ok,
    rule,
    type Rule,
    type RuleResult,
    subGrammar,
} from "../../rule";
import { isSelfPhrase } from "./cost";
import { descriptorRule, type DescriptorIR } from "./targetFilter";

export const MASS_SUBJECT = "mass subject";

/** The battlefield-sweep arm of the `forEach` selector (CR 110.1). */
export type PermanentSweepSelector = Extract<
    EffectForEachSelector,
    { set: "permanents" }
>;

/**
 * A mass subject as the sentence means it: the swept set, and whether it is
 * bounded by the announced X.
 */
export interface MassSubjectIR {
    readonly select: PermanentSweepSelector;
    /** CR 202.3 + CR 107.3 — "… with mana value X or less". */
    readonly manaValueAtMostX: boolean;
    /**
     * CR 202.3 + CR 122.1 — "… with mana value equal to the number of <kind>
     * counters on <this object>": the bound is the live tally of one counter
     * kind on the ability's own source (Powder Keg's fuse counters). Mutually
     * exclusive with {@link manaValueAtMostX}.
     */
    readonly manaValueEqualsSourceCounters?: string;
    /**
     * CR 107.1c + CR 202.3 — "… with mana value equal to that number": the
     * bound is the number an earlier "Choose a number" sentence of the same
     * ability nominated, already written onto the selector filter as
     * `manaValueEquals: { ref: CHOSEN_NUMBER_BINDING }`; this flag is what the
     * sentence assembly reads to check the nomination came first. Exclusive
     * with the other two mana-value bounds.
     */
    readonly manaValueEqualsChosenNumber?: true;
    /**
     * CR 115.1 + CR 109.5 — "creatures TARGET PLAYER controls": whose
     * battlefield is swept is an announced player, so the LOWERING allocates
     * that target slot and writes it as the selector's `controller`. The
     * selector this sub-grammar builds carries no controller in that case —
     * the slot does not exist until the sentence walk assigns it.
     */
    readonly targetPlayerControls?: true;
    /**
     * CR 115.1 + CR 108.3 — "artifacts TARGET PLAYER OWNS": the same slot
     * allocation as {@link targetPlayerControls}, written as the selector's
     * `owner` instead, so a permanent the player owns on another player's
     * battlefield is swept too.
     */
    readonly targetPlayerOwns?: true;
    /**
     * CR 115.1 + CR 109.5 — "creatures TARGET OPPONENT controls": the same
     * allocation as {@link targetPlayerControls}, narrowed to an opponent.
     */
    readonly targetOpponentControls?: true;
    /**
     * CR 110.2 — "lands ITS CONTROLLER controls": the swept battlefield is
     * that of the land the trigger head named; the LOWERING writes the
     * site's land controller as the selector's `controller`. Set only by the
     * tap sweep that reads the phrase (`effectClause.ts`).
     */
    readonly landControllerControls?: true;
    /**
     * CR 110.2 — "permanents THAT PLAYER controls": the swept battlefield is
     * that of the player the trigger head named ("At the beginning of each
     * player's upkeep"); the LOWERING writes the head's player as the
     * selector's `controller`. Set only by the counter removal that reads the
     * phrase (`verbFrames.ts`).
     */
    readonly thatPlayerControls?: true;
}

/** " with mana value X or less" — the bound announced with the spell. */
const MANA_VALUE_AT_MOST_X = / with mana value X or less$/;

/** " with mana value equal to the number of fuse counters on this artifact". */
const MANA_VALUE_EQUALS_SOURCE_COUNTERS =
    / with mana value equal to the number of (\S+) counters on (this \S+)$/;

/** CR 107.1c — the binding a lone "Choose a number" nominates into. */
export const CHOSEN_NUMBER_BINDING = "$n";

/** " with mana value equal to that number" — a nomination read back. */
const MANA_VALUE_EQUALS_CHOSEN_NUMBER =
    / with mana value equal to that number$/;

/**
 * CR 400.7 — "… that entered [the battlefield] this turn": the permanents whose
 * entry happened during the current turn, `EffectCardFilter.enteredThisTurn`.
 * Printed after the controller clause, so it is peeled off the tail before the
 * descriptor reads the rest. "under your control" is a different history
 * (whose control it entered under) and stays unread.
 */
const ENTERED_THIS_TURN = / that entered (?:the battlefield )?this turn$/;

/**
 * "artifact, creature, and enchantment" / "artifacts and enchantments" → the
 * or-list the descriptor reader knows. In a SWEEP the two are one set: "each
 * artifact, creature, and enchantment" is every permanent that is any of them
 * (CR 205.2a), so the conjunction is a union.
 *
 * Only a list of BARE single words is rewritten. An adjective on a member
 * ("nonland artifacts and creatures") is a scope question — does "nonland"
 * reach "creatures"? — that the descriptor reader has no reading for, so the
 * `and` is left where it is and the descriptor refuses the span.
 */
function conjunctionToDisjunction(noun: string): string {
    const list = noun.match(
        /^([A-Za-z]+(?:, [A-Za-z]+)*)(,)? and ([A-Za-z]+)(.*)$/
    );
    if (list === null) return noun;
    const [, head, comma, last, rest] = list as unknown as [
        string,
        string,
        string | undefined,
        string,
        string,
    ];
    return `${head}${comma ?? ""} or ${last}${rest}`;
}

/** Every permanent type, as a set — "permanent" names all of them. */
const ALL_PERMANENT_TYPES: ReadonlySet<CardType> = new Set(PERMANENT_TYPES);

/**
 * Descriptor → the `forEach` battlefield selector, or the reason the sweep has
 * no encoding. The accepted fields are exactly the ones below; everything else
 * refuses.
 */
function sweepSelector(
    descriptor: DescriptorIR,
    other: boolean,
    list: boolean,
    allowKeywordQualifier: boolean,
    enteredThisTurn = false,
    allowAttacking = false
):
    | { readonly ok: true; readonly value: PermanentSweepSelector }
    | {
          readonly ok: false;
          readonly reason: string;
          readonly fragment: string;
      } {
    for (const field of Object.keys(descriptor)) {
        if (
            ![
                "types",
                "subtypes",
                "excludeTypes",
                "excludeSubtypes",
                "controller",
                "plural",
                "colors",
                "excludeColors",
                "excludeSource",
                "mvFilter",
                "token",
                "nontoken",
                ...(allowKeywordQualifier
                    ? ["excludeAbility", "requireAbility"]
                    : []),
                ...(allowAttacking ? ["combatRole"] : []),
            ].includes(field)
        )
            return {
                ok: false,
                reason: `"${field}" is not expressible on a sweep selector`,
                fragment: field,
            };
    }
    // The descriptor does not record WHETHER several nouns came from a list (a
    // union) or from stacked words (an intersection), and `EffectCardFilter`
    // ORs within one field but ANDs across fields. So a noun list mixing card
    // types with subtypes ("artifacts and Forests") would lower to
    // `{ type, subtype }`, which matches only Forest artifacts — fewer objects
    // than the sentence names — and stacked subtypes ("Elf Warriors") would
    // lower to an OR of both, more. Both directions are refused; only a list of
    // types, a list of subtypes, or ONE subtype beside its card type
    // ("Elf creatures") has a single reading.
    if (
        list &&
        descriptor.types !== undefined &&
        descriptor.subtypes !== undefined
    )
        return {
            ok: false,
            reason: "a list mixing card types and subtypes has no single selector",
            fragment: "subtypes",
        };
    if (!list && (descriptor.subtypes?.length ?? 0) > 1)
        return {
            ok: false,
            reason: "stacked subtypes are an intersection a selector cannot express",
            fragment: "subtypes",
        };
    // CR 202.3 — "with mana value 3 or less": a PRINTED ceiling is the
    // filter's `manaValueAtMost` literal 1:1. A floor ("3 or greater") and an
    // exact "mana value X" are forms no sweep fixture covers, and the X
    // ceiling is read whole by the mass subject before the descriptor sees
    // the span — one reaching here sits mid-span, a scope nobody printed.
    // The descriptor refuses two range clauses, so a numeric `max` is the
    // whole bound: a floor or an exact X carries none.
    const mv = descriptor.mvFilter;
    if (mv !== undefined && typeof mv.max !== "number")
        return {
            ok: false,
            reason: "only a printed mana-value ceiling bounds a sweep",
            fragment: "mvFilter",
        };
    if (descriptor.controller === "opponent")
        return {
            ok: false,
            reason: "a sweep of the opponent's permanents is not in this grammar",
            fragment: "controller",
        };
    // CR 105.1 — "green creatures": ONE colour word is the filter's `color`
    // 1:1. Stacked colour adjectives ("white black creatures") would be an
    // intersection and a colour OR-list a union; neither is a form this
    // sub-grammar has a fixture for, so more than one colour refuses by name
    // rather than guess which the sentence means.
    if ((descriptor.colors?.length ?? 0) > 1)
        return {
            ok: false,
            reason: "several colours on a sweep are an ambiguous union/intersection",
            fragment: "colors",
        };
    // "permanent" names every permanent type (CR 110.1), so a union that
    // covers them all constrains nothing — omitting it is what a hand-written
    // "destroy all nonland permanents" writes, and it is one clause fewer for
    // a reader to misread.
    const types = descriptor.types;
    const coversAll =
        types !== undefined &&
        types.length === ALL_PERMANENT_TYPES.size &&
        types.every((t) => ALL_PERMANENT_TYPES.has(t));
    const filter: NonNullable<PermanentSweepSelector["filter"]> = {};
    if (types !== undefined && !coversAll)
        filter.type = types.length === 1 ? types[0]! : [...types];
    const subtypes = descriptor.subtypes;
    if (subtypes !== undefined)
        filter.subtype = subtypes.length === 1 ? subtypes[0]! : [...subtypes];
    const excluded = descriptor.excludeTypes;
    if (excluded !== undefined)
        filter.excludeType =
            excluded.length === 1 ? excluded[0]! : [...excluded];
    if (descriptor.colors !== undefined) filter.color = descriptor.colors[0]!;
    // CR 105.2 — "nonwhite creatures": the colour's negative, `excludeColor`
    // 1:1 (a colourless permanent has nothing to exclude and is swept, CR
    // 105.2c). Several "non<colour>" words are each excluded — an AND of
    // negatives, which is what the filter's exclusion list means.
    const excludedColors = descriptor.excludeColors;
    if (excludedColors !== undefined)
        filter.excludeColor =
            excludedColors.length === 1
                ? excludedColors[0]!
                : [...excludedColors];
    // CR 205.3 — "non-Aura enchantments": the negative subtype, 1:1.
    const excludedSubtypes = descriptor.excludeSubtypes;
    if (excludedSubtypes !== undefined)
        filter.excludeSubtype =
            excludedSubtypes.length === 1
                ? excludedSubtypes[0]!
                : [...excludedSubtypes];
    if (typeof mv?.max === "number") filter.manaValueAtMost = mv.max;
    // CR 111.1 — "tokens" / "nontoken creatures": the filter's `isToken`, the
    // instance's own token-ness, read 1:1 on the battlefield.
    if (descriptor.token === true) filter.isToken = true;
    if (descriptor.nontoken === true) filter.isToken = false;
    if (enteredThisTurn) filter.enteredThisTurn = true;
    // CR 508.1k — "attacking creatures": the live attacker role, the filter's
    // `isAttacking` 1:1. Blocking (and "attacking or blocking") has no sweep
    // field and refuses by name.
    if (descriptor.combatRole !== undefined) {
        if (
            descriptor.combatRole.length !== 1 ||
            descriptor.combatRole[0] !== "attacking"
        )
            return {
                ok: false,
                reason: 'only "attacking" is a combat role a sweep can name',
                fragment: "combatRole",
            };
        filter.isAttacking = true;
    }
    // CR 702.9a — "without flying": the exclusion the sweep filter names 1:1.
    if (descriptor.excludeAbility !== undefined)
        filter.excludeAbility = descriptor.excludeAbility;
    // CR 702.9a — "with flying": the requirement, the filter's `hasAbility`
    // 1:1 (read off the live abilities, so a granted keyword counts).
    if (descriptor.requireAbility !== undefined)
        filter.hasAbility = descriptor.requireAbility;
    const select: PermanentSweepSelector = {
        set: "permanents",
        zone: "battlefield",
        ...(descriptor.controller === "you"
            ? { controller: "controller" as const }
            : {}),
        ...(Object.keys(filter).length > 0 ? { filter } : {}),
        ...(other || descriptor.excludeSource === true
            ? { excludeSource: true }
            : {}),
    };
    return { ok: true, value: select };
}

/**
 * `"all <plural descriptor>"`, `"all other <plural descriptor>"`,
 * `"each <singular descriptor>"`, read as one mass subject.
 *
 * All-consuming: the determiner, the optional "other" and the mana-value bound
 * are peeled off the span whole, and the remainder is the descriptor's to read
 * or refuse.
 */
function readMassSubject(
    allowKeywordQualifier: boolean
): (span: string, ctx: unknown) => RuleResult<MassSubjectIR> {
    return (span, ctx) => {
        let determiner: "all" | "each";
        let other = false;
        let rest: string;
        if (span.startsWith("all other ")) {
            determiner = "all";
            other = true;
            rest = span.slice("all other ".length);
        } else if (span.startsWith("all ")) {
            determiner = "all";
            rest = span.slice("all ".length);
        } else if (span.startsWith("each ")) {
            determiner = "each";
            rest = span.slice("each ".length);
        } else {
            return fail('a mass subject opens with "all" or "each"', span);
        }
        const bounded = MANA_VALUE_AT_MOST_X.test(rest);
        if (bounded) rest = rest.replace(MANA_VALUE_AT_MOST_X, "");
        // CR 122.1 — the counter kind is a printed word; the object counted
        // must be the ability's own source, the only "this <noun>" there is.
        const counted = rest.match(MANA_VALUE_EQUALS_SOURCE_COUNTERS);
        if (counted !== null) {
            if (!isSelfPhrase(counted[2]!))
                return fail(
                    `"${counted[2]}" is not the source of the ability`,
                    span
                );
            rest = rest.replace(MANA_VALUE_EQUALS_SOURCE_COUNTERS, "");
        }
        // CR 107.1c — the nomination's number; one mana-value bound per span.
        const chosen = MANA_VALUE_EQUALS_CHOSEN_NUMBER.test(rest);
        if (chosen) {
            if (bounded || counted !== null)
                return fail("a sweep names one mana-value bound", span);
            rest = rest.replace(MANA_VALUE_EQUALS_CHOSEN_NUMBER, "");
        }
        const entered = ENTERED_THIS_TURN.test(rest);
        if (entered) rest = rest.replace(ENTERED_THIS_TURN, "");
        const descriptor = descriptorRule.run(
            conjunctionToDisjunction(rest),
            ctx
        );
        if (!descriptor.ok) return descriptor;
        const plural = descriptor.value.plural === true;
        if (determiner === "all" && !plural)
            return fail('"all" is followed by a plural noun', span);
        if (determiner === "each" && plural)
            return fail('"each" is followed by a singular noun', span);
        // A noun LIST — commas, "and" or "or" — is a union of its members.
        const selector = sweepSelector(
            descriptor.value,
            other,
            /, | and | or /.test(rest),
            allowKeywordQualifier,
            entered
        );
        if (!selector.ok) return fail(selector.reason, selector.fragment);
        // Written onto the selector itself, so every sentence that sweeps it
        // carries the bound; the assembly proves the binding exists.
        const select: PermanentSweepSelector = chosen
            ? {
                  ...selector.value,
                  filter: {
                      ...selector.value.filter,
                      manaValueEquals: { ref: CHOSEN_NUMBER_BINDING },
                  },
              }
            : selector.value;
        return ok({
            select,
            manaValueAtMostX: bounded,
            ...(counted !== null
                ? { manaValueEqualsSourceCounters: counted[1]! }
                : {}),
            ...(chosen ? { manaValueEqualsChosenNumber: true as const } : {}),
        });
    };
}

export const massSubjectRule: Rule<MassSubjectIR> = subGrammar(
    MASS_SUBJECT,
    rule(MASS_SUBJECT, readMassSubject(false))
);

/** CR 120.3 — the creature-and-planeswalker damage recipient, one exact phrase. */
const EACH_CREATURE_AND_EACH_PLANESWALKER =
    "each creature and each planeswalker";

const EACH_CREATURE_YOUR_OPPONENTS_CONTROL =
    "each creature your opponents control";

/** " target opponent controls" — the announced-opponent controller qualifier. */
const TARGET_OPPONENT_CONTROLS = / target opponent controls$/;

/**
 * CR 120.3 — the creature sweep a DAMAGE verb names as its recipient:
 * "each creature" (Pyroclasm), "each creature without <keyword>" (Earthquake,
 * CR 702.9a), "each creature with <keyword>" (Needle Storm) or "each creature
 * target opponent controls" (Simoon, CR 109.5).
 * A sibling of {@link massSubjectRule}, not a widening of it: the general rule
 * keeps refusing a bare "each creature", a keyword exclusion and an opponent's
 * battlefield for every other verb (a destroy or pump sweep has no fixture for
 * them), and this one reads only the "each creature" opening, so "each
 * artifact" or "all creatures" stay forms nobody has shown this grammar.
 *
 * The announced opponent is the lowering's to allocate (like
 * `targetPlayerControls`): the selector built here carries no controller, and
 * the keyword exclusion and the opponent qualifier are mutually exclusive —
 * no card prints both.
 */
export const creatureSweepRecipientRule: Rule<MassSubjectIR> = subGrammar(
    MASS_SUBJECT,
    rule(MASS_SUBJECT, (span, ctx) => {
        // CR 120.3 + CR 120.3c — "each creature and each planeswalker" (Storm's
        // Wrath): ONE sweep over every permanent that is a creature or a
        // planeswalker, each dealt the whole amount. Read as one exact phrase:
        // the descriptor reader has no "each X and each Y" coordination, and
        // a narrowed half ("… without flying", "… you don't control") is a
        // scope question no fixture answers, so it stays refused.
        if (span === EACH_CREATURE_AND_EACH_PLANESWALKER)
            return ok({
                select: {
                    set: "permanents" as const,
                    zone: "battlefield" as const,
                    filter: {
                        type: ["Creature", "Planeswalker"] satisfies CardType[],
                    },
                },
                manaValueAtMostX: false,
            });
        // CR 109.5 + CR 102.2 + CR 120.3 — "each creature your opponents
        // control" (Blazing Volley, Iroh's Demonstration): the creature sweep
        // over the opponents' battlefield. "Your" is the ability's controller
        // and its opponents are the other seats, so the selector is the plain
        // creature sweep with `controller: "opponent"` — no announced
        // opponent, unlike "each creature target opponent controls". Read as
        // one exact phrase: a keyword qualifier beside it is a scope no
        // fixture answers and stays refused.
        if (span === EACH_CREATURE_YOUR_OPPONENTS_CONTROL)
            return ok({
                select: {
                    set: "permanents" as const,
                    zone: "battlefield" as const,
                    filter: { type: "Creature" as const },
                    controller: "opponent" as const,
                },
                manaValueAtMostX: false,
            });
        const targeted = TARGET_OPPONENT_CONTROLS.test(span);
        const head = targeted
            ? span.replace(TARGET_OPPONENT_CONTROLS, "")
            : span;
        const mass = readMassSubject(true)(head, ctx);
        if (!mass.ok) return mass;
        const filter = mass.value.select.filter;
        const bareCreature =
            head === "each creature" &&
            filter?.type === "Creature" &&
            Object.keys(filter).length === 1;
        const keywordExcluded =
            filter?.excludeAbility !== undefined &&
            filter.type === "Creature" &&
            !targeted;
        // CR 702.9a — "each creature with flying" (Needle Storm, Hurricane):
        // the requirement twin of the exclusion, read on the bare creature
        // noun only — another qualifier beside it is a scope no fixture
        // answers.
        const keywordRequired =
            filter?.hasAbility !== undefined &&
            filter.type === "Creature" &&
            Object.keys(filter).length === 2 &&
            mass.value.select.controller === undefined &&
            !targeted;
        // CR 205.3 + CR 205.3m — "each non-Dragon creature" (Breath Weapon,
        // Fiery Cannonade): the creature sweep minus one creature type, the
        // descriptor's own "non-<subtype>" read. The exclusion reads the
        // creature's subtypes as they are, so a changeling (CR 702.73a, every
        // creature type) is a Dragon and is spared. Alone on the bare
        // creature noun: another qualifier beside it is a scope no fixture
        // answers.
        const subtypeExcluded =
            filter?.excludeSubtype !== undefined &&
            filter.type === "Creature" &&
            Object.keys(filter).length === 2 &&
            mass.value.select.controller === undefined &&
            !targeted;
        if (
            !head.startsWith("each ") ||
            !(
                bareCreature ||
                keywordExcluded ||
                keywordRequired ||
                subtypeExcluded
            )
        )
            return fail(
                'a damage sweep is "each creature", "each non-<subtype> creature", "each creature with[out] <keyword>" or "each creature target opponent controls"',
                span
            );
        if (!targeted) return mass;
        return ok({ ...mass.value, targetOpponentControls: true as const });
    })
);

/** " target player controls" — the announced-player controller qualifier. */
const TARGET_PLAYER_CONTROLS = / target player controls$/;

/**
 * A plural descriptor QUALIFIED by whose permanents it names, with no
 * determiner: "Creatures you control", "Zombie creatures you control",
 * "Creatures target player controls" (CR 109.5).
 *
 * This is the shape a group pump is printed in, and it is a fourth mass
 * subject beside the three determiners above — not a widening of them: the
 * qualifier is REQUIRED (bar a bare SUBTYPE group, "Goblin creatures get
 * +3/+0", whose subtype is the whole restriction, and a bare TOKEN group,
 * "Creature tokens get -2/-2", whose token-ness is). "Creatures get +1/+1" with no controller is a
 * different sentence (every creature on the battlefield) that nothing prints
 * and that a determiner-less rule would let through by omission, so the bare
 * plural is refused rather than read as "all".
 *
 * The span may open capitalised ("Zombie creatures you control get …" opens a
 * sentence, and "Zombie" is a CR 205.3 subtype whose capital carries meaning),
 * so the descriptor is tried lowercased first — the sentence-initial function
 * word — and as printed second.
 */
export const controlledPluralRule: Rule<MassSubjectIR> = subGrammar(
    MASS_SUBJECT,
    rule(MASS_SUBJECT, (span, ctx) => {
        const targeted = TARGET_PLAYER_CONTROLS.test(span);
        const noun = targeted ? span.replace(TARGET_PLAYER_CONTROLS, "") : span;
        const lower =
            noun.length === 0 ? noun : noun[0]!.toLowerCase() + noun.slice(1);
        const read = descriptorRule.run(conjunctionToDisjunction(lower), ctx);
        const descriptor = read.ok
            ? read
            : descriptorRule.run(conjunctionToDisjunction(noun), ctx);
        if (!descriptor.ok) return descriptor;
        if (descriptor.value.plural !== true)
            return fail("a qualified mass subject is a plural noun", span);
        if (targeted) {
            if (descriptor.value.controller !== undefined)
                return fail("two controller clauses", span);
        } else if (descriptor.value.controller !== "you") {
            // CR 205.3 — a bare SUBTYPE group ("Goblin creatures get +3/+0")
            // names every permanent of that subtype, whoever controls it: the
            // subtype is the whole restriction, so the omission of a
            // controller is the sentence's meaning and not a gap in it. A bare
            // plural with NO subtype ("Creatures get +1/+1") is still refused.
            const bareSubtypeGroup =
                descriptor.value.controller === undefined &&
                descriptor.value.subtypes !== undefined;
            // CR 201.5 — "Other creatures get -2/-2" is every creature but the
            // source: the exclusion is the sentence's own restriction.
            const everythingButSource =
                descriptor.value.controller === undefined &&
                descriptor.value.excludeSource === true;
            // CR 111.1 — "Creature tokens get -2/-2" is every creature token
            // on the battlefield: token-ness is the restriction, as a subtype
            // is above.
            const bareTokenGroup =
                descriptor.value.controller === undefined &&
                descriptor.value.token === true;
            if (!bareSubtypeGroup && !everythingButSource && !bareTokenGroup)
                return fail(
                    'a plural subject without "all" names whose permanents: "you control", "target player controls" or a subtype',
                    span
                );
        }
        // CR 508.1k — "Other attacking creatures gain …" (Cecil, Redeemed
        // Paladin): the qualified plural is the one site whose fixture names
        // the attacker role.
        const selector = sweepSelector(
            descriptor.value,
            false,
            /, | and | or /.test(noun),
            false,
            false,
            true
        );
        if (!selector.ok) return fail(selector.reason, selector.fragment);
        return ok({
            select: selector.value,
            manaValueAtMostX: false,
            ...(targeted ? { targetPlayerControls: true as const } : {}),
        });
    })
);

/** " your opponents control" — the opponents' battlefield, plural. */
const YOUR_OPPONENTS_CONTROL = / your opponents control$/;

/**
 * CR 109.5 + CR 102.2 — "Permanents your opponents control", "Creatures your
 * opponents control": a plural descriptor qualified by the opponents' side of
 * the battlefield, the sweep `controller: "opponent"` selects. "Your" is the
 * ability's controller (CR 109.5), and in a two-player game that player's
 * opponent is the other player (CR 102.2), so the set is one battlefield.
 *
 * A sibling of {@link controlledPluralRule}, NOT a qualifier it reads: only a
 * caller with a fixture for the opponents' side routes here, so the group
 * pump ("Creatures your opponents control get -1/-1 until end of turn") and
 * every other reader of the plain group subject keep refusing the phrase.
 * The noun before the qualifier must carry no controller of its own.
 */
export const opponentsPluralRule: Rule<MassSubjectIR> = subGrammar(
    MASS_SUBJECT,
    rule(MASS_SUBJECT, (span, ctx) => {
        if (!YOUR_OPPONENTS_CONTROL.test(span))
            return fail(
                'an opponents\' group ends "your opponents control"',
                span
            );
        const noun = span.replace(YOUR_OPPONENTS_CONTROL, "");
        const lower =
            noun.length === 0 ? noun : noun[0]!.toLowerCase() + noun.slice(1);
        const descriptor = descriptorRule.run(
            conjunctionToDisjunction(lower),
            ctx
        );
        if (!descriptor.ok) return descriptor;
        if (descriptor.value.plural !== true)
            return fail("a qualified mass subject is a plural noun", span);
        if (descriptor.value.controller !== undefined)
            return fail("two controller clauses", span);
        if (descriptor.value.excludeSource === true)
            return fail("the source is never an opponent's permanent", span);
        const selector = sweepSelector(
            descriptor.value,
            false,
            /, | and | or /.test(noun),
            false
        );
        if (!selector.ok) return fail(selector.reason, selector.fragment);
        return ok({
            select: { ...selector.value, controller: "opponent" as const },
            manaValueAtMostX: false,
        });
    })
);
