// The text between quotation marks: ONE reader, whatever sentence prints it.
//
// CR 113.1a — an ability granted in quotation marks is exactly what it would
// be if it were printed on the object it is granted to. So the quote is read
// by the SAME slots that read a printed line, and what changes from one
// sentence to the next is only the HOST: a group ('Creatures you control have
// "…"'), a token description ('create a 1/1 … creature token with "…"'), the
// permanent an animation describes. The host is this reader's argument
// (`readAbilityOnHost`): it says which words "this <noun>" may name it by and
// which card types it has. A quote the slots refuse refuses the whole line.
//
// The slots read their effects through `effectClause`, so `effectClause` and
// `tokenSpec` cannot import them (import cycle at module evaluation).
// `staticClause` — which already imports the slots — registers them here once,
// and every caller reaches them at parse time. An unregistered reader refuses
// the quote (fail-closed, ADR 0105 § 2) rather than guessing.

import { fail, ok, type RuleResult } from "../../rule";
import type { CardType } from "../../../cards/types";
import type { ParseContext } from "../../types";
import type { SlotIR, TriggeredAbilityIR } from "../ir";
import type { QuotedAbilityIR } from "./staticClause";

/** What a quoted ability is granted to. */
export interface QuotedHost {
    /** The card types the host is known to have. Never empty: the slots ask
     *  whether a permanent is what they are reading. */
    readonly types: readonly CardType[];
    /** The nouns "this <noun>" may name the host by, lower case. */
    readonly nouns: readonly string[];
}

/**
 * Everything a quote may hold: an activated, mana or triggered ability, a
 * keyword line ("Ward—Pay 2 life.") or a static ability ("This token can't
 * block."). Which of them a host can CARRY is the caller's question: each
 * refuses the kinds its lowering has no encoding for.
 */
export type HostAbilityIR =
    | QuotedAbilityIR
    | Extract<SlotIR, { kind: "keywords" } | { kind: "static" }>;

/** A quoted ability with its own Oracle text, full stop included. */
export interface AbilityOnHostIR {
    readonly text: string;
    readonly ability: HostAbilityIR;
}

type SlotReader<T> = (text: string, ctx: ParseContext) => RuleResult<T>;

interface QuotedReaders {
    /** The activated, mana and triggered slots. */
    readonly abilities: SlotReader<QuotedAbilityIR>;
    /** Every slot a quote may belong to. */
    readonly any: SlotReader<HostAbilityIR>;
    /** The triggered slot alone, for a sentence that creates such an ability
     *  without quoting it (CR 603.7a). */
    readonly triggered: SlotReader<TriggeredAbilityIR>;
}

let readers: QuotedReaders | null = null;

export function registerQuotedAbilityReaders(read: QuotedReaders): void {
    readers = read;
}

const UNREGISTERED = "no quoted-ability reader registered";

/** The context a quote is read in: its host's type line and nothing of the
 *  sentence around it. What the outer ability's head or host names ("that
 *  player", "enchanted creature") the granted ability never saw. */
function onHost(
    { card, selfMarker }: ParseContext,
    types: readonly CardType[]
): ParseContext {
    return {
        card,
        selfMarker,
        typeLine: { types, supertypes: [], subtypes: [], hostTypeOnly: true },
    };
}

/**
 * Words after "this" that name no object: the ability itself, a stretch of
 * time, the mana it made, or "this way".
 */
const NOT_AN_OBJECT: ReadonlySet<string> = new Set([
    "ability",
    "turn",
    "combat",
    "mana",
    "way",
]);

/**
 * CR 201.5a — why `text` names an object other than its host, or null. The
 * card's own name inside the quote is the CARD, and "this enchantment" on a
 * creature host is the granting enchantment; lowered, either would bind to
 * `$source`, which for a granted ability is the host.
 */
function namesAnotherObject(
    text: string,
    host: QuotedHost,
    ctx: ParseContext
): string | null {
    if (text.includes(ctx.selfMarker))
        return "a granted ability naming its source";
    for (const [, noun] of text.matchAll(/\bthis (\w+)/gi)) {
        const word = noun!.toLowerCase();
        if (!NOT_AN_OBJECT.has(word) && !host.nouns.includes(word))
            return `a granted ability naming "this ${noun}", not its recipient`;
    }
    return null;
}

/** Reads `text`, full stop included, as a triggered ability under `ctx`. */
export function readTriggeredAbility(
    text: string,
    ctx: ParseContext
): RuleResult<TriggeredAbilityIR> {
    return readers === null
        ? fail(UNREGISTERED, text)
        : readers.triggered(text, ctx);
}

/** Reads `text` as an ability of `host` (CR 113.1a). */
export function readAbilityOnHost(
    text: string,
    host: QuotedHost,
    ctx: ParseContext
): RuleResult<AbilityOnHostIR> {
    if (readers === null) return fail(UNREGISTERED, text);
    const foreign = namesAnotherObject(text, host, ctx);
    if (foreign !== null) return fail(foreign, text);
    const ability = readers.any(text, onHost(ctx, host.types));
    return ability.ok ? ok({ text, ability: ability.value }) : ability;
}

/**
 * Reads `text` as an ability of the source an animation describes ("… becomes
 * a 1/1 black Skeleton creature with "{B}: Regenerate this creature""): a
 * creature while the grant lasts, so "this creature" names it.
 */
export function readQuotedAbilityOf(
    text: string,
    ctx: ParseContext
): RuleResult<QuotedAbilityIR> {
    if (readers === null) return fail(UNREGISTERED, text);
    return readers.abilities(text, onHost(ctx, ["Creature"]));
}
