import { getEffectiveColors } from "./effectiveColors";
import { readEffectivePT } from "./effectivePT";
import {
    matchesPermanentFilter,
    permanentFilterReadsPower,
    permanentFilterReadsSupertypes,
    type PermanentFilter,
} from "./filters";
import { liveSupertypesOf, type SupertypeView } from "./snowReads";
import {
    abilityControllerOf,
    chosenColorOf,
    type PermanentView,
    type TriggerStateView,
} from "./types";

/**
 * CR 109.5 — how many of `player`'s battlefield permanents `filter` matches,
 * counting no further than `cap` (a caller that only needs "at least N").
 * Reads the LIVE colours through the one authority every other colour read
 * uses. `self` is the source whose ability's controller "you" names.
 *
 * CR 613.4 — a filter bounding POWER ("if you control a creature with power 4
 * or greater") reads each permanent's EFFECTIVE power through the layer
 * reader when the caller hands its `state`: the engine passes its raw
 * `GameState` as the view, whose instances carry BASE power only, so a +1/+1
 * counter or an anthem would otherwise go uncounted.
 *
 * CR 205.4a — a SUPERTYPE clause ("if you control no snow lands") reads each
 * permanent's live supertypes through `liveSupertypesOf`, the authority the
 * cost filters use: the raw instance carries no `supertypes` field, so the
 * clause would otherwise match nothing (and its negative everything).
 *
 * The one count behind every board-state "controls" read off a
 * `TriggerStateView`: a trigger's intervening-if (`cards/compiledTriggers.ts`)
 * and an activated ability's `activationCondition`
 * (`gre/activationPrecondition.ts`), so the two never disagree on what a
 * permanent matches.
 */
export function countControlledMatching(
    player: TriggerStateView["players"][number],
    filter: PermanentFilter,
    self: PermanentView,
    cap = Infinity,
    state?: TriggerStateView
): number {
    let matched = 0;
    const layeredPower =
        state !== undefined && permanentFilterReadsPower(filter);
    const readsSupertypes = permanentFilterReadsSupertypes(filter);
    const permanentList = player.battlefield;
    for (let i = 0; i < permanentList.length; i++) {
        const permanent = permanentList[i];
        if (
            matchesPermanentFilter(
                {
                    id: permanent.id,
                    types: permanent.types,
                    subtypes: permanent.subtypes,
                    supertypes:
                        permanent.supertypes ??
                        (readsSupertypes
                            ? liveSupertypesOf(permanent as SupertypeView)
                            : undefined),
                    staticAbilities: permanent.staticAbilities,
                    controllerId: permanent.controllerId,
                    isToken: permanent.isToken,
                    // CR 110.5 — tapped / untapped is a live status of the
                    // permanent ("if you control no untapped lands"); left
                    // out, a `tapped` clause would read every row as untapped.
                    isTapped: permanent.isTapped,
                    // CR 122.1 — the permanent's counters, for a "with <kind>
                    // counters on them" clause.
                    counters: permanent.counters,
                    power: layeredPower
                        ? readEffectivePT(
                              permanent as unknown as PermanentView,
                              state
                          ).power
                        : permanent.power,
                    toughness: permanent.toughness,
                    // CR 400.7 — "entered the battlefield this turn". A client
                    // view carries the flag; the engine hands the raw
                    // `GameState`, so the entry stamp is compared with its
                    // `turn`. Neither available: undefined, which fails closed.
                    enteredThisTurn:
                        permanent.enteredThisTurn ??
                        (state?.turn !== undefined &&
                        (permanent as { enteredOnTurn?: number })
                            .enteredOnTurn !== undefined
                            ? (permanent as { enteredOnTurn?: number })
                                  .enteredOnTurn === state.turn
                            : undefined),
                    // CR 105.2 / 613.1e — the LIVE colours, through the one
                    // authority every other colour read uses. The engine hands
                    // this gate the raw game state, whose instances carry no
                    // `colors` field, so a colour clause ("if you control a
                    // blue or black permanent") would otherwise match nothing.
                    colors:
                        permanent.colors ??
                        getEffectiveColors(
                            permanent as unknown as PermanentView
                        ),
                },
                filter,
                {
                    selfInstanceId: self.id,
                    selfControllerId: abilityControllerOf(self),
                    // CR 614.12a — "of the chosen color" reads the source's
                    // stored as-enters colour.
                    selfChosenColors: chosenColorOf(self),
                }
            )
        ) {
            matched += 1;
            if (matched >= cap) break;
        }
    }
    return matched;
}
