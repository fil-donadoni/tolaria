/**
 * Shared sub-grammar: THE CONDITION OF A LATER SENTENCE (CR 608.2c) — what
 * "If <condition>, <effect> [instead]" and "[Then ]<effect> if <condition>"
 * ask about, read once behind both positions and every slot
 * (`followUpSentenceRule`, `conditionGateSentenceRule`).
 *
 * It is read as the spell or ability resolves, after the sentence before it
 * has been carried out. An intervening "if" (CR 603.4), checked as the ability
 * would trigger too, is another position with a reader of its own
 * (`condition.ts`); the clauses the two share are read by the same rules.
 *
 * Five subjects:
 *
 *   - a player's state: a life total, a hand, a library, a graveyard, and the
 *     comparison with the one opponent (CR 102.2);
 *   - what the players control: the shared controls clauses;
 *   - one object: how many counters of a kind it has, or its power. Which
 *     object "it" names is the lowering's to say, and to refuse;
 *   - the resolving spell: the zone it was cast from, an optional cost paid,
 *     and the one card or creature given up to pay a cost;
 *   - two of the above joined by "and", where one verb governs both.
 *
 * Fail-closed: a clause none of them reads is no condition, and the sentence
 * goes back to the reader it had.
 */

import {
    fail,
    ok,
    oneOf,
    pattern,
    rule,
    type Rule,
    type RuleResult,
} from "../../rule";
import {
    abilityControlsRule,
    comparativeControlsRule,
    graveyardCountRule,
    isCounterKind,
    kickedConditionRule,
    powerBoundControlsRule,
} from "./condition";
import type { CardType } from "../../../cards/types";
import { subjectRule, type SubjectIR } from "./effectClause";
import { readNumberWord } from "./quantity";
import {
    readCreatureQuality,
    type CostVictimQualityIR,
    type GateConditionIR,
} from "./verbFrames";

export const RESOLUTION_CONDITION = "resolution condition";

/** A number as a word ("three") or a numeral ("10"). */
function readCount(word: string): number | null {
    return /^\d+$/.test(word) ? Number(word) : readNumberWord(word);
}

// ── A player's state ───────────────────────────────────────────────────────

/** CR 119.1 — "you have 10 or less life", "your life total is 0 or less". */
const lifeTotalRule: Rule<GateConditionIR> = pattern(
    "life total bound",
    /^(?:you have (\d+) or (less|more) life|your life total is (\d+) or (less|greater))$/,
    (match): RuleResult<GateConditionIR> =>
        ok({
            kind: "life-total" as const,
            is:
                (match[2] ?? match[4]) === "less"
                    ? ("at-most" as const)
                    : ("at-least" as const),
            amount: Number(match[1] ?? match[3]),
        })
);

/** CR 119.1 + CR 102.2 — whose life total is the higher one. */
const moreLifeRule: Rule<GateConditionIR> = pattern(
    "more life",
    /^(you have more life than an opponent|an opponent has more life than you)$/,
    (match): RuleResult<GateConditionIR> =>
        ok({
            kind: "more-life" as const,
            who: match[1]!.startsWith("you ")
                ? ("you" as const)
                : ("opponent" as const),
        })
);

type HandSizeIR = Extract<GateConditionIR, { kind: "hand-size" }>;

/** CR 402.1 — "you have no cards in hand", "you have nine or more cards in
 *  hand", "you have two or fewer cards in hand". */
export const handSizeRule: Rule<HandSizeIR> = pattern(
    "hand size bound",
    /^you have (?:no|(\S+) or (more|fewer)) cards in (?:your )?hand$/,
    (match, span): RuleResult<HandSizeIR> => {
        const count = match[1] === undefined ? 0 : readCount(match[1]);
        if (count === null)
            return fail(`"${match[1]}" is not a number of cards`, span);
        return ok({
            kind: "hand-size" as const,
            is:
                match[2] === "more"
                    ? ("at-least" as const)
                    : ("at-most" as const),
            count,
        });
    }
);

