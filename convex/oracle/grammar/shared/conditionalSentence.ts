/**
 * Shared sub-grammar: SENTENCES WHOSE EFFECT IS AVOIDED, COUNTED OR REPEATED
 * (CR 118.12a, CR 608.2c, issues #14046 and #14047).
 *
 * Eight Composition Rules around the ordinary effect sentence. Each reads its
 * own words and hands the rest to `inner`, so every effect the sentence table
 * reads is one they compose with:
 *
 *   - "<effect> unless they <payment>[ or <payment>]" — the player the effect
 *     acts on may pay to avoid it (`unlessPlayerPays` frame);
 *   - "<effect> unless there are N or more cards in your graveyard" /
 *     "unless you control a <permanent>" — the inverted gate (`gate` frame);
 *   - "<effect> for each opponent who <state>" — with one opponent (CR 102.2)
 *     the effect happens once or not at all (`gate` frame);
 *   - "Each player / opponent who <state> <verb>" and "For each opponent who
 *     can't, <effect>" — the group narrowed by a state, or by the instruction
 *     before it they could not carry out (`gate` frame, `who-cant` role);
 *   - "[Then ]for each <kind> counter on it, <effect>" — the effect repeated
 *     (`forEachSourceCounter` frame);
 *   - "Then if creatures you control have total power N or greater,
 *     <effect>" — the gate on a sum of powers (`gate` frame);
 *   - "If X is N or more, <effect>" — the gate on the X an earlier sentence
 *     defined (`gate` frame);
 *   - "[Then ]<effect> if <condition>" — the gate on any condition
 *     `resolutionCondition.ts` reads (`gate` frame).
 *
 * Fail-closed: a span carrying none of the eight goes to `inner` whole, and one
 * whose own words or whose effect is not read fails the span.
 */

import { ok, fail, rule, type Rule, type RuleResult } from "../../rule";
import {
    controlsRule,
    graveyardCountRule,
    isCounterKind,
    powerBoundControlsRule,
} from "./condition";
import { capitalise, subjectRule, type SentenceIR } from "./effectClause";
import { SELF_MARKER } from "../../normalize";
import { readNumberWord } from "./quantity";
import { resolutionConditionRule } from "./resolutionCondition";
import { readUnlessPayment } from "./unlessPayment";
import {
    gatedBody,
    type FrameIR,
    type GateConditionIR,
    type PlayerStateIR,
    type PlayerPaymentIR,
} from "./verbFrames";

export const PLAYER_AVOIDS = "player avoids";
export const UNLESS_CONDITION = "unless condition";
export const EACH_OPPONENT_WHO = "each opponent who";
export const EACH_SOURCE_COUNTER = "each source counter";
export const EACH_PLAYER_WHO = "each player who";

/** The sentence behind the rule's own words, wrapped in `frame`. */
function wrapped(
    body: string,
    inner: Rule<SentenceIR>,
    ctx: unknown,
    span: string,
    frame: (
        effect: Extract<SentenceIR, { role: "effect" }>["effect"]
    ) => FrameIR
): RuleResult<SentenceIR> {
    const parsed = inner.run(capitalise(body), ctx);
    if (!parsed.ok) return parsed;
    if (parsed.value.role !== "effect")
        return fail(
            `the rule wraps an effect, not a ${parsed.value.role}`,
            span
        );
    return ok({
        role: "effect" as const,
        effect: { frames: [frame(parsed.value.effect)] },
    });
}

// ── "<effect> unless they <payment>" (CR 118.12a) ──────────────────────────

const UNLESS_PLAYER =
    /^(?!You may )(.+) unless (they|that player) ((?:sacrifice|discard)s? .+)$/;

/** The verb each subject takes: "they sacrifice", "that player sacrifices". */
const PAYMENT_VERB: Readonly<Record<"they" | "that player", RegExp>> = {
    they: /^(sacrifice|discard) /,
    "that player": /^(sacrifice|discard)s /,
};

