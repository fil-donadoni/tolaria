/**
 * Shared sub-grammar: THE CONDITION OF A LATER SENTENCE (CR 608.2c) — what
 * "Then if <condition>, <effect>" and "[Then ]<effect> if <condition>" ask
 * about, read once behind both positions and every slot
 * (`conditionGateSentenceRule`, `conditionalSentence.ts`).
 *
 * It is read as the spell or ability resolves, after the sentence before it
 * has been carried out. An intervening "if" (CR 603.4), checked as the ability
 * would trigger too, is another position with a reader of its own
 * (`condition.ts`); the clauses the two share are read by the same rules.
 *
 * Three subjects:
 *
 *   - a player's state: a life total, a hand, a library, a graveyard, and the
 *     comparison with the one opponent (CR 102.2);
 *   - what the players control: the shared controls clauses;
 *   - one object: how many counters of a kind it has, or its power. Which
 *     object "it" names is the lowering's to say, and to refuse.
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
    powerBoundControlsRule,
} from "./condition";
import { subjectRule, type SubjectIR } from "./effectClause";
import { readNumberWord } from "./quantity";
import type { GateConditionIR } from "./verbFrames";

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
    ]
);
