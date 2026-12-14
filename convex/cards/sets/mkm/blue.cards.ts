// MKM — blue cards, split by colour per ADR 0043. The registry's
// `import * as mkm from "./sets/mkm/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../types";
import { investigateOp } from "../../abilities/tokens/clueToken";

// Forensic Gadgeteer — {2}{U} Creature — Vedalken Artificer Detective, 2/3.
// "Whenever you cast an artifact spell, investigate. Activated abilities of
// artifacts you control cost {1} less to activate. This effect can't reduce
// the mana in that cost to less than one mana." (CR 603.2 SPELL_CAST trigger,
// CR 701.16 Investigate, CR 601.2f cost reduction, CR 118.7 floor.)
//
// TRIAGED 2026-08-25 (#1841 audit) — the marker used to read "needs a new
// engine capability" with no gap named. The first clause is free: `investigate`
// is `status: "implemented"` in the Mechanics Registry (the Clue token's
// activated ability rides `EffectTokenSpec.activatedAbilities`, issue #1191) —
// same `investigateOp()` + `spellCastTrigger` shape as Thraben Inspector
// (soi/white.cards.ts) and Urza's Chalice (atq/colorless.cards.ts), filtered to artifact
// spells and scoped to the controller (`scope: "self"`). The second clause
// shipped with #1339's activated-ability cost-reduction seam: scoped to
// "artifacts you control" via the `cost-modifier` static effect's
// `appliesToAbility`, matching both the source's own type line and its
// controller against the effect's carrier (Forensic Gadgeteer itself) — the
// same "you control" shape Stone Calendar (drk/colorless.cards.ts) uses on the
// spell side, generalized to a type filter instead of a single host
// (Power Artifact's Aura `attachedTo` scope, atq/blue.cards.ts).
//
// compiler-gap: "Whenever you cast an artifact spell, investigate." (#8494)
// compiler-gap: "Activated abilities of artifacts you control cost {1} less to activate. This effect can't reduce the mana in that cost to less than one mana." (#2693)
export const forensicGadgeteer = defineCard(() => ({
    id: "97d08a15-e61c-4421-a541-c68a4f87cb74",
    name: "Forensic Gadgeteer",
    rarity: "rare",
    oracleText:
        "Whenever you cast an artifact spell, investigate. (Create a Clue token. It's an artifact with \"{2}, Sacrifice this token: Draw a card.\")\nActivated abilities of artifacts you control cost {1} less to activate. This effect can't reduce the mana in that cost to less than one mana.",
    manaCost: { X: 2, U: 1 },
    types: ["Creature"],
    subtypes: ["Vedalken", "Artificer", "Detective"],
    power: 2,
    toughness: 3,
    triggerDescriptors: [
        {
            id: "forensic-gadgeteer-investigate",
            oracleText: "Whenever you cast an artifact spell, investigate.",
            head: {
                kind: "spell-cast",
                scope: "self",
                filter: { types: "Artifact" },
            },
            effects: [investigateOp()],
        },
    ],
    staticEffects: [
        {
            kind: "cost-modifier",
            appliesToAbility: (source, _ctx, effectSource) =>
                !!effectSource &&
                source.types.includes("Artifact") &&
                source.controllerId === effectSource.controllerId,
            costReduction: { X: 1 },
            minTotalMana: 1,
        },
    ],
}));

// Proft's Eidetic Memory — {1}{U} Legendary Enchantment. "When Proft's
// Eidetic Memory enters, draw a card.\nYou have no maximum hand size.\nAt the
// beginning of combat on your turn, if you've drawn more than one card this
// turn, put X +1/+1 counters on target creature you control, where X is the
// number of cards you've drawn this turn minus one."
//
// Three clauses, three shipped mechanisms and no new one:
//  1. the ETB draw is a plain `entered` self head + `draw`;
//  2. "no maximum hand size" is the CR 402.2 / 514.1 `hand-size-override`
//     static effect Library of Leng established (`lea/colorless.cards.ts`) — read
//     inline off the battlefield by `effectiveMaxHandSize` at CLEANUP, so no
//     PlayerState bookkeeping and no enter/leave churn;
//  3. the combat trigger is a CR 603.4 intervening-if ("if you've drawn more
//     than one card this turn") over an amount that reads the SAME per-turn
//     tally. The gate is a declared narrowing predicate over `TriggerStateView`
//     (no condition kind names the tally yet) — an intervening-if is not an
//     effect and never reaches the interpreter — while the amount is
//     the DSL `{ cardsDrawnThisTurn: { of } }` value member (issue #3240)
//     composed with `difference` for the "minus one". The tally only grows
//     until the turn ends, so the resolution re-check CR 603.4 owes reads the
//     same answer the firing test did.
//
// The counters go on ONE target creature you control, announced when the
// trigger goes on the stack (CR 603.3d) and re-checked at resolution
// (CR 608.2b); X is bound at resolution, not announcement (CR 608.2h).
//
// compiler-gap: "At the beginning of combat on your turn, if you've drawn more than one card this turn, put X +1/+1 counters on target creature you control, where X is the number of cards you've drawn this turn minus one." (#2693)
export const proftsEideticMemory = defineCard(() => ({
    id: "af5b29b3-974c-4200-8df8-b072c11e1600",
    name: "Proft's Eidetic Memory",
    rarity: "rare",
    oracleText:
        "When Proft's Eidetic Memory enters, draw a card.\nYou have no maximum hand size.\nAt the beginning of combat on your turn, if you've drawn more than one card this turn, put X +1/+1 counters on target creature you control, where X is the number of cards you've drawn this turn minus one.",
    manaCost: { X: 1, U: 1 },
    types: ["Enchantment"],
    supertypes: ["Legendary"],
    staticEffects: [
        {
            // CR 402.2 — "You have no maximum hand size." Library of Leng's
            // shape; `effectiveMaxHandSize` (`gre/phases.ts`) reads it at
            // CLEANUP so the controller is never asked to discard down.
            kind: "hand-size-override",
            value: "unlimited",
        },
    ],
    triggerDescriptors: [
        {
            id: "profts-eidetic-memory-etb-draw",
            oracleText: "When Proft's Eidetic Memory enters, draw a card.",
            head: { kind: "entered", scope: "self" },
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
        {
            id: "profts-eidetic-memory-combat",
            oracleText:
                "At the beginning of combat on your turn, if you've drawn more than one card this turn, put X +1/+1 counters on target creature you control, where X is the number of cards you've drawn this turn minus one.",
            head: {
                kind: "phase",
                phase: "BEGINNING_OF_COMBAT",
                scope: "your",
            },
            // CR 603.4 intervening-if — "more than one card", so exactly one
            // drawn card does nothing (X would be 0 anyway; the rule removes
            // the ability from the stack rather than resolving a no-op). No
            // condition kind names the draw tally, so it is a declared
            // narrowing predicate (ADR 0182 §4); the tally only grows until
            // the turn ends, so the resolution re-check reads the same answer.
            // compiler-gap: if you've drawn more than one card this turn (#12795)
            narrow: (_event, self, state) =>
                (state?.players.find((p) => p.id === self.controllerId)
                    ?.drawnThisTurn?.length ?? 0) > 1,
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { target: 0 },
                    // CR 121.1 — X is the per-turn draw tally MINUS ONE, read
                    // at resolution (CR 608.2h). The intervening-if above has
                    // already established the tally is at least 2, so X >= 1.
                    count: {
                        difference: {
                            from: { cardsDrawnThisTurn: { of: "controller" } },
                            minus: 1,
                        },
                    },
                },
            ],
        },
    ],
}));

export {};