/** One payment, its verb brought to the "unless you" spelling. CR 701.21a — the
 *  payer always chooses, so "of their choice" adds nothing. */
function readPlayerPayment(
    span: string,
    subject: "they" | "that player",
    ctx: Parameters<typeof readUnlessPayment>[1]
): RuleResult<PlayerPaymentIR> {
    if (!PAYMENT_VERB[subject].test(span))
        return fail(`"${subject}" does not agree with "${span}"`, span);
    const plain = span
        .replace(PAYMENT_VERB[subject], "$1 ")
        .replace(/^(sacrifice .+) of their choice$/, "$1");
    const payment = readUnlessPayment(plain, ctx);
    if (!payment.ok) return payment;
    return payment.value.kind === "sacrifice" ||
        payment.value.kind === "discard-card"
        ? ok({ printed: plain, payment: payment.value })
        : fail(`"${span}" is not one card or one permanent`, span);
}

/** One payment, or two joined by "or". The join is the "or" a second verb
 *  follows: "a creature or planeswalker" holds one of its own. */
function readPlayerPayments(
    span: string,
    subject: "they" | "that player",
    ctx: Parameters<typeof readUnlessPayment>[1]
): RuleResult<readonly PlayerPaymentIR[]> {
    const out: PlayerPaymentIR[] = [];
    for (const part of span.split(/ or (?=(?:sacrifice|discard)s? )/)) {
        const payment = readPlayerPayment(part, subject, ctx);
        if (!payment.ok) return payment;
        out.push(payment.value);
    }
    return ok(out);
}

/**
 * CR 118.12a — "Each opponent loses 4 life unless that player sacrifices a
 * nonland permanent of their choice or discards a card": the player the effect
 * acts on may pay, and the effect happens if they don't. Which player that is
 * comes from the lowered effect (`actingPlayer`), never from the words: "they" and
 * "that player" both name it.
 */
export function playerAvoidsSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(PLAYER_AVOIDS, (span, ctx): RuleResult<SentenceIR> => {
        const match = span.match(UNLESS_PLAYER);
        if (match === null) return inner.run(span, ctx);
        const payments = readPlayerPayments(
            match[3]!,
            match[2] as "they" | "that player",
            ctx
        );
        if (!payments.ok) return payments;
        return wrapped(match[1]!, inner, ctx, span, (effect) => ({
            frame: "unlessPlayerPays" as const,
            effect,
            text: match[1]!.replace(/^Then /, ""),
            payments: payments.value,
        }));
    });
}

// ── "<effect> unless <condition>" (CR 608.2c) ──────────────────────────────

const UNLESS_STATE =
    /^(?!You may )(.+) unless ((?:there are|you control) .+|(?:this creature|\{self\}) entered this turn)$/;

/**
 * CR 608.2c — "Then discard a card unless there are seven or more cards in your
 * graveyard": the condition is read as the ability resolves, and the effect
 * happens when it does NOT hold. The conditions are the shared count of the
 * graveyard and the shared controls clause.
 */
export function unlessConditionSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(UNLESS_CONDITION, (span, ctx): RuleResult<SentenceIR> => {
        const match = span.match(UNLESS_STATE);
        if (match === null) return inner.run(span, ctx);
        // CR 608.2h — the source's own entry this turn, as it resolves.
        if (match[2]!.endsWith(" entered this turn"))
            return gatedBody(
                { kind: "self-not-entered-this-turn" },
                match[1]!,
                inner,
                span,
                ctx
            );
        if (match[2]!.startsWith("there are ")) {
            const count = graveyardCountRule.run(match[2]!, ctx);
            if (!count.ok) return count;
            const { kind: _, ...bound } = count.value;
            return gatedBody(
                { kind: "graveyard-below", ...bound },
                match[1]!,
                inner,
                span,
                ctx
            );
        }
        const controls = controlsRule.run(match[2]!, ctx);
        if (!controls.ok) return controls;
        return gatedBody(
            { kind: "you-control", condition: controls.value, unless: true },
            match[1]!,
            inner,
            span,
            ctx
        );
    });
}

