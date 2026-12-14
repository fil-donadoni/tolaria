// jud — white cards (ADR 0043 colour split).
import { defineCard } from "../../types";

// Solitary Confinement (issue #1130, parent PRD #1058) — {2}{W} Enchantment.
// Four clauses, each composed from an already-shipped primitive — no new
// SpellContext primitive, no new StaticEffect kind, no new Op:
//   1. "At the beginning of your upkeep, sacrifice this enchantment unless
//      you discard a card." — CR 603.2b beginning-of-upkeep trigger + CR
//      118.12a "unless" + CR 701.9 discard: a `phase` head on
//      your upkeep whose `resolve` body is the `upkeepDiscardOrElseTrigger`
//      factory's own (issue #1129), kept as ADR 0182 §4's declared escape.
//      An empty hand cannot discard, so it goes straight to the sacrifice
//      (CR 701.21).
//   2. "Skip your draw step." — CR 504 / 614 draw-step skip via
//      `drawStepReplacement: true` (Necropotence / Island Sanctuary
//      precedent, ice/black.cards.ts). The skip is unconditional (no "may"), so
//      the flag alone suffices.
//   3. "You have shroud." — CR 702.18 shroud applied to a PLAYER via CR
//      115.4, the player-scoped `player-guard` StaticEffect (issue #1128).
//      `cantBeTargeted: true`; `appliesTo` defaults to `"controller"` — the
//      card's own controller, read by `playerHasShroud`
//      (`convex/gre/permanentGuard.ts`).
//   4. "Prevent all damage that would be dealt to you." — CR 614/615, an
//      unconditional damage-consuming `replacementEffects[]` entry scoped to
//      the controller (Divine Presence / Energy Storm precedent,
//      inv/white.cards.ts, ice/white.cards.ts): `appliesTo` filters the event to a
//      player-target matching `self.controllerId`; `replace` consumes it
//      (CR 615 — the damage is never dealt).
export const solitaryConfinement = defineCard(() => ({
    id: "e7a8eb7a-eb3f-405e-8f44-d8ea64d76386",
    rarity: "rare",
    name: "Solitary Confinement",
    oracleText:
        "At the beginning of your upkeep, sacrifice this enchantment unless you discard a card.\nSkip your draw step.\nYou have shroud. (You can't be the target of spells or abilities.)\nPrevent all damage that would be dealt to you.",
    manaCost: { X: 2, W: 1 },
    types: ["Enchantment"],
    drawStepReplacement: true,
    staticEffects: [
        {
            kind: "player-guard",
            id: "solitary-confinement-shroud",
            cantBeTargeted: true,
        },
    ],
    replacementEffects: [
        {
            id: "solitary-confinement-damage-prevention",
            oracleText: "Prevent all damage that would be dealt to you.",
            eventKind: "damage",
            damageEffectKind: "prevention",
            appliesTo: (event, self) =>
                event.kind === "damage" &&
                event.target.type === "player" &&
                event.target.id === self.controllerId,
            replace: () => ({ kind: "consumed" }),
        },
    ],
    triggerDescriptors: [
        {
            id: "solitary-confinement-upkeep",
            oracleText:
                "At the beginning of your upkeep, sacrifice this enchantment unless you discard a card.",
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            // The Bot's shadow of the body below (PRD #1423), never executed.
            aiEffects: [
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Discard a card?",
                    bind: "$discarded",
                },
                {
                    op: "if",
                    predicate: { binding: "$discarded" },
                    then: [
                        {
                            op: "choice",
                            kind: "discard-hand",
                            player: "controller",
                            zone: "hand",
                            count: 1,
                            prompt: "Discard a card.",
                            bind: "$discards",
                        },
                        {
                            op: "discard",
                            player: "controller",
                            cards: { ref: "$discards" },
                        },
                    ],
                    else: [{ op: "sacrifice", target: { ref: "$source" } }],
                },
            ],
            resolve: (ctx) => {
                const playerId = ctx.controller;
                if (ctx.getHandIds(playerId).length > 0) {
                    const accept = ctx.requestMayPay({
                        playerId,
                        choiceId: `solitary-confinement-upkeep-${ctx.sourceInstanceId}-may`,
                        prompt: "Discard a card?",
                    });
                    if (accept === undefined) return; // suspended for the choice
                    if (accept) {
                        const picked = ctx.requestChoice({
                            playerId,
                            choiceId: `solitary-confinement-upkeep-${ctx.sourceInstanceId}-pick`,
                            kind: "choose-hand-card",
                            zone: "hand",
                            count: 1,
                            prompt: "Discard a card.",
                        });
                        if (picked === undefined) return; // suspended
                        if (picked.length > 0)
                            ctx.discardCard(playerId, picked[0]);
                        return;
                    }
                }
                ctx.sacrifice(ctx.sourceInstanceId);
            },
        },
    ],
}));
