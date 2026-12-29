// Shared predefined token specs (CR 111 / 707.2). A canonical `TokenSpec` for a
// named token that multiple cards create, so its characteristics — including a
// token-scoped activated ability (issue #778) — live in ONE place and every
// producer creates the identical token (one synthesized definition, shared art).

import type {
    ActivatedAbilityContext,
    EffectTokenSpec,
    EffectValue,
    TokenSpec,
} from "./types";
import { BLOOD_TOKEN_SPEC } from "./abilities/tokens/bloodToken";
import { CLUE_TOKEN_SPEC } from "./abilities/tokens/clueToken";
import { MAP_TOKEN_SPEC } from "./abilities/tokens/mapToken";

/** Treasure token (issue #778 / #1265). "Artifact — Treasure" with "{T},
 *  Sacrifice this artifact: Add one mana of any color." (CR 707.2.)
 *
 *  The mana ability is the Black Lotus shape (`sets/lea/colorless.cards.ts`): a
 *  `useStack: false` mana ability (CR 605.1a) whose `cost: { tap: true,
 *  sacrifice: true }` taps AND sacrifices the source, with `manaChoices`
 *  offering one mana of each of the five colors — the color is chosen at
 *  activation and applied by the engine (the `effect` body is the default
 *  first option). Carried on `TokenSpec.activatedAbilities`, registered onto
 *  the synthesized token definition by `createTokenPermanents`
 *  (`gre/state.ts`). Created today by Hullbreacher's draw-replacement redirect;
 *  reusable by any future Treasure producer (Magda, khm). */
export const TREASURE_TOKEN: TokenSpec = {
    name: "Treasure",
    types: ["Artifact"],
    subtypes: ["Treasure"],
    activatedAbilities: [
        {
            id: "treasure-token-mana",
            oracleText:
                "{T}, Sacrifice this artifact: Add one mana of any color.",
            cost: { tap: true, sacrifice: true },
            useStack: false,
            effect: (ctx: ActivatedAbilityContext) => ctx.addMana({ W: 1 }),
            manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
        },
    ],
    // Real printed Treasure token art (tcmr, Commander Legends tokens).
    imagePrintId: "284ec798-2725-4741-8748-578c259d0623",
};

/** Treasure token (issue #778 / #1265 / #2423), DSL-authorable sibling of
 *  `TREASURE_TOKEN` above. Identical characteristics and mana ability —
 *  "{T}, Sacrifice this artifact: Add one mana of any color." — but typed
 *  `EffectTokenSpec` (JSON-pure, ADR 0046) so a `createToken` Effect Script
 *  Op can carry it: the ability carries NO `effects` body (see the doc
 *  comment on `activatedAbilities` below for why a `manaChoices` ability
 *  needs none), rather than `TREASURE_TOKEN`'s imperative `effect` closure.
 *
 *  Deliberately a SEPARATE constant, not a promotion of `TREASURE_TOKEN`
 *  itself: `TREASURE_TOKEN` stays `TokenSpec`-typed for its existing
 *  `resolve()` callers (Ragavan, Currency Converter), which pass an
 *  `ActivatedAbilityContext`-driven `effect` closure `EffectTokenSpec` has no
 *  slot for. "Generalize, don't add" (primitive reuse) argues for widening an
 *  ALMOST-right primitive; a spec's *type* isn't a primitive to overload with
 *  two incompatible shapes — hence a sibling constant, not a promotion. Any
 *  future DSL `createToken` producer of a Treasure shares THIS one. */
export const EFFECT_TREASURE_TOKEN: EffectTokenSpec = {
    name: "Treasure",
    types: ["Artifact"],
    subtypes: ["Treasure"],
    activatedAbilities: [
        {
            id: "treasure-token-mana",
            oracleText:
                "{T}, Sacrifice this artifact: Add one mana of any color.",
            cost: { tap: true, sacrifice: true },
            useStack: false,
            // Deliberately NO `effects` body. A `manaChoices` ability (CR
            // 605.1a) never executes an `effects`/`effect` body at all: the
            // choice branch in `game.ts`'s `tapUntap` resolves the chosen
            // index via `resolveManaTapChoice` and adds THAT `ManaCost`
            // directly to the pool — `effects`/`effect` is read only for a
            // FIXED-output mana ability with no choice. An `effects` array
            // here would be dead weight at best; at worst it changes this
            // spec's structural-hash `tokenDefinitionId` (the JSON-encoded
            // ability segment) relative to `TREASURE_TOKEN` above — whose
            // `effect` closure is silently dropped by `JSON.stringify` — so
            // the two Treasure specs would hash to DIFFERENT definition ids
            // and `listTokenCatalogue()` would emit two "Treasure" entries
            // instead of one shared identity (caught in review, #2423).
            manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
        },
    ],
    // Real printed Treasure token art (tcmr, Commander Legends tokens) — same
    // print as `TREASURE_TOKEN` above (one shared Treasure identity, two spec
    // types).
    imagePrintId: "284ec798-2725-4741-8748-578c259d0623",
};

/** Eldrazi Spawn token (CR 707.2, issue #1531). "0/1 colorless Eldrazi Spawn
 *  creature token with 'Sacrifice this token: Add {C}.'" — a mana ability
 *  shaped like `TREASURE_TOKEN`'s (`cost.sacrifice`, `useStack: false`, CR
 *  605.3a), minus the tap leg and the color choice (a single fixed colorless
 *  mana). Typed `EffectTokenSpec` (JSON-pure, ADR 0046) rather than
 *  `TokenSpec` — its only consumer is Malevolent Rumble's DSL `createToken`
 *  Op (`sets/mh3/green.cards.ts`), so the ability body is `effects: [{ op:
 *  "addMana" }]`, not an imperative closure. Any future Eldrazi Spawn
 *  producer shares this one spec/definition. */
export const ELDRAZI_SPAWN_TOKEN: EffectTokenSpec = {
    name: "Eldrazi Spawn",
    types: ["Creature"],
    subtypes: ["Eldrazi", "Spawn"],
    power: 0,
    toughness: 1,
    activatedAbilities: [
        {
            id: "eldrazi-spawn-sacrifice-mana",
            oracleText: "Sacrifice this token: Add {C}.",
            cost: { sacrifice: true },
            useStack: false,
            // CR 605.1a (issue #2021) — `manaProduced` is the DESCRIPTOR every
            // mana authority reads: `getManaTapOptionsDetailed` (engine tap
            // options + the bot's mana census), `findClientManaAbility` (the
            // board's tap-for-mana affordance) and the fixed-sacrifice
            // activation path itself. None of them reads an `effects`/`effect`
            // body — a fixed-output mana ability never executes one, its mana
            // is deposited structurally from this field. Without it the token
            // was inert as a mana source on every surface at once.
            manaProduced: { C: 1 },
            effects: [{ op: "addMana", mana: { C: 1 } }],
        },
    ],
    // Real printed Eldrazi Spawn token art (Malevolent Rumble's own MH3
    // printing's `all_parts` token link).
    imagePrintId: "e32795e1-5548-43ef-8cd6-c605a19ef708",
};

