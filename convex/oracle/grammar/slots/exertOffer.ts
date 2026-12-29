/**
 * Slot: the offer to exert a creature as it attacks (CR 701.43d).
 *
 * "You may exert this creature as it attacks." is a static ability, an optional
 * cost to attack (CR 508.1g). The "When you do, …" printed in the same
 * paragraph is a triggered ability LINKED to it (CR 607.2h): it refers only to
 * an exert paid through this offer. One printed line is therefore two abilities,
 * and this slot hands the second one, as a line of its own, to the triggered
 * slot, whose sentences and pronouns it shares: "it" is the source.
 *
 * Fail-closed: the offer is read at its one printed spelling. An offer gated on
 * a state ("If this creature hasn't been exerted this turn, …") is refused.
 */

import { fail, ok, rule, type Rule } from "../../rule";
import type { ParseContext } from "../../types";
import type { SlotIR } from "../ir";
import { TRIGGERED_SLOT, triggeredSlot } from "./triggered";

export const EXERT_OFFER_SLOT = "exert-offer";

const EXERT_OFFER =
    /^(You may exert (?:this creature|\{self\}) as it attacks\.)(?: (When you do, .+))?$/;

export const exertOfferSlot: Rule<SlotIR> = rule(
    EXERT_OFFER_SLOT,
    (span, ctx) => {
        const match = span.match(EXERT_OFFER);
        if (match === null) return fail("not an offer to exert", span);
        const [, offer, linked] = match;
        if (linked === undefined)
            return ok({ kind: "exert-offer" as const, offer: offer! });
        const body = triggeredSlot.run(linked, {
            ...(ctx as ParseContext),
            linkedToExertOffer: true as const,
        });
        if (!body.ok) return body;
        return ok({
            kind: "exert-offer" as const,
            offer: offer!,
            linked: { line: linked, slot: TRIGGERED_SLOT, ir: body.value },
        });
    }
);
