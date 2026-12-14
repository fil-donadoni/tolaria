// `spellKickedTrigger` — factory for "Whenever [a player] kicks a spell"
// triggered abilities (CR 702.33d: "If a spell's controller declares the
// intention to pay any of that spell's kicker costs, that spell has been
// 'kicked.' If a spell has two kicker costs or has multikicker, it may be
// kicked multiple times.").
//
// `SPELL_KICKED` is emitted once per KICK from the single cast choke point
// (`emitSpellCastEvent`, `gre/kicker.ts`), so a Multikicker spell kicked three
// times fires this three times — the factory adds no once-per-batch gate. A
// COPY of a kicked spell emits nothing (CR 707.10: a copy isn't cast), so no
// player kicked it. This factory only narrows the event, gates the kicker's
// relation to the trigger's controller (CR 109.5: "you" is the triggered
// ability's controller) and applies the shared `SpellFilter` to the kicked
// spell's characteristics the event snapshots.

import type {
    EffectOp,
    GameEvent,
    PermanentView,
    TriggeredAbility,
} from "../../types";
import type { SpellFilter } from "../../filters";
import { matchesSpellFilter } from "../../filters";
import { withFactoryHead } from "./shared";

/** Who must have kicked the spell, relative to the trigger source's
 *  controller (CR 109.5): "you" is "whenever you kick a spell", "opponents"
 *  "whenever an opponent kicks a spell", "any" "whenever a player kicks a
 *  spell". */
export type SpellKickedScope = "you" | "opponents" | "any";

export interface SpellKickedTriggerArgs {
    id: string;
    oracleText: string;
    scope: SpellKickedScope;
    /** Optional narrowing of the kicked spell (types / subtypes / colours),
     *  the same `SpellFilter` the cast head takes. */
    filter?: SpellFilter;
    /** Effect Script (ADR 0045), run with the source's controller and
     *  `$source` bound. */
    effects: EffectOp[];
}

function matchesSpellKickedScope(
    scope: SpellKickedScope,
    kicker: string,
    self: PermanentView
): boolean {
    switch (scope) {
        case "you":
            return kicker === self.controllerId;
        case "opponents":
            return kicker !== self.controllerId;
        case "any":
            return true;
    }
}

/** Builds a `TriggeredAbility` listening for `SPELL_KICKED` (CR 702.33d). */
export function spellKickedTrigger(
    args: SpellKickedTriggerArgs
): TriggeredAbility {
    return withFactoryHead(
        {
            id: args.id,
            oracleText: args.oracleText,
            event: "SPELL_KICKED",
            matches: (event: GameEvent, self: PermanentView): boolean =>
                event.type === "SPELL_KICKED" &&
                matchesSpellKickedScope(args.scope, event.casterId, self) &&
                (args.filter === undefined ||
                    matchesSpellFilter(
                        {
                            types: event.spellTypes,
                            subtypes: event.spellSubtypes,
                            colors: event.spellColors,
                        },
                        args.filter
                    )),
            effects: args.effects,
        },
        args
    );
}