/** Eldrazi Scion token (CR 111.1, issue #8645). "1/1 colorless Eldrazi
 *  Scion creature token with 'Sacrifice this token: Add {C}.'" — the Spawn's
 *  mana ability (`ELDRAZI_SPAWN_TOKEN` above, CR 605.3a), on a 1/1 body.
 *  Deliberately NO pinned `imagePrintId`, the `RABBIT_TOKEN` treatment: the
 *  art is the token of the PRODUCING card's own printing, resolved per
 *  producer by the client's Token Print resolver (`src/lib/tokenArt.ts`). */
export const ELDRAZI_SCION_TOKEN: EffectTokenSpec = {
    name: "Eldrazi Scion",
    types: ["Creature"],
    subtypes: ["Eldrazi", "Scion"],
    power: 1,
    toughness: 1,
    activatedAbilities: [
        {
            id: "eldrazi-scion-sacrifice-mana",
            oracleText: "Sacrifice this token: Add {C}.",
            cost: { sacrifice: true },
            useStack: false,
            // CR 605.1a — the `manaProduced` descriptor every mana authority
            // reads, as on the Spawn.
            manaProduced: { C: 1 },
            effects: [{ op: "addMana", mana: { C: 1 } }],
        },
    ],
};

/** Goblin token (CR 111 / 707.2). "1/1 red Goblin creature token" — created
 *  today by Empty the Warrens (`sets/tsp/red.cards.ts`) and Siege-Gang Commander
 *  (`sets/scg/red.cards.ts`). Vanilla, so `EffectTokenSpec` (JSON-pure, ADR 0046)
 *  rather than `TokenSpec`.
 *
 *  No pinned `imagePrintId`, the `RABBIT_TOKEN`/`KNIGHT_TOKEN` treatment:
 *  Goblin is a printed token in many sets and the art-match rule is "the
 *  token associated with the PRODUCING card's own printing", resolved per
 *  producer by the client's Token Print resolver (`src/lib/tokenArt.ts`). */
export const GOBLIN_TOKEN: EffectTokenSpec = {
    name: "Goblin",
    types: ["Creature"],
    subtypes: ["Goblin"],
    power: 1,
    toughness: 1,
    colors: ["R"],
};

/** Rabbit token (CR 111 / 707.2, issue #674). "1/1 white Rabbit creature
 *  token" — the Bloomburrow-block staple, created today by Jacked Rabbit
 *  (`sets/blc/white.cards.ts`) once per point of its power when it attacks. A
 *  vanilla token: no abilities, so `EffectTokenSpec` (JSON-pure, ADR 0046)
 *  rather than `TokenSpec`.
 *
 *  Deliberately NO pinned `imagePrintId`, unlike `TREASURE_TOKEN` /
 *  `ELDRAZI_SPAWN_TOKEN` above. Rabbit is a printed token in many sets, and
 *  the art-match rule is "the token associated with the PRODUCING card's own
 *  printing" — so leaving it unpinned is what keeps that true as the spec is
 *  reused: `SpellContext.createToken` stamps the producing object's printing
 *  as `sourcePrintId` and the client picks that edition's Rabbit Token Print
 *  (the Card Prints table's Token Prints, `src/lib/tokenArt.ts`). A pinned id
 *  here would instead freeze one set's art onto every future producer. */
export const RABBIT_TOKEN: EffectTokenSpec = {
    name: "Rabbit",
    types: ["Creature"],
    subtypes: ["Rabbit"],
    power: 1,
    toughness: 1,
    colors: ["W"],
};

/** Fish token (CR 111.3) — "a 1/1 blue Fish creature token", the token a
 *  "Gift a tapped Fish" delivers (CR 702.174f; `cards/abilities/gift.ts`
 *  adds the creating effect's "tapped"). Vanilla, so
 *  `EffectTokenSpec`. Unpinned art, the {@link RABBIT_TOKEN} treatment: the
 *  producing card's own printing names the token. */
export const FISH_TOKEN: EffectTokenSpec = {
    name: "Fish",
    types: ["Creature"],
    subtypes: ["Fish"],
    power: 1,
    toughness: 1,
    colors: ["U"],
};

/** Illusion token (CR 111.3) — "a 1/1 blue Illusion creature token", the token
 *  The Theorist, Jace Beleren's +1 creates. Vanilla, unpinned art, the
 *  {@link RABBIT_TOKEN} treatment: the producing card's own printing names
 *  the token. */
export const ILLUSION_TOKEN: EffectTokenSpec = {
    name: "Illusion",
    types: ["Creature"],
    subtypes: ["Illusion"],
    power: 1,
    toughness: 1,
    colors: ["U"],
};

/** Octopus token (CR 111.3) — "an 8/8 blue Octopus creature token", the token
 *  a "Gift an Octopus" delivers (CR 702.174i; `cards/abilities/gift.ts`).
 *  Vanilla, unpinned art, the {@link RABBIT_TOKEN} treatment. */
export const OCTOPUS_TOKEN: EffectTokenSpec = {
    name: "Octopus",
    types: ["Creature"],
    subtypes: ["Octopus"],
    power: 8,
    toughness: 8,
    colors: ["U"],
};

/** Knight token (CR 111 / 707.2, ADR 0078). "2/2 white Knight creature token
 *  with vigilance" — created today by History of Benalia's chapters I and II
 *  (`sets/dom/white.cards.ts`). Vanilla apart from the keyword, so `EffectTokenSpec`
 *  (JSON-pure, ADR 0046) rather than `TokenSpec`.
 *
 *  No pinned `imagePrintId`, the `RABBIT_TOKEN` treatment: Knight is a printed
 *  token in many sets with different characteristics, and the art-match rule
 *  is "the token associated with the PRODUCING card's own printing". The
 *  producer's own DOM Knight print is reverse-linked in
 *  the Card Prints table's Token Prints and resolved per producer by
 *  the client's Token Print resolver, so a later Knight producer picks up ITS printing's art
 *  instead of inheriting DOM's. */
export const KNIGHT_TOKEN: EffectTokenSpec = {
    name: "Knight",
    types: ["Creature"],
    subtypes: ["Knight"],
    power: 2,
    toughness: 2,
    colors: ["W"],
    staticAbilities: ["vigilance"],
};

/** Soldier token (CR 111 / 707.2). "1/1 white Soldier creature token" — a
 *  vanilla `EffectTokenSpec` (JSON-pure, ADR 0046), created today by Elspeth,
 *  Sun's Champion's +1 (`sets/ths/white.cards.ts`).
 *
 *  No pinned `imagePrintId`, the `KNIGHT_TOKEN` treatment: the art-match rule
 *  is "the token associated with the PRODUCING card's own printing", resolved
 *  per producer by the client's Token Print resolver. */
export const SOLDIER_TOKEN: EffectTokenSpec = {
    name: "Soldier",
    types: ["Creature"],
    subtypes: ["Soldier"],
    power: 1,
    toughness: 1,
    colors: ["W"],
};