// ── "<effect> for each opponent who <state>" (CR 102.2) ────────────────────

const FOR_EACH_OPPONENT_WHO = /^(?!You may )(.+) for each opponent who (.+)$/;

const HAND_AT_MOST = /^has (\S+) or fewer cards in hand$/;

const OPPONENT_STATES: ReadonlyMap<string, PlayerStateIR> = new Map<
    string,
    PlayerStateIR
>([
    ["has no cards in hand", { kind: "hand-at-most", count: 0 }],
    ["has more cards in hand than you", { kind: "more-cards-in-hand" }],
    ["has more cards in their hand than you", { kind: "more-cards-in-hand" }],
    ["controls fewer creatures than you", { kind: "fewer-creatures" }],
    ["lost life this turn", { kind: "lost-life" }],
]);

function readOpponentState(span: string): PlayerStateIR | null {
    const listed = OPPONENT_STATES.get(span);
    if (listed !== undefined) return listed;
    const word = span.match(HAND_AT_MOST)?.[1];
    const count = word === undefined ? null : readNumberWord(word);
    return count === null ? null : { kind: "hand-at-most", count };
}

/**
 * CR 102.2 — "Draw an additional card for each opponent who has one or fewer
 * cards in hand": the engine plays two-player games (ADR 0010), where the
 * player's opponent is the other player, so the count is one or zero and the
 * effect is gated on that player's state as the ability resolves (CR 608.2h).
 */
export function eachOpponentWhoSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(EACH_OPPONENT_WHO, (span, ctx): RuleResult<SentenceIR> => {
        const match = span.match(FOR_EACH_OPPONENT_WHO);
        if (match === null) return inner.run(span, ctx);
        const state = readOpponentState(match[2]!);
        if (state === null)
            return fail(
                `"${match[2]}" is not a state of an opponent this grammar reads`,
                match[2]!
            );
        return gatedBody(
            { kind: "opponent-who", state },
            match[1]!,
            inner,
            span,
            ctx
        );
    });
}

// ── "Each player / opponent who <state> <verb>" (CR 608.2c) ───────────────

const EACH_PLAYER_WHO_HEAD = /^Each (player|opponent) who (.+)$/;
const FOR_EACH_OPPONENT_WHO_CANT = /^For each opponent who can't, (.+)$/;
const CANT = "can't ";
const CONTROLS_NAMED_SELF = `controls a permanent named ${SELF_MARKER}`;
const POISON_AT_LEAST = /^has (\S+) or more poison counters$/;
const CONTROLS = /^controls (an? .+)$/;

/**
 * The state that narrows the group, read from the words between "who" and
 * the verb: a permanent the player controls (CR 110.2 — read by the shared
 * controls clause, so a descriptor one site accepts is never refused here), a
 * permanent bearing the card's own name (CR 201.2), or a count of poison
 * counters (CR 122.1f). `null` when the words are none of these.
 */
function readGroupState(words: string, ctx: unknown): PlayerStateIR | null {
    if (words === CONTROLS_NAMED_SELF) return { kind: "controls-named-self" };
    const poison = words.match(POISON_AT_LEAST);
    if (poison !== null) {
        const count = readNumberWord(poison[1]!);
        return count === null ? null : { kind: "poison-at-least", count };
    }
    const controls = words.match(CONTROLS);
    if (controls === null) return null;
    const condition = powerBoundControlsRule.run(
        `you control ${controls[1]!}`,
        ctx
    );
    return condition.ok
        ? { kind: "controls", condition: condition.value }
        : null;
}

/**
 * CR 608.2c — "Each player who controls a creature with power 4 or greater
 * draws a card", "Each opponent who has three or more poison counters loses 3
 * life": the group's instruction is the sentence "Each player draws a card"
 * read by `inner`, each member performing it only when their own state holds
 * as the ability resolves. The verb's start is not marked, so every split of
 * the words after "who" is tried, shortest state first: a state the readers
 * refuse, or a body `inner` refuses, is not the split.
 *
 * CR 101.3 + CR 609.3 — "For each opponent who can't, <effect>" / "Each
 * opponent who can't <verb>": the consequence for the opponent who could not
 * carry out the instruction before it, a `could-not` gate that
 * `assembleSentences` folds onto that instruction (`who-cant`). Only the one
 * opponent of a two-player game (CR 102.2) is read: "each player who can't"
 * asks which of several players failed one sweep, refused here.
 */
