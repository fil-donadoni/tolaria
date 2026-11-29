// jou (Journey into Nyx) — red cards (ADR 0043 colour split). Modern Scryfall
// oracle text is authoritative (ADR 0004).

import { defineCard } from "../../types";
import { spellCastTrigger } from "../../abilities/triggers/spellCastTrigger";

// Eidolon of the Great Revel — {R}{R} Enchantment Creature — Spirit 2/2.
// "Whenever a player casts a spell with mana value 3 or less, this creature
// deals 2 damage to that player."
//
// CR 601.2i — the ability triggers as the spell becomes cast, for any caster
// (its controller included). CR 202.3e — the spell's mana value is the one on
// the stack, X at its announced value, carried on
// `SpellCastEvent.spellManaValue` by the one emitter; an absent value fails the
// gate closed, as Chalice of the Void's does (`mrd/colorless.cards.ts`).
// CR 120.3a — "that player" is the caster, `$event.caster`, the damage making
// them lose that much life.
// hand-tail: Whenever a player casts a spell with mana value 3 or less, this creature deals 2 damage to that player. (#10564)
export const eidolonOfTheGreatRevel = defineCard(() => ({
    id: "a6c10816-e825-452a-90b0-80eb9f20bd6d", // JOU 94
    name: "Eidolon of the Great Revel",
    rarity: "rare",
    oracleText:
        "Whenever a player casts a spell with mana value 3 or less, this creature deals 2 damage to that player.",
    manaCost: { R: 2 },
    types: ["Enchantment", "Creature"],
    subtypes: ["Spirit"],
    power: 2,
    toughness: 2,
    triggeredAbilities: [
        spellCastTrigger({
            id: "eidolon-of-the-great-revel-damage",
            oracleText:
                "Whenever a player casts a spell with mana value 3 or less, this creature deals 2 damage to that player.",
            scope: "any",
            condition: (event) =>
                event.spellManaValue !== undefined && event.spellManaValue <= 3,
            effects: [
                {
                    op: "dealDamage",
                    amount: 2,
                    to: { player: { ref: "$event.caster" } },
                },
            ],
        }),
    ],
}));