/** Otter token (CR 111 / 707.2, issue #3234). "1/1 blue and red Otter creature
 *  token with prowess" — created today by Stormchaser's Talent's entry trigger
 *  and by its level-3 cast trigger (`sets/blb/blue.cards.ts`). Vanilla apart from the
 *  keyword, so `EffectTokenSpec` (JSON-pure, ADR 0046) rather than `TokenSpec`.
 *
 *  Two colours, not a gold card: CR 202.2 — an object is every colour its
 *  characteristics say it is, and a token's colours are declared outright
 *  rather than derived from a mana cost it does not have.
 *
 *  No pinned `imagePrintId`, the `RABBIT_TOKEN`/`KNIGHT_TOKEN`/`HUMAN_TOKEN`
 *  treatment: the art-match rule is "the token associated with the PRODUCING
 *  card's own printing", and Stormchaser's Talent's own BLB printing
 *  reverse-links its Otter in the Card Prints table's Token Prints, resolved per
 *  producer by the client's Token Print resolver — so a later Otter producer picks up ITS
 *  printing's art instead of inheriting BLB's. */
export const OTTER_TOKEN: EffectTokenSpec = {
    name: "Otter",
    types: ["Creature"],
    subtypes: ["Otter"],
    power: 1,
    toughness: 1,
    colors: ["U", "R"],
    staticAbilities: ["prowess"],
};

/** Monk token (CR 111.1). "1/1 white Monk creature token with
 *  prowess" — vanilla apart from the keyword, so the JSON-pure
 *  `EffectTokenSpec` (ADR 0046). No pinned `imagePrintId`: the art is the Monk
 *  token of the PRODUCING card's own printing, resolved by the client's Token
 *  Print resolver (`src/lib/tokenArt.ts`). */
export const MONK_TOKEN: EffectTokenSpec = {
    name: "Monk",
    types: ["Creature"],
    subtypes: ["Monk"],
    power: 1,
    toughness: 1,
    colors: ["W"],
    staticAbilities: ["prowess"],
};

/** Human token (CR 111 / 707.2, issue #2370). "1/1 white Human creature
 *  token" — created today by Adeline, Resplendent Cathar's attack trigger
 *  (`sets/mid/white.cards.ts`). Vanilla: no abilities, so `EffectTokenSpec`
 *  (JSON-pure, ADR 0046) rather than `TokenSpec`. `entersTapped`/
 *  `entersAttacking` are per-ability flags (Adeline's own "that's tapped and
 *  attacking"), NOT baked into this shared spec — a future non-attacking
 *  Human producer spreads this base spec without inheriting them, the same
 *  split the `createToken` Op call site owns for every other card.
 *
 *  Deliberately NO pinned `imagePrintId`, the `RABBIT_TOKEN`/`KNIGHT_TOKEN`
 *  treatment: Human is a printed token in many sets with different art, and
 *  the art-match rule is "the token associated with the PRODUCING card's own
 *  printing" — `SpellContext.createToken` resolves it per producer from
 *  the client's Token Print resolver (`src/lib/tokenArt.ts`), reverse-linked from
 *  Adeline's own MID #1 printing's `all_parts` Human token. */
export const HUMAN_TOKEN: EffectTokenSpec = {
    name: "Human",
    types: ["Creature"],
    subtypes: ["Human"],
    power: 1,
    toughness: 1,
    colors: ["W"],
};

/** Phyrexian Germ token (CR 707.2, issue #1340) — the "0/0 black Phyrexian
 *  Germ creature token" every Living Weapon Equipment creates (CR 702.92a:
 *  Batterskull, Kaldra Compleat, Nettlecyst, …). Vanilla: no abilities, no
 *  counters; the Equipment attached to it is the only thing keeping it above
 *  0 toughness (CR 704.5f — once the Equipment detaches, the unbuffed 0/0
 *  Germ dies).
 *
 *  Deliberately carries NO `imagePrintId`, unlike the Treasure / Eldrazi Spawn
 *  specs above: every Living Weapon card has its OWN printed Germ token, so
 *  pinning one id here would stamp (say) Batterskull's NPH Germ onto Kaldra
 *  Compleat. `SpellContext.createToken` auto-resolves the art per PRODUCING
 *  card from the Card Prints table's Token Prints (the client's resolver,
 *  `src/lib/tokenArt.ts`) — the token/emblem art-match rule. A new Living
 *  Weapon card needs no art wiring: its printing's row names its Germ. */
export const PHYREXIAN_GERM_TOKEN: EffectTokenSpec = {
    name: "Phyrexian Germ",
    types: ["Creature"],
    subtypes: ["Phyrexian", "Germ"],
    power: 0,
    toughness: 0,
    colors: ["B"],
};

/** Rebel token (CR 707.2, issue #2610) — the "2/2 red Rebel creature token"
 *  For Mirrodin! (CR 702.163a) creates: Glimmer Lens (`onc/white.ts`).
 *  Vanilla, the `PHYREXIAN_GERM_TOKEN` shape shared by the generalized
 *  `equipmentAttachTokenTrigger` factory (`abilities/equipment.ts`).
 *
 *  Deliberately NO pinned `imagePrintId` — the `RABBIT_TOKEN`/`SKELETON_TOKEN`
 *  treatment: `SpellContext.createToken` auto-resolves the art per PRODUCING
 *  card from the client's Token Print resolver (`src/lib/tokenArt.ts`). */
export const REBEL_TOKEN: EffectTokenSpec = {
    name: "Rebel",
    types: ["Creature"],
    subtypes: ["Rebel"],
    power: 2,
    toughness: 2,
    colors: ["R"],
};

/** Warrior token (CR 702.181a, issue #2611) — the "1/1 red Warrior creature
 *  token" every Mobilize N creature creates (`abilities/mobilize.ts`).
 *  Vanilla. `entersTapped`/`entersAttacking` are the Mobilize trigger's own
 *  per-ability flags, NOT baked in here (the `HUMAN_TOKEN` split).
 *
 *  Deliberately NO pinned `imagePrintId`, the `REBEL_TOKEN` treatment — art
 *  resolves per producer from the Card Prints table's Token Prints. */
export const WARRIOR_TOKEN: EffectTokenSpec = {
    name: "Warrior",
    types: ["Creature"],
    subtypes: ["Warrior"],
    power: 1,
    toughness: 1,
    colors: ["R"],
};

/** Hero token (CR 707.2, issue #2610) — the "1/1 colorless Hero creature
 *  token" Job select (CR 702.182a) creates: Astrologian's Planisphere
 *  (`fin/blue.ts`). Vanilla; `colors` omitted = colorless (CR 105.2/110.5).
 *
 *  Deliberately NO pinned `imagePrintId`, the `REBEL_TOKEN` treatment above —
 *  art resolves per producer from the Card Prints table's Token Prints. */
export const HERO_TOKEN: EffectTokenSpec = {
    name: "Hero",
    types: ["Creature"],
    subtypes: ["Hero"],
    power: 1,
    toughness: 1,
};

