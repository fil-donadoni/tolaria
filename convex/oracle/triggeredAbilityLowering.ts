// The triggered ability a resolving effect creates (CR 603.7a), lowered by the
// function a printed one is.
//
// `lowerTriggered.ts` lowers its body through `lowerEffects.ts`, which must
// reach it back for a sentence that creates a trigger ("Whenever a creature
// enters this turn, …"). It registers itself here once and is reached at call
// time; unregistered, the sentence is refused (ADR 0105 § 2).

import type { LowerTriggerResult } from "./lowerTriggered";
import type { TriggeredAbilityIR } from "./grammar/ir";

type TriggeredAbilityLowerer = (input: {
    readonly id: string;
    readonly oracleText: string;
    readonly cardName: string;
    readonly head: TriggeredAbilityIR["head"];
    readonly effects: TriggeredAbilityIR["effects"];
}) => LowerTriggerResult;

let lowerer: TriggeredAbilityLowerer | null = null;

export function registerTriggeredAbilityLowerer(
    lower: TriggeredAbilityLowerer
): void {
    lowerer = lower;
}

export const lowerCreatedTrigger: TriggeredAbilityLowerer = (input) =>
    lowerer === null
        ? { ok: false, reason: "no triggered-ability lowering registered" }
        : lowerer(input);
