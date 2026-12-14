// ROE — colorless cards, split by colour per ADR 0043. The registry's
// `import * as roe from "./sets/roe/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";

// ═════════════════════════════════════════════════════════════════════════════
// Emrakul, the Aeons Torn — PRD #1301 slice S3 (issue #2319). Shipped once both
// engine slices landed: annihilator N (CR 702.86, #2295) and the `colored-spell`
// protection quality (CR 702.16a, #2296). Modern Scryfall oracle (ADR 0004);
// {15} 15/15 Legendary Creature — Eldrazi, mythic, validated against Scryfall.
// ═════════════════════════════════════════════════════════════════════════════

export const emrakulTheAeonsTorn = defineCard(() => ({
    id: "67600383-bbb8-411c-b8e6-2296650bc747",
    name: "Emrakul, the Aeons Torn",
    rarity: "mythic",
    oracleText:
        "This spell can't be countered.\nWhen you cast this spell, take an extra turn after this one.\nFlying, protection from spells that are one or more colors, annihilator 6\nWhen Emrakul is put into a graveyard from anywhere, its owner shuffles their graveyard into their library.",
    manaCost: { X: 15 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Eldrazi"],
    power: 15,
    toughness: 15,
    // CR 701.6a — "This spell can't be countered", honoured at the counter site.
    cantBeCountered: true,
    // CR 702.9 flying; CR 702.16a protection from spells that are one or more
    // colors (the spell-restricted any-colour quality, #2296 — a CONJUNCTION:
    // the source must BE a spell AND have at least one colour, so a coloured
    // CREATURE still blocks and damages Emrakul normally, and an ability of a
    // coloured permanent still affects it, CR 113.3); CR 702.86 annihilator 6.
    // The annihilator string is the ONLY input the keyword needs —
    // `expandAnnihilator` is chained into the `getDefinition` seam and emits
    // both the reminder text and the enforcing CR 702.86a attack trigger.
    staticAbilities: [
        "flying",
        "protection from spells that are one or more colors",
        "annihilator 6",
    ],
    triggerDescriptors: [
        // CR 603.6e — "When you cast this spell, take an extra turn after this
        // one." Fires on the CAST (the trigger goes on the stack above Emrakul
        // itself), not on resolution, so the extra turn is taken even if the
        // spell never resolves.
        {
            id: "emrakul-cast-extra-turn",
            oracleText:
                "When you cast this spell, take an extra turn after this one.",
            head: { kind: "spell-cast", scope: "self" },
            effects: [{ op: "extraTurn", player: "controller" }],
        },
        {
            // CR 603.2 / 113.6k — "When Emrakul is put into a graveyard from anywhere, its
            // owner shuffles their graveyard into their library."
            //
            // ONE headless descriptor on an ARRAY `event`, never one near-duplicate ability
            // per event (a duplicate renders the same Oracle line N times on the stack;
            // `triggerDedup.test.ts` guards it). The FOUR events partition graveyard entry:
            // battlefield death (CR 700.4), discard (CR 701.9), mill (CR 701.17), and
            // `CARD_PUT_INTO_GRAVEYARD` — the residual catch-all without which "from
            // anywhere" misses a "put the rest into your graveyard" dig, which is NOT a
            // mill (CR 701.17a). `PERMANENT_LEFT` is deliberately EXCLUDED: it is emitted
            // from the same `removePermanentTo` call as `CREATURE_DIED`, so listing both
            // would fire this trigger twice on every battlefield death. Same shape as
            // Worldspine Wurm (`rtr/green.ts`) — both are genuine CR 603 "when [this] IS
            // put into a graveyard from anywhere" triggers (no "would"/"instead" in
            // either card's Oracle text, verified against Scryfall), so the object
            // legitimately dies first and other permanents correctly observe that
            // departure. Distinct from Blightsteel Colossus (`mbs/colorless.cards.ts`), whose
            // Oracle text DOES say "would ... instead" — a true CR 614.1a replacement,
            // fixed in issue #2106 to use `shuffleFromAnywhereReplacement` instead of
            // this trigger shape.
            //
            // `zone: "graveyard"` (CR 113.6k) puts this on `collectTriggers`'s graveyard
            // pass, which matches every card CURRENTLY SITTING in a graveyard against
            // every event in the batch — the only scan that also reaches a hand/library
            // origin, where there is no live battlefield permanent to anchor the default
            // pass.
            //
            // THE DELTA vs. the Wurm / the Colossus: those two shuffle only THEMSELVES
            // back; Emrakul shuffles its owner's WHOLE graveyard. Three Ops, and the first
            // one is load-bearing beyond its own move:
            //  1. Emrakul itself → library, binding `$emrakul`. `$source` is NOT available
            //     as a player ref here — `runEffectScript` seeds the implicit `$source`
            //     binding only when `ctx.getOwnerId(sourceInstanceId)` resolves, and that
            //     primitive is battlefield-scoped, so a graveyard-resident source is never
            //     bound and `{ ref: "$source.owner" }` would resolve to undefined and skip
            //     the Op (CR 608.2b) — silently. `moveZone`'s `target`-shape has its own
            //     unconditional graveyard recovery for `$source` (interpreter.ts), and the
            //     snapshot it binds carries SNAP_OWNER = the graveyard PILE's owner. That
            //     is the CR 108.3 owner, immutable and correct even after a control-change
            //     effect — the trigger says "its OWNER", not whoever controlled Emrakul
            //     when it died.
            //  2. the REST of that owner's graveyard → their library: the bulk whole-zone
            //     `moveZone` shape (`player` + `from` + `to`, both restricted to
            //     `MovableZone`, which admits `library`) — the same shape Timetwister's
            //     "shuffles their hand and graveyard into their library" uses.
            //  3. shuffle (CR 701.24).
            // Steps 1+2 together move exactly the set the Oracle names (Emrakul is itself
            // in that graveyard when the trigger resolves), and step 3 randomizes, so the
            // split into two moves is outcome-identical to one sweep.
            //
            // A card put into a graveyard FROM THE STACK routes through
            // `sendStackItemToGraveyard`, which emits CARD_PUT_INTO_GRAVEYARD with
            // `fromZone: "stack"`, so the array observes that origin as well.
            id: "emrakul-shuffle-graveyard",
            oracleText:
                "When Emrakul is put into a graveyard from anywhere, its owner shuffles their graveyard into their library.",
            event: [
                "CREATURE_DIED",
                "CARD_DISCARDED",
                "CARD_MILLED",
                "CARD_PUT_INTO_GRAVEYARD",
            ],
            zone: "graveyard",
            // ADR 0182 §4 — headless: the `graveyard-entry` head watches other
            // cards from a source on the battlefield, so no head is an honest
            // superset of this card's own move into a graveyard.
            // compiler-gap: When Emrakul is put into a graveyard from anywhere (#12779)
            matches: (event, self) => {
                if (event.type === "CREATURE_DIED") {
                    return event.creatureInstanceId === self.id;
                }
                if (
                    event.type === "CARD_DISCARDED" ||
                    event.type === "CARD_MILLED" ||
                    event.type === "CARD_PUT_INTO_GRAVEYARD"
                ) {
                    return event.cardInstanceId === self.id;
                }
                return false;
            },
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$source" },
                    to: "library",
                    bind: "$emrakul",
                },
                {
                    op: "moveZone",
                    player: { ref: "$emrakul.owner" },
                    from: "graveyard",
                    to: "library",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { ref: "$emrakul.owner" },
                },
            ],
        },
    ],
}));