/** Zombie token (CR 111 / 707.2, issue #2714). "2/2 black Zombie creature
 *  token" — the Odyssey-block staple, created today by Zombie Infestation
 *  (`sets/ody/black.cards.ts`) once per activation of its discard-two ability.
 *  Vanilla: no abilities, so `EffectTokenSpec` (JSON-pure, ADR 0046) rather
 *  than `TokenSpec`.
 *
 *  No pinned `imagePrintId`, the `RABBIT_TOKEN`/`KNIGHT_TOKEN`/`GOBLIN_TOKEN`
 *  treatment: Zombie is a printed token in many sets with different art, and
 *  the art-match rule is "the token associated with the PRODUCING card's own
 *  printing" — `SpellContext.createToken` resolves it per producer from
 *  the client's Token Print resolver (`src/lib/tokenArt.ts`), reverse-linked from
 *  Zombie Infestation's own ODY printing's `all_parts` Zombie token. */
export const ZOMBIE_TOKEN: EffectTokenSpec = {
    name: "Zombie",
    types: ["Creature"],
    subtypes: ["Zombie"],
    power: 2,
    toughness: 2,
    colors: ["B"],
};

/** Skeleton token (CR 111 / 707.2, issue #2373). "4/1 black Skeleton creature
 *  token with menace" — created today by Gut, True Soul Zealot's attack
 *  trigger (`sets/clb/red.cards.ts`). Vanilla apart from the keyword, the
 *  `KNIGHT_TOKEN` shape: `EffectTokenSpec` (JSON-pure, ADR 0046) with a
 *  `staticAbilities` entry. `entersTapped`/`entersAttacking` are per-ability
 *  flags (Gut's own "that's tapped and attacking"), NOT baked into this
 *  shared spec — the `HUMAN_TOKEN`/Adeline split: a future non-attacking
 *  Skeleton producer spreads this base spec without inheriting them.
 *
 *  Deliberately NO pinned `imagePrintId`, the `RABBIT_TOKEN`/`KNIGHT_TOKEN`/
 *  `HUMAN_TOKEN` treatment: Skeleton is a printed token in many sets with
 *  different art, and the art-match rule is "the token associated with the
 *  PRODUCING card's own printing" — `SpellContext.createToken` resolves it
 *  per producer from the client's Token Print resolver (`src/lib/tokenArt.ts`),
 *  reverse-linked from Gut's own CLB #180 printing's `all_parts` Skeleton
 *  token. */
export const SKELETON_TOKEN: EffectTokenSpec = {
    name: "Skeleton",
    types: ["Creature"],
    subtypes: ["Skeleton"],
    power: 4,
    toughness: 1,
    colors: ["B"],
    staticAbilities: ["menace"],
};
/** Construct token (CR 111.1 / 707.2, issue #2371) — the "0/0 colorless
 *  Construct artifact creature token with 'This token gets +1/+1 for each
 *  artifact you control'" shape TWO cards create verbatim: Urza's Saga's
 *  chapter II grant (`sets/mh2/colorless.cards.ts`, issue #1884) and Urza, Lord
 *  High Artificer's ETB (`sets/mh1/blue.cards.ts`, issue #2371). Extracted here per
 *  CLAUDE.md primitive reuse ("two consumers earns extraction").
 *
 *  A FACTORY, not a bare constant — unlike every other shared spec in this
 *  file, the two consumers do NOT share one `imagePrintId`: each has its OWN
 *  printing's Construct token (CR token-print rule, CLAUDE.md § Token/emblem
 *  art — "the card's OWN printing's token where it exists"), confirmed via
 *  Scryfall `all_parts` on each card's own set printing (mh1 Urza →
 *  `tmh1`/Modern Horizons Tokens; mh2 Urza's Saga → `tmh2`/Modern Horizons 2
 *  Tokens — two distinct token prints, same characteristics). What's shared
 *  is the STRUCTURAL shape and the CDA registry key
 *  (`pt-cda-artifacts-you-control`, `cards/tokenStaticEffects.ts`), not the
 *  art.
 *
 *  `TokenSpec` (not `EffectTokenSpec`): the "+1/+1 for each artifact you
 *  control" clause is a characteristic-defining ability (CR 604.3) — a
 *  `pt-cda` `compute` CLOSURE the JSON-pure DSL token spec has no slot for
 *  (see `TokenSpec.staticEffectKeys`'s own doc comment). Both consumers stay
 *  `resolve()` cards for this reason (ADR 0045 protocol-like exception,
 *  recorded on each card).
 *
 *  BOTH consumers call it: Urza's Saga's `URZAS_SAGA_CONSTRUCT_TOKEN`
 *  (`sets/mh2/colorless.cards.ts`) was retrofitted onto this factory in the same
 *  change, so the duplication the extraction exists to remove is actually
 *  gone — "two consumers earns extraction" is a statement about the code, not
 *  an intention. */
export function constructArtifactsYouControlToken(
    imagePrintId: string
): TokenSpec {
    return {
        name: "Construct",
        types: ["Artifact", "Creature"],
        subtypes: ["Construct"],
        power: 0,
        toughness: 0,
        imagePrintId,
        staticEffectKeys: ["pt-cda-artifacts-you-control"],
    };
}

/** Spirit token (CR 111 / 707.2, issue #3242). "1/1 colorless Spirit creature
 *  token with 'This token can't block or be blocked by non-Spirit
 *  creatures.'" — created two at a time by Wan Shi Tong, All-Knowing
 *  (`sets/tla/blue.ts`). The restriction is CR 509.1b block legality on BOTH
 *  sides, carried as two `TokenStaticEffectKey`s (`cards/tokenStaticEffects.ts`)
 *  so the spec stays JSON-pure for the `createToken` Op. Art: the card's own
 *  printing's token (Scryfall `all_parts` → ttla Spirit). */
export const SPIRIT_SPIRITS_ONLY_COMBAT_TOKEN: EffectTokenSpec = {
    name: "Spirit",
    types: ["Creature"],
    subtypes: ["Spirit"],
    power: 1,
    toughness: 1,
    staticEffectKeys: [
        "cant-block-non-spirit-self",
        "cant-be-blocked-by-non-spirit-self",
    ],
    imagePrintId: "f59eba51-458a-40e0-b754-999f91d5d839",
};

/** Golem token (CR 111 / 707.2, issue #2367). "3/3 colorless Golem artifact
 *  creature token" — the vanilla Mirrodin-block staple. Created by Sandstorm
 *  Salvager's ETB (`sets/big/green.cards.ts`) and by Legion Extruder's activated
 *  ability (`sets/big/red.cards.ts`); extracted here on the SECOND consumer per
 *  CLAUDE.md primitive reuse.
 *
 *  `EffectTokenSpec` (JSON-pure, ADR 0046) rather than `TokenSpec`: a vanilla
 *  token has no abilities, and both consumers create it from a DSL
 *  `createToken` Op.
 *
 *  Deliberately NO pinned `imagePrintId`, following `RABBIT_TOKEN` above:
 *  Golem is a printed token in many sets and the art-match rule is "the token
 *  associated with the PRODUCING card's own printing", so the client resolves
 *  it per producer from the Card Prints table's Token Prints
 *  (`src/lib/tokenArt.ts`). Pinning would freeze one print onto every future
 *  producer. */
