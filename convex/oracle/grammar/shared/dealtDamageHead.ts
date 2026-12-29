/**
 * "when[ever] <recipient> is dealt [combat | noncombat] damage" — the damage
 * RECEIVER's trigger head (CR 120.3), one reader over three arguments:
 *
 *  - WHO is dealt the damage: the source itself, its host
 *    ("enchanted / equipped creature", CR 303.4b / CR 301.5a), or a player —
 *    "you're", "an opponent is", "one or more opponents are";
 *  - the KIND, read once by `readDealtDamage`: any damage, combat damage
 *    (CR 120.2a) or noncombat damage (CR 120.2b);
 *  - ONE or EACH: "one or more opponents" fires once for damage dealt at
 *    once (CR 603.2c), every other subject once per damage event.
 *
 * A permanent group ("a creature you control is dealt damage") is the shared
 * trigger subject's verb (`triggerSubjectHeads.ts`), which reuses
 * `readDealtDamage`: the damage event snapshots its recipient (CR 603.10), so
 * a creature lethal damage already put into a graveyard still matches.
 */

import { isSelfPhrase } from "./cost";
import type { TriggerHeadIR } from "./triggerHead";
import { readHostSubject } from "./triggerSubject";

/** CR 120.2a / 120.2b — the kind of damage the words narrow to; absent is
 *  damage of any kind. */
export type DamageKindIR = "combat" | "noncombat";

const KIND_WORDS: ReadonlyMap<string, DamageKindIR | null> = new Map<
    string,
    DamageKindIR | null
>([
    ["damage", null],
    ["combat damage", "combat"],
    ["noncombat damage", "noncombat"],
]);

/**
 * CR 120.2 — the shared piece: "dealt damage", "dealt combat damage" or
 * "dealt noncombat damage", read whole; `null` for any other words (an
 * amount, "excess", a turn qualifier).
 */
export function readDealtDamage(
    phrase: string
): { readonly damage?: DamageKindIR } | null {
    const m = /^dealt (.+)$/.exec(phrase.toLowerCase());
    if (m === null) return null;
    const kind = KIND_WORDS.get(m[1]!);
    if (kind === undefined) return null;
    return kind === null ? {} : { damage: kind };
}

/** CR 102.2 — a player recipient, as the subject prints it with
 *  its verb: "one or more" (CR 603.2c) is the plural "are". */
const PLAYER_SUBJECTS: ReadonlyMap<
    string,
    { readonly player: "you" | "opponent"; readonly oneOrMore?: true }
> = new Map([
    ["you're", { player: "you" as const }],
    ["an opponent is", { player: "opponent" as const }],
    [
        "one or more opponents are",
        { player: "opponent" as const, oneOrMore: true as const },
    ],
]);

const SPAN = /^(when|whenever) (.+?) (dealt .+)$/i;

/**
 * The head, or `null` when the span is not "<opener> <recipient> dealt
 * <kind>" over a recipient this reader names.
 */
export function matchDealtDamageHead(span: string): TriggerHeadIR | null {
    const m = SPAN.exec(span);
    if (m === null) return null;
    const dealt = readDealtDamage(m[3]!);
    if (dealt === null) return null;
    const subject = m[2]!;
    const player = PLAYER_SUBJECTS.get(subject.toLowerCase());
    if (player !== undefined)
        return {
            kind: "damage-taken",
            scope: "player",
            ...player,
            ...dealt,
        };
    if (!subject.toLowerCase().endsWith(" is")) return null;
    const object = subject.slice(0, -" is".length);
    // The source itself.
    if (isSelfPhrase(object))
        return { kind: "damage-taken", scope: "self", ...dealt };
    // CR 303.4b / CR 301.5a — the creature the source is attached to.
    const host = readHostSubject(object.toLowerCase());
    if (host !== null && host.noun === "Creature")
        return { kind: "damage-taken", scope: "host", ...dealt };
    return null;
}
