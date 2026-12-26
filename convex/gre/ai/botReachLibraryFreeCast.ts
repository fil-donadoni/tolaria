/**
 * Does a spell take cards off the top of the holder's own library and let the
 * holder cast them free as it resolves ("Exile cards from the top of your
 * library until … You may cast any number of spells from among them without
 * paying their mana costs", CR 608.2g)?
 *
 * Such a spell is worth the spells it finds, and the position's filler library
 * is basic lands: a walk that stops on a nonland card or on a total mana value
 * never stops there, exiles the whole library and casts nothing, so the holder
 * loses to its next draw (CR 704.5b) and passing is right. The card read
 * `never-chosen` — a limit of the harness, not a fact about the Bot. The pose
 * gives it what a draw spell gets, a library holding the drawn spell.
 *
 * The claim is read off the link, not the wording: a `revealUntilMatch` or
 * `exileTopOfLibrary` of the CONTROLLER's library whose binding a free
 * `castDuringResolution` of the same script casts from.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import type { CardDefinition, RevealRouteDestination } from "../../cards/types";
import { etbAbilities } from "./botReachTriggers";

/** Every Op record of a script, at any depth. */
function opsOf(node: unknown): Record<string, unknown>[] {
    if (Array.isArray(node)) return node.flatMap(opsOf);
    if (node === null || typeof node !== "object") return [];
    const record = node as Record<string, unknown>;
    const nested = Object.values(record).flatMap(opsOf);
    return typeof record.op === "string" ? [record, ...nested] : nested;
}

function castsFreeOffLibrary(script: unknown): boolean {
    const ops = opsOf(script);
    const walked = new Set<unknown>();
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (op.player !== "controller") continue;
        if (op.op === "revealUntilMatch") walked.add(op.bind);
        if (op.op === "exileTopOfLibrary") walked.add(op.bindAll);
    }
    walked.delete(undefined);
    return ops.some(
        (op) =>
            op.op === "castDuringResolution" &&
            op.free === true &&
            walked.has((op.card as { ref?: unknown } | undefined)?.ref)
    );
}

/** Does the SPELL's own script (its effects or one mode's) cast free the cards
 *  it takes off the top of the holder's library? */
export function freeCastsOffOwnLibrary(def: CardDefinition): boolean {
    return (
        castsFreeOffLibrary(def.effects) ||
        (def.modes ?? []).some((mode) => castsFreeOffLibrary(mode.effects))
    );
}

/** Every binding name a `{ ref }` reads, at any depth. */
function refsOf(node: unknown): Set<unknown> {
    const refs = new Set<unknown>();
    const visit = (n: unknown): void => {
        if (Array.isArray(n)) return n.forEach(visit);
        if (n === null || typeof n !== "object") return;
        const record = n as Record<string, unknown>;
        if (typeof record.ref === "string") refs.add(record.ref);
        Object.values(record).forEach(visit);
    };
    visit(node);
    return refs;
}

/** The `rest` destinations that take a walk's misses OUT of the library: a
 *  destination added later reads as staying until it is listed here. */
const LEAVES_LIBRARY: ReadonlySet<unknown> = new Set<RevealRouteDestination>([
    "battlefield",
    "hand",
    "graveyard",
    "exile",
]);

/** CR 704.5b — a `revealUntilMatch` of the CONTROLLER's library whose misses
 *  leave it (`rest` is a zone, never back into the library) and whose hit a
 *  later Op of the same script reads through its binding. */
function walksOwnLibraryForHit(script: unknown): boolean {
    if (!Array.isArray(script)) return false;
    for (let i = 0; i < script.length; i++) {
        const op = script[i] as Record<string, unknown> | null;
        if (op?.op !== "revealUntilMatch" || op.player !== "controller")
            continue;
        if (!LEAVES_LIBRARY.has(op.rest)) continue;
        if (typeof op.bind !== "string") continue;
        if (refsOf(script.slice(i + 1)).has(op.bind)) return true;
    }
    return false;
}

/**
 * Does the card walk the holder's own library for a card it then uses — the
 * SPELL's script (its effects or one mode's) or one of its ETB Abilities
 * ("When this enters, exile cards from the top of your library until you
 * exile a nonland card. That card gains …")?
 *
 * A walk whose misses leave the library never stops on the filler pile of
 * basic lands: it exiles the whole library, the later Op finds nothing, and
 * the holder loses to its next draw (CR 704.5b), so passing is right. The
 * pose gives it the library a draw spell gets, holding cards the walk stops
 * on. A walk whose hit nothing reads makes no claim.
 */
export function walksOwnLibraryForUsedHit(def: CardDefinition): boolean {
    const scripts: unknown[] = [def.effects];
    (def.modes ?? []).forEach((mode) => scripts.push(mode.effects));
    etbAbilities(def).forEach((t) => {
        scripts.push(t.effects);
        (t.modes ?? []).forEach((mode) => scripts.push(mode.effects));
    });
    return scripts.some(walksOwnLibraryForHit);
}