export const GOLEM_TOKEN: EffectTokenSpec = {
    name: "Golem",
    types: ["Artifact", "Creature"],
    subtypes: ["Golem"],
    power: 3,
    toughness: 3,
};

/** Pest token (CR 111 / 707.2, issue #2364 / #2369). "1/1 black and green
 *  Pest creature token with 'When this token dies, you gain 1 life.'" —
 *  shared between Pest Infestation (`sets/c21/green.cards.ts`) and Sedgemoor Witch
 *  (`sets/stx/black.cards.ts`). The FIRST card-shipped consumer of
 *  `EffectTokenSpec.triggeredAbilities` (issue #2364's shipped primitive,
 *  landed with zero card consumers until now): the dies-trigger is a
 *  `TokenTriggeredAbility` descriptor (`event: "CREATURE_DIED"`, always
 *  self-scoped per CR 109.2 — the token gains ITS OWN controller 1 life),
 *  converted into a real `TriggeredAbility` by
 *  `resolveTokenTriggeredAbilities` (`cards/tokenTriggeredAbilities.ts`) at
 *  the `createToken` Op executor. `EffectTokenSpec` (JSON-pure, ADR 0046),
 *  not `TokenSpec` — both consumers are DSL `createToken` producers, neither
 *  needs a `resolve()` closure.
 *
 *  Deliberately NO pinned `imagePrintId`, the `RABBIT_TOKEN`/`KNIGHT_TOKEN`/
 *  `HUMAN_TOKEN`/`SKELETON_TOKEN` treatment: Pest is a printed token across
 *  several sets, and the art-match rule is "the token associated with the
 *  PRODUCING card's own printing" — `SpellContext.createToken` resolves it
 *  per producer from the client's Token Print resolver (`src/lib/tokenArt.ts`),
 *  reverse-linked from each producer's own printing's `all_parts` Pest
 *  token entry. */
export const PEST_TOKEN: EffectTokenSpec = {
    name: "Pest",
    types: ["Creature"],
    subtypes: ["Pest"],
    power: 1,
    toughness: 1,
    colors: ["B", "G"],
    triggeredAbilities: [
        {
            id: "pest-dies-gain-1-life",
            oracleText: "When this token dies, you gain 1 life.",
            event: "CREATURE_DIED",
            effects: [{ op: "gainLife", player: "controller", amount: 1 }],
        },
    ],
};

/** Insect token (CR 111 / 707.2, issue #2391). "1/1 black and green Insect
 *  creature token" — created today by Grist, the Hunger Tide's `+1` loyalty
 *  ability (`sets/mh2/multicolor.cards.ts`), once per iteration of its repeat loop.
 *  Vanilla: no abilities, so the JSON-pure `EffectTokenSpec` shape (ADR 0046)
 *  rather than `TokenSpec`.
 *
 *  Distinct from The Hive's Wasp (`sets/lea/colorless.cards.ts`), which is also an
 *  Insect but a COLORLESS artifact creature with flying and its own name — a
 *  different token, not a candidate for this spec.
 *
 *  Deliberately NO pinned `imagePrintId`, the `RABBIT_TOKEN`/`KNIGHT_TOKEN`/
 *  `HUMAN_TOKEN` treatment: the art-match rule is "the token associated with
 *  the PRODUCING card's own printing", resolved per producer from
 *  the client's Token Print resolver (`src/lib/tokenArt.ts`). Grist's own MH2 #202
 *  printing reverse-links to the TMH2 #13 black-and-green Insect token; its
 *  `resolve()` body goes through `SpellContext.createToken`, which stamps
 *  Grist's printing as `sourcePrintId`. */
export const INSECT_TOKEN: EffectTokenSpec = {
    name: "Insect",
    types: ["Creature"],
    subtypes: ["Insect"],
    power: 1,
    toughness: 1,
    colors: ["B", "G"],
};

/** Green Insect token (CR 111, issue #2388). "1/1 green Insect creature
 *  token" — created today by Springheart Nantuko's landfall trigger
 *  (`sets/mh3/green.cards.ts`) on the branch where no copy token was made.
 *
 *  A SEPARATE spec from `INSECT_TOKEN` above rather than a colour override on
 *  it: `INSECT_TOKEN` is Grist's BLACK AND GREEN Insect (CR 105.2 — a
 *  two-colour object), and colour is a copiable characteristic that every
 *  colour-matters effect reads (`getEffectiveColors`, `sharesColor`, protection
 *  from black). Two tokens that differ in colour are two tokens; folding them
 *  into one spec with a per-producer override would make the shared spec a
 *  lie and hash both to the same synthesized `tokenDefinitionId`.
 *
 *  Deliberately NO pinned `imagePrintId`, the `INSECT_TOKEN` treatment: the
 *  art-match rule is "the token associated with the PRODUCING card's own
 *  printing", resolved per producer from the Card Prints table's Token Prints
 *  (the client's Token Print resolver). Springheart Nantuko's MH3 #171 printing reverse-links
 *  to the TMH3 #25 mono-green Insect token, which is exactly this spec. */
export const GREEN_INSECT_TOKEN: EffectTokenSpec = {
    name: "Insect",
    types: ["Creature"],
    subtypes: ["Insect"],
    power: 1,
    toughness: 1,
    colors: ["G"],
};

/** Cat token (CR 111 / 707.2, issue #3229). "2/2 green Cat creature token" —
 *  created today by Esika's Chariot's ETB trigger (`sets/khm/green.cards.ts`, two of
 *  them). Vanilla: no abilities, so `EffectTokenSpec` (JSON-pure, ADR 0046)
 *  rather than `TokenSpec`.
 *
 *  Deliberately NO pinned `imagePrintId`, the `RABBIT_TOKEN` / `KNIGHT_TOKEN` /
 *  `HUMAN_TOKEN` treatment: Cat is a printed token across many sets with
 *  different characteristics, and the art-match rule is "the token associated
 *  with the PRODUCING card's own printing" — `SpellContext.createToken` resolves
 *  it per producer from the client's Token Print resolver (`src/lib/tokenArt.ts`),
 *  reverse-linked from Esika's Chariot's own KHM #167 printing's `all_parts`
 *  2/2 green Cat token. */
export const CAT_TOKEN: EffectTokenSpec = {
    name: "Cat",
    types: ["Creature"],
    subtypes: ["Cat"],
    power: 2,
    toughness: 2,
    colors: ["G"],
};

