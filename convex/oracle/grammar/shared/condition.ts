/**
 * Shared sub-grammar: CONDITION — the intervening-if clause on a trigger
 * (CR 603.4), "…, if you control a Goblin, …".
 *
 * "Dropped intervening-if" is a named competitor misparse: the ability still
 * triggers, so nothing looks broken until the game state quietly diverges. The
 * fail-closed half of that rule is what this file is — a condition phrase the
 * grammar cannot read fails the LINE, so the trigger is never emitted without
 * its gate.
 *
 * ── Why v1 knows exactly one condition ─────────────────────────────────────
 *
 * The corpus measurement behind #2698 is the whole argument: of the trigger
 * lines carrying an intervening-if, 1,113 cards sit behind 1,086 DISTINCT
 * condition fragments — an almost perfectly flat tail, where "if this land is
 * tapped" (5 cards) is near the TOP. There is no head to this distribution, so
 * a vocabulary sized to it would be a hundred one-card rules, each a fresh
 * chance to misread a clause. `controls` is the one shape that repeats across
 * unrelated cards, and the next member is earned by a fragment count rather
 * than by anticipation — the same rule an Effect Op earns its registry row by
 * (ADR 0045).
 */

import {
    fail,
    ok,
    rule,
    type Rule,
    type RuleContext,
    type RuleResult,
    subGrammar,
} from "../../rule";
import { readManaCost } from "../../manaCost";
import { SELF_MARKER } from "../../normalize";
import { castProvenanceRule, opensCastProvenance } from "./castProvenance";
import { isSelfPhrase } from "./cost";
import { readNumberWord } from "./quantity";
import { SPELL_SUBTYPES } from "./subtypes";
import {
    type DescriptorIR,
    descriptorRule,
    permanentFilterFromDescriptor,
} from "./targetFilter";
import type { CastProvenanceTest } from "../../../cards/castProvenance";
import type { PermanentFilter } from "../../../cards/filters";
import type { CardType, ManaCost } from "../../../cards/types";

export const CONDITION = "condition";

/**
 * A condition, in the sentence's own vocabulary.
 *
 * `atLeast` rather than a bare boolean because CR 603.4 conditions count
 * ("if you control two or more Goblins"); this shape is the singular
 * article's reading, and the plural one ({@link CountedControlsIR}) keeps the
 * same field beside the subject it names.
 */
export type ConditionIR = {
    readonly kind: "controls";
    readonly filter: PermanentFilter;
    readonly atLeast: number;
};

/**
 * CR 603.4 — whose permanents a trigger-site "controls no" count reads:
 * `you` (CR 109.5, the ability's controller), `defending-player` (CR 506.2,
 * the attack trigger's defending player — lowering refuses it behind any other
 * head), `your-opponents` (CR 102.2, every one of them at once), `a-player`
 * (any one player in the game, CR 102.1) and `chosen-player` (the player the
 * source chose as it entered, CR 614.12a).
 */
export type ControlsSubjectIR =
    | "you"
    | "defending-player"
    | "your-opponents"
    | "a-player"
    | "chosen-player";

/**
 * CR 603.4 — "if <player> control(s) no <descriptor>": the `controls` count
 * read from the other end. The count is the same field as
 * {@link ConditionIR}'s; `atMost` rather than `atLeast` is the comparison, so
 * "none" is `atMost: 0` and never a boolean beside the count.
 */
export type ControlsAtMostIR = {
    readonly kind: "controls";
    readonly player: ControlsSubjectIR;
    readonly filter: PermanentFilter;
    readonly atMost: number;
};

/**
 * CR 603.4 / CR 603.8 + CR 402.1 — "you control no <descriptor> and have no
 * cards in hand": two states that must hold at the same check. The one pair
 * the corpus joins this way; the hand count is read only as its second half.
 */
export type ControlsNoneAndEmptyHandIR = {
    readonly kind: "all-of";
    readonly conditions: readonly [
        ControlsAtMostIR,
        { readonly kind: "hand-count"; readonly atMost: 0 },
    ];
};

/**
 * CR 603.8 + CR 105.2 — "the chosen color isn't the most common color among
 * <descriptor> the chosen player controls or is tied for most common": the
 * colour the source chose as it entered (CR 614.12a) does not outnumber every
 * other colour among the chosen player's matching permanents. A state, never
 * an "if" clause: only {@link readChosenColorNotMostCommonClause} makes one.
 */
export type ChosenColorNotMostCommonIR = {
    readonly kind: "chosen-color-not-most-common";
    readonly player: "chosen-player";
    readonly filter: PermanentFilter;
};

/**
 * The conditions an intervening "if" reads (CR 603.4): `controls`, shared with
 * the resolution-time and static sites, plus the members that only make sense
 * on a trigger because they name the TRIGGERING player ("that player") — a
 * referent a static ability has no event to take from.
 */
export type TriggerConditionIR =
    | ConditionIR
    | ControlsAtMostIR
    | ControlsNoneAndEmptyHandIR
    | ChosenColorNotMostCommonIR
    | CountedControlsIR
    /**
     * CR 113.6b — "if this card is in your graveyard": the ability
     * functions only from the graveyard. Lowering reads it as the ability's
     * ZONE, so the trigger is scanned there at all, and as the condition
     * CR 603.4 checks again on resolution.
     *
     * `creatureCardAbove` — "…with a creature card directly above it"
     * (CR 404.2, the pile keeps its order): the zone PLUS a board-state
     * predicate on the pile, which lowering carries as a condition.
     */
    | {
          readonly kind: "self-in-graveyard";
          readonly creatureCardAbove?: true;
      }
    /**
     * CR 305.6 — "if there are four or more basic land types among lands
     * that player controls" (Mask of Intolerance, issue #4127). "that
     * player" is anaphora: lowering binds it to the head's named player, or
     * refuses the line.
     */
    | {
          readonly kind: "basic-land-types";
          readonly player: "that-player";
          readonly atLeast: number;
      }
    /**
     * CR 603.4 + CR 402.1 — "if that player has one or fewer cards in hand":
     * the hand size of the player the head names, at most `atMost`. "that
     * player" is anaphora: lowering binds it to the head's named player, or
     * refuses the line.
     */
    | {
          readonly kind: "hand-count";
          readonly player: "that-player";
          readonly atMost: number;
      }
    /**
     * CR 702.33e + CR 702.33f — "if it was kicked with its {R} kicker": the
     * permanent the trigger is printed on came from a spell whose NAMED kicker
     * was paid. Lowering resolves the printed cost to the card's kicker id.
     */
    | { readonly kind: "kicked-permanent"; readonly kicked: KickedRefIR }
    /**
     * CR 205.1a + CR 603.4 — "if this permanent is an enchantment": the
     * source's CURRENT card types, re-read as the trigger would trigger and
     * as it resolves (a permanent that already became a creature has lost the
     * type, so the second firing is gated out). "if {self} is a creature" is
     * the same question about the other type the corpus prints there.
     */
    | {
          readonly kind: "self-has-type";
          readonly type: "Enchantment" | "Creature";
      }
    /**
     * CR 603.4 — "if it's on the battlefield": the source named by its zone,
     * re-read as the trigger resolves. A permanent that left the battlefield
     * with the ability on the stack makes the intervening-if false.
     */
    | { readonly kind: "self-on-battlefield" }
    /**
     * CR 122.1 + CR 603.4 — "if {self} has counters on it" (`self`, the
     * source's live counters) / "if it had counters on it" (`departed`, the
     * object whose departure fired the head, read as last-known information,
     * CR 603.10a): a counter of ANY kind. The lowering confirms a departure
     * head for `departed`.
     */
    | { readonly kind: "has-counters"; readonly object: "self" | "departed" }
    /**
     * CR 726.1 + CR 603.4 — "if you're the monarch": the ability's controller
     * holds the monarch designation, re-read as the trigger resolves.
     */
    | { readonly kind: "you-are-monarch" }
    /**
     * CR 702.178a — the "Max speed —" head of a triggered ability, a keyword
     * rather than an ability word. Printed in front of the ability, never as an
     * "if" clause, so `labelledTriggeredBody` is the only rule that makes one.
     */
    | { readonly kind: "you-have-max-speed" }
    /** CR 603.4 — "if an opponent controls more lands than you". */
    | ComparativeControlsIR
    /**
     * CR 603.4 — "if you haven't added mana with this ability this turn": THIS
     * ability has not added mana this turn. Lowering reads it as the source's
     * per-turn record of the abilities whose resolution added mana, never as a
     * count of triggerings: a resolution that added none spends nothing.
     */
    | { readonly kind: "no-mana-added-by-this-ability-this-turn" }
    /**
     * CR 601.2h + CR 603.4 — "if no mana was spent to cast it": "it" is the
     * spell a cast head introduced, so lowering refuses it behind any other
     * head. `colored` is "no colored mana" (CR 105.1).
     */
    | { readonly kind: "no-mana-spent-to-cast"; readonly colored?: true }
    /**
     * CR 603.4 + CR 400.7d — "if you cast it", "if it was cast", "if it
     * wasn't cast", "if you didn't cast it from your hand": "it" is the one
     * permanent an "enters" head introduced, the source or another, so
     * lowering refuses it behind any other head.
     */
    | { readonly kind: "was-cast"; readonly test: CastProvenanceTest }
    /**
     * CR 603.4 + CR 601.2a — "if they entered or were cast from a graveyard":
     * "they" are the permanents a "one or more … enter" head introduced, so
     * lowering refuses it behind any other head.
     *
     * `graveyard: "yours"` is "if it entered from your graveyard or you cast
     * it from your graveyard": "it" is the ONE permanent an "enters" head
     * introduced, the source or another, and the graveyard is the ability
     * controller's.
     */
    | {
          readonly kind: "entered-or-cast-from-graveyard";
          readonly graveyard?: "yours";
      }
    /**
     * CR 603.4 + CR 109.5 — "if a card left your graveyard this turn": any
     * card, out of the ability controller's graveyard, to any zone. It names
     * nothing the head introduced, so any head may carry it.
     */
    | { readonly kind: "card-left-your-graveyard-this-turn" }
    /**
     * CR 603.4 + CR 121.1 — "if you've drawn more than one card this turn",
     * "if you've drawn three or more cards this turn": a count over the
     * ability controller's draws this turn, re-read as the trigger resolves.
     */
    | CardsDrawnThisTurnIR
    /**
     * CR 603.4 + CR 601.2i — "if you've cast a noncreature spell this turn": a
     * count over the spells the ability's controller cast this turn that do
     * not have `excludeType`, re-read as the trigger resolves.
     */
    | {
          readonly kind: "spells-cast-this-turn";
          readonly atLeast: 1;
          readonly excludeType: "Creature";
      }
    /**
     * CR 603.4 + CR 509.3b — "if at least one other Wall creature is blocking
     * that creature and no non-Wall creatures are blocking that creature":
     * "that creature" is the attacker a "this creature blocks a creature" head
     * introduced, so lowering refuses it behind any other head.
     */
    | {
          readonly kind: "attacker-blocked-only-by";
          readonly filter: PermanentFilter;
          readonly othersAtLeast: number;
      }
    /**
     * CR 603.4 + CR 701.21a — "if it wasn't sacrificed": "it" is the permanent
     * a "put into a graveyard from the battlefield" head introduced, so
     * lowering refuses it behind any other head.
     */
    | { readonly kind: "departed-not-sacrificed" }
    /**
     * CR 603.4 + CR 111.1 — "if it isn't a token": "it" is the creature a
     * "dies" head introduced, so lowering refuses it behind any other head.
     */
    | { readonly kind: "departed-not-token" }
    /**
     * CR 603.4 — "if this creature attacked or blocked this combat": the
     * source's own part in the combat just fought, so lowering refuses it
     * behind any head but the end of that combat.
     */
    | { readonly kind: "self-attacked-or-blocked-this-combat" }
    /**
     * CR 603.4 — "if this creature didn't attack this turn": the source's own
     * record of the turn so far, so any head may carry it.
     */
    | { readonly kind: "self-did-not-attack-this-turn" }
    /**
     * CR 120.3 + CR 603.4 — "if this creature dealt damage to an opponent this
     * turn": the source's own record of the turn so far, so any head may carry
     * it.
     */
    | { readonly kind: "self-dealt-damage-to-opponent-this-turn" }
    /**
     * CR 119.3 + CR 603.4 — "if you gained or lost life this turn", "if you
     * gained and lost life this turn", "if an opponent lost life this turn":
     * the per-turn life tallies of the ability's controller or of any one of
     * its opponents, re-read as the trigger resolves.
     */
    | LifeChangedThisTurnIR
    /**
     * CR 603.4 + CR 404.1 — "if there are seven or more cards in your
     * graveyard" (Threshold, an ability word, CR 207.2c): a count over the
     * ability controller's graveyard, re-read as the trigger resolves.
     */
    | GraveyardCountIR;

