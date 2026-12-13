// TLA — red cards, split by colour per ADR 0043. The registry's
// `import * as tla from "./sets/tla/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard, type EffectTokenSpec } from "../../types";
import { colorChoiceModes } from "../../abilities/chooseColor";

// ─────────────────────────────────────────────────────────────────────────
// The Legend of Roku // Avatar Roku (issue #3235, Scryfall tla #145)
// ─────────────────────────────────────────────────────────────────────────
//
// {2}{R}{R} Enchantment — Saga, transforming into a 4/4 Legendary Creature —
// Avatar. The first card in the catalogue to carry FIREBENDING (CR 702.189),
// and the reason that keyword and its mana lifetime exist.
//
// Three chapters, three already-shipped seams plus one earned Op:
//
//   I   — "Exile the top three cards of your library. Until the end of your
//         next turn, you may play those cards." The exile half is the new
//         `exileTopOfLibrary` Op (CR 701.13 Exile / CR 406.3). It is a
//         sibling of the mill Op rather than a destination parameter on it,
//         since CR 701.17a defines milling as going to the GRAVEYARD.
//         It composes the same
//         `peekLibraryTop` + per-card `moveCardById` pair `lookDistribute`'s
//         exile leg already runs — no new primitive.
//
//         The play half is the shipped `grantCastFromExile` with a THIRD
//         window, `"until-end-of-your-next-turn"` (CR 514.2 / 608.2g). The two
//         windows that shipped are both too short: `"this-turn"` dies at this
//         turn's cleanup, and `"until-next-end-step"` is a different boundary
//         with a different early-return (its own helper's doc says why the two
//         must not be merged). `includesLand: true` because the Oracle says
//         "PLAY those cards", not "cast" — CR 305.9 / 116.2a, and without the
//         flag a land under the grant would expose no action at all.
//
//         The two Ops are joined by `linkToSource` + `{ exiledWithSource:
//         true }` (CR 607 / 406.6), NOT by a `bindAll` picks binding: the
//         link names the cards exiled with the Saga itself, which is the
//         CR's own answer to "which exiled cards" for a permanent's chapter
//         ability.
//
//   II  — "Add one mana of any color." No new Op, and no dependency on issue
//         #1368 despite the brief citing one. That issue asks for a
//         choice-driven any-colour mana Op for the cards it names (Coalition
//         Relic, Manamorphose); this chapter needs no such Op because the
//         five-mode `optionChoice` composition already expresses "choose a
//         colour, then do something with it" — five modes, one per colour
//         (CR 105.1), each a single `addMana` Op. That is the same
//         `colorChoiceModes` builder every "becomes the colour of your choice"
//         card uses, with a different mode body. What #1368 still owns is the
//         shape this does NOT cover: a card whose any-colour mana is produced
//         somewhere an `optionChoice` cannot be raised.
//
//   III — "Exile this Saga, then return it to the battlefield transformed
//         under your control." — `exileAndReturnTransformed` (CR 712.14a)
//         with `controller: "controller"`, byte-identical to Fable of the
//         Mirror-Breaker's own chapter III (neo/red.cards.ts).
//
// CR 714.4's sacrifice SBA never fires here, for the reason Fable's note
// spells out: chapter III is on the stack when the lore count reaches the
// final chapter, and by the time it has left the Saga is a NEW object (CR
// 400.7) showing a back face with no chapter abilities.
//
// Back face — Avatar Roku is a Legendary Creature with no mana cost, so its
// colour comes from its printed colour indicator: red (CR 712.2). It carries
// `firebending 4` as a bare `staticAbilities` string; `expandFirebending`
// (cards/abilities/firebending.ts) injects the CR 702.189a attack trigger at
// the `getDefinition` seam, so the keyword can never be printed with nothing
// enforcing it.
//
const THE_LEGEND_OF_ROKU_ID = "95f2f5af-d405-4534-8683-5a9001f997b4";

/** Avatar Roku's {8} token (CR 111.1 / 707.2): "a 4/4 red Dragon creature
 *  token with flying and firebending 4."
 *
 *  The keyword rides the token's own `staticAbilities`, which is what makes
 *  "firebending is grantable to a token" true by CONSTRUCTION rather than
 *  through a second code path: `tokenDefinitionId` hashes `staticAbilities`
 *  into the token id, and `getDefinition` runs the synthesized definition
 *  through the very same `expandFirebending` a printed card goes through.
 *
 *  Card-local rather than a `sharedTokens.ts` entry: Avatar Roku is its only
 *  producer in the pool. Real printed token art (ttla, the TLA token set) —
 *  CR 114/111, a missing image renders a placeholder silently. */