export function eachPlayerWhoSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(EACH_PLAYER_WHO, (span, ctx): RuleResult<SentenceIR> => {
        const forEachCant = span.match(FOR_EACH_OPPONENT_WHO_CANT);
        if (forEachCant !== null)
            return whoCant(forEachCant[1]!, inner, ctx, span);
        const head = span.match(EACH_PLAYER_WHO_HEAD);
        if (head === null) return inner.run(span, ctx);
        const [, group, tail] = head as unknown as [string, string, string];
        if (tail.startsWith(CANT))
            return group === "opponent"
                ? whoCant(
                      `Each opponent ${tail.slice(CANT.length)}`,
                      inner,
                      ctx,
                      span
                  )
                : fail(
                      '"Each player who can\'t" names several players one instruction may have failed',
                      span
                  );
        const words = tail.split(" ");
        for (let at = 1; at < words.length; at++) {
            const state = readGroupState(words.slice(0, at).join(" "), ctx);
            if (state === null) continue;
            const body = `Each ${group} ${words.slice(at).join(" ")}`;
            const read = gatedBody(
                group === "player"
                    ? { kind: "player-who", state }
                    : { kind: "opponent-who", state, subject: true },
                body,
                inner,
                span,
                ctx
            );
            if (read.ok) return read;
        }
        return fail(
            `"who ${tail}" names no state of a player this grammar reads, followed by an instruction`,
            span
        );
    });
}

/** The "who can't" consequence: an effect sentence behind a `could-not` gate,
 *  left for `assembleSentences` to fold onto the instruction before it. */
function whoCant(
    body: string,
    inner: Rule<SentenceIR>,
    ctx: unknown,
    span: string
): RuleResult<SentenceIR> {
    const read = inner.run(capitalise(body), ctx);
    if (!read.ok) return read;
    if (read.value.role !== "effect")
        return fail(
            `"who can't" gates an effect, not a ${read.value.role}`,
            span
        );
    return ok({
        role: "who-cant" as const,
        text: span,
        effect: read.value.effect,
    });
}

// ── "for each <kind> counter on it, <effect>" (CR 122.1) ───────────────────

const FOR_EACH_COUNTER =
    /^(?:Then f|F)or each (\S+) counter on (it|this \w+|\{self\}), (.+)$/;

/**
 * CR 608.2h + CR 122.1 — "Then for each blight counter on it, each opponent
 * loses 4 life unless …": the effect is performed once per counter of the kind
 * on the ability's source, counted once as the sentence is reached. The object
 * must be that source: the lowering refuses any other reading of "it".
 */
export function eachSourceCounterSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(EACH_SOURCE_COUNTER, (span, ctx): RuleResult<SentenceIR> => {
        const match = span.match(FOR_EACH_COUNTER);
        if (match === null) return inner.run(span, ctx);
        if (!isCounterKind(match[1]!))
            return fail(`"${match[1]}" is not a kind of counter`, match[1]!);
        const holder = subjectRule.run(match[2]!, ctx);
        if (!holder.ok) return holder;
        return wrapped(match[3]!, inner, ctx, span, (effect) => ({
            frame: "forEachSourceCounter" as const,
            counter: match[1]!,
            holder: holder.value,
            effect,
        }));
    });
}

// ── "Then if creatures you control have total power N or greater, …" ────────

export const TOTAL_POWER = "total power gate";

const IF_TOTAL_POWER =
    /^Then if creatures you control have total power (\d+) or greater, (.+)$/;