/** CR 402.1 + CR 102.2 — the hands compared. */
const opponentMoreCardsRule: Rule<GateConditionIR> = pattern(
    "opponent has more cards in hand",
    /^an opponent has more cards in hand than you$/,
    (): RuleResult<GateConditionIR> =>
        ok({
            kind: "opponent-who" as const,
            state: { kind: "more-cards-in-hand" as const },
        })
);

/** CR 401.1 — "your library has no cards in it". */
const libraryEmptyRule: Rule<GateConditionIR> = pattern(
    "library empty",
    /^your library has no cards in it$/,
    (): RuleResult<GateConditionIR> => ok({ kind: "library-empty" as const })
);

/** CR 404.1 — "there are seven or more cards in your graveyard", "there is
 *  an Elf card in your graveyard". */
const graveyardAtLeastRule: Rule<GateConditionIR> = rule(
    "graveyard count bound",
    (span, ctx): RuleResult<GateConditionIR> => {
        const count = graveyardCountRule.run(span, ctx);
        if (!count.ok) return count;
        const { kind: _, ...bound } = count.value;
        return ok({ kind: "graveyard-at-least" as const, ...bound });
    }
);

// ── What the players control ───────────────────────────────────────────────

/** CR 109.5 + CR 208.1 — "you control three or more artifacts", "you control
 *  a creature with power 4 or greater". */
const controlsConditionRule: Rule<GateConditionIR> = rule(
    "controls bound",
    (span, ctx): RuleResult<GateConditionIR> => {
        const counted = abilityControlsRule.run(span, ctx);
        const read = counted.ok
            ? counted
            : powerBoundControlsRule.run(span, ctx);
        return read.ok
            ? ok({ kind: "you-control" as const, condition: read.value })
            : read;
    }
);

/** CR 109.5 + CR 102.2 — "an opponent controls more creatures than you". */
const opponentControlsMoreRule: Rule<GateConditionIR> = rule(
    "opponent controls more",
    (span, ctx): RuleResult<GateConditionIR> => {
        const read = comparativeControlsRule.run(span, ctx);
        if (!read.ok) return read;
        const { subject, than, filter } = read.value;
        return subject === "opponent" && than === "you"
            ? ok({ kind: "opponent-controls-more" as const, filter })
            : fail(`"${span}" compares other players`, span);
    }
);

// ── One object ─────────────────────────────────────────────────────────────

/** The object a condition names: the source by its own name, or the pronoun. */
function readHolder(word: string, ctx: unknown): RuleResult<SubjectIR> {
    // "she has nine or more counters on her": the pronoun as a subject.
    const holder = subjectRule.run(
        /^(?:she|he)$/.test(word) ? "it" : word,
        ctx
    );
    if (!holder.ok) return holder;
    return holder.value.kind === "self" || holder.value.kind === "pronoun"
        ? holder
        : fail(`"${word}" is not the source or a pronoun`, word);
}

const HOLDER_HAS_COUNTERS =
    /^(.+) has (?:no|(exactly )?(\S+)( or more)?) (\S+) counters on (?:it|her|him)$/;
const COUNTERS_ON_HOLDER =
    /^there are (?:no|(exactly )?(\S+)( or more)?) (\S+) counters on (.+)$/;

/** CR 122.1 — "it has three or more quest counters on it", "there are no oil
 *  counters on this creature", "it has exactly four +1/+1 counters on it". */
const objectCountersRule: Rule<GateConditionIR> = rule(
    "counters on an object",
    (span, ctx): RuleResult<GateConditionIR> => {
        const held = span.match(HOLDER_HAS_COUNTERS);
        const there = held === null ? span.match(COUNTERS_ON_HOLDER) : null;
        const match = held ?? there;
        if (match === null) return fail("not a count of counters", span);
        const [exactly, word, orMore, counter] =
            held !== null ? match.slice(2, 6) : match.slice(1, 5);
        if (!isCounterKind(counter!))
            return fail(`"${counter}" is not a kind of counter`, span);
        const count = word === undefined ? 0 : readCount(word);
        // One comparison word, never both and never neither.
        if (
            count === null ||
            (word !== undefined &&
                (exactly === undefined) === (orMore === undefined))
        )
            return fail(`"${word}" is not a count of counters`, span);
        const holder = readHolder(held !== null ? match[1]! : match[5]!, ctx);
        if (!holder.ok) return holder;
        return ok({
            kind: "object-counters" as const,
            holder: holder.value,
            counter: counter!,
            is: orMore === undefined ? ("exactly" as const) : "at-least",
            count,
        });
    }
);