// Eldrazi Temple — Land. "{T}: Add {C}." and "{T}: Add {C}{C}. Spend this mana
// only to cast colorless Eldrazi spells or activate abilities of colorless
// Eldrazi." (ROE rare, modern oracle.)
//
// CR 106.6 — the second ability's mana carries a `colorless-eldrazi` spend
// restriction (declared via `manaRestriction`): it floats in the parallel
// `restrictedMana` pool and pays only a spell that is colorless (CR 105.2c) and
// an Eldrazi (CR 205.3), or an ability whose source is. Two mana abilities, so
// the engine's tap-option choice offers the unrestricted {C} and the {C}{C}.
// hand-tail: {T}: Add {C}{C}. Spend this mana only to cast colorless Eldrazi spells or activate abilities of colorless Eldrazi. (#8615)
export const eldraziTemple = defineCard(() => ({
    id: "315924c9-77e3-405b-9bbf-852ed563c6e3",
    rarity: "rare",
    name: "Eldrazi Temple",
    oracleText:
        "{T}: Add {C}.\n{T}: Add {C}{C}. Spend this mana only to cast colorless Eldrazi spells or activate abilities of colorless Eldrazi.",
    manaCost: {},
    types: ["Land"],
    activatedAbilities: [
        {
            id: "eldrazi-temple-mana",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { C: 1 },
        },
        {
            id: "eldrazi-temple-restricted-mana",
            oracleText:
                "{T}: Add {C}{C}. Spend this mana only to cast colorless Eldrazi spells or activate abilities of colorless Eldrazi.",
            cost: { tap: true },
            useStack: false,
            effects: [{ op: "addMana", mana: { C: 2 } }],
            manaProduced: { C: 2 },
            manaRestriction: "colorless-eldrazi",
        },
    ],
}));