const ROKU_DRAGON_TOKEN: EffectTokenSpec = {
    name: "Dragon",
    types: ["Creature"],
    subtypes: ["Dragon"],
    power: 4,
    toughness: 4,
    colors: ["R"],
    staticAbilities: ["flying", "firebending 4"],
    imagePrintId: "cddc0746-6d3e-441f-866f-28587bf54801",
};

// The Oracle compiler reads no chapter line at all today — Saga chapters are
// declared as `chapterAbilities[]` data and the grammar has no slot for the
// "I — …" template — so all three chapters are declared gaps (PRD #2693).
// compiler-gap: "II — Add one mana of any color." (#2693)
export const theLegendOfRoku = defineCard(() => ({
    id: THE_LEGEND_OF_ROKU_ID,
    name: "The Legend of Roku",
    rarity: "mythic",
    oracleText:
        "(As this Saga enters and after your draw step, add a lore counter.)\nI — Exile the top three cards of your library. Until the end of your next turn, you may play those cards.\nII — Add one mana of any color.\nIII — Exile this Saga, then return it to the battlefield transformed under your control.",
    manaCost: { X: 2, R: 2 },
    types: ["Enchantment"],
    subtypes: ["Saga"],
    chapterAbilities: [
        {
            chapters: [1],
            oracleText:
                "I — Exile the top three cards of your library. Until the end of your next turn, you may play those cards.",
            effects: [
                {
                    op: "exileTopOfLibrary",
                    player: "controller",
                    count: 3,
                    // CR 607 / 406.6 — link all three to the Saga so the grant
                    // below reaches EVERY exiled card through the Saga's own
                    // link (see the header).
                    linkToSource: true,
                },
                {
                    op: "grantCastFromExile",
                    card: { exiledWithSource: true },
                    player: "controller",
                    window: "until-end-of-your-next-turn",
                    // CR 305.9 / 116.2a — "PLAY those cards", so a land among
                    // the three is a legal land drop, not a dead card.
                    includesLand: true,
                },
            ],
        },
        {
            chapters: [2],
            oracleText: "II — Add one mana of any color.",
            effects: [
                {
                    op: "optionChoice",
                    prompt: "Choose a color to add one mana of.",
                    // CR 105.1 — the five colours; "any color" never offers
                    // colourless. One shared builder with every other
                    // choose-a-colour card, a different mode body.
                    modes: colorChoiceModes((color) => [
                        { op: "addMana", mana: { [color]: 1 } },
                    ]),
                },
            ],
        },
        {
            chapters: [3],
            oracleText:
                "III — Exile this Saga, then return it to the battlefield transformed under your control.",
            effects: [
                {
                    op: "exileAndReturnTransformed",
                    target: { ref: "$source" },
                    // "under YOUR control" — the chapter ability's controller,
                    // not the card's owner (CR 712.14a fixes only that it
                    // enters with its back face up).
                    controller: "controller",
                },
            ],
        },
    ],
    backFace: {
        name: "Avatar Roku",
        types: ["Creature"],
        supertypes: ["Legendary"],
        subtypes: ["Avatar"],
        power: 4,
        toughness: 4,
        // COLOURLESS, deliberately — no `colors` key (PR #3549 review finding
        // 2). CR 202.2b: an object with no coloured mana symbols in its mana
        // cost is colourless, and a back face has no mana cost at all; only a
        // printed COLOUR INDICATOR (CR 202.2f) would make it coloured. Avatar
        // Roku's printing carries none (Scryfall tla #145 back face reports
        // `colors: []` and no `color_indicator`), and neither does any other
        // Avatar in the cycle — Aang, Destined Savior (tla/multicolor.cards.ts) is
        // declared the same way. Contrast Reflection of Kiki-Jiki
        // (neo/red.cards.ts), which DOES print an indicator and therefore DOES
        // declare `colors: ["R"]`. The {8} ability's token is a different
        // object and is genuinely red ("a 4/4 RED Dragon").
        // CR 702.189a — the keyword string is the WHOLE declaration; the
        // trigger is injected by `expandFirebending` at the `getDefinition`
        // seam, so the printed line and the enforcement cannot drift.
        staticAbilities: ["firebending 4"],
        oracleText:
            "Firebending 4 (Whenever this creature attacks, add {R}{R}{R}{R}. This mana lasts until end of combat.)\n{8}: Create a 4/4 red Dragon creature token with flying and firebending 4.",
        // A real double-faced Scryfall print shares ONE id across both faces;
        // `backFaceAsTokenSpec` stamps `imagePrintFace: "back"` so the image
        // layer requests the back-face CDN path.
        imagePrintId: THE_LEGEND_OF_ROKU_ID,
        activatedAbilities: [
            {
                id: "avatar-roku-dragon",
                oracleText:
                    "{8}: Create a 4/4 red Dragon creature token with flying and firebending 4.",
                cost: { mana: { X: 8 } },
                useStack: true,
                effects: [
                    {
                        op: "createToken",
                        token: ROKU_DRAGON_TOKEN,
                        controller: "controller",
                    },
                ],
            },
        ],
    },
}));

