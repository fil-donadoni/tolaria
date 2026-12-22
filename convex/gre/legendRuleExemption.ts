// The `legend-rule-exemption` static (CR 704.5j, CR 604.1): "The 'legend rule'
// doesn't apply to creatures you control."
//
// Read live by the legend-rule state-based action (`sba.ts`), like
// `activation-restriction`: nothing is materialized, so the exemption ends the
// moment its source leaves the battlefield or loses its abilities (CR 611.3b,
// CR 613.1f), and the next check groups the permanents again.

import { matchesPermanentFilter } from "../cards/filters";
import type { StaticLegendRuleExemption } from "../cards/types";
import { liveStaticDefinition } from "./constants";
import type { CardInstanceState, GameState } from "./state/declarations";

/** One live exemption: the static and the permanent that carries it. */
export interface LegendRuleExemption {
    effect: StaticLegendRuleExemption;
    source: CardInstanceState;
}

/** Every exemption in force on the battlefield, whoever controls its source. */
export function activeLegendRuleExemptions(
    state: GameState
): LegendRuleExemption[] {
    const out: LegendRuleExemption[] = [];
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const sourceList = playerList[i].battlefield;
        for (let j = 0; j < sourceList.length; j++) {
            const source = sourceList[j];
            const effects = liveStaticDefinition(source)?.staticEffects;
            if (!effects) continue;
            for (let k = 0; k < effects.length; k++) {
                const effect = effects[k];
                if (effect.kind === "legend-rule-exemption")
                    out.push({ effect, source });
            }
        }
    }
    return out;
}

/** CR 704.5j — whether the legend rule doesn't apply to `card`: some live
 *  exemption's filter matches it, "you" being the source's controller
 *  (CR 109.5). */
export function isLegendRuleExempt(
    card: CardInstanceState,
    exemptions: readonly LegendRuleExemption[]
): boolean {
    return exemptions.some(({ effect, source }) =>
        matchesPermanentFilter(card, effect.filter, {
            selfInstanceId: source.id,
            selfControllerId: source.controllerId,
        })
    );
}