/** CR 121.1 + CR 603.4 — see {@link TriggerConditionIR}. */
export type CardsDrawnThisTurnIR = {
    readonly kind: "cards-drawn-this-turn";
    readonly atLeast: number;
};

/** CR 119.3 — which per-turn life tally a condition reads. */
export type LifeChangeDirectionIR = "gained" | "lost";

/** CR 119.3 + CR 603.4 — see {@link TriggerConditionIR}. */
export type LifeChangedThisTurnIR = {
    readonly kind: "life-changed-this-turn";
    readonly player: "you" | "opponent";
    readonly directions: readonly LifeChangeDirectionIR[];
    readonly combine: "any" | "all";
    /** "3 or more life": absent is any change at all. */
    readonly atLeast?: number;
};

const YOU_GAINED_LIFE: LifeChangedThisTurnIR = {
    kind: "life-changed-this-turn",
    player: "you",
    directions: ["gained"],
    combine: "any",
};

const OPPONENT_LOST_LIFE: LifeChangedThisTurnIR = {
    kind: "life-changed-this-turn",
    player: "opponent",
    directions: ["lost"],
    combine: "any",
};

/**
 * CR 119.3 — the exact life-tally phrases the corpus prints after a trigger
 * head. An exact table, not a pattern over "<player> gained/lost life": "if a
 * player lost life this turn", "if you lost life this turn" and "if an
 * opponent gained life this turn" are other phrases, refused until a card
 * earns their row.
 */
const LIFE_CHANGED_THIS_TURN: ReadonlyMap<string, LifeChangedThisTurnIR> =
    new Map<string, LifeChangedThisTurnIR>([
        [
            "you gained or lost life this turn",
            {
                kind: "life-changed-this-turn",
                player: "you",
                directions: ["gained", "lost"],
                combine: "any",
            },
        ],
        [
            "you gained and lost life this turn",
            {
                kind: "life-changed-this-turn",
                player: "you",
                directions: ["gained", "lost"],
                combine: "all",
            },
        ],
        ["you gained life this turn", YOU_GAINED_LIFE],
        ["an opponent lost life this turn", OPPONENT_LOST_LIFE],
    ]);