/** Cat Warrior token (CR 111 / 707.2, issue #3719). "2/1 white Cat Warrior
 *  creature token" — created today by BOTH faces of Ajani, Nacatl Pariah //
 *  Ajani, Nacatl Avenger (`sets/mh3/white.cards.ts`): the front face's ETB and
 *  the back face's `0`. Vanilla, so `EffectTokenSpec` (JSON-pure, ADR 0046).
 *  A separate spec from `CAT_TOKEN` (a 2/2 GREEN Cat): colour, P/T and the
 *  Warrior subtype are all copiable characteristics, so two specs.
 *
 *  Deliberately NO pinned `imagePrintId`, the `CAT_TOKEN` treatment: the
 *  art-match rule is "the token associated with the PRODUCING card's own
 *  printing", resolved per producer from the client's Token Print resolver
 *  (`src/lib/tokenArt.ts`) — Ajani's MH3 #237 printing's `all_parts` names
 *  this token "Cat Warrior", which is why `name` is exactly that. */
export const WHITE_CAT_WARRIOR_TOKEN: EffectTokenSpec = {
    name: "Cat Warrior",
    types: ["Creature"],
    subtypes: ["Cat", "Warrior"],
    power: 2,
    toughness: 1,
    colors: ["W"],
};

/** Bat token (CR 111 / 707.2, issue #3222). "1/1 black Bat creature token with
 *  flying" — created today by Sanguine Evangelist's enters-or-dies trigger
 *  (`sets/lci/white.cards.ts`). Vanilla apart from the keyword, so
 *  `EffectTokenSpec` (JSON-pure, ADR 0046) rather than `TokenSpec`.
 *
 *  Deliberately NO pinned `imagePrintId`, the `KNIGHT_TOKEN` / `CAT_TOKEN`
 *  treatment: Bat is a printed token across several sets with different
 *  characteristics (VOW's 1/1 black flier, MID's, LCI's), and the art-match
 *  rule is "the token associated with the PRODUCING card's own printing" —
 *  `SpellContext.createToken` resolves it per producer from
 *  the client's Token Print resolver (`src/lib/tokenArt.ts`), reverse-linked from
 *  Sanguine Evangelist's own LCI #34 printing's `all_parts` Bat token. */
export const BAT_TOKEN: EffectTokenSpec = {
    name: "Bat",
    types: ["Creature"],
    subtypes: ["Bat"],
    power: 1,
    toughness: 1,
    colors: ["B"],
    staticAbilities: ["flying"],
};

/** Food token (CR 111.10b — "A Food token is a colorless Food artifact token
 *  with '{2}, {T}, Sacrifice this token: You gain 3 life.'"; issue #2361).
 *  Created today by Oko, Thief of Crowns' `+2` (`sets/eld/multicolor.cards.ts`);
 *  every future Food producer shares THIS spec, so all Food tokens hash to one
 *  synthesized `tokenDefinitionId` and one client rehydration path.
 *
 *  Shaped like `CLUE_TOKEN_SPEC` (`cards/abilities/tokens/clueToken.ts`) — a
 *  colorless artifact whose single ability spends `cost.mana` + a
 *  `cost.sacrifice` of its own source (CR 602.1) and carries a DSL-only
 *  `effects` body — plus the `{T}` leg Food has and Clue does not. NOT a mana
 *  ability, so `useStack: true` (CR 605.1a): it uses the stack and can be
 *  responded to.
 *
 *  `colors` omitted = colorless (CR 105.2 / 110.5), which is what CR 111.10b
 *  specifies; `Food` is an ARTIFACT type (CR 205.3g), never a creature type,
 *  so the token has no P/T.
 *
 *  Deliberately NO pinned `imagePrintId`, the `RABBIT_TOKEN` / `KNIGHT_TOKEN` /
 *  `HUMAN_TOKEN` treatment: Food is a printed token across many sets and the
 *  art-match rule is "the token associated with the PRODUCING card's own
 *  printing", which `SpellContext.createToken` resolves per producer from
 *  the client's Token Print resolver (`src/lib/tokenArt.ts`) — Oko's own ELD #197
 *  printing reverse-links to the ELD Food token. */
export const FOOD_TOKEN: EffectTokenSpec = {
    name: "Food",
    types: ["Artifact"],
    subtypes: ["Food"],
    activatedAbilities: [
        {
            id: "food-token-sacrifice-gain-life",
            oracleText: "{2}, {T}, Sacrifice this token: You gain 3 life.",
            cost: { mana: { generic: 2 }, tap: true, sacrifice: true },
            useStack: true,
            effects: [{ op: "gainLife", player: "controller", amount: 3 }],
        },
    ],
};

/** Gingerbrute token (CR 111.3, issue #8168). "A {1} 1/1 Food Golem artifact
 *  creature with haste, '{1}: This token can't be blocked this turn except by
 *  creatures with haste,' and '{2}, {T}, Sacrifice this token: You gain 3
 *  life.'" — created by Ginger, Queen of Sweets. `manaCost` is what the creating
 *  effect specifies (CR 202.1b), so the token's mana value is 1. The sacrifice
 *  ability is the Food token's, carried under its own id because a Food Golem
 *  is not a predefined Food token (CR 111.10b). Colorless: no `colors` (CR
 *  105.2). Art: the producer's own printing's token (Scryfall `all_parts` →
 *  tfrc Gingerbrute). */
export const GINGERBRUTE_TOKEN: EffectTokenSpec = {
    name: "Gingerbrute",
    types: ["Artifact", "Creature"],
    subtypes: ["Food", "Golem"],
    manaCost: { generic: 1 },
    power: 1,
    toughness: 1,
    staticAbilities: ["haste"],
    imagePrintId: "dc2dff97-a68b-497f-a004-1e14ba5116ea",
    activatedAbilities: [
        {
            id: "gingerbrute-token-evasion",
            oracleText:
                "{1}: This token can't be blocked this turn except by creatures with haste.",
            cost: { mana: { generic: 1 } },
            useStack: true,
            effects: [
                {
                    op: "restrictCombat",
                    restriction: "cant-be-blocked",
                    target: { ref: "$source" },
                    exceptBy: { hasAbility: "haste" },
                },
            ],
        },
        {
            id: "gingerbrute-token-sacrifice-gain-life",
            oracleText: "{2}, {T}, Sacrifice this token: You gain 3 life.",
            cost: { mana: { generic: 2 }, tap: true, sacrifice: true },
            useStack: true,
            effects: [{ op: "gainLife", player: "controller", amount: 3 }],
        },
    ],
};

/** Mutagen token (CR 111.3, issue #3230). "Token Artifact — Mutagen"
 *  with "{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target
 *  creature. Activate only as a sorcery."
 *
 *  SHARED rather than inlined on its one current producer: Michelangelo,
 *  Weirdness to 11 creates one, and Mutagen Man, Living Ooze (TMT) creates X of
 *  the same token — two producers whose Mutagens must be the SAME object, which
 *  is what a content-derived `tokenDefinitionId` gives them only if they pass
 *  the identical spec.
 *
 *  The ability is the Map token's shape (`abilities/tokens/mapToken.ts`): a
 *  `{1}`/`{T}`/sacrifice-this cost (CR 602.1), `useStack: true` (not a mana
 *  ability, CR 605.1a), an announced `targetRequirement` (CR 601.2c) and
 *  `sorcerySpeedOnly` for "Activate only as a sorcery" (CR 602.5d via CR
 *  307.5's timing template). Both of those last two fields are plain data, so
 *  the spec stays JSON-pure (ADR 0046) — `isTokenActivatedAbility`
 *  (`gre/effects/validate.ts`) admits them since issue #2376.
 *
 *  "Target creature" carries NO `controller` narrowing — the printed text does
 *  not say "you control", so an opponent's creature is a legal target.
 *
 *  `colors` omitted = colorless (CR 105.2); `Mutagen` is an ARTIFACT subtype
 *  (CR 205.3g), so the token has no P/T. */
