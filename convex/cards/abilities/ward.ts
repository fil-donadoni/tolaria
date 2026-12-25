// `wardAbility` — declarative template for Ward (CR 702.21), the keyword
// ability that taxes an opponent's targeted removal/interaction.
//
// CR 702.21a: Ward is a triggered ability. "Ward [cost]" means "Whenever this
//   permanent becomes the target of a spell or ability an opponent controls,
//   counter that spell or ability unless that player pays [cost]."
// CR 702.21b: Some ward abilities include an X in their cost and state what X
//   is equal to; that value is determined at RESOLUTION, not locked in as the
//   ability triggers. (No X-cost consumer yet — `MayPayCost` already resolves
//   at `mayPay` execution time, so a future X-cost card composes without
//   changes here.)
//
// Expanded implicitly from the keyword string at the `getDefinition` seam
// (ADR 0054, the `expandMobilize` / `expandImpending` chain): a card declares
// only the string (`"ward {2}"`, `"ward—pay 2 life"`, …) in `staticAbilities[]` (matched by
// the Mechanics Registry's `bindingPattern`) and `expandWard` injects
// `wardAbility({...})`, so a card can never print the keyword and enforce
// nothing, and a compiled (JSON) definition reaches the `matches` closure below
// without a second statement of it. A ward granted by a STATIC ability (a
// `keyword-grant` of the string, Lavaspur Boots) gets its trigger the same way:
// `expandGrantedWards` puts the `triggered-grant` beside it. A ward granted by
// a RESOLVING effect (`grantAbility`, Hall of Storm Giants) lists
// `wardTriggerDescriptor({...})` in `triggerGrantDescriptors` itself.
//
// Routed entirely through EXISTING targeted-triggered-ability machinery
// (CR 603.3d) — no parallel counter mechanism:
//   - `event: "BECAME_TARGET"` (CR 603.2) is the SAME
//     target-declaration event Leovold's "you or a permanent you control
//     becomes the target" reads. `matches` narrows it to "THIS permanent
//     specifically" (`event.target.id === self.id`, tighter than Leovold's
//     controller-level check) + "an opponent's spell/ability" — CR 702.21a.
//   - `targetRequirement` locks the trigger's OWN target — "that spell or
//     ability" — via `spellTargetsSelfSource` (a dynamic twin of Mistfolk's
//     `spellTargetsInstanceIds`, resolved per-instance in
//     `raiseTriggerTargetSelection` from `StackItem.triggerSourceId` instead
//     of a static author-time id) combined with `spellStackKind: "any"`
//     (spells AND abilities both qualify, CR 702.21a's "spell or ability").
//     With exactly one such object on the stack (the overwhelming common
//     case — the very thing that just triggered this ability) the CR 603.3d
//     single-legal-target rule auto-selects it: no player choice, matching
//     the keyword's fully automatic targeting.
//   - `effects` is the SAME "counter unless pay" DSL shape Miscalculation /
//     Force Spike already exercise: `mayPay` (payer = `{ controllerOf:
//     { target: 0 } }`, CR 117.3a — "unless THAT PLAYER pays", the countered
//     object's controller) then `if (!$paid) counter target 0`. Every Op here
//     (`mayPay`, `if`, `counter`) is already covered by the interpreter test
//     suite — the per-Op regime applies, no new Op introduced.
//
// Two-simultaneous-targeters edge (CR 702.21a): the FILTER-based instance
// pin above (`spellTargetsSelfSource` → `spellTargetsInstanceIds: [self.id]`)
// alone can't distinguish WHICH of two spells/abilities simultaneously
// targeting the same warded permanent caused a GIVEN ward trigger instance —
// both are legal candidates under a "targets this permanent" filter. Fixed by
// threading the causing object's OWN stack-item id through the BECAME_TARGET
// event that fires each ward trigger (`BecameTargetEvent.sourceInstanceId`,
// set by `emitBecameTargetEvents`) and having
// `raiseTriggerTargetSelection` (`gre/rules.ts`) narrow its legal-target set
// to that exact id when present — so each ward instance forces the precise
// object that caused it, per CR 702.21a, with no player choice even when two
// (or more) targeters overlap. The broad `triggerSourceId`-based filter
// remains as a defensive fallback for the (never expected) case where the
// causing event carries no `sourceInstanceId`.

