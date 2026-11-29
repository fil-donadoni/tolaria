// bng — red cards (ADR 0043 colour split). Modern Scryfall oracle text is
// authoritative (ADR 0004).

import { defineCard } from "../../types";

// Searing Blood — {R}{R} Instant. "Searing Blood deals 2 damage to target
// creature. When that creature dies this turn, Searing Blood deals 3 damage to
// the creature's controller."
//
// CR 603.7a — the second sentence creates a delayed triggered ability as the
// spell resolves; `timing: "dies"` watches the one targeted instance and is
// purged unfired at cleanup (the "this turn" bound). CR 700.4 — "dies" is put
// into a graveyard from the battlefield, so a bounce or exile never fires it.
// CR 608.2h — "the creature's controller" is read from the creature as it last
// existed: the damage Op's `bind` snapshots it before the damage and the
// capture freezes that controller as a player, so a creature that leaves for
// its owner's graveyard still names the player who controlled it.
// hand-tail: {self} deals 2 damage to target creature. When that creature dies this turn, {self} deals 3 damage to the creature's controller. (#10568)
export const searingBlood = defineCard(() => ({
    id: "bb43fd07-d281-447d-88bf-c53498c2cf20", // BNG 111
    name: "Searing Blood",
    rarity: "uncommon",
    oracleText:
        "Searing Blood deals 2 damage to target creature. When that creature dies this turn, Searing Blood deals 3 damage to the creature's controller.",
    manaCost: { R: 2 },
    types: ["Instant"],
    targetRequirement: { type: "Creature", count: 1 },
    effects: [
        {
            op: "dealDamage",
            amount: 2,
            to: { target: 0 },
            bind: "$creature",
        },
        {
            op: "delayedTrigger",
            timing: "dies",
            oracleText:
                "When that creature dies this turn, Searing Blood deals 3 damage to the creature's controller.",
            watch: { target: 0 },
            capture: { $victim: { ref: "$creature.controller" } },
            effects: [
                {
                    op: "dealDamage",
                    amount: 3,
                    to: { player: { ref: "$victim" } },
                },
            ],
        },
    ],
}));
