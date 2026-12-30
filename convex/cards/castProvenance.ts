// "You cast it", "it was cast", "from your hand": the one question a permanent
// is asked about the spell that became it (CR 400.7d), and its one answer.
//
// Three sites ask it: a trigger's intervening "if" (`compiledTriggers.ts`), an
// "enters with counters" replacement (`entersWith.ts`) and a sentence of an
// enters trigger's effect (`gre/effects/interpreter.ts`). Each brings its own
// record of the cast; the question is read here.
//
// Lives under `convex/cards/` (pure, no engine import at runtime) because the
// client evaluates definitions too.

import type { CastFromZone } from "../gre/state/declarations";
import type { PermanentEnteredEvent } from "./types";

/**
 * What is asked of the cast.
 *
 * `{}` is "it was cast". `by: "you"` is "you cast it": a permanent spell whose
 * control changed on the stack (CR 112.2) was cast, but not by the player it
 * enters under. `from: "your-hand"` narrows either to a spell cast out of the
 * caster's own hand (CR 601.2a). `negated` is the whole question's complement:
 * "you didn't cast it from your hand" holds for a permanent cast from
 * anywhere else, and for one that was never cast.
 */
export interface CastProvenanceTest {
    readonly by?: "you";
    readonly from?: "your-hand";
    readonly negated?: true;
}

/** The cast that became the permanent. A permanent that was not cast (put onto
 *  the battlefield, a token, a copy of a spell, CR 707.10) has none. */
export interface CastRecord {
    /** CR 601.2 — the player who cast the spell, whoever controlled it since. */
    readonly casterId: string;
    /** CR 601.2a — the zone it was cast from. */
    readonly fromZone: CastFromZone;
    /** CR 108.3 — the card's owner: whose hand "from hand" was. */
    readonly ownerId: string;
}

/** Whether the cast (or its absence) answers the question. `youId` is the
 *  player "you" names (CR 109.5). */
export function castProvenanceHolds(
    test: CastProvenanceTest,
    cast: CastRecord | undefined,
    youId: string
): boolean {
    const holds =
        cast !== undefined &&
        (test.by === undefined || cast.casterId === youId) &&
        (test.from === undefined ||
            (cast.fromZone === "hand" && cast.ownerId === cast.casterId));
    return test.negated === true ? !holds : holds;
}

/**
 * The cast an entry event records, or `undefined` for a permanent that was not
 * cast. The event names the caster and the owner only where they are not the
 * player the permanent entered under, and an event written before the zone was
 * recorded reads as the ordinary cast from hand.
 */
export function castRecordOfEntry(
    event: PermanentEnteredEvent
): CastRecord | undefined {
    if (event.wasCast !== true) return undefined;
    const casterId = event.castByPlayerId ?? event.controllerId;
    return {
        casterId,
        fromZone: event.castFromZone ?? "hand",
        ownerId: event.castCardOwnerId ?? casterId,
    };
}

/**
 * CR 603.4 — "it entered from your graveyard or you cast it from your
 * graveyard", for an entry that came out of a graveyard (`enteredFromGraveyard`).
 * A card is only ever in its owner's graveyard (CR 400.3), so the graveyard was
 * `youId`'s exactly when the card is theirs. Put onto the battlefield, that is
 * the whole question; cast, `youId` must also be the caster: an opponent who
 * cast your card from your graveyard did not put it there from your graveyard,
 * and you did not cast it.
 */
export function enteredFromYourGraveyard(
    event: PermanentEnteredEvent,
    youId: string
): boolean {
    const cast = castRecordOfEntry(event);
    const ownerId = event.ownerId ?? cast?.ownerId ?? event.controllerId;
    return ownerId === youId && (cast === undefined || cast.casterId === youId);
}