const LIFE_AMOUNT_THIS_TURN =
    /^(you gained|you've gained|an opponent lost) (\d+) or more life this turn$/;

/**
 * CR 119.3 — the intervening-if over a life tally: one phrase of the table, or
 * "you gained 3 or more life this turn" / "an opponent lost 3 or more life
 * this turn" (a Case prints "you've gained", CR 720.3a), an amount the total gained or lost must reach. The corpus
 * prints the amount as a numeral from two up. `null` when the clause is
 * neither.
 */
function readLifeChangedThisTurn(clause: string): LifeChangedThisTurnIR | null {
    const phrase = LIFE_CHANGED_THIS_TURN.get(clause);
    if (phrase !== undefined) return phrase;
    const match = clause.match(LIFE_AMOUNT_THIS_TURN);
    if (match === null) return null;
    const atLeast = Number(match[2]);
    if (atLeast < 2) return null;
    return {
        ...(match[1] === "an opponent lost"
            ? OPPONENT_LOST_LIFE
            : YOU_GAINED_LIFE),
        atLeast,
    };
}

/** CR 119.3 — the life-tally phrases behind a static's "as long as". The
 *  tense follows the ability: "you've lost life", but "you gained life" and
 *  "an opponent lost life". Exact, like the table above. */
const LIFE_CHANGED_AS_LONG_AS: ReadonlyMap<string, LifeChangedThisTurnIR> =
    new Map<string, LifeChangedThisTurnIR>([
        ["you gained life this turn", YOU_GAINED_LIFE],
        ["you've gained life this turn", YOU_GAINED_LIFE],
        [
            "you've lost life this turn",
            { ...YOU_GAINED_LIFE, directions: ["lost"] },
        ],
        ["an opponent lost life this turn", OPPONENT_LOST_LIFE],
    ]);

export const lifeChangedAsLongAsRule: Rule<LifeChangedThisTurnIR> = rule(
    "life changed this turn",
    (span) => {
        const condition = LIFE_CHANGED_AS_LONG_AS.get(span);
        return condition === undefined
            ? fail("not a life-this-turn condition", span)
            : ok(condition);
    }
);

/**
 * CR 109.5 + CR 603.4 — "an opponent controls more lands than you": a strict
 * COMPARISON of two players' permanent counts, not a threshold.
 *
 * `subject` is the player whose count must be the larger; `than` is what it is
 * measured against. `you` is the ability's controller; `each-other-player`
 * means strictly more than EVERY other player, so a tie for the most fails.
 * `that-player` is anaphora, bound by lowering to the head's named player or
 * refused.
 */
export type ComparativeControlsIR = {
    readonly kind: "controls-more";
    readonly subject: "opponent" | "that-player" | "any-player";
    readonly than: "you" | "each-other-player";
    readonly filter: PermanentFilter;
};

const ARTICLES: readonly string[] = ["a ", "an "];

/** `"you haven't added mana with this ability this turn"` (CR 603.2h). */
const NO_MANA_ADDED_BY_THIS_ABILITY =
    /^you haven't added mana with this ability this turn$/;

/** `"no mana was spent to cast it"` / `"no colored mana was spent to cast it"`
 *  (CR 601.2h) — "it" only: "this spell" names the source, a different
 *  referent no cast head here introduces. One named colour, or colourless, is
 *  a question the condition does not hold. */
const NO_MANA_SPENT_TO_CAST = /^no (colored )?mana was spent to cast it$/;

/** `"they entered or were cast from a graveyard"` (CR 603.4) — both halves
 *  and any graveyard: one half alone, or "your graveyard", is a narrower
 *  reading the condition does not hold. */
const ENTERED_OR_CAST_FROM_GRAVEYARD =
    /^they entered or were cast from a graveyard$/;

/** `"it entered from your graveyard or you cast it from your graveyard"`
 *  (CR 603.4) — both halves, "your" on each: "a graveyard", or "your hand" on
 *  the cast half, is a different question. */
const ENTERED_OR_CAST_FROM_YOUR_GRAVEYARD =
    /^it entered from your graveyard or you cast it from your graveyard$/;

/** `"a card left your graveyard this turn"` (CR 603.4) — the bare article
 *  only: "a creature card" and "three or more cards" ask what the engine's
 *  untyped tally and this condition do not hold. */
const CARD_LEFT_YOUR_GRAVEYARD = /^a card left your graveyard this turn$/;

/** `"you've cast a noncreature spell this turn"` (CR 603.4) — the controller's
 *  own spells, one or more of them: "another spell", "an instant or sorcery
 *  spell" and a counted form are other questions. */
const NONCREATURE_SPELL_CAST = /^you've cast a noncreature spell this turn$/;

/** `"at least one other Wall creature is blocking that creature and no
 *  non-Wall creatures are blocking that creature"` (CR 603.4) — one creature
 *  type, named by both halves: the second is the complement of the first, so
 *  one filter says the whole clause. */
const ATTACKER_BLOCKED_ONLY_BY =
    /^at least one other (\S+) creature is blocking that creature and no non-\1 creatures are blocking that creature$/;

/** `"it wasn't sacrificed"` (CR 701.21a) — the one cause the corpus rules
 *  out: "it was sacrificed" and "it wasn't destroyed" are other questions. */
const DEPARTED_NOT_SACRIFICED = /^it wasn't sacrificed$/;

/** `"it isn't a token"` / `"it's not a token"` (CR 111.1) — the two
 *  printed spellings, "it" only: "this creature isn't a token" and "it was
 *  a token" are other questions. */
const DEPARTED_NOT_TOKEN = /^it(?: isn't|'s not) a token$/;

/**
 * CR 608.2h — an intervening-if whose subject IS the source ("if this
 * creature didn't attack this turn, IT deals …") names that object, so a
 * pronoun opening the body is the source whatever the head names.
 */
export function conditionNamesSource(
    condition: TriggerConditionIR | undefined
): boolean {
    return (
        condition?.kind === "self-did-not-attack-this-turn" ||
        condition?.kind === "self-dealt-damage-to-opponent-this-turn"
    );
}

/** `"this creature attacked or blocked this combat"` (CR 603.4) — both
 *  halves, the source named by itself: "attacked this combat" alone and
 *  "this turn" are other questions. */
const SELF_ATTACKED_OR_BLOCKED = /^(.+) attacked or blocked this combat$/;

/** `"this creature didn't attack this turn"` (CR 603.4) — the source named
 *  by itself: "didn't attack or block" and "this combat" are other
 *  questions. */
const SELF_DID_NOT_ATTACK = /^(.+) didn't attack this turn$/;

/** `"this creature dealt damage to an opponent this turn"` (CR 120.3) — the
 *  source named by itself, an opponent as the victim: "a player", "combat
 *  damage" and "this combat" are other questions. */
const SELF_DEALT_DAMAGE_TO_OPPONENT =
    /^(.+) dealt damage to an opponent this turn$/;

/**
 * Filter clauses a controls clause refuses unless its SITE opts in.
 *
 * A live `CardInstanceState` carries no bare `supertypes` field (CR 205.4a
 * supertypes are printed-plus-mutations), so a site whose count does not
 * resolve them reads `[]` and a supertype clause matches NOTHING: "if you
 * control a legendary creature" would compile `ready` and never hold, the
 * class ADR 0105 exists to deny. The trigger gate counts through
 * `countControlledMatching`, which reads the live value, and the static
 * "an opponent controls" and enters-tapped clauses read it off the layer view;
 * they pass `supertypes: true`. Every other site refuses the clause.
 */
const UNEVALUABLE_FILTER_KEYS = [
    "supertypes",
    "excludeSupertypes",
] as const satisfies readonly (keyof PermanentFilter)[];

/**
 * `"if you control a Goblin"` (CR 603.4 / 109.5 — "you" is the ability's
 * controller).
 *
 * The controller relation lives in the CONDITION, not in the descriptor: the
 * clause already says "you control", so a descriptor that ALSO carried a
 * controller clause ("if you control a creature you control") would be a
 * phrase we have misread. `permanentFilterFromDescriptor` refuses a
 * `controller` field outright, which is exactly that check and is not repeated
 * here.
 */
export const conditionRule: Rule<TriggerConditionIR> = subGrammar(
    CONDITION,
    rule<TriggerConditionIR>(CONDITION, (span, ctx) => {
        const opener = "if ";
        if (!span.startsWith(opener))
            return fail("not a condition this grammar knows", span);
        const clause = span.slice(opener.length);
        const inGraveyard = clause.match(SELF_IN_GRAVEYARD);
        if (inGraveyard !== null)
            return isSelfPhrase(inGraveyard[1]!)
                ? ok({
                      kind: "self-in-graveyard" as const,
                      ...(inGraveyard[2] !== undefined
                          ? { creatureCardAbove: true as const }
                          : {}),
                  })
                : fail(`"${inGraveyard[1]}" is not the source itself`, span);
        const selfType = clause.match(SELF_HAS_TYPE);
        if (selfType !== null)
            return isSelfPhrase(selfType[1]!)
                ? ok({
                      kind: "self-has-type" as const,
                      type:
                          selfType[2] === "a creature"
                              ? ("Creature" as const)
                              : ("Enchantment" as const),
                  })
                : fail(`"${selfType[1]}" is not the source itself`, span);
        if (SELF_ON_BATTLEFIELD.test(clause))
            return ok({ kind: "self-on-battlefield" as const });
        if (YOU_ARE_MONARCH.test(clause))
            return ok({ kind: "you-are-monarch" as const });
        const selfCounters = clause.match(SELF_HAS_COUNTERS);
        if (selfCounters !== null)
            return isSelfPhrase(selfCounters[1]!)
                ? ok({ kind: "has-counters" as const, object: "self" as const })
                : fail(`"${selfCounters[1]}" is not the source itself`, span);
        if (DEPARTED_HAD_COUNTERS.test(clause))
            return ok({
                kind: "has-counters" as const,
                object: "departed" as const,
            });
        if (NO_MANA_ADDED_BY_THIS_ABILITY.test(clause))
            return ok({
                kind: "no-mana-added-by-this-ability-this-turn" as const,
            });
        const noManaSpent = clause.match(NO_MANA_SPENT_TO_CAST);
        if (noManaSpent !== null)
            return ok({
                kind: "no-mana-spent-to-cast" as const,
                ...(noManaSpent[1] ? { colored: true as const } : {}),
            });
        if (opensCastProvenance(clause)) {
            const test = castProvenanceRule.run(clause, ctx);
            return test.ok
                ? ok({ kind: "was-cast" as const, test: test.value })
                : test;
        }
        if (ENTERED_OR_CAST_FROM_GRAVEYARD.test(clause))
            return ok({ kind: "entered-or-cast-from-graveyard" as const });
        if (ENTERED_OR_CAST_FROM_YOUR_GRAVEYARD.test(clause))
            return ok({
                kind: "entered-or-cast-from-graveyard" as const,
                graveyard: "yours" as const,
            });
        if (CARD_LEFT_YOUR_GRAVEYARD.test(clause))
            return ok({ kind: "card-left-your-graveyard-this-turn" as const });
        if (CARDS_DRAWN_THIS_TURN.test(clause))
            return cardsDrawnThisTurnRule.run(clause, ctx);
        if (NONCREATURE_SPELL_CAST.test(clause))
            return ok({
                kind: "spells-cast-this-turn" as const,
                atLeast: 1 as const,
                excludeType: "Creature" as const,
            });
        if (DEPARTED_NOT_SACRIFICED.test(clause))
            return ok({ kind: "departed-not-sacrificed" as const });
        if (DEPARTED_NOT_TOKEN.test(clause))
            return ok({ kind: "departed-not-token" as const });
        const attackedOrBlocked = clause.match(SELF_ATTACKED_OR_BLOCKED);
        if (attackedOrBlocked !== null)
            return isSelfPhrase(attackedOrBlocked[1]!)
                ? ok({ kind: "self-attacked-or-blocked-this-combat" as const })
                : fail(
                      `"${attackedOrBlocked[1]}" is not the source itself`,
                      span
                  );
        const didNotAttack = clause.match(SELF_DID_NOT_ATTACK);
        if (didNotAttack !== null)
            return isSelfPhrase(didNotAttack[1]!)
                ? ok({ kind: "self-did-not-attack-this-turn" as const })
                : fail(`"${didNotAttack[1]}" is not the source itself`, span);
        const dealtToOpponent = clause.match(SELF_DEALT_DAMAGE_TO_OPPONENT);
        if (dealtToOpponent !== null)
            return isSelfPhrase(dealtToOpponent[1]!)
                ? ok({
                      kind: "self-dealt-damage-to-opponent-this-turn" as const,
                  })
                : fail(
                      `"${dealtToOpponent[1]}" is not the source itself`,
                      span
                  );
        const onlyBy = clause.match(ATTACKER_BLOCKED_ONLY_BY);
        if (onlyBy !== null) return readAttackerBlockedOnlyBy(onlyBy[1]!, ctx);
        const lifeChanged = readLifeChangedThisTurn(clause);
        if (lifeChanged !== null) return ok(lifeChanged);
        const domain = clause.match(BASIC_LAND_TYPES);
        if (domain !== null) return readBasicLandTypes(domain[1]!, span);
        const handAtMost = clause.match(THAT_PLAYER_HAND_AT_MOST);
        if (handAtMost !== null)
            return readThatPlayerHandAtMost(handAtMost[1]!, span);
        if (COMPARATIVE_CONTROLS.test(clause))
            return comparativeControlsRule.run(clause, ctx);
        if (AND_EMPTY_HAND.test(clause))
            return readControlsNoneAndEmptyHand(clause, span, ctx);
        const none = clause.match(CONTROLS_NONE);
        if (none !== null) return readControlsNone(none, span, ctx);
        if (GRAVEYARD_COUNT.test(clause))
            return graveyardCountRule.run(clause, ctx);
        const counted = countedConditionRule.run(clause, ctx);
        if (counted.ok) return counted;
        return triggerControlsRule.run(clause, ctx);
    }),
    // CR 603.4 — an intervening "if" clause opens with the word itself.
    (span) => /^if /i.test(span)
);

/**
 * CR 611.3a — "there are seven or more cards in your graveyard": a count over
 * the controller's graveyard (CR 404.1), the Threshold condition (CR 207.2c
 * names Threshold an ability word, so the word itself carries no rule).
 */
export type GraveyardCountIR = {
    readonly kind: "graveyard-count";
    readonly atLeast: number;
} & GraveyardKindIR;

/**
 * CR 404.1 — the kind of card a graveyard count reads ("creature cards",
 * "an Elf card"): only cards of one of `types`, or with one of `subtypes`,
 * are counted. Never both; neither is every card.
 */
export type GraveyardKindIR = {
    readonly types?: readonly CardType[];
    readonly subtypes?: readonly string[];
};

/**
 * CR 611.3a / 109.5 — "an opponent controls a nonbasic land": the `controls`
 * count over the permanents the source controller's opponents control.
 */
export type OpponentControlsIR = {
    readonly kind: "opponent-controls";
    readonly filter: PermanentFilter;
    readonly atLeast: number;
};

/**
 * CR 122.1 + CR 611.3a — "as long as this creature has a conqueror counter on
 * it": the source itself carries at least one counter of `counterType`.
 */
export type SourceHasCounterIR = {
    readonly kind: "source-has-counter";
    readonly counterType: string;
};

/** The conditions a static's "as long as" clause reads (CR 611.3a). */
export type StaticConditionIR =
    | ConditionIR
    | GraveyardCountIR
    | OpponentControlsIR
    | LifeChangedThisTurnIR
    | SourceHasCounterIR;

const GRAVEYARD_COUNT =
    /^there (?:are (\S+) or more (?:(.+) )?cards|is an? (.+) card) in your graveyard$/;

/**
 * `"there are seven or more cards in your graveyard"`, `"there are two or
 * more instant and/or sorcery cards in your graveyard"`, `"there is an Elf
 * card in your graveyard"` — a count over the controller's graveyard (CR
 * 404.1), of every card or of one kind (`readGraveyardKind`). "There is a"
 * is the same count at one, and names a kind: the bare "a card" is a form
 * nobody prints. "N or more" takes a number word from two up: "one or more"
 * is printed as "there is a", and a numeral is a form nobody prints.
 */
export const graveyardCountRule: Rule<GraveyardCountIR> = rule(
    "graveyard count",
    (span, ctx) => {
        const match = span.match(GRAVEYARD_COUNT);
        if (match === null)
            return fail("not a graveyard-count condition", span);
        const kindWords = match[2] ?? match[3];
        const kind: RuleResult<GraveyardKindIR> =
            kindWords === undefined
                ? ok({})
                : readGraveyardKind(kindWords, span, ctx);
        if (!kind.ok) return kind;
        if (match[1] === undefined)
            return ok({
                kind: "graveyard-count" as const,
                atLeast: 1,
                ...kind.value,
            });
        const atLeast = /^[a-z]+$/.test(match[1])
            ? readNumberWord(match[1])
            : null;
        if (atLeast === null || atLeast < 2)
            return fail(`"${match[1]}" is not a card-count threshold`, span);
        return ok({ kind: "graveyard-count" as const, atLeast, ...kind.value });
    }
);

/** CR 205.2a — "instant and/or sorcery": a card of either type. */
const TYPE_AND_OR_TYPE = /^([a-z]+) and\/or ([a-z]+)$/;

/**
 * CR 205.2a + CR 205.3 + CR 110.4a — the kind a graveyard count names: one
 * card type ("creature"), "permanent" (CR 110.4a's six types), two card types
 * joined by "and/or" (a card of either), or one subtype ("Elf", "Desert") —
 * a spell type ("Lesson", CR 205.3k) among them. Anything else ("historic",
 * "colorless creature", "nonland", a subtype pair) is refused.
 */
function readGraveyardKind(
    words: string,
    span: string,
    ctx: RuleContext
): RuleResult<GraveyardKindIR> {
    const pair = words.match(TYPE_AND_OR_TYPE);
    if (pair !== null) {
        const types: CardType[] = [];
        for (const word of [pair[1]!, pair[2]!]) {
            const one = readGraveyardKind(word, span, ctx);
            if (!one.ok) return one;
            const read = one.value.types ?? [];
            if (read.length !== 1)
                return fail(`"${word}" is not one card type`, span);
            types.push(...read);
        }
        return ok({ types });
    }
    if (SPELL_SUBTYPES.has(words)) return ok({ subtypes: [words] });
    const read = descriptorRule.run(`${words} card`, ctx);
    if (!read.ok) return fail(`"${words}" is not a kind of card`, span);
    const { types, subtypes, card, ...rest } = read.value;
    if (
        card !== true ||
        Object.keys(rest).length > 0 ||
        (types === undefined) === (subtypes === undefined) ||
        (subtypes !== undefined && subtypes.length !== 1)
    )
        return fail(`"${words}" is not a kind of card`, span);
    return ok(types !== undefined ? { types } : { subtypes: subtypes! });
}

/** A tally over your graveyard, by a number word from two up: "one or more"
 *  and a numeral are forms no threshold prints. */
function graveyardTallyRule(label: string, counted: string): Rule<number> {
    const form = new RegExp(
        `^there are ([a-z]+) or more ${counted} in your graveyard$`
    );
    return rule(label, (span) => {
        const match = span.match(form);
        if (match === null) return fail(`not a count of ${counted}`, span);
        const atLeast = readNumberWord(match[1]!);
        return atLeast === null || atLeast < 2
            ? fail(`"${match[1]}" is not a threshold`, span)
            : ok(atLeast);
    });
}

/** CR 205.2a — "there are four or more card types among cards in your
 *  graveyard" (Delirium, an ability word, CR 207.2c). "Permanent types" is a
 *  narrower set and no form of it. */
export const graveyardCardTypesRule: Rule<number> = graveyardTallyRule(
    "graveyard card types",
    "card types among cards"
);

/** CR 110.4a — "there are eight or more permanent cards in your graveyard"
 *  (Descend 8, an ability word, CR 207.2c). */
export const graveyardPermanentCardsRule: Rule<number> = graveyardTallyRule(
    "graveyard permanent cards",
    "permanent cards"
);

const CARDS_DRAWN_THIS_TURN =
    /^you've drawn (?:more than one card|(\S+) or more cards) this turn$/;

/**
 * `"you've drawn more than one card this turn"`, `"you've drawn three or more
 * cards this turn"` (CR 121.1) — the two spellings of one threshold. A number
 * word from two up: the corpus prints neither "one or more cards" nor a
 * numeral, and "more than" takes only "one card".
 */
export const cardsDrawnThisTurnRule: Rule<CardsDrawnThisTurnIR> = rule(
    "cards drawn this turn",
    (span) => {
        const match = span.match(CARDS_DRAWN_THIS_TURN);
        if (match === null)
            return fail("not a cards-drawn-this-turn condition", span);
        const word = match[1];
        const atLeast =
            word === undefined
                ? 2
                : /^[a-z]+$/.test(word)
                  ? readNumberWord(word)
                  : null;
        if (atLeast === null || atLeast < 2)
            return fail(`"${word}" is not a drawn-card threshold`, span);
        return ok({ kind: "cards-drawn-this-turn" as const, atLeast });
    }
);

/** CR 113.6b — the source named in the graveyard its controller owns. */
const SELF_IN_GRAVEYARD =
    /^(.+) is in your graveyard( with a creature card directly above it)?$/;

/**
 * CR 603.4 — the source named by its current type: "an enchantment" (the Opal
 * cycle) or "a creature" (a permanent that stops being one). A third type
 * waits for a card that prints it.
 */
const SELF_HAS_TYPE = /^(.+) is (an enchantment|a creature)$/;

/**
 * CR 603.4 — the source named by its zone. Only the pronoun the corpus prints
 * behind an ETB head ("When this Aura enters, if it's on the battlefield");
 * a named or typed subject waits for a card that prints it.
 */
const SELF_ON_BATTLEFIELD = /^it's on the battlefield$/;

/** CR 122.1 — "<this object> has counters on it": any kind. */
const SELF_HAS_COUNTERS = /^(.+) has counters on it$/;

/** CR 603.10a — "it had counters on it": the departed object, any kind. */
const DEPARTED_HAD_COUNTERS = /^it had counters on it$/;

/**
 * CR 726.1 — the monarch designation, held by "you" (CR 109.5, the ability's
 * controller). Only the positive form the corpus prints after a trigger head;
 * "if you aren't the monarch" / "if an opponent is the monarch" wait for a
 * card that prints them.
 */
const YOU_ARE_MONARCH = /^you're the monarch$/;

/** CR 305.6 — the domain count, over the triggering player's lands. */
const BASIC_LAND_TYPES =
    /^there are (\S+) or more basic land types among lands that player controls$/;

/** CR 402.1 — the triggering player's hand size, read from above. */
const THAT_PLAYER_HAND_AT_MOST =
    /^that player has (\S+) or fewer cards in hand$/;

/**
 * CR 603.4 — "you control no Goblins", "defending player controls no Walls",
 * "your opponents control no creatures", "a player controls no creatures",
 * "the chosen player controls no …": the subject, its verb (which must agree
 * with it), then a plural descriptor.
 */
const CONTROLS_NONE =
    /^(you|defending player|your opponents|a player|the chosen player) (control|controls) no (.+)$/;

/** CR 402.1 — "<zero count> and have no cards in hand": "have" takes the
 *  subject of the first half, and only "you" is read there. */
const AND_EMPTY_HAND = /^(you control no .+) and have no cards in hand$/;

const CONTROLS_NONE_SUBJECTS: ReadonlyMap<
    string,
    { readonly subject: ControlsSubjectIR; readonly verb: string }
> = new Map([
    ["you", { subject: "you", verb: "control" }],
    ["defending player", { subject: "defending-player", verb: "controls" }],
    ["your opponents", { subject: "your-opponents", verb: "control" }],
    ["a player", { subject: "a-player", verb: "controls" }],
    ["the chosen player", { subject: "chosen-player", verb: "controls" }],
]);

/** CR 105.4 + CR 614.12a — "<descriptor> of the chosen color": the colour the
 *  source chose as it entered, a narrowing the descriptor reader does not
 *  know, read off the descriptor's tail. "the chosen colors" and any other
 *  chosen quality are other choices and stay with the descriptor reader,
 *  which refuses them. */
const OF_THE_CHOSEN_COLOR = " of the chosen color";

/** CR 122.1 — "<descriptor> with phylactery counters on them": at least one
 *  counter of the ONE kind named, read off the descriptor's tail. */
const WITH_COUNTERS_ON_THEM = /^(.+) with ([a-z]+) counters on them$/;

/** Words the corpus could print in the kind's place that name no kind: read as
 *  one, they would match no counter and leave the zero count always true. */
const NOT_A_COUNTER_KIND: ReadonlySet<string> = new Set([
    "all",
    "any",
    "fewer",
    "more",
    "no",
    "other",
    "such",
    "the",
    "those",
]);

/** CR 122.1 — whether `word`, printed before "counter", names one kind: a P/T
 *  change ("+1/+1") or a single word that is no number and no quantifier. */
export function isCounterKind(word: string): boolean {
    return (
        /^(?:[a-z]+|[+-]\d+\/[+-]\d+)$/.test(word) &&
        !NOT_A_COUNTER_KIND.has(word) &&
        readNumberWord(word) === null
    );
}

/** CR 122.1 — "<the source> has N or more <kind> counters on it": the tally of
 *  one counter kind on the ability's own source. */
export interface SelfCounterThresholdIR {
    readonly counter: string;
    readonly atLeast: number;
}

/** The threshold `"four or more quest"` prints, or null when the number is no
 *  number word or the noun names no counter kind (CR 122.1). */
export function readSelfCounterThreshold(
    count: string,
    counter: string
): SelfCounterThresholdIR | null {
    const atLeast = readNumberWord(count);
    if (atLeast === null || atLeast < 1 || !isCounterKind(counter)) return null;
    return { counter, atLeast };
}

/** CR 201.5 — the exclusion that NAMES the source, so it means the same
 *  behind any head; a bare "other" does not. */
const OTHER_THAN_SOURCE = / other than /;

/** The counted noun with its counter clause taken off, or the reason the
 *  clause names no kind of counter ("no counters", "two counters"). */
function splitCounterClause(
    noun: string,
    span: string
): RuleResult<{ readonly noun: string; readonly counter?: string }> {
    const match = noun.match(WITH_COUNTERS_ON_THEM);
    if (match === null) return ok({ noun });
    const counter = match[2]!;
    if (!isCounterKind(counter))
        return fail(`"${counter}" is not a kind of counter`, span);
    return ok({ noun: match[1]!, counter });
}

/**
 * CR 205.3i — "Plains" is the land type spelled the same in both numbers, so
 * the descriptor reader, which marks a noun plural by its added "s", reads
 * "seven or more Plains" as singular. A clause that demands a plural noun
 * accepts one whose every subtype is number-invariant; any other singular
 * noun is still a phrase we have misread.
 */
const NUMBER_INVARIANT_SUBTYPES: ReadonlySet<string> = new Set(["Plains"]);

function readsPlural(descriptor: DescriptorIR): boolean {
    if (descriptor.plural === true) return true;
    const subtypes = descriptor.subtypes ?? [];
    return (
        subtypes.length > 0 &&
        subtypes.every((s) => NUMBER_INVARIANT_SUBTYPES.has(s))
    );
}

/**
 * CR 603.4 — the zero count. "no" takes a plural noun ("no Goblins"); a
 * singular one is not how the corpus prints the clause, so it is a phrase we
 * have misread. The descriptor is read exactly as the "a Goblin" form reads
 * its own ({@link controlledFilter}), so the two never disagree.
 */
function readControlsNone(
    match: RegExpMatchArray,
    span: string,
    ctx: RuleContext,
    /** `excludeSource: true` — "no OTHER creatures": only a state head opts
     *  in, where "other" can only mean the ability's source. Behind an
     *  intervening "if" it may mean the object the head introduced. */
    allow: { readonly excludeSource?: true } = {}
): RuleResult<ControlsAtMostIR> {
    const subject = CONTROLS_NONE_SUBJECTS.get(match[1]!)!;
    if (match[2] !== subject.verb)
        return fail(`"${match[1]} ${match[2]}" does not agree`, span);
    const counted = splitCounterClause(match[3]!, span);
    if (!counted.ok) return counted;
    const { counter } = counted.value;
    const chosenColor =
        counter === undefined &&
        counted.value.noun.endsWith(OF_THE_CHOSEN_COLOR);
    const noun = chosenColor
        ? counted.value.noun.slice(0, -OF_THE_CHOSEN_COLOR.length)
        : counted.value.noun;
    const descriptor = descriptorRule.run(noun, ctx);
    if (!descriptor.ok) return descriptor;
    if (!readsPlural(descriptor.value))
        return fail('"no" introduces a plural descriptor', span);
    const namesSource =
        subject.subject === "you" && OTHER_THAN_SOURCE.test(noun);
    const filter = controlledFilter(descriptor.value, span, {
        tapped: true,
        supertypes: true,
        ...(namesSource ? { excludeSource: true as const } : {}),
        ...allow,
    });
    if (!filter.ok) return filter;
    // CR 105.4 — "of the chosen color" beside a printed colour would ask for
    // a permanent of both, a phrase no card prints: refuse it.
    if (chosenColor && filter.value.colors !== undefined)
        return fail('"of the chosen color" beside a printed color', span);
    return ok({
        kind: "controls" as const,
        player: subject.subject,
        filter: {
            ...filter.value,
            ...(chosenColor ? { colorChosenBySource: true as const } : {}),
            ...(counter !== undefined ? { hasCounter: { type: counter } } : {}),
        },
        atMost: 0,
    });
}

/** CR 603.4 + CR 402.1 — the zero count and the empty hand, the first half
 *  read by {@link readControlsNone} as it is alone. */
function readControlsNoneAndEmptyHand(
    clause: string,
    span: string,
    ctx: RuleContext,
    allow: { readonly excludeSource?: true } = {}
): RuleResult<ControlsNoneAndEmptyHandIR> {
    const none = clause.match(AND_EMPTY_HAND)?.[1]?.match(CONTROLS_NONE);
    if (none === undefined || none === null)
        return fail('not a "controls no … and have no cards" clause', span);
    const count = readControlsNone(none, span, ctx, allow);
    if (!count.ok) return count;
    return ok({
        kind: "all-of" as const,
        conditions: [
            count.value,
            { kind: "hand-count" as const, atMost: 0 as const },
        ] as const,
    });
}

/**
 * CR 603.8 — the same zero count as a STATE trigger's state ("when you control
 * no …", "when the chosen player controls no …"): the clause without the "if"
 * opener, read by {@link readControlsNone} so the head and the intervening
 * "if" agree. "No other …" is read for "you" alone: the source is one of the
 * controller's own permanents, the only count it can be left out of.
 */
export function readControlsNoneClause(
    clause: string,
    ctx: RuleContext
): RuleResult<ControlsAtMostIR | ControlsNoneAndEmptyHandIR> {
    if (AND_EMPTY_HAND.test(clause))
        return readControlsNoneAndEmptyHand(clause, clause, ctx, {
            excludeSource: true,
        });
    const match = clause.match(CONTROLS_NONE);
    if (match === null) return fail('not a "controls no" clause', clause);
    return readControlsNone(
        match,
        clause,
        ctx,
        match[1] === "you" ? { excludeSource: true } : {}
    );
}

/** CR 603.8 — both halves are required: without "or is tied for most common"
 *  a tie would leave the state false, the opposite answer. */
const CHOSEN_COLOR_NOT_MOST_COMMON =
    /^the chosen color isn't the most common color among (.+) the chosen player controls or is tied for most common$/;

/**
 * CR 603.8 — the chosen colour's lost plurality as a STATE trigger's state.
 * The counted set is a PLURAL descriptor with no controller clause of its own
 * (the sentence already says whose permanents are counted); a colour inside it
 * ("white permanents") would fix the very tally being compared, a phrase no
 * card prints, so it is refused.
 */
export function readChosenColorNotMostCommonClause(
    clause: string,
    ctx: RuleContext
): RuleResult<ChosenColorNotMostCommonIR> {
    const match = clause.match(CHOSEN_COLOR_NOT_MOST_COMMON);
    if (match === null)
        return fail(
            'not a "chosen color isn\'t the most common" clause',
            clause
        );
    const descriptor = descriptorRule.run(match[1]!, ctx);
    if (!descriptor.ok) return descriptor;
    if (!readsPlural(descriptor.value))
        return fail('"among" introduces a plural descriptor', clause);
    const filter = controlledFilter(descriptor.value, clause, { tapped: true });
    if (!filter.ok) return filter;
    if (filter.value.colors !== undefined)
        return fail("a printed color inside a color comparison", clause);
    return ok({
        kind: "chosen-color-not-most-common" as const,
        player: "chosen-player" as const,
        filter: filter.value,
    });
}

/**
 * CR 305.6 — five basic land types exist, so a threshold is a number word from
 * two to five: "one or more" is not how the corpus prints "a basic land type",
 * and anything past five is a threshold no board can meet — both a phrase we
 * have misread.
 */
function readBasicLandTypes(
    word: string,
    span: string
): RuleResult<TriggerConditionIR> {
    const atLeast = /^[a-z]+$/.test(word) ? readNumberWord(word) : null;
    if (atLeast === null || atLeast < 2 || atLeast > 5)
        return fail(`"${word}" is not a basic-land-type threshold`, span);
    return ok({
        kind: "basic-land-types" as const,
        player: "that-player" as const,
        atLeast,
    });
}

/**
 * CR 402.1 — "one or fewer" and "two or fewer" are the thresholds the corpus
 * prints behind "that player"; any other word is a threshold nobody prints,
 * refused rather than read.
 */
function readThatPlayerHandAtMost(
    word: string,
    span: string
): RuleResult<TriggerConditionIR> {
    const atMost = /^[a-z]+$/.test(word) ? readNumberWord(word) : null;
    if (atMost !== 1 && atMost !== 2)
        return fail(`"${word}" is not a printed hand-size threshold`, span);
    return ok({
        kind: "hand-count" as const,
        player: "that-player" as const,
        atMost,
    });
}

/**
 * CR 205.3m — "non-Wall" negates a creature type, so the adjective both halves
 * share must read as exactly one subtype; any other word before "creature"
 * ("attacking", "legendary") is a phrase we have misread.
 */
function readAttackerBlockedOnlyBy(
    word: string,
    ctx: RuleContext
): RuleResult<TriggerConditionIR> {
    const span = `${word} creature`;
    const descriptor = descriptorRule.run(span, ctx);
    if (!descriptor.ok) return descriptor;
    const filter = controlledFilter(descriptor.value, span);
    if (!filter.ok) return filter;
    if (filter.value.subtypes?.length !== 1)
        return fail(`"${word}" is not a creature type`, span);
    return ok({
        kind: "attacker-blocked-only-by" as const,
        filter: filter.value,
        othersAtLeast: 1,
    });
}

const COMPARATIVE_CONTROLS =
    /^(an opponent|that player|a player) controls more (.+) than (you|each other player)$/;

const COMPARATIVE_SUBJECTS: Readonly<
    Record<string, ComparativeControlsIR["subject"]>
> = {
    "an opponent": "opponent",
    "that player": "that-player",
    "a player": "any-player",
};

/**
 * `"an opponent controls more lands than you"` — CR 603.4's comparative
 * intervening-if. The compared noun is a PLURAL descriptor with no controller
 * clause of its own (the sentence already says whose permanents are counted).
 * "an opponent … than each other player" and "a player … than you" are
 * phrases nobody prints and are refused rather than guessed at.
 */
export const comparativeControlsRule: Rule<ComparativeControlsIR> = rule(
    "comparative controls",
    (span, ctx) => {
        const match = span.match(COMPARATIVE_CONTROLS);
        if (match === null) return fail("not a comparative controls", span);
        const subject = COMPARATIVE_SUBJECTS[match[1]!]!;
        const than = match[3] === "you" ? "you" : "each-other-player";
        if (
            (subject === "opponent" && than !== "you") ||
            (subject === "any-player" && than !== "each-other-player")
        )
            return fail(
                `"${match[1]} … than ${match[3]}" is not printed`,
                span
            );
        const descriptor = descriptorRule.run(match[2]!, ctx);
        if (!descriptor.ok) return descriptor;
        if (!readsPlural(descriptor.value))
            return fail('"more" introduces a plural descriptor', span);
        const filter = permanentFilterFromDescriptor(descriptor.value, {
            colors: true,
        });
        if (!filter.ok) return filter;
        const unevaluable = UNEVALUABLE_FILTER_KEYS.find(
            (key) => filter.value[key] !== undefined
        );
        if (unevaluable !== undefined)
            return fail(
                `a "${unevaluable}" clause is not read in a comparison (CR 205.4a)`,
                span
            );
        return ok({
            kind: "controls-more" as const,
            subject,
            than,
            filter: filter.value,
        });
    }
);

/**
 * CR 109.5 — "you control five or more lands" / "an opponent controls four or
 * more lands": the PLURAL reading of the `controls` count, the one
 * {@link ConditionIR}'s `atLeast` was shaped for. `player` is whose
 * permanents are counted — the ability's controller, or one of their
 * opponents (CR 102.2: at least one opponent meets the count). The subject
 * stays here rather than in the filter's `controller`, which
 * `permanentFilterFromDescriptor` refuses.
 */
export type CountedControlsIR = {
    readonly kind: "controls-at-least";
    readonly player: "you" | "opponent";
    readonly filter: PermanentFilter;
    readonly atLeast: number;
};

const COUNTED_CONTROLS =
    /^(you control|an opponent controls) (\S+) or more (.+)$/;

/**
 * `"you control two or more black permanents"` — a number word from `least`
 * up, then a PLURAL descriptor with no controller clause of its own, read
 * exactly as the singular form reads its own ({@link controlledFilter}).
 * Written once for every site that prints the counted form: an activation
 * restriction (CR 602.5) and a trigger's intervening-if (CR 603.4).
 */
function countedControlsRuleFrom(
    least: number,
    /** `supertypes: true` — as {@link singularControlledFilter}. */
    allow: { readonly supertypes?: true } = {}
): Rule<CountedControlsIR> {
    return rule("counted controls", (span, ctx) => {
        const match = span.match(COUNTED_CONTROLS);
        if (match === null) return fail("not a counted controls", span);
        const atLeast = /^[a-z]+$/.test(match[2]!)
            ? readNumberWord(match[2]!)
            : null;
        if (atLeast === null || atLeast < least)
            return fail(
                `"${match[2]}" is not a permanent-count threshold`,
                span
            );
        const descriptor = descriptorRule.run(match[3]!, ctx);
        if (!descriptor.ok) return descriptor;
        if (!readsPlural(descriptor.value))
            return fail('"or more" introduces a plural descriptor', span);
        const filter = controlledFilter(descriptor.value, span, {
            tapped: true,
            ...allow,
        });
        if (!filter.ok) return filter;
        return ok({
            kind: "controls-at-least" as const,
            player: match[1] === "you control" ? "you" : "opponent",
            filter: filter.value,
            atLeast,
        });
    });
}

/** CR 602.5 — from two up: "one or more" is the singular article's reading
 *  ({@link controlsRule}), and no activation restriction prints it. */
export const countedControlsRule: Rule<CountedControlsIR> =
    countedControlsRuleFrom(2);

/**
 * CR 603.4 — the intervening-if prints "one or more Eggs" too: the same
 * count as "an Egg", spelled with the plural the corpus gives it. The trigger
 * gate reads live supertypes (CR 205.4a), so "ten or more snow permanents" is
 * readable here and not on an activation restriction.
 */
const countedConditionRule: Rule<CountedControlsIR> = countedControlsRuleFrom(
    1,
    { supertypes: true }
);

/** CR 611.3a — the counted form behind "as long as": from two up, since "one
 *  or more" is the singular article's reading. */
const staticCountedControlsRule: Rule<CountedControlsIR> =
    countedControlsRuleFrom(2, { supertypes: true });

/**
 * `"you control a Goblin"` — the controls clause itself, without the word that
 * introduces it. Shared by the three sites that print it: the intervening "if"
 * above (CR 603.4), a resolution-time "If you control …, … instead" (CR 608.2c)
 * and a static's "as long as you control …" (CR 611.3a). One reading for all
 * three, so a descriptor one site accepts is never refused by another.
 */
export const controlsRule: Rule<ConditionIR> = controlsRuleWith({});

/**
 * CR 603.4 + CR 208.1 — the intervening "if" also reads a POWER bound ("if
 * you control a creature with power 4 or greater"): the trigger gate counts
 * through `countControlledMatching` with the game state in hand, which reads
 * each permanent's effective power (CR 613.4). It reads live supertypes there
 * too ("if you control a legendary Assassin", CR 205.4a). The resolution-time
 * and static sites have no such reader, so they keep {@link controlsRule} and
 * refuse both.
 */
const triggerControlsRule: Rule<ConditionIR> = controlsRuleWith({
    power: true,
    supertypes: true,
    another: true,
});

/**
 * CR 608.2c + CR 208.1 — the controls clause of a later sentence with a POWER
 * bound ("Then if you control a creature with power 7 or greater, …"): the
 * resolution-time count matches live, layer-applied power (CR 613.4).
 */
export const powerBoundControlsRule: Rule<ConditionIR> = controlsRuleWith({
    power: true,
});

/**
 * CR 608.2c — the controls clause of a sentence an ABILITY's own text gates
 * ("If you control another Hero, you gain 2 life.", "Then if you control nine
 * or more Wraiths, …"), counted as the ability resolves. "Another" excludes
 * the ability's source, which a spell on the stack has no permanent for.
 */
export const abilityControlsRule: Rule<ConditionIR> = rule(
    "ability controls",
    (span, ctx) => {
        const counted = countedControlsRule.run(span, ctx);
        if (!counted.ok) return singularAbilityControls.run(span, ctx);
        const { player, filter, atLeast } = counted.value;
        return player === "you"
            ? ok({ kind: "controls" as const, filter, atLeast })
            : fail("an opponent's count gates no sentence here", span);
    }
);

const singularAbilityControls: Rule<ConditionIR> = controlsRuleWith({
    another: true,
});

function controlsRuleWith(allow: {
    readonly power?: true;
    readonly supertypes?: true;
    /** "another Goblin": only a site whose count honours the filter's
     *  `excludeSource` opts in. */
    readonly another?: true;
}): Rule<ConditionIR> {
    return rule("controls", (span, ctx) => {
        const opener = "you control ";
        if (!span.startsWith(opener))
            return fail("not a condition this grammar knows", span);
        const object = span.slice(opener.length);
        const filter =
            allow.another === true && object.startsWith("another ")
                ? anotherControlledFilter(object, span, ctx, allow)
                : singularControlledFilter(object, span, ctx, allow);
        if (!filter.ok) return filter;
        return ok({
            kind: "controls" as const,
            filter: filter.value,
            atLeast: 1,
        });
    });
}

/**
 * `"an opponent controls a nonbasic land"` — the static site's opponent half
 * of the controls clause (CR 611.3a).
 *
 * Unlike {@link controlsRule}, a supertype clause is readable here: the
 * static condition is evaluated off the layer view, whose `ctx.hasSupertype`
 * answers CR 205.4a from the live definition.
 */
export const opponentControlsRule: Rule<OpponentControlsIR> = rule(
    "opponent controls",
    (span, ctx) => {
        const opener = "an opponent controls ";
        if (!span.startsWith(opener))
            return fail("not a condition this grammar knows", span);
        const filter = singularControlledFilter(
            span.slice(opener.length),
            span,
            ctx,
            { supertypes: true }
        );
        if (!filter.ok) return filter;
        return ok({
            kind: "opponent-controls" as const,
            filter: filter.value,
            atLeast: 1,
        });
    }
);

/**
 * The controls clause of a static's "as long as" (CR 611.3a), in every count
 * the corpus prints: "you control a token", "you control another Goblin", "you
 * control ten or more lands", "you control three or more other Rats", "an
 * opponent controls a Human", "an opponent controls four or more lands". One
 * reader for the condition in front of its static and for the one behind it.
 *
 * The layer view answers a supertype (CR 205.4a) and hands the filter its
 * source, so "another" and "other" are readable here too. An upper
 * bound ("no", "exactly one") is another question and fails.
 */
export const staticControlsRule: Rule<ConditionIR | OpponentControlsIR> = rule(
    "static controls",
    (span, ctx): RuleResult<ConditionIR | OpponentControlsIR> => {
        const live = { supertypes: true } as const;
        const counted = COUNTED_CONTROLS.exec(span);
        if (counted === null) {
            if (span.startsWith("an opponent controls "))
                return opponentControlsRule.run(span, ctx);
            if (!span.startsWith("you control "))
                return fail("not a condition this grammar knows", span);
            const object = span.slice("you control ".length);
            const filter = object.startsWith("another ")
                ? anotherControlledFilter(object, span, ctx, live)
                : singularControlledFilter(object, span, ctx, live);
            if (!filter.ok) return filter;
            return ok({
                kind: "controls" as const,
                filter: filter.value,
                atLeast: 1,
            });
        }
        if (counted[1] === "you control" && counted[3]!.startsWith("other "))
            return atLeastOtherControlledFilter(
                span.slice("you control ".length),
                span,
                ctx,
                live
            );
        const several = staticCountedControlsRule.run(span, ctx);
        if (!several.ok) return several;
        const { player, filter, atLeast } = several.value;
        return ok({
            kind:
                player === "you"
                    ? ("controls" as const)
                    : ("opponent-controls" as const),
            filter,
            atLeast,
        });
    }
);

/** `"another Goblin"`: a singular descriptor that excludes the
 *  source, read only where the count honours the filter's `excludeSource`.
 *  "Another" is "other" with its article, the word the descriptor reads. */
function anotherControlledFilter(
    object: string,
    span: string,
    ctx: RuleContext,
    /** As {@link singularControlledFilter}. */
    allow: { readonly supertypes?: true; readonly power?: true }
): RuleResult<PermanentFilter> {
    const descriptor = descriptorRule.run(object.slice("an".length), ctx);
    if (!descriptor.ok) return descriptor;
    if (descriptor.value.plural === true)
        return fail('"another" introduces a singular descriptor', span);
    const filter = controlledFilter(descriptor.value, span, {
        ...(allow.supertypes === true ? { supertypes: true as const } : {}),
        ...(allow.power === true ? { power: true as const } : {}),
        excludeSource: true,
    });
    if (!filter.ok) return filter;
    return filter.value.excludeSource === true
        ? filter
        : fail('"another" excludes the source', span);
}

/**
 * `"a Goblin"` — the object of a controls clause, whoever the controller is:
 * an article, then a singular descriptor with no controller clause of its own.
 * The one reading behind {@link controlsRule} and the "an opponent controls"
 * half of an alternative cost's cast condition (CR 118.9), so the two never
 * disagree on what a descriptor means.
 */
export function singularControlledFilter(
    rest: string,
    span: string,
    ctx: RuleContext,
    /** `supertypes: true` — the site reads live supertypes (a static's layer
     *  view), so CR 205.4a's refusal below does not apply to it. `power: true`
     *  — the site reads effective power (see {@link triggerControlsRule}). */
    allow: { readonly supertypes?: true; readonly power?: true } = {}
): RuleResult<PermanentFilter> {
    if (SUBTYPE_PAIR.test(rest)) return subtypePairFilter(rest, span, ctx);
    const article = ARTICLES.find((a) => rest.startsWith(a));
    if (article === undefined)
        return fail(
            'a "controls" condition counts a singular descriptor',
            span
        );
    const descriptor = descriptorRule.run(rest.slice(article.length), ctx);
    if (!descriptor.ok) return descriptor;
    if (descriptor.value.plural === true)
        return fail('"a" introduces a singular descriptor', span);
    return controlledFilter(descriptor.value, span, allow);
}

const SUBTYPE_PAIR = /^(an?) (\S+) or (an?) (\S+)$/;

/**
 * `"a Forest or a Plains"` — two singular subtypes (CR 205.3), each with its
 * own article: a permanent with either one counts, so the pair lowers to the
 * filter's any-of subtype list, the reading the descriptor gives "a Mount or
 * Vehicle". Each side is exactly one subtype; a card type, a supertype or a
 * third member is another object and refuses, as does an article English
 * would not give the word.
 */
function subtypePairFilter(
    rest: string,
    span: string,
    ctx: RuleContext
): RuleResult<PermanentFilter> {
    const match = SUBTYPE_PAIR.exec(rest)!;
    const subtypes: string[] = [];
    for (const [article, word] of [
        [match[1]!, match[2]!],
        [match[3]!, match[4]!],
    ] as const) {
        if ((article === "an") !== /^[AEIOU]/.test(word))
            return fail(`"${article} ${word}" is not an English article`, span);
        const descriptor = descriptorRule.run(word, ctx);
        if (!descriptor.ok) return descriptor;
        const { subtypes: one, ...others } = descriptor.value;
        if (one?.length !== 1 || Object.keys(others).length > 0)
            return fail(`"${word}" is not one subtype`, span);
        subtypes.push(one[0]!);
    }
    return controlledFilter({ subtypes }, span);
}

/**
 * CR 614.1d — the upper-bound reading of the controls count over the
 * controller's own permanents: "you control two or fewer other lands". The
 * trigger site's {@link ControlsAtMostIR} names a subject; a static has only
 * "you".
 */
export type YouControlAtMostIR = {
    readonly kind: "controls";
    readonly filter: PermanentFilter;
    readonly atMost: number;
};

const AT_MOST_CONTROLLED = /^(\S+) or fewer (.+)$/;

/**
 * `"two or fewer other lands"` — the object of a controls clause counted from
 * above: a number word, "or fewer", then a PLURAL descriptor with no
 * controller clause of its own. "Other" (the source itself excluded) is
 * admitted: the static gate (`controlsHolds`) hands the filter its source as
 * `selfInstanceId`, so `excludeSource` is honoured where this count is read.
 */
export function atMostControlledFilter(
    rest: string,
    span: string,
    ctx: RuleContext,
    /** `supertypes: true` — as {@link singularControlledFilter}. */
    allow: { readonly supertypes?: true } = {}
): RuleResult<YouControlAtMostIR> {
    const match = AT_MOST_CONTROLLED.exec(rest);
    if (match === null) return fail('not an "or fewer" count', span);
    const atMost = /^[a-z]+$/.test(match[1]!)
        ? readNumberWord(match[1]!)
        : null;
    if (atMost === null || atMost < 1)
        return fail(`"${match[1]}" is not a permanent-count bound`, span);
    const descriptor = descriptorRule.run(match[2]!, ctx);
    if (!descriptor.ok) return descriptor;
    if (!readsPlural(descriptor.value))
        return fail('"or fewer" introduces a plural descriptor', span);
    const filter = controlledFilter(descriptor.value, span, {
        ...allow,
        excludeSource: true,
    });
    if (!filter.ok) return filter;
    return ok({ kind: "controls" as const, filter: filter.value, atMost });
}

const AT_LEAST_OTHER_CONTROLLED = /^(\S+) or more (other .+)$/;

/**
 * `"three or more other Mountains"`, `"two or more other lands"` — the object
 * of a controls clause counted from below, the source itself excluded: a
 * number word, "or more other", then a PLURAL descriptor with no controller
 * clause of its own. The mirror of {@link atMostControlledFilter}, read at the
 * same static gate (`controlsHolds`), which honours `excludeSource`. Only the
 * "other" form: the bare count has no reading here.
 */
export function atLeastOtherControlledFilter(
    rest: string,
    span: string,
    ctx: RuleContext,
    /** `supertypes: true` — as {@link singularControlledFilter}. */
    allow: { readonly supertypes?: true } = {}
): RuleResult<ConditionIR> {
    const match = AT_LEAST_OTHER_CONTROLLED.exec(rest);
    if (match === null) return fail('not an "or more other" count', span);
    const atLeast = /^[a-z]+$/.test(match[1]!)
        ? readNumberWord(match[1]!)
        : null;
    if (atLeast === null || atLeast < 2)
        return fail(`"${match[1]}" is not a permanent-count threshold`, span);
    const descriptor = descriptorRule.run(match[2]!, ctx);
    if (!descriptor.ok) return descriptor;
    if (!readsPlural(descriptor.value))
        return fail('"or more" introduces a plural descriptor', span);
    const filter = controlledFilter(descriptor.value, span, {
        ...allow,
        excludeSource: true,
    });
    if (!filter.ok) return filter;
    if (filter.value.excludeSource !== true)
        return fail('"or more other" excludes the source', span);
    return ok({ kind: "controls" as const, filter: filter.value, atLeast });
}

/**
 * The descriptor of a controls clause as the `PermanentFilter` its count
 * reads — whatever article or quantifier introduced it.
 */
function controlledFilter(
    descriptor: DescriptorIR,
    span: string,
    /** `tapped: true` — the zero count and the counted form: the trigger
     *  gate counts through `countControlledMatching`, which reads the live
     *  tap status (CR 110.5); the activation and effect-count lowerings
     *  refuse a `tapped` key rather than drop it. `excludeSource: true` —
     *  "other": only a site whose count honours the filter's
     *  `excludeSource` opts in. */
    allow: {
        readonly supertypes?: true;
        readonly tapped?: true;
        readonly excludeSource?: true;
        readonly power?: true;
    } = {}
): RuleResult<PermanentFilter> {
    const filter = permanentFilterFromDescriptor(descriptor, {
        colors: true,
        ...(allow.tapped === true ? { tapped: true as const } : {}),
        ...(allow.power === true ? { power: true as const } : {}),
        ...(allow.excludeSource === true
            ? { excludeSource: true as const }
            : {}),
    });
    if (!filter.ok) return filter;
    // The list holds only supertype clauses, so a site that reads live
    // supertypes has nothing left to refuse.
    const unevaluable =
        allow.supertypes === true
            ? undefined
            : UNEVALUABLE_FILTER_KEYS.find(
                  (key) => filter.value[key] !== undefined
              );
    if (unevaluable !== undefined)
        return fail(
            `a "${unevaluable}" clause is not read at this site (CR 205.4a)`,
            span
        );
    return filter;
}

// ── "if this spell was kicked" (CR 702.33d / 702.33f) ──────────────────────

export const KICKED_CONDITION = "kicked condition";

/**
 * CR 702.33d — which "kicked" a later clause reads back.
 *
 * `any` is "if this spell was kicked": at least one of the spell's kicker
 * costs was paid. `named` is "if this spell was kicked with its {1}{U} kicker"
 * (CR 702.33f), kept as the PRINTED cost — the kicker id it names is a fact
 * about the card's kicker line, not about this clause, so it is resolved in
 * lowering, where a cost that names no kicker the card has fails the card.
 */
export type KickedRefIR =
    | { readonly kind: "any" }
    | { readonly kind: "named"; readonly mana: ManaCost }
    /** CR 701.59c — "if evidence was collected": the card's collect-evidence
     *  cost entry, linked by CR 607. It names no object, so every subject guard
     *  below is moot. */
    | { readonly kind: "evidence" }
    /** CR 702.174k — "if the gift was promised": the card's gift cost entry,
     *  whose payment IS the promise. This rule reads it only on the permanent
     *  form (the gift trigger's sibling ETB); a spell's own clauses are
     *  `giftSentenceRule`'s (`effectClause.ts`). */
    | { readonly kind: "gift" }
    /** CR 702.166b — "if this spell was bargained": the card's bargain cost
     *  entry, whose payment makes the spell bargained. */
    | { readonly kind: "bargained" }
    /** CR 118.8b / 400.7d — "if this spell's additional cost was paid": the
     *  card's one optional additional cost entry printed with no keyword
     *  ability of its own ("you may blight N"), read back by the spell, or by
     *  the permanent it became ("its"). */
    | { readonly kind: "additional-cost" };

/** Nouns naming the kicked object — the spell itself (CR 702.33e). */
const KICKED_SUBJECTS: ReadonlySet<string> = new Set([
    "this spell",
    SELF_MARKER,
]);

const KICKED = /^if (.+?) was kicked(?: with its (\{[^ ]+\}) kicker)?$/;

const EVIDENCE_COLLECTED = "if evidence was collected";

const GIFT_PROMISED = "if the gift was promised";

/** CR 702.166b — the bargained spell, by the same nouns as the kicked one. */
const BARGAINED = /^if (.+?) was bargained$/;

/** CR 118.8b — the spell's, or the permanent's, optional additional cost. */
const ADDITIONAL_COST_PAID = /^if (.+?) additional cost was paid$/;

/** The possessive of a subject noun: "this spell's" → "this spell", "its" →
 *  "it"; anything else names no subject. */
function possessed(word: string): string | undefined {
    if (word === "its") return "it";
    return word.endsWith("'s") ? word.slice(0, -2) : undefined;
}

/**
 * `"if this spell was kicked"` / `"if this spell was kicked with its {2}{R}
 * kicker"` — the intervening clause of CR 702.33e's linked abilities.
 *
 * A separate rule from `conditionRule` rather than a second member of its
 * union, because the two gate different things at different times: a
 * `controls` condition is a CR 603.4 intervening-if re-read off the board as a
 * trigger resolves, while "kicked" is a fact FIXED as the spell was cast
 * (CR 601.2b) and read off the spell's own payment record. One IR for both
 * would let a lowering site accept a condition it has no reader for.
 *
 * The subject must be the spell (CR 702.33e: the abilities "can refer only to
 * those specific kicker … abilities" printed on the same object) — "this
 * creature" is the PERMANENT form, read by the static slot's entry rider, and
 * anything else is a phrase we have misread.
 */
function kickedConditionRuleFor(
    label: string,
    subjects: ReadonlySet<string>,
    readsGiftPromise: boolean
): Rule<KickedRefIR> {
    return rule<KickedRefIR>(label, (span) => {
        if (span === EVIDENCE_COLLECTED)
            return ok({ kind: "evidence" as const });
        if (readsGiftPromise && span === GIFT_PROMISED)
            return ok({ kind: "gift" as const });
        const bargained = span.match(BARGAINED);
        if (bargained !== null)
            return subjects.has(bargained[1]!)
                ? ok({ kind: "bargained" as const })
                : fail(
                      `"${bargained[1]}" is not the bargained spell (CR 702.166c)`,
                      span
                  );
        const paid = span.match(ADDITIONAL_COST_PAID);
        if (paid !== null) {
            const subject = possessed(paid[1]!);
            return subject !== undefined && subjects.has(subject)
                ? ok({ kind: "additional-cost" as const })
                : fail(
                      `"${paid[1]}" names no cost of this object (CR 400.7d)`,
                      span
                  );
        }
        const match = span.match(KICKED);
        if (match === null)
            return fail("not a kicked condition this grammar knows", span);
        if (!subjects.has(match[1]!))
            return fail(
                `"${match[1]}" is not the kicked spell (CR 702.33e)`,
                span
            );
        if (match[2] === undefined) return ok({ kind: "any" as const });
        const mana = readManaCost(match[2]);
        if (!mana.ok) return fail(mana.reason, mana.fragment);
        return ok({ kind: "named" as const, mana: mana.cost });
    });
}

export const kickedConditionRule: Rule<KickedRefIR> = kickedConditionRuleFor(
    KICKED_CONDITION,
    KICKED_SUBJECTS,
    false
);

/**
 * CR 702.33e — the same condition as an ETB trigger prints it: "When this
 * creature enters, … If it was kicked, …". "It" is the permanent the trigger is
 * printed on, which came from the kicked spell; the SLOT owns the check that
 * the head really names the source (a trigger on "another creature" makes "it"
 * someone else's), so this rule only widens the subject.
 */
export const kickedPermanentConditionRule: Rule<KickedRefIR> =
    kickedConditionRuleFor("kicked permanent condition", new Set(["it"]), true);

/**
 * CR 702.33e — the permanent form as a trigger's intervening-if (CR 603.4):
 * "When this creature enters, if it was kicked with its {R} kicker, …". The
 * SLOT owns the check that the head fires on THIS permanent entering.
 */
export const kickedTriggerConditionRule: Rule<TriggerConditionIR> = rule(
    "kicked trigger condition",
    (span, ctx) => {
        const kicked = kickedPermanentConditionRule.run(span, ctx);
        return kicked.ok
            ? ok({ kind: "kicked-permanent" as const, kicked: kicked.value })
            : kicked;
    }
);
