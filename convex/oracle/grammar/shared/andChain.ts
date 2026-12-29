/**
 * Shared sub-grammar: the "and" CHAIN — "Mill three cards and you gain 3
 * life", "Target player draws two cards and loses 2 life" (CR 608.2c).
 *
 * CR 608.2c — a spell or ability is followed "in the order written", so
 * "<clause> and <clause>" is two effects in that order, exactly as
 * "<Clause>. <Clause>." is. The twin of the ", then" chain (`thenChain.ts`):
 * both halves are read with the SAME sentence grammar a full stop would
 * introduce, the second by the reader of a sentence BEHIND the first, so a
 * pronoun there binds as it does across a full stop or is refused. They come
 * back as one `inOrder` frame: ONE sentence, so an "If you do" in front of it
 * gates both.
 *
 * What the join prints once and a full stop would print twice is restored
 * before the second half is read:
 *  - its SUBJECT ("Target player draws two cards and loses 2 life", "This
 *    creature gets +1/+0 until end of turn and can't be blocked this turn");
 *  - the X a "where X is …" tail defines for both;
 *  - the VERB of two counters of different kinds ("Put a +1/+1 counter and a
 *    lifelink counter on target creature").
 * A serial list ("A, B, and C") is the same join read from its last member.
 *
 * Asked only after the whole sentence failed to read as one, so an exact shape
 * with its own "and" keeps its reader.
 *
 * Fail-closed:
 *  - a half that is a condition, an option, a replacement or a delay governs
 *    the OTHER half too, or does not: the words do not say, so it is refused
 *    (`GOVERNS_BOTH`). An opening gate or a trailing "if" that a rule of its
 *    own peels is gone before the join is asked, and gates both halves;
 *  - a pronoun behind a head that announced no target and acted on no subject
 *    of its own may name an object the head introduced (a token, the cards
 *    drawn), which the sentence walk would bind to the SITE's object;
 *  - a shared X is read once per half, so its count must be one the first
 *    half cannot change.
 */

import { ok, type RuleResult } from "../../rule";
import type { EffectSentenceIR, SentenceIR } from "./effectClause";

const AND = " and ";

/** CR 608.2c — words that open, or sit in, a half that governs both. */
const GOVERNS_BOTH =
    /^(?:If|When|Whenever|At|For each|Until|Unless|Then|Choose)\b|\b(?:may|unless|instead|if|at the beginning|that many|that much|this way)\b/;

/** A word that names an object the first half handled (CR 608.2h). */
const POINTS_BACK =
    /\b(?:it|its|he|she|him|her|them|they|their|that (?:token|creature|card|permanent|land|artifact)|those \w+)\b/i;

/** The words that name one object handled before. */
const OBJECT_PRONOUN = /\b(?:it|he|she|him)\b/gi;

/** CR 107.3 — the X both halves print, defined once behind them. */
const WHERE_X = /^(.+), where X is (.+)$/;

/** CR 608.2h — a tally a life change, a draw or damage dealt can move. */
const MOVED_BY_THE_FIRST_HALF = /\b(?:life|hand|library|draw|drawn|damage)\b/;

/** CR 122.1 — two counters of different kinds under one verb. */
const TWO_COUNTERS =
    /^(Put an? \S+(?: strike)? counter) and (an? \S+(?: strike)? counter) on (.+)$/;

/** CR 701.3a — the source Equipment onto the permanent the first half put
 *  onto the battlefield. */
const ATTACH_TO_IT = /^attach this Equipment to it$/;

/** CR 102.1 — the player a sentence opens on. */
const PLAYER_SUBJECT =
    /^(Target player|Target opponent|Each player|Each opponent|Each other player|That player) /;

/** CR 608.2c — a verb agreeing with that player, its subject printed once. */
const ELIDED_PLAYER = /^(?:loses|gains|draws|discards|mills|sacrifices) /;

/** CR 509.1b — the combat restriction whose subject is printed once. */
const ELIDED_OBJECT = /^can't be blocked this turn$/;

/** The one object a pump or a keyword grant opens on. */
const OBJECT_SUBJECT = /^(.+?) (?:gets|gains) /;

/** CR 109.5 — "you <verb>" of an instruction the grammar reads bare. */
const YOU_INSTRUCTED =
    /^[Yy]ou (?=(?:draw|create|scry|surveil|mill|proliferate|put|return|discard|sacrifice|exile) )/;