import type {
    ExpandedCardDefinition,
    MayPayCost,
    TriggeredAbility,
} from "../types";
import {
    resolveCompiledTrigger,
    type TriggerDescriptor,
} from "../compiledTriggers";
import { expandStaticKeywordGrants } from "./staticKeywordGrant";

export interface WardArgs {
    /** Stable id within the source card's `triggeredAbilities` array. */
    id?: string;
    /** Oracle reminder text shown on the stack (CR 603.3a). Defaults to the
     *  standard ward reminder for the given cost. */
    oracleText?: string;
    /** The ward cost (CR 702.21a). A bare `ManaCost` (the common case, "Ward
     *  {2}") or the `{ mana?, life?, sacrifice?, discard?, energy? }` union
     *  for a special-action cost ("Ward—Sacrifice a creature", "Ward—Pay 2
     *  life"). */
    cost: MayPayCost;
    /** Label for the cost shown in the may-pay prompt and the default reminder
     *  (e.g. "{2}", "2 life"). */
    costLabel: string;
}

/** The Ward trigger (CR 702.21) as a Trigger Descriptor (ADR 0182 §1): what a
 *  card GRANTING ward lists in `triggerGrantDescriptors`. A printed ward
 *  declares the keyword string and lets {@link expandWard} build it. */
export function wardTriggerDescriptor(args: WardArgs): TriggerDescriptor {
    const costLabel = args.costLabel;
    const oracle =
        args.oracleText ??
        `Ward ${costLabel} (Whenever this permanent becomes the target of a spell or ability an opponent controls, counter it unless that player pays ${costLabel}.)`;
    return {
        id: args.id ?? "ward",
        oracleText: oracle,
        // CR 702.21a — "whenever THIS PERMANENT becomes the target of a spell
        // or ability an OPPONENT controls": the source itself (no scope), and
        // the targeting source's controller differs from this permanent's.
        head: { kind: "became-target", by: "opponent" },
        // CR 603.3d — the trigger's own target IS "that spell or ability":
        // dynamically pinned to whatever is CURRENTLY on the stack targeting
        // this permanent (see file header). `count: 1` + the single-legal-
        // target rule means no player choice in the common case.
        targetRequirement: {
            type: "spell",
            count: 1,
            spellStackKind: "any",
            spellTargetsSelfSource: true,
        },
        effects: [
            {
                op: "mayPay",
                // CR 702.21a — "unless THAT PLAYER pays" = the controller of
                // the countered spell/ability (announced target slot 0, CR
                // 117.3a — same shape as Force Spike / Miscalculation).
                player: { controllerOf: { target: 0 } },
                cost: args.cost,
                prompt: `Pay ward (${costLabel})?`,
                bind: "$paid",
            },
            {
                op: "if",
                predicate: { not: { binding: "$paid" } },
                then: [{ op: "counter", target: { target: 0 } }],
            },
        ],
    };
}

/** The same trigger, expanded (CR 702.21). */
export function wardAbility(args: WardArgs): TriggeredAbility {
    return resolveCompiledTrigger(wardTriggerDescriptor(args));
}

/** The id {@link wardAbility} gives its ability by default. */
const WARD_TRIGGER_ID = "ward";

/** `"ward {N}"` — a generic-mana ward, the keyword-run form. */
const WARD_MANA = /^ward \{([1-9]\d*)\}$/;
/** `"ward—pay N life"` — the dashed form. */
const WARD_LIFE = /^ward—pay ([1-9]\d*) life$/;
/** `"ward—discard a card"` — the dashed discard form (CR 701.9a). */
const WARD_DISCARD = "ward—discard a card";
/** `"ward—sacrifice a food"` — the dashed sacrifice form (CR 701.21a); the
 *  keyword string is lowercase, so the subtype is matched lowercase. */
const WARD_SACRIFICE_FOOD = "ward—sacrifice a food";
/** `"ward—sacrifice three nonland permanents"` — the dashed sacrifice form
 *  over a counted, type-excluding set (CR 701.21a, Valgavoth, Terror Eater). */
const WARD_SACRIFICE_THREE_NONLAND = "ward—sacrifice three nonland permanents";

/** The reminder text of a dashed ward whose cost is an action, not a payment
 *  ("unless that player discards a card"). */
function dashedWardReminder(cost: string, unless: string): string {
    return `Ward—${cost} (Whenever this permanent becomes the target of a spell or ability an opponent controls, counter it unless that player ${unless}.)`;
}

