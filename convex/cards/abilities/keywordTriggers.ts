// Exalted (CR 702.83) & Prowess (CR 702.108) —
// triggered-ability keywords expanded implicitly from a single
// `staticAbilities` string at the `getDefinition` seam (convex/cards/index.ts),
// the same ADR 0054 mechanism fading/vanishing use. A card declares only
// `staticAbilities: ["exalted"]` / `["prowess"]`;
// `expandKeywordTriggers` injects the synthesized triggered ability so the
// keyword's rules text lives in exactly one place — the string.
// Issues #699 / #3222.
//
// Both resolve to the shipped `pump` Op (CR 613.4c, until-end-of-turn
// P/T buff via SpellContext.addTemporaryPTBuff) and are therefore fully
// declarative (DSL-first, ADR 0045) — no `resolve()` closure:
//
//   * Exalted (CR 702.83a) — "Whenever a creature you control attacks alone,
//     that creature gets +1/+1 until end of turn." The attack head with scope
//     `yours` and `alone` (CR 506.5 / 702.83b): it fires on an
//     ATTACKERS_DECLARED naming exactly one creature, controlled by this
//     permanent's controller. The pumped creature is the LONE ATTACKER, which
//     need not be the exalted source itself, so the pump targets
//     `{ ref: "$event.soleAttacker" }` — the ATTACKERS_DECLARED event-field
//     row (ADR 0049, EVENT_FIELD_REGISTRY) that flattens `attackerIds` to its
//     single member. A static grant ("Other creatures you
//     control have exalted") expands too (`staticKeywordGrant.ts`), and every
//     instance triggers separately (CR 603.2): the same pump, once per trigger.
//   * Prowess (CR 702.108a) — "Whenever you cast a noncreature spell, this
//     creature gets +1/+1 until end of turn." A SPELL_CAST trigger (scope
//     "you", filter excludeTypes "Creature") pumping the source itself. A static
//     grant expands too (`staticKeywordGrant.ts`), and each grant is its own
//     instance on the recipient (CR 702.108b).
//   * Battle cry (CR 702.91) — `battleCry.ts`, on the live keyword multiset.
//   * Evolve (CR 702.100a) — `evolve.ts`, one trigger per instance.

import type {
    ExpandedCardDefinition,
    EffectObjectSelector,
    EffectOp,
    TriggeredAbility,
} from "../types";
import { EVOLVE_KEYWORD, EVOLVE_TRIGGER_ID, evolveTrigger } from "./evolve";
import { expandStaticKeywordGrants } from "./staticKeywordGrant";
import { expandKeywordTrigger } from "../compiledTriggers";

const EXALTED_KEYWORD = "exalted";
const PROWESS_KEYWORD = "prowess";

const EXALTED_TRIGGER_ID = "exalted";
const EXALTED_GRANT_ID = "exalted-granted";
const PROWESS_TRIGGER_ID = "prowess";
const PROWESS_GRANT_ID = "prowess-granted";

/** +1/+1 until end of turn (CR 613.4c) — the shared pump payload exalted and
 *  prowess apply, differing only in target. */
function pumpPlusOne(target: EffectObjectSelector): EffectOp {
    return {
        op: "pump",
        target,
        power: 1,
        toughness: 1,
        duration: { phase: "end-of-turn" },
    };
}

/** Exalted's CR 702.83a triggered ability: pump the lone attacker +1/+1 EOT. */
function exaltedTrigger(id: string): TriggeredAbility {
    return expandKeywordTrigger({
        id,
        oracleText:
            "Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.",
        head: { kind: "attacks", scope: "yours", alone: true },
        effects: [pumpPlusOne({ ref: "$event.soleAttacker" })],
    });
}

/** Prowess's CR 702.108a triggered ability: pump the source +1/+1 EOT whenever
 *  its controller casts a noncreature spell. */
function prowessTrigger(id: string): TriggeredAbility {
    return expandKeywordTrigger({
        id,
        oracleText:
            "Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.",
        head: {
            kind: "spell-cast",
            scope: "you",
            filter: { excludeTypes: "Creature" },
        },
        effects: [pumpPlusOne({ ref: "$source" })],
    });
}

/** Case-insensitively tests whether a `staticAbilities` list carries `keyword`
 *  as a bare string (CR 702 keyword abilities are declared lowercase). */
function hasKeyword(
    staticAbilities: string[] | undefined,
    keyword: string
): boolean {
    return staticAbilities?.some((a) => a.toLowerCase() === keyword) ?? false;
}

/** How many instances of `keyword` a `staticAbilities` list declares. */
function keywordInstances(
    staticAbilities: string[] | undefined,
    keyword: string
): number {
    return (
        staticAbilities?.filter((a) => a.toLowerCase() === keyword).length ?? 0
    );
}

/** Expands a card carrying `exalted` / `prowess` / `evolve` into
 *  a definition that also carries the synthesized triggered ability. Returns the
 *  input unchanged when no such keyword is present. Never mutates the input —
 *  clones only `triggeredAbilities`, so the base definition stays shared.
 *  Idempotent by construction (the `getDefinition` seam memo dedups) and
 *  additionally guarded against double-injection by the trigger-id presence
 *  check. A card may carry several of the keywords; every matching trigger is
 *  injected. A static grant of exalted or prowess expands as well. */
export function expandKeywordTriggers(
    def: ExpandedCardDefinition
): ExpandedCardDefinition {
    return expandStaticKeywordGrants(
        expandStaticKeywordGrants(
            expandPrintedKeywordTriggers(def),
            EXALTED_KEYWORD,
            () => exaltedTrigger(EXALTED_GRANT_ID)
        ),
        PROWESS_KEYWORD,
        () => prowessTrigger(PROWESS_GRANT_ID)
    );
}

function expandPrintedKeywordTriggers(
    def: ExpandedCardDefinition
): ExpandedCardDefinition {
    const hasExalted = hasKeyword(def.staticAbilities, EXALTED_KEYWORD);
    const hasProwess = hasKeyword(def.staticAbilities, PROWESS_KEYWORD);
    const evolveCount = keywordInstances(def.staticAbilities, EVOLVE_KEYWORD);
    if (!hasExalted && !hasProwess && evolveCount === 0) return def;

    const existing = def.triggeredAbilities ?? [];
    const injected: TriggeredAbility[] = [];
    if (hasExalted && !existing.some((t) => t.id === EXALTED_TRIGGER_ID)) {
        injected.push(exaltedTrigger(EXALTED_TRIGGER_ID));
    }
    if (hasProwess && !existing.some((t) => t.id === PROWESS_TRIGGER_ID)) {
        injected.push(prowessTrigger(PROWESS_TRIGGER_ID));
    }
    if (!existing.some((t) => t.id === EVOLVE_TRIGGER_ID)) {
        for (let i = 0; i < evolveCount; i++) injected.push(evolveTrigger());
    }
    if (injected.length === 0) return def;

    return {
        ...def,
        triggeredAbilities: existing.concat(injected),
    };
}