const HOLDER_HAS_POWER = /^(.+) has power (\d+) or (greater|less)$/;
const HOLDER_POWER_IS =
    /^(?:(its|her|his)|(.+)(?:'|’)s) power is (?:exactly (\d+)|(\d+) or (greater|less))$/;

/** CR 208.1 — "it has power 10 or greater", "its power is exactly 20". */
const objectPowerRule: Rule<GateConditionIR> = rule(
    "power of an object",
    (span, ctx): RuleResult<GateConditionIR> => {
        const has = span.match(HOLDER_HAS_POWER);
        const is = has === null ? span.match(HOLDER_POWER_IS) : null;
        if (has === null && is === null)
            return fail("not a bound on a power", span);
        const word = has !== null ? has[1]! : (is![2] ?? "it");
        const holder = readHolder(word, ctx);
        if (!holder.ok) return holder;
        const side = has !== null ? has[3] : is![5];
        return ok({
            kind: "object-power" as const,
            holder: holder.value,
            is:
                side === undefined
                    ? ("exactly" as const)
                    : side === "less"
                      ? ("at-most" as const)
                      : ("at-least" as const),
            power: Number(has !== null ? has[2] : (is![3] ?? is![4])),
        });
    }
);

/** CR 208.1 — "creatures you control have total power 8 or greater". */
const totalPowerConditionRule: Rule<GateConditionIR> = pattern(
    "total power bound",
    /^creatures you control have total power (\d+) or greater$/,
    (match): RuleResult<GateConditionIR> =>
        ok({ kind: "total-power" as const, atLeast: Number(match[1]) })
);

// ── The turn and a player's designation ───────────────────────────────────

/** The states printed in exactly one wording. */
const STATED_CONDITIONS: ReadonlyMap<string, GateConditionIR> = new Map<
    string,
    GateConditionIR
>([
    // CR 702.131c — ascend's designation.
    ["you have the city's blessing", { kind: "city-blessing" }],
    // CR 102.1 + CR 102.2 — the active player is one of the two.
    ["it's your turn", { kind: "active-player", who: "you" }],
    ["it's not your turn", { kind: "active-player", who: "opponent" }],
    // CR 207.2c — what the landfall ability word asks on a spell.
    [
        "you had a land enter the battlefield under your control this turn",
        { kind: "land-entered-this-turn" },
    ],
    // CR 601.2a — the zone the resolving spell was cast from.
    [
        "this spell was cast from a graveyard",
        { kind: "cast-from", zone: "graveyard" },
    ],
    ["this spell was cast from your hand", { kind: "cast-from", zone: "hand" }],
    [
        "this spell was cast from anywhere other than your hand",
        { kind: "cast-not-from-hand" },
    ],
]);

const statedConditionRule: Rule<GateConditionIR> = rule(
    "stated condition",
    (span): RuleResult<GateConditionIR> => {
        const stated = STATED_CONDITIONS.get(span.replace(/’/g, "'"));
        return stated === undefined
            ? fail(`"${span}" is not a state this grammar reads`, span)
            : ok(stated);
    }
);

// ── What the spell or ability was paid with ───────────────────────────────

/** CR 702.33d — "this spell was kicked", "evidence was collected": the shared
 *  kicked clause, whose own span carries the "if". */
const costPaidRule: Rule<GateConditionIR> = rule(
    "optional cost paid",
    (span, ctx): RuleResult<GateConditionIR> => {
        const paid = kickedConditionRule.run(`if ${span}`, ctx);
        return paid.ok
            ? ok({ kind: "cost-paid" as const, cost: paid.value })
            : paid;
    }
);

const COST_VICTIM =
    /^the (discarded card|sacrificed creature) (was|wasn(?:'|’)t) (.+)$/;

/** CR 205.2a — a card type of a card, which no zone narrows. */
const CARD_TYPE_CARD =
    /^an? (artifact|creature|enchantment|instant|land|planeswalker|sorcery) card$/;

function readVictimQuality(
    victim: "discarded card" | "sacrificed creature",
    words: string
): RuleResult<CostVictimQualityIR> {
    if (victim === "discarded card") {
        const type = words.match(CARD_TYPE_CARD)?.[1];
        return type === undefined
            ? fail(`"${words}" is not one card type of a card`, words)
            : ok({
                  is: "card-type" as const,
                  types: [
                      (type.charAt(0).toUpperCase() +
                          type.slice(1)) as CardType,
                  ],
              });
    }
    const quality = readCreatureQuality(words);
    if (!quality.ok) return quality;
    const read = quality.value;
    return read.is === "subtype" ||
        read.is === "card-type" ||
        read.is === "legendary"
        ? ok(read)
        : fail(`"${words}" is not kept of a cost's victim`, words);
}

/** CR 118.8 + CR 608.2h — "the discarded card wasn't a land card", "the
 *  sacrificed creature was a Giant". */
const costVictimRule: Rule<GateConditionIR> = rule(
    "cost victim quality",
    (span): RuleResult<GateConditionIR> => {
        const match = span.match(COST_VICTIM);
        if (match === null) return fail("not about a cost's victim", span);
        const victim = match[1] as "discarded card" | "sacrificed creature";
        const quality = readVictimQuality(victim, match[3]!);
        if (!quality.ok) return quality;
        return ok({
            kind: "cost-victim-was" as const,
            victim,
            quality: quality.value,
            ...(match[2] === "was" ? {} : { negated: true as const }),
        });
    }
);

// ── Two conditions under one verb ─────────────────────────────────────────

/** "you control an A and a B" / "there is an A card and a B card in your
 *  graveyard", its two noun phrases apart. */
const TWO_CONTROLLED = /^you control (an? .+?) and (an? .+)$/;
const TWO_IN_GRAVEYARD =
    /^there is (an? .+? card) and (an? .+? card) in your graveyard$/;

/** Both halves of a joined condition, each read by the rule that reads it
 *  alone. */
const bothRule: Rule<GateConditionIR> = rule(
    "two conditions",
    (span, ctx): RuleResult<GateConditionIR> => {
        const controlled = span.match(TWO_CONTROLLED);
        const buried = span.match(TWO_IN_GRAVEYARD);
        const halves =
            controlled !== null
                ? [controlled[1]!, controlled[2]!].map((half) =>
                      controlsConditionRule.run(`you control ${half}`, ctx)
                  )
                : buried !== null
                  ? [buried[1]!, buried[2]!].map((half) =>
                        graveyardAtLeastRule.run(
                            `there is ${half} in your graveyard`,
                            ctx
                        )
                    )
                  : null;
        if (halves === null) return fail("not two joined conditions", span);
        const conditions: GateConditionIR[] = [];
        for (const half of halves) {
            if (!half.ok) return half;
            conditions.push(half.value);
        }
        return ok({ kind: "all-of" as const, conditions });
    }
);

/** The one reader of the condition, without the "if" that introduces it. */
export const resolutionConditionRule: Rule<GateConditionIR> = oneOf(
    RESOLUTION_CONDITION,
    [
        lifeTotalRule,
        moreLifeRule,
        handSizeRule,
        opponentMoreCardsRule,
        libraryEmptyRule,
        graveyardAtLeastRule,
        controlsConditionRule,
        opponentControlsMoreRule,
        objectCountersRule,
        objectPowerRule,
        totalPowerConditionRule,
        statedConditionRule,
        costPaidRule,
        costVictimRule,
        bothRule,
    ]
);