/** A printed ward's cost, read from its keyword string, or null for any string
 *  that is not one of the forms above: the one authority on what those forms
 *  mean, read by the expander and by the Oracle keyword line. Ward's cost is
 *  paid by "that player" (CR 702.21a), the targeting object's controller: the
 *  action forms take a card from THEIR hand, a Food from THEIR battlefield. */
export function parseWard(keyword: string): WardArgs | null {
    if (keyword === WARD_DISCARD)
        return {
            cost: {
                hand: {
                    action: "discard",
                    requirements: [{ filter: {}, count: 1 }],
                },
            },
            costLabel: "discard a card",
            oracleText: dashedWardReminder(
                "Discard a card.",
                "discards a card"
            ),
        };
    if (keyword === WARD_SACRIFICE_FOOD)
        return {
            cost: {
                permanent: {
                    action: "sacrifice",
                    filter: { subtypes: ["Food"] },
                    count: 1,
                },
            },
            costLabel: "sacrifice a Food",
            oracleText: dashedWardReminder(
                "Sacrifice a Food.",
                "sacrifices a Food"
            ),
        };
    if (keyword === WARD_SACRIFICE_THREE_NONLAND)
        return {
            cost: {
                permanent: {
                    action: "sacrifice",
                    filter: { excludeTypes: "Land" },
                    count: 3,
                },
            },
            costLabel: "sacrifice three nonland permanents",
            oracleText: dashedWardReminder(
                "Sacrifice three nonland permanents.",
                "sacrifices three nonland permanents"
            ),
        };
    const mana = WARD_MANA.exec(keyword);
    if (mana !== null) {
        const amount = Number(mana[1]);
        return { cost: { mana: { X: amount } }, costLabel: `{${amount}}` };
    }
    const life = WARD_LIFE.exec(keyword);
    if (life === null) return null;
    const amount = Number(life[1]);
    return {
        cost: { life: amount },
        costLabel: `${amount} life`,
        oracleText: `Ward—Pay ${amount} life (Whenever this permanent becomes the target of a spell or ability an opponent controls, counter it unless that player pays ${amount} life.)`,
    };
}

/** ADR 0054 — a no-op unless the card carries a ward keyword string. Appends
 *  one trigger per declared ward, each triggering on its own; never mutates the
 *  input. Idempotent: skips a definition already carrying the trigger, so a
 *  definition spread from an expanded one does not ward twice. */
export function expandWard(
    def: ExpandedCardDefinition
): ExpandedCardDefinition {
    return expandGrantedWards(expandPrintedWards(def));
}

/** CR 702.21a over a static grant ("Other Frogs you control have ward {1}"):
 *  each ward string the card's static effects grant gets its trigger beside it
 *  (`expandStaticKeywordGrants`). A card granting two different wards gets one
 *  template each, told apart by the keyword string. */
function expandGrantedWards(
    def: ExpandedCardDefinition
): ExpandedCardDefinition {
    const effects = def.staticEffects ?? [];
    let expanded = def;
    for (let i = 0; i < effects.length; i++) {
        const effect = effects[i];
        if (effect.kind !== "keyword-grant") continue;
        const { keyword } = effect;
        const args = parseWard(keyword);
        if (args === null) continue;
        // One call covers every grant of the same string; a second is a no-op.
        expanded = expandStaticKeywordGrants(expanded, keyword, () =>
            wardAbility({
                ...args,
                id: `${WARD_TRIGGER_ID}-granted-${keyword}`,
            })
        );
    }
    return expanded;
}

function expandPrintedWards(
    def: ExpandedCardDefinition
): ExpandedCardDefinition {
    const wards = (def.staticAbilities ?? []).flatMap((keyword) => {
        const args = parseWard(keyword);
        return args === null ? [] : [args];
    });
    if (wards.length === 0) return def;
    const existing = def.triggeredAbilities ?? [];
    if (existing.some((t) => t.id === WARD_TRIGGER_ID)) return def;
    return {
        ...def,
        triggeredAbilities: existing.concat(
            wards.map((args, i) =>
                wardAbility({
                    ...args,
                    id:
                        i === 0
                            ? WARD_TRIGGER_ID
                            : `${WARD_TRIGGER_ID}-${i + 1}`,
                })
            )
        ),
    };
}