/** CR 608.2c — a head whose own subject performs it, and a bare instruction,
 *  the controller's: "it deals 1 damage to you and draw a card" joins two
 *  subjects and prints one, which no card does. */
const HEAD_NAMES_A_SUBJECT =
    /^(?:It|He|She|This|That|Target|Another|Each|Its|Creatures|Defending)\b|^\{/;
const BARE_INSTRUCTION =
    /^(?:draw|create|scry|surveil|mill|proliferate|investigate|put|return|discard|sacrifice|exile|destroy|tap|untap|add|gain|lose|counter|search|shuffle) /;

const capital = (span: string) => span[0]!.toUpperCase() + span.slice(1);
const bareInstruction = (span: string) =>
    capital(span.replace(YOU_INSTRUCTED, ""));
const unquoted = (span: string) => span.replace(/"[^"]*"/g, "");

/** The two readers of the site, and the marker an elided object reads as. */
export interface AndChainReaders {
    readonly head: (sentence: string) => RuleResult<SentenceIR>;
    /** The sentence BEHIND `head`, as across a full stop. */
    readonly behind: (
        sentence: string,
        head: SentenceIR
    ) => RuleResult<SentenceIR>;
    /** Whether the last thing `head` did, it did to the source by name. */
    readonly actsOnSource: (head: SentenceIR) => boolean;
    readonly source: string;
    /** Whether a later pronoun has a referent of the head's own to name. */
    readonly namesReferent: (head: SentenceIR) => boolean;
    readonly announcedPronoun: string;
    /** CR 701.3a — "attach this Equipment to it": the source onto the creature
     *  the head put onto the battlefield. */
    readonly attachToEntered: () => RuleResult<SentenceIR>;
}

/** `null` when no "and" of the sentence joins two effects. */
export function readAndChain(
    span: string,
    readers: AndChainReaders
): RuleResult<SentenceIR> | null {
    const counters = span.match(TWO_COUNTERS);
    if (counters !== null)
        return readTwoCounters(
            counters[1]!,
            counters[2]!,
            counters[3]!,
            readers
        );
    const defined = span.match(WHERE_X);
    const body = defined?.[1] ?? span;
    const amount = defined?.[2] ?? null;
    for (
        let at = body.indexOf(AND);
        at !== -1;
        at = body.indexOf(AND, at + 1)
    ) {
        // CR 113.1a — a quoted ability's "and" is the granted ability's own.
        if (body.slice(0, at).split('"').length % 2 === 0) continue;
        const joined = readJoin(
            body.slice(0, at),
            body.slice(at + AND.length),
            amount,
            readers
        );
        if (joined !== null) return joined;
    }
    return null;
}

function readJoin(
    printedHead: string,
    tail: string,
    amount: string | null,
    readers: AndChainReaders
): RuleResult<SentenceIR> | null {
    const headSpan = serialHead(bareInstruction(printedHead));
    if (
        headSpan === null ||
        GOVERNS_BOTH.test(unquoted(headSpan)) ||
        GOVERNS_BOTH.test(unquoted(capital(tail)))
    )
        return null;
    const head = readers.head(withX(headSpan, amount));
    if (!head.ok || head.value.role !== "effect") return null;
    const shared =
        amount !== null && /\bX\b/.test(headSpan) && /\bX\b/.test(tail);
    if (
        shared &&
        (!leavesCountsAlone(head.value.effect) ||
            MOVED_BY_THE_FIRST_HALF.test(amount))
    )
        return null;
    if (ATTACH_TO_IT.test(tail)) {
        const attach = readers.attachToEntered();
        return attach.ok && attach.value.role === "effect"
            ? inOrder([head.value.effect, attach.value.effect])
            : null;
    }
    const restored = restoreSubject(headSpan, tail, readers);
    if (restored === null) return null;
    if (
        !restored.bound &&
        POINTS_BACK.test(unquoted(tail)) &&
        !readers.namesReferent(head.value)
    )
        return null;
    // CR 608.2c — behind an instruction to the source by name, "it" is the
    // source: never the object a trigger head named, nor an earlier target.
    const span =
        !restored.bound && readers.actsOnSource(head.value)
            ? namingSource(restored.span, readers.source)
            : restored.span;
    const second = readers.behind(withX(span, amount), head.value);
    if (!second.ok || second.value.role !== "effect") return null;
    const effect = restored.chosenPlayer
        ? namingChosenPlayer(second.value.effect)
        : second.value.effect;
    return inOrder([head.value.effect, effect]);
}

/** `span` with its pronouns read as the source; a quoted ability keeps its
 *  own words (CR 113.1a). */
function namingSource(span: string, source: string): string {
    return span
        .split('"')
        .map((part, at) =>
            at % 2 === 0 ? part.replace(OBJECT_PRONOUN, source) : part
        )
        .join('"');
}

/** "A, B," in front of the last "and" is "A and B" (a serial list); an "and"
 *  behind no comma leaves its head as printed. */
function serialHead(printed: string): string | null {
    if (!printed.endsWith(",")) return printed;
    const list = printed.slice(0, -1);
    const at = list.lastIndexOf(", ");
    return at === -1
        ? null
        : `${list.slice(0, at)}${AND}${list.slice(at + ", ".length)}`;
}

/** CR 107.3 — a half printing X, with the definition both share. */
function withX(half: string, amount: string | null): string {
    return amount !== null && /\bX\b/.test(half)
        ? `${half}, where X is ${amount}`
        : half;
}

/** The second half as the sentence a full stop would introduce. */
function restoreSubject(
    head: string,
    tail: string,
    readers: AndChainReaders
): {
    readonly span: string;
    /** The pronoun is the join's own, already given its referent. */
    readonly bound: boolean;
    /** CR 115.1 — "that player" is the target the head announced. */
    readonly chosenPlayer?: true;
} | null {
    if (HEAD_NAMES_A_SUBJECT.test(head) && BARE_INSTRUCTION.test(tail))
        return null;
    if (/^(?:gain|lose) /.test(tail))
        return { span: `You ${tail}`, bound: false };
    if (ELIDED_PLAYER.test(tail)) {
        const subject = head.match(PLAYER_SUBJECT)?.[1];
        if (subject === undefined) return null;
        return subject.startsWith("Target ")
            ? { span: `That player ${tail}`, bound: true, chosenPlayer: true }
            : { span: `${subject} ${tail}`, bound: true };
    }
    if (ELIDED_OBJECT.test(tail)) {
        const subject = head.match(OBJECT_SUBJECT)?.[1];
        // An "and" in front of the verb is an earlier member of the list.
        if (subject === undefined || subject.includes(AND)) return null;
        return {
            span: `${/^(?:Another t|T)arget /.test(subject) ? readers.announcedPronoun : subject} ${tail}`,
            bound: true,
        };
    }
    return { span: bareInstruction(tail), bound: false };
}

/** CR 122.1 — each kind is put on the one object, in the order printed. */
function readTwoCounters(
    first: string,
    second: string,
    object: string,
    readers: AndChainReaders
): RuleResult<SentenceIR> | null {
    const head = readers.head(`${first} on ${object}`);
    if (!head.ok || head.value.role !== "effect") return null;
    if (!readers.namesReferent(head.value)) return null;
    const again = /\btarget\b/.test(object) ? "it" : object;
    const tail = readers.behind(`Put ${second} on ${again}`, head.value);
    if (!tail.ok || tail.value.role !== "effect") return null;
    return inOrder([head.value.effect, tail.value.effect]);
}

/** CR 608.2h — a head that moves no object, so a count of permanents or cards
 *  reads the same behind it. State-based actions wait for the resolution to
 *  end (CR 704.3). */
function leavesCountsAlone(effect: EffectSentenceIR): boolean {
    if (effect.kind === undefined)
        return effect.frames.every(
            (frame) =>
                frame.frame === "inOrder" &&
                frame.effects.every(leavesCountsAlone)
        );
    if (effect.kind === "conjunction")
        return effect.effects.every(leavesCountsAlone);
    return (
        effect.kind === "life" ||
        effect.kind === "draw" ||
        effect.kind === "deal-damage"
    );
}

/** CR 115.1 + CR 608.2c — the elided subject is the player target the head
 *  announced, never the player a trigger head named. */
function namingChosenPlayer<T>(node: T): T {
    if (typeof node !== "object" || node === null) return node;
    if (Array.isArray(node)) return node.map(namingChosenPlayer) as T;
    if ((node as { kind?: unknown }).kind === "that-player")
        return { ...node, kind: "chosen-player" };
    return Object.fromEntries(
        Object.entries(node).map(([key, value]) => [
            key,
            namingChosenPlayer(value),
        ])
    ) as T;
}

function inOrder(effects: readonly EffectSentenceIR[]): RuleResult<SentenceIR> {
    return ok({
        role: "effect" as const,
        effect: { frames: [{ frame: "inOrder" as const, effects }] },
    });
}
