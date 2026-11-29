// ZEN — red cards, split by colour per ADR 0043. The registry's
// `import * as zen from "./sets/zen/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
// Modern Scryfall oracle text is authoritative (ADR 0004).

import { defineCard } from "../../types";
import { attacksTrigger } from "../../abilities/triggers/attacksTrigger";

// Burst Lightning — "Kicker {4}. Burst Lightning deals 2 damage to any target.
// If this spell was kicked, it deals 4 damage instead." (CR 702.33 Kicker,
// CR 120.) The target set is unchanged by the kick; only the amount differs, so
// the effect branches on `{ kickerCount: true } >= 1`. Vintage Cube Kicker
// cluster (issue #692, ADR 0041).
export const burstLightning = defineCard(() => ({
    id: "2dc16614-5cf8-444d-a5ae-cac25018af68",
    rarity: "common",
    name: "Burst Lightning",
    oracleText:
        "Kicker {4} (You may pay an additional {4} as you cast this spell.)\nBurst Lightning deals 2 damage to any target. If this spell was kicked, it deals 4 damage instead.",
    manaCost: { R: 1 },
    types: ["Instant"],
    kickers: [
        {
            id: "kicker",
            description: "Kicker {4}",
            mana: { X: 4 },
        },
    ],
    targetRequirement: { type: "any", count: 1 },
    effects: [
        {
            op: "if",
            predicate: { left: { kickerCount: true }, op: "ge", right: 1 },
            then: [{ op: "dealDamage", amount: 4, to: { target: 0 } }],
            else: [{ op: "dealDamage", amount: 2, to: { target: 0 } }],
        },
    ],
}));

// Goblin Guide — {R} 2/2 Haste. The attack trigger (CR 508.1m) reveals the top
// card of the defending player's library; in a two-player game that player is
// the attacker's opponent (CR 506.2). A land goes to that player's hand; any
// other card stays where it is, revealed (CR 701.20b — revealing does not move
// it), which is the Op's `fallback: "stay"`.
// hand-tail: Whenever this creature attacks, defending player reveals the top card of their library. If it's a land card, that player puts it into their hand. (#10565)
export const goblinGuide = defineCard(() => ({
    id: "b2e2a777-0705-4a37-937d-c6e020ebc0f0",
    name: "Goblin Guide",
    rarity: "rare",
    oracleText:
        "Haste\nWhenever this creature attacks, defending player reveals the top card of their library. If it's a land card, that player puts it into their hand.",
    manaCost: { R: 1 },
    types: ["Creature"],
    subtypes: ["Goblin", "Scout"],
    power: 2,
    toughness: 2,
    staticAbilities: ["haste"],
    triggeredAbilities: [
        attacksTrigger({
            id: "goblin-guide-attack-reveal",
            oracleText:
                "Whenever this creature attacks, defending player reveals the top card of their library. If it's a land card, that player puts it into their hand.",
            scope: "self",
            effects: [
                {
                    op: "revealTopAndRoute",
                    player: "opponent",
                    routes: [{ filter: { type: "Land" }, to: "hand" }],
                    fallback: "stay",
                },
            ],
        }),
    ],
}));
