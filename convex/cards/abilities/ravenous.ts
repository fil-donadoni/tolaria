// Ravenous (CR 702.156) — a replacement effect AND a triggered ability, both
// expanded from the bare `staticAbilities` string `"ravenous"` at the
// `getDefinition` seam (ADR 0054), the modular shape: a card declares only the
// string, so the keyword can never be printed with nothing enforcing it, and
// neither half can ship without the other.
//
// CR 702.156a: "Ravenous represents both a replacement effect and a triggered
// ability. 'Ravenous' means 'This permanent enters with X +1/+1 counters on
// it' and 'When this permanent enters, if X is 5 or more, draw a card.'"
//
// THE REPLACEMENT HALF is a CR 614.1c "enters with" clause, so it becomes an
// `entersWith.counters` entry with the `"X"` count, which
// `applyEntersWithCounters` resolves off the resolving spell's announced X
// (`cards/entersWith.ts`).
//
// THE TRIGGERED HALF is a self `enteredTrigger` with a CR 603.4
// intervening-if, checked as the event occurs (`conditionOnSelf`) and again on
// resolution (`interveningIf`). Both read `chosenXOnCast` — the serialized
// snapshot of X that `finalizeSpellResolution` writes onto the permanent —
// never the +1/+1 counter count (a pump or -1/-1 counters move it; X never
// moves) and never `getX()` (the trigger resolves after the spell's stack
// item is gone). CR 107.3m: both halves read the X of the spell that became
// the permanent; a permanent that entered any other way has no such spell, so
// `chosenXOnCast` is absent, reads 0, and neither counter nor draw happens.
//
// One entry clause and one trigger per declared instance. Idempotent by
// counting: a definition that already declares the clause (an `"X"` +1/+1
// entry) and a trigger stamped `keyword: "ravenous"` gains nothing.

import type { ExpandedCardDefinition, TriggeredAbility } from "../types";
import { expandKeywordTrigger } from "../compiledTriggers";

const RAVENOUS_PATTERN = /^ravenous$/i;

/** The id of the injected trigger — one for every instance. */
export const RAVENOUS_TRIGGER_ID = "ravenous-draw";

/** The binding string the trigger is stamped with (CR 702.1d). */
const RAVENOUS_KEYWORD = "ravenous";

/** CR 702.156a — "if X is 5 or more". */
const RAVENOUS_DRAW_THRESHOLD = 5;

const xIsFiveOrMore = (self: { chosenXOnCast?: number }): boolean =>
    (self.chosenXOnCast ?? 0) >= RAVENOUS_DRAW_THRESHOLD;

/** CR 702.156a — the triggered half. */
export const RAVENOUS_TRIGGER: TriggeredAbility = {
    ...expandKeywordTrigger({
        id: RAVENOUS_TRIGGER_ID,
        oracleText:
            "Ravenous — When this permanent enters, if X is 5 or more, draw a card.",
        head: { kind: "entered", scope: "self" },
        // CR 603.4 — checked as the permanent enters …
        conditionOnSelf: xIsFiveOrMore,
        // … and again as the trigger resolves.
        interveningIf: (_event, self) => xIsFiveOrMore(self),
        effects: [{ op: "draw", player: "controller", count: 1 }],
    }),
    keyword: RAVENOUS_KEYWORD,
};

/** How many `"ravenous"` instances a definition prints. */
export function countRavenous(
    staticAbilities: ReadonlyArray<string> | undefined
): number {
    if (!staticAbilities) return 0;
    let n = 0;
    for (let i = 0; i < staticAbilities.length; i++) {
        if (RAVENOUS_PATTERN.test(staticAbilities[i].trim())) n++;
    }
    return n;
}

/** ADR 0054 keyword expansion — per instance of `ravenous`, one CR 702.156a
 *  `"X"` +1/+1 entry clause and one draw trigger. Returns the input unchanged
 *  without the keyword or when already complete; never mutates it;
 *  idempotent. */
export function expandRavenous(
    def: ExpandedCardDefinition
): ExpandedCardDefinition {
    const instances = countRavenous(def.staticAbilities);
    if (instances === 0) return def;
    const counters = def.entersWith?.counters ?? [];
    const declaredCounters = counters.filter(
        (c) => c.type === "+1/+1" && c.count === "X"
    ).length;
    const missingCounters = Math.max(0, instances - declaredCounters);
    const triggers = def.triggeredAbilities ?? [];
    const declaredTriggers = triggers.filter(
        (t) => t.keyword === RAVENOUS_KEYWORD
    ).length;
    const missingTriggers = Math.max(0, instances - declaredTriggers);
    if (missingCounters === 0 && missingTriggers === 0) return def;
    return {
        ...def,
        entersWith: {
            ...def.entersWith,
            counters: counters.concat(
                Array.from({ length: missingCounters }, () => ({
                    type: "+1/+1",
                    count: "X" as const,
                }))
            ),
        },
        triggeredAbilities: triggers.concat(
            Array.from({ length: missingTriggers }, () => RAVENOUS_TRIGGER)
        ),
    };
}
