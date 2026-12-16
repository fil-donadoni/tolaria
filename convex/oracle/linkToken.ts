/**
 * Lowering, card pass: the token a departure head names.
 *
 * "When the token leaves the battlefield, …" (Dance of Many) reads the token
 * ANOTHER ability of the same card created, and no line can see the other. The
 * engine knows that token by the id its creator stored (`linkedTokenId`,
 * CR 603.10a — the token is gone when the trigger is collected), which holds
 * ONE id and is written by a token COPY alone (`createTokenCopy`;
 * `createToken` links nothing). So the head compiles only beside exactly one
 * instruction that creates a token, and that one a single copy made by the
 * permanent's own enters ability, which resolves once for the object: any
 * other card leaves "the token" without its one referent, and is refused.
 */

import type { TriggerHead } from "../cards/compiledTriggers";
import type { EffectOp } from "../cards/types";
import { collectOps } from "./linkExile";

/** A lowered trigger, as far as this pass reads it. */
interface LinkableTrigger {
    readonly head: TriggerHead;
    readonly effects: readonly EffectOp[];
}

/** CR 701.7a — the Ops that create a token. */
const TOKEN_CREATORS: ReadonlySet<unknown> = new Set<EffectOp["op"]>([
    "createToken",
    "createTokenCopy",
]);

/** CR 603.2 — a union names the token when either of its halves does. */
function namesLinkedToken(head: TriggerHead): boolean {
    if (head.kind === "union") return head.heads.some(namesLinkedToken);
    return "scope" in head && head.scope === "linked-token";
}

/** CR 603.6a — the trigger is the permanent's own enters ability and creates
 *  one token copy, unconditionally. */
function createsTheToken(trigger: LinkableTrigger): boolean {
    return (
        trigger.head.kind === "entered" &&
        trigger.head.scope === "self" &&
        trigger.effects.some(
            (op) => op.op === "createTokenCopy" && op.count === undefined
        )
    );
}

/**
 * Why a card whose trigger names "the token" cannot compile, or null — also
 * for a card naming none. `granted` are the triggers it grants: one naming
 * "the token" has the grantee as its source, which created none. `others` are
 * the card's remaining abilities, read only for the tokens they create.
 */
export function linkedTokenRefusal(
    triggers: readonly LinkableTrigger[],
    granted: readonly LinkableTrigger[],
    others: readonly unknown[]
): string | null {
    if (granted.some((trigger) => namesLinkedToken(trigger.head)))
        return '"the token" in a granted ability names a token its source never created (CR 603.10a)';
    if (!triggers.some((trigger) => namesLinkedToken(trigger.head)))
        return null;
    const ops: Record<string, unknown>[] = [];
    collectOps([triggers, granted, others], ops);
    const creating = ops.filter((op) => TOKEN_CREATORS.has(op.op));
    return creating.length === 1 && triggers.some(createsTheToken)
        ? null
        : '"the token" names no single token copy this card\'s enters ability creates (CR 603.10a)';
}