export const MUTAGEN_TOKEN: EffectTokenSpec = {
    name: "Mutagen",
    types: ["Artifact"],
    subtypes: ["Mutagen"],
    activatedAbilities: [
        {
            id: "mutagen-token-sacrifice-counter",
            oracleText:
                "{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature. Activate only as a sorcery.",
            cost: { mana: { generic: 1 }, tap: true, sacrifice: true },
            useStack: true,
            targetRequirement: { type: "Creature", count: 1 },
            sorcerySpeedOnly: true,
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { target: 0 },
                    count: 1,
                },
            ],
        },
    ],
    // Real printed Mutagen token art (ttmt, the TMT token set). Pinned rather
    // than left to the per-producer reverse-link, exactly as the Map token is:
    // every Mutagen in the game is the same object, and both of its producers
    // are themselves TMT cards.
    imagePrintId: "6559c423-449c-4e8e-8384-3ce78183e317",
};

/** CR 208.2 (issue #2384) — collapse an `EffectTokenSpec` power/toughness to
 *  the plain number `TokenSpec` takes.
 *
 *  The DSL spec's P/T is a full `EffectValue` so a token can be sized at
 *  RESOLUTION off a ref (Skyclave Apparition's X/X Illusion). Every consumer
 *  that builds a `TokenSpec` OUTSIDE a resolution — an imperative
 *  `SpellContext.createToken` caller, the static token catalogue — has no
 *  bindings to resolve a ref against, so a dynamic size degrades to
 *  "unspecified" (undefined), exactly the way `toTokenSpec` already degrades a
 *  dynamic `entersWith.counters[].count` to "no entry counters". A literal
 *  number — the shape of every shared spec and of every fixed-size token in the
 *  pool — passes through untouched. */
export function literalTokenPT(
    value: EffectValue | undefined
): number | undefined {
    return typeof value === "number" ? value : undefined;
}

/** Fractal token (CR 111.1). "0/0 green and blue Fractal creature
 *  token" — created by Oracle's Gift (`sets/sos/blue.cards.ts`), which puts
 *  its counters on the tokens in the same resolution (CR 704.3: state-based
 *  actions wait until the spell has finished resolving). Vanilla, so the
 *  JSON-pure `EffectTokenSpec` shape (ADR 0046).
 *
 *  Deliberately NO pinned `imagePrintId`, the `PEST_TOKEN` treatment: the art
 *  is the Fractal token of the PRODUCING card's own printing, resolved by the
 *  client's Token Print resolver (`src/lib/tokenArt.ts`). */
export const FRACTAL_TOKEN: EffectTokenSpec = {
    name: "Fractal",
    types: ["Creature"],
    subtypes: ["Fractal"],
    power: 0,
    toughness: 0,
    colors: ["G", "U"],
};

/** Inkling token (CR 111.1, issue #3689). "1/1 white and black Inkling
 *  creature token with flying" — created by Emeritus of Truce's entry trigger
 *  for the player it targets (`sets/sos/white.cards.ts`). Vanilla apart from
 *  the keyword, so the JSON-pure `EffectTokenSpec` shape (ADR 0046). Two
 *  colours declared outright on the spec, the `OTTER_TOKEN` shape.
 *
 *  Deliberately NO pinned `imagePrintId`, the `FRACTAL_TOKEN` treatment: the
 *  art is the Inkling token of the PRODUCING card's own printing, resolved by
 *  the client's Token Print resolver (`src/lib/tokenArt.ts`). */
export const INKLING_TOKEN: EffectTokenSpec = {
    name: "Inkling",
    types: ["Creature"],
    subtypes: ["Inkling"],
    power: 1,
    toughness: 1,
    colors: ["W", "B"],
    staticAbilities: ["flying"],
};

/** Powerstone token (issue #8176). "Artifact — Powerstone"
 *  with "{T}: Add {C}. This mana can't be spent to cast a nonartifact spell."
 *  A fixed-output mana ability (CR 605.1a): `manaProduced` is the descriptor
 *  every mana authority reads, and `manaRestriction` is the same restriction
 *  The Mightstone and Weakstone's own ability carries. Created today by
 *  Mishra, Lost to Phyrexia ("Create two tapped Powerstone tokens"). */
export const POWERSTONE_TOKEN: EffectTokenSpec = {
    name: "Powerstone",
    types: ["Artifact"],
    subtypes: ["Powerstone"],
    activatedAbilities: [
        {
            id: "powerstone-token-mana",
            oracleText:
                "{T}: Add {C}. This mana can't be spent to cast a nonartifact spell.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { C: 1 },
            manaRestriction: "not-nonartifact-spell",
            effects: [{ op: "addMana", mana: { C: 1 } }],
        },
    ],
    // Real printed Powerstone token art (tbro).
    imagePrintId: "d45fe4b6-aeaf-4f84-b660-c7b482ed8512",
};

/** Gold token. CR 111.10c: "A Gold token is a colorless Gold artifact token
 *  with 'Sacrifice this token: Add one mana of any color.'" The Treasure's mana
 *  ability without the tap leg: a mana ability (CR 605.1a, `useStack: false`)
 *  whose only cost is sacrificing the token itself (`cost.sacrifice`, CR
 *  602.1), the colour chosen at activation from `manaChoices` — so, like the
 *  Treasure's, it carries no `effects` body. Colorless: no `colors` (CR 105.2).
 *
 *  No pinned `imagePrintId`: the art is the Gold token of the producing card's
 *  own printing (`src/lib/tokenArt.ts`). */
export const GOLD_TOKEN: EffectTokenSpec = {
    name: "Gold",
    types: ["Artifact"],
    subtypes: ["Gold"],
    activatedAbilities: [
        {
            id: "gold-token-mana",
            oracleText: "Sacrifice this token: Add one mana of any color.",
            cost: { sacrifice: true },
            useStack: false,
            manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
        },
    ],
};

/** Shard token. CR 111.10e: "A Shard token is a colorless Shard enchantment
 *  token with '{2}, Sacrifice this token: Scry 1, then draw a card.'" An
 *  ENCHANTMENT, not an artifact (the one predefined enchantment token). Not a
 *  mana ability, so it uses the stack (CR 605.1a); the body is CR 701.22's
 *  scry 1 followed by one draw, in that order.
 *
 *  No pinned `imagePrintId`: the producer's printing's Shard token. */
