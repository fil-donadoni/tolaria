// ody — white cards (ADR 0043 colour split).

import { defineCard, PERMANENT_TYPES } from "../../types";
import type { SpellContext } from "../../types";
import { causedByOpponent } from "../../abilities/triggers/leftTrigger";

// Karmic Justice — {2}{W} Enchantment (Odyssey #26, rare).
// "Whenever a spell or ability an opponent controls destroys a noncreature
//  permanent you control, you may destroy target permanent that opponent
//  controls."
//
// CR 603.10 leave-the-battlefield trigger keyed on the "destroyed" cause
// (issue #1054): a `left` head (`scope: "yours"` plus the `excludeTypes:
// "Creature"` filter cover "a noncreature permanent you control"), narrowed by
// a declared predicate (ADR 0182 §4) to a Destroy (CR 701.8a):
// `event.cause === "destroy"`, never a sacrifice / bounce / mill, AND
// `causedByOpponent` (`event.causerControllerId` set to a player other than
// this permanent's controller — never the controller's own destroy effect).
// The narrowing is a firing test, tested once as the event occurs (CR 603.2),
// never re-checked.
//
// TARGETING (CR 603.3d, issue #1193): "target permanent that opponent
// controls" is a REAL target chosen when the trigger is put on the stack —
// declared as a `targetRequirement` on the TriggeredAbility
// (`raiseTriggerTargetSelection` in gre/rules.ts), NOT a resolution-time
// `requestChoice`. That makes the pick subject to hexproof / protection / ward
// and fires "becomes the target of an ability" triggers, which the old
// choice-as-target workaround silently skipped. `type: [...PERMANENT_TYPES]`
// with no supertype/subtype filter = "permanent" (any type); `controller:
// "opponent"` restricts to permanents the chooser's opponent controls (2-player
// engine — the single opponent is the same one whose effect did the destroying);
// `count 0..1` = "you may ... target" (up to one, decline-able). The resolve()
// then only reads the announced target and destroys it (the destroy leg stays
// a one-line resolve).
export const karmicJustice = defineCard(() => ({
    id: "c2ffb8e7-7ae3-4846-b3da-ca6b4598eb7c",
    rarity: "rare",
    name: "Karmic Justice",
    oracleText:
        "Whenever a spell or ability an opponent controls destroys a noncreature permanent you control, you may destroy target permanent that opponent controls.",
    manaCost: { X: 2, W: 1 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "karmic-justice-destroy",
            oracleText:
                "Whenever a spell or ability an opponent controls destroys a noncreature permanent you control, you may destroy target permanent that opponent controls.",
            head: {
                kind: "left",
                scope: "yours",
                filter: { excludeTypes: "Creature" },
            },
            // compiler-gap: Whenever a spell or ability an opponent controls destroys (#12815)
            narrow: (event, self) =>
                event.type === "PERMANENT_LEFT" &&
                event.cause === "destroy" &&
                causedByOpponent(event, self),
            // CR 603.3d — "target permanent that opponent controls" chosen at
            // stack placement. `count 0..1` = "you may" (up to one).
            targetRequirement: {
                type: [...PERMANENT_TYPES],
                count: { min: 0, max: 1 },
                controller: "opponent",
            },
            resolve: (ctx: SpellContext) => {
                // CR 603.3d — the target was locked when this trigger went on
                // the stack. "You may": no pick (declined) / CR 608.2b (target
                // gone or never legal) both surface as an empty target set.
                const target = ctx.targets[0];
                if (!target) return;
                ctx.destroy({ type: "permanent", id: target.id });
            },
        },
    ],
}));
