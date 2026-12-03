// 5dn (Fifth Dawn) — colorless cards (ADR 0043 colour split). Modern
// Scryfall oracle text is authoritative (ADR 0004). Lands and colourless
// artifacts (no coloured cost) live here per the colour-split convention.

import { defineCard, AURA_AFFECTS_HOST } from "../../types";
import { equipAbility } from "../../abilities/equipment";

// Pentad Prism — {2} Artifact, the catalogue's first Sunburst card (CR 702.44,
// issue #2378).
//
// CR 702.44a: "Sunburst" means "If this object is entering as a creature,
// ignoring any type-changing effects that would affect it, it enters with a
// +1/+1 counter on it for each color of mana spent to cast it. Otherwise, it
// enters with a charge counter on it for each color of mana spent to cast it."
// Pentad Prism is a noncreature artifact, so the counter type is `charge`; the
// COUNT is the `entersWith` vocabulary word `"sunburst"`, resolved by the
// shared oracle `resolveEntersWithCounters` (`convex/cards/entersWith.ts`) off
// the mana this spell was actually paid with. `noteManaSpent: true` is what
// makes that record exist: the cast-commit step snapshots the mana pool around
// payment and stores the per-colour delta on the stack item as
// `notedManaSpent` (CR 106.10), which `finalizeSpellResolution` hands to the
// entry-counter applier. COLORS, not pips — {R}{R} spent is one counter — and
// CR 105.1 knows five colors, so colorless mana spent on the generic cost
// contributes nothing while COLORED mana spent on it contributes its color.
// CR 702.44b keeps every non-cast entry path (reanimation, blink, a token
// copy) at zero counters, which is exactly what those sites pass.
//
// DIVERGENCE (tracked-by: #3989) (flagged, CR 605.1a): "Remove a charge counter from this
// artifact: Add one mana of any color" is a mana ability and by CR 605.3a
// should not use the stack. It is declared `useStack: true` here for the same
// reason Jeweled Amulet's noted-mana ability is (`sets/ice/colorless.cards.ts`): the
// engine's no-stack mana path (`activateManaAbility`, `convex/game.ts`) pays
// only `cost.mana` and `cost.tapOtherFilter`, and has no `removeCounter` leg
// at all — authoring this as a mana ability would add the mana WITHOUT ever
// removing the counter, i.e. unbounded mana. The stack route pays the counter
// cost correctly (`applyMove`/`activateAbility` both call
// `payRemoveCounterCost`) and the colour choice rides the ordinary CR 700.2
// `modes` picker, which the client, the bot move enumerator and the human
// prompt all already understand. The only observable deviation is that an
// opponent could respond to the mana being added, and that the mana cannot be
// produced mid-payment of another cost — the same rules-lawyer-level deviation
// Jeweled Amulet documents.
export const pentadPrism = defineCard(() => ({
    id: "672b9b16-daef-44e6-9a3a-cfd9f3c78bc7",
    name: "Pentad Prism",
    rarity: "common",
    oracleText:
        "Sunburst (This artifact enters with a charge counter on it for each color of mana spent to cast it.)\nRemove a charge counter from this artifact: Add one mana of any color.",
    manaCost: { generic: 2 },
    types: ["Artifact"],
    staticAbilities: ["sunburst"],
    // CR 106.10 — capture which colours actually paid the {2}; sunburst counts
    // them (CR 702.44a).
    noteManaSpent: true,
    entersWith: { counters: [{ type: "charge", count: "sunburst" }] },
    activatedAbilities: [
        {
            // CR 602.2b / 700.2 — instant speed; the whole cost is the counter
            // removal (CR 122.6), and the colour is locked in at announcement.
            id: "pentad-prism-any-color",
            oracleText:
                "Remove a charge counter from this artifact: Add one mana of any color.",
            cost: { removeCounter: { type: "charge", count: 1 } },
            useStack: true,
            modes: [
                {
                    id: "add-w",
                    label: "Add {W}",
                    oracleText: "Add {W}.",
                    effects: [{ op: "addMana", mana: { W: 1 } }],
                },
                {
                    id: "add-u",
                    label: "Add {U}",
                    oracleText: "Add {U}.",
                    effects: [{ op: "addMana", mana: { U: 1 } }],
                },
                {
                    id: "add-b",
                    label: "Add {B}",
                    oracleText: "Add {B}.",
                    effects: [{ op: "addMana", mana: { B: 1 } }],
                },
                {
                    id: "add-r",
                    label: "Add {R}",
                    oracleText: "Add {R}.",
                    effects: [{ op: "addMana", mana: { R: 1 } }],
                },
                {
                    id: "add-g",
                    label: "Add {G}",
                    oracleText: "Add {G}.",
                    effects: [{ op: "addMana", mana: { G: 1 } }],
                },
            ],
        },
    ],
}));

// Paradise Mantle — {0} Artifact — Equipment. "Equipped creature has "{T}: Add
// one mana of any color."\nEquip {1}".
//
// The quoted ability lives on `grantTemplates[]` (so the Equipment itself
// exposes nothing) and an `activated-grant` static pushes it onto the equipped
// creature (CR 301.5 / 613.1f, layer 6) — `AURA_AFFECTS_HOST` reads the
// attachment, so it ends when the Equipment unattaches.
//
// CR 605.1a — the granted ability is a mana ability, so `useStack: false`
// (CR 605.3b) and `manaChoices` lists the five colours (the Enduring Vitality
// `dsk/green.cards.ts` shape). CR 302.6 — the {T} cost means a summoning-sick
// host cannot use it; the shared tap gate enforces that.
// hand-tail: Equipped creature has "{T}: Add one mana of any color." (#10597)
export const paradiseMantle = defineCard(() => ({
    id: "1252e9e2-2dd5-4bd6-aa56-f0a0ba056a77", // 5DN 142
    name: "Paradise Mantle",
    rarity: "uncommon",
    oracleText:
        'Equipped creature has "{T}: Add one mana of any color."\nEquip {1}',
    manaCost: {},
    types: ["Artifact"],
    subtypes: ["Equipment"],
    staticEffects: [
        {
            kind: "activated-grant",
            applies: AURA_AFFECTS_HOST,
            abilityId: "paradise-mantle-any-color",
        },
    ],
    grantTemplates: [
        {
            id: "paradise-mantle-any-color",
            oracleText: "{T}: Add one mana of any color.",
            cost: { tap: true },
            useStack: false,
            manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
        },
    ],
    activatedAbilities: [
        equipAbility({
            id: "paradise-mantle-equip",
            cost: { generic: 1 },
            oracleText: "Equip {1}",
        }),
    ],
}));