export const SHARD_TOKEN: EffectTokenSpec = {
    name: "Shard",
    types: ["Enchantment"],
    subtypes: ["Shard"],
    activatedAbilities: [
        {
            id: "shard-token-scry-draw",
            oracleText: "{2}, Sacrifice this token: Scry 1, then draw a card.",
            cost: { mana: { generic: 2 }, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "scryReorder",
                    player: "controller",
                    count: 1,
                    destination: "library-bottom",
                },
                { op: "draw", player: "controller", count: 1 },
            ],
        },
    ],
};

/** Junk token. CR 111.10t: "A Junk token is a colorless Junk artifact token
 *  with '{T}, Sacrifice this token: Exile the top card of your library. You
 *  may play that card this turn. Activate only as a sorcery.'"
 *
 *  The exiled card is bound by the exile itself (`bindAll`), never linked to
 *  the source: the token was sacrificed to pay the cost, so there is no
 *  source left to link to. "Play" is both casting a spell (CR 601.2) and
 *  playing a land (CR 305.1), hence `includesLand`; the window is `this-turn`. "Activate only as a
 *  sorcery" is `sorcerySpeedOnly` (CR 602.5d).
 *
 *  No pinned `imagePrintId`: the producer's printing's Junk token. */
export const JUNK_TOKEN: EffectTokenSpec = {
    name: "Junk",
    types: ["Artifact"],
    subtypes: ["Junk"],
    activatedAbilities: [
        {
            id: "junk-token-exile-play",
            oracleText:
                "{T}, Sacrifice this token: Exile the top card of your library. You may play that card this turn. Activate only as a sorcery.",
            cost: { tap: true, sacrifice: true },
            useStack: true,
            sorcerySpeedOnly: true,
            effects: [
                {
                    op: "exileTopOfLibrary",
                    player: "controller",
                    count: 1,
                    bindAll: "$exiled",
                },
                {
                    op: "grantCastFromExile",
                    card: { ref: "$exiled" },
                    player: "controller",
                    window: "this-turn",
                    includesLand: true,
                },
            ],
        },
    ],
};

/** Lander token. CR 111.10u: "A Lander token is a colorless Lander artifact
 *  token with '{2}, {T}, Sacrifice this token: Search your library for a basic
 *  land card, put it onto the battlefield tapped, then shuffle.'"
 *
 *  The fetch-land body (`sets/eld/colorless.cards.ts` Fabled Passage): a
 *  search for a basic land (CR 701.23b — a stated quality never compels the
 *  find, so `min: 0`), onto the battlefield tapped, then a shuffle.
 *
 *  No pinned `imagePrintId`: the producer's printing's Lander token. */
export const LANDER_TOKEN: EffectTokenSpec = {
    name: "Lander",
    types: ["Artifact"],
    subtypes: ["Lander"],
    activatedAbilities: [
        {
            id: "lander-token-fetch",
            oracleText:
                "{2}, {T}, Sacrifice this token: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.",
            cost: { mana: { generic: 2 }, tap: true, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: "Land", supertype: "Basic" },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a basic land card.",
                    bind: "$found",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$found" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                    tapped: true,
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
};

/** Monster Role token (CR 111.10k) — "a colorless Aura Role enchantment token
 *  named Monster with enchant creature and 'Enchanted creature gets +1/+1 and
 *  has trample.'" An effect always creates it attached to an object
 *  (`createToken.attachTo`, CR 303.4i). */
export const MONSTER_ROLE_TOKEN: EffectTokenSpec = {
    name: "Monster",
    types: ["Enchantment"],
    subtypes: ["Aura", "Role"],
    enchant: ["Creature"],
    staticEffectKeys: [
        "enchanted-creature-plus-one-plus-one",
        "enchanted-creature-trample",
    ],
    // Real printed Role art (twoe). The print is a flip card named "Monster //
    // Sorcerer", so no producer's Token Print is named "Monster": pinned here.
    imagePrintId: "6b8a810b-8538-41c3-a792-dbd1a1845faa",
};

/** The Role tokens the engine defines, by the name an effect prints before
 *  "Role token" ("Create a Monster Role token attached to it"): the oracle
 *  compiler reads exactly these names and refuses every other. A Role that
 *  harms its host (Cursed, CR 111.10j) owes `createToken` a sign read off the
 *  token (`OP_BENEFICENCE`) before it gets a row. */
export const ROLE_TOKEN_SPECS = {
    Monster: MONSTER_ROLE_TOKEN,
} as const satisfies Readonly<Record<string, EffectTokenSpec>>;

/** A name {@link ROLE_TOKEN_SPECS} defines. */
export type RoleTokenName = keyof typeof ROLE_TOKEN_SPECS;

/** `name` as a {@link RoleTokenName}, or null for a Role the engine defines no
 *  spec for. */
export function roleTokenName(name: string): RoleTokenName | null {
    return Object.prototype.hasOwnProperty.call(ROLE_TOKEN_SPECS, name)
        ? (name as RoleTokenName)
        : null;
}

/** CR 111.10 — the predefined tokens the engine defines, by the name an effect
 *  prints ("Create a Treasure token"): ONE name→spec table, the only place a
 *  predefined token's characteristics are looked up by name (issue #9948). The
 *  oracle compiler's token sub-grammar reads exactly these names and refuses
 *  every other (`convex/oracle/grammar/shared/tokenSpec.ts`) — a name the
 *  engine has no spec for (Incubator) is a token it cannot create, never a
 *  guess. Roles have their own table ({@link ROLE_TOKEN_SPECS}).
 *
 *  Each row is the producers' shared spec, so a compiled "create a Clue
 *  token" and a hand-written `investigateOp` create the identical token (one
 *  synthesized definition, one art lookup): CR 111.10a Treasure, 111.10b
 *  Food, 111.10c Gold, 111.10e Shard, 111.10f Clue, 111.10g Blood, 111.10h
 *  Powerstone, 111.10s Map, 111.10t Junk, 111.10u Lander, 111.10v Mutagen. */
export const PREDEFINED_TOKEN_SPECS = {
    Treasure: EFFECT_TREASURE_TOKEN,
    Food: FOOD_TOKEN,
    Clue: CLUE_TOKEN_SPEC,
    Blood: BLOOD_TOKEN_SPEC,
    Powerstone: POWERSTONE_TOKEN,
    Map: MAP_TOKEN_SPEC,
    Mutagen: MUTAGEN_TOKEN,
    Gold: GOLD_TOKEN,
    Shard: SHARD_TOKEN,
    Junk: JUNK_TOKEN,
    Lander: LANDER_TOKEN,
} as const satisfies Readonly<Record<string, EffectTokenSpec>>;

/** A name {@link PREDEFINED_TOKEN_SPECS} defines. */
export type PredefinedTokenName = keyof typeof PREDEFINED_TOKEN_SPECS;

/** `name` as a {@link PredefinedTokenName}, or null for a name the engine
 *  defines no spec for. */
export function predefinedTokenName(name: string): PredefinedTokenName | null {
    return Object.prototype.hasOwnProperty.call(PREDEFINED_TOKEN_SPECS, name)
        ? (name as PredefinedTokenName)
        : null;
}