/**
 * CR 208.1 + CR 608.2h — "Then if creatures you control have total power 10 or
 * greater, draw a card": the sum of their powers, read as the sentence is
 * reached, so counters an earlier sentence put on them are in it.
 *
 * Only behind "Then": right after a trigger's event the same words are an
 * intervening "if" (CR 603.4), also checked as the ability would trigger, which
 * a gate on the resolution alone would drop.
 */
export function totalPowerSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(TOTAL_POWER, (span, ctx): RuleResult<SentenceIR> => {
        const match = span.match(IF_TOTAL_POWER);
        if (match === null) return inner.run(span, ctx);
        return gatedBody(
            { kind: "total-power", atLeast: Number(match[1]) },
            match[2]!,
            inner,
            span,
            ctx
        );
    });
}

// ── "If X is N or more, …" ─────────────────────────────────────────────────

export const X_AT_LEAST = "x threshold gate";

const IF_X_AT_LEAST = /^If X is (\S+) or more, (.+)$/;

/**
 * CR 107.3 + CR 608.2h — "If X is three or more, that creature gains lifelink
 * until end of turn": the X the sentence before defined, determined once.
 * Which definitions a gate may read is the lowering's refusal to make.
 */
export function xAtLeastSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(X_AT_LEAST, (span, ctx): RuleResult<SentenceIR> => {
        const match = span.match(IF_X_AT_LEAST);
        if (match === null) return inner.run(span, ctx);
        const atLeast = readNumberWord(match[1]!);
        if (atLeast === null)
            return fail(`"${match[1]}" is not a number`, match[1]!);
        return gatedBody(
            { kind: "x-at-least", atLeast },
            match[2]!,
            inner,
            span,
            ctx
        );
    });
}

// ── "<effect> if <condition>" ───────────────────────────────────────────────

export const CONDITION_GATE = "condition gate";

/** Greedy on the instruction: the last "if" is the condition's. An option
 *  ("You may … if …"), a restriction ("Activate only if …") and a replacement
 *  ("… instead if …") are other sentences; behind a chain ("Draw two cards,
 *  then discard a card if …") the condition is the last instruction's alone,
 *  so the chain is refused. */
const IF_BEHIND =
    /^(?!If |(?:Then y|Y)ou may |Activate |.*, then )(.+)(?<! instead) if ([^,]+)$/;

/** The condition as one printed behind its instruction: a pronoun in it may
 *  name an object that instruction brings in. */
function printedBehind(condition: GateConditionIR): GateConditionIR {
    return condition.kind === "object-counters" ||
        condition.kind === "object-power"
        ? { ...condition, behind: true }
        : condition;
}

/**
 * CR 608.2c — "Then destroy all other creatures if its power is exactly 20":
 * the condition is read once the sentence before has been carried out, and
 * gates the one sentence it stands in. Behind its instruction "if" has its
 * ordinary meaning in every position; in front it is `followUpSentenceRule`'s.
 * A clause no condition reads leaves the span to `inner`.
 */
export function conditionGateSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return rule(CONDITION_GATE, (span, ctx): RuleResult<SentenceIR> => {
        const behind = span.match(IF_BEHIND);
        if (behind !== null) {
            const read = resolutionConditionRule.run(behind[2]!, ctx);
            if (read.ok)
                return gatedBody(
                    printedBehind(read.value),
                    behind[1]!,
                    inner,
                    span,
                    ctx
                );
        }
        return inner.run(span, ctx);
    });
}

/** The eight rules, outermost first: the repetition holds the whole sentence
 *  behind it, whose own "unless" is about each repetition. */
export function conditionalSentenceRule(
    inner: Rule<SentenceIR>
): Rule<SentenceIR> {
    return xAtLeastSentenceRule(
        totalPowerSentenceRule(
            eachSourceCounterSentenceRule(
                playerAvoidsSentenceRule(
                    unlessConditionSentenceRule(
                        eachOpponentWhoSentenceRule(
                            eachPlayerWhoSentenceRule(
                                conditionGateSentenceRule(inner)
                            )
                        )
                    )
                )
            )
        )
    );
}