// Firebending Lesson — {R} Instant — Lesson, TLA. "Kicker {4} (You may pay an
// additional {4} as you cast this spell.) Firebending Lesson deals 2 damage to
// target creature. If this spell was kicked, it deals 5 damage to that creature
// instead."
//
// CR 702.33a/d Kicker: the {4} is an additional cost and paying it makes the
// spell "kicked". The target is the same either way; only the amount differs,
// so the effect branches on `{ kickerCount: true } >= 1` (Burst Lightning's
// shape) over the one declared target, CR 120.3 damage.
// hand-tail: {self} deals 2 damage to target creature. If this spell was kicked, it deals 5 damage to that creature instead. (#11563)
export const firebendingLesson = defineCard(() => ({
    id: "fa940e68-010e-4b68-be8a-555d7068f7b4",
    name: "Firebending Lesson",
    rarity: "common",
    oracleText:
        "Kicker {4} (You may pay an additional {4} as you cast this spell.)\nFirebending Lesson deals 2 damage to target creature. If this spell was kicked, it deals 5 damage to that creature instead.",
    manaCost: { R: 1 },
    types: ["Instant"],
    subtypes: ["Lesson"],
    kickers: [
        {
            id: "kicker",
            description: "Kicker {4}",
            mana: { X: 4 },
        },
    ],
    targetRequirement: { type: "Creature", count: 1 },
    effects: [
        {
            op: "if",
            predicate: { left: { kickerCount: true }, op: "ge", right: 1 },
            then: [{ op: "dealDamage", amount: 5, to: { target: 0 } }],
            else: [{ op: "dealDamage", amount: 2, to: { target: 0 } }],
        },
    ],
}));

// Combustion Technique — {1}{R} Instant — Lesson, TLA. "Combustion Technique
// deals damage equal to 2 plus the number of Lesson cards in your graveyard to
// target creature. If that creature would die this turn, exile it instead."
//
// CR 614.1a: the exile-instead replacement is armed (`exileOnDeath`, the
// Disintegrate seam) BEFORE the damage, so the damage's state-based death
// check exiles rather than destroys. CR 608.2n: the spell goes to the
// graveyard only as the final part of its resolution, so it never counts toward
// its own Lesson total. CR 107.1b: `plus` of a literal and a count is
// non-negative.
// hand-tail: Combustion Technique deals damage equal to 2 plus the number of Lesson cards in your graveyard to target creature. (#11561)
export const combustionTechnique = defineCard(() => ({
    id: "fdcca576-2ef2-44cc-9944-a92bd146444a",
    name: "Combustion Technique",
    rarity: "uncommon",
    oracleText:
        "Combustion Technique deals damage equal to 2 plus the number of Lesson cards in your graveyard to target creature. If that creature would die this turn, exile it instead.",
    manaCost: { R: 1, X: 1 },
    types: ["Instant"],
    subtypes: ["Lesson"],
    targetRequirement: { type: "Creature", count: 1 },
    effects: [
        { op: "exileOnDeath", target: { target: 0 } },
        {
            op: "dealDamage",
            amount: {
                plus: {
                    value: 2,
                    add: {
                        count: {
                            zone: "graveyard",
                            controller: "controller",
                            filter: { subtype: "Lesson" },
                        },
                    },
                },
            },
            to: { target: 0 },
        },
    ],
}));
