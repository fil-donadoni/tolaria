// Mechanics Registry — machine-readable census of every CR 701 keyword
// action and CR 702 keyword ability (ADR 0045 "Effect Script", ADR 0046
// "card registry"). Single authority on mechanic names: the registry-wide
// guard test (__tests__/mechanicsRegistry.test.ts) fails CI if any
// CardDefinition declares a `staticAbilities` string that isn't covered by
// a row here (directly or via `bindingPattern`, for parametrized keywords
// like "protection from red" or "rampage 2").
//
// Census is total; implementation is demand-driven (ADR 0045) — a `planned`
// row costs nothing and commits to nothing. An `implemented` row MUST carry
// a real binding (enforced by the guard test): either the literal
// `staticAbilities` string the engine branches on, or a short pointer to the
// primitive/module that implements the keyword action's verb (CR 701 rows
// rarely appear as literal `staticAbilities` strings — they're SpellContext
// primitives invoked from `resolve()`, not board-visible keywords). Once the
// Effect Script interpreter ships (ADR 0045) an implemented row's binding
// may instead be an Op name.
//
// CR numbering source: the VENDORED official Comprehensive Rules
// (`data/cr/comprehensive-rules.txt`, effective date in `data/cr/VERSION.json`,
// ADR 0098) — print a row's number with `bun run cr <id>` / `bun run cr grep`,
// never copy it from memory or from a stale in-repo comment. Section numbers
// shift between CR editions as new keywords are inserted (banding.ts cites
// "CR 702.21", which is Ward in every edition since 2022; Banding is 702.22 —
// this registry uses the current number and does not "fix" the older comment,
// which is out of scope for this census and tracked by `bun run cr:lint`).
//
// Known engine gaps surfaced while building this census (flagged per
// CLAUDE.md "flag explicitly rather than assuming deferred"): `haste`
// (issue #730), `hexproof` (issue #958), and `shroud` were once pushed onto a
// permanent's `staticAbilities` by cards (granted dynamically, e.g. Instill
// Energy / Homarid Warrior) with no engine-side check consuming the string.
// `haste` and `hexproof` have since graduated to `implemented` (combat
// eligibility / CR 702.11b targeting legality respectively).
//
// `shroud` graduated too (issue #959 audit): every PRINTED-shroud card
// (Blastoderm, Blurred Mongoose, Spectral Cloak, …) pairs the decorative
// `staticAbilities: ["shroud"]` string with a `permanent-guard` staticEffect
// (`cantBeTargeted: true`) that `gre/permanentGuard.ts::isGuardedAgainst`
// evaluates live, consumed by `rules.ts::getLegalTargets` and
// `game.ts::selectTarget` — the SAME code path hexproof's controller-relative
// guard reuses. That is a real, CR-702.18-compliant enforcement, so the row
// is `status: "implemented"`. The narrower residual gap (documented on its
// `note`): a card that grants shroud DYNAMICALLY via
// `SpellContext.grantStaticAbility(self, "shroud", …)` (Homarid Warrior,
// Svyelunite Priest, Sylvan Safekeeper, Blurred Mongoose's activated variant)
// appends only the bare STRING with no paired `permanent-guard` staticEffect
// — no live guard reads that raw string — so those specific temporary grants
// stay inert, same class as an unenforced keyword. A future card/primitive
// that makes a granted shroud spawn its own guard closes that residual gap.
//
// `ward` (CR 702.21) was re-audited for the same issue #959 pass: zero
// engine hits for the actual keyword (no trigger firing on "becomes the
// target", no counter-unless-pay primitive, no card declares it — grep
// confirms the "Ward"-named 2ED/LEA/ICE reprints are the unrelated Color
// Ward cycle, a protection Aura, not the modern templated keyword). Its row
// stays `status: "planned"`, unchanged.

import type { ExpandedCardDefinition } from "./types";

export type MechanicKind =
    | "keyword-ability"
    | "keyword-action"
    /** A named CAST-TIME RIDER that is neither a CR 701 keyword action nor a
     *  CR 702 keyword ability: printed rules text that changes how or when a
     *  spell may be cast — on the spell itself (the CR 601.3c flash surcharge)
     *  or on a PERMANENT granting the permission to a class of other spells
     *  (CR 601.3 / 118.9, Aluren) — censused here because the registry is the
     *  single NAME authority for the `CardDefinition` cost fields and
     *  `StaticEffect` kinds the engine branches on. Like an ability word it never appears in `staticAbilities[]`, so the
     *  name-authority guard never checks a card against one; unlike an ability
     *  word it carries real rules meaning of its own (a CR 601 clause). See
     *  `CAST_RIDERS`. */
    | "cast-rider"
    /** A named RULES-MODIFYING continuous effect (CR 611.3) that is neither a
     *  CR 701 keyword action nor a CR 702 keyword ability: printed text that
     *  changes how the RULES of the game work for a class of actions, modelled
     *  as a `StaticEffect` kind the engine branches on. Censused for the same
     *  reason `cast-rider` is — the registry is the single NAME authority for
     *  the `StaticEffect` kinds — and, like an ability word, it never appears
     *  in `staticAbilities[]`, so the name-authority guard never checks a card
     *  against one. See `RULES_MODIFIERS`. */
    | "rules-modifier"
    /** CR 207.2c — an ITALIC ability word: purely organizational text with NO
     *  independent rules meaning of its own (unlike a CR 702 keyword ability,
     *  an ability word never appears in a card's `staticAbilities[]` and the
     *  name-authority guard never checks one against it). Most ability words
     *  (Threshold, Delirium — see `tor/black.cards.ts` / `mh2/red.cards.ts`) are simple
     *  `if`-predicate labels with no registry row at all, per this file's own
     *  header precedent. Domain earns a row because it graduated to a real
     *  engine primitive (`SpellContext.getDomain`) and a NINTH `EffectValue`
     *  grammar member (`{ domain: { of } }`, issue #1066) — the row documents
     *  that binding, it does not gate anything a card declares. */
    | "ability-word"
    /** A named CHARACTERISTIC-CHANGING continuous effect (CR 613) with no
     *  CR 701/702 keyword name, modelled as a dedicated `CardDefinition`
     *  field the engine branches on. Censused for the same reason as
     *  `cast-rider`: the registry is the NAME authority for the field. See
     *  `CHARACTERISTIC_EFFECTS`. */
    | "characteristic-effect"
    /** CR 103.6 — an action a card lets its owner take with it from their
     *  opening hand, after the mulligan process and before the first turn,
     *  declared through `CardDefinition.openingHandAction`. Not a keyword and
     *  never in `staticAbilities[]`; censused because the registry is the NAME
     *  authority for the field's values. See `OPENING_HAND_ACTIONS`. */
    | "opening-hand-action"
    /** CR 113.6n — an ability that modifies the rules for deck construction
     *  and functions before the game begins, declared through
     *  `CardDefinition.deckConstructionAbility`. Not a keyword and never in
     *  `staticAbilities[]`; censused because the registry is the NAME
     *  authority for the field's values. See `DECK_CONSTRUCTION_ABILITIES`. */
    | "deck-construction";
export type MechanicStatus = "implemented" | "planned" | "out-of-scope";

/** One expanded-definition field a keyword's enforcement lives in. A bare field
 *  name is satisfied by a present, non-empty value (`undefined`, `false` and
 *  `[]` are absent). The `entersWith` form further demands an entry counter
 *  whose `count` is the named value — the CR 614.1c replacement that IS the
 *  keyword (`"sunburst"`, `"X"`), not merely some entry counter. */
export type KeywordFieldRequirement =
    | keyof ExpandedCardDefinition
    | { readonly field: "entersWith"; readonly counterCount: string };

/** How an `implemented` keyword ability (CR 702) is enforced — data a guard
 *  checks, never `binding` prose (issue #12102). A `staticAbilities` string
 *  is enforcement only when something reads it; for a keyword whose string is
 *  a label, the behaviour lives in a `CardDefinition` field, and a definition
 *  carrying the label without the field ships the keyword inert.
 *
 *  - `reads-string`: the engine branches on the string at runtime (flying,
 *    trample, persist) — the string alone is the whole keyword.
 *  - `expanded`: the `getDefinition` keyword expansion named `by`
 *    (`convex/cards/registry.ts`) builds the enforcing fields; `fields` is
 *    what the RESOLVED definition must then carry, which proves the
 *    expansion ran and yielded them.
 *  - `requires-fields`: the author writes the enforcing fields; `fields` is
 *    what a definition carrying the keyword must have.
 *
 *  Enforced catalogue-wide in `__tests__/mechanicsRegistry.test.ts`. */
export type KeywordEnforcement =
    | { readonly kind: "reads-string" }
    | {
          readonly kind: "expanded";
          readonly by: string;
          readonly fields: readonly KeywordFieldRequirement[];
      }
    | {
          readonly kind: "requires-fields";
          readonly fields: readonly KeywordFieldRequirement[];
      };

const READS_STRING: KeywordEnforcement = { kind: "reads-string" };

function expandedBy(
    by: string,
    ...fields: KeywordFieldRequirement[]
): KeywordEnforcement {
    return { kind: "expanded", by, fields };
}

function requiresFields(
    ...fields: KeywordFieldRequirement[]
): KeywordEnforcement {
    return { kind: "requires-fields", fields };
}

export interface MechanicRow {
    /** Canonical lowercase kebab-case id, derived from the CR keyword name
     *  (e.g. "First Strike" -> "first-strike"). Unique across the registry
     *  — enforced by the guard test. */
    id: string;
    /** The CR keyword's official title-case name (e.g. "First Strike",
     *  "Cumulative Upkeep"). The name-authority guard accepts a card's
     *  declared `staticAbilities` string when it case-insensitively equals
     *  this name — the common case, since most cards declare the plain
     *  lowercase keyword. Parametrized or differently-cased declared
     *  strings (e.g. "cumulative-upkeep", "protection from red") instead
     *  match via `binding` / `bindingPattern`. */
    name: string;
    kind: MechanicKind;
    /** CR section, e.g. "702.7" (2025-09-19 numbering). */
    cr: string;
    status: MechanicStatus;
    /** Engine binding when `status` is "implemented": either the literal
     *  `staticAbilities` string the engine checks (keyword abilities), or a
     *  short pointer to the primitive/module implementing the verb (keyword
     *  actions, which rarely appear as a literal static-ability string).
     *  Required by the guard test whenever `status === "implemented"`. */
    binding?: string;
    /** For a parametrized keyword whose literal `staticAbilities` string
     *  carries a runtime-chosen suffix (protection from a color, rampage N,
     *  a landwalk variant, "bands with other [quality]") — matched against
     *  the FULL declared string. A row may have `binding`, `bindingPattern`,
     *  or both. */
    bindingPattern?: RegExp;
    /** How the keyword is enforced — required on every `implemented`
     *  `keyword-ability` row (see {@link KeywordEnforcement}). */
    enforcement?: KeywordEnforcement;
    /** Freeform note: why out-of-scope, what's simplified, a known gap. */
    note?: string;
}

/** CR 701 — Keyword Actions (63 rows, 701.2 through 701.64; 701.1 is the
 *  section's intro paragraph and carries no keyword), plus the rows censused
 *  past 701.64 as a card needs them (701.69 Heal, 701.71 Empower Jace). */
const KEYWORD_ACTIONS: MechanicRow[] = [
    // 701.2 Activate
    {
        id: "activate",
        name: "Activate",
        kind: "keyword-action",
        cr: "701.2",
        status: "implemented",
        binding:
            "game.ts activateAbility mutation + CardDefinition.activatedAbilities",
    },
    // 701.3 Attach
    {
        id: "attach",
        name: "Attach",
        kind: "keyword-action",
        cr: "701.3",
        status: "implemented",
        binding:
            "Aura attach on ETB (finalizeSpellResolution) + reattach (SpellContext.reattachAura); Reconfigure/Equipment attach-unattach (SpellContext.attachTo/detachFrom, ADR 0065, the 'attach'/'unattach' Effect Script Ops)",
    },
    // 701.4 Behold
    {
        id: "behold",
        name: "Behold",
        kind: "keyword-action",
        cr: "701.4",
        status: "implemented",
        binding:
            "convex/gre/behold.ts (candidates, dominant pick, hand pick) via the may-pay-only MayPayLegs.behold leg: land-entry pay-choice (entersTappedUnlessPay, gre/playLand.ts) and the mayPay Op (gre/state.ts payMayPayCost)",
        note: 'CR 701.4a — reveal a [quality] card from your hand or choose a [quality] permanent you control; nothing changes zones, a revealed card becomes known to all (CR 701.20a). A permanent is the dominant pick (shows nothing hidden); the player picks which hand card to reveal only when the permanents run short and the hand candidates differ. CR 701.4b — the quality is judged once, as the action is taken: the may-pay\'s recorded answer is what "if you don\'t" / "if you do" read. Issue #10531. Emitted by the `enters tapped unless behold` static rule (Theorist\'s Sanctum); additional-cost and flashback behold forms are their own grammar gaps.',
    },
    // 701.5 Cast
    {
        id: "cast",
        name: "Cast",
        kind: "keyword-action",
        cr: "701.5",
        status: "implemented",
        binding: "game.ts castSpell mutation",
    },
    // 701.6 Counter
    {
        id: "counter",
        name: "Counter",
        kind: "keyword-action",
        cr: "701.6",
        status: "implemented",
        binding: "SpellContext.counter",
    },
    // 701.7 Create
    {
        id: "create",
        name: "Create",
        kind: "keyword-action",
        cr: "701.7",
        status: "implemented",
        binding: "SpellContext.createToken / createTokenCopyOf",
    },
    // 701.8 Destroy
    {
        id: "destroy",
        name: "Destroy",
        kind: "keyword-action",
        cr: "701.8",
        status: "implemented",
        binding: "SpellContext.destroy / destroyAll",
    },
    // 701.9 Discard
    {
        id: "discard",
        name: "Discard",
        kind: "keyword-action",
        cr: "701.9",
        status: "implemented",
        binding: "SpellContext.discardCard / discardAtRandom",
        note: "Every discard runs through `discardToGraveyard` (gre/state.ts), which carries its cause on the CR 614 discard replacement event as `DiscardOrigin` (issue #3814): an effect and its controller, a cost payment, or the CR 514.1 turn-based action. Replacements scope on it — Library of Leng (an effect), Dodecapod (an opponent-controlled spell or ability, found in hand via `appliesFromAnyZone`). A replaced discard is still a discard (CR 701.9c): CARD_DISCARDED fires either way.",
    },
    // 701.10 Double
    {
        id: "double",
        name: "Double",
        kind: "keyword-action",
        cr: "701.10",
        status: "implemented",
        binding:
            "EffectOp pump / gainLife / loseLife / counters / addMana + compiled replacement `damage-multiply`",
        note: "No Op of its own: doubling is adding what is already there, read as the effect applies. Power and toughness (CR 701.10a-c) are a `pump` by the object's own stat (`$target<N>.power` / `.toughness`, `$source.*`, `$each.*`); a life total (CR 701.10d) is a `gainLife` of `{ lifeTotal }`, or a `loseLife` of its opposite below zero; counters (CR 701.10e) are a `counters` put sized by the `counters` value; a type of mana (CR 701.10f) is an `addMana` of `{ unspentMana }`; damage (CR 701.10g) is a replacement effect whose amount is multiplied.",
    },
    // 701.11 Triple
    {
        id: "triple",
        name: "Triple",
        kind: "keyword-action",
        cr: "701.11",
        status: "planned",
    },
    // 701.12 Exchange
    {
        id: "exchange",
        name: "Exchange",
        kind: "keyword-action",
        cr: "701.12",
        status: "implemented",
        binding:
            "EffectOp gainControl ×2 — Phyrexian Infiltrator (inv/black.cards.ts, issue #1068)",
        note: 'A two-permanent control exchange ("Exchange control of X and target creature", CR 701.12b) decomposes into two calls of the already-shipped `gainControl` Op (issue #848) rather than a new Op/primitive (primitive-reuse mandate, issue #1068): first `$source` moves to the target\'s CURRENT controller — read live, before either mutation, via `{ controller: { controllerOf: { target: 0 } } }` — then the target moves to the ability\'s resolving controller (the literal `"controller"` player ref, fixed once at CR 608.2 resolution and unaffected by the first Op already having moved `$source`). Both omit `duration` (an indefinite reassignment, CR 611.2a/613.1b layer 2 — never auto-reverts, matching "This effect lasts indefinitely."). Each `gainControl` call independently no-ops when the permanent is already under the destination controller (`SpellContext.gainControl`\'s existing guard) — this is what makes "there is no effect if the same player controls both creatures" (the printed ruling) fall out for free, with no special-cased card logic. SCOPE (issue #1068): only the two-permanent control-exchange shape (CR 701.12b) is built; the broader CR 701.12 keyword (exchanging life totals 701.12c, hands 701.12d, or other zones) has no in-scope card and is not covered by this row — a future card needing those extends this note rather than opening a second row.',
    },
    // 701.13 Exile
    {
        id: "exile",
        name: "Exile",
        kind: "keyword-action",
        cr: "701.13",
        status: "implemented",
        binding:
            "SpellContext.exile / exileFaceDown / exileSelf / exileWithAttachments",
    },
    // 701.14 Fight
    {
        id: "fight",
        name: "Fight",
        kind: "keyword-action",
        cr: "701.14",
        status: "implemented",
        binding: "SpellContext.fight",
    },
    // 701.19 Goad
    {
        id: "goad",
        name: "Goad",
        kind: "keyword-action",
        cr: "701.19",
        status: "planned",
    },
    // 701.16 Investigate (issue #1191)
    {
        id: "investigate",
        name: "Investigate",
        kind: "keyword-action",
        cr: "701.21",
        status: "implemented",
        binding:
            "SpellContext.createToken with the shared CLUE_TOKEN_SPEC (convex/cards/abilities/tokens/clueToken.ts) — no dedicated Op needed, primitive reuse (ADR 0045 § primitive reuse). 'Investigate N' is N createToken calls (count: N).",
        note: "To investigate, create a Clue artifact token with '{2}, Sacrifice this token: Draw a card.' (CR 701.16a). Unblocked by issue #1191: EffectTokenSpec/TokenSpec gained a token-scoped activatedAbilities[] field (a restricted, JSON-pure ActivatedAbility subset — id/cost{tap,mana,sacrifice}/oracleText/useStack/effects, validated by isEffectTokenSpec and content-hashed into tokenDefinitionId so the client-side maybeSynthesizeToken rehydrates the ability from the token's id). The same capability unblocks the other tokens previously stubbed on this exact gap (Magda's Treasures #778, Voldaren Epicure's Blood token, Sunfall's Incubate #1210) once each card is revisited.",
    },
    // 701.17 Mill
    {
        id: "mill",
        name: "Mill",
        kind: "keyword-action",
        cr: "701.17",
        status: "implemented",
        binding:
            "EFFECT_OP_REGISTRY `mill` Op → SpellContext.peekLibraryTop + moveCardById (library → graveyard loop, issue #885)",
    },
    // 701.18 Play. (Was cited as CR 701.13, which is Exile — the `exile` row
    // above already holds that number. Corrected against `bun run cr 701.18`
    // while adding the `exileTopOfLibrary` Op below, whose own 701.13 citation
    // made the collision visible.)
    {
        id: "play",
        name: "Play",
        kind: "keyword-action",
        cr: "701.18",
        status: "implemented",
        binding: "SpellContext.playLandForPlayer + core cast system",
    },
    // 701.19 Regenerate
    {
        id: "regenerate",
        name: "Regenerate",
        kind: "keyword-action",
        cr: "701.19",
        status: "implemented",
        binding:
            "replacements.ts destroy-shield candidates + state.ts regeneratePermanent / SpellContext.applyRegenerationShield",
    },
    // 701.20 Reveal
    {
        id: "reveal",
        name: "Reveal",
        kind: "keyword-action",
        cr: "701.20",
        status: "implemented",
        binding: "SpellContext.revealHand / markKnown / markKnownToAll",
    },
    // 701.21 Sacrifice
    {
        id: "sacrifice",
        name: "Sacrifice",
        kind: "keyword-action",
        cr: "701.21",
        status: "implemented",
        binding: "SpellContext.sacrifice",
    },
    // 701.22 Scry
    {
        id: "scry",
        name: "Scry",
        kind: "keyword-action",
        cr: "701.22",
        status: "implemented",
        binding:
            "SpellContext.peekLibraryTop / reorderLibraryTop (e.g. dft/blue.cards.ts, fem/blue.cards.ts, atq/blue.cards.ts)",
    },
    // 701.23 Search
    {
        id: "search",
        name: "Search",
        kind: "keyword-action",
        cr: "701.23",
        status: "implemented",
        binding:
            'requestChoice({ zone: "library" }) + moveZone tutor composition (ADR 0027)',
    },
    // 701.24 Shuffle
    {
        id: "shuffle",
        name: "Shuffle",
        kind: "keyword-action",
        cr: "400.7",
        status: "implemented",
        binding: "SpellContext.shuffleLibrary",
    },
    // 701.25 Surveil
    {
        id: "surveil",
        name: "Surveil",
        kind: "keyword-action",
        cr: "701.25",
        status: "implemented",
        // Surveil N (CR 701.25 — modern CR renumber of 701.25) is the
        // `scryReorder` Op with `destination: "graveyard"`: look at the top N,
        // keep any on top in the chosen order and put the rest into the
        // graveyard. Same single execution path as Scry (the shared
        // `SpellContext.orderTop` drag-picker), differing only in the
        // un-kept-card destination. Shipping on the MKM surveil-land cycle
        // (mkm/colorless.cards.ts) since issue #885; reused by Consider
        // (mid/blue.cards.ts) and Master of Death (mh2/multicolor.cards.ts).
        binding:
            'scryReorder Op, destination "graveyard" (SpellContext.orderTop)',
    },
    // 701.26 Tap and Untap
    {
        id: "tap-and-untap",
        name: "Tap and Untap",
        kind: "keyword-action",
        cr: "701.26",
        status: "implemented",
        binding: "SpellContext.tap / untap / tapAllLands",
    },
    // 701.27 Transform
    {
        id: "transform",
        name: "Transform",
        kind: "keyword-action",
        cr: "701.27",
        status: "implemented",
        binding:
            'SpellContext.transform / EffectOp "transform" + SpellContext.exileAndReturnTransformed / EffectOp "exileAndReturnTransformed"',
        note: "Permanent-level transform machinery (CR 712 double-faced permanents, issue #1210, ADR 0067): a `backFace` spec on `CardDefinition`/`TokenSpec`, a `transformed`/`transformedFrom` face-flag pair on `CardInstanceState`, the pure `transformPermanent` mutator (`gre/transform.ts`, mirrors `faceDown.ts`'s definition-swap pattern), and the `transform` Effect Op. TWO OBJECT IDENTITIES, two primitives (issue #2380): (a) IN-PLACE — a permanent ALREADY on the battlefield flips without changing zones (a paid activated-ability cost, e.g. the Incubator's \"{2}: Transform this artifact\"), so CR 400.7 does not apply and the SAME object keeps its counters, attachments and summoning-sickness clock; (b) EXILE-AND-RETURN-TRANSFORMED — \"exile it, then return it to the battlefield transformed under its owner's control\" (the ORI flip-walker cycle: Jace, Vryn's Prodigy; Kytheon; Liliana; Nissa; Chandra; Tamiyo, Inquisitive Student), two REAL zone changes, so what returns is a NEW object (CR 400.7 — counters gone, Auras/Equipment fallen off, ETB triggers fire again, stack targets no longer find it) and a PLANESWALKER back face enters with its own CR 306.5b starting loyalty (`CardBackFace.loyalty`). The two are siblings, never modes of one another. A full two-sided-card CASTING model (choosing a face to cast, per-face mana cost, CR 711) remains out of scope.",
    },
    // 701.28 Convert
    {
        id: "convert",
        name: "Convert",
        kind: "keyword-action",
        cr: "701.28",
        status: "out-of-scope",
        note: "mana-value conversion for melded/transformed permanents — no melded/DFC pool modelled",
    },
    // 701.29 Fateseal (shipped by decomposition, issue #1532)
    {
        id: "fateseal",
        name: "Fateseal",
        kind: "keyword-action",
        cr: "701.29",
        status: "implemented",
        binding:
            'EFFECT_OP_REGISTRY `scryReorder` Op with `player: { target }` + `chooser: "controller"` (the chooser≠zone-owner seam, PendingChoice.zoneOwnerId) — no dedicated Op, primitive reuse. Shipped on Jace, the Mind Sculptor\'s +2 (convex/cards/sets/wwk/blue.cards.ts).',
        note: "Fateseal N (CR 701.29a) is Scry N on an OPPONENT's (any target player's) library, decided by the fatesealing player — same execution path as Scry, differing only in whose library is looked at and who chooses.",
    },
    // 701.30 Clash
    {
        id: "clash",
        name: "Clash",
        kind: "keyword-action",
        cr: "701.30",
        status: "planned",
    },
    // 701.31 Planeswalk
    {
        id: "planeswalk",
        name: "Planeswalk",
        kind: "keyword-action",
        cr: "701.31",
        status: "out-of-scope",
        note: "Planechase-only action, no plane/phenomenon subsystem",
    },
    // 701.32 Set in Motion
    {
        id: "set-in-motion",
        name: "Set in Motion",
        kind: "keyword-action",
        cr: "701.32",
        status: "out-of-scope",
        note: "Archenemy-only action, no scheme-card subsystem",
    },
    // 701.33 Abandon
    {
        id: "abandon",
        name: "Abandon",
        kind: "keyword-action",
        cr: "701.33",
        status: "out-of-scope",
        note: "Archenemy-only action, no scheme-card subsystem",
    },
    // 701.34 Proliferate
    {
        id: "proliferate",
        name: "Proliferate",
        kind: "keyword-action",
        cr: "701.34",
        status: "implemented",
        binding:
            "EFFECT_OP_REGISTRY `proliferate` Op + the `choose-permanents` pick's `candidatePlayerIds` (players chosen beside permanents) (issue #10532)",
        note: 'CR 701.34a — "choose any number of permanents and/or players that have a counter, then give each one additional counter of each kind that permanent or player already has." A keyword ACTION written into an effect, so this row is the census entry and the name authority; the behaviour is the `proliferate` Op. The pick is the shipped `choose-permanents` kind widened with a player allow-list, so the submit validator, the legal-action enumerator, the Bot\'s candidate generator and the client buffer (nameplate clicks) each serve it unchanged in shape. CR 701.34b (Two-Headed Giant shared poison) has no shipped team variant; a "whenever you proliferate" trigger has no shipped consumer and no event.',
    },
    // 701.35 Detain
    {
        id: "detain",
        name: "Detain",
        kind: "keyword-action",
        cr: "701.35",
        status: "planned",
    },
    // 701.36 Populate
    {
        id: "populate",
        name: "Populate",
        kind: "keyword-action",
        cr: "701.36",
        status: "planned",
    },
    // 701.37 Monstrosity
    {
        id: "monstrosity",
        name: "Monstrosity",
        kind: "keyword-action",
        cr: "701.37",
        status: "implemented",
        binding:
            "the monstrosity Op → SpellContext.monstrosity → becomeMonstrousOnCard (gre/state.ts)",
        note: 'CR 701.37a — "Monstrosity N" means "If this permanent isn\'t monstrous, put N +1/+1 counters on it and it becomes monstrous." A keyword ACTION printed as the payload of an activated ability ("{5}{B}{G}: Monstrosity 4."), so like Adapt and Explore this row is the CR 701 census entry and the name authority, never a `staticAbilities[]` grant string. The whole action is the `monstrosity` Effect Op (issue #3217): the "isn\'t monstrous" check lives in the action, so an activation on an already-monstrous permanent still resolves and does nothing — no counters, no event. CR 701.37b: the designation is `CardInstanceState.monstrous` (mirrored on `PermanentView`), set once by its single writer `becomeMonstrousOnCard`, cleared on every zone change (the departure funnel and the CR 400.7 re-entry reset, `CARD_FIELD_LIFECYCLE` scope `zone-change`), and never copied — `applyCopy` rewrites only copiable values, so no code is owed for "neither an ability nor part of the permanent\'s copiable values". The transition emits `PERMANENT_BECAME_MONSTROUS`, the event "When this creature becomes monstrous" triggers match on their own instance id. CR 701.37c: the Op\'s `count` is an `EffectValue`, so "Monstrosity X" composes, and the X the permanent became monstrous with rides the event as `count` (`$event.count`) for the becomes-monstrous trigger that reads it — the only place the corpus\'s "monstrosity X" cards refer to X. Compiled from "Monstrosity N." by the effect-clause grammar. First card: Alpha Deathclaw (sets/pip/multicolor.cards.ts).',
    },
    // 701.38 Vote
    {
        id: "vote",
        name: "Vote",
        kind: "keyword-action",
        cr: "701.38",
        status: "planned",
        note: "PARTIAL, honestly: OBJECT votes are built (the `vote` Effect Op, issue #2071 \u2014 Council's Judgment); OPTION votes (CR 701.38b's \"words with no rules meaning\", the Council's dilemma and Capital Punishment family \u2014 the same tally over a per-player option pick) and CR 701.38d's extra votes are not, so this row stays `planned` until they are.",
    },
    // 701.39 Bolster
    {
        id: "bolster",
        name: "Bolster",
        kind: "keyword-action",
        cr: "701.39",
        status: "planned",
    },
    // 701.40 Manifest
    {
        id: "manifest",
        name: "Manifest",
        kind: "keyword-action",
        cr: "701.40",
        status: "planned",
    },
    // 701.41 Support
    {
        id: "support",
        name: "Support",
        kind: "keyword-action",
        cr: "701.41",
        status: "planned",
    },
    // 701.42 Meld
    {
        id: "meld",
        name: "Meld",
        kind: "keyword-action",
        cr: "701.42",
        status: "implemented",
        binding:
            'EffectOp "meld" / SpellContext.meldPermanents + CardBackFace.kind "meld"',
        note: "A melded permanent is ONE instance remembering two cards (`meldedFrom`, ADR 0161, issue #7639). One card becomes two at the departure funnel (`splitMeldedPermanent`) and at the action site (`expandMeldGroup`), never at resolution.",
    },
    // 701.43 Exert
    {
        id: "exert",
        name: "Exert",
        kind: "keyword-action",
        cr: "701.43",
        status: "implemented",
        binding:
            "`exertPermanent` / `payDeclaredExertCosts` / `payExertActivationCost` (`gre/exert.ts`), the `may-exert-as-attacks` StaticEffect kind and the `cost.exertThis` activation-cost leg (issue #3214)",
        note: 'CR 701.43a — a keyword ACTION, so like Explore and Adapt this row is the CR 701 census entry and the name authority rather than a keyword the layer system reads; nothing declares "exert" in `staticAbilities[]`. The whole section ships: 701.43a is one flag (`CardInstanceState.skipNextUntap`, the CR 302.6/502.1 one-shot the untap step already consumed for Barl\'s Cage); 701.43b falls out of that flag being an idempotent boolean, so exerting an UNTAPPED permanent and re-exerting one before its next untap step are both legal and both expire in the same untap step; 701.43c is structural (every payment site holds a battlefield permanent); 701.43d is the optional attack cost (CR 508.1g) offered per declared attacker at declare-attackers via the `may-exert-as-attacks` StaticEffect, toggled through the `toggleExert` mutation, paid at `finalizeConfirmAttackers`, and emitting `PERMANENT_EXERTED` — the event the LINKED "when you do" trigger (CR 607.2h) matches on its own permanent id. The other payment site is the `cost.exertThis` activation-cost leg (CR 602.1a). Shipped on Glorybringer (`sets/akh/red.ts`, the attack form) and Arena of Glory (`sets/mh3/colorless.ts`, the cost-leg form on a LAND — exert is a permanent keyword action, never a creature-only one).',
    },
    // 701.44 Explore
    {
        id: "explore",
        name: "Explore",
        kind: "keyword-action",
        cr: "701.44",
        status: "implemented",
        binding: "EFFECT_OP_REGISTRY `explore` Op (issue #2376)",
        note: 'CR 701.44a — "Target creature you control explores" is a keyword ACTION written into an effect, never a `staticAbilities[]` grant string, so like Adapt this row is the CR 701 census entry and the name authority rather than a keyword the layer system reads. The whole process is one `explore` Effect Op (see EFFECT_OP_REGISTRY for the composition and the CR 701.44b/c/d reachability argument). Per-Op test regime (`.claude/rules/gre-development.md`): a card whose effect is `{ op: "explore" }` needs no hand-written test — the Op carries its own permanent one. Shipped on the Map token (CR 111.10, `cards/abilities/tokens/mapToken.ts`) and Sentinel of the Nameless City (`sets/lci/green.ts`).',
    },
    // 701.45 Assemble
    {
        id: "assemble",
        name: "Assemble",
        kind: "keyword-action",
        cr: "701.45",
        status: "out-of-scope",
        note: "Unstable Contraption-only action, silver-border, structurally excluded",
    },
    // 701.46 Adapt
    {
        id: "adapt",
        name: "Adapt",
        kind: "keyword-action",
        cr: "701.46",
        status: "implemented",
        binding: "convex/cards/abilities/adapt.ts adaptAbility",
        note: 'CR 701.46a — "Adapt N" means "If this creature has no +1/+1 counters on it, put N +1/+1 counters on it." Typically the effect of a printed activated ability ("{cost}: Adapt N."), so it never appears as a bare `staticAbilities[]` grant string (unlike a CR 702 keyword ability) — the row exists purely as the CR 701 census entry and the name authority for the `adaptAbility` factory. No new Op (primitive reuse, ADR 0045 § primitive reuse): decomposes into the ALREADY-exercised `if` structural construct\'s comparison predicate (`{ counters: { of: $source, type: "+1/+1" } } lt 1` — a literal `0` is not a legal EffectValue per CR 107.1\'s positive-int literal rule, so "fewer than one" stands in for "zero"; issue #1015\'s counters value grammar) gating the ALREADY-exercised `counters` Op (`action: "add"`, issue #841) — one execution path, zero card-shaped logic. Per-Op test regime applies (`.claude/rules/gre-development.md`): a card whose activated ability is built with `adaptAbility` needs no hand-written interpreter/wire test.',
    },
    // 701.47 Amass
    {
        id: "amass",
        name: "Amass",
        kind: "keyword-action",
        cr: "701.47",
        status: "implemented",
        binding: "convex/cards/abilities/amass.ts amassOps",
        note: 'CR 701.47a — "To amass [subtype] N means \'If you don\'t control an Army creature, create a 0/0 black [subtype] Army creature token. Choose an Army creature you control. Put N +1/+1 counters on that creature. If it isn\'t a [subtype], it becomes a [subtype] in addition to its other types.\'" Like Adapt (CR 701.46) it is a keyword ACTION, never a bare `staticAbilities[]` grant string — it appears as the tail of another effect ("Then amass Orcs 1."), so the row is the CR 701 census entry and the name authority for the `amassOps` factory. NO new Op (primitive reuse, ADR 0045 § primitive reuse): all four steps of CR 701.47a decompose into ALREADY-exercised primitives — the `if` construct\'s comparison predicate over a `count` EffectValue (battlefield permanents filtered `{ type: "Creature", subtype: "Army" }` under `controller`) for "if you don\'t control an Army creature"; `createToken` with `makeArmyTokenSpec(subtype)` for the 0/0 black token; the `choice` Op (kind `choose-permanents`) piped into `forEach { set: "bound" }` — the Frantic Search shape (sets/ulg/blue.ts, issue #1284) — for "choose an Army creature you control", raised ONLY in the `else` arm where 2+ Armies exist, since `choose-permanents` has no single-candidate auto-resolve and a zero-branch prompt is a UX regression (the forced 0/1-Army path is the `then` arm, which is also the arm the bot script walker values); and `counters` (action add, "+1/+1") + `addSubtype` (CR 613.1d layer 4, cumulative across amass sources) on the `$each` loop variable. Shipped on Orcish Bowmasters (convex/cards/sets/ltr/black.ts). N accepts any `EffectValue`, so a dynamic "amass X" composes without engine work.',
    },
    // 701.48 Learn
    {
        id: "learn",
        name: "Learn",
        kind: "keyword-action",
        cr: "701.48",
        status: "implemented",
        binding: "convex/cards/abilities/learn.ts learnOps",
        note: 'CR 701.48a — "Learn" means "You may discard a card. If you do, draw a card. If you didn\'t discard a card, you may reveal a Lesson card you own from outside the game and put it into your hand." A keyword ACTION, never a `staticAbilities[]` grant string: printed as a spell\'s "Learn." line or as a triggered/activated ability\'s effect, so the row is the CR 701 census entry and the name authority for the `learnOps` factory, which the Oracle compiler\'s bare "learn" Verb Frame lowers to. NO new Op (primitive reuse, ADR 0045): `mayPay` with a one-card hand discard cost (the "you may discard a card. If you do" encoding), then `if` on its binding — `then` the `draw` Op, `else` the `bringFromOutsideGame` Op (CR 400.11b, the reveal of CR 701.20a included, optional by construction) filtered to `{ subtype: "Lesson" }` over the player\'s sideboard pool (CR 400.11a). An empty hand cannot pay, so the Lesson branch is the one offered. Every surface rides the shipped Ops: the may-pay prompt and the outside-the-game pick on the client, their Bot choice candidates, and their valuers.',
    },
    // 701.49 Venture into the Dungeon
    {
        id: "venture-into-the-dungeon",
        name: "Venture into the Dungeon",
        kind: "keyword-action",
        cr: "701.49",
        status: "out-of-scope",
        note: "needs a dungeon-card subsystem not modelled",
    },
    // 701.50 Connive (issue #780 — shipped by decomposition, issue #1343)
    {
        id: "connive",
        name: "Connive",
        kind: "keyword-action",
        cr: "701.50",
        status: "implemented",
        binding:
            "Effect Script composition, no dedicated Op (ADR 0045 § primitive reuse): `draw` + `choice` (kind choose-hand-card) + `discard` + `if` with the `picksMatchFilter` predicate (gre/effects/interpreter.ts) + `counters` add +1/+1. Shipped on Ledger Shredder (convex/cards/sets/snc/blue.cards.ts).",
        note: 'Connive N (CR 701.50d): draw N, then discard N; for each nonland card discarded this way, put a +1/+1 counter on the conniving creature. The nonland gate is the `picksMatchFilter` `if` predicate (issue #1343), which resolves the picked cards through the discarding player\'s graveyard (CR 701.9) and tests them against an EffectCardFilter — `{ excludeType: "Land" }` here. That gate is BOOLEAN, so it is correct only for connive 1: Connive N > 1 (one counter per nonland discard) replaces the `if` with a `counters` Op whose `count` is `{ count: { zone: "graveyard", controller, filter: { excludeType: "Land" }, picks: { ref } } }` — the `count` construct narrowed to the picks binding (issue #3807, the Seasoned Pyromancer shape in convex/cards/sets/mh1/red.cards.ts), with count: N on the draw/choice Ops.',
    },
    // 701.51 Open an Attraction
    {
        id: "open-an-attraction",
        name: "Open an Attraction",
        kind: "keyword-action",
        cr: "701.51",
        status: "out-of-scope",
        note: "Un-set Attraction-deck subsystem not modelled",
    },
    // 701.52 Roll to Visit Your Attractions
    {
        id: "roll-to-visit-your-attractions",
        name: "Roll to Visit Your Attractions",
        kind: "keyword-action",
        cr: "701.52",
        status: "out-of-scope",
        note: "Un-set Attraction-deck subsystem not modelled",
    },
    // 701.53 Incubate
    {
        id: "incubate",
        name: "Incubate",
        kind: "keyword-action",
        cr: "701.53",
        status: "implemented",
        binding:
            "createToken Op + makeIncubatorTokenSpec/incubateOp (cards/abilities/tokens/incubatorToken.ts)",
        note: 'Both engine gaps confirmed in #924 were CLOSED by #1210: (1) permanent-level transform/DFC machinery (CardDefinition.backFace / TokenSpec.backFace, the transformed/transformedFrom face flag, transformPermanent, the `transform` Effect Op — CR 712, ADR 0067); (2) TokenSpec/EffectTokenSpec.entersWith.counters for dynamic counters-at-creation (token-scoped activatedAbilities already shipped, issue #778/#1191). #924 wires the remaining composition: `incubateOp(N)` is `{ op: "createToken", token: makeIncubatorTokenSpec(N), controller }` — a front-face colorless Artifact "Incubator" token with N +1/+1 counters and "{2}: Transform this artifact.", whose backFace is a 0/0 colorless Phyrexian artifact creature token. N accepts any `EffectValue` (a literal or a dynamic `count` construct), unblocking Sunfall\'s "Incubate X, where X is the number of creatures exiled this way" (convex/cards/sets/mom/white.ts).',
    },
    // 701.54 The Ring Tempts You
    {
        id: "the-ring-tempts-you",
        name: "The Ring Tempts You",
        kind: "keyword-action",
        cr: "701.54",
        status: "implemented",
        binding:
            "`ringTempts` Op + gre/ring.ts (getTheRing / completeRingTemptation / ringBearerBlockRestrictions) + The Ring emblem (THE_RING_EMBLEM_ID, cards/emblems.ts)",
        note: "CR 701.54a/b: the Ring-bearer is the instance designation `ringBearerOf` (not copiable), moved by a new choice, ended by a control change (setControlRelocation) and by the zone ladder. CR 701.54c: The Ring emblem is got before the choice; its `temptations` count gates the four cumulative abilities — legendary (a supertype-set static) and the greater-power block restriction (collectBlockRestrictions) from the first, then the attack loot, the end-of-combat blocker sacrifice and the combat-damage drain. CR 701.54d: RING_TEMPTED fires on completion even with no creature to choose. CR 701.54e: `isYourRingBearer` requires the designating player's control. Shipped on Samwise the Stouthearted (ltr/white.cards.ts).",
    },
    // 701.55 Face a Villainous Choice
    {
        id: "face-a-villainous-choice",
        name: "Face a Villainous Choice",
        kind: "keyword-action",
        cr: "701.55",
        status: "out-of-scope",
        note: "needs a Villain-type card subsystem not modelled",
    },
    // 701.56 Time Travel
    {
        id: "time-travel",
        name: "Time Travel",
        kind: "keyword-action",
        cr: "701.56",
        status: "planned",
    },
    // 701.57 Discover
    {
        id: "discover",
        name: "Discover",
        kind: "keyword-action",
        cr: "701.57",
        status: "planned",
    },
    // 701.58 Cloak
    {
        id: "cloak",
        name: "Cloak",
        kind: "keyword-action",
        cr: "701.58",
        status: "implemented",
        binding:
            "EFFECT_OP_REGISTRY `cloak` Op + convex/gre/faceDown.ts (`cloak` FaceDownProducer, FACE_DOWN_WARD_CARD_ID) + convex/gre/morph.ts (getManaCostTurnUpCost / turnFaceUpCosts — the CR 701.58b turn-face-up special action)",
        note: 'CR 701.58 — a keyword ACTION written into an effect: this row is the census entry and the name authority. The `cloak` Effect Op (issue #11962) cloaks the top card of a player\'s library, one card per Op (CR 701.58e — several are cloaked one at a time, the Op repeated), binding the cloaked permanent for a follow-up Op; the "cloak the top card of your library" Verb Frame emits it, and the frame\'s permanent is the referent of a following "attach this Equipment to it" (Cryptic Coat). The engine half (issue #10530): the `cloak` FaceDownProducer whose body is the FACE_DOWN_WARD_CARD_ID sentinel — a 2/2 with "ward {2}", the keyword expanding at the getDefinition seam into the CR 702.21a trigger (CR 701.58a; a CR 707.2 copy presents the sentinel and keeps the ward); entry through `putFromLibraryOntoBattlefield`\'s `faceDown` option, which turns the card back up where it went when it does not enter (CR 701.58f); the turn-face-up special action for the real card\'s mana cost when it is a non-land creature card (CR 701.58b), the morph procedure beside it (CR 701.58c, the cheaper payable cost taken); a cloaked instant or sorcery revealed and left face down with no turned-face-up event (CR 701.58g); the projection, the client face and the scenario spec\'s `cloaked` knob. Not read by the grammar: a cloak from hand, from a look window or from a face-down exiled pile (Vannifar, Hide in Plain Sight, Become Anonymous) — other source zones, not this Op. CR 701.58d waits on disguise (CR 702.168, planned): no disguise card exists to cloak.',
    },
    // 701.59 Collect Evidence
    {
        id: "collect-evidence",
        name: "Collect Evidence",
        kind: "keyword-action",
        cr: "701.59",
        status: "implemented",
        binding: "convex/gre/collectEvidence.ts",
        note: 'Cost leg (engine/cost infra, NOT an Effect Script Op). Every surface reads gre/collectEvidence.ts and pays through a graveyard-exile picker\'s minTotalManaValue mode (CR 701.59a/b; the payer always picks). Shipped: the alternative cost (AlternativeCost.collectEvidence, issue #2074, Detective\'s Phoenix); the activation cost (cost.exileFromGraveyard.minTotalManaValue, issue #7723; picker selectActivationExileCost, Bot planExilePick); the CR 701.59c optional additional cost (kickers[] entry keyword: "collect-evidence", KickerCost.collectEvidence, issue #7723; the linked "if evidence was collected" reads { additionalCostPaid }). Not expressible yet, each refused by the grammar, never compiled free: the triggered may-pay ("you may collect evidence N"), Ward—Collect evidence N, a mandatory or X additional cost (Urgent Necropsy), a cost reduction read off the payment (Bite Down on Crime), the event trigger "Whenever you collect evidence". A second exile cost on the same cast (an escape cast of a collect-evidence spell) cannot share the cast\'s one picker slot, so that pairing is refused at announcement and never offered to the Bot.',
    },
    // 701.60 Suspect
    {
        id: "suspect",
        name: "Suspect",
        kind: "keyword-action",
        cr: "701.60",
        status: "planned",
    },
    // 701.61 Forage
    {
        id: "forage",
        name: "Forage",
        kind: "keyword-action",
        cr: "701.61",
        status: "implemented",
        binding:
            "EFFECT_OP_REGISTRY `forage` Op + convex/gre/forage.ts (the two halves) + FORAGED event (foragedTrigger)",
        note: 'CR 701.61a — "Exile three cards from your graveyard or sacrifice a Food." A keyword ACTION, so this row is the census entry and the name authority; the behaviour is the `forage` Op. The forager picks a half they can perform in full (CR 118.3), then the three graveyard cards or the Food; a player who can perform neither cannot forage. Having foraged, the Op queues FORAGED { playerId }, read by foragedTrigger ("Whenever you forage"). Shipped as an EFFECT ("you may forage. If you do / When you do, …", Bushy Bodyguard, Curious Forager, Treetop Sentries, Corpseberry Cultivator). Shipped as a COST too: of an activated or mana ability (`cost.forage`, "{T}, Forage: …") and as "forage or pay {B}" (an `additionalCosts.oneOf` leg). Not expressible yet, refused by the grammar, never compiled free: Kicker—Forage (Traverse Valley) and a graveyard cast permission paid by foraging (issue #14520).',
    },
    // 701.62 Manifest Dread
    {
        id: "manifest-dread",
        name: "Manifest Dread",
        kind: "keyword-action",
        cr: "701.62",
        status: "implemented",
        binding:
            "EFFECT_OP_REGISTRY `manifestDread` Op + convex/gre/faceDown.ts (`manifest` FaceDownProducer) + convex/gre/morph.ts (getManaCostTurnUpCost / turnFaceUpCosts / turnFaceUpPayment — the CR 701.40b turn-face-up special action) (issue #2072)",
        note: 'CR 701.62a — "Look at the top two cards of your library. Manifest one of them, then put the cards you looked at that were not manifested this way into your graveyard." A keyword ACTION written into an effect, so this row is the census entry and the name authority; the behaviour is the `manifestDread` Op. The manifested card is put onto the battlefield face down (CR 701.40a / 708.3 — turned face down BEFORE it enters) through `putFromLibraryOntoBattlefield`\'s `faceDown: "manifest"` option, the canonical entry chokepoint, so ETB watchers and entry replacements see the 2/2. Its controller may turn it face up any time they have priority by paying the real card\'s mana cost when it is a creature card (CR 701.40b) — the SAME `turn-face-up` special action, Move kind and `turnPermanentFaceUp` mutation the engine already ships, generalized only at the cost (`turnFaceUpCosts`); CR 701.40c (a manifested card with a second turn-up procedure offers both) takes the cheaper payable one. Plain CR 701.40 manifest ("manifest the top card of your library") is NOT shipped — its row stays `planned`. CR 701.62b ("whenever a player manifests dread" triggers) has no shipped consumer and no event. Shipped by Abhorrent Oculus (dsk/blue.cards.ts).',
    },
    // 701.63 Endure
    {
        id: "endure",
        name: "Endure",
        kind: "keyword-action",
        cr: "701.63",
        status: "planned",
    },
    // 701.64 Harness
    {
        id: "harness",
        name: "Harness",
        kind: "keyword-action",
        cr: "701.64",
        status: "planned",
    },
    // 701.68 Blight
    {
        id: "blight",
        name: "Blight",
        kind: "keyword-action",
        cr: "701.68",
        status: "implemented",
        binding:
            'kickers[] entry keyword "blight" with a BlightCostLeg (cards/types.ts), paid by the cast\'s permanent-cost selection (gre/sacrificeChoice.ts action "blight" → addCounterToCard); ADDITIONAL_COST_KEYWORDS row "blight" (gre/kicker.ts)',
        note: 'Two readings. As an instruction ("you may blight 2. If you do, …") it is no Op of its own: the grammar reads CR 701.68a word for word, a choose-permanents pick and the `counters` Op. As a cost it is a leg (engine/cost infra). CR 701.68a — "put N -1/-1 counters on a creature you control": the payer picks the creature through the cast\'s explicit permanent-cost selection, which keeps it on the battlefield and puts the counters on through the one counter mutator (replacements, COUNTER_ADDED). CR 701.68b — no creature, no choice: the selection\'s own affordability. Shipped: the CR 118.8b optional additional cost ("As an additional cost to cast this spell, you may blight N", issue #14307), read back by "if this spell\'s additional cost was paid" ({ additionalCostPaid: "blight" }); never kicked (CR 702.33d). Not expressible yet, each refused by the grammar, never compiled free: blight as an activation cost ("{T}, Blight 1:"), the same instruction to other players ("each opponent blights 1"), a mandatory or "or pay" additional cost, Blight X, Ward—Blight, CR 701.68c\'s "the blighted creature" and CR 701.68d\'s "whenever a player blights" triggers.',
    },
    // 701.69 Heal
    {
        id: "heal",
        name: "Heal",
        kind: "keyword-action",
        cr: "701.69",
        status: "implemented",
        binding:
            "state.ts healPermanent, reached by a replacement body through ReplacementApplyContext.heal (gre/replacements.ts buildApplyCtx)",
        note: 'CR 701.69a — "To heal damage already dealt to a permanent, remove that marked damage from that permanent. If an effect states that damage already dealt to a permanent \u201cis healed,\u201d that permanent\u2019s controller removes all marked damage from that permanent." The section\'s one subrule. `healPermanent` removes all marked damage and returns the amount; the permanent was still dealt that damage, so a deathtouch mark (CR 704.5h) stays. Regeneration (CR 701.19a) removes marked damage through the same primitive. Every printed heal is a replacement clause ("is healed", Wolverine, Fierce Fighter), so the mechanic reaches cards through the replacement-body mutator, and no Effect Script Op exists: no card heals as a spell or ability effect. Issue #14855.',
    },
    // 701.71 Empower Jace
    {
        id: "empower-jace",
        name: "Empower Jace",
        kind: "keyword-action",
        cr: "701.71",
        status: "implemented",
        binding: "convex/cards/abilities/empowerJace.ts empowerJaceOps",
        note: 'CR 701.71a — "To empower Jace N means \'If you don\'t control a Jace planeswalker token, create a blue Jace planeswalker token with 0 loyalty, "[−1]: Surveil 1," and "[−3]: Draw a card." Choose a Jace planeswalker token you control. Put N loyalty counters on it.\'" Issue #7198. A keyword ACTION printed alone or as the tail of another effect ("Counter target spell. Empower Jace 1."), emitted by the `empower-jace` effect sentence of the Oracle grammar. NO new Op (primitive reuse, ADR 0045): it is the `amass` row\'s composition (CR 701.47a) with a planeswalker token and loyalty counters — an `if` over a `count` of Jace planeswalker TOKENS you control (`isToken`, a Jace card does not count) creating `JACE_PLANESWALKER_TOKEN`, then `forEach` over the forced 0/1-token case or a `choose-permanents` `choice` for 2+, and `counters` (add, "loyalty") on `$each`. The token\'s two loyalty abilities ride `EffectTokenSpec.activatedAbilities` with a `cost.loyalty` leg (admitted by `isTokenAbilityCost` for this row), activated through the one CR 606 authority `gre/loyalty.ts`. N accepts any `EffectValue`.',
    },
];

/** CR 702 — Keyword Abilities (187 rows, 702.2 through 702.188; 702.1 is the
 *  section's intro paragraph and carries no keyword) plus one obsolete
 *  keyword (`unblockable`) removed from the current CR but still live in
 *  this engine's card texts (see note on that row). */
const KEYWORD_ABILITIES: MechanicRow[] = [
    // 702.2 Deathtouch
    {
        id: "deathtouch",
        name: "Deathtouch",
        kind: "keyword-ability",
        cr: "702.2",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "deathtouch",
        note: "markDeathtouchDamage at every damage sink + checkDeathtouchDestroySBA (sba.ts)",
    },
    // 702.3 Defender
    {
        id: "defender",
        name: "Defender",
        kind: "keyword-ability",
        cr: "702.3",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "defender",
        note: "combatRegistry.ts AttackRestrictionRule",
    },
    // 702.4 Double Strike
    {
        id: "double-strike",
        name: "Double Strike",
        kind: "keyword-ability",
        cr: "702.4",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "double strike",
        note: "phases.ts combat-damage-step ordering",
    },
    // 702.5 Enchant
    {
        id: "enchant",
        name: "Enchant",
        kind: "keyword-ability",
        cr: "702.5",
        status: "implemented",
        enforcement: requiresFields("targetRequirement"),
        binding:
            "TargetRequirement + attach/finalizeSpellResolution legality checks",
    },
    // 702.6 Equip
    {
        id: "equip",
        name: "Equip",
        kind: "keyword-ability",
        cr: "702.6",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        binding: "Equipment activatedAbilities cost pattern + attach system",
    },
    // 702.7 First Strike
    {
        id: "first-strike",
        name: "First Strike",
        kind: "keyword-ability",
        cr: "702.7",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "first strike",
        note: "phases.ts combat-damage-step ordering",
    },
    // 702.8 Flash
    {
        id: "flash",
        name: "Flash",
        kind: "keyword-ability",
        cr: "702.8",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "flash",
        note: "constants.ts canCastAtInstantSpeed",
    },
    // 702.9 Flying
    {
        id: "flying",
        name: "Flying",
        kind: "keyword-ability",
        cr: "702.9",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "flying",
        note: "combatRegistry.ts EvasionRule",
    },
    // 702.10 Haste
    {
        id: "haste",
        name: "Haste",
        kind: "keyword-ability",
        cr: "702.10",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "haste",
        note: 'HONOURED (issue #730): `validateAttackerEligibility` (combat.ts) bypasses the `isSummoningSick` attack restriction when `staticAbilities` includes "haste" — both natively-declared haste and haste granted for a duration (`grantAbility` appends to `staticAbilities`; Ray of Command / Magus of the Unseen grant it to a freshly-stolen permanent). `haste` is also an AI-eval heuristic weight (evaluate.ts). Not yet wired for the "can activate {T} abilities the turn it enters" clause of CR 702.10c — attack-eligibility only.',
    },
    // 702.11 Hexproof
    {
        id: "hexproof",
        name: "Hexproof",
        kind: "keyword-ability",
        cr: "702.11",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "hexproof",
        note: "HONOURED (issue #958): CR 702.11b — permanentGuard.ts bridges the `hexproof` staticAbilities string to the shroud `cantBeTargeted` targeting-legality path, narrowed to opponent-controlled sources (the source's controllerId ≠ the permanent's controllerId). Gated in rules.ts getLegalTargets and game.ts selectTarget (server-authoritative) and mirrored client-side in src/lib/targeting.ts so an opponent's targeted spell greys the permanent while the controller's own can still target it. Reads the instance's effective (materialized) staticAbilities, so a dynamically-granted hexproof is honoured like a printed one.",
    },
    // 702.11d Hexproof from [quality]
    {
        id: "hexproof-from",
        name: "Hexproof from",
        kind: "keyword-ability",
        cr: "702.11d",
        status: "implemented",
        enforcement: READS_STRING,
        binding:
            "gre/hexproofQuality.ts (parseHexproofQuality) + gre/permanentGuard.ts isGuardedAgainst",
        bindingPattern:
            /^hexproof from (white|blue|black|red|green|monocolored|multicolored)$/,
        note: 'HONOURED (issue #2604): CR 702.11d — "hexproof from [quality]" bars [quality] spells an opponent controls and abilities an opponent controls from [quality] sources. Declared as the `staticAbilities` string "hexproof from <quality>"; the ONE fail-closed parser `parseHexproofQuality` (gre/hexproofQuality.ts) names three quality families — a colour (CR 105.1), monocolored (exactly one colour, CR 105.2a) and multicolored (two or more, CR 105.2b); colourless matches none (CR 105.2c). Enforced inside the SAME controller-relative `cantBeTargeted` branch of `permanentGuard.ts::isGuardedAgainst` as plain hexproof, so rules.ts getLegalTargets (offered), game.ts selectTarget (accepted), state.ts isTargetStillLegal (resolution, CR 608.2b) and the client click gate src/lib/targeting.ts agree by construction; the quality is read off `GuardActionSource.colors` — the spell\'s colours, or the ability\'s SOURCE\'s. Read through colour-word text changes (CR 612.1). CR 702.11e — it IS a hexproof ability: `keywordDenotes` makes every removal naming hexproof (layer-6 `keyword-remove`, the `loseAbility` Op) remove it, and every search for hexproof (`requireAbility`/`excludeAbility`/`hasAbility` filters, `SpellContext.hasStaticAbility`) find it. No engine effect lets a player target "as though it didn\'t have hexproof" yet, so the third clause of 702.11e has no consumer. Card-type qualities ("hexproof from artifacts"), "from each color" (CR 702.11g) and ability-kind qualities are NOT parsed: they fail closed.',
    },
    // 702.12 Indestructible
    {
        id: "indestructible",
        name: "Indestructible",
        kind: "keyword-ability",
        cr: "702.12",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "indestructible",
        note: "state.ts destroyWithReplacements + SBA 704.5g skip; always granted dynamically via a keyword-grant staticEffect, never declared literally",
    },
    // 702.13 Intimidate
    {
        id: "intimidate",
        name: "Intimidate",
        kind: "keyword-ability",
        cr: "702.13",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "intimidate",
        note: "combatRegistry.ts EvasionRule — blocked only by artifact creatures and/or creatures sharing a colour with it, both colours read at layer 5",
    },
    // 702.14 Landwalk
    {
        id: "landwalk",
        name: "Landwalk",
        kind: "keyword-ability",
        cr: "702.14",
        status: "implemented",
        enforcement: READS_STRING,
        binding:
            "convex/gre/combatRegistry.ts (EvasionRule per landwalk variant)",
        bindingPattern:
            /^(snow )?(plains|island|swamp|mountain|forest|desert)walk$|^legendary landwalk$/,
        note: "constants.ts LANDWALK_KEYWORDS / LANDWALK_SUPERTYPE_KEYWORDS / LANDWALK_SNOW_SUBTYPE_KEYWORDS + combatRegistry.ts EvasionRule per variant, negation via landwalkNegation.ts",
    },
    // 702.15 Lifelink
    {
        id: "lifelink",
        name: "Lifelink",
        kind: "keyword-ability",
        cr: "702.15",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "lifelink",
        note: "CR 702.15b — damage dealt by a lifelink source gains its controller that much life, simultaneously with the damage (CR 119.3). Wired at every damage sink via applyLifelinkLifeGain (state.ts): combat (phases.ts applyOneCombatDamage — player + permanent), permanent-source non-combat (dealDamageFromPermanentToPlayer, markDamageFromPermanentSource), and stack-item damage (SpellContext.dealDamage). Reads the source's effective (layer-6-materialized) staticAbilities. Life gain flows through gainLifeEmitting, emitting LIFE_GAINED.",
    },
    // 702.16 Protection
    {
        id: "protection",
        name: "Protection",
        kind: "keyword-ability",
        cr: "702.16",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "convex/gre/protection.ts",
        bindingPattern: /^protection from /,
        note: 'dedicated convex/gre/protection.ts module, covering EVERY CR 702.16 clause — can\'t be Targeted (702.16b), Enchanted (702.16c), Equipped (702.16d), Damaged (702.16e), Blocked (702.16f). SIX quality families are parsed by the one total, fail-closed `parseProtectionQuality`: the COLOUR/colourless form "protection from <colour>" (CR 702.16a, read through CR 612.6 colour-word text changes — Sleight of Mind); the PLAYER form "protection from each of your opponents" (CR 702.16k, issue #1748 — Figure of Fable), whose quality is re-derived live from the protected permanent\'s OWN controller so a control-change effect moves it with the permanent; and the CHARACTERISTIC form naming card types, supertypes and/or CR 205.3m creature SUBTYPES, "protection from legendary creatures" (CR 702.16a, issue #1120 — Tsabo Tavoc) and "protection from Kavu" (issue #2765 — Shoreline Raider; subtype words are closed against the vendored `CREATURE_SUBTYPES` table so a typo parses to null, and plurals resolve to the singular), matched against the source object\'s LIVE types/supertypes per 702.16a\'s CR 109.2 exception; and the SPELL-RESTRICTED ANY-COLOUR form "protection from spells that are one or more colors" (CR 702.16a, issue #2296 — Emrakul, the Aeons Torn), the only family whose quality is a CONJUNCTION of two dimensions: the source must BE a spell (CR 112.1/113.3 — never a permanent, a blocker, or an ability of a coloured permanent) AND have at least one colour (CR 105.2), which is why `ProtectionSourceView.isSpell` is a REQUIRED boolean every consult site must state. Every family flows through the SAME `isProtectedFrom(target, ProtectionSourceView)` predicate, which every consumer reads: `getLegalTargets` (offered set) and the `selectTarget` mutation (accepted set) so they can never diverge, plus the client click gate `src/lib/targeting.ts`; `dealDamage`/`markDamageFromPermanentSource`/`applyAllCombatDamage` (702.16e); `validateBlockerEligibility` (702.16f); the aura attach + `checkAuraAttachmentSBA` fall-off pass (702.16c/704.5m); and `checkAttachmentSBA` (702.16d/704.5n). A protection string the parser cannot name returns null and fails a catalogue-wide CI guard (`gre/__tests__/protectionQuality.test.ts`) rather than shipping inert — a non-creature subtype or an unknown word is the unnameable shape. The FIFTH family is EVERYTHING, "protection from everything" (CR 702.16j, issue #2386 — Hexdrinker\'s LEVEL 8+ band): the only family that reads NO field of the source at all — protection from each object regardless of its characteristic values, and with no same-controller exception, so the protected permanent\'s own controller cannot target, enchant, equip, damage or block it either. Distinct from `setProtectionFromEverything`, the separate PLAYER-scoped protection The One Ring grants — CR 702.16j names both scopes ("A permanent or player with protection from everything"), and a player carries no staticAbilities[] to parse, so the two authorities stay separate. The SIXTH family is the COLOUR COUNT, "protection from multicolored" (two or more colours, CR 105.2b — Stonecoil Serpent) and "protection from monocolored" (exactly one, CR 105.2a — Guardian of the Guildpact), read off the size of the source\'s live colour set by the same predicate, so a colourless source passes both.',
    },
    // 702.17 Reach
    {
        id: "reach",
        name: "Reach",
        kind: "keyword-ability",
        cr: "702.17",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "reach",
        note: "combatRegistry.ts EvasionRule — can block flying",
    },
    // 702.18 Shroud
    {
        id: "shroud",
        name: "Shroud",
        kind: "keyword-ability",
        cr: "702.18",
        status: "implemented",
        enforcement: READS_STRING,
        binding:
            "permanent-guard staticEffect OR bare `staticAbilities` keyword string (gre/permanentGuard.ts isGuardedAgainst)",
        note: 'HONOURED (issue #959, gap closed): CR 702.18 — every printed-shroud card (Blastoderm nem/green.ts, Blurred Mongoose inv/green.ts, Spectral Cloak leg/blue.ts) pairs the `staticAbilities: ["shroud"]` reminder string with a `permanent-guard` staticEffect (`cantBeTargeted: true`), evaluated live by `isGuardedAgainst` and consumed by `rules.ts::getLegalTargets` + `game.ts::selectTarget` (server-authoritative) — the same "can\'t be the target of spells or abilities" path hexproof\'s controller-relative guard reuses, but unfiltered (blocks the permanent\'s own controller too, unlike hexproof). `isGuardedAgainst` ALSO bridges the bare `staticAbilities: ["shroud"]` keyword string directly (the `hasShroud` helper, mirroring the existing `hasHexproof` bridge for CR 702.11b), so a card that grants shroud DYNAMICALLY via `SpellContext.grantStaticAbility(target, "shroud", …)` — Homarid Warrior / Svyelunite Priest (fem/blue.ts), Sylvan Safekeeper (jud/green.ts), Blurred Mongoose\'s own activated ability (inv/green.ts), Skyshroud Blessing (pls/green.ts), the usg/green.ts grant — is now honoured live, unfiltered, the moment the string lands on `staticAbilities`, with no per-card `permanent-guard` staticEffect required. Previously (pre-fix) these appended only the bare keyword STRING with no paired guard and stayed inert; that gap is closed at the engine level in `permanentGuard.ts`, not per-card.',
    },
    // 702.19 Trample
    {
        id: "trample",
        name: "Trample",
        kind: "keyword-ability",
        cr: "702.19",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "trample",
        note: "phases.ts/state.ts excess-combat-damage carryover",
    },
    // 702.20 Vigilance
    {
        id: "vigilance",
        name: "Vigilance",
        kind: "keyword-ability",
        cr: "702.20",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "vigilance",
        note: "phases.ts/moves.ts untap-step no-op-on-attack override",
    },
    // 702.21 Ward
    {
        id: "ward",
        name: "Ward",
        kind: "keyword-ability",
        cr: "702.21",
        status: "implemented",
        enforcement: expandedBy("expandWard", "triggeredAbilities"),
        bindingPattern:
            /^ward(?: \{[1-9]\d*\}|—pay [1-9]\d* life|—discard a card|—sacrifice a food|—sacrifice three nonland permanents)$/,
        binding:
            "convex/cards/abilities/ward.ts wardAbility(cost, costLabel) factory, expandWard at the getDefinition seam",
        note: 'The "ward <cost>" string ("ward {2}", "ward—pay 2 life", "ward—discard a card", "ward—sacrifice a food", "ward—sacrifice three nonland permanents") expands at the getDefinition seam (expandWard, ADR 0054) into wardAbility({cost, costLabel}), the enforcing CR 702.21a triggered ability: a BECAME_TARGET trigger pinned to this permanent and to an opponent\'s spell or ability, targeting that object (`spellTargetsSelfSource`, `spellStackKind: "any"`), then mayPay + if(!paid) counter. A static keyword-grant of the string gets its triggered-grant from the same expander; a ward granted by a resolving effect lists wardTriggerDescriptor in triggerGrantDescriptors.',
    },
    // 702.22 Banding
    {
        id: "banding",
        name: "Banding",
        kind: "keyword-ability",
        cr: "702.22",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "banding",
        bindingPattern: /^bands with other:/,
        note: 'convex/gre/banding.ts — plain banding (702.22e) and the parametrized "bands with other [quality]" variant (702.22j, BANDS_WITH_OTHER_PREFIX)',
    },
    // 702.23 Rampage
    {
        id: "rampage",
        name: "Rampage",
        kind: "keyword-ability",
        cr: "702.23",
        status: "implemented",
        enforcement: requiresFields("triggeredAbilities"),
        bindingPattern: /^rampage \d+$/,
        note: 'convex/cards/abilities/triggers/rampageTrigger.ts — "rampage N" static string is board-visible reminder data, rampageTriggerDescriptor(N) is the enforcing trigger',
    },
    // 702.24 Cumulative Upkeep
    {
        id: "cumulative-upkeep",
        name: "Cumulative Upkeep",
        kind: "keyword-ability",
        cr: "702.24",
        status: "implemented",
        enforcement: requiresFields("cumulativeUpkeep"),
        binding: "cumulative-upkeep",
        note: "convex/cards/abilities/cumulativeUpkeep.ts (ADR 0042), used across ice/*.ts. ADR 0079 (issue #1933): the cost legs come from the shared `CostLegs` type in `convex/cards/types.ts` — one authority for both `AlternativeCost` (CR 118.9) and `MayPayCost` (CR 117.3a / 118.4). Legs are NESTED: `permanent: { action (return|sacrifice), filter, count }` (was the sibling `action`/`count`/`filter` trio on an alt cost, and `sacrifice: { filter, count }` on a may-pay), `hand: { action (exile|discard), requirements }` (was `handCost` / the filterless `discard`), `life` (was `payLife`), plus `mana` and `energy`. A non-mana cumulative-upkeep cost therefore declares `permanent` with a sacrifice action; the CR 702.24a \u00d7N repetition scales every leg (Polar Kraken, ice/blue.ts).",
    },
    // 702.25 Flanking
    {
        id: "flanking",
        name: "Flanking",
        kind: "keyword-ability",
        cr: "702.25",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "flanking",
        note: "Issue #3994. convex/cards/abilities/flanking.ts: a triggered keyword derived from the live layer-6 `staticAbilities` multiset by `effectiveTriggeredAbilities` (gre/copy.ts), never expanded at `getDefinition`: Agility, Sidewinder Sliver and Jabari's Banner grant it at runtime, and each occurrence is one CR 702.25b instance. Fires per BLOCKERS_CONFIRMED pair; the body is the shipped `pump` Op on `$event.blockerId`.",
    },
    // 702.26 Phasing
    {
        id: "phasing",
        name: "Phasing",
        kind: "keyword-ability",
        cr: "702.26",
        status: "implemented",
        enforcement: READS_STRING,
        binding:
            "convex/gre/phasing.ts phasingTurnBasedAction + convex/gre/state.ts (phaseOutPermanent, phaseInBundle)",
        note: "CR 702.26a / 502.1 — the turn-based action of the untap step (`untapStep`, first entry only, never on a skipped step, CR 702.26m): the permanents with phasing read before anything phases in, so the toggle is simultaneous. A phased-out permanent lives in a `PhasedOutBundle`, off every battlefield array, which is what \"treated as though it does not exist\" (CR 702.26b) costs every reader; the rules that do reach it are named: the cleanup damage wipe (CR 514.2) and duration ticks (CR 702.26f). Host and attachments phase as one bundle, recursively (CR 702.26g); an attachment that would phase out both ways goes with the host (CR 702.26h); a directly-phased attachment keeps `attachedTo` and the attachment SBAs settle a host that is gone (CR 702.26i). The source's static effects stop applying as it phases out (CR 702.26b). Granted phasing (Teferi's Curse) reads the same `staticAbilities`, so it follows layer 6. Out of scope, because this engine plays two-player games only: CR 702.26k and 702.26n (a player leaving ends the game).",
    },
    // 702.27 Buyback
    {
        id: "buyback",
        name: "Buyback",
        kind: "keyword-ability",
        cr: "702.27",
        status: "implemented",
        enforcement: requiresFields("buyback"),
        binding:
            "convex/game.ts (announceCast / finalizeTargetSelection — resolveBuybackChoice, foldBuybackCost) + convex/gre/state.ts (finalizeSpellResolution)",
        note: "Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op) — mirrors the Kicker plumbing (issue #692), scaled down since CR 702.27 has no Multikicker-style repeatable variant. `CardDefinition.buyback` (a plain ManaCost — the optional additional cost). `announceCast` accepts a `buyback` boolean, folds `buyback` into the pending mana cost via `foldBuybackCost` (mirrors `foldKickerCost`), threads it through `pendingTarget`/`pendingCast` as `buybackPaid`, and snapshots it on the StackItem. `finalizeSpellResolution` (`convex/gre/state.ts`) reads `item.buybackPaid` and routes the card to its owner's HAND instead of the graveyard as it resolves (CR 702.27a) — checked after a spell's own exile-self/shuffle-self-into-library resolution redirects, which take precedence. Used by Corpse Dance (`convex/cards/sets/tmp/black.ts`), the first — and so far only — SHIPPED buyback card: its reanimation clause (\"the TOP creature card of your graveyard\") was blocked on the deterministic top-of-graveyard selector, closed by issue #1967 (`EffectZonePositionSelector`, `moveZone`'s fifth shape), which unblocked the card and with it this keyword's first real consumer.",
    },
    // 702.28 Shadow
    {
        id: "shadow",
        name: "Shadow",
        kind: "keyword-ability",
        cr: "702.28",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "shadow",
        note: "combatRegistry.ts EvasionRule (attacker-has-shadow half, attacker-keyed like Fear/Flying) + combat.ts validateBlockerEligibility Pass 0d (the reverse half — a shadow BLOCKER can't block a non-shadow attacker — not expressible by the attacker-keyed EvasionRule shape). Issue #1156, Dauthi Voidwalker — first shadow creature shipped.",
    },
    // 702.29 Cycling
    {
        id: "cycling",
        name: "Cycling",
        kind: "keyword-ability",
        cr: "702.29",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        binding: "cycling",
        note: 'Cost-system / keyword-cast capability (engine/cost infra, NOT an Effect Script Op): an activated ability usable only from the hand at instant speed (CR 702.29a-b). Modeled as a normal `useStack: true` activated ability declared via the `cyclingAbility(cost)` factory (convex/cards/abilities/cycling.ts): `activateFromHand: true` (new ActivatedAbility flag, twin of activateFromGraveyard) + `cost: { mana, discardThis: true, cyclingCost: true }` + `effects: [{ op: "draw", amount: 1 }]`. activateAbility locates the source in hand, gates on activateFromHand + ownership; the discard-this cost routes through discardToGraveyard (emitting CARD_DISCARDED, CR 701.9) so "whenever you discard" triggers fire (Marauding Mako). CR 702.29c/d (issue #2442): `cost.cyclingCost` — declared once on the shared `cyclingActivationShell`, so typecycling carries it too (702.29f) — rides to the choke point and marks the ONE CARD_DISCARDED event `cause: "cycling"`; a second event would make a "cycles or discards" ability fire twice, which 702.29d forbids. "When you cycle this card" is the `cycledTrigger(...)` template (same file), collected by collectTriggers from whatever zone the cycled card wound up in. Used by the IKO/SNC Triomes, Miscalculation, Unearth, Marauding Mako.',
    },
    // 702.29e/f Typecycling ([Type]cycling) — a VARIANT of Cycling above,
    // not a sibling: CR 702.29f, "typecycling abilities are cycling
    // abilities". It gets its own row because the registry is the NAME
    // authority and "Mountaincycling" is a name a card can print; the
    // implementation deliberately shares Cycling's activation shell.
    {
        id: "typecycling",
        name: "Typecycling",
        kind: "keyword-ability",
        cr: "702.29",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        binding:
            "convex/cards/abilities/cycling.ts typecyclingAbility (shares cyclingActivationShell with cyclingAbility)",
        // Parametrized keyword: the printed name carries the searched-for
        // type as a prefix ("mountaincycling", "islandcycling", …). Does NOT
        // match bare "cycling" — that is the Cycling row's own `binding`.
        bindingPattern: /^[a-z]+cycling$/i,
        note: 'CR 702.29e — "[Type]cycling [cost]" means "[Cost], Discard this card: Search your library for a [type] card, reveal it, and put it into your hand. Then shuffle your library." Issue #1839. Built as the SAME activation shell as plain Cycling (`cyclingActivationShell`: `cost: { mana, discardThis: true, cyclingCost: true }` + `activateFromHand: true` + `useStack: true` + the shared `"cycling"` ability id), with a different Effect Script body: the canonical tutor-to-hand composition `choice`/search-library (`filter` from the type parameter, `count: { min: 0, max: 1 }` — CR 701.23b may-fail-to-find) → `reveal` → `moveZone` library→hand → `libraryLook` shuffle. Sharing the shell is what makes CR 702.29f true structurally: the discard-this cost still routes through `discardToGraveyard` (CARD_DISCARDED, CR 701.9) so "whenever you cycle or discard" triggers fire, and the ability id is literally `"cycling"`, so anything that comes to look for a cycling ability finds a typecycling one. SCOPE: the type parameter is one subtype ("Mountaincycling", "Wizardcycling" — LTR\'s Eagles of the North, Lórien Revealed, Troll of Khazad-dûm, Oliphaunt, Generous Ent), one card type, or the basic land pair ("basic landcycling", CR 702.29e) — a `KeywordTypeParameter` whose every property is ANDed into the search filter and named in the reminder text; the Oracle compiler reads it with the same shared reader as Affinity\'s. A two-card-type parameter ("artifact landcycling") is not built: the search filter ORs an array of types. Cards do not declare a typecycling string in `staticAbilities` (neither does plain Cycling — the ability is the enforcement); the `bindingPattern` keeps the name resolvable if one ever does.',
    },
    // 702.30 Echo
    {
        id: "echo",
        name: "Echo",
        kind: "keyword-ability",
        cr: "702.30",
        status: "implemented",
        enforcement: requiresFields("echo"),
        binding: "echo",
        note: "convex/cards/abilities/echo.ts (CR 702.30) + `echoPending` instance flag (state.ts); ADR 0155 — a card declares the `echo: <cost>` FIELD (no `staticAbilities` string): `expandEchoCumulativeUpkeep` builds the trigger at the getDefinition seam and `armEchoOnArrival` arms the flag on every battlefield entry and control change. Used in usg/red.ts (Goblin Patrol). ADR 0079 (issue #1933): the cost legs come from the shared `CostLegs` type in `convex/cards/types.ts` — one authority for both `AlternativeCost` (CR 118.9) and `MayPayCost` (CR 117.3a / 118.4). Legs are NESTED: `permanent: { action: 'return' | 'sacrifice', filter, count }` (was the sibling `action`/`count`/`filter` trio on an alt cost, and `sacrifice: { filter, count }` on a may-pay), `hand: { action: 'exile' | 'discard', requirements }` (was `handCost` / the filterless `discard`), `life` (was `payLife`), plus `mana` and `energy`.",
    },
    // 702.31 Horsemanship
    {
        id: "horsemanship",
        name: "Horsemanship",
        kind: "keyword-ability",
        cr: "702.31",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "horsemanship",
        note: "combatRegistry.ts EvasionRule — attacker-keyed only: CR 702.31b lets a horsemanship creature block anything, so unlike Shadow it owes no blocker-keyed check in validateBlockerEligibility. The client's block affordance reads the same rule through card-utils.ts (isHorsemanshipBarred).",
    },
    // 702.32 Fading
    {
        id: "fading",
        name: "Fading",
        kind: "keyword-ability",
        cr: "702.32",
        status: "implemented",
        enforcement: expandedBy(
            "expandFadingVanishing",
            "entersWith",
            "triggeredAbilities"
        ),
        bindingPattern: /^fading \d+$/,
        note: 'convex/cards/abilities/fadingVanishing.ts — "fading N" static string expanded at the getDefinition seam (ADR 0054) into entersWith N fade counters + an upkeep remove-or-sacrifice trigger',
    },
    // 702.33 Kicker
    {
        id: "kicker",
        name: "Kicker",
        kind: "keyword-ability",
        cr: "702.33",
        status: "implemented",
        enforcement: requiresFields("kickers"),
        binding: "kicker",
        note: 'Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op). PLURAL and leg-based since ADR 0079 / issue #1937: CardDefinition.kickers is an ARRAY of KickerCost, each `CostLegs & { id, description, multi? }` — so a Kicker cost is an additional cost of ANY kind (CR 702.33a: mana / sacrifice-or-return a matching permanent / pay life / discard-or-exile from hand), and "Kicker {A} and/or {B}" is two INDEPENDENTLY payable Kickers on one spell. CardDefinition.kickedTargetRequirement still replaces targetRequirement when the spell was kicked at all. announceCast accepts a per-kicker `kickerPayments` record, validates it via resolveKickerPayments and gates the non-mana legs via canPayKickerLegs (convex/gre/kicker.ts), folds each paid Kicker\'s mana leg into the pending cost (foldKickerCosts), its life leg into pendingCast.payLife, and its permanent / hand legs into the cast\'s SINGLE sacrificeSelection / alternativeCostHandChoice pickers — permanent picks marked `explicit` so they are NEVER auto-picked (a forced pick is still information the caster must see). The record threads through pendingTarget/pendingCast and is snapshotted on the StackItem as kickerPayments; the TOTAL is always DERIVED (totalKickerCount), never stored beside it. SpellContext.getKickerCount() reads the derived total (DSL: { kickerCount: true }, `> 0` = was kicked) and getKickerPaidCount(id) reads one entry (DSL: { additionalCostPaid: "<id>" }, the per-Kicker intervening-if). Paying a Kicker also EMITS a `SPELL_KICKED` GameEvent (CR 702.33d, issue #1097) from the single cast choke point `emitSpellCastEvent` via buildSpellKickedEvents — one event PER KICK (a Multikicker paid N times is N kicks, CR 702.33d), never emitted for a spell COPY (CR 707.10 — a copy carries kickerPayments but is not cast). Backs "whenever a player kicks a spell" (Saproling Infestation). projectPublicState carries the card\'s kickers to the client; the cast-cost dialog renders one control per Kicker with its `description` legible before commit, offering only the ones affordableKickersForCard says are payable. Used by Overload, Bloodchief\'s Thirst, Burst Lightning, Tear Asunder, Consult the Star Charts. ADR 0085 / issue #2078: a kickers[] entry now carries a `keyword` discriminator (AdditionalCostKeyword, default "kicker") because several keywords share this cost half word for word (CR 702.175a Offspring), and the payment record is PARTITIONED BY KEYWORD at the write onto the StackItem — kickerPayments receives only the entries whose ADDITIONAL_COST_KEYWORDS row says countsAsKicked (CR 702.33d), the rest go to the sibling unkickedCostPayments. That is why none of the kicked-ness readers needs the card definition, including the client-side spellWasKicked filter, which only ever sees a slim stack item. A per-id question ({ additionalCostPaid: "<id>" }) reads ACROSS both records (additionalCostPaidCount).',
    },
    // 702.33e Multikicker
    {
        id: "multikicker",
        name: "Multikicker",
        kind: "keyword-ability",
        cr: "702.33e",
        status: "implemented",
        enforcement: requiresFields("kickers"),
        binding:
            "convex/gre/kicker.ts (KickerCost.multi / kickerPayments — shared Kicker cost-system path)",
        note: "The Kicker variant that may be paid any number of times as the spell is cast. Since ADR 0079 it is a property of ONE Kicker (KickerCost.multi), not of the card, so a two-Kicker card can have one repeatable and one single Kicker. Shares the whole Kicker cost-system path; that Kicker's entry in StackItem.kickerPayments records how many times it was paid, and the DERIVED total (totalKickerCount) drives 'a charge counter for each time it was kicked' via entersWith.counters count 'kicker'. Used by Everflowing Chalice.",
    },
    // 702.34 Flashback
    {
        id: "flashback",
        name: "Flashback",
        kind: "keyword-ability",
        cr: "702.34",
        status: "implemented",
        enforcement: requiresFields("flashback"),
        binding: "convex/gre/flashback.ts",
        note: "Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op): convex/gre/flashback.ts (getFlashbackCost / findFlashbackCastable) + CardDefinition.flashback (printed cost) + CardInstanceState.grantedFlashback (Snapcaster's until-EOT grant, cleared at CLEANUP). announceCast/finalizeTargetSelection/commitPendingCast (convex/game.ts) locate the graveyard card, pay the flashback cost, and flag the stack item exileOnResolve + castFromGraveyard; finalizeSpellResolution exiles it (CR 702.34a). getLegalActions offers the cast; projectPublicState carries the affordance to the client (GraveyardFlashbackButton). Used by Faithless Looting, Firebolt, Lingering Souls, Echo of Eons, Sevinne's Reclamation; granted by Snapcaster Mage. The non-mana legs of `FlashbackCost` are built into the cast's one permanent-cost selection by `flashbackPermanentRequirements` (`gre/flashback.ts`): a counted sacrifice (`sacrifice` + `sacrificeCount`, Dread Return's \"Sacrifice three creatures\") and a tap leg (`tap`, a `\"tap\"` requirement, Battle Screech's \"Tap three untapped white creatures you control\"; no {T} symbol, so summoning sickness does not bind it, CR 302.6). The announcement, the Bot's cast picks and the castability gate all read that one builder. ADR 0079 (issue #1933): the cost legs come from the shared `CostLegs` type in `convex/cards/types.ts` — one authority for both `AlternativeCost` (CR 118.9) and `MayPayCost` (CR 117.3a / 118.4). Legs are NESTED: `permanent: { action (return|sacrifice), filter, count }` (was the sibling `action`/`count`/`filter` trio on an alt cost, and `sacrifice: { filter, count }` on a may-pay), `hand: { action (exile|discard), requirements }` (was `handCost` / the filterless `discard`), `life` (was `payLife`), plus `mana` and `energy`.",
    },
    // 702.35 Madness
    {
        id: "madness",
        name: "Madness",
        kind: "keyword-ability",
        cr: "702.35",
        status: "implemented",
        enforcement: requiresFields("madness"),
        binding: "convex/gre/madness.ts",
        note: "Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op): convex/gre/madness.ts (getMadnessCost / markMadnessExiled / openMadnessCastWindow / declineMadness) + CardDefinition.madness (printed madness cost; `Madness {0}` is the empty cost `{}`) + CardInstanceState.madnessExiled / madnessTriggerPending. discardToGraveyard (convex/gre/state.ts) redirects a discarded madness card hand→exile (CR 702.35c); collectTriggers (triggers.ts) builds a reflexive triggered ability StackItem off the CARD_DISCARDED event (CR 702.35a), which resolveTopOfStack resolves by opening the owner's single cast window (openMadnessCastWindow sets castableFromExileBy + raises a BLOCKING `madness-cast` pending choice — Cast/Decline). The choice freezes priority so the cast can never be lost by passing. Accept: the client fires the ordinary announceCast on the exiled card, consumeMadnessCastChoice (game.ts) pops the choice, castRawManaCost charges the madness cost, and the normal cast flow (targets/mana) runs. Decline: submitMadnessDecline → declineMadness bins the card immediately. The vs-AI bot always declines (brain.ts / submit-madness-decline). The CR 514.1 cleanup hand-size discard implements the CR 514.3 exception (finalizeCleanupDiscard grants priority + stays in CLEANUP) so the discard-to-hand-size line resolves in the discarding player's own end step. Used by Basking Rootwalla, Blazing Rootwalla, Anje's Ravager. ADR 0079 (issue #1933): the cost legs come from the shared `CostLegs` type in `convex/cards/types.ts` — one authority for both `AlternativeCost` (CR 118.9) and `MayPayCost` (CR 117.3a / 118.4). Legs are NESTED: `permanent: { action (return|sacrifice), filter, count }` (was the sibling `action`/`count`/`filter` trio on an alt cost, and `sacrifice: { filter, count }` on a may-pay), `hand: { action (exile|discard), requirements }` (was `handCost` / the filterless `discard`), `life` (was `payLife`), plus `mana` and `energy`.",
    },
    // 702.36 Fear
    {
        id: "fear",
        name: "Fear",
        kind: "keyword-ability",
        cr: "702.36",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "fear",
        note: "combatRegistry.ts EvasionRule — blocked only by artifact/black creatures",
    },
    // 702.37 Morph
    {
        id: "morph",
        name: "Morph",
        kind: "keyword-ability",
        cr: "702.37",
        status: "implemented",
        enforcement: requiresFields("morph"),
        binding:
            "CardDefinition.morph (printed turn-up cost) + convex/gre/morph.ts (morphCastAlternativeCost / getMorphCost / canTurnFaceUp / morphTurnUpPaymentPlan) + convex/gre/faceDown.ts (turnFaceDown / turnFaceUp, ADR 0013) + convex/gre/alternativeCost.ts (the {3} cast option) + convex/game.ts (announceCast morph commit, turnPermanentFaceUp mutation) + convex/gre/moves.ts|applyMove.ts|search.ts|legalActions.ts|describeMove.ts (the turn-face-up special-action Move) + convex/gameProjections.ts (stack + battlefield face-down redaction, canTurnFaceUp affordance) + src/components/board/turn-face-up-button.tsx",
        note: "CR 702.37 morph, issue #2705. TWO mechanisms under one keyword, deliberately split across two costs that must never be confused. (1) THE CAST, CR 702.37a/c: \"You may cast this card as a 2/2 face-down creature with no text, no name, no subtypes, and no mana cost by paying {3} rather than paying its mana cost.\" The rule itself says \"This follows the rules for paying alternative costs\", so this rides the existing CR 118.9 `AlternativeCost` / `announceCast.alternativeCostId` plumbing (the Gush/evoke/dash/bestow leg) rather than a bespoke cast path — but it is the FIRST alternative cost that also changes the OBJECT put on the stack, which is `turnFaceDown(stackItem)` applied at each commit site, the same seam `applyBestowCharacteristics` occupies. The {3} is a CONSTANT of the rule and is SYNTHESIZED per card by `morphCastAlternativeCost`, never declared as card data: a card that declared it could disagree with 702.37a. (2) THE TURN-UP, CR 702.37e / CR 116.2b: \"Any time you have priority, you may turn a face-down permanent you control with a morph ability face up. This is a special action; it doesn't use the stack.\" Modeled as the `turn-face-up` Move kind — the engine's second special action after `summon-companion`, and generalized rather than copied from it: per-PERMANENT (a cardInstanceId), VARIABLE-cost (the permanent's own printed morph cost, read through `faceDownOf`), REPEATABLE and available to EITHER player at ANY priority, where companion is fixed {3} / per-player / once per game / sorcery timing. The shared shape both now register in is `SPECIAL_ACTION_MOVE_KINDS` (convex/gre/moves.ts): a CR 116.2 action that puts nothing on the stack, resets the pass cycle and leaves priority with the actor. 702.37e's parenthetical — \"If the permanent wouldn't have a morph cost if it were face up, it can't be turned face up this way\" — is `getMorphCost` returning undefined, which is exactly what keeps an Illusionary Mask face-down creature (CR 708.2, ADR 0013) from being unmorphable while still leaving it turnable-up by the sentinel definition's damage/tap REPLACEMENT effects (a different mechanism with a different trigger, deliberately not merged). CR 708.8 / 702.37e last sentence — \"Any abilities relating to the permanent entering the battlefield don't trigger when it's turned face up\" — is structural, not a suppression flag: the turn-up mutates the permanent in place via `turnFaceUp` and never runs the enter-the-battlefield path, so no ETB event is emitted and no ETB watcher (its own or another permanent's) can see one. FACE-DOWN REPRESENTATION is entirely reused from ADR 0013 (Illusionary Mask): `turnFaceDown` swaps `card.card.id` to `FACE_DOWN_CARD_ID` and rebuilds the CR 708.2a copiable values (2/2 Creature, no subtypes, no abilities) as layer-1 instance state with layers 2-7 replayed, so every def-derived reader sees the vanilla 2/2 automatically. CR 708.9 REVEAL-ON-LEAVE was also missing and is fixed here: a face-down permanent leaving the battlefield, and a face-down spell leaving the stack to anywhere but the battlefield, must be revealed to all players as it moves. `removePermanentTo` and `sendStackItemToGraveyard` (both single funnels) now call `turnFaceUp` at the same site as the CR 707.2 copy revert, so a dead or countered morph creature reaches the graveyard as its real card rather than as an unreanimatable, untypeable face-down sentinel. That gap predated morph — an Illusionary Mask creature had it too — and was invisible because nothing in the pool reanimates or type-matches. WIRE REDACTION is asymmetric per viewer: the controller's projection restores the real id from `faceDownOf`, every other viewer gets the sentinel with `faceDownOf` deleted. Issue #2705 found the BATTLEFIELD zone already redacted and the STACK not redacted at all (`state.stack.map(slimCard)` was viewer-blind), so a face-down morph SPELL leaked its real id to the opponent for the whole time it sat on the stack; `projectStackItem` closes that. CONSTRAINTS on a morph card, enforced catalogue-wide by `morphCards.test.ts`: creature card, no `targetRequirement`, no `additionalCosts`, no `modes`, no X in the mana cost, no kicker and no buyback — because CR 702.37c gives the face-down spell \"no text\", so none of those clauses may apply to the face-down cast, and the guard fails CLOSED rather than letting a future card ship with a clause silently applied to the wrong object. The same constraint is what makes the face-down cast's TIMING provably identical to the face-up one (a creature spell either way, CR 117.1a), so `castTimingBaseLegal` needs no morph branch. MEGAMORPH (CR 702.37b — the same face-down cast plus a +1/+1 counter as the permanent is turned face up if the megamorph cost was paid) is NOT implemented and is deliberately not half-wired: no shipped card has one, it needs its own sibling field and its own turn-up clause, and a keyword whose counter clause nothing enforces is exactly the partial-mechanic shape the GRE rules forbid. CR 702.37f (X in a morph cost) is likewise unreachable: no printed morph cost contains X, and the catalogue guard above rejects one. Shipped by Exalted Angel (ons/white.ts).",
    },
    // 702.38 Amplify
    {
        id: "amplify",
        name: "Amplify",
        kind: "keyword-ability",
        cr: "702.38",
        status: "planned",
    },
    // 702.39 Provoke
    {
        id: "provoke",
        name: "Provoke",
        kind: "keyword-ability",
        cr: "702.39",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "provoke",
        note: 'Issue #4010. convex/cards/abilities/provoke.ts: a targeted triggered keyword derived from the live layer-6 `staticAbilities` multiset (`liveKeywordTriggers.ts`), because a grant can carry it (Hunter Sliver); each occurrence is one CR 702.39b instance. The body is the shipped `mayPay` + `if` over `restrictCombat` `must-block` with `scope: "combat"` and `tapUntap`.',
    },
    // 702.40 Storm
    {
        id: "storm",
        name: "Storm",
        kind: "keyword-ability",
        cr: "702.40",
        status: "implemented",
        enforcement: READS_STRING,
        binding:
            "GameState.spellsCastThisTurn (gre/state.ts) + collectCastTriggers/resolveCastCopyTrigger (ADR 0052) — engine-synthesized cast-copy trigger whose count is priorSpellCount, not a per-card resolve()",
    },
    // 702.41 Affinity
    {
        id: "affinity",
        name: "Affinity",
        kind: "keyword-ability",
        cr: "702.41",
        status: "implemented",
        enforcement: requiresFields("selfCostReduction"),
        bindingPattern: /^affinity for /,
        binding:
            "convex/cards/abilities/affinity.ts affinity({quality, filter}) factory + CardDefinition.selfCostReduction",
        note: 'Cost-system capability (engine/cost infra, NOT an Effect Script Op), PRD #702 / ADR 0063 — the KEYWORD form of the count-driven CR 601.2f self-host reduction Emry shipped as authored data in #1337. "Affinity for [text]" = "this spell costs {1} less to cast for each [text] you control" (702.41a), a static ability functioning while the spell is ON THE STACK. Parametrized, so the declared string ("affinity for artifacts", "affinity for Islands") is matched by bindingPattern, the protection/ward/landwalk mechanism. The `affinity({quality, filter})` factory (convex/cards/abilities/affinity.ts) emits BOTH halves from one call — the board-visible staticAbilities reminder string AND the `CardDefinition.selfCostReduction` that enforces it — so a card can never print the keyword and enforce nothing (the deathtouch/hexproof shape Guard A catches). Enforcement is entirely pre-existing: `getCostModifiers` (gre/state.ts) reads `selfCostReduction` off the announced card\'s own definition at the SELF-HOST 601.2f apply site (a spell on the stack is not a permanent, so no battlefield staticEffects scan can find its own reducer) and `resolveCostReduction` counts `countFilter`-matching permanents on the ANNOUNCING player\'s battlefield only. Three properties fall out for free rather than needing affinity-specific code: GENERIC-ONLY (applyCostModifiers only reduces manaCost.X, so Thoughtcast keeps its {U} at any artifact count); NEVER COUNTS ITSELF (the scan reads player.battlefield while the spell is on the stack, so Frogmite cannot discount itself); CUMULATIVE per 702.41b (getCostModifiers accumulates one `reductionGeneric +=`). No minTotalMana floor — Frogmite at four artifacts costs {0}. Castability (rules.ts coloredCostLeftover path), payment (announceCast parks an ALREADY-reduced pendingCast.manaCost so solveSmartAutoTap taps the right lands) and bot move enumeration (moves.ts, per-X candidate) all route through the same applyCostModifiers call, so there is no client work and no BotAction kind: unlike Delve/Convoke (`payWith`, CR 601.2g) affinity is a passive `reduce` with no player choice and no picker. Used by Frogmite + Thoughtcast (mrd) and Thought Monitor (mh2).',
    },
    // 702.42 Entwine
    {
        id: "entwine",
        name: "Entwine",
        kind: "keyword-ability",
        cr: "702.42",
        status: "planned",
    },
    // 702.43 Modular (issue #10527) — both halves expanded from the
    // `"modular N"` string (`convex/cards/abilities/modular.ts`, ADR 0054).
    {
        id: "modular",
        name: "Modular",
        kind: "keyword-ability",
        cr: "702.43",
        status: "implemented",
        enforcement: expandedBy(
            "expandModular",
            "entersWith",
            "triggeredAbilities"
        ),
        bindingPattern: /^modular \d+$/,
        binding: "convex/cards/abilities/modular.ts expandModular",
        note: 'Issue #10527. CR 702.43a names a static AND a triggered ability, and `expandModular` declares both from the one `staticAbilities` string at the `getDefinition` seam, the annihilator/mobilize shape: a card can never print the keyword with nothing enforcing it. (1) "This permanent enters with N +1/+1 counters on it" is a CR 614.1c replacement, so it becomes an `entersWith.counters` entry: every entry path applies it through `applyEntersWithCounters`, which gates it on a loss of abilities (CR 613.1f — nothing under Humility) and runs it through the counter-placement replacements (Hardened Scales), and a copy owes it through the copied definition. (2) The dies trigger is a self `leftTrigger` to the graveyard ("this permanent" — a modular artifact that is not a creature still triggers), targeting `type: "Creature"` + `requireTypes: "Artifact"` (CR 205.2b: the target filter for a stacked type, added for this keyword because `type` is a union), whose body is `if counters ≥ 1 → mayPay (the "may") → counters add` on `{ target: 0 }`, the count read off `$source`. That read is CR 608.2h last-known information: the source left before the trigger existed, so `getCounterCount` answers from the firing `PERMANENT_LEFT` event\'s `countersBeforeLeave` (CR 603.10a) — every +1/+1 counter it had, from any source. No counter to move: nobody is asked. No artifact creature to target: the trigger leaves the stack (CR 603.3d). CR 702.43b: every matching string expands, so two instances SUM their entry counters and put two triggers on the stack, each moving the FULL count (the count reads the permanent, not the instance); one shared id auto-orders them. Definition-level, both halves, so `isDefinitionLevelKeyword` quarantines a compiled GRANT of modular (CR 614.12 would owe the entry clause to a permanent entering under the grant). Out of scope: "Modular—Sunburst" (CR 702.44c) — the grammar refuses it, the pattern does not match it.',
    },
    // 702.44 Sunburst
    {
        id: "sunburst",
        name: "Sunburst",
        kind: "keyword-ability",
        cr: "702.44",
        status: "implemented",
        enforcement: expandedBy(
            "expandSunburst",
            { field: "entersWith", counterCount: "sunburst" },
            "noteManaSpent"
        ),
        binding:
            'convex/cards/abilities/sunburst.ts expandSunburst — the bare "sunburst" string expands at the getDefinition seam into CardDefinition.entersWith.counters[].count === "sunburst" (cards/entersWith.ts distinctColorsSpent) + CardDefinition.noteManaSpent — a CR 614.1c entry-counter replacement, not an Effect Script Op and not a trigger',
        // Issue #12091: the compiler emits only the bare string, so the
        // expansion is what enforces it — a hand-written card declaring both
        // fields (Pentad Prism) gains nothing (idempotent by count, CR
        // 702.44d), a compiled one gains the entry (`+1/+1` on a printed
        // creature, else `charge`) and `noteManaSpent: true`.
        note: 'Issue #2378. Sunburst is a CR 614.1c SELF-REPLACEMENT ("as it enters"), so it is declared through the same `entersWith.counters` channel as Everflowing Chalice\'s kicker counters and Ravenous\'s X counters — the only new thing is a third COUNT vocabulary word, `"sunburst"`, beside the frozen `"X"` and `"kicker"`. It is NOT an EffectOp, NOT a SpellContext getter and NOT a triggered ability: modelling "enters with N counters" as a PERMANENT_ENTERED trigger is the shape issue #1693 retired and `cards/__tests__/entersWithCounters.test.ts` fails CI on. Two halves. (1) CAPTURE started as pre-existing infra from issue #900 but covered only HALF the cast-commit paths, and finishing it is part of this issue. A card setting `CardDefinition.noteManaSpent: true` gets the mana pool snapshotted around payment and the per-colour `manaSpentDelta` (CR 106.10) stored on its stack item as `notedManaSpent` — but the engine commits a cast at FOUR sites (`convex/game.ts` + `convex/gre/activation.ts`) and only two did that: `tryAutoCommitPendingCast` (park-and-pay) and `finalizeTargetSelection`\'s immediate branch. `announceCast`\'s two immediate-commit branches (normal cost and alternative cost) did not, and those are the shipped "tap lands at priority, THEN cast" flow — the pool already covers the cost, nothing parks, and the spell reached the stack with no record at all, so Pentad Prism entered with ZERO counters. All four now pay through one shared seam, `payCastManaCost`, guarded behaviourally and structurally by `convex/gre/__tests__/castManaSpentCapture.test.ts`. Nothing about the capture is sunburst-specific; it works for spells, not just activations. (2) PLACEMENT: `finalizeSpellResolution` hands that record to `applyEntersWithCounters` as the REQUIRED `EntersWithCastValues.manaSpentToCast`, and `resolveEntersWithCounters` turns it into a count with `distinctColorsSpent` — CR 702.44a counts COLORS, not pips or symbols, so {R}{R} is one and CR 105.1\'s five colors cap it at five; colorless (`C`) is skipped, so colored mana spent on the GENERIC part of a cost contributes its color while colorless spent there contributes nothing. The counter TYPE stays the card\'s own declaration (`charge` on a noncreature, `+1/+1` on a card entering as a creature) because CR 702.44a picks between them by the object\'s printed type, "ignoring any type-changing effects" — which is precisely a static, per-card fact. `manaSpentToCast` is REQUIRED rather than optional so the other five producers (reanimate/blink, token creation, token copy, land entry, the debug scenario builder) each have to state `{}` explicitly: CR 702.44b adds counters "only if the object … is entering the battlefield from the stack as a resolving spell", so zero is the CORRECT answer there, and requiring the field means a future sixth entry path cannot get zero by forgetting. CR 702.44c (sunburst setting a variable for ANOTHER ability, "Modular—Sunburst") and 702.44d (multiple instances) have no card in the pool; 702.44d already works — repeated `entersWith` entries SUM. Shipped by Pentad Prism (5dn/colorless.ts), whose mana ability is a documented CR 605.1a `useStack: true` SIMPLIFICATION (the Jeweled Amulet idiom): `activateManaAbility` has no `removeCounter` cost leg, so a true mana ability would add mana without paying the counter.',
    },
    // 702.45 Bushido
    {
        id: "bushido",
        name: "Bushido",
        kind: "keyword-ability",
        cr: "702.45",
        status: "planned",
    },
    // 702.46 Soulshift
    {
        id: "soulshift",
        name: "Soulshift",
        kind: "keyword-ability",
        cr: "702.46",
        status: "planned",
    },
    // 702.47 Splice
    {
        id: "splice",
        name: "Splice",
        kind: "keyword-ability",
        cr: "702.47",
        status: "implemented",
        enforcement: requiresFields("splice"),
        binding:
            "convex/gre/splice.ts (spliceAugmentedDefinition / enumerateSpliceOptions / spliceMergedEffects) + convex/gre/kicker.ts (additionalCostPaymentSnapshot) + convex/gre/state.ts (resolveTopOfStackInner merge)",
        note: "Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op), issue #2394. \"Splice onto [quality] [cost]\" (CR 702.47a) is a static ability functioning while the card is in HAND: as its owner casts a spell with the named subtype, they may reveal it and pay [cost] as an additional cost of that spell, which then gains the revealed card's rules text (CR 702.47c). Declared as CardDefinition.splice = { subtype, cost: CostLegs, description } — and it is the ONLY cost declaration in the catalogue that prices a cast of a DIFFERENT card, which is why it is not a kickers[] entry. convex/gre/splice.ts SYNTHESIZES one KickerCost per splice-eligible hand card at every cast of a matching-subtype spell (`spliceAugmentedDefinition`, called at the two game.ts cast-definition lookups and the Bot's three), with id `splice:<handCardInstanceId>` and keyword \"splice\" — so the whole ADR 0079/0085 additional-cost path serves it unchanged: resolveKickerPayments validates it, canPayKickerLegs gates its non-mana legs, foldKickerCosts folds its mana leg into the total, the cast-cost dialog renders one toggle per option with the revealed card's name, enumerateKickerVariants makes it a Bot axis, and additionalCostPaymentSnapshot's keyword partition routes the payment to unkickedCostPayments (a spliced spell is NOT kicked — CR 702.33d is kicker costs only). The revealed card STAYS IN HAND and is never cast (CR 702.47c): no SPELL_CAST event, no stack object, no graveyard. allowsMulti: false is CR 702.47b (\"You can't splice any one card onto the same spell more than once\"), enforced at announcement. At resolution the spell runs ONE merged Effect Script — its own ops first (CR 702.47b: \"The effects of the main spell must happen first\"), then the `effects` of each card named by the new StackItem.splicedCardIds, rebuilt from that persisted field on every resolution attempt so the interpreter's resume cursor (ADR 0100) spans both halves. The snapshot stores PRINTED card ids, not the revealed instances, because CR 702.47a lets the revealed card be discarded to the spell's own cost before it resolves. CR 702.47e is free — the field leaves the stack with the item. TWO shapes fail CLOSED and are catalogue-guarded (`cards/__tests__/splice.test.ts`) rather than silently unofferable: a spell whose body is not an Effect Script (an imperative resolve() has no resume cursor to extend), and a splice card with a targetRequirement (CR 702.47b/d put the added text's targets in the main spell's own CR 601.2c announcement, and the cast flow announces ONE requirement — so Glacial Ray's shape needs a heterogeneous target-slot list first). Shipped by Through the Breach (cards/sets/chk/red.ts).",
    },
    // 702.48 Offering
    {
        id: "offering",
        name: "Offering",
        kind: "keyword-ability",
        cr: "702.48",
        status: "planned",
    },
    // 702.49 Ninjutsu
    {
        id: "ninjutsu",
        name: "Ninjutsu",
        kind: "keyword-ability",
        cr: "702.49",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        binding: "ninjutsuAbility",
        note: 'CR 702.49a is an ACTIVATED ability, not a special action — it is announced, sits on the stack and can be responded to (CR 702.49b names the stack explicitly, "until the ability leaves the stack"). So the keyword adds no activation path of its own (issue #2390): `ninjutsuAbility` (`convex/cards/abilities/ninjutsu.ts`) builds an ordinary `ActivatedAbility` in the shape `cyclingAbility` established for the OTHER from-hand keyword, out of three parts that already existed plus one cost leg. (1) `activateFromHand: true` — CR 702.49a\'s "functions only while the card with ninjutsu is in a player\'s hand"; the same flag Cycling uses, so `activateAbilityOnState`\'s hand lookup, `getHandStackAbilities` and the Bot\'s hand enumeration all reach it with no keyword-specific branch. (2) `cost.returnUnblockedAttacker` — the return leg, routed through the ONE unified give-up-a-permanent selection layer (`gre/sacrificeChoice.ts`, `action: "return"`, the Gush/Thwart shape) rather than an auto-pick, because with two unblocked attackers WHICH one goes back is a real tactical choice (ADR 0079 / the `sacrificeChoice` invariant). Its candidate set is not expressible as a `PermanentFilter` — CR 509.1h "unblocked" is the negation of `combat.blockedAttackerIds` (ADR 0019), a fact about the GAME, not about the permanent — so `SacrificeRequirement.candidateIds` narrows the requirement to ids precomputed by `ninjutsuReturnCandidateIds` (`gre/ninjutsu.ts`), and every consumer (auto-resolve, affordability, the pick\'s legality gate, the Bot\'s picks, the client\'s battlefield highlight) reads that ONE set back instead of re-deriving a combat fact five ways. (3) the body is a plain Effect Script — `moveZone` with the HAND source (`{ ref: "$source" }` on a hand-source ability) plus `tapped` and the new `attacking` rider, no keyword-shaped Op: the zone move is the one `moveZone` already owned, reached from a bare `$source` rather than a `choice` Op\'s picks (the `cards` shape\'s own `from: "hand"` branch, Stoneforge Mystic, calls the same `putFromHandOntoBattlefield` primitive). TIMING is deliberately NOT a second rule. CR 702.49a states no window, and the official "only after blockers are declared" reading falls straight out of CR 509.1h: an attacking creature is neither blocked nor unblocked until the declare-blockers step, so before it the candidate set is empty and the activation is unaffordable (CR 601.2 / 118.3). A separate phase restriction would be a second authority on the same question, free to drift from the cost that actually gates it. CR 702.49c — "enters attacking the same player, planeswalker, or battle as the creature that was returned" — is a STAMP, not a re-derivation: the returned creature leaves combat as it leaves the battlefield (CR 506.4), taking its `combat.attackTargets` entry with it, so the defender is captured onto `CardInstanceState.enterAttackingTarget` at cost payment (both the immediate and the parked commit path) and consumed by the entry funnel as the ninja enters: the `moveZone` riders are an `AuthoredEntryState` (`entersTapped`, `entersAttacking`, `attackTargetSpecified` — CR 508.4, the effect names the defender, so no as-enters attack-target choice), joined before `PERMANENT_ENTERED` is announced. `joinCombatAttacking` routes through the shared `markAttacking` helper and deliberately does NOT call `recordAttackerDeclared` — CR 506.3c makes such a creature attacking but never "attacked", so "whenever a creature attacks" abilities correctly never see it, the same split the enters-attacking TOKEN path (CR 508.4) already draws. The REVEAL leg (CR 702.49a/b) is `grantKnowledgeToAll` at commit: knowledge in this engine is per-viewer and monotonic (ADR 0026), so CR 702.49b\'s window closing leaves nothing to undo — what the opponents saw, they saw. OUT OF SCOPE, and not a divergence: CR 702.49d COMMANDER ninjutsu, the variant that also functions from the command zone — this engine models no command zone, so the variant has no zone to function from. Shipped by Fallen Shinobi (`mh1/multicolor.ts`), the pool\'s only ninjutsu card.',
    },
    // 702.50 Epic
    {
        id: "epic",
        name: "Epic",
        kind: "keyword-ability",
        cr: "702.50",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "gre/epic.ts applyEpicAbilities + buildEpicCopyTrigger",
        note: "Issue #6745. Engine code at the end of `finalizeSpellResolution`, so a spell that does not resolve does neither half. CR 702.50b is a `cantCastSpells` entry of `playerRestrictions` (never cleared), read by the shared cast gate `castProhibitionReason`, so server, client and Bot agree. The upkeep half is a `DelayedTriggerInstance` on the repeating `each-own-upkeep` timing carrying `spellToCopy`, the spell as it resolved less the keyword, persisted and slimmed like a stack item. Each firing is a cast-copy stack item with a count of one, so a copy is cloned and offered new targets (CR 707.10c) on the path Storm uses. A copy made by anything else keeps epic. Used by Enduring Ideal.",
    },
    // 702.51 Convoke
    {
        id: "convoke",
        name: "Convoke",
        kind: "keyword-ability",
        cr: "702.51",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "gre/payWith.ts spellHasConvoke + buildConvokeCreatureChoice",
        note: 'Cost-system capability (engine/cost infra, NOT an Effect Script Op), issue #1338 / PRD #702 / ADR 0063. The COLOURED sibling of Delve in the `payWith` CR 601.2g cast-cost family: "For each coloured mana in this spell\'s total cost, you may tap an untapped creature you control of that colour rather than pay that mana. For each generic mana ... you may tap an untapped creature rather than pay that mana" (702.51a). Unlike Delve (generic-only) a convoke creature can pay a COLOURED pip — including a guild-hybrid `{B/G}` pip (satisfied by a creature of EITHER colour), which is how Hogaak\'s two `{B/G}` pips are paid. Summoning sickness does NOT prevent convoking (a convoke tap is not a `{T}` mana-ability cost, 602.5a). Modeled as **Model 2** — a PRE-PAYMENT creature PICKER (`PendingCast.convokeCreatureChoice`), never auto-picked (tapping your best blocker is tactical). `convex/gre/payWith.ts` owns the keyword read (`spellHasConvoke`), the eligible-creature scan (`convokeEligibleCreatures`), the per-creature colour read (`creatureConvokeColors`), the shared colour/hybrid greedy (`coverColoredAndHybridPips`, reused by the castability probe) and the Arena-style picker builder (`buildConvokeCreatureChoice`). Payment: `recordConvokeCreaturePick` / the `selectConvokeCreatures` mutation validate the picked creatures (untapped, controlled, creatures), colour-match them to the coloured + hybrid pips, reduce the cost, and — for a convoke+delve card — open the delve picker on the REMAINING generic (CR 601.2g ordering: convoke → delve → mana); the creatures are TAPPED at cast commit (`tryAutoCommitPendingCast`). Castability: `coloredCostLeftover` (gre/rules.ts) feeds each eligible creature to the affordability probe as a coloured PSEUDO-SOURCE so `getLegalActions` emits "cast" for a spell payable only by convoking. Interacts with `cantSpendManaToCast` (CR 601.2f, Hogaak): that flag drops ALL real mana sources from the probe, forcing every pip through convoke/delve. Guild-hybrid pips ride `ManaCost.hybrid` (issue #1338, guild-hybrid only); since #1738/#1739 they are also payable with real mana from the pool and by land auto-tap, so convoke is one payment route among several — only MONOCOLOUR hybrid ({2/W}) is still unmodelled (issue #1743). Bot: `BotAction { kind: "convoke-creatures" }` + the `"convoke-creatures"` `botActionRealisation` branch. UI: `src/components/board/convoke-creature-dialog.tsx`. Used by Hogaak, Arisen Necropolis (mh1/multicolor.ts).',
    },
    // 702.52 Dredge
    {
        id: "dredge",
        name: "Dredge",
        kind: "keyword-ability",
        cr: "702.52",
        status: "implemented",
        // Parametrized keyword: the declared string is `dredge N`
        // ("dredge 3"), matched by bindingPattern like `hideaway N`.
        bindingPattern: /^dredge \d+$/i,
        enforcement: READS_STRING,
        binding: "convex/cards/abilities/dredge.ts",
        note: "PRD #1266 — the engine half (issue #3670): a `dredge N` card in the drawing player's own graveyard is read through `resolveZoneKeywords` (CR 113.6b) and offered as an OPTIONAL `dredge` draw-replacement outcome on the CR 616.1 replacement-order pick, beside the battlefield's draw replacements, with a `Draw normally` option when every applicable one is optional (CR 616.1e). CR 702.52b: not offered with fewer than N cards in library. The commit mills N through the single `millCards` choke point and returns the card to hand; no card is drawn. Discovery: the keyword is read off the owner's graveyard instance; gate: CR 702.52b library size; commit: `millCards` + hand return; bot: enumerates `replacement-order` candidates (dredge / Draw normally) and values them through the pick; UI: the existing replacement-order dialog. Shipped by Life from the Loam (rav/green.cards.ts).",
    },
    // 702.53 Transmute
    {
        id: "transmute",
        name: "Transmute",
        kind: "keyword-ability",
        cr: "702.53",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        binding: "transmuteAbility",
        note: 'CR 702.53a is an ACTIVATED ability that functions only from the hand, so the keyword adds no activation path of its own: `transmuteAbility` (`convex/cards/abilities/transmute.ts`) builds an ordinary `ActivatedAbility` in the shape `cyclingAbility` established — `activateFromHand: true`, `cost: { mana, discardThis: true }` (the discard routes through the CR 701.9 choke point; NOT a cycling cost, so "when you cycle" never fires), `sorcerySpeedOnly: true` ("Activate only as a sorcery", CR 602.5d), and the typecycling tutor-to-hand Effect Script (search-library `choice` → `reveal` → `moveZone` → shuffle) filtered by `manaValueEquals`. "The same mana value as the discarded card" is the card\'s PRINTED mana value (CR 202.3 — what the engine\'s own graveyard-card mana-value read computes), passed by the caller as a literal; the Oracle compiler\'s `transmute` keyword-line rule reads it off the card\'s mana cost (none = 0, CR 202.3a — Tolaria West). Used by the compiled Transmute cards (Tolaria West, Dizzy Spell, Muddle the Mixture, …).',
    },
    // 702.54 Bloodthirst
    {
        id: "bloodthirst",
        name: "Bloodthirst",
        kind: "keyword-ability",
        cr: "702.54",
        status: "planned",
    },
    // 702.55 Haunt
    {
        id: "haunt",
        name: "Haunt",
        kind: "keyword-ability",
        cr: "702.55",
        status: "planned",
    },
    // 702.56 Replicate
    {
        id: "replicate",
        name: "Replicate",
        kind: "keyword-ability",
        cr: "702.56",
        status: "implemented",
        enforcement: requiresFields("kickers"),
        binding:
            'kickers[] entry { keyword: "replicate", multi: true } (CR 702.56a cost half, ADDITIONAL_COST_KEYWORDS row countsAsKicked:false / allowsMulti:true / requiresTrigger:true / castCopyTrigger:true) + collectCastTriggers/resolveCastCopyTrigger (gre/state.ts, ADR 0052) — engine-synthesized cast-copy trigger whose count is the entry\'s own payments, not a per-card resolve()',
        note: 'CR 702.56a is TWO abilities and the card authors only the first. The COST half is the Multikicker clause ("you may pay [cost] any number of times") on a `kickers[]` entry (ADR 0079) carrying `multi: true` and the ADR 0085 discriminator `keyword: "replicate"`; its row says countsAsKicked: false, so the payment lands in StackItem.unkickedCostPayments and a replicated spell is invisible to every kicked-ness reader (getKickerCount / { kickerCount: true } / wasKicked / spellWasKicked / the kicked target-requirement swap / SPELL_KICKED). The TRIGGER half is Storm\'s cast-copy mechanism with a different Cast-Copy Count provider (ADR 0052, amended): collectCastTriggers reads the row\'s castCopyTrigger flag, and for each such entry with additionalCostPaidCount > 0 pushes a trigger (triggeredAbilityId "replicate") carrying a detached castCopySnapshot and castCopiesRemaining = that entry\'s payment count. "If a replicate cost was paid for it" is a CR 603.4 intervening if, so an unpaid entry puts nothing on the stack (Storm, with no such clause, still pushes a zero-count trigger). resolveCastCopyTrigger is keyword-agnostic: one copy per iteration from the snapshot (so copies exist even when the original was countered), each offered a CR 707.10c retarget with the zero-branch auto-keep. CR 702.56b (multiple instances, each on its own payments) is the per-id record\'s shape — one trigger per entry id. A copy is not cast (CR 707.10), so it never re-triggers. Client: getTriggeredAbilityOracleText labels the "replicate" trigger id; the cast-cost dialog renders the entry description ("Replicate {U}"). Bot reachability is the multikicker path — enumerateKickerVariants samples [0, 1, 2] payments for a `multi` entry, and the search sandbox casts through emitSpellCastEvent, so the copies resolve in simulation. Used by Lose Focus.',
    },
    // 702.57 Forecast
    {
        id: "forecast",
        name: "Forecast",
        kind: "keyword-ability",
        cr: "702.57",
        status: "planned",
    },
    // 702.58 Graft
    {
        id: "graft",
        name: "Graft",
        kind: "keyword-ability",
        cr: "702.58",
        status: "planned",
    },
    // 702.59 Recover
    {
        id: "recover",
        name: "Recover",
        kind: "keyword-ability",
        cr: "702.59",
        status: "planned",
    },
    // 702.60 Ripple
    {
        id: "ripple",
        name: "Ripple",
        kind: "keyword-ability",
        cr: "702.60",
        status: "planned",
    },
    // 702.61 Split Second
    {
        id: "split-second",
        name: "Split Second",
        kind: "keyword-ability",
        cr: "702.61",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "split second",
        note: "Issue #4007. convex/cards/abilities/splitSecond.ts: read live off the stack (`splitSecondSpellOnStack`), nothing materialized, so the lock starts and ends with the spell. Only a SPELL's own `staticAbilities` count, so a permanent with the keyword and an ability on the stack whose item spreads such a source lock nothing (CR 702.61a), and a face-down spell has none (CR 708.2). Casts: `castProhibitionReason`, the one gate of `getLegalActions` and of every cast during resolution (CR 608.2g). Activations: `activationPreconditionViolation`, which exempts mana abilities and which the mutations, `enumerateAbilityMoves` and the client read; the player-grant path has no source permanent, so `activatePlayerAbility` and `enumerateGrantedAbilityMoves` read the lock directly. Special actions and land plays read neither gate, and triggers are untouched (CR 702.61b). The client's `legalActions` carry the cast half over the wire; the activation hint is `nonManaActivationLockedPlayers`, forwarded by `board.tsx` through the Abeyance channel.",
    },
    // 702.62 Suspend
    {
        id: "suspend",
        name: "Suspend",
        kind: "keyword-ability",
        cr: "702.62",
        status: "implemented",
        enforcement: expandedBy(
            "expandSuspend",
            "suspend",
            "triggeredAbilities"
        ),
        bindingPattern: /^suspend \d+$/,
        binding:
            "convex/gre/suspend.ts + convex/cards/abilities/suspend.ts expandSuspend",
        note: 'Issue #10495. CR 702.62a is THREE abilities, the Impending shape (a keyword string carrying N, a definition field carrying the cost, an expansion at the `getDefinition` seam, ADR 0054). A card declares `staticAbilities: ["suspend N"]` and `suspend: <ManaCost>` (compiled from a `Suspend N—[cost]` keyword line) and nothing else. (1) The static hand ability is a SPECIAL ACTION (CR 116.2f), engine infra in `convex/gre/suspend.ts`: the `suspend` Move kind (a member of `SPECIAL_ACTION_MOVE_KINDS`, gre/moves.ts), gated by `canSuspend` — priority, the card in hand, no pending interaction, the cost affordable, and CR 702.62c\'s "could begin to cast this card from your hand", read through the same authorities `getLegalActions` asks (`castTimingBaseLegal`, `passesCastPhaseRestriction`, `castProhibitionReason`) and NOTHING about the cast\'s cost (CR 601.2a begins a cast before any cost is known), so a card with no mana cost suspends and an instant suspends at instant speed — committed by `applySuspend` (the `suspendCard` mutation, convex/game.ts) / `suspendInSearch` (the Bot\'s sandboxes); the hand card\'s `canSuspend` projection drives the client\'s Suspend menu entry. The card is exiled face up with N `time` counters. (2) CR 702.62b "suspended" is DERIVED, never stored: exile + the keyword + a time counter (`isSuspendedCard`, projected as `SlimExileCard.suspended`). (3) The two exile-zone triggered abilities are injected by `expandSuspend` with `zone: "exile"` (CR 113.6b, the All Hallow\'s Eve scan of `collectTriggers`): the upkeep tick, an intervening-if (CR 603.4) removing a time counter through the `counters` Op on `$source`; and the Vanishing-shaped "when the last time counter is removed" trigger keyed off `COUNTER_REMOVED` reaching zero — emitted for an exiled card by `SpellContext.removeCounter`\'s exile twin — so it fires however the last counter leaves. Its body is the shipped `castDuringResolution` Op naming the card itself (`card: { thisCard: true }`, `source: "exile"`), `free: true` (CR 702.62d / 601.2b, 601.2f–h), `includesLand: true` ("play it"), and the `hasteUntilControlLost` rider: a CREATURE spell cast this way carries `StackItem.hasteWhileControlledBy`, which `finalizeSpellResolution` hands to the permanent as a layer-6 haste grant with `while-controlled-by` expiry (CR 611.2b — spliced out for good by `pruneLostControlEffects` once control is lost, and never granted when the spell itself changed hands). A decline or an impossible cast leaves the card exiled with no counters, which is CR 702.62a\'s "if you don\'t, it remains exiled". BOT: `enumerateMoves` offers the action from `suspendableHandCards`; a suspended card is banked material for its owner (`exileCastOpensLater`, gre/castCost.ts), so the evaluator\'s hand term prices it like the hand card it was and the search\'s `free-development` tie-break takes it as it takes plot and foretell.',
    },
    // 702.63 Vanishing
    {
        id: "vanishing",
        name: "Vanishing",
        kind: "keyword-ability",
        cr: "702.63",
        status: "implemented",
        enforcement: expandedBy(
            "expandFadingVanishing",
            "entersWith",
            "triggeredAbilities"
        ),
        bindingPattern: /^vanishing \d+$/,
        note: 'convex/cards/abilities/fadingVanishing.ts — "vanishing N" static string expanded at the getDefinition seam (ADR 0054) into entersWith N time counters + an upkeep remove trigger + a separate COUNTER_REMOVED sacrifice trigger (CR 702.63a)',
    },
    // 702.64 Absorb
    {
        id: "absorb",
        name: "Absorb",
        kind: "keyword-ability",
        cr: "702.64",
        status: "planned",
    },
    // 702.65 Aura Swap
    {
        id: "aura-swap",
        name: "Aura Swap",
        kind: "keyword-ability",
        cr: "702.65",
        status: "planned",
    },
    // 702.66 Delve
    {
        id: "delve",
        name: "Delve",
        kind: "keyword-ability",
        cr: "702.66",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "gre/payWith.ts spellHasDelve + buildDelveExileChoice",
        note: 'Cost-system capability (engine/cost infra, NOT an Effect Script Op), issue #1336 / PRD #702 / ADR 0063. The first consumer of the `payWith` CR 601.2g cast-cost variant: "For each generic mana in this spell\'s total cost, you may exile a card from your graveyard rather than pay that mana" (702.66a); each exiled card pays for {1} (702.66b), never a coloured pip, and the spell\'s mana value is unchanged (702.66c). Modeled as **Model 2** — a PRE-PAYMENT pending choice, cast order `reduce` (601.2f `applyCostModifiers`) → `payWith` prompt → `solveSmartAutoTap` for the remainder. `convex/gre/payWith.ts` owns the keyword read (`spellHasDelve`), the eligible-fuel scan (`delveEligibleCards`), the generic clamp (`applyGenericOffset`) and the Arena-style prompt policy (`buildDelveExileChoice`: skip when nothing is eligible, prompt with the forced minimum pre-seeded otherwise). Payment reuses the generalized graveyard-exile picker `PendingCast.exileFromGraveyardChoice` in its VARIABLE-OFFSET mode (`offsetGeneric: { min, max }`, alongside the fixed-`count` flashback/escape mode and the Nethergoyf `minCardTypes` mode) — recorded by `recordCastExileCostPick` / the `selectCastExileCost` mutation, with the picked cards moving graveyard → exile at cast commit (`tryAutoCommitPendingCast`). Castability is server-driven: `coloredCostLeftover` (convex/gre/rules.ts) feeds the graveyard cards to the affordability probe as generic-only PSEUDO-SOURCES (mirroring Improvise) so `getLegalActions` still emits "cast" for a spell payable only by delving; the complementary `genericManaShortfall` (same greedy model, pseudo-sources excluded) yields the forced minimum. The solver never auto-picks the fuel — which cards leave the graveyard is a tactical choice and stays the caster\'s. Bot: `BotAction { kind: "cast-exile-cost" }` + the `"cast-exile-cost"` `botActionRealisation` branch. UI: `src/components/board/cast-exile-cost-dialog.tsx`. Used by Treasure Cruise (ktk/blue.ts).',
    },
    // 702.67 Fortify
    {
        id: "fortify",
        name: "Fortify",
        kind: "keyword-ability",
        cr: "702.67",
        status: "planned",
    },
    // 702.68 Frenzy
    {
        id: "frenzy",
        name: "Frenzy",
        kind: "keyword-ability",
        cr: "702.68",
        status: "planned",
    },
    // 702.69 Gravestorm
    {
        id: "gravestorm",
        name: "Gravestorm",
        kind: "keyword-ability",
        cr: "702.69",
        status: "implemented",
        enforcement: READS_STRING,
        binding:
            "GameState.permanentsToGraveyardThisTurn (gre/state.ts, written by removePermanentTo) + collectCastTriggers/resolveCastCopyTrigger (ADR 0052) — Storm's engine-synthesized cast-copy trigger with another count provider, read when the trigger resolves (CR 608.2h) rather than at the cast",
        note: "CR 702.69a counts every permanent put into any graveyard from the battlefield this turn: tokens and noncreatures included, a departure replaced into another zone not. CR 702.69b: one trigger per instance. A copy is not cast (CR 707.10), so it never re-triggers. Client: getTriggeredAbilityOracleText labels the trigger id. The Bot reaches it through the ordinary cast Move, and its sandbox casts through emitSpellCastEvent, so the copies resolve in simulation. Used by Bitter Ordeal.",
    },
    // 702.70 Poisonous
    {
        id: "poisonous",
        name: "Poisonous",
        kind: "keyword-ability",
        cr: "702.70",
        status: "planned",
    },
    // 702.71 Transfigure
    {
        id: "transfigure",
        name: "Transfigure",
        kind: "keyword-ability",
        cr: "702.71",
        status: "planned",
    },
    // 702.72 Champion
    {
        id: "champion",
        name: "Champion",
        kind: "keyword-ability",
        cr: "702.72",
        status: "planned",
    },
    // 702.73 Changeling
    {
        id: "changeling",
        name: "Changeling",
        kind: "keyword-ability",
        cr: "702.73",
        status: "implemented",
        enforcement: expandedBy("expandChangeling", "subtypes"),
        binding: "convex/cards/abilities/changeling.ts expandChangeling",
        note: "CR 702.73a is a characteristic-defining ability, modelled as the object's BASE subtype line: `expandChangeling` (the `getDefinition` seam, ADR 0054) appends every CR 205.3m creature type, so every zone's reader sees it (CR 604.3), a later layer-4 set still replaces it (CR 613.3) and a layer-6 removal does not undo it (CR 613.6). Tokens and \"except it has changeling\" copies build the same line through `withChangelingSubtypes`. Definition-level, so a GRANT to another permanent is refused by `isDefinitionLevelKeyword`.",
    },
    // 702.74 Evoke
    {
        id: "evoke",
        name: "Evoke",
        kind: "keyword-ability",
        cr: "702.74",
        status: "implemented",
        enforcement: requiresFields("evoke"),
        // Evoke never appears as a literal `staticAbilities[]` string (like
        // Flashback/Madness/Escape, it is cost-system infra with its own
        // dedicated CardDefinition field, not a board-visible keyword string).
        binding: "convex/cards/abilities/evoke.ts",
        note: "CR 702.74a represents TWO abilities, both engine infra (issue #900): (1) the alternative-cast static ability — `CardDefinition.evoke` reuses the `AlternativeCost` shape verbatim (CR 118.9 already governs paying it); `convex/gre/alternativeCost.ts`'s `getAlternativeCost`/`affordableAlternativeCosts` resolve this field alongside the generic `alternativeCosts[]` array, and the cast-commit sites in `convex/game.ts` tag the resulting stack item `evoked: true` whenever the chosen alt cost === `def.evoke` (compared by reference) — that flag rides onto the entering permanent for free (a stack item IS its CardInstanceState, the `escaped` precedent). (2) the sacrifice-on-ETB triggered ability — `evokeTrigger` (convex/cards/abilities/evoke.ts), built on `enteredTrigger` with a CR 603.4 check-time `condition` reading `CardInstanceState.evoked` (not an intervening-if — the flag cannot change between the ETB event and this trigger resolving). A card adds BOTH `evoke: {...}` and `evokeTrigger(name)` (alongside its own ETB ability). Used by Solitude, Grief (MH2 Elemental Incarnations, mh2/white.ts / mh2/black.ts) — their evoke cost is a pure HAND leg (\"Exile a <colour> card from your hand\"), so it composes with the EXISTING alt-cost hand-leg picker with zero new plumbing. Vibrance/Deceit/Wistfulness (ECL, ecl/multicolor.ts) SHIPPED with issue #1927 and are the other shape: their evoke cost is a pure MANA leg (the Dash-shaped `AlternativeCost.mana`) made of GUILD-HYBRID pips ({R/G}{R/G} etc.) — declarable via `ManaCost.hybrid` and payable with real mana from the pool or by land auto-tap since issues #1738/#1739. A guild-hybrid evoke cost is therefore NOT an open gap; do not stub a card for it (only MONOCOLOUR hybrid, {2/W}, is still unmodelled — issue #1743). Paying such a cost with two mana of ONE colour also feeds `noteManaSpent`, so an ETB clause gated on \"if {R}{R} was spent to cast it\" (`PermanentView.notedManaSpentOnCast`, issue #900) works off an EVOKED cast exactly as printed — proven in `convex/gre/__tests__/evoke.test.ts`. ADR 0079 (issue #1933): the cost legs come from the shared `CostLegs` type in `convex/cards/types.ts` — one authority for both `AlternativeCost` (CR 118.9) and `MayPayCost` (CR 117.3a / 118.4). Legs are NESTED: `permanent: { action: 'return' | 'sacrifice', filter, count }` (was the sibling `action`/`count`/`filter` trio on an alt cost, and `sacrifice: { filter, count }` on a may-pay), `hand: { action: 'exile' | 'discard', requirements }` (was `handCost` / the filterless `discard`), `life` (was `payLife`), plus `mana` and `energy`. Evoke's pure hand leg is now `hand`, not `handCost`.",
    },
    // 702.75 Hideaway
    {
        id: "hideaway",
        name: "Hideaway",
        kind: "keyword-ability",
        cr: "702.75",
        status: "implemented",
        enforcement: expandedBy("expandHideaway", "triggeredAbilities"),
        // Parametrized keyword: the declared string is `hideaway N`
        // ("hideaway 4"), matched by bindingPattern — the protection / ward /
        // rampage / crew mechanism.
        bindingPattern: /^hideaway \d+$/i,
        binding: "convex/cards/abilities/hideaway.ts",
        note: "Issue #783 — \"hideaway N\" is a TRIGGERED ability (CR 702.75a), not a static one, and it is expanded IMPLICITLY from the bare `staticAbilities` string at the `getDefinition` seam (`expandHideaway`, chained in `convex/cards/index.ts` alongside `expandFadingVanishing` / `expandKeywordTriggers` / `expandChapterAbilities`, ADR 0054). A card declares ONLY the string; the seam injects the CR 702.75a ETB trigger, so the keyword can never be printed with nothing enforcing it (the deathtouch/hexproof shape Guard A catches) and its rules text lives in exactly one place. Fully declarative (ADR 0045): the injected trigger's body is the single `hideaway` Op — itself pure composition over pre-existing SpellContext primitives (`peekLibraryTop` + ONE `look-distribute` `requestChoice`, exactly `lookDistribute`'s picker + `exileFaceDown` + `linkExileToSource` + the shared `bottomLookedAtCards` tail), no new primitive. CR 702.75b: hideaway does NOT tap the permanent — the \"enters tapped\" line the errataed cards also carry is the card's own `entersTapped: true` data flag, never folded into the keyword. VISIBILITY (CR 406.3): the exiled card is face down, hidden from OPPONENTS ONLY — its controller may keep looking at it until it leaves exile. That is not a global opaque flag but the pre-existing PER-VIEWER `knownTo` grant `exileFaceDown` stamps (ADR 0026), which `projectExileCard` (convex/gameProjections.ts) re-derives on the wire: the controller's projection carries the real identity, every other viewer's carries the FACE_DOWN_CARD_ID sentinel while still showing the card pinned to its permanent (the association is public, the identity is not). LINKAGE (CR 607 / 406.6): the exiling ability and the card's own later \"you may play the exiled card\" ability are LINKED — `linkExileToSource(card, ctx.sourceInstanceId)` stamps `exiledBySourceId` (issue #791's Currency Converter mechanism) and the `{ exiledWithSource: true }` selector — accepted by both `grantCastFromExile` and `castDuringResolution` — reads it back through `getCardsExiledWith`, which is the ONLY way a second ability can name what a first ability exiled (a `bind` cannot span two separate resolutions). The play half is NOT part of the keyword (CR 702.75a stops at the exile) — each printed card spells out its own condition and grants the permission itself. Shipped by Shelldock Isle (lrw/colorless.ts); the rest of the printed cycle (Windbrisk Heights, Mosswort Bridge, Spinerock Knoll, Howltooth Hollow) rides the same keyword string with only its own condition to write. TIMING (CR 608.2g, fixed by issue #1961): \"You may play the exiled card\" states NO duration, so the permission exists ONLY during the granting ability's own resolution — the card is offered right there, once, and the window closes with the resolution. Card-type timing restrictions do not apply (CR 117.1a / 302.1 / 307.1 grant their permissions to a player WHO HAS PRIORITY, and this happens outside priority), which is the defining function of the cycle: flashing in a Wrath of God or a Cryptic Command on the OPPONENT's turn. The play half therefore uses `castDuringResolution` with `includesLand: true`, NOT a `grantCastFromExile` this-turn impulse window (which was both too restrictive — normal card-type timing — and too permissive — the permission lingered all turn). The LAND branch stays narrower per CR 305: a hidden land consumes the land drop (305.2a), is not playable on the opponent's turn (305.3) and not with the drop spent (305.2b), silently passing in those cases. DIVERGENCE (out of scope): the look-permission is granted to whoever CONTROLLED the permanent at exile time and does not follow a later control change of that permanent (CR 702.75a's granted ability reads \"the player who controls the permanent\", so a new controller would also gain the look; CR 406.3 keeps the ORIGINAL looker's permission regardless, which this models correctly). No card in the pool changes control of a hideaway land.",
    },
    // 702.76 Prowl
    {
        id: "prowl",
        name: "Prowl",
        kind: "keyword-ability",
        cr: "702.76",
        status: "planned",
    },
    // 702.77 Reinforce
    {
        id: "reinforce",
        name: "Reinforce",
        kind: "keyword-ability",
        cr: "702.77",
        status: "planned",
    },
    // 702.78 Conspire
    {
        id: "conspire",
        name: "Conspire",
        kind: "keyword-ability",
        cr: "702.78",
        status: "implemented",
        enforcement: requiresFields("kickers"),
        binding:
            'staticAbilities "conspire" + kickers[] entry conspireCost() (cards/abilities/conspire.ts, ADDITIONAL_COST_KEYWORDS row castCopyTrigger:true) + collectCastTriggers/resolveCastCopyTrigger (gre/state.ts, ADR 0052)',
        note: 'CR 702.78a is two abilities. The COST half is an optional kickers[] entry with a permanent leg of action "tap": two untapped creatures, the colour clause bound to the cast spell at pricing time (sharesColorWithCastSpell), paid through the cast\'s permanent-cost selection and never a kick. The TRIGGER half is the cast-copy trigger with a count of 1, put on the stack only when the entry was paid (CR 603.4). CR 702.78b is the per-id record: each instance its own entry and its own trigger.',
    },
    // 702.79 Persist (issue #1372) — a trigger on the live keyword multiset
    // (`convex/cards/abilities/returnWithCounter.ts`), printed or granted.
    {
        id: "persist",
        name: "Persist",
        kind: "keyword-ability",
        cr: "702.79",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "persist",
        note: "Issue #1372 — CR 702.79a is a TRIGGERED ability derived from the live layer-6 `staticAbilities` multiset (`liveKeywordTriggers.ts`), because a grant can carry it; the look-back reads the multiset it left with (`keywordsAtLeave`, CR 603.10a). The card declares only the string. Fully declarative (ADR 0045): a self `leftTrigger` on PERMANENT_LEFT with `toZone: \"graveyard\"` — the rule says \"this PERMANENT is put into a graveyard from the battlefield\", so the trigger is NOT narrowed to CREATURE_DIED (a persist creature made a noncreature still persists). Intervening-if (CR 603.4) reads the event's `countersBeforeLeave` last known information (CR 603.10a), snapshotted in the departure funnel `removePermanentTo` before the CR 122.2 counter strip — never the graveyard card, a new object with no counters (CR 400.7), which would loop forever. CR 704.8: `checkCounterAnnihilationSBA` (CR 704.5q) runs AFTER the same pass's zone-change SBAs, so a permanent dying in the batch that annihilated its counters keeps the -1/-1 counter in its LKI and does not persist; a counter annihilated in an EARLIER check is gone and it persists again (the Kitchen Finks loop). Body: one `moveZone $source graveyard → battlefield` with `entersWithCounters: { \"-1/-1\": 1 }` — the counter is given AS it enters (CR 122.6 / 614.1c) through the entry funnel's effect-counter slot (`stageReanimatedOnBattlefield`'s `entryCounters`, issue #3814), before PERMANENT_ENTERED, and rides an as-enters park (`StagedEntry.entryCounters`). Owner's control is the reanimation branch's default (CR 108.3); the trigger's controller is the last controller (CR 603.3a). A token never returns (CR 111.7, `returnToBattlefield` guard); a card gone from the graveyard is not found (CR 400.7). Multiple instances (printed plus granted) each trigger, and the second finds no card (CR 400.7). NOT covered: an AURA with persist (the Aura branch of `returnToBattlefield` does not thread entry counters; no such card in the pool).",
    },
    // 702.80 Wither
    {
        id: "wither",
        name: "Wither",
        kind: "keyword-ability",
        cr: "702.80",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "wither",
        note: "markInfectWitherDamage (gre/state.ts) at every damage sink — combat (applyOneCombatDamage, phases.ts) and non-combat (SpellContext.dealDamage) — diverts damage to a CREATURE into -1/-1 counters (addCounterToCard) instead of marked damage. Creature-only half of CR 702.90/infect's shared permanent-branch change; a 0-toughness death from the counters is the existing getEffectiveToughness<=0 SBA (sba.ts), not a new lethal-damage path.",
    },
    // 702.81 Retrace
    {
        id: "retrace",
        name: "Retrace",
        kind: "keyword-ability",
        cr: "702.81",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "convex/gre/retrace.ts",
        note: 'Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op). CR 702.81a is the whole keyword — the retrace section has exactly one subrule: "You may cast this card from your graveyard by discarding a land card as an additional cost to cast it." convex/gre/retrace.ts holds RETRACE_COST_LEGS (the shared CostLegs hand leg { action: "discard", requirements: [{ filter: { type: "Land" }, count: 1 }] }, ADR 0079), hasPrintedRetrace (the ordinary staticAbilities: ["retrace"] keyword channel), collectRetraceGrants (the SINGLE producer sweep over the one RetraceGrant shape — cardTypes + duringYourTurnOnly, both fail-closed — from TWO producers: EmblemDefinition.grantsRetraceToOwnGraveyard on a command-zone emblem (an emblem is not a permanent, CR 114.1, so the battlefield scan every other graveyard-cast grant uses cannot see it) and CardDefinition.grantsRetraceToOwnGraveyard on a permanent its controller controls (Six, MH3, issue #2377: "During your turn, nonland permanent cards in your graveyard have retrace"), read live off that player\'s battlefield), hasRetrace, findRetraceCastable and canPayRetraceDiscard. Wired at: getLegalActions (gre/rules.ts, last graveyard branch — every other graveyard mechanism is cheaper for the caster, so a card qualifying for two takes the other), locateCastSource + castExtraHandCostLegs (the single authority feeding buildCastHandCostChoice\'s now-REQUIRED extraLegs at every cast-commit path) + graveyardCastStackFlags (convex/game.ts), projectGraveyardCard castKind: "retrace" (convex/gameProjections.ts), GraveyardFlashbackButton label/tooltip (src/components/board/graveyard-flashback-button.tsx), and enumerateMoves\' graveyard cast loop (gre/moves.ts). DIVERGENCE FROM FLASHBACK: CR 702.81a never exiles, so graveyardCastStackFlags sets castFromGraveyard WITHOUT exileOnResolve and a retraced instant/sorcery returns to the graveyard as it finishes resolving (CR 608.2m) — recastable for as long as lands remain to discard, which is also what bounds the loop. No printed-retrace card is in the pool; the exposures are Wrenn and Six\'s −7 emblem (convex/cards/emblems.ts) and Six\'s battlefield grant (convex/cards/sets/mh3/green.cards.ts).',
    },
    // 702.82 Devour
    {
        id: "devour",
        name: "Devour",
        kind: "keyword-ability",
        cr: "702.82",
        status: "planned",
    },
    // 702.83 Exalted
    {
        id: "exalted",
        name: "Exalted",
        kind: "keyword-ability",
        cr: "702.83",
        status: "implemented",
        enforcement: expandedBy("expandKeywordTriggers", "triggeredAbilities"),
        // Expanded from the bare `staticAbilities: ["exalted"]` string at the
        // `getDefinition` seam (convex/cards/abilities/keywordTriggers.ts,
        // issue #699): injects a CR 702.83a triggered ability — whenever a
        // creature its controller controls attacks alone (ATTACKERS_DECLARED
        // with a single attacker), that lone attacker gets +1/+1 until end of
        // turn (pump Op, `{ ref: "$event.soleAttacker" }`, CR 613.4c).
        binding: "exalted",
        note: 'A static grant (Sublime Archangel) expands to a `triggered-grant` beside the keyword grant, one entry per grant, so a printed and a granted instance each trigger (CR 603.2). A one-shot "gains exalted" stays quarantined as `ungrantable-keyword`.',
    },
    // 702.84 Unearth
    {
        id: "unearth",
        name: "Unearth",
        kind: "keyword-ability",
        cr: "702.84",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        binding: "convex/cards/abilities/unearth.ts",
        note: 'Graveyard-activation capability, NOT an Effect Script Op (issue #8165). CR 702.84a: "[Cost]: Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step. If it would leave the battlefield, exile it instead of putting it anywhere else. Activate only as a sorcery." Declared by the `unearthAbility(cost)` factory over `activateFromGraveyard` + `sorcerySpeedOnly` and four Ops: `moveZone from: "graveyard"` (binding the returned object, so a card that left the graveyard in response gets none of the rest), indefinite `grantAbility haste`, `exileOnLeave` and a next-end-step `delayedTrigger`. The "Unearth [mana cost]" keyword line lowers through the same factory; a non-mana cost ("Unearth—Pay eight {E}") stays refused by the shared cost parameter.',
    },
    // 702.85 Cascade
    {
        id: "cascade",
        name: "Cascade",
        kind: "keyword-ability",
        cr: "702.85",
        status: "implemented",
        enforcement: expandedBy("expandCascade", "triggeredAbilities"),
        // Issue #3216 — "cascade" is a TRIGGERED ability (CR 702.85a), not a
        // static one, and it is expanded IMPLICITLY from the bare
        // `staticAbilities` string at the `getDefinition` seam
        // (`expandCascade`, chained in `convex/cards/registry.ts` alongside
        // `expandHideaway` / `expandAnnihilator` / `expandKeywordTriggers`,
        // ADR 0054). A card declares ONLY the string; the seam injects the
        // CR 702.85a cast trigger, so the keyword can never be printed with
        // nothing enforcing it (the deathtouch/hexproof shape Guard A catches)
        // and the trigger can never be declared without the keyword.
        //
        // The trigger is a `spellCastTrigger({ scope: "self" })`, so it carries
        // `functionsFromStack` and is collected by `collectSelfCastTriggers`
        // (CR 603.6e) — the only sweep that can see a trigger whose source is
        // the spell being announced — and lands ABOVE that spell, which is why
        // the free spell resolves FIRST (CR 603.3b).
        //
        // Its body is the single `cascade` Op (fully declarative, ADR 0045 —
        // no `resolve()`), whose registry row carries the rules-level
        // derivation: the live mana-value threshold, the `matchesCardFilter`
        // walk, the face-up CR 406.3 exile, the shared
        // `runCastDuringResolution` offer and the seeded-PRNG random bottom.
        //
        // CR 702.85c (multiple instances trigger separately) is the reason
        // `expandCascade` counts EVERY matching `staticAbilities` entry rather
        // than the first, the `expandAnnihilator` shape — two instances inject
        // two abilities with DISTINCT ids and the collector pushes one stack
        // object per ability.
        //
        // OUT OF SCOPE (issue #3216): CR 702.85b's "as you cascade" riders —
        // no card in the pool prints one, and the rider is a permission granted
        // by a SEPARATE permanent, not part of the keyword.
        binding: "cascade",
    },
    // 702.86 Annihilator
    {
        id: "annihilator",
        name: "Annihilator",
        kind: "keyword-ability",
        cr: "702.86",
        status: "implemented",
        enforcement: expandedBy("expandAnnihilator", "triggeredAbilities"),
        bindingPattern: /^annihilator \d+$/,
        binding: "convex/cards/abilities/annihilator.ts expandAnnihilator",
        note: 'Issue #2295 — "annihilator N" is a TRIGGERED ability (CR 702.86a), expanded IMPLICITLY from the `staticAbilities` string at the `getDefinition` seam (`expandAnnihilator`, chained in `convex/cards/registry.ts` alongside `expandHideaway` / `expandKeywordTriggers` / `expandFadingVanishing` / `expandChapterAbilities`, ADR 0054). A card declares ONLY the string; the seam injects the CR 702.86a attack trigger, so the keyword can never be printed with nothing enforcing it (the deathtouch/hexproof shape Guard A catches) and the trigger can never be declared without the keyword (the string is the expansion\'s only input). Fully declarative (DSL-first, ADR 0045) — no `resolve()`: the injected trigger is an `ATTACKERS_DECLARED` (CR 508.1) ability whose body is the shipped Portal to Phyrexia composition, `choice(kind: "sacrifice-permanents", player: "opponent", zone: "battlefield", count: N)` feeding `sacrifice(permanents: { ref })`. NO `filter` on the choice — CR 702.86a is "N permanents", any type, the defending player\'s choice; a filter-less battlefield choice offers every permanent that player controls (`choiceCandidates` → `getBattlefieldIds(owner, undefined)`), and `pendingChoiceSubmit` still gates every pick on membership in that player\'s battlefield, so widening is not fail-open. TIMING: the trigger goes on the stack during the declare-attackers step and therefore resolves BEFORE blockers are declared (CR 509.1); it is independent of its source thereafter (a blocked or removed attacker does not change it). CR 608.2b: `count` clamps to however many permanents the defending player controls, and zero permanents raises no choice at all — the binding stays uncaptured, `sacrifice` skips, the trigger is a clean no-op with nothing suspended. CR 702.86b (multiple instances each trigger separately) is why the expansion counts EVERY matching `staticAbilities` entry rather than the first: two instances inject two abilities with DISTINCT ids, and `gre/triggers.ts`\'s scan pushes one stack object per ability. That is deliberately the opposite of the one-Oracle-line dedup standard (`triggerDedup.test.ts` only flags same-`oracleText` triggers on DISTINCT scalar events, so duplicate instances are outside its net by construction). DEFENDING PLAYER: 2-player only (CLAUDE.md § Out of Scope), so it is exactly the trigger controller\'s single opponent — the bare `player: "opponent"` ref; no multiplayer defending-player resolver is built. BOT: the forced sacrifice rides the existing `sacrifice-permanents` branch of `chooseResolution` (src/lib/ai/brain.ts — `worstFirst`, exhaustive over `PendingChoiceKind` behind `assertNever`, so it can never freeze) with candidates from `bot-view.ts`\'s battlefield branch, which offers the WHOLE battlefield when the choice carries no filter. NOT covered (no card in the pool demands it): granting annihilator to another creature — that is the `triggeredGrantTemplates: [annihilatorTrigger(N)]` shape Rapid Fire uses for rampage, not a string grant.',
    },
    // 702.87 Level Up
    {
        id: "level-up",
        name: "Level Up",
        kind: "keyword-ability",
        cr: "702.87",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        binding: "convex/cards/abilities/levelUp.ts",
        note: 'shared factory convex/cards/abilities/levelUp.ts, covering the keyword ability AND the leveler LEVEL symbols it is always printed with (CR 711.2), so a second leveler card is a card-file edit and no engine change. levelUpAbility() builds CR 702.87a\'s "[Cost]: Put a level counter on this permanent. Activate only as a sorcery." — the already-exercised `counters` Op (action "add", counter type "level", target $source, issue #841) behind `sorcerySpeedOnly: true`, which gre/moves.ts (bot Move enumeration), gre/ai/abilityTiming.ts and src/lib/card-utils.ts (the client activation gate) already honour; CR 711.4 makes the ability level-independent, so it carries no canActivate. levelBandStatics() builds each LEVEL symbol as a layer-7b `pt-set` (CR 613.4b — "base power and toughness [P/T]") plus one layer-6 `keyword-grant` per granted ability (CR 613.1f), both applying to the source itself and both gated on ctx.getCounterCount(target, "level") being in the band\'s [N1, N2] range (open-ended for the CR 711.2b "N3+" band). The keyword-grants declare `dependsOnCounters: true` (CR 613.5, issue #1711) — a materialized kind would otherwise freeze at the level the permanent entered with. CR 711.5/711.6 (below N1, and in every zone but the battlefield, the card has its uppermost printed P/T) needs nothing: that is the definition\'s own power/toughness, so the sub-N1 band is expressed by omission. No new Op and no new StaticEffect kind. Used by Hexdrinker (mh1/green.ts), whose LEVEL 8+ band is what brought permanent-scoped "protection from everything" (CR 702.16j) into gre/protection.ts.',
    },
    // 702.88 Rebound
    {
        id: "rebound",
        name: "Rebound",
        kind: "keyword-ability",
        cr: "702.88",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "convex/gre/rebound.ts",
        note: "Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op), the twin of Flashback/Madness: convex/gre/rebound.ts (hasRebound / markReboundExiled / openReboundCastWindow / declineRebound) + CardInstanceState.reboundExiled. finalizeSpellResolution (state.ts) exiles a resolving spell that has rebound AND was cast from hand (StackItem.reboundFromHand, stamped at cast-commit by reboundCastStackFlags in game.ts) instead of graveyarding it (CR 702.88a), and schedules a caster-scoped next-upkeep DelayedTriggerInstance (reboundCardInstanceId). fireDelayedTriggers (phases.ts) builds a reflexive Cast/Decline StackItem (buildReboundReflexiveTrigger, triggers.ts — mirrors buildMadnessReflexiveTrigger) instead of running an Effect Script; resolveTopOfStack resolves it by opening the caster's single cast window (openReboundCastWindow sets castableFromExileBy + castFromExileWithoutPayingManaCost + raises a BLOCKING `rebound-cast` pending choice — Cast/Decline, sharing the Madness Model A plumbing). Accept: the client fires the ordinary announceCast on the exiled card (castRawManaCost's existing free-cast-waiver branch waives the mana cost); the exile recast has castFromZone === 'exile' so the from-hand gate never re-stamps reboundFromHand, AND finalizeSpellResolution deletes the flag off the card the instant it consumes it (the SAME object is re-pushed onto the stack by the recast, so a stale flag would silently re-trigger the redirect) — no second rebound (CR 702.88a) — and it resolves to the graveyard normally. Decline: submitReboundDecline → declineRebound leaves the card in exile permanently (CR 702.88c). The vs-AI bot always declines (brain.ts / submit-rebound-decline), mirroring Madness's minimal policy. Used by Ephemerate (mh1/white.ts).",
    },
    // 702.89 Umbra Armor
    {
        id: "umbra-armor",
        name: "Umbra Armor",
        kind: "keyword-ability",
        cr: "702.89",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "umbra armor",
        note: "Keyword on the Aura, read live by umbraArmorAurasOf (gre/umbraArmor.ts). Each such Aura is a destroy-shield candidate of the destroyed permanent's replacement set (gre/replacements.ts), after indestructible (CR 702.12b: nothing would be destroyed) and beside regeneration; applyUmbraArmor (state.ts) removes all marked damage and the deathtouch mark, destroys the Aura through destroyWithReplacements, keeps the permanent. Every destroy reaches it: Effect Script, destroyAll, lethal and deathtouch SBAs, combat. A mass destroy walks hosts before attachments (attachmentsLast) so an Aura destroyed by the same event still saves its host. Beside another applicable replacement, the permanent's controller chooses (CR 616.1, ADR 0190) inside a unit of work.",
    },
    // 702.90 Infect
    {
        id: "infect",
        name: "Infect",
        kind: "keyword-ability",
        cr: "702.90",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "infect",
        note: "markInfectWitherDamage (creature half, shared with wither) + markInfectPoisonDamage (player half — PlayerState.poisonCounters) in gre/state.ts, wired at every damage sink — combat (applyOneCombatDamage, phases.ts) and non-combat (SpellContext.dealDamage). CR 702.90c: infect damage is still 'damage' for every other purpose (deathtouch, lifelink, damage-dealt tallies), so those callers are unaffected — only the life-loss/damage-marking step is diverted. 10-poison loss is the existing SBA (sba.ts).",
    },
    // 702.91 Battle Cry
    {
        id: "battle-cry",
        name: "Battle Cry",
        kind: "keyword-ability",
        cr: "702.91",
        status: "implemented",
        enforcement: READS_STRING,
        // A triggered ability (CR 702.91a) derived from the live layer-6
        // `staticAbilities` multiset (`liveKeywordTriggers.ts`), because a
        // grant can carry it (Reckless Pyrosurfer's "gains battle cry until end
        // of turn", a static "have battle cry"); each occurrence is one
        // CR 702.91b instance and triggers separately. Fully declarative
        // (DSL-first, ADR 0045): `BATTLE_CRY_TRIGGER` (`battleCry.ts`) is an
        // `attacksTrigger` (ATTACKERS_DECLARED, CR 508.1m) with `scope: "self"`,
        // body `forEach { set: "permanents", filter: { type: "Creature",
        // isAttacking: true }, controller: "controller", excludeSource: true }`
        // → `pump` +1/+0 until end of turn (CR 613.4c). `excludeSource` is what
        // makes it "each OTHER attacking creature"; the controller scope is
        // redundant under CR 508.1a and kept so the selector fails closed. The
        // member set freezes when the TRIGGER RESOLVES (CR 608.2h), so a
        // creature put onto the battlefield attacking in response is pumped and
        // one entering after resolution is not. The Bot prices it in
        // `KEYWORD_BONUS` (`gre/creatureBody.ts`): no definition carries the
        // script any more.
        binding: "battle cry",
    },
    // 702.92 Living Weapon (issue #1340) — a self-ETB triggered ability
    // (CR 702.92a) built from two ALREADY-CENSUSED Ops, no new engine
    // capability: `createToken` (the shared 0/0 black Phyrexian Germ spec,
    // `sharedTokens.ts`) with a `bind`, then the generic `attach` Op
    // (CR 701.3, ADR 0065's unified attachment model) reading that binding
    // back — the same createToken→attach chain Cori-Steel Cutter already
    // exercises. Built by the `livingWeapon()` factory
    // (`abilities/equipment.ts`). First cards: Batterskull (nph/colorless.cards.ts),
    // Kaldra Compleat + Nettlecyst (mh2/colorless.cards.ts). A compiled card
    // declares only the bare string: `expandEquipmentAttachTokens` builds the
    // trigger from it at the getDefinition seam (issue #12103), as it does for
    // For Mirrodin! and Job select.
    {
        id: "living-weapon",
        name: "Living Weapon",
        kind: "keyword-ability",
        cr: "702.92",
        status: "implemented",
        enforcement: expandedBy(
            "expandEquipmentAttachTokens",
            "triggeredAbilities"
        ),
        binding:
            "livingWeapon() self-ETB enteredTrigger — createToken (PHYREXIAN_GERM_TOKEN, bind) + attach Op (ADR 0065)",
    },
    // 702.93 Undying (issue #3997) — a trigger on the live keyword multiset
    // (`convex/cards/abilities/returnWithCounter.ts`), printed or granted, the
    // same trigger as persist with another counter kind.
    {
        id: "undying",
        name: "Undying",
        kind: "keyword-ability",
        cr: "702.93",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "undying",
        note: "Issue #3997 — CR 702.93a is persist's sentence (CR 702.79a) with a +1/+1 counter in both places, so both keywords share `returnWithCounterTrigger` and differ only in the counter kind: read the persist row for the trigger (a self `leftTrigger` to the graveyard, so a noncreature permanent returns too), the CR 603.4 intervening-if on `countersBeforeLeave` (CR 603.10a) and the `moveZone` with `entersWithCounters` (CR 122.6). CR 704.8's own example is Young Wolf: a +1/+1 counter annihilated in the same SBA check that kills it is still in the snapshot, so it does not return. A permanent with BOTH keywords carries both ids and checks each against its own counter kind. NOT covered, as for persist: an AURA with undying (no such card in the pool).",
    },
    // 702.94 Miracle
    {
        id: "miracle",
        name: "Miracle",
        kind: "keyword-ability",
        cr: "702.94",
        status: "implemented",
        enforcement: requiresFields("miracle"),
        binding: "convex/gre/miracle.ts",
        note: "Keyword-cast capability (engine infra, NOT an Effect Script Op). CR 702.94a: the miracle cost is `CardDefinition.miracle` (compiled from a `Miracle {cost}` keyword line); its presence opens the REVEAL WINDOW at the draw itself: whenever a draw commits and the card it put into hand is the drawing player's first card this turn (`PlayerState.drawnThisTurn[0]`, `miracleRevealCandidate`), a `miracle-reveal` Pending Choice is raised for them BEFORE the drawing effect draws again. Never a CARD_DRAWN trigger (it would resolve after \"draw two cards\" showed the second card). Two shapes, one kind, one `submitMiracleReveal` mutation (`applyMiracleRevealSubmit`): the DSL `draw` Op raises it stack-coupled (`SpellContext.requestMiracleReveal`) and resumes at the next card; the turn-based draw step, the Aladdin's Lamp draw-look draws, the declined Zur's Weirding draw and the synchronous `drawCards` primitive raise it STACKLESS (`offerStacklessMiracleReveal`; `isStacklessMiracleReveal` exempts it from resolution suspension, and `processPendingActionTriggers` holds the draw's events until it is answered so the linked trigger joins the same APNAP batch). The choice is a PRIVATE CHOICE (`PendingChoice.privateToChooser`): `projectPublicState` drops it for a viewer who cannot act for its chooser (`viewerMayActForChooser` — in solo the projected viewer follows the head chooser, so the seat that owes it always receives it). Revealing (`revealForMiracle`) grants every player knowledge of the card (CR 702.94b needs no state: knowledge is never revoked) and emits the dedicated MIRACLE_REVEALED event, which only this module emits, so no other reveal fires the linked ability (CR 603.11). `collectTriggers` turns it into the linked triggered ability (`buildMiracleTrigger`, an inline-body trigger controlled by the owner, both players get priority): its body is the shared `castDuringResolution` Op with `source: \"hand\"` and `alternativeCost` = the miracle cost, paid through `castChosenSpell`'s third payment mode (cost modifiers applied, CR 601.2f; auto-tap via `planResolutionCastPayment`), cast during resolution and outside priority (CR 608.2g), so a sorcery's own timing (CR 307.1) never applies and a revealed sorcery is cast on an opponent's turn. Declined or no longer in hand: an ordinary card. The Bot reveals iff it would cast (miracle cost payable now AND a creature, or a spell script valued positive on the current board — `miracleRevealCandidates`). X in a miracle cost (Entreat the Angels) is refused by the grammar rule. Used by Metamorphosis Fanatic, Devastation Tide.",
    },
    // 702.95 Soulbond
    {
        id: "soulbond",
        name: "Soulbond",
        kind: "keyword-ability",
        cr: "702.95",
        status: "planned",
    },
    // 702.96 Overload
    {
        id: "overload",
        name: "Overload",
        kind: "keyword-ability",
        cr: "702.96",
        status: "implemented",
        enforcement: requiresFields("overload"),
        binding: "convex/gre/overload.ts (CardDefinition.overload)",
        note: 'CR 702.96a — two static abilities functioning while the spell is on the stack: "You may choose to pay [cost] rather than pay this spell\'s mana cost", and "If you chose to pay this spell\'s overload cost, change its text by replacing all instances of the word \'target\' with the word \'each.\'" Issue #3215. Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op), declared as `CardDefinition.overload: AlternativeCost` — a dedicated field like `evoke`/`dash`/`bestow`, so the chosen cost is IDENTIFIABLE by reference at cast commit (`isOverloadAlternativeCost`). The COST half is ordinary CR 118.9 infra (702.96a defers to 601.2b and 601.2f–h in so many words), so `getAlternativeCost` / `affordableAlternativeCosts` resolve it and cost increases/reductions apply to the OVERLOAD cost through the same `applyCostModifiers` pass every other alternative cost uses. The TEXT-CHANGING half (702.96c, a rule-612 effect) needed no rewriting machinery: a spell\'s "text" here is its Effect Script, and the script already had one construct meaning "every object this spell is affecting" — `forEach { set: "targets" }` (issue #1083) — so an overload card ships ONE script and the modes differ only in what `SpellContext.targets` CONTAINS. `castAdjustedTargetRequirement` returns undefined for an overload cast (702.96b — "that spell won\'t require any targets"), so no target is announced, `StackItem.targets` stays empty and the CR 608.2b legality gate treats the spell as untargeted: it cannot fizzle and cannot be countered by "counter target spell that targets…". At resolution `buildSpellContext` swaps in `overloadAffectedTargets`, which re-scans the card\'s own printed `targetRequirement` through `getLegalTargets` with `ignoreTargetingRestrictions` — keeping every INTRINSIC filter ("each creature you don\'t control") and dropping protection (702.16b), permanent guards including hexproof (702.11b) and shroud (702.18), which is 702.96b\'s "may affect objects that couldn\'t be chosen as legal targets". One scan, so the sweep can never disagree with the targets the same card offers in its printed mode (ADR 0068). `CardInstanceState.overloaded` is the marker, stamped at the three no-target commit paths in game.ts and by the `gre/castMode.ts` census inside both search executors; `enumerateMoves` offers the overload cast beside the printed one (`targets: []`, the morph shape) so the tree chooses on the resulting board rather than on price. `validateEffectScript` refuses an overload card that reaches its objects through a fixed `{ target: n }` slot — that would read only the first swept object. Used by Damn (mh2) and Winds of Abandon (mh1).',
    },
    // 702.97 Scavenge
    {
        id: "scavenge",
        name: "Scavenge",
        kind: "keyword-ability",
        cr: "702.97",
        status: "planned",
    },
    // 702.98 Unleash (issue #3998) — the "may" half expanded from the bare
    // `staticAbilities: ["unleash"]` string at the `getDefinition` seam
    // (`expandUnleash`, `convex/cards/abilities/unleash.ts`, ADR 0054).
    {
        id: "unleash",
        name: "Unleash",
        kind: "keyword-ability",
        cr: "702.98",
        status: "implemented",
        enforcement: expandedBy("expandUnleash", "entersWith"),
        binding: "unleash",
        note: 'CR 702.98a — two static abilities. "You may have this permanent enter with an additional +1/+1 counter" is a replacement (CR 614.1c), so `expandUnleash` declares it as a `mayEnterWithCounters` as-enters choice: a copy owes it through the copied definition (CR 707.2), every entry path shares `applyEntersWithCounters`, and an ability-loss effect removes the offer and the counter (CR 613.1f). "This permanent can\'t block as long as it has a +1/+1 counter on it" is read by `validateBlockerEligibility` off the instance\'s keyword and counters, for a counter from any source. Definition-level for the first half, so `isDefinitionLevelKeyword` quarantines a compiled grant of unleash.',
    },
    // 702.99 Cipher
    {
        id: "cipher",
        name: "Cipher",
        kind: "keyword-ability",
        cr: "702.99",
        status: "implemented",
        enforcement: expandedBy("expandCipher", "effects"),
        binding: "expandCipher",
        note: "CR 702.99a represents two abilities. The spell ability is the last step of the script: `expandCipher` (`getDefinition` seam, ADR 0054) appends an `if` on `spellRepresentedByCard` holding an optional `choice` of a creature you control and `exileSelf { encodedOn }`, so a countered or fizzled spell encodes nothing and a copy is asked nothing (CR 707.10a). `exileSelf` stamps `encodedOn` on the card (CR 702.99b), and `finalizeSpellResolution` exiles it ahead of every redirect of a card going to a graveyard. The static ability functions from exile, and `gre/cipher.ts` owns it: the combat damage event names the encoded cards (`encodedCardIds`, read while the creature is on the battlefield, CR 603.2), so a creature killed by the same damage still fires (CR 113.7a), and a CR 613.1f loss later than the encoding fires nothing while the card stays encoded. `collectTriggers` builds one inline trigger per card, controlled by the creature's controller, whose body is `castDuringResolution { free, asCopy }` (CR 707.12): the copy is owned by the caster (CR 112.2a), becomes a spell copy at the cast choke point (`onCardCopyCast`), and ceases to exist if not cast (CR 704.5e, `checkCardCopySBA`). CR 702.99c: the link names the instance, so it survives a change of controller or of creature-ness; it ends when the card leaves exile (`moveCard`, `removeFromZone`) or at a same-id return (`clearExileLinksToEnteringSource`). Wire: the card pins to its creature through `exiledByPermanentId`. Bot: `playableExileCards` prices an encoded card as held by the creature's controller, so the search prefers encoding over the graveyard. Definition-level, so `isDefinitionLevelKeyword` quarantines a compiled grant of cipher.",
    },
    // 702.100 Evolve (issue #4001) — expanded from the bare
    // `staticAbilities: ["evolve"]` string at the `getDefinition` seam
    // (`expandKeywordTriggers`, `convex/cards/abilities/evolve.ts`, ADR 0054).
    {
        id: "evolve",
        name: "Evolve",
        kind: "keyword-ability",
        cr: "702.100",
        status: "implemented",
        enforcement: expandedBy("expandKeywordTriggers", "triggeredAbilities"),
        binding: "evolve",
        note: "Issue #4001 — CR 702.100a compares the entering creature to the source as the ability triggers and again as it resolves (CR 603.4), through the layers on both sides, reading the entering creature's last known information if it has left (CR 608.2h). CR 702.100b is `evolvedTrigger`, read off `COUNTER_ADDED.byTriggeredAbilityId`; CR 702.100c fails the comparison for a noncreature source and CR 208.3 for an entrant that is no longer a creature; CR 702.100d is one injected trigger per declared instance.",
    },
    // 702.101 Extort (issue #4002) — expanded from the bare
    // `staticAbilities: ["extort"]` string at the `getDefinition` seam
    // (`expandExtort`, `convex/cards/abilities/extort.ts`, ADR 0054).
    {
        id: "extort",
        name: "Extort",
        kind: "keyword-ability",
        cr: "702.101",
        status: "implemented",
        enforcement: expandedBy("expandExtort", "triggeredAbilities"),
        binding: "extort",
        note: 'CR 702.101a is one spell-cast trigger: a `mayPay` of {W/B}, then a `loseLife` whose `bindLost` feeds the `gainLife`, since "the total life lost this way" is what a CR 614 replacement left of the loss. A static grant (Pontiff of Blight) expands to a `triggered-grant` beside the keyword grant, one entry per grant, which is what makes CR 702.101b hold: each instance triggers separately. A one-shot "gains extort" stays quarantined as `ungrantable-keyword`.',
    },
    // 702.102 Fuse
    {
        id: "fuse",
        name: "Fuse",
        kind: "keyword-ability",
        cr: "702.102",
        status: "implemented",
        enforcement: requiresFields("splitHalves"),
        binding: "convex/cards/fusedSplit.ts",
        note: "CR 702.102a-d: a split card whose `staticAbilities` carries `fuse` registers a THIRD twin beside its halves, the fused split spell (`${id}#fused`): the combined name, the union of the type lines, the summed cost (702.102b/c), the left half's target group then the right half's, and the left half's Effect Script followed by the right half's with its target slots shifted past the left half's (702.102d). It is offered as a third split cast option (`split-fused:`) only while the card is in a hand (702.102a, `fusedCastZoneAllowed`), so every cast surface — timing, affordability, the target walk, the Bot's enumerator, the client picker — reads it through the cast-mode census. Halves whose scripts cannot be concatenated positionally (a variable left target count before a targeting right half, a whole-target-set sweep beside the other half's targets, a reserved `$target<N>` read on the right half) build no fused twin; a binding name both halves declare is renamed on the right half (`$fusedRight`), and the compiler refuses those cards under `fusedSplitShapeRefusal`'s reason.",
    },
    // 702.103 Bestow
    {
        id: "bestow",
        name: "Bestow",
        kind: "keyword-ability",
        cr: "702.103",
        status: "implemented",
        enforcement: requiresFields("bestow"),
        binding: "convex/gre/bestow.ts",
        note: "Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op), issue #2388 — and the FIRST cast mode in this engine that changes the SPELL'S OWN CHARACTERISTICS rather than only its cost. The COST half reuses the CR 118.9 alternative-cost machinery verbatim, because 702.103a says to (\"casting a spell using its bestow ability follows the rules for paying alternative costs\"): CardDefinition.bestow is an AlternativeCost in its own dedicated field, the evoke/dash shape, resolved by getAlternativeCost / affordableAlternativeCosts (convex/gre/alternativeCost.ts) and selected through announceCast's existing alternativeCostId arg, so the client's AltCostPicker, the mana-payment park and the deferred commit all work unchanged. The CHARACTERISTIC half is convex/gre/bestow.ts and is what is new. (a) THE CHARACTERISTIC CHANGE IS A CR 613 LAYER-4 CONTINUOUS EFFECT (ADR 0084, issue #2073), not a stored rewrite: cards/abilities/bestow.ts expands the `bestow` field at the getDefinition seam (ADR 0054, the expandHideaway / expandFadingVanishing chain) into two SELF-APPLYING layer-4 static effects — `type-remove` Creature plus `subtype-set` Aura, giving `Enchantment — Aura` per CR 205.1a's \"the new card type(s) replaces any existing card types … the new subtype(s) replaces any existing subtypes\" — each gated by an `applies` predicate reading the live `bestowed` marker. Bestow's type change comes from an ABILITY (CR 702.103a), so CR 613.1 requires it be recomputed at every read; it is NOT a copiable-value change, which is why face-down (ADR 0013) and transform (ADR 0067), both of which DO mutate stored characteristics, are not precedents for it. Because CR 613.1 governs OBJECTS and a bestowed spell is an Aura spell for the whole time it sits on the stack, gre/layers2to5.ts's derivation walks state.stack alongside the battlefields — collecting a stack object as its own source, and giving it the layer-3-to-5 answer with no layer-2 relocation, since layer 2's output is a battlefield placement a stack object has none of. The derivation MATERIALISES its answer onto types/subtypes, so every existing consult site (the CR 608.2b target filters, the `spellTypes` snapshot emitSpellCastEvent takes for \"whenever you cast a creature spell\", the client's) reads it with no edit. applyBestowCharacteristics is therefore only the MARKER, the CR 208.3 P/T clear and the grantedEnchantRestriction stamp for the gained enchant creature, so every CR 303.4c / 704.5m legality site reads it through resolveEnchantRestriction with no bestow-specific code; ceasing to be bestowed clears one flag and the printed line comes back from the derivation, with no restore-from-definition routine to drift from the card. cards/registry.ts's layer-2-to-5 precheck reads the `bestow` field directly because it indexes the RAW definition and the expansion runs after it — the same stale-FALSE hazard compiledStaticEffects has, and a miss there drops every bestow card from the layer-4 walk. (b) At announcement castAdjustedTargetRequirement swaps in the \"enchant creature\" TargetRequirement, the same cast-time requirement replacement Kicker's own CardDefinition.kickedTargetRequirement performs (CR 702.33). (c) CR 702.103e / 608.3b: a bestowed Aura spell whose target is illegal does NOT fizzle — it ceases to be bestowed and keeps resolving as a creature spell, handled at BOTH legality gates (targetLegalityGate for the CR 608.2b cases, finalizeSpellResolution for the aura-host-only ones). (d) CR 702.103f: a bestowed Aura that becomes unattached or is attached to an illegal object reverts to a creature IN PLACE instead of being put into its owner's graveyard — the explicit exception to CR 704.5m, implemented inside checkAuraAttachmentSBA off the verdict that sweep already computes, not as a parallel predicate. The revert itself is only the marker going away: the layer-4 effect stops applying and the object reads as its printed self again. (e) CardInstanceState.bestowed marks the object and rides stack→battlefield for free (a stack item IS its CardInstanceState, the escaped/evoked/dashed precedent); every CR 400.7 boundary calls revertBestow rather than deleting the flag, because the type line has to come back with it (resetStackTransientState, removePermanentTo, resetBattlefieldTransientState). Serialized as a boolean by compactCard/expandCard, which additionally re-clears power/toughness on expand (an explicit `undefined` does not survive JSON, so the definition fallback would restore the printed 1/1). Bot: the cast-spell Move grew an alternativeCostId and enumerateCastMoves emits a bestow variant with its own cost and its own target group (convex/gre/moves.ts); the search sandbox applies the same characteristic change before resolving, so a bestow line is valued as the attachment it is. Used by Springheart Nantuko (MH3). A second Bestow card needs only the `bestow` field. The Oracle grammar emits it from the \"Bestow [cost]\" line (`bestowRule`, `oracle/grammar/slots/keywordLine.ts`), one {X} pip included: CR 107.3a makes an X in an alternative cost the announced X.",
    },
    // 702.104 Tribute
    {
        id: "tribute",
        name: "Tribute",
        kind: "keyword-ability",
        cr: "702.104",
        status: "planned",
    },
    // 702.105 Dethrone
    {
        id: "dethrone",
        name: "Dethrone",
        kind: "keyword-ability",
        cr: "702.105",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "dethrone",
        note: "Issue #4008. convex/cards/abilities/dethrone.ts: a triggered keyword derived from the live layer-6 `staticAbilities` multiset (`liveKeywordTriggers.ts`), because a grant can carry it; each occurrence is one CR 702.105b instance. Reads `combat.attackTargets` and both life totals at ATTACKERS_DECLARED; the body is the shipped `counters` Op on `$source`.",
    },
    // 702.106 Hidden Agenda
    {
        id: "hidden-agenda",
        name: "Hidden Agenda",
        kind: "keyword-ability",
        cr: "702.106",
        status: "out-of-scope",
        note: "Conspiracy draft-matters mechanic, needs a face-down conspiracy-deck subsystem",
    },
    // 702.107 Outlast
    {
        id: "outlast",
        name: "Outlast",
        kind: "keyword-ability",
        cr: "702.107",
        status: "planned",
    },
    // 702.108 Prowess
    {
        id: "prowess",
        name: "Prowess",
        kind: "keyword-ability",
        cr: "702.108",
        status: "implemented",
        enforcement: expandedBy("expandKeywordTriggers", "triggeredAbilities"),
        // Expanded from the bare `staticAbilities: ["prowess"]` string at the
        // `getDefinition` seam (convex/cards/abilities/keywordTriggers.ts,
        // issue #699): injects a CR 702.108a triggered ability — whenever its
        // controller casts a noncreature spell (SPELL_CAST, scope "you",
        // filter excludeTypes "Creature"), this creature gets +1/+1 until end
        // of turn (pump Op on `$source`, CR 613.4c).
        binding: "prowess",
        note: 'A static grant (Bria, Riptide Rogue) expands to a `triggered-grant` beside the keyword grant, one entry per grant, which is what makes CR 702.108b hold: each instance triggers separately. A one-shot "gains prowess" stays quarantined as `ungrantable-keyword`.',
    },
    // 702.109 Dash
    {
        id: "dash",
        name: "Dash",
        kind: "keyword-ability",
        cr: "702.109",
        status: "implemented",
        enforcement: requiresFields("dash"),
        binding: "dash",
        note: 'CR 702.109a: "Dash [cost]" represents three abilities, two static abilities that function on the stack and one that functions on the battlefield (issue #13131; it is NOT an enters trigger): (1) "You may cast this card by paying [cost] rather than its mana cost" — `CardDefinition.dash` reuses the `AlternativeCost` shape (CR 118.9 already governs paying it), extended with a `mana` leg (`AlternativeCost.mana`) since Dash — unlike Gush/Evoke — is a mana-for-mana swap; `convex/gre/alternativeCost.ts`\'s `getAlternativeCost`/`affordableAlternativeCosts` resolve this field, and the cast-commit sites in `convex/game.ts` tag the resulting stack item `dashed: true` whenever the chosen alt cost === `def.dash` (compared by reference) — that flag rides onto the entering permanent for free (a stack item IS its CardInstanceState, the `escaped`/`evoked` precedent). The dash mana leg is routed through the SAME tap-lands payment machinery a printed cost uses, never silently zeroed; `convex/gre/rules.ts`\'s "cast" legality gate accounts for it too. (2) "If this spell\'s dash cost was paid, return the permanent this spell becomes to its owner\'s hand at the beginning of the next end step" — engine infra on the Warp seam (`convex/gre/warp.ts`, `scheduleDashReturn` / `applyDashReturn`): the delayed triggered ability is created as the permanent is put onto the battlefield (CR 608.3g), uses no stack until the end step, is controlled by the player who controlled the spell as it resolved (CR 603.7d), and affects only the same object (CR 400.7, the `dashed` marker). (3) "As long as this permanent\'s dash cost was paid, it has haste" — a conditional static, `dashCompiledStatics()` (`convex/cards/abilities/dash.ts`): a self `keyword-grant` gated on the `dash-cost-paid` condition, present from the instant of entry with no duration. A card adds `dash: {...}` and `compiledStaticEffects: dashCompiledStatics()` (Ragavan, Nimble Pilferer; Death-Greeter\'s Champion). ADR 0079 (issue #1933): the cost legs come from the shared `CostLegs` type in `convex/cards/types.ts` — one authority for both `AlternativeCost` (CR 118.9) and `MayPayCost` (CR 117.3a / 118.4). Legs are NESTED: `permanent: { action (return|sacrifice), filter, count }` (was the sibling `action`/`count`/`filter` trio on an alt cost, and `sacrifice: { filter, count }` on a may-pay), `hand: { action (exile|discard), requirements }` (was `handCost` / the filterless `discard`), `life` (was `payLife`), plus `mana` and `energy`. The mana-for-mana swap of Dash rides the shared `mana` leg.',
    },
    // 702.110 Exploit
    {
        id: "exploit",
        name: "Exploit",
        kind: "keyword-ability",
        cr: "702.110",
        status: "planned",
    },
    // 702.111 Menace
    {
        id: "menace",
        name: "Menace",
        kind: "keyword-ability",
        cr: "702.111",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "menace",
        note: "combat.ts — needs 2+ blockers",
    },
    // 702.112 Renown
    {
        id: "renown",
        name: "Renown",
        kind: "keyword-ability",
        cr: "702.112",
        status: "planned",
    },
    // 702.113 Awaken
    {
        id: "awaken",
        name: "Awaken",
        kind: "keyword-ability",
        cr: "702.113",
        status: "planned",
    },
    // 702.114 Devoid
    {
        id: "devoid",
        name: "Devoid",
        kind: "keyword-ability",
        cr: "702.114",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "devoid",
        note: "CR 702.114a is a characteristic-defining ability read off the definition by `hasDevoid` (`cards/colors.ts`): `getCardColors` and `getEffectiveColors` report no printed colour in every zone, the mana cost stays payable.",
    },
    // 702.115 Ingest
    {
        id: "ingest",
        name: "Ingest",
        kind: "keyword-ability",
        cr: "702.115",
        status: "implemented",
        enforcement: expandedBy("expandIngest", "triggeredAbilities"),
        binding: "convex/cards/abilities/ingest.ts expandIngest",
        note: 'Issue #4014 — "ingest" is a TRIGGERED ability (CR 702.115a), expanded IMPLICITLY from the `staticAbilities` string at the `getDefinition` seam (`expandIngest`, `convex/cards/registry.ts`, ADR 0054). The injected `damageDealtTrigger` (self source, combat damage, player recipient) has one `exileTopOfLibrary` Op on `$event.damagedPlayer`: "that player" is whoever was dealt the damage, a redirection to the controller included, never the bare opponent. An empty library is a clean no-op (CR 608.2b). CR 702.115b: one trigger per declared instance. NOT covered: a GRANTED ingest — a definition-level expander never reads the target instance, so a granting card stays quarantined as `ungrantable-keyword` (`isDefinitionLevelKeyword`).',
    },
    // 702.116 Myriad
    {
        id: "myriad",
        name: "Myriad",
        kind: "keyword-ability",
        cr: "702.116",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "myriad",
        note: 'Issue #3999 — "myriad" is a TRIGGERED ability (CR 702.116a) derived from the live layer-6 `staticAbilities` multiset (`liveKeywordTriggers.ts`), because a grant can carry it (Legion Loyalty, Blade of Selves); each occurrence is one CR 702.116b instance. `MYRIAD_TRIGGER` is an `attacksTrigger({ scope: "self" })` whose `resolve()` does nothing (`effects[]` may not be empty and no no-op Op exists): this engine plays two-player games only, where "each opponent other than defending player" has no member (CR 506.2), so no token is ever offered. The trigger still goes on the stack (CR 603.3) and resolves doing nothing.',
    },
    // 702.117 Surge
    {
        id: "surge",
        name: "Surge",
        kind: "keyword-ability",
        cr: "702.117",
        status: "planned",
    },
    // 702.118 Skulk
    {
        id: "skulk",
        name: "Skulk",
        kind: "keyword-ability",
        cr: "702.118",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "skulk",
        note: "combatRegistry.ts EvasionRule — attacker-keyed only: CR 702.118b restricts who may block a creature with skulk, never what it may block. It is the one evasion rule that compares power, so `evaluateBlockerKeywords` takes the caller's layer read (`EvasionPowerReader`). The client's block affordance reads the same comparison through card-utils.ts (isSkulkBarred).",
    },
    // 702.119 Emerge
    {
        id: "emerge",
        name: "Emerge",
        kind: "keyword-ability",
        cr: "702.119",
        status: "implemented",
        enforcement: requiresFields("emerge"),
        binding: "emerge",
        note: 'CR 702.119a represents TWO static abilities, both engine infra (issue #3218): (1) the alternative cost — `CardDefinition.emerge` reuses the `AlternativeCost` shape (CR 118.9 governs paying it) with a `mana` leg and a one-permanent `sacrifice` leg whose `filter` IS the variant: `{ types: "Creature" }` for emerge, the quality for "emerge from [quality]" (CR 702.119b, e.g. `{ types: "Artifact" }` — any artifact permanent, creature or not); `emergeCostShapeError` refuses any other leg shape, catalogue-wide. `getAlternativeCost` / `affordableAlternativeCosts` (`convex/gre/alternativeCost.ts`) offer and pay it beside evoke/dash/overload; the victim rides the cast\'s ONE permanent-cost `SacrificeSelection`. (2) the reduction — "its total cost is reduced by an amount of generic mana equal to the sacrificed permanent\'s mana value" — owned by `convex/gre/emerge.ts`: identified by reference (`isEmergeAlternativeCost`, chosen alt cost === `def.emerge`), applied to the already-modified total (CR 601.2f: after increases, generic only, floored at {0}) once the victim is known (CR 702.119c: chosen at 601.2b, sacrificed at 601.2h). A forced victim reduces at announcement (`settleEmergeReduction`, both commit sites in `convex/game.ts`); a real choice parks with `PendingCast.emergeReductionOwed` and `selectSacrificeOnState` reduces before the pool is tested. The castability gate (`convex/gre/rules.ts`, `canPotentiallyPayCost`\'s `extraReductionGeneric`) prices the cast with the LARGEST reduction any matching permanent buys (`largestEmergeReduction`); the Bot\'s enumerator (`convex/gre/moves.ts`) names that same victim on its Move (`planCastCostPicks`) and prices its tap plan with the same reduction. The mana value is the permanent\'s own (`permanentManaValue`: {X} = 0 off the stack, a non-copy token 0). No catalogue card ships against this yet — Crabomination\'s ETB is blocked on a random-graveyard pick (issue #1702) and the card is carried by issue #7594; the capability is proven via a synthetic probe card in convex/gre/__tests__/emerge.test.ts, the dash.test.ts precedent.',
    },
    // 702.120 Escalate
    {
        id: "escalate",
        name: "Escalate",
        kind: "keyword-ability",
        cr: "702.120",
        status: "implemented",
        enforcement: requiresFields("kickers"),
        binding: "convex/gre/kicker.ts",
        note: 'CR 702.120a "For each mode you choose beyond the first as you cast this spell, you pay an additional [cost]" (issue #2267). The COST half is the ADR 0085 additional-cost family verbatim: a `kickers[]` entry with `keyword: "escalate"` whose legs are the shared CostLegs vocabulary (Collective Brutality\'s hand discard; a mana leg folds through foldKickerCosts). Its ADDITIONAL_COST_KEYWORDS row sets countsAsKicked:false (CR 702.33d — never kicked; the payment lands in unkickedCostPayments), no twin trigger, allowsMulti:false, and the axis `countFromModes: "per-extra-mode"`: the count is DERIVED from the announced mode list by withModeDerivedPayments (chosenModeIds.length - 1), never chosen. announceCast writes it before resolveKickerPayments (which admits a count above one on the row flag), so the existing canPayKickerLegs gate, foldKickerCosts / kickerLifeCost and the cast\'s single alternativeCostHandChoice picker charge it unchanged; canPayKickerLegs pools every hand leg\'s requirements so N discards need N distinct cards. Client: affordableKickersForCard drops the entry (isCasterChosenCostEntry — it is not a toggle) and the mode picker caps its max at perExtraModeAffordableModeCap. Bot: enumerateKickerVariants pins the axis at 0; moves.ts writes the count per mode combination and drops combinations it cannot pay; applyKickerHandLegsForSearch charges the discard in the search tree. Used by Collective Brutality.',
    },
    // 702.121 Melee
    {
        id: "melee",
        name: "Melee",
        kind: "keyword-ability",
        cr: "702.121",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "melee",
        note: "Issue #4016. convex/cards/abilities/melee.ts: a triggered keyword derived from the live layer-6 `staticAbilities` multiset (`liveKeywordTriggers.ts`), because a grant can carry it (Adriana, Titania); each occurrence is one CR 702.121b instance. The body is the shipped `pump` Op on `$source`, its amount the `opponentsAttackedThisCombat` value member, read at resolution off `combat.attackedPlayerIds`, the record stamped at the declaration.",
    },
    // 702.122 Crew
    {
        id: "crew",
        name: "Crew",
        kind: "keyword-ability",
        cr: "702.122",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        bindingPattern: /^crew \d+$/,
        binding:
            "convex/cards/abilities/vehicle.ts makeVehicle/crewAbility factory, enchantedPermanentIsVehicle for a granted crew (issue #7212) + gre/tapOtherCost.ts totalPower cost shape",
        note: 'Issue #777 — "crew N" is board-visible reminder data on a Vehicle\'s `staticAbilities[]` (matched by bindingPattern, e.g. "crew 1", "crew 8"); `crewAbility({name, n, power, toughness})` in `activatedAbilities` is the enforcing CR 702.122a activated ability. `makeVehicle` emits BOTH from one call, so a Vehicle can never print the keyword and enforce nothing (the deathtouch/hexproof shape Guard A catches). Routes entirely through pre-existing machinery — no Vehicle-shaped branch anywhere in the GRE. COST: the pre-existing `cost.tapOtherFilter` picker gains a second shape, `totalPower` ("tap ANY NUMBER with total power N or greater") alongside the historical fixed `count` (Hand of Justice); both share one pending picker (`PendingActivation.tapOtherChoice`), one mutation (`selectActivationCost`), one commit gate, and one predicate module (`gre/tapOtherCost.ts`) consulted by the server, the Brain\'s move enumerator and the client affordability hint alike. `tapOtherCandidates` already excludes the source and every tapped permanent = CR 702.122a\'s "other untapped creatures you control"; summoning sickness is deliberately NOT a gate (CR 302.6 governs a creature\'s OWN {T} symbol, not being tapped to pay someone else\'s cost). The picker auto-commits the instant the running total reaches N, since tapping more is never beneficial. EFFECT: the pre-existing `animate` Op (CR 208.2/611.1) with the Vehicle\'s PRINTED P/T (CR 301.7b) and `duration: { phase: "end-of-turn" }` — layer-4 "Creature" add on top of the Artifact type it already has (= "artifact creature", CR 702.122a) plus a layer-7a base P/T set, reverted at CLEANUP by `tickAllDurations` (CR 514.2). Crewing an already-crewed Vehicle is a legal no-op (`animateAsCreature`\'s one-animation-at-a-time guard), also CR-correct. CR 702.122b\'s "crews as though its power were N greater" rider is `CardDefinition.crewPowerBonus`, added to the candidate\'s effective power inside `crewPowerContribution` and nowhere else; a TOKEN carries it through `TokenSpec`/`EffectTokenSpec.crewPowerBonus` (issue #1863 — Shorikai, Genesis Engine\'s Pilot), folded into the token\'s content-derived id so a cold decode keeps it. NOT covered (no card in the pool demands it): CR 702.122d\'s "can\'t crew Vehicles" restriction, and CR 702.122e\'s "becomes crewed" trigger.',
    },
    // 702.123 Fabricate
    {
        id: "fabricate",
        name: "Fabricate",
        kind: "keyword-ability",
        cr: "702.123",
        status: "planned",
    },
    // 702.124 Partner
    {
        id: "partner",
        name: "Partner",
        kind: "keyword-ability",
        cr: "702.124",
        status: "planned",
    },
    // 702.125 Undaunted
    {
        id: "undaunted",
        name: "Undaunted",
        kind: "keyword-ability",
        cr: "702.125",
        status: "implemented",
        enforcement: expandedBy("expandUndaunted", "selfCostReduction"),
        binding:
            "convex/cards/abilities/undaunted.ts expandUndaunted + CardDefinition.selfCostReduction",
        note: 'Issue #4155 — cost-system capability, NOT an Effect Script Op: a static ability functioning while the spell is on the stack (CR 702.125a), so a self-host reduction read off the announced card, the affinity mechanism. `expandUndaunted` derives `selfCostReduction` from the bare `staticAbilities` string at the `getDefinition` seam (ADR 0054), so the compiled keyword line enforces itself. The amount is `{ perCount: { X: N }, countMode: "opponents" }`: N declared instances (CR 702.125c) times the opponents of the CASTER (CR 601.2a). Generic-only, floored at {0} by `applyCostModifiers` (CR 601.2f). CR 702.125b holds by construction: `state.players` never holds a player who has left, since a player leaving ends the two-player game (CR 104.2a). Castability, payment and Bot enumeration all route through `getCostModifiers`, so there is no client work and no BotAction kind. NOT covered: a GRANTED undaunted — a definition-level expander never reads an instance, so a granting card stays quarantined as `ungrantable-keyword` (`isDefinitionLevelKeyword`).',
    },
    // 702.126 Improvise
    {
        id: "improvise",
        name: "Improvise",
        kind: "keyword-ability",
        cr: "702.126",
        status: "implemented",
        enforcement: READS_STRING,
        binding:
            "Issue #1313 — \"improvise\" static staticAbilities string, generalizing the land-tap payment shape (`PendingCast.tappedLandIds` / `tapForPayment` / `untapForPayment`, game.ts) to artifacts instead of duplicating a parallel Convoke-style mechanism (Convoke itself, CR 702.51, is still `status: \"planned\"` — no existing tap-during-payment machinery to reuse beyond the land-mana one this generalizes). `PendingCast.improviseTappedArtifactIds` (gre/state.ts) tracks taps for rollback; `tapArtifactForImprovise`/`untapArtifactForImprovise` (game.ts) tap/untap an untapped controlled Artifact and directly adjust `pendingCast.manaCost.X` (the normalized generic requirement) by ±1 — the SAME field `applyCostModifiers`'s `reductionGeneric` clamp reduces, so `isManaCostCovered`/`tryAutoCommitPendingCast` need no Improvise-specific branch. `rollbackPendingCast` untaps on cancel/abandon. Client: `useBattlefieldVisualState`/`useBattlefieldInteraction` (src/hooks) offer the tap affordance on the caster's own untapped artifacts during an Improvise cast's payment step, routed through `hasImprovise`/`pendingCastRemainingGeneric` (src/lib/card-utils.ts) — the same view-reducer path the land-tap affordance already uses. Scope note: an artifact that ALSO has a mana ability keeps the existing tap-for-mana left-click as the default (unchanged precedent); Improvise is offered only on artifacts with no mana ability of their own, since the two payment modes on the same click target would need a picker UI the ticket didn't require.",
    },
    // 702.127 Aftermath
    {
        id: "aftermath",
        name: "Aftermath",
        kind: "keyword-ability",
        cr: "702.127",
        status: "planned",
    },
    // 702.128 Embalm
    {
        id: "embalm",
        name: "Embalm",
        kind: "keyword-ability",
        cr: "702.128",
        status: "planned",
    },
    // 702.129 Eternalize
    {
        id: "eternalize",
        name: "Eternalize",
        kind: "keyword-ability",
        cr: "702.129",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        binding: "convex/cards/abilities/eternalize.ts",
        note: 'Cost-system / graveyard-activation capability (engine infra, NOT an Effect Script Op), issue #2339. CR 702.129a: "Eternalize [cost]" = "[cost], Exile this card from your graveyard: Create a token that\'s a copy of this card, except it\'s a 4/4 black Zombie [subtypes] with no mana cost. Eternalize only as a sorcery." Declared via the `eternalizeAbility(cost, subtypes, imagePrintId)` factory (convex/cards/abilities/eternalize.ts), which builds a plain `useStack: true` activated ability out of four seams: `activateFromGraveyard: true` (the Ashen Ghoul seam, issue #737 — `activateAbility` in convex/game.ts locates the source in its OWNER\'s graveyard and gates on the flag); `cost.exileThis: true` (new, this issue — the source moves graveyard → exile through `exileCardFromGraveyard` (convex/gre/state.ts) at activation COMMIT, so a cancelled mana payment leaves the graveyard untouched; carried across a deferred payment as `PendingActivation.exileThisSource`, classified "non-park" in gre/owedPayment.ts); `sorcerySpeedOnly: true` (CR 307.5 timing, the existing `isSorceryTiming` regime); and the `createTokenCopy` Op\'s new `except` clause (CR 707.2 copiable-value overrides — basePower/baseToughness, colors, additionalSubtypes, noManaCost, imagePrintId — mapped 1:1 onto `CopyEffectOptions` and applied by `applyCopy` in convex/gre/copy.ts). "No mana cost" is an instance-level `CardInstanceState.manaCostOverride` ({}), read through the single mana-cost authority `getInstanceManaCost` (convex/cards/registry.ts) that the layer context, CAST/ATTACK restriction contexts and `getEffectiveColors` all share, so the token\'s mana value is 0 on the server AND across the wire (`slimCard` rewrites `card` to `{ id }`, so an embedded cost would not survive). `createTokenCopyOf` (convex/gre/state.ts) recovers the source from the graveyard or exile — and ONLY when the caller opts in via `lastKnownFromGraveyardOrExile`, so every battlefield-sourced copy caller (Dance of Many, Satya) keeps its CR 608.2b fizzle and no lookup ever reaches a hidden zone (CR 400.2) — because the eternalize cost exiled the card before the ability resolves (CR 608.2b last known information); the interpreter sets that opt exactly where it recovers `{ ref: "$source" }` from exile/graveyard, the same way `moveZone` does for Ashen Ghoul. Client affordance rides the existing graveyard reducers with no keyword-specific code: `getGraveyardStackAbilities` + `isActivationTimingAllowed` (src/lib/card-utils.ts) offer it, `<GraveyardActivateButton>` renders it; token art is pinned per card via `except.imagePrintId` and preferred by `<CardImage>` over the copied definition\'s printing. Bot: the `activate-ability` Move enumerator (convex/gre/moves.ts) now scans the player\'s OWN graveyard as well as the battlefield — before this issue it skipped every `activateFromGraveyard` ability outright, so the bot was blind to Ashen Ghoul too. Used by Fanatic of Rhonas (MH3). Embalm (CR 702.128) is the SAME seam with a different `except` (white, printed body kept) and needs no redesign to ship.',
    },
    // 702.130 Afflict
    {
        id: "afflict",
        name: "Afflict",
        kind: "keyword-ability",
        cr: "702.130",
        status: "planned",
    },
    // 702.131 Ascend
    {
        id: "ascend",
        name: "Ascend",
        kind: "keyword-ability",
        cr: "702.131",
        status: "implemented",
        enforcement: READS_STRING,
        // Declared as the literal `staticAbilities: ["ascend"]` string. The
        // engine consumes it in two places (issue #1460): the PERMANENT form
        // (CR 702.131b) is a STATIC ability, so `checkStaticDesignationGrants`
        // (`gre/designationGrants.ts`) runs at every battlefield-entry site AND in
        // the SBA sweep as a backstop — never the sweep alone, which by
        // CR 704.3 would be a priority-check too late for a mid-resolution
        // read; the INSTANT/SORCERY form (CR 702.131a) checks once on
        // resolution (`finalizeSpellResolution`). Both grant the monotonic
        // City's Blessing designation (`GameState.cityBlessingIds`,
        // CR 702.131b — never revoked once obtained).
        binding: "ascend",
    },
    // 702.132 Assist
    {
        id: "assist",
        name: "Assist",
        kind: "keyword-ability",
        cr: "702.132",
        status: "implemented",
        enforcement: READS_STRING,
        // CR 702.132a — a cast with a generic component parks on
        // `PendingCast.assistChoice` (`gre/assist.ts`). The caster may name
        // another player; that player gets a mana window, then the caster
        // (the two `number-pick` choices are the named player's steps), then
        // the named player pays any amount of the generic, spent from their
        // pool at the cast's commit. The castability probe counts what the
        // other players could pay; the Bot names no one and pays nothing.
        binding: "assist",
    },
    // 702.133 Jump-Start
    {
        id: "jump-start",
        name: "Jump-Start",
        kind: "keyword-ability",
        cr: "702.133",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "convex/gre/jumpStart.ts",
        note: "Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op). CR 702.133a is the whole keyword: cast from the graveyard (instant or sorcery only) by discarding any card as an additional cost, and exile the card any time it would leave the stack. convex/gre/jumpStart.ts holds JUMP_START_COST_LEGS (the shared CostLegs hand leg, ADR 0079) and hasJumpStart; locateCastSource claims it last among graveyard mechanisms (viaJumpStart), which stamps the exileAnyTimeLeavesStack stack flag, read at every stack departure in state.ts (resolve, fizzle, counter of any destination, moveSpellFromStack). A card that also has retrace is cast under retrace (documented deviation, no mechanism picker exists).",
    },
    // 702.134 Mentor (issue #4003) — the attack trigger expanded from the bare
    // `staticAbilities: ["mentor"]` string at the `getDefinition` seam
    // (`expandMentor`, `convex/cards/abilities/mentor.ts`, ADR 0054).
    {
        id: "mentor",
        name: "Mentor",
        kind: "keyword-ability",
        cr: "702.134",
        status: "implemented",
        enforcement: expandedBy("expandMentor", "triggeredAbilities"),
        binding: "mentor",
        note: 'CR 702.134a — a trigger whose target carries the power comparison as `powerBelowSource`, checked as it goes on the stack and again at resolution, with the source\'s last known information once it has left (CR 608.2b). CR 702.134b — one injected trigger per declared instance. CR 702.134c — a resolved mentor ability queues `CREATURE_MENTORED`; its one reader, Aegis of the Legion, stays behind its own "Whenever equipped creature mentors a creature" Grammar Gap. Definition-level, so `isDefinitionLevelKeyword` quarantines a compiled grant of mentor.',
    },
    // 702.135 Afterlife
    {
        id: "afterlife",
        name: "Afterlife",
        kind: "keyword-ability",
        cr: "702.135",
        status: "planned",
    },
    // 702.136 Riot (issue #4011) — expanded from the bare
    // `staticAbilities: ["riot"]` string at the `getDefinition` seam
    // (`expandRiot`, `convex/cards/abilities/riot.ts`, ADR 0054).
    {
        id: "riot",
        name: "Riot",
        kind: "keyword-ability",
        cr: "702.136",
        status: "implemented",
        enforcement: expandedBy("expandRiot", "entersWith"),
        binding: "riot",
        note: "CR 702.136a is one replacement (CR 614.1c): `expandRiot` declares a `mayEnterWithCounters` as-enters choice whose `declinedKeyword` is haste, so a copy owes it through the copied definition (CR 707.2) and every entry path shares `applyEntersWithCounters`. A declined answer becomes an indefinite layer-6 grant as the permanent enters, so the haste outlives riot, is not copiable, and yields to a later ability loss; an ability loss already in force removes the offer, the counter and the haste (CR 613.1f). CR 702.136b is one clause per declared instance. Definition-level, so `isDefinitionLevelKeyword` quarantines a compiled grant of riot (Rhythm of the Wild stays behind its own Grammar Gap).",
    },
    // 702.137 Spectacle
    {
        id: "spectacle",
        name: "Spectacle",
        kind: "keyword-ability",
        cr: "702.137",
        status: "implemented",
        enforcement: requiresFields("alternativeCosts"),
        binding:
            "convex/gre/alternativeCost.ts (alternativeCostConditionMet, opponent-lost-life-this-turn) + convex/oracle/grammar/slots/keywordLine.ts (spectacleRule)",
        note: 'CR 702.137a — an alternative cost (CR 118.9) gated by a cast condition, issue #10529. Cost-system infra, NOT an Effect Script Op: a Spectacle card declares one `alternativeCosts` entry `{ id: "spectacle", mana, condition: { kind: "opponent-lost-life-this-turn" } }`, and `alternativeCostConditionMet` (`gre/alternativeCost.ts`) reads the CR 119.3 per-turn `GameState.lifeLostThisTurn` tally — every path that lowers a life total (damage, a lose-life effect, a paid life cost) bumps it through `recordLifeLost`. The selection, payment, cost modifiers, the client\'s alt-cost picker (`affordableAltCostsForCard`, handed the projected tally) and the Bot\'s `enumerateCastMoves` are the shared alternative-cost path, unchanged. The Oracle grammar emits it from the "Spectacle [cost]" line (`spectacleRule`, `oracle/grammar/slots/keywordLine.ts`). A card reading "if its spectacle cost was paid" (Rafter Demon) is a different card\'s effect and stays a grammar gap. Used by Skewer the Critics, Light Up the Stage, Drill Bit, Dead Revels, Hackrobat and Spikewheel Acrobat (compiled).',
    },
    // 702.138 Escape
    {
        id: "escape",
        name: "Escape",
        kind: "keyword-ability",
        cr: "702.138",
        status: "implemented",
        enforcement: requiresFields("escape"),
        binding: "convex/gre/escape.ts",
        note: 'Cost-system / keyword-cast capability (engine/cost infra, NOT an Effect Script Op, issue #695): convex/gre/escape.ts (getEscapeCost / findEscapeCastable / hasEscape + countDistinctCardTypes) + CardDefinition.escape (mana + exile N other graveyard cards, CR 702.138a) + CardDefinition.grantsEscapeToOwnGraveyard (Underworld Breach\'s zone-wide grant). locateCastSource/castRawManaCost/graveyardCastStackFlags (convex/game.ts) route the graveyard cast: pay the escape mana, exile the "other" cards via the reused flashback exileFromGraveyardChoice picker (fixed count, or the Nethergoyf variable "any number with N+ card types" via minCardTypes), and stamp the stack item `escaped` (CR 702.138b) — which rides onto the resulting permanent (a stack item IS its CardInstanceState), NO exileOnResolve. getLegalActions offers the cast; projectPublicState carries the affordance to the client. The `escaped` game-state is read in DSL via the `{ escaped: { of } }` EffectValue (SpellContext.isEscaped) for "sacrifice it unless it escaped". Used by Uro, Phlage, Nethergoyf; granted by Underworld Breach.',
    },
    // 702.139 Companion
    {
        id: "companion",
        name: "Companion",
        kind: "keyword-ability",
        cr: "702.139",
        status: "implemented",
        // The string is read, but `selectCompanion` also needs the card's
        // `COMPANION_CONDITIONS` entry (gre/companion.ts), keyed by card id —
        // no definition field the enforcement guard can check.
        enforcement: READS_STRING,
        binding: "convex/gre/companion.ts",
        note: "Deckbuild-condition / special-action capability (engine infra, NOT an Effect Script Op — ADR 0064): `convex/gre/companion.ts` (`selectCompanion` scans the Sideboard for a Companion-keyword card whose per-card condition closure the Maindeck satisfies; `canSummonCompanion` gates the CR 116.2 special action) + `PlayerState.companion` (the per-player slot: `{ instance, used }`, NOT a general \"outside the game\" zone) + `GameState.pendingCompanionPay` (the {3} payment, mirrors `pendingCast` but dedicated — no target/mode/stack item). Auto-declared at game init (`buildPlayerState`/`buildCompanionInstance`, game.ts) from the Match deck's sideboard snapshot (threaded through `NextGameSeat.deck.sideboard`, matches.ts, so a Bo3 Game re-scans post-sideboard). The `summonCompanion` mutation (game.ts) solves the {3} via the shared auto-tap solver (`solveSmartAutoTap`) and moves the companion straight to hand — no stack item. Projected to BOTH players (CR 702.139c) via `SlimCompanionSlot` (gameProjections.ts), with `canSummon` carried only to the slot's own controller. UI: a companion-slot chip + \"Companion {3}\" summon button in the pile cluster, gated through the wire projection. Bot: `summon-companion` is a `Move` (moves.ts/legalActions.ts), realised via `executor.ts`'s `summonCompanion` mutation call — rides the existing ISMCTS search rather than a bespoke heuristic (evaluate.ts already scores hand-card value, so summoning into hand is naturally incentivized once legal). Used by Lutri, the Spellchaser (singleton condition) and Lurrus of the Dream-Den (permanent-MV≤2 condition, `permanentManaValueAtMost2`/`everyPermanent`, issue #1392) — Lurrus additionally declares `CardDefinition.graveyardPlayPermission` (cast, permanent types, MV ≤ 2, once per turn, own turn only) — a row on the one graveyard play permission record (ADR 0093), read by the single resolver `getGraveyardPlayPermissions` (`gre/rules.ts`) that also reads the turn-scoped Op-granted `grantGraveyardPlay`/Yawgmoth's Will form.",
    },
    // 702.140 Mutate
    {
        id: "mutate",
        name: "Mutate",
        kind: "keyword-ability",
        cr: "702.140",
        status: "planned",
    },
    // 702.141 Encore
    {
        id: "encore",
        name: "Encore",
        kind: "keyword-ability",
        cr: "702.141",
        status: "planned",
    },
    // 702.142 Boast
    {
        id: "boast",
        name: "Boast",
        kind: "keyword-ability",
        cr: "702.142",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        binding: "convex/cards/abilities/boast.ts",
        note: 'Activation-timing capability (engine/cost infra, NOT an Effect Script Op, issue #2375). CR 702.142a: "Boast — [Cost]: [Effect]" means "[Cost]: [Effect]. Activate only if this creature attacked this turn and only once each turn." The shared authoring primitive `boastAbility()` (convex/cards/abilities/boast.ts) expands the keyword into TWO declarative, JSON-serialisable fields on the ActivatedAbility — the new `requiresAttackedThisTurn: true` plus the already-shipped `oncePerTurn: true` — and stamps `boast: true` as the CR 702.142b marker ("effects may refer to boast abilities"). Expansion at AUTHORING time, not read time, is deliberate: every existing `oncePerTurn` consumer keeps working untouched and exactly ONE new field has to be taught to consumers. `requiresAttackedThisTurn` is enforced server-side by `assertActivationTimingLegal` (convex/game.ts) off `CardInstanceState.hasAttackedThisTurn` (set in gre/combat.ts at declare-attackers, CR 508.1; persists past END_OF_COMBAT and is cleared at CLEANUP, CR 514.2 — gre/phases.ts), and mirrored on every other surface that decides whether an activation is offered: `isActivationTimingAllowed` (src/lib/card-utils.ts — the UI affordance hint shared by every zone-listing helper), `enumerateAbilityMoves` (convex/gre/moves.ts — bot Move legality) and `hasFlexibleActivation` (convex/gre/evaluate.ts — the hold-priority valuation term). A `canActivate` closure was rejected explicitly: moves.ts and evaluate.ts both skip ANY ability carrying one, so a closure-gated Boast would be structurally invisible to the bot, and the client affordability sweep (src/lib/__tests__/activation-affordability.catalogue.test.ts) auto-skips them. Used by Broadside Bombardiers (LCC), whose damage reads the cost-sacrificed permanent\'s mana value through the `{ sacrificed: { read: "manaValue", plus: 2 } }` EffectValue member (CR 608.2h last-known information).',
    },
    // 702.143 Foretell
    {
        id: "foretell",
        name: "Foretell",
        kind: "keyword-ability",
        cr: "702.143",
        status: "implemented",
        enforcement: requiresFields("foretell"),
        binding: "convex/gre/foretell.ts",
        note: "Special-action capability (engine infra, NOT an Effect Script Op, issue #2096). CR 702.143a/b / 116.2h: the foretell cost is `CardDefinition.foretell` (compiled from a `Foretell {cost}` keyword line); the special action is the `foretell` Move kind (a member of `SPECIAL_ACTION_MOVE_KINDS`, gre/moves.ts), gated by `canForetell` (priority during the player's OWN turn — any step, stack empty or not; {2} affordable — gre/foretell.ts) and committed by `applyForetell` (the `foretellCard` mutation, convex/game.ts) / `foretellInSearch` (the Bot's sandboxes): {2} paid first, then the card is exiled FACE DOWN (`exileFaceDownCard`, `knownTo` = its owner, CR 406.3); the hand card's `canForetell` projection drives the client's Foretell menu entry. CR 702.143a/c/d: `makeForetold` stamps the FORETOLD designation (`CardInstanceState.foretold`, plus a CR 702.143d `grantedForetellCost`) and `foretoldOnTurn`, from which the owner's cast permission is DERIVED at read time (`exileCastPermission`, gre/castCost.ts: \"after the current turn has ended\"), so a grant on the same card coexists and the caster announces which they cast under (`exileCastRoutes`, `declineManaCostReplacement`). No timing rider, so a foretold instant is castable in the opponent's turn. The cost is substituted at the one chokepoint `castRawManaCost` (gre/castCost.ts) and probed by the foretell branch of `getLegalActions` (gre/rules.ts), both through `exileCastRoutes`. CR 702.143c on the stack: both cast commit kernels stamp `foretold` on the stack item from the card in exile, whatever cost was paid (`foretoldCastStackFlags`). CR 702.143f: `endGame` reveals every foretold card still in exile to all players (`revealForetoldCards`, gre/state.ts). The Bot values a foretold card as latent hand material from the moment it is exiled (`evaluate`'s hand term reads an own exile grant whose window opens on a later turn). No Effect Script reads \"was foretold\" yet (no shipped card says it): the fact rides `StackItem.foretold` for the first caller.",
    },
    // 702.144 Demonstrate
    {
        id: "demonstrate",
        name: "Demonstrate",
        kind: "keyword-ability",
        cr: "702.144",
        status: "implemented",
        enforcement: expandedBy("expandDemonstrate", "triggeredAbilities"),
        binding:
            'staticAbilities "demonstrate" + expandDemonstrate (cards/abilities/demonstrate.ts, ADR 0054): a cast trigger of cost-free mayPay + if + copyResolvingSpell twice',
        note: "CR 702.144a: the controller may copy the spell; if they do, the opponent copies it too, and each may choose new targets for their own copy. The copies re-run the same script under their own controller, and a copy is not cast (CR 707.10), so it never re-triggers. The offers are sequenced by GameState.queuedCopyRetargets, because pendingTarget holds one selection at a time: the controller answers first, then the opponent. Used by Healing Technique, Incarnation Technique.",
    },
    // 702.145 Daybound and Nightbound
    {
        id: "daybound-and-nightbound",
        name: "Daybound and Nightbound",
        kind: "keyword-ability",
        cr: "702.145",
        status: "implemented",
        enforcement: READS_STRING,
        // One CR section naming two keywords, one per face; a card declares
        // the one its face prints.
        bindingPattern: /^(?:daybound|nightbound)$/,
        note: 'Day/night designation on the game (`GameState.dayNight`, CR 732), `gre/dayNight.ts`: the "any time" checks run at every permanent entry (`emitPermanentEntered`), at a phase-in and in the SBA sweep; the untap step\'s second part (CR 502.2) reads the previous turn\'s active player\'s spell count; a daybound double-faced card enters back face up at night; no other instruction transforms the permanent (`SpellContext.transform`). `becomeDayOrNight` is the seam an "it becomes night" effect would call; no shipped card needs its Op yet.',
    },
    // 702.146 Disturb
    {
        id: "disturb",
        name: "Disturb",
        kind: "keyword-ability",
        cr: "702.146",
        status: "planned",
    },
    // 702.147 Decayed
    {
        id: "decayed",
        name: "Decayed",
        kind: "keyword-ability",
        cr: "702.147",
        status: "planned",
    },
    // 702.148 Cleave
    {
        id: "cleave",
        name: "Cleave",
        kind: "keyword-ability",
        cr: "702.148",
        status: "planned",
    },
    // 702.149 Training
    {
        id: "training",
        name: "Training",
        kind: "keyword-ability",
        cr: "702.149",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "training",
        note: 'Issue #4018. convex/cards/abilities/training.ts: a triggered keyword derived from the live layer-6 `staticAbilities` multiset (`liveKeywordTriggers.ts`), because a grant can carry it; each occurrence is one CR 702.149b instance. CR 702.149a compares the declared attackers\' effective power once, at ATTACKERS_DECLARED. CR 702.149c is `trainedTrigger`, read off `COUNTER_ADDED.byTriggeredAbilityId`; its "Whenever this creature trains" readers stay behind their own Grammar Gap.',
    },
    // 702.150 Compleated
    {
        id: "compleated",
        name: "Compleated",
        kind: "keyword-ability",
        cr: "702.150",
        status: "planned",
    },
    // 702.151 Reconfigure (issue #1311) — two activated abilities (attach /
    // unattach, CR 702.151a) routed through the "attach"/"unattach" Effect
    // Script Ops (ADR 0065's unified attachment model), plus a `type-remove`
    // static effect for CR 702.151b ("isn't a creature while attached").
    // First card: Lion Sash (neo/white.cards.ts).
    {
        id: "reconfigure",
        name: "Reconfigure",
        kind: "keyword-ability",
        cr: "702.151",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        binding:
            "ActivatedAbility pair (attach/unattach Effect Script Ops) + StaticTypeRemove (CR 702.151b) + checkAttachmentSBA (CR 704.5n)",
    },
    // 702.152 Blitz
    {
        id: "blitz",
        name: "Blitz",
        kind: "keyword-ability",
        cr: "702.152",
        status: "planned",
    },
    // 702.153 Casualty
    {
        id: "casualty",
        name: "Casualty",
        kind: "keyword-ability",
        cr: "702.153",
        status: "planned",
    },
    // 702.154 Enlist
    {
        id: "enlist",
        name: "Enlist",
        kind: "keyword-ability",
        cr: "702.154",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "enlist",
        note: "Issue #4009. An optional attack cost (CR 508.1g), chosen on `combat.enlists` while attackers are open (`toggleEnlist`, `declareAttackers.enlists`, `Move.enlists`) and paid at `emitAttackersDeclaredEvents` by `payDeclaredEnlistCosts` (gre/enlist.ts). Each payment raises one CREATURE_ENLISTED, the event a 'whenever this creature enlists a creature' watcher can listen to. The linked trigger comes from the live layer-6 `staticAbilities` multiset (`liveKeywordTriggers.ts`, a `perPermanent` row, cards/abilities/enlist.ts), and its body is the shipped `pump` Op reading `$event.enlistedPower`: live power, then last known (CR 608.2h).",
    },
    // 702.155 Read Ahead
    {
        id: "read-ahead",
        name: "Read Ahead",
        kind: "keyword-ability",
        cr: "702.155",
        status: "planned",
    },
    // 702.156 Ravenous (issue #674) — a keyword on a creature spell with {X}
    // in its mana cost, standing for TWO abilities with different timing
    // (CR 702.156a). First card: Jacked Rabbit (blc/white.ts).
    {
        id: "ravenous",
        name: "Ravenous",
        kind: "keyword-ability",
        cr: "702.156",
        status: "implemented",
        enforcement: expandedBy(
            "expandRavenous",
            { field: "entersWith", counterCount: "X" },
            "triggeredAbilities"
        ),
        binding:
            'convex/cards/abilities/ravenous.ts expandRavenous — the bare "ravenous" string expands at the getDefinition seam into entersWith: { counters: [{ type: "+1/+1", count: "X" }] } (CR 614.1c replacement, applied at resolution off StackItem.chosenX) + a self enteredTrigger stamped keyword "ravenous" (intervening-if chosenXOnCast >= 5, effects: [{ op: "draw" }], CR 603.4)',
        // Issue #12104: the compiler emits only the bare string (Zoanthrope),
        // so the expansion is what enforces it. Jacked Rabbit, hand-written
        // before the expansion, declares both halves inline and no string.
        note: 'Ravenous is TWO abilities on one keyword, and they resolve at different times — that split is the whole implementation. (1) "This creature enters with X +1/+1 counters on it" is a CR 614.1c ETB REPLACEMENT: declare `entersWith: { counters: [{ type: "+1/+1", count: "X" }] }`, which `applyEntersWithCounters` resolves off the RESOLVING stack item\'s `chosenX` (`cards/entersWith.ts`) — no Effect Script involved. (2) "If X is 5 or more, draw a card when it enters" is a genuine TRIGGERED ability with a CR 603.4 intervening-if: declare an `enteredTrigger({ scope: "self" })` whose `interveningIf` reads `self.chosenXOnCast` and whose `effects` are a plain DSL `draw`. The next Ravenous card copies exactly that pair. CRITICAL — read X from `CardInstanceState.chosenXOnCast` (the typed, SERIALIZED snapshot `finalizeSpellResolution` writes, twin of `wasKicked`), never from `{ X: true }` / `ctx.getX()` at the trigger site and never from the +1/+1 counter COUNT. `getX()` reads the currently-resolving stack item, and the intervening-if is checked against the PERMANENT, which never carries the spell\'s raw `chosenX` (it is stripped as the spell leaves the stack, CR 400.7; only the self-enter trigger item gets X, from `chosenXOnCast`, CR 107.3m). The counter count is the proxy anti-pattern issue #1753 retired: any later pump or -1/-1 annihilation changes it, X never changes. An Effect Script reads that same snapshot through the reserved `{ ref: "$source.chosenXOnCast" }` (CR 400.7d), last-known included. The first card (Jacked Rabbit) expressed both halves inline; the second (the compiled Zoanthrope) extracted them into `expandRavenous`, so a new Ravenous card declares only the `"ravenous"` string.',
    },
    // 702.157 Squad (issue #3220) — two linked abilities, both assembled from
    // parts that already shipped: the cost half is a `kickers[]` entry with
    // `keyword: "squad"` and `multi: true` (ADR 0085's family + ADR 0079's
    // repeatability axis), the trigger half a CR 603.4-gated ETB whose Effect
    // Script creates `{ additionalCostPaid: "<id>" }` token copies of itself.
    // First card: Securitron Squadron (pip/white.cards.ts).
    {
        id: "squad",
        name: "Squad",
        kind: "keyword-ability",
        cr: "702.157",
        status: "implemented",
        enforcement: requiresFields("kickers", "triggeredAbilities"),
        binding:
            'kickers[] entry { keyword: "squad", multi: true } (CR 702.157a cost half, ADDITIONAL_COST_KEYWORDS row countsAsKicked:false / allowsMulti:true / requiresTrigger:true) + enteredTrigger { scope: "self", conditionOnSelf: additionalCostPaidCondition("<id>") } whose effects are [{ op: "createTokenCopy", source: { ref: "$source" }, count: { additionalCostPaid: "<id>" } }] (CR 702.157a trigger half)',
        note: 'CR 702.157a is TWO linked abilities and NEITHER needed a new engine seam — the whole slice is vocabulary plus a card. The COST half is the same clause as Multikicker\'s — CR 702.157a "as an additional cost to cast this spell, you may pay [cost] any number of times" against CR 702.33c "you may pay an additional [cost] any number of times as you cast this spell": semantically identical, differently worded — so it is a `kickers[]` entry (ADR 0079) carrying `multi: true` and the ADR 0085 discriminator `keyword: "squad"`. Its ADDITIONAL_COST_KEYWORDS row (gre/kicker.ts) states countsAsKicked: false — CR 702.33d defines "kicked" over KICKER costs alone — so a squad payment lands in StackItem.unkickedCostPayments, is invisible to wasKicked / the `count: "kicker"` ETB tally / `{ kickerCount: true }` / the kicked target-requirement swap / the client `spellWasKicked` filter, and is read only by the per-id `{ additionalCostPaid: "<id>" }` (additionalCostPaidCount, which sums across BOTH records). It is the first row to set allowsMulti AND requiresTrigger together. The TRIGGER half is an `enteredTrigger({ scope: "self" })` gated at CHECK time (CR 603.4 intervening if — "if its squad cost was paid") by the shared `additionalCostPaidCondition("<id>")` predicate over the permanent\'s own snapshotted record, so with zero payments the ability never goes on the stack at all; its body is one already-exercised Op, `createTokenCopy` with `source: { ref: "$source" }` and `count: { additionalCostPaid: "<id>" }`, which creates all N copies through one `createTokenPermanents` call so they enter SIMULTANEOUSLY (CR 603.6a — a "whenever a creature token you control enters" trigger therefore sees the whole set). The copies carry NO squad count of their own: `createTokenCopyOf` builds each token from a minimal placeholder spec that `applyCopy` overwrites with the source\'s COPIABLE values (CR 707.2), and a payment record is not one — so a token copy creates no further tokens, with no suppression code anywhere. CR 702.157b ("each instance is paid separately, and each triggers on its own payments") needs nothing extra either: the record is keyed by KickerCost.id, never by keyword, so two squad entries on one card are already two independent counts with two independent intervening-ifs — the same plurality ADR 0079 built for "Kicker {A} and/or {B}". The count does not survive a CR 400.7 re-entry: `resetBattlefieldTransientState` (gre/state.ts) already deletes `unkickedCostPayments` on every zone change, so a blinked Squad creature enters with no payment and its trigger does not fire. Bot reachability is the multikicker path unchanged — `enumerateKickerVariants` samples repeat counts [0, 1, 2] for a `multi` entry, and `createTokenCopy` has had its OP_VALUERS valuer and its `beneficial` OP_BENEFICENCE sign since issue #1459/#1515.',
    },
    // 702.158 Space Sculptor
    {
        id: "space-sculptor",
        name: "Space Sculptor",
        kind: "keyword-ability",
        cr: "702.158",
        status: "planned",
    },
    // 702.159 Visit
    {
        id: "visit",
        name: "Visit",
        kind: "keyword-ability",
        cr: "702.159",
        status: "planned",
    },
    // 702.160 Prototype
    {
        id: "prototype",
        name: "Prototype",
        kind: "keyword-ability",
        cr: "702.160",
        status: "planned",
    },
    // 702.161 Living Metal
    {
        id: "living-metal",
        name: "Living Metal",
        kind: "keyword-ability",
        cr: "702.161",
        status: "planned",
    },
    // 702.162 More Than Meets the Eye
    {
        id: "more-than-meets-the-eye",
        name: "More Than Meets the Eye",
        kind: "keyword-ability",
        cr: "702.162",
        status: "planned",
    },
    // 702.163 For Mirrodin! (issue #2610) — identical shell to Living Weapon
    // (CR 702.92) with a 2/2 red Rebel token instead of the 0/0 Germ; both
    // route through the generalized `equipmentAttachTokenTrigger` factory.
    {
        id: "for-mirrodin",
        name: "For Mirrodin!",
        kind: "keyword-ability",
        cr: "702.163",
        status: "implemented",
        enforcement: expandedBy(
            "expandEquipmentAttachTokens",
            "triggeredAbilities"
        ),
        binding:
            "forMirrodin() self-ETB enteredTrigger — createToken (REBEL_TOKEN, bind) + attach Op (ADR 0065), via the shared equipmentAttachTokenTrigger() factory (abilities/equipment.ts)",
    },
    // 702.164 Toxic
    {
        id: "toxic",
        name: "Toxic",
        kind: "keyword-ability",
        cr: "702.164",
        status: "planned",
    },
    // 702.165 Backup
    {
        id: "backup",
        name: "Backup",
        kind: "keyword-ability",
        cr: "702.165",
        status: "implemented",
        enforcement: requiresFields("triggeredAbilities"),
        bindingPattern: /^backup \d+$/,
        binding:
            "convex/cards/abilities/triggers/backupTrigger.ts backupTrigger(n, grantedAbilities) factory",
        note: 'Issue #1315 — "backup N" static string is board-visible reminder data (matched by bindingPattern, e.g. "backup 1", "backup 2"), backupTriggerDescriptor(n, grantedAbilities) in triggerDescriptors is the enforcing CR 702.165a ETB triggered ability, parametrized on BOTH the counter count N and the card\'s own printed ability list below the Backup line (CR 702.165c — grantedAbilities is a literal subset of the card\'s own staticAbilities[], never invented). Routes entirely through existing machinery: the targeted-ETB-trigger foundation (`enteredTrigger` + `targetRequirement`, CR 603.3d/issue #1193, Flametongue Kavu precedent) for "put N +1/+1 counters on target creature", the `counters` Op (CR 122, issue #841) for the counter placement, and the `grantAbility` Op (CR 611.2a/613.1f, issue #843, Dash\'s haste-grant precedent) for the until-end-of-turn ability grant. Issue #1665 widened the grant to NON-keyword abilities: `backupTrigger(n, grantedAbilities, grantedTriggeredIds)` also emits a `grantAbility` Op carrying `grantedTriggeredId`, naming a `triggeredGrantTemplates[]` entry on the card itself, so a printed TRIGGERED ability below the Backup line is granted too (Guardian Scalelord: Flying AND its attack trigger, CR 702.165c). The ONE new piece is the `targetIsAnother` `if`-predicate (issue #1315, `EffectPredicate` union, convex/cards/types.ts) — an object-identity comparison ("if that\'s ANOTHER creature") the existing numeric/boolean predicate grammar had no shape for; gates the grant so a self-targeted Backup does not re-grant the source its own abilities. No new Op. Proven against a real, simple catalogue card needing ONLY Backup: Consuming Aetherborn (mom/black.ts, Backup 1 + Lifelink). Guardian Scalelord (moc/white.ts, vintage-cube pool) SHIPPED in #1378 (the dynamic `mvFilter: { max: "sourcePower" }` cap its attack trigger needed) and is the reference shape for the non-keyword grant (#1665). Death-Greeter\'s Champion (moc/red.ts) stays a stub too — ALSO needs Dash (CR 702.109a, separate ticket).',
    },
    // 702.166 Bargain
    {
        id: "bargain",
        name: "Bargain",
        kind: "keyword-ability",
        cr: "702.166",
        status: "implemented",
        enforcement: requiresFields("kickers"),
        binding:
            'staticAbilities "bargain" + kickers[] entry bargainCost() (cards/abilities/bargain.ts, ADDITIONAL_COST_KEYWORDS row "bargain")',
        note: 'CR 702.166a: an optional additional cost, so a kickers[] entry (ADR 0085) with one permanent leg — sacrifice one artifact, enchantment or token (`any` of three filters) — paid through the cast\'s explicit sacrifice selection. Its ADDITIONAL_COST_KEYWORDS row says countsAsKicked:false (CR 702.33d), so the payment lands in unkickedCostPayments; CR 702.166b "bargained" is { additionalCostPaid: "bargain" }, which the compiler reads from "if this spell was bargained" (kickedConditionRule). gatesTargets:true carries CR 702.166d through the kicker announcement encodings. CR 702.166c (linked abilities) is the per-id payment record. No twin trigger, not repeatable. The client cast dialog and the Bot kicker axis offer it as any optional cost entry.',
    },
    // 702.167 Craft
    {
        id: "craft",
        name: "Craft",
        kind: "keyword-ability",
        cr: "702.167",
        status: "planned",
    },
    // 702.168 Disguise
    {
        id: "disguise",
        name: "Disguise",
        kind: "keyword-ability",
        cr: "702.168",
        status: "planned",
    },
    // 702.169 Solved
    {
        id: "solved",
        name: "Solved",
        kind: "keyword-ability",
        cr: "702.169",
        status: "implemented",
        enforcement: requiresFields("caseSections"),
        binding:
            "CardDefinition.caseSections → expandCaseSections (cards/abilities/caseSections.ts) + the becomeSolved Op + CardInstanceState.solved",
        note: 'Issue #14349. The keyword ability AND the "To solve" line it is printed with (CR 720), declared as data and expanded at the `getDefinition` seam beside the Class level bars and the station symbols. CR 720.3a: "To solve — [Condition]" becomes a triggered ability at the beginning of its controller\'s end step whose condition is an intervening "if" (CR 603.4), live only while the Case is unsolved, and whose effect is the `becomeSolved` Op on `$source`. CR 720.3b: solved is the designation `CardInstanceState.solved`, written only by `becomeSolvedOnCard`, cleared on every departure (CR 400.7), never copied; the board shows it as a badge. CR 702.169b/c: the statics, replacements and triggers of the "Solved" section go through the gates Class and station share (`sectionGates.ts`). CR 702.169d: its activated abilities carry the declarative `functionsWhileSolved`, read by `sectionAbilityGateOpen` at every site `exhaustGateOpen` is. The compiler reads the `case` layout whole (`oracle/grammar/caseSections.ts`): a condition or a line it cannot read refuses the card. NOT covered: the "whenever you solve a Case" event another card prints (Case File Auditor).',
    },
    // 702.170 Plot
    {
        id: "plot",
        name: "Plot",
        kind: "keyword-ability",
        cr: "702.170",
        status: "implemented",
        enforcement: requiresFields("plot"),
        binding: "convex/gre/plot.ts",
        note: "Special-action capability (engine infra, NOT an Effect Script Op, issue #3219). CR 702.170a/b / 116.2k: the plot cost is `CardDefinition.plot` (compiled from a `Plot {cost}` keyword line); the special action is the `plot` Move kind (a member of `SPECIAL_ACTION_MOVE_KINDS`, gre/moves.ts), gated by `canPlot` (own main phase, empty stack, priority, affordable — gre/plot.ts) and committed by `applyPlot` (the `plotCard` mutation, convex/game.ts) / `plotInSearch` (the Bot's sandboxes); the hand card's `canPlot` projection drives the client's Plot menu entry. CR 702.170c/d: `becomePlotted` stamps the PLOTTED designation (`CardInstanceState.plottedOnTurn`, independent of the plot ability). The owner's cast permission is DERIVED from it at read time (`exileCastPermission`, gre/castCost.ts: any later turn, free as an alternative cost, CR 118.9, at sorcery timing via `castNeedsSorceryWindow`, gre/rules.ts), never written into the `castableFromExile*` grant record, so it coexists with another effect's grant, each with its own cost and timing (`castsUnderPlotPermission`). Every exile-cast consumer asks that one authority. 702.170e/f: no shipped card refers to plotting or lets plot function outside the hand. Used by Pillage the Bog (OTJ).",
    },
    // 702.171 Saddle
    {
        id: "saddle",
        name: "Saddle",
        kind: "keyword-ability",
        cr: "702.171",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        bindingPattern: /^saddle \d+$/,
        binding:
            "convex/cards/abilities/mount.ts withSaddle/saddleAbility factory + gre/tapOtherCost.ts totalPower cost shape + the becomeSaddled Op",
        note: '"saddle N" is board-visible reminder data on a Mount\'s `staticAbilities[]` (matched by bindingPattern); `saddleAbility({name, n})` in `activatedAbilities` is the enforcing CR 702.171a activated ability, and `withSaddle(def, n)` appends BOTH from one call, so a Mount can never print the keyword and enforce nothing. COST and TIMING ride Crew\'s rails unchanged: `cost.tapOtherFilter` with the `totalPower` shape (one pending picker `PendingActivation.tapOtherChoice`, one mutation `selectActivationCost`, one predicate module `gre/tapOtherCost.ts` consulted by the server, the Brain\'s move enumerator and the client affordability hint) plus `sorcerySpeedOnly` for "Activate only as a sorcery"; `tapOtherCandidates` excludes the source and every tapped permanent ("other untapped creatures you control") and summoning sickness is not a gate (CR 302.6 governs a creature\'s own {T}). EFFECT: the `becomeSaddled` Op on `$source` stamps the CR 702.171b designation `CardInstanceState.saddled` (mirrored on `PermanentView`, rendered as the board\'s saddled badge) — not a counter, not a layer effect, not a copiable value; cleared at cleanup (CR 514.2, `CARD_FIELD_LIFECYCLE` scope `turn`) and on every zone change (CR 400.7, scope `zone-change` + the departure funnel). Re-saddling a saddled permanent is a legal no-op, which the Brain skips. READ by "if this creature is (n\'t) saddled" through the battlefield-only `EffectCardFilter.saddled` on `objectMatchesFilter`, which answers with the source\'s last known information once it has left the battlefield (CR 608.2h, the stack item\'s `sourceLki`). Compiled from "Saddle N" by the keyword-line grammar. The "saddles Mounts as though its power were N greater" rider is `saddlePowerBonus` (CR 702.171c, issue #14366), read only by a cost marked `tapOtherFilter.saddles` — Crew\'s `crewPowerBonus` never pays a saddle cost. NOT covered (no card in the pool needs it): CR 702.171c\'s "saddles"/"becomes saddled" trigger events. First card: Caustic Bronco (sets/otj/black.cards.ts).',
    },
    // 702.172 Spree
    {
        id: "spree",
        name: "Spree",
        kind: "keyword-ability",
        cr: "702.172",
        status: "implemented",
        enforcement: requiresFields("kickers"),
        binding: "spree",
        note: 'CR 702.172a "Choose one or more modes. As an additional cost to cast this spell, pay the costs associated with those modes." The mode half is a `ModeSelection` of one to all modes; the cost half is the ADR 0085 additional-cost family: one `kickers[]` entry per mode, `keyword: "spree"`, linked by `KickerCost.forMode`. Its ADDITIONAL_COST_KEYWORDS row says `countFromModes: "per-chosen-mode"`, so `withModeDerivedPayments` writes the payments from the announced modes (announceCast and the Bot\'s enumerator alike) and no dialog or Bot axis offers them; `foldKickerCosts` charges the mana on top of a printed, alternative or waived cost (CR 118.9d). The castability gate (`canPotentiallyPayCost`) prices the spell with its cheapest choosable mode, never on the printed cost alone. A cast during resolution offers only the modes it can pay for and target (`castableSpreeModes`) and charges the chosen one even when the mana cost is waived (`castChosenSpell`). Never kicked (CR 702.33d); a copy keeps its modes and owes nothing (CR 700.2g). Compiled from the "Spree" head and its "+ {cost} — effect" lines. First card: Three Steps Ahead (OTJ).',
    },
    // 702.173 Freerunning
    {
        id: "freerunning",
        name: "Freerunning",
        kind: "keyword-ability",
        cr: "702.173",
        status: "planned",
    },
    // 702.174 Gift
    {
        id: "gift",
        name: "Gift",
        kind: "keyword-ability",
        cr: "702.174",
        status: "implemented",
        enforcement: requiresFields("kickers"),
        binding:
            'convex/cards/abilities/gift.ts (giftCost / giftTrigger / giftSpellOps) + convex/gre/kicker.ts (kickers[] entry, keyword: "gift") + convex/gre/gift.ts (GIFT_GIVEN)',
        note: 'CR 702.174a is TWO abilities, both shipped. COST HALF: "As an additional cost to cast this spell, you may choose an opponent" is a legless kickers[] entry with `keyword: "gift"` (giftCost), the Offspring shape: an optional toggle in the cast-cost dialog and on the Bot kicker axis, paid at most once, never "kicked" (CR 702.33d; ADDITIONAL_COST_KEYWORDS row countsAsKicked:false), read back as "the gift was promised" (CR 702.174k) by { additionalCostPaid: "gift" }. The engine is two-player (ADR 0010), so the chosen opponent is the one opponent and every delivery names "opponent". SECOND HALF (CR 702.174b): on a permanent the twin trigger giftTrigger ("When this permanent enters, if its gift cost was paid, [effect]"), linked by additionalCostTwin and gated at check time and at resolution like offspringTrigger; on an instant or sorcery giftSpellOps, the `if` branch the spell\'s Effect Script opens with (CR 702.174j: before every other spell ability, and never if the spell leaves the stack unresolved). The row\'s requiresTrigger is "on-permanent", so the catalogue twin guard demands the trigger of a permanent card only. DELIVERIES (CR 702.174d–i) compose shipped Ops for the opponent: card = draw; Food / Treasure = createToken of the shared spec; tapped Fish = createToken FISH_TOKEN entersTapped; Octopus = createToken OCTOPUS_TOKEN; extra turn = extraTurn. GIVE-A-GIFT (CR 702.174c): the resolver emits GIFT_GIVEN { playerId } as a gift-paid instant/sorcery or a permanent\'s gift trigger begins a fresh resolution past the target-legality gate (emitGiftGivenIfGiven, gre/gift.ts) — an engine event, not an Op; read by giftGivenTrigger. CR 702.174m (a part that has its effect only if the gift was promised chooses its targets only then): on a permanent the promised ETB trigger is check-time gated on the payment, so an unpromised trigger announces no target; on an instant or sorcery the promise opens the two kicker announcement encodings, kickedTargetRequirement (the swapped requirement of an "instead" clause) and announcedOnlyIfKicked (a group only the promised clause names), through the keyword row\'s gatesTargets flag (targetGatePaid, gre/kicker.ts: announceCast, the castability gate, the Bot enumerator) and announcedCardRequirement (the CR 608.2b re-check and the CR 707.10c retarget). The compiler reads "if the gift was promised" in the permanent form, and "If the gift was promised, instead …" / "If the gift wasn\'t promised, …" on a spell, and the ADDITIVE "If the gift was promised, <effect>" — its "also" dropped for a subject the sentence before it acted on (giftSentenceRule).',
    },
    // 702.175 Offspring
    {
        id: "offspring",
        name: "Offspring",
        kind: "keyword-ability",
        cr: "702.175",
        status: "implemented",
        enforcement: requiresFields("kickers"),
        binding:
            'convex/cards/abilities/offspring.ts (offspringTrigger) + convex/gre/kicker.ts (kickers[] entry, keyword: "offspring")',
        note: 'CR 702.175a is TWO abilities, and BOTH ship (issue #2079). COST HALF: "You may pay an additional [cost] as you cast this spell" — word for word Kicker\'s cost half (CR 702.33a) — is a kickers[] entry carrying the ADR 0085 discriminator `keyword: "offspring"`, whose ADDITIONAL_COST_KEYWORDS row (gre/kicker.ts) states countsAsKicked: false: CR 702.33d defines "kicked" over kicker costs alone, so an offspring payment lands in StackItem.unkickedCostPayments and is invisible to wasKicked, the count "kicker" ETB tally, { kickerCount: true }, the kicked target-requirement swap and the spellWasKicked filter, while { additionalCostPaid: "<id>" } still reads it. It is an ADDITIONAL cost, never an alternative one (CR 601.2f), and `allowsMulti: false` — CR 702.175 has no "any number of times" clause. TRIGGER HALF: "When this permanent enters, if its offspring cost was paid, create a token that\'s a copy of it, except it\'s 1/1" is the reusable template `offspringTrigger(cardName, costId)` (cards/abilities/offspring.ts), the shape the retired Dash trigger established for the other keyword that means two abilities. It takes the COST ENTRY\'s id, which is what makes CR 702.175b work: a card with two instances of offspring declares two entries with distinct ids and two triggers, each reading only its own payments. The intervening if (CR 603.4) is two checks and neither is a declared interveningIf: a check-time `conditionOnSelf` (additionalCostPaidCondition) so an unpaid cost announces nothing, and a resolution-time `if { additionalCostPaid }` branch inside effects[] that reads the RESOLVING STACK ITEM\'s own payment record. Blink is not the reason for that shape (issue #2042 retired it: resolveTopOfStackInner prefers the departure-time StackItem.sourceLki snapshot over the live permanent); CR 707.10 is — an ability COPY is put on the stack without re-running matches, so the check-time gate never runs for one and only the resolution-time branch gates it. The body is one already-exercised Op: createTokenCopy with CR 707.2\'s except clause as `except: { basePower: 1, baseToughness: 1 }` (issue #2076), resolving its source through the LKI store (ADR 0086 / issue #2075) so a creature killed in response to the trigger still produces the token from its last known copiable values (CR 608.2h / 111.12). Both halves are linked by TriggeredAbility.additionalCostTwin and the link is guarded BIDIRECTIONALLY, catalogue-wide and keyword-generically off ADDITIONAL_COST_KEYWORDS.requiresTrigger (cards/__tests__/additionalCostKeywords.test.ts) — a cost entry with no twin trigger and an orphan twin both fail CI, so Gift (CR 702.174) and Casualty inherit both directions by adding a table row. Used by Intrepid Rabbit.',
    },
    // 702.176 Impending
    {
        id: "impending",
        name: "Impending",
        kind: "keyword-ability",
        cr: "702.176",
        status: "implemented",
        enforcement: expandedBy(
            "expandImpending",
            "impending",
            "entersWith",
            "triggeredAbilities"
        ),
        bindingPattern: /^impending \d+$/,
        note: 'convex/cards/abilities/impending.ts — CR 702.176a is FOUR abilities, shipped as a COMPOSITION of Warp\'s cost half and Bestow\'s and Vanishing\'s expansions (issue #1970). (1) The alternative cost is `CardDefinition.impending`, the `AlternativeCost` shape `dash`/`warp` use, resolved by `getAlternativeCost`/`affordableAlternativeCosts`; choosing it stamps `impended: true` at every cast-commit site in `convex/game.ts` and in the cast-mode census (`gre/castMode.ts`), and the marker rides onto the permanent ("this permanent\'s impending cost was paid" — an INSTANCE fact, cleared on any zone change, CR 400.7). The other three are expanded from the `"impending N"` keyword string at the getDefinition seam (ADR 0054): (2) an `entersWith` replacement (CR 614.1c) counted `{ ifImpended: N }`, so a hard-cast copy enters with no time counters; (3) a self-applying layer-4 `type-remove` of Creature gated on `impended && time > 0`, re-read at every derivation of the layers-2-to-5 walk, so the last counter coming off makes it a creature with no event involved; (4) a `phaseTrigger` at the controller\'s END_STEP with the CR 603.4 intervening-if on the same condition, removing one time counter (no sacrifice tail). The Oracle grammar emits both halves from the "Impending N—[cost]" line (`impendingRule`, `oracle/grammar/slots/keywordLine.ts`). Used by Overlord of the Balemurk.',
    },
    // 702.177 Exhaust
    {
        id: "exhaust",
        name: "Exhaust",
        kind: "keyword-ability",
        cr: "702.177",
        status: "implemented",
        enforcement: requiresFields("activatedAbilities"),
        binding: "convex/gre/exhaust.ts",
        note: 'CR 702.177a: "Exhaust — [Cost]: [Effect]" compiles to an activated or mana ability carrying `exhaust`, spent per ability and per object on `CardInstanceState.exhaustedAbilities` (cleared on re-entry, CR 400.7) by `recordActivation` and, for a for-mana tap, by `recordExhaustOnManaTap` (given back when the tap is reversed). One gate, `exhaustGateOpen`, read by `activationPreconditionViolation` (server, Bot enumerator, client hint) and by the mana-ability readers. CR 702.177b ("as long as you haven\'t activated an exhaust ability this turn") has no reader: an effect that says it stays unparsed, as does a trigger on activating an exhaust ability.',
    },
    // 702.178 Max Speed
    {
        id: "max-speed",
        name: "Max Speed",
        kind: "keyword-ability",
        cr: "702.178",
        status: "planned",
        note: 'The triggered and static forms ship: "Max speed — <trigger>" compiles to the `you-have-max-speed` gate (`convex/cards/compiledTriggers.ts`, CR 702.178a), and "Max speed — <static ability>" to `pt-buff` / `keyword-grant` / `cost-modifier` statics carrying the same condition (`convex/cards/compiledStatics.ts`): the permanent\'s own buff and keywords, a grant to other creatures beside its own, or any static clause the grammar reads whose effects have a condition slot. The replacement forms ship as compiled replacement descriptors carrying the gate, read as the event is replaced (`convex/cards/compiledReplacements.ts`): "If you would draw a card, draw two cards instead" (`draw-count`) and "… it deals that much damage plus N instead" (`damage-bonus`). The graveyard forms (CR 702.178b) ship too: "Max speed — <cost>, Exile this card from your graveyard: <effect>" lowers to a graveyard ability carrying `requiresMaxSpeed`, and "Max speed — You may cast this card from your graveyard" to `castableFromOwnGraveyard` gated by `castableFromOwnGraveyardRequiresMaxSpeed`, both reading the owner\'s speed (`activationPreconditionViolation`, `intrinsicGraveyardCastScope`). The battlefield activated and mana ability forms ship as well: "Max speed — <cost>: <effect>" and "Max speed — <cost>: Add <mana>" lower to the same `requiresMaxSpeed`, read by `activationPreconditionViolation` for a stack ability and by the mana-tap sites (`getManaTapOptionsDetailed`, `getActivatedManaAbility`, through `maxSpeedGateOpen`) for a mana ability. A static clause whose effect has no condition slot (a replacement no frame reads, an alternative cost) fails whole, so those cards stay unparsed rather than losing the gate.',
    },
    // 702.179 Start Your Engines!
    {
        id: "start-your-engines",
        name: "Start Your Engines!",
        kind: "keyword-ability",
        cr: "702.179",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "convex/gre/speed.ts",
        note: 'Issue #7502. `PlayerState.speed` (absent = no speed, CR 702.179b; read as 0, CR 702.179f), the CR 704.5aa state-based action, the source-less CR 702.179d trigger heard at `recordLifeLost` and resolved off its `speed` designation, and CR 702.179e `hasMaxSpeed`. Speed as a value (CR 702.179f) is the `{ speed: { of } }` EffectValue (`SpellContext.getSpeed`) and the `"speed"` cost-reduction census (`CensusDrivenCostReduction`). CR 702.179c has no reader until a card prints an increase: no card in the corpus does.',
    },
    // 702.180 Harmonize
    {
        id: "harmonize",
        name: "Harmonize",
        kind: "keyword-ability",
        cr: "702.180",
        status: "implemented",
        enforcement: requiresFields("harmonize"),
        binding: "convex/gre/harmonize.ts",
        note: 'Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op). CR 702.180a is three static abilities, one seam each: (1) the graveyard cast for `CardDefinition.harmonize` — `castRawManaCost` / `graveyardCastMechanism` ("harmonize", after escape and flashback) / `locateCastSource` / `getLegalActions`; (2) the reduction — the creature is an ANNOUNCEMENT choice (CR 702.180b), `announceCast`\'s `harmonizeCreatureId`, carried on `PendingTarget`/`PendingCast.harmonizeTapCreatureId`; `applyHarmonizeReduction` takes its power (negative = 0) off the generic part of the already-modified total at both commit sites (CR 601.2f), and `commitCast` taps it as the cost is paid (a creature tapped meanwhile makes the commit stale). Not a {T} cost, so a summoning-sick creature may tap (CR 302.6). The gate prices the largest reduction any untapped creature buys (`largestHarmonizeReduction`); (3) the exile — `graveyardCastStackFlags` stamps the exile-any-time-it-leaves-the-stack flags. Bot: the enumerator names the largest-power creature on the cast Move (`harmonizeCreatureId`, emerge\'s victim rule), prices and keeps the tap plan off it; both search sandboxes tap it. UI: the graveyard button reads "Harmonize" and asks for the creature first (`harmonize-creature-dialog.tsx`). Emitted by the Oracle grammar from the "Harmonize [cost]" line (`harmonizeRule`). Used by Channeled Dragonfire, Mammoth Bellow, Roamer\'s Routine, Unending Whisper, Ureni\'s Rebuff, Winternight Stories.',
    },
    // 702.181 Mobilize
    {
        id: "mobilize",
        name: "Mobilize",
        kind: "keyword-ability",
        cr: "702.181",
        status: "implemented",
        enforcement: expandedBy("expandMobilize", "triggeredAbilities"),
        bindingPattern: /^mobilize \d+$/,
        binding: "convex/cards/abilities/mobilize.ts expandMobilize",
        note: 'Issue #2611 — "mobilize N" is a TRIGGERED ability (CR 702.181a), expanded IMPLICITLY from the `staticAbilities` string at the `getDefinition` seam (`expandMobilize`, `convex/cards/registry.ts`, ADR 0054 — the annihilator/firebending shape). Fully declarative: an `attacksTrigger({ scope: "self" })` whose body is `createToken` (WARRIOR_TOKEN, `count: N`, `entersTapped` + `entersAttacking`, CR 508.4) with `bindAll` naming every token as a picks binding, then ONE `delayedTrigger` (`timing: "next-end-step"`, CR 603.7a) freezing them by a `{ select: { set: "bound" } }` list capture and sacrificing them (picks-form `sacrifice`). The tokens enter attacking without being declared, so they fire no attackers-declared trigger and ignore attack restrictions and costs (CR 508.4c, `joinCombatAttacking`); which defender each attacks is the CR 508.4 as-enters `attack-target` choice. Emitted by the Oracle grammar from the "Mobilize N" keyword line (`mobilizeRule`, `oracle/grammar/slots/keywordLine.ts`). Used by Voice of Victory.',
    },
    // 702.182 Job select (issue #2610) — identical shell to Living Weapon
    // (CR 702.92) with a 1/1 colorless Hero token instead of the 0/0 Germ;
    // both route through the generalized `equipmentAttachTokenTrigger`
    // factory.
    {
        id: "job-select",
        name: "Job Select",
        kind: "keyword-ability",
        cr: "702.182",
        status: "implemented",
        enforcement: expandedBy(
            "expandEquipmentAttachTokens",
            "triggeredAbilities"
        ),
        binding:
            "jobSelect() self-ETB enteredTrigger — createToken (HERO_TOKEN, bind) + attach Op (ADR 0065), via the shared equipmentAttachTokenTrigger() factory (abilities/equipment.ts)",
    },
    // 702.183 Tiered
    {
        id: "tiered",
        name: "Tiered",
        kind: "keyword-ability",
        cr: "702.183",
        status: "implemented",
        enforcement: requiresFields("kickers"),
        binding: "tiered",
        note: 'CR 702.183a "Choose one. As an additional cost to cast this spell, pay the cost associated with that mode." Spree\'s machinery under a mode list of exactly one (no `modeSelection`): one `kickers[]` entry per mode, `keyword: "tiered"`, linked by `KickerCost.forMode`; its ADDITIONAL_COST_KEYWORDS row says `countFromModes: "per-chosen-mode"`, so `withModeDerivedPayments` writes the chosen mode\'s payment (announceCast and the Bot\'s enumerator alike), `foldKickerCosts` charges it on top of a printed, alternative or waived cost (CR 118.9d), the castability gate prices the cheapest choosable mode, and a cast during resolution offers only the modes it can pay for and target. A {0} mode owes nothing beyond the printed cost. Never kicked (CR 702.33d); a copy keeps its mode and owes nothing (CR 700.2g). Compiled from the "Tiered" head and its "• Name — {cost} — effect" lines. First card: Fire Magic (FIN).',
    },
    // 702.184 Station
    {
        id: "station",
        name: "Station",
        kind: "keyword-ability",
        cr: "702.184",
        status: "implemented",
        enforcement: requiresFields("stationThresholds"),
        binding: "convex/cards/abilities/station.ts",
        note: 'Issue #10528. The keyword ability AND the station symbols it is printed with (CR 722), declared as data (`CardDefinition.stationThresholds`) and expanded at the `getDefinition` seam beside the Class level bars (`expandStationThresholds`), so a station card is a card-file edit. CR 702.184a: the station ability (had at all times, CR 722.4) is a `tapOtherFilter { count: 1 }` cost (the Hand of Justice leg — the source is never a candidate, so "another"), `sorcerySpeedOnly`, and the already-exercised `counters` Op adding `"charge"` to `$source`, its count `{ ref: "$costTapped.power" }`: `$costTapped` is a new implicit ability-site binding (the `$host` shape) seeded from `StackItem.costTapped`, the one permanent a single-pick tap-other leg tapped, recorded by both commit paths (`activation.ts`, the search\'s `applyActivationCostsForSearch`). It reads the creature LIVE as the ability resolves (CR 608.2h) and, once it has left, the last known power/toughness stamped at the battlefield-departure funnel (the enlist precedent). CR 722.2a: each striation\'s keywords become self `keyword-grant`s, its statics and triggers are wrapped by the section gates shared with Class (`sectionGates.ts`), and its activated abilities carry the declarative `functionsAtStationCharge`, read by `sectionAbilityGateOpen` at every site `exhaustGateOpen` is (`activationPreconditionViolation`, the mana-tap sites, the client listing, the Bot damage reach) — all charge-gated (N or more). CR 722.2b: the striation holding the P/T box adds a layer-4 `type-add` Creature and a layer-7b `pt-set`; CR 722.2c: a station card declares no top-level P/T. CR 702.184c (a static making station use another characteristic): no card in the catalogue prints one; the `$costTapped.power` read is where it would substitute. No new Op. Proven via synthetic definitions (`convex/cards/__tests__/station.helper.ts`) until the Tron cards ship (issues #10552, #10554, #10561).',
    },
    // 702.185 Warp
    {
        id: "warp",
        name: "Warp",
        kind: "keyword-ability",
        cr: "702.185",
        status: "implemented",
        enforcement: requiresFields("warp"),
        binding: "warp",
        note: 'CR 702.185a represents TWO static abilities that function while the card is on the stack, one of which creates a delayed triggered ability. All of it is engine infra (issue #1268), first shipped against a synthetic probe (`convex/gre/__tests__/fixtures/warpProbe.ts`) on the `dash`/`evoke` precedent for a capability with no consuming card; Quantum Riddler (`cards/sets/eoe/blue.ts`, issue #3294) is the first card to declare it, and the probe stays as the keyword\'s own coverage. (1) The alternative-cast static ability: `CardDefinition.warp` reuses the `AlternativeCost` shape with a pure MANA leg, the Dash shape (CR 118.9 already governs paying it, and 702.185a says so explicitly — "follows the rules for paying alternative costs in rules 601.2b and 601.2f-h"). `gre/alternativeCost.ts`\'s `getAlternativeCost`/`affordableAlternativeCosts` resolve the field alongside `evoke`/`dash`/the generic `alternativeCosts[]`, the cast-commit sites in `convex/game.ts` tag the resulting stack item `warped: true` whenever the chosen alt cost === `def.warp` (compared by reference), and the cast-mode census (`gre/castMode.ts`) stamps the same marker inside both search executors. (2) The delayed exile + recast permission: `gre/warp.ts`. `scheduleWarpExile` creates the delayed ability at the permanent\'s entry (`finalizeSpellResolution`), `fireDelayedTriggers` puts a `warpTrigger` StackItem on the stack at the next end step (`buildWarpExileTrigger`, the `reboundTrigger` shape), and `applyWarpExile` exiles the permanent and opens the recast window. Engine-owned rather than a DSL `warpTrigger` template the way Dash\'s second half is, for ONE reason: CR 400.7. The ability exiles "the permanent this spell becomes", so at fire time it must decide whether the object under that id is still the SAME one — a permanent that left and returned is a new object — and no check-time predicate available to a delayed body can ask that. The answer is the marker itself: `resetBattlefieldTransientState` clears `warped` on the way out. (3) The recast window is DERIVED from `warpExiledOnTurn` at read time ("after the current turn has ended"), so a grant on the same card coexists. Honoured at the one shared authority `exileCastPermission` (`gre/castCost.ts`), which `getLegalActions`, `findCastableExileCard`, the exile projection, the land-play leg and the Bot\'s non-hand cast enumeration all read. 702.185b/c ship as DERIVABLE STATE only (`CardInstanceState.warpExiledOnTurn`, `PlayerState.spellsWarpedThisTurn`): no card refers to "a warped card in exile" or "a spell was warped this turn" yet, and both facts are observable only at the moment they happen, so they are recorded rather than left to be re-derived. "Was cast for its warp cost" on a PERMANENT is read by the battlefield-only `EffectCardFilter.warped` on `objectMatchesFilter` (issue #14346, first reader Full Bore).',
    },
    // 702.186 ∞ (Infinity)
    {
        id: "infinity",
        name: "∞ (Infinity)",
        kind: "keyword-ability",
        cr: "702.186",
        status: "planned",
    },
    // 702.187 Mayhem
    {
        id: "mayhem",
        name: "Mayhem",
        kind: "keyword-ability",
        cr: "702.187",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "convex/gre/mayhem.ts",
        note: 'Cost-system / keyword-cast capability (engine infra, NOT an Effect Script Op). CR 702.187b "Mayhem [cost]" is `CardDefinition.mayhem` (emitted by `mayhemRule` from the keyword line); the costless CR 702.187c form is the bare `staticAbilities` keyword. The memory is the turn stamp `CardInstanceState.discardedOnTurn`, written by `discardToGraveyard` only when the discard lands the card in its owner\'s graveyard (a madness exile or a graveyard redirect stamps nothing) and deleted by `noteGraveyardDeparture` (CR 400.7); "discarded this turn" is `discardedOnTurn === state.turn`, so no cleanup sweep can end it inside a CR 514.3a priority window. A nonland card casts through `graveyardCastMechanism` ("mayhem", after escape/flashback/harmonize/retrace, before every permission that pays the printed cost): `castRawManaCost` prices the mayhem cost, `getLegalActions` gates it with normal timing, `locateCastSource` claims it, and the spell resolves into the graveyard (no exile rider). A costless-mayhem land is played as the turn\'s land play (`graveyardLandPlayPermitted`), spending no player-wide permission. Bot: the graveyard cast and land-play enumerators read the same predicates. UI: the graveyard button reads "Mayhem" (castKind "mayhem"); a land gets the graveyard Play affordance.',
    },
    // 702.188 Web-slinging
    {
        id: "web-slinging",
        name: "Web-slinging",
        kind: "keyword-ability",
        cr: "702.188",
        status: "implemented",
        enforcement: requiresFields("alternativeCosts"),
        binding:
            "convex/gre/alternativeCost.ts (CostLegs.permanent, action return) + convex/oracle/grammar/slots/keywordLine.ts (webSlingingRule)",
        note: 'CR 702.188a — an alternative cost (CR 118.9), issue #14347. Cost-system infra, NOT an Effect Script Op: a web-slinging card declares one `alternativeCosts` entry `{ id: "web-slinging", mana, permanent: { action: "return", filter: { types: "Creature", tapped: true }, count: 1 } }`. The mana leg, the caster\'s pick of the returned creature, cost modifiers, the client\'s alt-cost picker and the Bot\'s `enumerateCastMoves` are the shared alternative-cost path, unchanged. The creature must already be tapped as the cost is announced: a mana creature the caster means to tap for this spell is tapped first and its mana floats (the Bot does not find that line: it returns only a creature tapped before the cast). The Oracle grammar emits the entry from the "Web-slinging [cost]" line (`webSlingingRule`). A card reading "if it was cast using web-slinging" (Spiders-Man, Heroic Horde; Scarlet Spider, Ben Reilly) or granting web-slinging to other spells (Peter Parker) is a different ability and stays a grammar gap.',
    },
    // 702.189 Firebending N — TLA (Avatar: The Last Airbender), issue #3235.
    // A parametrized keyword that DOES appear literally in `staticAbilities[]`
    // ("firebending 4"), so `bindingPattern` is what the name-authority guard
    // checks a card against — annihilator's shape, not earthbend's (earthbend
    // is a keyword ACTION invoked as a verb inside an effect and never appears
    // on a permanent's keyword line).
    {
        id: "firebending",
        name: "Firebending",
        kind: "keyword-ability",
        cr: "702.189",
        status: "implemented",
        enforcement: expandedBy("expandFirebending", "triggeredAbilities"),
        bindingPattern: /^firebending \d+$/i,
        binding:
            'expandFirebending (cards/abilities/firebending.ts) → attacksTrigger + the addMana Op\'s persistsUntil: "end-of-combat"',
        note: 'CR 702.189a: "Firebending is a triggered ability. \'Firebending N\' means \'Whenever this creature attacks, add N {R}. Until end of combat, you don\'t lose this mana as steps and phases end.\'" Desugared at the single `getDefinition` seam (the ADR 0054 pattern annihilator, hideaway and exalted/prowess share) into ONE `attacksTrigger` per declared instance, `scope: "self"`, whose whole body is the already-shipped `addMana` Op (CR 106.1, issue #850) — no firebending-specific Op, no new primitive, no `resolve()` (primitive-reuse mandate). What the keyword DID need was a mana LIFETIME, which no engine mana had: the issue brief\'s premise that a "designated-source pool that persists past its step" already existed does not hold — `RestrictedMana` is documented as emptying with the fungible pool at every CR 500.5 boundary, and a grep for a duration/`doesNotEmpty` flag on any mana path returned nothing. So `addMana` gained one orthogonal optional field, `persistsUntil: ManaPersistence` (today the single member `"end-of-combat"`), threaded through `SpellContext.addManaTo` into `addRestrictedManaToPool`. A persistent unit is the Arena of Glory shape (issue #3354): a tagged `restrictedMana` entry with NO `restriction`, NO `castableCardId` and NO rider, so `restrictedUnitAllowsSpell` / `restrictedUnitAllowsAbility` both admit it for any cost — it is plain red mana that merely outlives its step. It lives in the tagged list rather than the fungible `manaPool` for the mundane reason that a `Record<string, number>` count map has nowhere to record a lifetime. `persistsUntil` joins the CR 106.4 bucket key at the deposit, so a persistent unit never merges into an ephemeral one; and it is EXCLUDED, fail-closed, from `reverseRestrictedManaFromPool` and both `manaBalanceForRestriction` lookups, which all ask "is the mana this TAP produced still unspent" — a firebending unit was produced by a resolved trigger, not by tapping a source, so without the exclusion untapping a plain Mountain before spending its {R} would have decremented the firebending unit instead. The boundary itself is `manaPersistenceSurvives` (gre/state.ts), the single authority `emptyManaPools` (gre/phases.ts) consults: `"end-of-combat"` survives every combat STEP boundary except END_OF_COMBAT\'s own exit — which is also the combat PHASE\'s exit, since this engine models combat as six sibling `Phase` values with no separate phase token (see `advancePhase`\'s `endCombatStep` call, CR 511.2/500.5a). It fails CLOSED outside combat: a persistent unit that somehow floats into a main phase (an effect that ENDS the combat phase and skips past END_OF_COMBAT \u2014 CR 725.2, Mandate of Peace) empties at the very next boundary — "until end of combat" can only ever mean less time than the rest of the turn, never more. CR 702.189b ("An ability that triggers whenever a player firebends triggers whenever a firebending ability they control resolves") is N/A: no card in the catalogue triggers off "whenever a player firebends", the same disposition earthbend\'s CR 701.66b clause carries. First cards: Avatar Roku, the back face of The Legend of Roku, and the 4/4 red Dragon token its {8} ability creates (tla/red.ts) — the token carries the keyword on its own `staticAbilities`, which is what makes "grantable to a token" true by construction rather than by a second code path.',
    },
    // 702.192 Paradigm
    {
        id: "paradigm",
        name: "Paradigm",
        kind: "keyword-ability",
        cr: "702.192",
        status: "implemented",
        enforcement: READS_STRING,
        binding: "gre/paradigm.ts applyParadigmAbilities + createParadigmCopy",
        note: "Engine code at the end of `finalizeSpellResolution`, Epic's seam, so a spell that does not resolve does neither spell ability. \"Exile this spell\" exiles the card ahead of every graveyard redirect, as cipher's last instruction does; a copy ceases to exist instead (CR 707.10a). \"The first time a spell you control with this spell's name has resolved this game\" is read off the delayed triggers: the first resolution creates a `paradigm` instance on the repeating `each-own-precombat-main` timing (fired in `performPhaseEntry`'s PRECOMBAT_MAIN arm, scoped to its controller), and nothing removes it, so one of that name and controller exists exactly when such a spell resolved before. The instance is an ordinary inline-body delayed trigger whose body is `castDuringResolution { free }` (CR 707.12) on a payload binding; as it resolves, `createParadigmCopy` first creates the copy in its controller's exile from the card's definition (CR 707.2 copiable values, so the copy does not depend on the exiled card), and a resume finds the binding filled. The copy becomes a spell copy at the cast choke point (`onCardCopyCast`) and, declined or uncastable, ceases to exist (CR 704.5e, `checkCardCopySBA`). Wire: the trigger is a delayed-trigger stack item carrying its oracle text; the offer is the shared cast-during-resolution option pick. Bot: casting the card is an ordinary `cast` move; the offer is answered by the option-pick generator. Used by Restoration Seminar, Germination Practicum, Decorum Dissertation, Echocasting Symposium and Improvisation Capstone.",
    },
    // 702.195 Storied
    {
        id: "storied",
        name: "Storied",
        kind: "keyword-ability",
        cr: "702.195",
        status: "implemented",
        enforcement: READS_STRING,
        // Declared as the literal `staticAbilities: ["storied"]` string. A
        // STATIC ability (CR 702.195a), so it is a row of the static
        // designation grants (`gre/designationGrants.ts`, shared with Ascend):
        // checked at every site where a controlled permanent count can rise
        // and in the SBA sweep, giving the monotonic enduring story
        // (`PlayerState.enduringStory`, CR 702.195b) and reapplying the
        // continuous effects on a new grant (CR 702.195c). Card reads:
        // `hasEnduringStory` (`gre/enduringStory.ts`) in a static `condition`,
        // the `hasEnduringStory` Effect Script predicate.
        binding: "storied",
    },
    // 715.2 Chapter ability (Sagas, ADR 0078). CR 715.2 says literally "A
    // chapter symbol is a keyword ability", which is why this is a
    // `keyword-ability` row outside the CR 702 block rather than a new
    // `MechanicKind`. It is never a `staticAbilities[]` string — a Saga
    // declares `chapterAbilities[]` and the `getDefinition` seam desugars it —
    // so the name-authority guard has nothing to check here; the row documents
    // the binding. Read Ahead (CR 702.155, above) stays `planned`.
    {
        id: "chapter-ability",
        name: "Chapter Ability",
        kind: "keyword-ability",
        cr: "715.2",
        status: "implemented",
        enforcement: requiresFields("chapterAbilities"),
        binding:
            "CardDefinition.chapterAbilities → expandChapterAbilities (cards/abilities/sagas.ts) + finalChapter / checkSagaSacrificeSBA (gre/sagas.ts, gre/sba.ts)",
        note: 'CR 715.2b — "{rN} — [Effect]" means "When one or more lore counters are put onto this Saga, if the number of lore counters on it was less than N and became at least N, [effect]". Desugared at the single `getDefinition` choke point (the ADR 0054 pattern) into a `counterAddedTrigger`-built TriggeredAbility tagged with `chapterNumbers`, plus the CR 715.3a `entersWith` lore counter. The chapter condition is a TRIGGER condition evaluated once off the event payload (`total - added < N && total >= N`), never re-checked at resolution. `chapters: [1, 2]` (CR 715.2c "I, II —") is ONE ability, one Oracle line on the stack. Both CR 715 gates — the 715.3c precombat-main turn-based counter and the 715.4 sacrifice SBA — test for one or more EFFECTIVE chapter abilities (2026 rules), so a Saga under Blood Moon / Humility persists inert instead of being sacrificed. First card: History of Benalia (dom/white.ts).',
    },
    // 717.2 Class level bar (Class cards, CR 717). CR 107.16 and CR 717.2 both
    // say literally "a class level bar ... is a keyword ability", which is why
    // this is a `keyword-ability` row outside the CR 702 block rather than a
    // new `MechanicKind` — the `chapter-ability` (CR 715.2) treatment exactly.
    // It is never a `staticAbilities[]` string: a Class declares
    // `classLevelBars[]` and the `getDefinition` seam desugars it, so the
    // name-authority guard has nothing to check here; the row documents the
    // binding.
    {
        id: "class-level-bar",
        name: "Class Level Bar",
        kind: "keyword-ability",
        cr: "717.2",
        status: "implemented",
        enforcement: requiresFields("classLevelBars"),
        binding:
            "CardDefinition.classLevelBars → expandClassLevelBars (cards/abilities/classLevels.ts) + setClassLevelOnCard (gre/state.ts) + the setLevel Op",
        note: 'CR 717.2a — "[Cost]: Level N — [Abilities]" means "[Cost]: This Class\'s level becomes N. Activate only if this Class is level N-1 and only as a sorcery" AND "As long as this Class is level N or greater, it has [abilities]". Desugared at the single `getDefinition` choke point (the ADR 0054 / ADR 0078 pattern) into: one ActivatedAbility per bar, carrying the already-shipped `sorcerySpeedOnly: true` (CR 307.5 timing template) plus the new DECLARATIVE `classLevelBar: N` gate and a `setLevel` Op on `$source`; and every ability printed in that bar\'s text box section, level-gated at N or greater — statics through their own `applies` predicate (a RECOMPUTED read, so the band tracks the level live with no materialization pass), triggers through `matches` (the engine\'s only authority, tagged `classLevelSection` for readback the `chapterNumbers` way), activated abilities through the declarative `functionsAtClassLevel`. CR 717.3 needs no code: a top-section ability is declared on the definition like any other card\'s and the expander never touches it. THE LEVEL IS NOT A COUNTER (CR 717.4 / 711.7 — "class levels do not interact with level counters"): it is `CardInstanceState.classLevel`, a field of its own, so no counter-removal, counter-doubling or "for each counter" effect can see it, and CR 717.2b\'s "levels are not a copiable characteristic" needs no code either — `applyCopy` rewrites only copiable values, so a copy keeps its own level and a fresh token copy has none (level 1, CR 717.2d). The gate is declarative rather than a `canActivate` closure because `enumerateAbilityMoves` (gre/moves.ts) and `hasFlexibleActivation` (gre/evaluate.ts) both SKIP any ability carrying one — the Boast trap (CR 702.142a, issue #2375) — so a closure-gated level bar would be a move the Bot could never make. It is enforced server-side by `assertActivationTimingLegal` (convex/game.ts) and mirrored on every other activation surface: `isActivationTimingAllowed` (src/lib/card-utils.ts, the UI affordance), `enumerateAbilityMoves` (Bot Move legality) and `hasFlexibleActivation` (the hold-priority valuation term). "Levels are gained one at a time, upward only" is structural, not a check: at level L only the bar for L+1 passes the gate, and `setClassLevelOnCard` additionally refuses a level that is not strictly greater than the current one so no future producer can re-arm a spent "becomes level N" trigger. First card: Stormchaser\'s Talent (blb/blue.ts).',
    },
    // — (obsolete; see CR glossary "Unblockable (Obsolete)") Unblockable
    {
        id: "unblockable",
        name: "Unblockable",
        kind: "keyword-ability",
        cr: '— (obsolete; see CR glossary "Unblockable (Obsolete)")',
        status: "implemented",
        enforcement: READS_STRING,
        binding: "unblockable",
        note: 'combatRegistry.ts EvasionRule (global — no blocker qualifies). CR removed "Unblockable" as a keyword ability in 2018 (errata\'d to plain "can\'t be blocked" text); kept here because legacy card text and this engine\'s own cards still use the literal string.',
    },
];

/** CR 207.2c ability words with a real engine binding (as opposed to a plain
 *  `if`-predicate label with no registry row — Threshold, Delirium; see this
 *  file's header). Deliberately small: most ability words never earn a row. */
const ABILITY_WORDS: MechanicRow[] = [
    {
        id: "domain",
        name: "Domain",
        kind: "ability-word",
        cr: "702 preamble",
        status: "implemented",
        binding: "SpellContext.getDomain / EffectValue { domain: { of } }",
        note: "The number of basic land types among lands a player controls (0–5, CR 305.6 — a dual land contributes several), issue #1066. Reused by four sites: the `{ domain: { of } }` EffectValue grammar member (Tribal Flames, Wandering Stream, Ordered Migration, Worldly Counsel, Power Armor's pump), the shared `countDomain` helper feeding `StaticPTCDA.compute` closures (Kavu Scout, Wayfaring Giant, Exotic Curse, Strength of Unity), the dynamic `StaticAttackManaTax.costPerAttacker` function (Collective Restraint), and Coalition Victory's `winGame`-gating `if` predicate. FIFTH site, issue #1958 — the CR 601.2f cost-reduction amount: `CensusDrivenCostReduction` (`cards/types.ts`, `{ perCount, countMode: \"domain\" }`) is a count MODE on `StaticCostModifier.costReduction` / `CardDefinition.selfCostReduction`, resolved by `resolveCostReduction` (`gre/state.ts`) through the same `countDomain` scan. It is a separate shape from the permanent-count `CountDrivenCostReduction` because the thing counted differs in kind (three Forests are three PERMANENTS but one basic land TYPE). Used by Draco and Stratadon (`pls/colorless.ts`); the whole 601.2f apply site is shared, so the reduction is visible to castability (`canPotentiallyPayCost`), the payment path, auto-tap and the bot's `enumerateCastMoves` for free.",
    },
    {
        id: "devotion",
        name: "Devotion",
        kind: "ability-word",
        cr: "700.5",
        status: "implemented",
        binding:
            "SpellContext.getDevotion / EffectValue { devotion: { of, color } }",
        note: 'The number of mana symbols of a given colour among the mana costs of permanents a player controls (CR 700.5), issue #2070. NOT one of the official CR 207.2c italic ability words (`bun run cr grep "ability word"` — the list does not include "devotion"); filed here anyway, alongside Domain, because it graduated to the same shape of real engine primitive (`SpellContext.getDevotion`, a tenth `EffectValue` grammar member `{ devotion: { of, color } }`) and this registry has no narrower bucket for a CR 700.x term that earns a row. Counts coloured pips of `color` + `phyrexian[color]` pips (CR 105.2 — still a coloured symbol) + ONE per `hybrid` pair containing `color` (CR 700.5/105.2 — a `[U,R]` pair counts toward devotion to BOTH). Generic, `{X}`, and a mana-cost-less permanent (token, land) contribute 0 (CR 700.5a — computed live from the structured `ManaCost`, after copy/control/text-change effects but before any other continuous effect). Shared helper `countDevotion` (`cards/devotion.ts`, mirrors `countDomain`\'s shape) scans the live battlefield through `getInstanceManaCost`, the single mana-cost authority the layer-5 colour system and every mana-value reader already share. It takes one colour or a PAIR: CR 700.5\'s two-colour sentence ("devotion to [color 1] and [color 2]") counts each symbol that is either colour, or both, ONCE (a `[R,G]` hybrid pip adds one). Consumers: Thassa\'s Oracle (`thb/blue.ts`, single colour, via the `EffectValue`) and Xenagos, God of Revels (`bng/multicolor.cards.ts`, red and green, via `StaticEffectContext.getDevotion` in a `type-remove` `condition`). The `EffectValue` member stays single-colour; a static `countMode: "devotion"` twin (Nykthos, Gray Merchant) is deferred to whichever card needs it next (extract-on-second rule).',
    },
    {
        id: "crime",
        name: "Commit a crime",
        kind: "ability-word",
        cr: "700.13",
        status: "implemented",
        binding:
            "convex/gre/state.ts emitBecameTargetEvents (CRIME_COMMITTED) + crimeCommittedTrigger",
        note: 'CR 700.13 — a player commits a crime as they cast a spell, activate an ability, or put a triggered ability on the stack and that spell or ability targets at least one opponent, a permanent, spell or ability an opponent controls, and/or a card in an opponent\'s graveyard. Not a CR 207.2c ability word nor a CR 701 keyword action; filed here, as Devotion is, because the registry is the name authority. The check rides the ONE target-lock choke point every announcement passes (`emitBecameTargetEvents`, `sourceKind` spell / activated-ability / triggered-ability), queuing ONE `CRIME_COMMITTED { playerId }` per announcement however many targets qualify; a spell or ability taking new targets (`spell-new-target` / `ability-new-target`) is none of the three acts and commits none. Read by crimeCommittedTrigger ("Whenever you commit a crime", grammar head `crime-committed`). "During your turn" and the activated-cost reading are other gaps.',
    },
    {
        id: "metalcraft",
        name: "Metalcraft",
        kind: "ability-word",
        cr: "702 preamble",
        status: "implemented",
        binding:
            "hasMetalcraft (cards/types.ts) — an activated mana ability's canActivate gate",
        note: 'Issue #1530 — "you control three or more artifacts" board-state condition (SOM/NPH block ability word). Shared helper `hasMetalcraft(state, controllerId)` (cards/types.ts, mirrors `countDomain`\'s shape) counts live battlefield permanents whose `types` include "Artifact" for the given controller. First consumer: Mox Opal\'s tap-mana ability (`som/colorless.cards.ts`) gates via `canActivate: (source, state) => hasMetalcraft(state, source.controllerId)` — the SAME `canActivate` gate Chrome Mox\'s imprint check already proves is enforced by every real consumer of a tap mana ability (`getManaTapOptionsDetailed` / `hasManaAbility` / `getActivatedManaAbility`, issue #947), not merely a card-shaped closure with no engine teeth.',
    },
    {
        id: "channel",
        name: "Channel",
        kind: "ability-word",
        cr: "207.2c",
        status: "implemented",
        binding: "channelAbility (cards/abilities/channel.ts)",
        note: 'Issue #2290 — "channel" is in the CR 207.2c ability-word glossary (`bun run cr grep "Channel"`) but, like every ability word, carries "no special rules meaning" of its own: unlike Cycling (a real CR 702.29 keyword ability whose cost AND effect the rules text defines), the printed clause after "Channel — " is a complete, bespoke activated ability per card. This row exists so the NAME has one authority, the same reason Domain earns a row above despite an identical lack of independent rules text — it grants nothing by itself. `channelAbility` fixes the three properties every Channel ability shares structurally (mirroring `cyclingActivationShell`): activatable from hand (CR 113.6j), the discard-this cost (routed through the shared `discardToGraveyard` choke point, so a "whenever you discard" trigger fires, CR 701.9), and stack use (CR 602.1, instant speed by default — no printed Channel card restricts timing further). The optional self-cost reduction some Channel lands print ("costs {1} less … for each legendary creature you control") is a factory PARAMETER (`selfReduction`, `ActivatedAbility.cost.selfReduction`, ADR 0096) rather than a default — Channel itself implies no reduction, and only 5 of NEO\'s 23 Channel cards carry one. First consumers: Boseiju, Who Endures and Otawara, Soaring City (`neo/colorless.ts`) — the ONLY word-for-word Channel destroy/bounce pair NEO ships with a target requirement and a per-ability reduction; both use the snapshot idiom (issue #2287) to read the destroyed/bounced permanent\'s last-known controller. NOTE the homonym: an unrelated Alpha sorcery named literally "Channel" (`sets/lea/green.ts`) is already in the catalogue — distinct card, distinct id, no collision with this ability-word row or the factory\'s own identifiers.',
    },
    {
        id: "converge",
        name: "Converge",
        kind: "ability-word",
        cr: "207.2c",
        status: "implemented",
        binding:
            "EffectValue { colorsSpentToCast: true } + CardDefinition.noteManaSpent",
        note: 'Issue #7211 — "converge" is in the CR 207.2c ability-word glossary and, like every ability word, carries no rules meaning of its own: each Converge card reads "the number of colors of mana spent to cast this spell". This row gives that NAME one authority. The number is the `{ colorsSpentToCast: true }` EffectValue member (not an Op — a depth-1 value read, no EFFECT_OP_REGISTRY row, ADR 0045 stays closed), a skin over `SpellContext.getNotedManaSpent` folded through `distinctColorsSpent` (cards/entersWith.ts) — the SAME counter Sunburst\'s CR 702.44a entry tally uses, so colorless {C} never counts (CR 105.1) and five is the structural cap. The record exists only for a card declaring `noteManaSpent: true` (validateEffectScript refuses the value without it, and at every ability site — an ability is not cast). A copy reads 0: CR 707.10 copies decisions, not mana (cloneSpellOntoStack drops notedManaSpent). Bot: the value takes the generic CF_ASSUMED_REF floor pre-cast (candidateValue / grounding); the search tree does not reconstruct notedManaSpent from a tap plan (docs/findings/2378-search-cast-executors-drop-notedmanaspent.md), so in-tree a converge spell reads 0 colours until issue #7561 lands. First consumer: Prismatic Ending (issue #7246).',
    },
];

/** Named mechanics reused across a specific SET's cards, censused for the
 *  SAME reason CR 701/702 keywords are (a real, parametrized, machine-checked
 *  name — not a card-specific one-off, which belongs in
 *  `ENGINE_INTERNAL_MARKERS` instead): Universes Beyond set-original keywords
 *  (issue #1317's Earthbend, from Avatar: The Last Airbender / TLA). Kept in
 *  its own array — not appended to `KEYWORD_ACTIONS` / `KEYWORD_ABILITIES`,
 *  whose header comments document a closed, hand-maintained CR-702/701-
 *  numbered census — so those two stay a faithful CR census while
 *  `SET_KEYWORDS` still feeds `MECHANICS_REGISTRY` (and therefore
 *  `isNamedMechanic`) like any other row. (Issue #2446: Earthbend itself DOES
 *  have a numbered CR section as of the vendored CR document — CR 701.66,
 *  `bun run cr 701.66` — so "no CR section of their own" is no longer true
 *  set-wide; a row still stays here rather than migrating array on that
 *  basis alone.) */
const SET_KEYWORDS: MechanicRow[] = [
    // Airbend — TLA, a CR 701 keyword action performed by an effect. Never on a
    // permanent's keyword line, so `bindingPattern` documents the name only.
    {
        id: "airbend",
        name: "Airbend",
        kind: "keyword-action",
        cr: "701.65",
        status: "implemented",
        bindingPattern: /^airbend\b/i,
        binding: "airbend Op (gre/effects/interpreter.ts)",
        note: 'CR 701.65a: "To do so, that player exiles those objects. For each card exiled this way, for as long as it remains exiled, its owner may cast it by paying {2} rather than paying its mana cost." The price is `CardInstanceState.castFromExileAlternativeCost`, a stated alternative cost on the grant record named for the mechanism: `castRawManaCost` pays it, `exileRoutePrice` calls the route `alternative`, `getLegalActions` probes it, and additional costs and increases still apply onto it (CR 118.9d). Foretell (CR 702.143) landed first with its own derived route and `grantedForetellCost`, and keeps them: a foretold permission is derived from the designation, not written to the grant record. A spell leaves through `moveSpellFromStack`, so airbending is not countering (CR 701.6a). CR 701.65b ("whenever a player airbends") is N/A: no card in the catalogue triggers on it.',
    },
    // Waterbend {N} — TLA, a CR 701 keyword action paid as a cost. Never on a
    // permanent's keyword line, so `bindingPattern` documents the name only.
    {
        id: "waterbend",
        name: "Waterbend",
        kind: "keyword-action",
        cr: "701.67",
        status: "implemented",
        bindingPattern: /^waterbend \d+$/i,
        binding:
            "waterbendCost (cards/abilities/waterbend.ts) → cost.tapOtherFilter.substitutesGeneric",
        note: 'CR 701.67a: "\'Waterbend [cost]\' means \'Pay [cost]. For each generic mana in that cost, you may tap an untapped artifact or creature you control rather than pay that mana.\'" Rides the tap-other picker (`PendingActivation.tapOtherChoice`, `selectActivationCost`, `gre/tapOtherCost.ts`) in a third shape that owes nothing of its own: that is the "may". Each pick decrements the generic leg of `PendingActivation.manaCost`, so coverage, the CR 601.2g park, payment, auto-tap and the Bot read the reduced cost unchanged; the tap itself waits for commit, so a cancel taps nothing, and it is not a mana ability (CR 605.1a). CR 701.67b: `substitutesGeneric` is the cap, the generic in the waterbend cost alone, also bounded by the generic still owed. A picked permanent is refused as a mana source and hidden from auto-tap. CLIENT: the picker is not modal, lands stay clickable; a click on a candidate with a free mana ability taps it for mana (at least the same pip, and a Sol Ring pays more), any other candidate is a pick, and while an offer stands every candidate is a pick because no mana is owed to tap for. BOT: `planGenericSubstitution` takes the fewest taps that fund the rest. Mana already floating is not spent over the payer\'s choice: when the announcement or a pick finds the cost covered and a candidate stands, `genericSubstitutionOffer` holds the commit until another pick or `declineGenericSubstitution` (banner "Pay with mana", the Bot through `pickForOwedPayment`); a mana ability reaching coverage is that answer already, and no candidate means no question. CR 701.67c ("whenever a player waterbends") is N/A: no card in the catalogue triggers on it. A waterbend cost as an ADDITIONAL CAST cost (CR 701.67b\'s Spirit Water Revival) has no `additionalCosts` leg, and the Oracle grammar does not read the "Waterbend {N}:" cost yet. First card: Aang\'s Iceberg (sets/tla/white.cards.ts).',
    },
    // Earthbend N — TLA (Avatar: The Last Airbender) set keyword, issue #1317.
    // Invoked as a VERB inside a triggered/activated ability's effect text
    // ("When this creature enters, earthbend 1"), the same shape as a CR 701
    // keyword ACTION (Investigate, Mill) rather than a permanent's own static
    // keyword — it never appears in a card's `staticAbilities[]`, so
    // `bindingPattern` is not exercised by the name-authority guard
    // (`isNamedMechanic`) today; it documents the parametrized name for a
    // future card that DOES declare it literally (e.g. a reminder-text-only
    // printed keyword line).
    {
        id: "earthbend",
        name: "Earthbend",
        kind: "keyword-action",
        // CR 701.66 (issue #2446 correction) — the vendored CR document DOES
        // carry a numbered section for this TLA (Avatar: The Last Airbender)
        // keyword action (`bun run cr 701.66`); the earlier "not a CR 701/702
        // entry" citation predated that formalization and was wrong. Left in
        // `SET_KEYWORDS` rather than moved to `KEYWORD_ACTIONS` — that array's
        // header comments document a closed, hand-maintained CR-701-numbered
        // census, and moving a row is a bigger structural change than this
        // fix warrants; the `cr` field below is what `isNamedMechanic` and
        // every reader actually consult.
        cr: "701.66",
        status: "implemented",
        bindingPattern: /^earthbend \d+$/i,
        binding:
            "convex/cards/abilities/earthbend.ts earthbendOps — animate + counters + delayedTrigger Ops",
        note: 'CR 701.66a: "\'Earthbend N\' means \'Target land you control becomes a 0/0 land creature with haste in addition to its other types. Put N +1/+1 counters on it. When that land dies or is put into exile, return it to the battlefield tapped under your control.\'" Decomposes into TWO already-general Ops (primitive-reuse mandate) on a `targetRequirement: { type: "Land", count: 1, controller: "you" }` triggered ability: `animate` (base 0/0, NO subtype — the rule grants the card type Creature "in addition to its other types", not a creature subtype; `grantedAbilities: ["haste"]`, no `duration` — CR 611.2a indefinite, since the rule text carries no "until end of turn" clause) then `counters` (`action: "add"`, "+1/+1", count N). The rule\'s THIRD sentence — "When that land dies or is put into exile, return it to the battlefield tapped under your control." — is a delayed triggered ability (CR 603.7a) watching one specific object indefinitely, and SHIPPED with issue #1470: a third `delayedTrigger` Op with the new INDEFINITE instance-leave-watch timing `leaves-battlefield-indefinite` (same `watch` + PERMANENT_LEFT match in `gre/triggers.ts` as `"leaves-battlefield"`, but EXCLUDED from the CLEANUP purge in `gre/phases.ts`, so the watch survives end of turn), whose body is two `moveZone` return-a-departed-object Ops (issue #1469) — `from: "graveyard"` (dies) and `from: "exile"` (exiled, or a `graveyardDestinationFor` redirect), both `tapped: true` and both `controller: "controller"` (issue #2446 — CR 701.66a\'s own "under your control" clause: the earthbending player, fixed at scheduling time, NOT the land\'s owner). The watch fires only when the land goes to the graveyard or to exile; a bounce or a tuck fires nothing and ends the watch. Exactly one `moveZone` finds the card; the other is a no-op, and so is the whole body when the land changed zone again before it resolved (CR 603.7c: the graveyard and exile departures scrub the capture, `dropDelayedCapturesOfNewObject`). CR 400.7 hygiene (plain land back, no counters / haste / animation) is handled at `resetBattlefieldTransientState` — see the `animate` row above. The Oracle grammar reads "Earthbend N" and "Earthbend X, where X is <quantity>" as one Verb Frame (issue #14010) and announces the target the reminder text names. CR 701.66b ("An ability that triggers whenever a player earthbends triggers when the delayed triggered ability described in rule 701.66a is created") is N/A: no card in the catalogue triggers off "whenever a player earthbends", and the grammar refuses that trigger head.',
    },
];

/** Named CAST-TIME RIDERS (CR 601): printed rules text on a spell that changes
 *  how or when it may be cast, with no CR 701/702 keyword name of its own. Kept
 *  in its own array for the same reason `SET_KEYWORDS` is — `KEYWORD_ACTIONS` /
 *  `KEYWORD_ABILITIES` document a closed, hand-maintained CR-701/702-numbered
 *  census — while still feeding `MECHANICS_REGISTRY`.
 *
 *  The bar for a row here is a rider the ENGINE branches on through a dedicated
 *  `CardDefinition` field, i.e. one the registry can be the name authority for.
 *  The cost-system capabilities that already have a keyword name (Buyback,
 *  Kicker, Cycling, Flashback, Escape) keep their CR 702 rows above; the
 *  card-specific one-offs that are modelled as a `staticAbilities` string
 *  belong in `ENGINE_INTERNAL_MARKERS` below. */
const CAST_RIDERS: MechanicRow[] = [
    {
        id: "conditional-flash-surcharge",
        name: "Conditional Flash Surcharge",
        kind: "cast-rider",
        cr: "601.3c",
        status: "implemented",
        binding:
            "CardDefinition.flashSurcharge + gre/rules.ts (castTimingBaseLegal / flashSurchargeRequired) + convex/game.ts (announceCast: assertFlashSurchargeDeclaration, foldFlashSurchargeCost)",
        note: 'CR 601.3c: "If an effect allows a player to cast a spell as though it had flash only if an alternative or additional cost is paid, that player may begin to cast that spell as though it had flash." The Invasion cycle\'s rider — "You may cast this spell as though it had flash if you pay {2} more to cast it." — on Rout, Breaking Wave, Twilight\'s Call, Ghitu Fire and Saproling Symbiosis (issue #2146). Declared as `CardDefinition.flashSurcharge` (a plain ManaCost), a SIBLING field rather than an `additionalCosts` leg or an `AlternativeCost`: every `additionalCosts` leg is unconditional and an `AlternativeCost` REPLACES the printed mana cost, whereas this one is an ADDITIONAL cost (CR 601.2f) priced by WHEN the cast happens. Two halves, deliberately split across two predicates in `gre/rules.ts`. (1) LEGAL TO ANNOUNCE: `castTimingBaseLegal` gains a third tier alongside the intrinsic-flash keyword and the player-scoped `castTimingFlashGrants` — `hasCardSelfFlashPermission` (`cards/castRestrictions.ts`), an unconditional leg, because 601.3c says the player may BEGIN the cast before the payment is known. Beaten by a `cast-timing-lock` static (CR 101.2 — a restriction overrides a permission), which is why the lock is checked first. (2) OWED: `flashSurchargeRequired` returns true only when the cast relies on that permission — no surcharge when a sorcery-speed lock has closed the window anyway, when the spell is castable at instant speed regardless (intrinsic flash, or a live Teferi grant), or when the caster IS in their own sorcery-speed window (the "never payable for nothing" clause). Evaluated ONCE at announcement (CR 601.2a) beside `wasCastOffSorceryTiming` and locked onto `PendingTarget.flashSurchargePaid`, never re-derived at commit — CR 601.2f locks the total in and CR 601.6a lets a cast begun under the permission finish even if the condition lapses. `announceCast` takes a `payFlashSurcharge` acknowledgement it VALIDATES but does not obey (a claim on a card declaring no surcharge is rejected; an explicit `false` on a cast that owes it is rejected; an omitted flag still pays, so no non-UI caller can dodge a mandatory cost). Surfaced to the client as the projected `SlimHandCard.flashSurchargeRequired`, because the client re-derives no cast timing at all and four of the five cards have no X, kicker or buyback to open the cast-cost dialog for them. Deliberately NOT snapshotted onto the StackItem: the payment buys timing only and nothing downstream reads it. NOT the inverse `grantCastTiming` Op (a PLAYER-scoped grant handed out by a resolving effect, Teferi\'s +1) — do not conflate the two.',
    },
    {
        id: "unconditional-self-flash",
        name: "Unconditional Self Flash",
        kind: "cast-rider",
        cr: "601.3",
        status: "implemented",
        binding:
            "CardDefinition.castAsThoughFlash + cards/castRestrictions.ts (hasCardSelfFlashPermission) + gre/rules.ts (castTimingBaseLegal)",
        note: 'CR 601.3: "A player can begin to cast a spell only if a rule or effect allows that player to cast it and no rule or effect prohibits that player from casting it." The card\'s own text IS that effect — "You may cast this spell as though it had flash." (Necromancy, issue #2392) — and CR 702.8a fixes what the permission buys: flash "means \'You may play this card any time you could cast an instant.\'" Declared as `CardDefinition.castAsThoughFlash` (a bare `true`), the UNCONDITIONAL sibling of `flashSurcharge` above and the SECOND clause of the SAME predicate `hasCardSelfFlashPermission`, so the timing authority `castTimingBaseLegal` keeps exactly three tiers — intrinsic keyword (`hasInstantSpeed`, CR 304.1 / 702.8) → player-scoped grant (`castTimingFlashGrants`, Teferi\'s +1, CR 601.3b) → card self-permission — rather than growing a fourth parallel leg per declaration shape. It costs NOTHING: `flashSurchargeRequired` keys on the DECLARED surcharge (`flashSurchargeOf`), which is undefined here, so the announce path, the Bot\'s `enumerateCastMoves` tap plan and the cast mutation all price the printed cost and cannot disagree. Deliberately NOT the plain `flash` keyword on `staticAbilities[]`: that would give the card a static ability it does not have (CR 604.1), visible to every "has flash" read in the engine, and it would answer the wrong question for a card whose own clause keys on the TIMING USED rather than on possessing the ability — that clause reads the CR 307.1 / 117.1a cast-time snapshot `CardInstanceState.castOffSorceryTiming` instead (issue #2473). Beaten by a `cast-timing-lock` static exactly as the surcharge rider is (CR 101.2 — a restriction overrides a permission), because the lock is checked first in `castTimingBaseLegal`. Nothing is projected to the client for it: the client re-derives no cast timing at all and reads the server-computed `legalActions` on the wire.',
    },
    {
        id: "board-cast-permission",
        name: "Board Cast Permission",
        kind: "cast-rider",
        cr: "601.3",
        status: "implemented",
        binding:
            'StaticEffect kind "cast-permission" (cards/types.ts) + gre/castPermissions.ts (collectCastPermissions / castPermissionAltCosts / castOptionAlternativeCosts / castPermissionRequired) + gre/rules.ts (castTimingBaseLegal, castPermissionRequiredFor) + convex/game.ts (announceCast) + gre/moves.ts (enumerateCastMoves free-cast variant)',
        note: 'CR 601.3: "A player can begin to cast a spell only if a rule or effect allows that player to cast it." The GRANT-polarity sibling of the `cast-restriction` static (Brand of Ill Omen), which only ever forbids: a permanent on the battlefield licenses a CLASS of cards to be cast on terms it states. Shipped by Aluren (TMP, issue #2706) — "Any player may cast creature spells with mana value 3 or less without paying their mana costs and as though they had flash." Three independent fields, so the mechanism is not Aluren-shaped: `grantee` ("any-player" per CR 601.3\u2019s player-scoped grants, or "controller" for the far commoner "You may cast\u2026"), a declarative `filter` (`EffectCardFilter`, matched by the SAME `handCardMatchesFilter` every CR 118.9 hand leg and `discardFilter` reads \u2014 never a private copy), and the two terms `withoutPayingManaCost` (CR 118.9) and `asThoughFlash` (CR 601.3b, priced by CR 702.8a as "any time you could cast an instant"). Either term alone is a valid card: `asThoughFlash` alone is the Vedalken Orrery family, `withoutPayingManaCost` alone a free-cast-at-sorcery-speed permission. THE COST HALF IS AN ALTERNATIVE COST, never a silent waiver: CR 118.9 covers a cost "applied to it from another effect", CR 118.5 says even a {0} cost "is not automatically paid", and CR 601.2b has the caster ANNOUNCE it \u2014 so a free cast is one entry in the same cast-option list evoke/dash/bestow/morph occupy (addressed as `cast-permission:<id>` on `announceCast.alternativeCostId`), mutually exclusive with them for free (CR 118.9a), and the ordinary paid cast stays available beside it inside the caster\u2019s own sorcery window. Off that window the free cast becomes MANDATORY (CR 118.9b \u2014 "An effect that allows you to cast a spell may require a certain alternative cost to be paid"): Aluren never lets a creature be cast at instant speed for its printed price, which `castPermissionRequiredFor` enforces once at announcement, mirroring `flashSurchargeRequired`\u2019s four never-owed clauses. CR 107.3b then locks an {X} in the printed cost to 0, the same clamp the Bolas\u2019s Citadel library-top permission takes. Read-time only, exactly like `cast-restriction`/`cast-timing-lock`: nothing is materialized onto a permanent, so the permission auto-reverts the instant its source leaves the battlefield. Beaten by a `cast-timing-lock` (CR 101.2 \u2014 a restriction overrides a permission), which is why the lock is checked first in `castTimingBaseLegal`. Every input survives `projectPublicState` untouched (both battlefields, the caster\u2019s own hand card), so the client\u2019s cast picker evaluates the identical predicate through the shared `castOptionAlternativeCosts` (ADR 0074) and the Bot enumerates the free cast by re-entering its own cast builder with the cost replaced \u2014 modes, kickers, buyback, additional-cost legs, X and target groups all reused, never a parallel copy.',
    },
    {
        id: "prepare",
        name: "Prepare",
        kind: "cast-rider",
        cr: "723.3",
        status: "implemented",
        binding:
            'CardDefinition.insetSpell kind "prepare" + CardDefinition.entersPrepared + gre/prepare.ts (becomePrepared / applyEntersPrepared / unprepare / onPreparedCopyCast / checkPreparedCopySBA) + CardInstanceState.prepared / preparedCopyOf',
        note: "CR 723.3: a preparation card is never cast with its inset characteristics (`INSET_SPELL_KINDS.prepare.castableFromParent: false`); instead a permanent with a prepare spell gains the PREPARED designation (CR 723.3a — never twice, never without a prepare spell; \"enters prepared\" gives it as it enters) and its controller creates in exile a copy whose NORMAL characteristics are the prepare spell's (CR 723.3c): an instance whose `card.id` is the registered twin `${parentId}#prepare` (ADR 0120), owned by its creator (CR 112.2a). The copy is cast through the ordinary cast-from-exile family (`castableFromExileBy`), so timing, cost, targets, the client's Cast button and the Bot's non-hand cast enumeration all read the twin unchanged. Its lifetime is the designation's, kept by `checkPreparedCopySBA` beside the CR 704.5e token SBA: it ceases to exist once its permanent leaves the battlefield, phases out or is unprepared, and its permission follows the permanent's CURRENT controller. Casting it unprepares the permanent at CR 601.2i (`emitSpellCastEvent`) and marks the spell `isCopy`, so it never reaches a graveyard. Phasing in prepared makes a new copy. \"Becomes prepared\" — a permanent gaining the designation after it entered — is the `becomePrepared` Effect Op (issue #3689), which calls the same `becomePrepared` seam. CR 723.5 — a name choice may name the prepare spell: `chooseableNamesOf` (`cards/cardNames.ts`) already offers every inset spell's name.",
    },
];

/** CR 611.3 rules-modifying continuous effects the engine branches on through
 *  a dedicated `StaticEffect` kind, with no CR 701/702 keyword name of their
 *  own. Same bar as `CAST_RIDERS`: a row exists so the registry can be the
 *  NAME authority for the kind — a card-specific one-off modelled as a
 *  `staticAbilities` string belongs in `ENGINE_INTERNAL_MARKERS` instead. */
const RULES_MODIFIERS: MechanicRow[] = [
    {
        id: "target-choice-requirement",
        name: "Target Choice Requirement",
        kind: "rules-modifier",
        cr: "601.2c",
        status: "implemented",
        binding:
            'StaticEffect kind "target-choice-requirement" (cards/types.ts) + gre/targetChoiceRequirements.ts (activeTargetChoiceRequirements / computeRequiredTargetChoiceIds / groupPicksObeyTargetChoice / requirementGroupCanSatisfy / refreshRequiredTargetChoiceIds) + convex/game.ts (applyOneTargetSelection, announceCast) + gre/activation.ts + gre/moves.ts + gre/legalActions.ts + src/lib/targeting.ts (isBarredByRequiredTargetChoice)',
        note: 'CR 601.2c: "If any effects say that an object or player must be chosen as a target, the player chooses targets so that they obey the maximum possible number of such effects without violating any rules or effects that say that an object or player can\'t be chosen as a target." The POSITIVE twin of the `permanent-guard` static\'s `cantBeTargeted` clause, and read on the same live-query model (CR 611). Shipped by the Flagbearer cycle (APC, issue #3805) — Standard Bearer, Coalition Honor Guard and Coalition Flag: "While an opponent is choosing targets as part of casting a spell they control or activating an ability they control, that player must choose at least one Flagbearer on the battlefield if able." Declarative, never card-shaped: the clause names the satisfying objects with a `PermanentFilter` matched by the engine\'s single `matchesPermanentFilter` authority, so a creature that is a Flagbearer only because of an Aura (Coalition Flag\'s layer-4 `subtype-add`) answers it exactly like a printed one, and the `binds` scope is a field rather than a second kind. Scope is CR 601.2c\'s own wording — a CAST or an ABILITY activation; a trigger choosing its targets (CR 603.3d) and a retarget of a spell already on the stack (CR 115.7 / 707.10c) are not casting or activating and stay free. The narrowing is DEFERRED while the announcement still owes slots that could take a satisfying object (picking a non-satisfier never removes a satisfier from a later slot), so it bites on the last slot that can obey — and "if able" falls out of the same arithmetic: a requirement no legal candidate satisfies narrows nothing. Server-authoritative: `applyOneTargetSelection` re-derives it per pick, while `PendingTarget.requiredTargetChoiceIds` carries the same derivation to the client and the Bot as a VIEW (ADR 0074).',
    },
    {
        id: "activation-restriction",
        name: "Activation Restriction",
        kind: "rules-modifier",
        cr: "602.5",
        status: "implemented",
        binding:
            'StaticEffect kind "activation-restriction" (cards/types.ts) + gre/activationRestrictions.ts (activationRestrictionViolation) + gre/activationPrecondition.ts (activationPreconditionViolation) + gre/constants.ts (getManaTapOptionsDetailed / getActivatedManaAbility / hasManaAbility) + convex/game.ts (tapUntap, tapSourceIntoPayment, activateManaAbility) + src/lib/card-utils.ts (buildTriggerStateView, hasManaAbility, mana menu entries)',
        note: "CR 602.5: \"A player can't begin to activate an ability that's prohibited from being activated.\" The prohibition imposed from OUTSIDE the ability, by a permanent: \"Activated abilities of <permanents> can't be activated\" (Cursed Totem — creatures; Null Rod / Collector Ouphe — artifacts). A battlefield-scanned static read live, like `cast-restriction`: nothing is materialized, so the lock ends when its source leaves or loses its abilities (CR 611.3b, 613.1f). Declarative: a `PermanentFilter` over battlefield permanents (CR 109.2 — a typed description with no zone means a permanent), matched by `matchesPermanentFilter` with the source as `self`, and `exemptManaAbilities` for the \"unless they're mana abilities\" family. Mana abilities are activated abilities (CR 605.1a), so without the exemption they are locked too, intrinsic basic-land mana (CR 305.6) included. ONE predicate, two funnels: non-mana activations read it through `activationPreconditionViolation` (server mutations, the Bot's `enumerateAbilityMoves`, the client `getStackAbilities`); mana activations through the tap-option list (`getManaTapOptionsDetailed` returns none, so auto-tap, the castability census and the Bot's payment planner never commit the source) plus an explicit refusal in each tap mutation. The client reads the same predicate off `buildTriggerStateView`, whose rows carry `card` and `abilitiesSuppressedBy` for it (ADR 0074). Not yet: the chosen-name scope of Pithing Needle (sources in any zone), which waits for its card to show the axis.",
    },
    {
        id: "spell-counter-immunity",
        name: "Spell Counter Immunity",
        kind: "rules-modifier",
        cr: "701.6a",
        status: "implemented",
        binding:
            'StaticEffect kind "spell-counter-immunity" (cards/types.ts StaticSpellCounterImmunity) + gre/spellCounterImmunity.ts (spellCounterImmunitySource, isSpellCounterImmuneThisTurn) + gre/state.ts (SpellContext.counter, SpellContext.grantSpellCounterImmunityThisTurn)',
        note: 'CR 701.6a: "To counter a spell or ability means to cancel it, removing it from the stack." CR 101.2: the "can\'t" effect takes precedence over the instruction to counter. A PERMANENT\'s continuous ability covering a CLASS of spells — Gaea\'s Herald ("Creature spells can\'t be countered.", any player\'s spells) and the "Spells you control can\'t be countered" family (`controlledBy: "controller"`, CR 601.2a: the caster controls the spell). Declarative: `spells` is an ordinary `SpellFilter` matched by the single `matchesSpellFilter` authority against the spell\'s CURRENT stack characteristics (absent = every spell). Read live at the ONE counter choke point, `SpellContext.counter()`, beside the two per-spell carriers (`CardDefinition.cantBeCountered`, CR 113.6g; `StackItem.dynamicCantBeCountered`, the mana rider): nothing is stamped on the spell, so a spell already on the stack becomes counterable the moment the source leaves the battlefield or loses its abilities (CR 611.3b, 613.1f). Targeting is untouched — a counterspell still targets the covered spell and simply fails to counter it. Abilities are never covered (CR 113.9). Server-only: the client never decides a counter, and the board shows the source permanent. Its SOURCE-LESS twin is the turn-scoped "Spells you control can\'t be countered this turn" (CR 611.2a / 611.2c): `SpellContext.grantSpellCounterImmunityThisTurn` lists the player on `GameState.spellCounterImmunityThisTurn`, read at the same choke point by `isSpellCounterImmuneThisTurn` and cleared at CLEANUP (CR 514.2); a rules-modifying effect, so it covers spells cast after it began. The `grantSpellCounterImmunity` Op emits it.',
    },
    {
        id: "trigger-suppression",
        name: "Trigger Suppression",
        kind: "rules-modifier",
        cr: "603.2",
        status: "implemented",
        binding:
            'StaticEffect kind "trigger-suppression" (cards/types.ts StaticTriggerSuppression) + gre/triggerSuppression.ts (withoutSuppressedTriggerEvents) + gre/triggers.ts (collectTriggers filters the batch before every scan) + oracle grammar (staticClause.ts triggerSuppressionRule, lowerStatic.ts)',
        note: 'CR 603.2: "Whenever a game event or game state matches a triggered ability\u2019s trigger event, that ability automatically triggers." The Torpor Orb family \u2014 "Creatures entering don\u2019t cause abilities to trigger" (Torpor Orb, Hushwing Gryff, Tocatli Honor Guard), "Artifacts and creatures entering \u2026" (Doorkeeper Thrull, Karn, Argent Defender), "Creatures entering or dying \u2026" (Hushbringer). No CR rule names the clause. A battlefield-scanned static read live, like `activation-restriction`: a `PermanentFilter` over the object the event is about and the `events` it covers (`PERMANENT_ENTERED`, `CREATURE_DIED`). `collectTriggers` drops the matching events before ANY scan, so battlefield, graveyard/exile, emblem and delayed triggers all honour it, the entering permanent\u2019s own ETB triggers included; events of other objects stay, so a "one or more" batch trigger still fires off them. Timing is the trigger\u2019s: entering looks forward (CR 603.6a \u2014 a suppressor entering at the same time suppresses, one leaving at the same time does not), dying looks back (CR 603.10a \u2014 a suppressor dying at the same time suppresses, its own death included), and the dying creature\u2019s PERMANENT_LEFT goes with its death, so "leaves the battlefield" abilities do not trigger off it. The object is read as it exists on the battlefield (CR 611.3c): the live permanent for entering, the departure snapshot for dying. Replacement effects, `entersWith` and "as enters" statics are not triggers (CR 603.6d) and are untouched. Server-only: the client never collects triggers, and the board shows the source permanent.',
    },
    {
        id: "legend-rule-exemption",
        name: "Legend Rule Exemption",
        kind: "rules-modifier",
        cr: "704.5j",
        status: "implemented",
        binding:
            'StaticEffect kind "legend-rule-exemption" (cards/types.ts StaticLegendRuleExemption) + gre/legendRuleExemption.ts (activeLegendRuleExemptions, isLegendRuleExempt) + gre/sba.ts (checkLegendRuleSBA) + oracle grammar (staticClause.ts legendRuleExemptionRule, lowerStatic.ts)',
        note: 'CR 704.5j: the state-based action called the "legend rule". "The \'legend rule\' doesn\'t apply to creatures you control" (Council of Reeds, issue #14009) leaves the permanents a `PermanentFilter` matches out of it: they form no same-name group and are never offered as the one to keep. A battlefield-scanned static read live, like `activation-restriction`: the rule applies again at the next check once the source leaves or loses its abilities (CR 611.3b, 613.1f).',
    },
    {
        id: "damage-as-counters",
        name: "Damage As Counters",
        kind: "rules-modifier",
        cr: "614.1a",
        status: "implemented",
        binding:
            'CardDefinition.damageAsCounters (cards/types.ts DamageAsCounters) + cards/abilities/damageAsCounters.ts (expandDamageAsCounters, wired in cards/registry.ts) -> a "damage" replacementEffects[] entry (damageEffectKind "other") run by gre/replacements.ts applyDamageReplacements via gre/state.ts runDamageReplacement (every damage sink), placing the counters through ReplacementApplyContext.addCounters (addCounterToCard)',
        note: 'CR 614.1a: "If a source you control would deal noncombat damage to a creature an opponent controls, put that many -1/-1 counters on that creature instead." (Soul-Scar Mage, issue #7201). The damage event is REPLACED, never dealt — unlike wither/infect (CR 702.80a / 702.90c), where damage is dealt in the form of counters — so no DAMAGE_DEALT, lifelink, deathtouch or damage tally follows. Not a prevention effect (no "prevent", CR 615.1a), so "damage can\'t be prevented" leaves it applying. The counters go through the shared counter-placement chokepoint (counter-placed replacements, COUNTER_ADDED).',
    },
    {
        id: "damage-life-floor",
        name: "Damage Life Floor",
        kind: "rules-modifier",
        cr: "120.4c",
        status: "implemented",
        binding:
            'CardDefinition.damageLifeFloor (cards/types.ts DamageLifeFloor) + cards/abilities/damageLifeFloor.ts (expandDamageLifeFloor, wired in cards/registry.ts) -> a "damage-lifeloss" replacementEffects[] entry consumed by gre/replacements.ts applyDamageLifeLossReplacements via gre/state.ts reduceLifeFromDamage (every damage-to-player sink)',
        note: 'CR 120.4c: damage is processed into its results, as modified by replacement effects that interact with those results; CR 614.1: "damage that would reduce your life total to less than N reduces it to N instead" (Worship). The floor acts on the life LOSS (CR 120.3a, so never on infect poison), AFTER prevention (CR 120.4b), and leaves the damage itself (DAMAGE_DEALT, lifelink, tallies) whole. Optionally only while the controller controls a permanent of a given type.',
    },
];

/** CR 613 characteristic-changing effects declared through a dedicated
 *  `CardDefinition` field, or a dedicated field on an existing `StaticEffect`
 *  kind, rather than a `StaticEffect` kind of their own. */
const CHARACTERISTIC_EFFECTS: MechanicRow[] = [
    {
        id: "every-zone-color-grant",
        name: "Every-Zone Color Grant",
        kind: "characteristic-effect",
        cr: "613.1e",
        status: "implemented",
        binding:
            'StaticEffect kind "color-grant" with `affectsEveryZone: true` and `colors: "chosen-color"` (cards/types.ts StaticColorGrant + colorGrantColors) + gre/layers2to5.ts (reachesOffBattlefield, syncHiddenZoneColors) + gre/state.ts (emitSpellCastEvent reads getEffectiveColors)',
        note: 'Painter\'s Servant (issue #7208): "All cards that aren\'t on the battlefield, spells, and permanents are the chosen color in addition to their other colors." CR 109.2a/109.2b: a description naming "card" with a zone, or "spell", reaches cards outside the battlefield and spells on the stack, so the grant is lifted off the battlefield on the TARGET side only (its source stays a permanent, unlike bestow\'s functionsInAllZones). The grant is derived output: syncLayers2to5 writes grantedColors onto every card in a hand, library, graveyard or exile and every stack object, and clears it when the source stops applying; getEffectiveColors (cards/effectiveColors.ts) is the one reader, client included. CR 105.3 "in addition": additive, never a colour set. "the chosen color" reads the source\'s chosenModeId (the as-enters mode answer); the choose-a-color grammar is issue #4588.',
    },
    {
        id: "every-zone-color-set",
        name: "Every-Zone Color Set",
        kind: "characteristic-effect",
        cr: "613.1e",
        status: "implemented",
        binding:
            'StaticEffect kind "color-set" with `affectsEveryZone: true` (cards/types.ts StaticColorSet) + gre/layers2to5.ts (reachesOffBattlefield, syncHiddenZoneColors) + compiled descriptor `color-set` with `appliesTo: "every-object"` (cards/compiledStatics.ts)',
        note: "Mycosynth Lattice (issue #14430): \"All cards that aren't on the battlefield, spells, and permanents are colorless.\" The replacing sibling of every-zone-color-grant: the same CR 109.2a/109.2b target-side lift, but the colours are SET (CR 105.3; `colors: []` is colorless, CR 105.2c). Ordered against every-zone grants by timestamp (CR 613.7) in the hidden-zone sync and in the stack walk alike, so a later Painter's Servant paints on top and an earlier one is replaced.",
    },
    {
        id: "full-text",
        name: "Full Text",
        kind: "characteristic-effect",
        cr: "612.6",
        status: "implemented",
        binding:
            "CardDefinition.fullText (cards/types.ts FullTextEffect) + gre/fullText.ts (syncFullTextEffects / withdrawFullText / copiableDefId / installFullText) + gre/state.ts (syncFullText at every layer recompute and graveyard funnel; presentFullTextOnEntry at the three CR 614 entry sites) + gre/copy.ts (copy sources and lookBackSelf) + CardInstanceState.fullTextAnchor",
        note: 'CR 612.6: "One card (Volrath\'s Shapeshifter) states that an object has the "full text" of another object. This changes not just the text that appears in the object\'s text box and type line, but also changes the text that represents its name, mana cost, color indicator, power, and toughness." A layer-3 effect (CR 613.1c), MATERIALISED like a copy effect: `card.id` / `imagePrintId` are overwritten with the presented card\'s and layer 1 is rebuilt by `rebuildCopiableValuesAndReplayOverlays`, so every definition reader sees the presented card, while layers 4-7 (anthems, counters, grants, "loses all abilities") keep applying on top. `fullTextAnchor` holds the layer-1 identity: copy sources and the departure LKI read it (`copiableDefId`), because CR 707.2 excludes text-changing effects from the copiable values — a copy of the permanent gets its printed text, shapeshifting ability included. Every identity swap (copy, face-down, transform) withdraws the effect first and the next sync re-applies it; a face-down permanent has no text (CR 708.2). Re-evaluated (CR 611.3a) at the front of every layer recompute — every SBA pass and every save — and at the graveyard funnels that hold a GameState. No zone change (CR 400.7) and no event, so a change of form fires no "enters" ability. Retained text ("and has the text \'{2}: Discard a card.\'") rides the ability-copy grant row (`origin: "card-abilities"`). The CR 613.8a self-dependency is read the Forge way: the effect is read from the layer-1 text, so it keeps functioning while overwritten. An ENTERING permanent presents first (CR 614.12, `presentFullTextOnEntry`): the chokepoint and the entry tail read the text it will have, and every non-battlefield verdict, and every parked as-enters entry, withdraws it. Issue #6741; first card: Volrath\'s Shapeshifter (issue #6704).',
    },
];

/** CR 103.6 opening-hand actions, one row per `OpeningHandAction` value. */
const OPENING_HAND_ACTIONS: MechanicRow[] = [
    {
        id: "begin-on-battlefield",
        name: "Begin the Game on the Battlefield",
        kind: "opening-hand-action",
        cr: "103.6a",
        status: "implemented",
        binding:
            'CardDefinition.openingHandAction: "begin-on-battlefield" (cards/types.ts OpeningHandAction) + gre/mulligan.ts (finalizeMulligan opens the window; advanceOpeningHandWindow raises one privateToChooser "opening-hand-action" PendingChoice per player with an eligible card, starting player first; applyOpeningHandChoice puts the picks through putHandCardOntoBattlefield; finalizeAsEnters resumes the window after an as-enters choice) + submitResolutionChoice (convex/game.ts) + the Bot\'s chooseResolution (src/lib/ai/brain.ts: put every eligible card).',
        note: 'CR 103.6: "Once the mulligan process (see rule 103.5) is complete, the starting player may take any such actions in any order. Then each other player in turn order may do the same." CR 103.6a: "If a card allows a player to begin the game with that card on the battlefield, the player taking this action puts that card onto the battlefield." The Leylines: "If this card is in your opening hand, you may begin the game with it on the battlefield." A card may carry terms past the template (CardDefinition.openingHandBegin): `notStartingPlayer` withholds it from the starting player, `counters` are given as it enters (CR 122.6), `exileFromHand` raises a follow-up private pick once it has entered (applyOpeningHandExile). A player with no eligible card is skipped without a prompt. Putting is not casting or playing: no cast triggers, no land drop; entry replacements and ETB triggers apply, the triggers going on the stack in the first turn\'s upkeep, when a player first receives priority.',
    },
    {
        id: "reveal-from-opening-hand",
        name: "Reveal from the Opening Hand",
        kind: "opening-hand-action",
        cr: "103.6b",
        status: "implemented",
        binding:
            'CardDefinition.openingHandAction: "reveal" + CardDefinition.openingHandReveal (cards/types.ts OpeningHandAction, OpeningHandRevealTrigger) + gre/mulligan.ts (openingHandActionCards offers a not-yet-revealed card in the same "opening-hand-action" PendingChoice as the begin-on-battlefield cards; applyOpeningHandChoice reveals it through revealOpeningHandCard: knownTo every player, OpeningHandWindow.revealed, and an inline "next-upkeep" delayed trigger scoped to the revealing player via targetPlayerId; startFirstTurn ends the reveal) + the Bot\'s chooseResolution (src/lib/ai/brain.ts: take every offered action).',
        note: "CR 103.6b: \"If a card allows a player to reveal it from their opening hand, the player taking this action does so. The card remains revealed until the first turn begins. Each card may be revealed this way only once.\" The card stays in hand. The delayed triggered ability (CR 603.7) the reveal creates fires at the beginning of THAT player's first upkeep: the starting player's in turn 1, any other player's at their own first turn.",
    },
    {
        id: "mulligan-exile-hand-redraw",
        name: "Exile Your Hand at a Mulligan",
        kind: "opening-hand-action",
        cr: "103.5b",
        status: "implemented",
        binding:
            'CardDefinition.mulliganAction: "exile-hand-redraw" (cards/types.ts MulliganAction) + gre/mulligan.ts (canExileHandAtMulligan, exileHandAndRedraw) + declareMulligan decision "exile-hand" (convex/game.ts) + the Move { kind: "mulligan", decision: "exile-hand" } (gre/moves.ts enumerateMoves) + the Bot\'s decideMulligan (src/lib/ai/brain.ts: redraw instead of mulligan) + MulliganPrompt (src/components/board/mulligan-prompt.tsx).',
        note: 'CR 103.5b: "If an effect allows a player to perform an action "any time [that player] could mulligan," the player may perform that action at a time they would declare whether they will take a mulligan." Serum Powder: "you may exile all the cards from your hand, then draw that many cards." The action is taken at the player\'s own declaration, as often as a card in hand allows, and then the player declares keep or mulligan. It is not a mulligan, so it adds nothing to the cards put on the bottom (CR 103.5). Exile is public: the opponent sees the cards.',
    },
];

/** CR 113.6n deck-construction abilities, one row per
 *  `DeckConstructionAbility` value. */
const DECK_CONSTRUCTION_ABILITIES: MechanicRow[] = [
    {
        id: "can-be-your-commander",
        name: "Can Be Your Commander",
        kind: "deck-construction",
        cr: "903.3a",
        status: "implemented",
        binding:
            'CardDefinition.deckConstructionAbility: "can-be-your-commander" (cards/types.ts DeckConstructionAbility) + oracle/grammar/shared/staticClause.ts (canBeYourCommanderRule) + oracle/lowerStatic.ts',
        note: 'CR 903.3a: "Some cards have an ability that states the card can be your commander. This ability modifies the rules for deck construction, and it functions before the game begins." (issue #9941). Inert in every game this engine plays, BY THE RULE rather than by omission: the ability acts on deck construction (CR 113.6n), and no deck this engine builds is a Commander deck, so no in-game reader exists or is owed. Declared on the card so the compiled definition carries the printed ability (Guard C round-trips it) instead of a dropped line. Only the bare "<self> can be your commander." is read; a rider naming a second commander or widening the deck ("If it is, …") is another ability and stays refused.',
    },
    {
        id: "any-number-of-copies",
        name: "Any Number Of Copies",
        kind: "deck-construction",
        cr: "113.6n",
        status: "implemented",
        binding:
            'CardDefinition.deckConstructionAbility: "any-number-of-copies" (cards/types.ts DeckConstructionAbility) + DeckCardMeta.anyNumberOfCopies (cards/catalogue.ts, cards/printRows.ts) + formats.ts checkCopyLimit + oracle/grammar/shared/staticClause.ts (anyNumberOfCopiesRule) + oracle/lowerStatic.ts',
        note: '"A deck can have any number of cards named <self>." lifts the four-card limit of CR 100.2a for that card, in every format that has one (issue #14789). CR 113.6n: such an ability "can\'t affect the format legality of a card, including whether it\'s banned or restricted", so the banned and restricted checks do not read it. Limited has no copy limit beyond the Pool itself. The capped neighbour ("up to seven cards named …") is another ability and stays refused.',
    },
];

export const MECHANICS_REGISTRY: MechanicRow[] = KEYWORD_ACTIONS.concat(
    KEYWORD_ABILITIES,
    ABILITY_WORDS,
    SET_KEYWORDS,
    CAST_RIDERS,
    RULES_MODIFIERS,
    CHARACTERISTIC_EFFECTS,
    OPENING_HAND_ACTIONS,
    DECK_CONSTRUCTION_ABILITIES
);

/** Engine-internal `staticAbilities` markers that are NOT CR 701/702
 *  keywords — card-specific rules text modelled as a static string rather
 *  than reminder text for a named keyword (untap restrictions, the
 *  continuous-regeneration replacement). Kept separate from
 *  `MECHANICS_REGISTRY` so the CR census stays a faithful census, but still
 *  consulted by the name-authority guard (`isNamedMechanic`) since these are
 *  legitimate, intentional strings — not typos or invented names. */
export interface EngineInternalMarker {
    id: string;
    /** Literal `staticAbilities` string, or a pattern for a parametrized one. */
    binding?: string;
    bindingPattern?: RegExp;
    note: string;
}

export const ENGINE_INTERNAL_MARKERS: EngineInternalMarker[] = [
    {
        id: "auto-regenerate",
        binding: "auto-regenerate",
        note: 'Continuous "if this would be destroyed, regenerate it" replacement (CR 614.5, ties to CR 701.19 Regenerate) — a destroy-shield candidate in replacements.ts, applied by state.ts regeneratePermanent. Not itself a named CR keyword.',
    },
    {
        id: "does-not-untap",
        binding: "does-not-untap",
        note: 'Per-permanent "doesn\'t untap during your untap step" rules text (Basalt Monolith, Mana Vault) — phases.ts untap step. Not a named CR keyword.',
    },
    {
        id: "may-choose-not-to-untap",
        binding: "may-choose-not-to-untap",
        note: 'Per-permanent "you may choose not to untap this" rules text — phases.ts untap step. Not a named CR keyword.',
    },
    {
        id: "additional-land-drop",
        binding: "additional-land-drop",
        note: "CR 305.2 — \"You may play an additional land on each of your turns\" GRANTED to one permanent by a resolving effect (`grantAbility`'s keyword leg, CR 611.2a). Each occurrence in the recipient's live ability multiset adds one land drop for its controller (`getExtraLandDrops`, gre/rules.ts). A printed card declares `extraLandDrops` instead. Not a named CR keyword.",
    },
    {
        id: "play-lands-from-graveyard",
        binding: "play-lands-from-graveyard",
        note: 'CR 305.1 — "You may play lands from your graveyard" GRANTED to one permanent by a resolving effect (`grantAbility`\'s keyword leg, CR 611.2a). While the recipient has it, its controller holds an unlimited play-land graveyard permission sourced at the recipient (`getGraveyardPlayPermissions`, gre/rules.ts). A printed card declares `graveyardPlayPermission` instead. Not a named CR keyword.',
    },
    {
        id: "minimum-blockers",
        bindingPattern: /^minimum-blockers:\d+$/,
        note: 'CR 509.1b minimum-blocker requirement — "This creature can\'t be blocked except by N or more creatures" as plain rules text with no keyword name of its own (LTR Troll of Khazad-dûm, N = 3; issue #1839). MENACE (CR 702.111a) is the N = 2 case that DOES have a keyword, so it keeps its own registry row and declares "menace"; this marker is the generic form. Both are rows in `MINIMUM_BLOCKER_RULES` (convex/gre/combatRegistry.ts) and `describeMinimumBlockers` takes the MAX over every matching row (CR 509.1b applies every restriction), read by `getMinimumBlockers` → `validateMinimumBlockers` (blocker-confirm, convex/game.ts) and by the bot\'s legal-block enumerator (convex/gre/moves.ts). Not a named CR keyword.',
    },
    {
        id: "does-not-untap-with-depletion-counter",
        binding: "does-not-untap-with-depletion-counter",
        note: 'Ice Age depletion-counter lands ("doesn\'t untap unless you remove a depletion counter") — phases.ts untap step, types.ts. Not a named CR keyword.',
    },
];

// --- Loyalty abilities (CR 606) census note (ADR 0058) ---
//
// A LOYALTY ABILITY is a planeswalker's activated ability with a signed loyalty
// cost (`ActivatedAbility.cost.loyalty`, `+N`/`-N`/`0`). It is deliberately
// given NO row in any of the tables above, and this is the honest census, not
// an omission:
//   - It is NOT a CR 701 keyword action or a CR 702 keyword ability — CR 606 is
//     its own section, and a loyalty ability never contributes a
//     `staticAbilities[]` string, so the name-authority guard (`isNamedMechanic`)
//     has nothing to check. It is therefore not an `ENGINE_INTERNAL_MARKER`
//     either (those bind a literal `staticAbilities` string).
//   - It is NOT an Effect Script Op. `cost.loyalty` is a COST-SYSTEM +
//     activation-timing capability (paid by adjusting `counters["loyalty"]`,
//     gated sorcery-speed / one-per-turn / not-below-0 in `game.ts`
//     `assertLoyaltyActivationLegal`), exactly like the alternative-cost
//     mechanics that also carry no registry row (Cycling, Flashback, Escape,
//     the "pay {E}" energy spend — see the `energy` Op note below). The ability's
//     one-shot EFFECT is a normal Effect Script and its Ops ARE censused in
//     `EFFECT_OP_REGISTRY` like any other ability.
// Starting loyalty (`CardDefinition.loyalty`, CR 306.5b) and the 0-loyalty SBA
// (CR 704.5i) are likewise pure engine rules, not named mechanics.

// --- Effect Script Op census (ADR 0045) ---

/** One row of the Effect Script Op vocabulary (ADR 0045). The Mechanics
 *  Registry is the single authority on Op names: `validateEffectScript`
 *  (`convex/gre/effects/validate.ts`) rejects any script whose `op` is not
 *  listed here, and the interpreter-coverage guard test fails CI when this
 *  table and the interpreter's executor table drift apart — a row without an
 *  executor (or vice versa) is a registry bug. */
export type EffectOpStatus = "implemented" | "planned";

export interface EffectOpRow {
    /** Op name exactly as written in `effects[]` (camelCase verb). */
    op: string;
    /** "implemented" — the Op is live in the interpreter/validator/scenario
     *  vocabulary and usable by cards (all `EFFECT_OP_REGISTRY` rows).
     *  "planned" — a demand-driven backlog reservation with no interpreter
     *  binding yet; it lives in `EFFECT_OP_BACKLOG`, NOT in the usable
     *  vocabulary. `isRegisteredEffectOp` (and therefore `validateEffectScript`)
     *  never accepts a `planned` Op, so a card cannot reference one — it is a
     *  machine-visible IOU, the demand-driven analogue of the CR-total
     *  keyword census (PRD #826, ADR 0046). */
    status: EffectOpStatus;
    /** CR section for the verb (2025-09-19 numbering). Game actions that are
     *  not CR 701 keyword actions (damage, draw, life change) cite their own
     *  rules section. */
    cr: string;
    /** The SpellContext primitive the interpreter calls — Ops are a thin
     *  declarative skin over the existing primitives, never a parallel
     *  engine (ADR 0045 "one execution path"). Required for `implemented`
     *  rows (enforced by the registry↔interpreter coverage guard); omitted on
     *  `planned` backlog rows, which have no interpreter binding yet. */
    binding?: string;
    /** When the Op implements a CR 701 keyword action, the census row id in
     *  `MECHANICS_REGISTRY` it binds (e.g. "destroy"). Undefined for plain
     *  game actions with no keyword. */
    mechanicId?: string;
    note?: string;
    /** Set ONLY on an Op whose argument is a KEY into a closure-backed
     *  registry: its body carries closures a JSON-pure Op cannot hold,
     *  so no Grammar Rule can lower Oracle text to it without
     *  minting a per-card key. The value is the reason, citing the ADR that
     *  decided it (ADR 0162). The derived Op census (`check:gaps`, ADR 0105
     *  § 7.3) owes such an Op no Grammar Gap row, and reds the day a Compiled
     *  Definition emits it anyway. */
    notGrammarEmittable?: string;
    /** CR 400.7 — set ONLY on an Op that moves the object an announced Target
     *  slot names OUT of the zone it is in: `field` is the Op field carrying
     *  the `{ target: n }`, `from` every zone that object can be in when the
     *  Op takes it. A zone equal to the Op's own `to` is not left (a `moveZone`
     *  returning a graveyard card to the battlefield). The static validator
     *  reads this, and only this, to know a later read of slot n in the same
     *  script finds nothing (`TARGET_INFORMATION_READS`, issue #2988). */
    removesTarget?: {
        readonly field: string;
        readonly from: readonly TargetZone[];
    };
}

/** The zones an announced Target can be removed from or read in. */
export type TargetZone =
    | "battlefield"
    | "stack"
    | "graveyard"
    | "exile"
    | "hand";

/** One reference that reads INFORMATION about the object an announced Target
 *  slot names, out of a live zone (issue #2988). `member` is the reference's
 *  key, `slot` where its `{ target: n }` sits (the member's own value, or its
 *  `of`), `zones` the zones the interpreter consults. After an Op whose
 *  `removesTarget` took that object out of one of those zones, the read
 *  resolves to nothing and its Op is skipped (CR 608.2b), where CR 608.2h asks
 *  for last known information — so the validator refuses the ordering. A
 *  reference that ACTS on the slot (`destroy { target }`) is not a read, and
 *  `$target<N>.name` is not one either: it scans every zone. */
export interface TargetInformationRead {
    readonly member: string;
    readonly slot: "self" | "of";
    readonly zones: readonly TargetZone[];
    readonly cr: string;
}

export const TARGET_INFORMATION_READS: readonly TargetInformationRead[] = [
    // `SpellContext.findController`: a spell's caster or a permanent's controller.
    {
        member: "controllerOf",
        slot: "self",
        zones: ["battlefield", "stack"],
        cr: "109.5",
    },
    // `SpellContext.getOwnerId` for a permanent; a graveyard / hand slot reads
    // the selection's own `playerId`, no zone.
    { member: "ownerOf", slot: "self", zones: ["battlefield"], cr: "108.3" },
    {
        member: "manaValue",
        slot: "of",
        zones: ["battlefield", "stack"],
        cr: "202.3",
    },
    { member: "counters", slot: "of", zones: ["battlefield"], cr: "122.1" },
    { member: "escaped", slot: "of", zones: ["battlefield"], cr: "702.138b" },
    { member: "spellKickerCount", slot: "of", zones: ["stack"], cr: "702.33d" },
];

/** Starter Op vocabulary (issue #800 — flat-sequence core). Grows freely,
 *  one orthogonal verb at a time; the structural grammar around it is frozen
 *  (ADR 0045). Keep each Op a general zone/mana/life/damage operation — a
 *  card-shaped verb fails the orthogonality test and belongs in `resolve()`. */
export const EFFECT_OP_REGISTRY: EffectOpRow[] = [
    {
        op: "dealDamage",
        status: "implemented",
        cr: "120.1",
        binding: "SpellContext.dealDamage / dealDamageFromPermanent",
        note: "CR 120 — deal `amount` damage to an announced target, a forEach member, or a relative/bound player. By default the CR-120.1 source is the resolving stack item (SpellContext.dealDamage). Optional `source` (issue #1416) names a bound PERMANENT that is the source instead — routed through SpellContext.dealDamageFromPermanent (gre/state.ts), which honours it for EVERY recipient shape: a player (→ dealDamageFromPermanentToPlayer) and, since issue #1565, an announced permanent or forEach member (→ markDamageFromPermanentSource plus the CR 704.5g lethal → destroy step). Either way infect/lifelink/deathtouch, source-colour prevention/protection (CR 702.16e) and 'a source deals damage' triggers key off that permanent's identity, not the spell's. Backlash: the tapped creature (`$c`) deals its power to its controller. Pyrogoyf: the entering Lhurgoyf deals damage equal to its power to any target. Optional `bind` (issue #3518) snapshots the RECIPIENT through the shared `bindSnapshot` path BEFORE the damage is dealt (CR 608.2h — lethal damage may destroy it first, CR 704.5g); a player recipient snapshots as itself, so \"that player or that permanent's controller\" is one `$b.controller` read (Chain Lightning). Optional `excessToController` (CR 120.4a) keeps lethal damage on the permanent and deals the rest to its controller, as one damage event of one source (gre/excessDamage.ts); a printed condition on it is an `if` around the Op.",
    },
    {
        op: "dealDamageDividedAsChosen",
        status: "implemented",
        cr: "601.2d",
        binding: "SpellContext.dealDamageDividedAsChosen",
        mechanicId: "dealDamage",
        note: 'CR 601.2d / 120.4 divide-as-you-choose damage over the WHOLE announced target group (ctx.targets), unlike the single-`to` dealDamage Op. A thin declarative skin over the single SpellContext.dealDamageDividedAsChosen primitive (one execution path, ADR 0045). The per-target split is chosen at ANNOUNCEMENT (targetRequirement.divideAsChosen, each target ≥1) and snapshotted onto the stack item\'s targetAmounts, which the primitive reads back at resolution via resolveChosenDivision (gre/state.ts); `total` is the fallback cap and mirrors the card\'s divideAsChosen.total. `total` reuses the exact divideAsChosen.total vocabulary (number | "X" | "X+1"): a fixed amount, the announced {X} (getX() — Fire Covenant\'s pay-X-life), or X+1 (Meteor Shower\'s "X plus 1 damage"), or a text-defined TargetCountQuantity (a `count` / `kickerCount` value) read off the board as the division is announced (Ureni, the Song Unending\'s "where X is the number of lands you control") — at resolution an announced split stands even if that quantity now reads lower. Powers Arc Lightning, Fiery Justice, Meteor Shower, Fury (ETB trigger), Arc Mage (activated), Fire Covenant.',
    },
    {
        op: "dealDamageToEach",
        status: "implemented",
        cr: "120.3",
        binding: "SpellContext.dealDamageToEach",
        mechanicId: "dealDamage",
        note: 'CR 120.3 simultaneous no-target mass damage ("deals N damage to each opponent and each creature they control"). A thin declarative skin over the single SpellContext.dealDamageToEach primitive (one execution path, ADR 0045): the whole recipient set is fixed before any damage is dealt and handed out in ONE primitive call, unlike a forEach over permanents with a dealDamage body, which sequentialises. `creatures` ({ controller?: "controller" | "opponent", filter?: EffectCardFilter }) selects creatures; `players` ("each" | "controller" | "opponent") selects players; at least one half is required. Controller scope maps onto the primitive\'s controller-relative vocabulary (PermanentFilter.controllerRelation "you"/"opponents", player scope "you"/"opponents"). The migration path for the Earthquake / Pyroclasm / Hurricane sweeper family.',
    },
    {
        op: "distributeCountersAsChosen",
        status: "implemented",
        cr: "601.2d",
        binding: "SpellContext.distributeCountersAsChosen",
        note: 'CR 601.2d / 122.1 — "Distribute N <kind> counters among one, two, or three target creatures": the counters twin of dealDamageDividedAsChosen over the WHOLE announced target group. A thin declarative skin over the single SpellContext.distributeCountersAsChosen primitive (one execution path, ADR 0045), which reads the announcement-time split (targetRequirement.divideAsChosen with kind "counters", each target ≥1, snapshotted as the stack item\'s targetAmounts) and puts each share through the shared addCounterToCard chokepoint, so CR 614 counter-placement replacements apply. `total` mirrors divideAsChosen.total (number | "X" | "X+1"). Optional `bind` declares a PICKS binding holding one entry per counter actually put on a creature (its id repeated) — the set "for each counter you put on a creature this way, … that creature" iterates (Bounty of the Hunt\'s delayed removal: a delayedTrigger list-captures it, its body a forEach of counters remove).',
    },
    {
        op: "draw",
        status: "implemented",
        cr: "121.1",
        binding: "SpellContext.drawCards",
    },
    {
        op: "gainLife",
        status: "implemented",
        cr: "119.3",
        binding: "SpellContext.gainLife",
    },
    {
        op: "addPlayerCounter",
        status: "implemented",
        cr: "122.1",
        note: 'CR 122.1 — "A counter is a marker placed on an object or player": put counters of one kind on a PLAYER. The single WRITE half of the player-counter primitive, over the closed PLAYER_COUNTER_KINDS vocabulary (poison / energy / experience), each a dedicated PlayerState scalar reached through PLAYER_COUNTER_FIELD (ADR 0032, never a generic counters[type] map). Its READ half is the `playerCounters` EffectValue member (not an Op — a value-grammar member, like `counters`/`domain`/`lifeGainedThisTurn`). GENERALIZED from the energy-only `getEnergy` Op (issue #1969, primitive reuse: parametrize the almost-right primitive rather than add a third card-shaped sibling); the old name was also a footgun, since the Op `getEnergy` WROTE while SpellContext.getEnergy READS. Covers "you get {E}" (issue #697, Cube CAP), "you get an experience counter" (issue #1969, Otharri) and "target player gets N poison counters" with one executor. Experience counters have no CR rule of their own — `bun run cr grep "experience counter"` matches nothing — they are an ordinary player counter whose meaning is the card text reading them; CR 122.2 (counters lost on a zone change) is scoped to OBJECTS, so a player keeps them when the granting permanent leaves the battlefield. The SPENDING half of energy ("pay {E}") is a cost-system capability (SpellContext.payEnergy), not an Op — no registry row, same as the alt-cost mechanics (Cycling, Flashback, Escape).',
        binding: "SpellContext.addPlayerCounters",
    },
    {
        op: "proliferate",
        status: "implemented",
        cr: "701.34",
        mechanicId: "proliferate",
        binding:
            "SpellContext.getCounterKinds / getPlayerCounters / requestChoice (choose-permanents + candidatePlayerIds) / addCounter / addPlayerCounters",
        note: 'Effect Script Op for the CR 701.34a PROLIFERATE keyword action (issue #10532): the chooser picks any number of permanents (any battlefield) and/or players that have a counter, then each chosen one gets one more counter of each kind it already has. ONE suspending `choose-permanents` pick — `allControllers`, the candidate permanents as `candidateIds`, the players with a player counter (CR 122.1) as `candidatePlayerIds`, `{ min: 0, max: all }` — then the SAME write primitives every counter Op uses (`addCounter` per kind, so CR 614.16 counter-placement replacements apply; `addPlayerCounters` per player kind). Nothing with a counter: no choice, no-op. A chosen permanent no longer on the battlefield gets nothing (CR 101.3). Emitted by the `proliferate` Verb Frame (convex/oracle/grammar/shared/verbFrames.ts) for the bare sentence "Proliferate".',
    },
    {
        op: "loseLife",
        status: "implemented",
        cr: "119.3",
        binding: "SpellContext.loseLife",
    },
    {
        op: "extraTurn",
        status: "implemented",
        cr: "500.7",
        binding: "SpellContext.takeExtraTurn",
        note: 'Schedule an extra turn for `player` after the current one (CR 500.7, issue #686 — Time Warp). A thin declarative skin over the single SpellContext primitive `takeExtraTurn` (ADR 0045), one execution path: the SAME primitive already backs Time Walk\'s pre-DSL `resolve()` closure (`lea/blue.ts`) and the LIFO `state.extraTurns` queue `advanceTurn` (phases.ts) pops at each turn boundary — this Op adds no new engine capability, only a declarative front end over an already-shipped, already-exercised primitive (primitive-reuse mandate). `player` is an announced target slot (Time Warp: "target player"), the resolving controller, or a relative player. Skipped when the player cannot be resolved (CR 608.2b). SCOPE: only scheduling a plain extra turn is folded; an activated-ability source (Time Vault) or a turn with restrictions ("skip your next turn" riders) is out of reach of this Op and stays resolve() if it ever needs a variant shape.',
    },
    {
        op: "controlNextTurn",
        status: "implemented",
        cr: "724.1",
        binding: "SpellContext.controlPlayerNextTurn",
        note: "The resolving object's controller gains control of `player` during that player's next turn (CR 724.1, issue #8446, ADR 0181 — Mindslaver: \"You control target player during that player's next turn\"). Fronts the SpellContext primitive `controlPlayerNextTurn`, which records a pending `TurnControl` on `state.turnControls`; `advanceTurn` (phases.ts) activates it on the next turn that player ACTUALLY takes (a skipped turn consumes nothing, CR 724.1b) and ends it at the beginning of the following turn (CR 724.1). Player-controlling effects on the same player overwrite each other, the last created working (CR 724.1a). Not decomposable (nothing else changes who answers for a seat), not a parameter of `gainControl` (that Op changes an OBJECT's controller; CR 724.3 says this one must not), orthogonal (a turn-structure operation over a player, no card-shaped clause) and flagless. The rules never read the state: objects keep their controllers, the controlled player stays the active player and pays with their own resources (CR 724.3, 724.5a); only the decision boundary — owed players, mutation authority, viewer, projection, Phase Stops, the Bot — maps the seat to its Acting Player through `gre/turnControl.ts`. SCOPE: next-turn control only. Control for a limited duration (CR 724.2, Opposition Agent), and an effect that restricts or forces the controlled player's actions (CR 724.7), are out.",
    },
    {
        op: "extraCombat",
        status: "implemented",
        cr: "500.8",
        binding: "SpellContext.grantExtraCombat",
        note: 'Add one ADDITIONAL combat phase to the turn in progress (CR 500.8, issue #2886 — Fear of Missing Out: "After this phase, there is an additional combat phase"). Fronts the SpellContext primitive `grantExtraCombat`, which pushes onto the LIFO `state.extraPhases` queue `advancePhase` (phases.ts) pops at the END_OF_COMBAT exit — the combat PHASE\'s exit, since combat here is six sibling `Phase` values with no enclosing "COMBAT" value, so that is exactly where CR 500.8 puts the added phase. Re-entry is at BEGINNING_OF_COMBAT, never DECLARE_ATTACKERS: CR 506.1 makes a combat phase five steps, so the added phase runs all five and "at the beginning of combat" triggers fire again. UNLIKE `extraTurn` this is NOT a thin skin over an already-shipped primitive — the queue, the consumption seam and the primitive land WITH the Op (ADR 0111); the primitive-reuse mandate is satisfied on all four counts: nothing today can insert a phase (not decomposable), `takeExtraTurn` is a different boundary and a different queue (nothing to parametrize), a turn-structure operation is orthogonal rather than card-shaped, and no behaviour-changing flag is added anywhere. NO FIELDS: the phase belongs to the turn (no player to name) and the queue entry is UNANCHORED — it records its kind, not the phase it was created after (ADR 0111 decision 2), left one field away from the CR-shaped `{ kind, after }`. SCOPE: one phase kind, combat. An additional MAIN phase, an anchored entry, and skipping a phase are all deliberately out — a main phase is a later additive change to the same queue, not a variant of this Op.',
    },
    {
        op: "skipNextTurn",
        status: "implemented",
        cr: "614.10",
        binding: "SpellContext.setSkipNextTurn",
        note: 'Cause `player` to skip their next turn (CR 614.10, issue #1957 — Waterspout Elemental: "you skip your next turn"). A thin declarative skin over the single SpellContext primitive `setSkipNextTurn` (ADR 0045), one execution path: the SAME primitive already backs Time Vault\'s pre-DSL activated-ability `resolve()` closure ("Skip your next turn: Untap Time Vault.", `lea/colorless.ts`) and the `PlayerState.skipNextTurn` count `advanceTurn` (phases.ts) decrements at each turn boundary — this Op adds no new engine capability, only a declarative front end over an already-shipped primitive (primitive-reuse mandate). `player` is an announced target slot, the resolving controller (Waterspout Elemental targets no one — "you skip your next turn" always names the controller), or a relative player. Skipped when the player cannot be resolved (CR 608.2b). COUNT, not boolean (CR 614.10a): the primitive INCREMENTS `skipNextTurn` rather than setting a flag, so two resolutions against the same player accumulate to "skip the next two" instead of collapsing to one.',
    },
    {
        op: "restrictCasting",
        status: "implemented",
        cr: "601.3a",
        binding: "SpellContext.restrictSpellCasting",
        note: 'Impose a turn-scoped per-player "can\'t cast spells this turn" restriction (CR 601.3, issue #1057 — Xantid Swarm: "defending player can\'t cast spells this turn"). A thin declarative skin over the single SpellContext primitive `restrictSpellCasting`, one execution path (ADR 0045): `player` names whom to lock — Xantid Swarm\'s ATTACKERS_DECLARED trigger uses `player: "opponent"` (the defending player in a 2-player game, CR 102.2). Adds the player id to `state.cannotCastSpellsThisTurn`, enforced by the SHARED cast gate `castProhibitionReason` (convex/cards/castRestrictions.ts) that both the GRE `getLegalActions` and the client read, and cleared unconditionally at CLEANUP (CR 514.2). Distinct from the permanent-sourced `cast-restriction` statics (Brand of Ill Omen), which are battlefield-scanned, class-filtered and auto-revert when their source leaves play; this is a per-player turn flag that does not revert on a source leaving. With `fromOutsideHand` (Avatar\'s Wrath) the lock is a `cantCastOutsideHand` `playerRestrictions` entry covering only casts from outside the player\'s hand, and `duration: "until-next-turn"` (CR 611.2a) ends it as the resolving player\'s next turn begins. Lands are unaffected (playing a land is not casting a spell, CR 601 / 305). Optional `cardTypes` (issue #1124, Abeyance: "can\'t cast instant or sorcery spells") narrows the lock to the listed card types instead of every spell — `state.cannotCastSpellsThisTurn` entries carry `{ playerId, cardTypes?, excludeCardTypes? }`, checked against the would-be-cast card\'s printed types via the same `castProhibitionReason` gate. Optional `excludeCardTypes` is the negative filter ("noncreature spells" = `["Creature"]`): the lock covers a spell with none of the listed types; several narrow locks on one player all apply.',
    },
    {
        op: "restrictActivation",
        status: "implemented",
        cr: "602.1",
        binding: "SpellContext.restrictAbilityActivation",
        note: "Impose a turn-scoped per-player \"can't activate abilities that aren't mana abilities\" restriction (CR 602.1 / 605.1a, issue #1124 — Abeyance: \"target player can't cast instant or sorcery spells, and that player can't activate abilities that aren't mana abilities\"). A thin declarative skin over the single SpellContext primitive `restrictAbilityActivation`, one execution path (ADR 0045): `player` names whom to lock. Adds the player id to `state.cannotActivateAbilitiesThisTurn`, enforced directly by the `activateAbility` mutation (`convex/game.ts`) — the ONLY mutation that handles non-mana (`useStack: true`) abilities (mana abilities go through the separate `tapUntap` mutation and are structurally exempt, so the restriction needs no explicit mana-ability carve-out) — and cleared unconditionally at CLEANUP (CR 514.2). Mirrored as a UI hint in `getStackAbilities` (`src/lib/card-utils.ts`) via the wire-projected `TriggerStateView.cannotActivateAbilitiesThisTurn`.",
    },
    {
        op: "restrictLandPlay",
        status: "implemented",
        cr: "305.1",
        binding: "SpellContext.restrictLandPlay",
        note: 'Impose a turn-scoped per-player "can\'t play lands" restriction (CR 305.1 / 101.2 / 514.2, issue #2145 — Turf Wound: "target player can\'t play lands this turn"). A thin declarative skin over the single SpellContext primitive `restrictLandPlay`, one execution path (ADR 0045): `player` names whom to lock. Adds the player id to `state.cannotPlayLandsThisTurn`, read by `getLegalActions` as its own conjunct independent of the land-drop count (CR 101.2: the "can\'t" beats a later extra-drop allowance) and by the resolve-time land-play primitives; cleared at CLEANUP (CR 514.2), surviving END_OF_COMBAT. It does NOT stop lands entering the battlefield by other means (CR 305.4). No UI mirror: the client consumes the projected legal actions.',
    },
    {
        op: "restrictLifeGain",
        status: "implemented",
        cr: "119.7",
        binding: "SpellContext.restrictLifeGain",
        note: 'Put a player under "can\'t gain life for the rest of the game" (CR 119.7 / 611.2a, issue #3239 — Screaming Nemesis, Stigma Lasher). A thin declarative skin over the single SpellContext primitive `restrictLifeGain`, one execution path (ADR 0045): `player` names whom to lock. Adds a `cantGainLife` entry to `state.playerRestrictions` — player-scoped, carried by no object, so it outlives its source — read at the one life-gain choke point `gainLifeEmitting` BEFORE the replacement pass (CR 119.7: a replacement of that gain does nothing, so Lich draws nothing and "if you gained life" sees no gain). Never cleared; idempotent. Optional `duration: "turn"` (issue #11229 — Skullcrack, Roiling Vortex, Atarka\'s Command) is "can\'t gain life this turn": the same entry marked turn-scoped, ended at CLEANUP (CR 514.2) and read through the same `playerHasRestriction` at the same choke point; a game-long lock subsumes a turn one, never the reverse. A sweep ("Players", "Your opponents") is a `forEach` over the players. Shown on the locked player\'s nameplate, its tooltip naming the boundary.',
    },
    {
        op: "grantExtraLandDrops",
        status: "implemented",
        cr: "305.2",
        binding: "SpellContext.grantExtraLandDrops",
        note: 'Grant a player additional land plays for the rest of this turn (CR 305.2 / 514.2, issue #7220 — Explore: "You may play an additional land this turn"). A thin declarative skin over the single SpellContext primitive `grantExtraLandDrops`, one execution path (ADR 0045): `player` names the grantee, `count` (a positive integer) how many more plays. Appends an entry to `state.extraLandDropsThisTurn`, read by the ONE land-drop counter `getExtraLandDrops` (`gre/rules.ts`) beside the battlefield `extraLandDrops` static (Exploration, Fastbond) — so `getLegalActions`, the during-resolution land play and the Bot\'s move enumeration inherit it with no per-site wiring. The floating twin of that static: it outlives the spell that granted it and ends at CLEANUP (CR 514.2). Additive — two grants are two plays. Does NOT lift `restrictLandPlay` (CR 101.2: the "can\'t" wins) and does not put a land onto the battlefield (CR 305.4).',
    },
    {
        op: "grantOutsideGamePlays",
        status: "implemented",
        cr: "400.11b",
        binding: "SpellContext.grantOutsideGamePlays",
        note: 'Grant a player plays of a card they own from outside the game for the rest of this turn (CR 400.11b / 514.2, issue #9473 — Wish: "You may play a card you own from outside the game this turn"). A thin declarative skin over the single SpellContext primitive `grantOutsideGamePlays`, one execution path (ADR 0045): `player` names the grantee, `count` (a positive integer) how many plays. Accumulates on `state.outsideGamePlaysThisTurn`, read through `outsideGamePlaysRemaining` by every cast and land-play site (`getLegalActions`, the cast-source locator, the land-play resolver, the Bot\'s move enumeration — issue #9725) and spent one per play. Names no card: the player picks one from their outside-the-game pool when they play it, under normal timing and cost. Additive; cleared at CLEANUP (CR 514.2). Does NOT move the card into hand or reveal it (`bringFromOutsideGame` does both): an unplayed card stays outside the game.',
    },
    {
        op: "skipDrawStepThisTurn",
        status: "implemented",
        cr: "504.1, 500.8",
        binding: "SpellContext.skipDrawStepThisTurn",
        note: 'A one-shot "you skip your draw step this turn" flag on `player` (CR 504.1, issue #1097 — Elfhame Sanctuary: "…put it into your hand, then shuffle. If you do, you skip your draw step this turn."). A thin declarative skin over the single SpellContext primitive `skipDrawStepThisTurn`, one execution path (ADR 0045): `player` names the resolving controller for the one shipped card, an announced slot / relative player not precluded by the grammar. Adds the player id to `state.skipDrawStepThisTurn`, consumed by `advancePhase` (`gre/phases.ts`) the NEXT time the DRAW step is entered for that player this turn — per CR 500.8 a skipped step doesn\'t happen AT ALL, so the whole step (turn-based draw, CR 504.2 delayed triggers, and CR 603.6a beginning-of-step triggers such as Howling Mine) is bypassed, not merely the draw; `drawStep` itself is never invoked for that player — and cleared unconditionally at CLEANUP as a turn-1 safety net (CR 103.8a skips only the DRAW step, not the UPKEEP step Elfhame Sanctuary arms it from). Distinct from `CardDefinition.drawStepReplacement` (Fasting): that is a STATIC per-card flag re-evaluated every turn, handing off to its OWN DRAW-phase trigger for an INTERACTIVE may-skip choice made AT the draw step itself; this Op arms a plain flag from a DIFFERENT step\'s effect (upkeep), with no choice left to make once armed — `advancePhase` checks this flag FIRST, before entering the step at all, so a player who armed it never also sees an unrelated replacement offered.',
    },
    {
        op: "grantCastTiming",
        status: "implemented",
        cr: "601.3b",
        binding: "SpellContext.grantCastTiming",
        note: 'Grant a per-player casting-TIMING permission — "you may cast <spells> as though they had flash" (CR 601.3b, Teferi, Time Raveler +1: "Until your next turn, you may cast sorcery spells as though they had flash"). A thin declarative skin over the single SpellContext primitive `grantCastTiming`, one execution path (ADR 0045): `player` names the grantee, `cardTypes` (optional) narrows the grant to those printed card types (Teferi: `["Sorcery"]`); omitted grants flash for every spell. Adds an entry to `state.castTimingFlashGrants`, honored by the SHARED cast gate `hasCastTimingFlashGrant` (convex/cards/castRestrictions.ts) that both the GRE `getLegalActions` (via the `castTimingBaseLegal` timing helper) and the client legal-actions view read. The INVERSE of `restrictCasting` (a class forbid) and of the `cast-timing-lock` static (a sorcery-speed lock, which OVERRIDES this permission per CR 101.2). Cleared at the START of the grantee\'s next turn (via `advanceTurn`) — the "until your next turn" boundary, mirroring `playerAttackRequirements`, NOT the CLEANUP boundary the turn-scoped `restrictCasting`/`grantGraveyardPlay` use. Powers Teferi, Time Raveler (war/multicolor.ts); the sorcery-speed-lock half of the same card is the `cast-timing-lock` StaticEffect (no Op — a battlefield static).',
    },
    {
        op: "reduceSpellCostThisTurn",
        status: "implemented",
        cr: "601.2f, 514.2, 611.2a",
        binding: "SpellContext.reduceSpellCostThisTurn",
        note: 'Install a FLOATING, turn-scoped, controller-scoped CR 601.2f cost reduction over the spells a player casts for the rest of the turn (issue #3340 — Urza, Planeswalker\'s +2: "Artifact, instant, and sorcery spells you cast this turn cost {2} less to cast"). A thin declarative skin over the single SpellContext primitive `reduceSpellCostThisTurn`, one execution path (ADR 0045): `player` names whose casts are reduced, `amount` is the fixed mana taken off the GENERIC portion (validator-rejected unless it contributes a positive generic total, and the variable `{X}` marker is rejected outright — a floating reduction is installed at resolution, with no cast in progress and so no chosen X to read; either shape would otherwise validate cleanly and reduce nothing), `filter` (optional) is an ordinary `SpellFilter` — the SAME selector `spellCastTrigger` matches a cast against, so the Op is filter-shaped rather than type-hard-coded and a later "creature spells you cast this turn cost {1} less" needs no new Op; omitted reduces every spell that player casts. Appends an entry to `state.spellCostReductionsThisTurn`, read by the SINGLE 601.2f collector `getCostModifiers` (`gre/state.ts`) in the same accumulation as the battlefield `cost-modifier` scan and the two self-host arms — so every cast path, `canAffordCard`\'s affordability probe and the Bot\'s `enumerateCastMoves` inherit it with no per-site wiring, only GENERIC mana is ever reduced (coloured pips are immovable, CR 601.2f) and `applyCostModifiers` floors the result at {0} ("It can\'t be reduced to less than {0}"). DISTINCT from the `cost-modifier` StaticEffect (Stone Calendar, Helm of Awakening, Mana Matrix): that is a PERMANENT\'s continuous ability, alive only while its carrier is on the battlefield; this is the floating twin that outlives its source entirely (Urza\'s +2 keeps reducing after Urza has died) and ends at CLEANUP (CR 514.2, "all \'until end of turn\' and \'this turn\' effects end") — not `advanceTurn`\'s "until your next turn" boundary that `grantCastTiming` uses. Also distinct from `CardDefinition.selfCostReduction` (Emry), which discounts only the announced spell\'s OWN cost. Additive, not idempotent: CR 601.2f is "minus all cost reductions", so two activations in one turn stack. SPELL-only, per the Oracle\'s "spells you cast" — the `kind: "ability"` arm of `getCostModifiers` never folds these in. The DSL exposes only the FIXED-literal member of `CostReductionAmount`; the state entry and the primitive carry the full union so the floating site and the static site share `resolveCostReduction`, and widening the DSL to the count-driven / Domain-driven members later is a validator change, not a re-plumb. DURATION (issue #9435): an optional `duration` field — omitted or `"this-turn"` is the CLEANUP-scoped behaviour above (Urza); `"until-your-next-turn"` (Ral, Leyline Prodigy\'s +1: "Until your next turn, instant and sorcery spells you cast cost {1} less to cast", CR 611.2a) appends the same entry to the TWIN list `state.spellCostReductionsUntilNextTurn` instead, tagged `expiresAtTurnOf` = the resolving ability\'s CONTROLLER ("your"), folded by the same `getCostModifiers` accumulation, NOT a `TURN_SCOPED_GLOBAL_FLAGS` row so it survives CLEANUP and the opponent\'s turn, and pruned at the START of that player\'s next turn by `advanceTurn` — the boundary `grantCastTiming` uses. A field on this Op, never a second card-shaped Op (primitive reuse).',
    },
    {
        op: "grantGraveyardPlay",
        status: "implemented",
        cr: "305.1 / 601",
        binding: "SpellContext.grantGraveyardPlay",
        note: 'Grant a turn-scoped, player-wide permission to play lands and/or cast spells from OWN graveyard (CR 305.1-analog / 601, issue #1149 — Yawgmoth\'s Will: "Until end of turn, you may play lands and cast spells from your graveyard"). A thin declarative skin over the single SpellContext primitive `grantGraveyardPlay`, one execution path (ADR 0045): `actions` lists which actions the grant licenses ("play-land" and/or "cast"; omitted = both, the Yawgmoth\'s Will shape — ADR 0093 renamed the former `zones` field), `maxManaValue` optionally caps the cast half (unused by Yawgmoth\'s Will). Adds/extends an entry — keyed by (player, granting source) — on `state.graveyardPlayPermissionThisTurn`, the TURN-SCOPED form of the one graveyard play permission record (ADR 0093, issue #2244) whose CONTINUOUS form is `CardDefinition.graveyardPlayPermission`; both are read ONLY by the single resolver `getGraveyardPlayPermissions`, queried by `canPlayLandsFromGraveyard` (the land half) and by `getLegalActions` / `locateCastSource` / `castRawManaCost` / `graveyardCastStackFlags` (the cast half — a permission-cast pays the card\'s normal printed mana cost, no exile-on-resolve, distinct from Flashback/Escape which it defers to when either is also available). Cleared unconditionally at CLEANUP (CR 514.2), same boundary as `restrictCasting`/`restrictActivation`. Optional riders (issue #14520, Osteomancer Adept): `cardTypes`, `additionalCost: "forage"` (CR 601.2b / 701.61a, offered as the two additional-cost halves through `withPermissionCosts`, each carrying the card\'s own additional cost along — `withForageCost`) and `entersWithCounter: "finality"` (CR 122.1h). Grants with different terms stay separate records.',
    },
    {
        op: "grantSpellManaSubstitution",
        status: "implemented",
        cr: "609.4b",
        binding: "SpellContext.grantSpellManaSubstitution",
        note: 'Grant a ONE-SHOT "for one spell this turn, you may spend mana as though it were mana of any type/color to pay that spell\'s mana cost" permission (CR 609.4b / 118.14, issue #2890 — North Star). A thin declarative skin over the single SpellContext primitive `grantSpellManaSubstitution`, one execution path (ADR 0045): `player` names the grantee, `breadth` picks the printed wording. This is a PARAMETRIZATION of machinery that already existed, not a new seam: `ManaSubstitution` ({from,to}) is honoured by every payment consumer already — `isManaCostCovered`, `payManaCost` -> `payColoredRequirements` -> `payHybridPips` -> `assignHybridPips`, and `solveAutoTap`/`solveAutoTapPartial` — so the grant only had to become a new SOURCE that `getManaSubstitutions` returns, and all ~38 of its callers inherit it. CR 609.4b is why nothing else moves: "this affects only how the player may pay a cost. It doesn\'t change that cost, and it doesn\'t change what mana was actually spent to pay that cost" — `castRawManaCost`, the wire projection, `opValuers` and every UI cost display are untouched by construction. BREADTH is the only axis: "any type" and "any color" reduce to different pair-generators over the existing 6-wide `Color` (`substitutionsForBreadth`, gre/manaColors.ts) — any type is `from in 6, to in 6` (CR 106.1b: six types, colorless included; CR 118.14 spells out that "mana of any type can be spent" means "as though it were colorless mana or mana of any color"), any color is `from in 6, to in 5` with `"C"` never a target (CR 105.1: five colors). The observable difference is a `{C}` pip (CR 107.4c, "a cost that can be paid only with one colorless mana"): payable with coloured mana under any-type, NOT under any-color. `{S}` is outside both (CR 107.4h — snow is neither a colour nor a type of mana). SCOPE: the grant is returned by `getManaSubstitutions` only when the caller names the cast in progress (`castCardInstanceId`), because the Oracle says "that SPELL\'s mana cost" — an activated ability, a morph or companion special action, and a may-pay cost all call the same function WITHOUT an id and correctly see nothing. Omitting the id fails CLOSED. CONSUMPTION: the single cast-payment seam `payCastManaCost` (`convex/gre/activation.ts`) pops one grant when the substitution is what made the cost payable — the spell the engine designates is the first one the pool could not cover without it, which is the designation a player would make anyway and leaves the grant intact after an on-colour cast in between. Two activations stack (a LIST per player), and an unspent grant expires at CLEANUP (CR 514.2), the same boundary as `restrictCasting` and NOT `advanceTurn`\'s "until your next turn". DISTINCT from the `mana-substitution` StaticEffect (Sunglasses of Urza): that is a continuous single {from,to} pair scanned off the battlefield that applies to every cost. The per-card twin of this Op is `grantCastFromExile`\'s `manaSubstitution` opt (Robber of the Rich: the fixing rides that ONE exiled card\'s cast permission via `CardInstanceState.castFromExileManaSubstitution`, not a player-wide grant) — same pair generator, different scope. ACTIVATION-time fixing (Agatha\'s Soul Cauldron, "you may spend mana as though it were mana of any color to activate abilities of creatures you control") is covered since issue #2944, but by the OTHER channel: a `scope` on the `mana-substitution` STATIC (`StaticManaSubstitution.scope`, kind `activated-ability`), reached through `getAbilityManaSubstitutions` — the ability twin of `getCastManaSubstitutions` — at every activated-ability affordability / payment / auto-tap site, server and Bot planner alike. That static also takes a `breadth` now, expanded by the same `substitutionsForBreadth` generator, so "any color" needs no hand-built pair list. The Op above is untouched by that: it stays the CAST-scoped one-shot, and an activation-scoped permission is a continuous battlefield static, not a grant. NOT covered: `{2/B}`-style monocoloured hybrid, which this engine does not model as a pip pair at all.',
    },
    {
        op: "grantManaSubstitution",
        status: "implemented",
        cr: "609.4b, 514.2",
        binding: "SpellContext.grantManaSubstitution",
        note: 'Grant an UNTIL-END-OF-TURN, player-wide permission to spend `from` mana as though it were mana of any color/type (CR 609.4b, issue #3811 — False Dawn: "Until end of turn, you may spend white mana as though it were mana of any color"). A thin declarative skin over `SpellContext.grantManaSubstitution`, one execution path (ADR 0045): appends `{ from, breadth }` to `state.manaSubstitutionGrantsThisTurn[player]`, which `getManaSubstitutions` expands through the single pair generator `substitutionsForBreadth` filtered to `from` — so every payment consumer that already honours a `{from,to}` substitution (pool coverage, hybrid-pip matching, auto-tap, the Bot planner) inherits it with no per-site wiring. SIBLING of `grantSpellManaSubstitution`, not a flag on it: that grant is scoped to "that spell\'s mana cost" and consumed by the payment it enables; this one names no cost (spells, abilities and special actions alike) and is never consumed. CR 609.4b: the cost and the mana actually spent are unchanged. Cleared at CLEANUP (CR 514.2).',
    },
    {
        op: "replaceManaProductionColor",
        status: "implemented",
        cr: "614.1a, 106.3, 514.2",
        binding: "SpellContext.replaceManaProductionColor",
        note: 'Install an UNTIL-END-OF-TURN replacement on the mana a player\'s spells and abilities PRODUCE (CR 614.1a / 106.3, issue #3811 — False Dawn: "Until end of turn, spells and abilities you control that would add colored mana instead add that much white mana"). Records `state.manaProductionColorThisTurn[player] = color`; the single helper `replaceProducedManaColor` (`gre/constants.ts`) rewrites every coloured unit to that much of `color` and passes colourless through (CR 105.1 — colourless is not a colour). Keyed on the CONTROLLER of the producing spell or ability, not the receiving pool. Called at every production site: the tap funnel `applyLandManaReplacement` (lands and mana abilities of permanents, priority tap and payment tap), the auto-tap deposits in `game.ts`, player-sourced mana abilities (mutation and both Bot sandboxes), and the `SpellContext` writers `addMana` / `addManaTo` / `addRestrictedMana` / `addNotedMana`. Mana already in a pool is untouched. Latest grant wins between two colours (no printed card installs two; CR 616.1 ordering). Cleared at CLEANUP (CR 514.2).',
    },
    {
        op: "armGraveyardRedirect",
        status: "implemented",
        cr: "614.1a",
        binding: "SpellContext.armGraveyardRedirectThisTurn",
        note: 'Arm a turn-scoped "if a card would be put into the player\'s graveyard from anywhere this turn, exile that card instead" redirect (CR 614, issue #1145 / #1149 — Yawgmoth\'s Will\'s second clause). A thin declarative Op skin over the SpellContext primitive `armGraveyardRedirectThisTurn`, shipped as engine/replacement infra by issue #1145 (the `"graveyard-bound"` `ReplacementEventKind` + `applyGraveyardBoundReplacements` apply-loop hook, `gre/replacements.ts`) with no Op skin until #1149 needed one to keep Yawgmoth\'s Will DSL-first (ADR 0045) — no new engine logic, one execution path. Adds an entry to `state.graveyardBoundRedirectThisTurn`, consulted alongside the permanent-bound `replacementEffects[]` `"graveyard-bound"` shape (Dauthi Voidwalker) but surviving the casting spell leaving the stack (a one-shot sorcery has no battlefield presence to carry a continuous effect). Cleared unconditionally at CLEANUP (CR 514.2).',
    },
    {
        op: "grantCastFromExile",
        status: "implemented",
        cr: "601.3 / 305.1-analog / 118.9",
        binding: "SpellContext.grantCastFromExile",
        note: 'Grant cast/play permission for the exile card a preceding `choice(zone: "exile")` Op picked, optionally ALSO waiving its mana cost entirely (CR 601.3 / 118.9, issue #1156 — Dauthi Voidwalker: "Choose an exiled card an opponent owns with a void counter on it. You may play it this turn without paying its mana cost."). A thin declarative Op skin over the SpellContext primitive `grantCastFromExile`, one execution path (ADR 0045) — the wrap issue #1145\'s addendum comment flagged as a follow-up once the redirect-replacement (Dauthi\'s first ability, the `"graveyard-bound"` `ReplacementEventKind`) shipped. The picked card\'s CURRENT owner (`getExileCardOwner`, since it may sit in an OPPONENT\'s exile per CR 400.7) becomes the primitive\'s `zoneOwnerId` — this is what makes the grant CROSS-PLAYER (also the shape Robber of the Rich, eld/red.ts, already relies on) without a bespoke Op. Stamps `castableFromExileBy` (+ `castFromExileWithoutPayingManaCost` when `withoutPayingManaCost` is set) on the picked `CardInstanceState`, consulted by `castRawManaCost` (the ONE place a cast\'s mana cost is computed, `convex/game.ts`) and `getLegalActions`\'s exile-cast affordability branch (`gre/rules.ts`). `window` mirrors the primitive\'s own turn-scoping. COST RIDER (issue #2383): `costIncrease` is an OBJECT-SCOPED cost increase riding this one grant — "For as long as that card remains exiled, its owner may play it. A spell cast this way costs {2} more to cast" (Elite Spellbinder). Stamped on the exiled CARD (`CardInstanceState.castFromExileCostIncrease`) rather than derived from a battlefield source, which is the whole point: a `StaticCostModifier` (`kind: "cost-modifier"`) is re-scanned off the battlefield at every cost computation and stops the moment its carrier leaves, while this tax must keep applying after Elite Spellbinder dies, is bounced or is exiled. Read back by `getCostModifiers` (`gre/state.ts`) — the ONE collector the real payment (`announceCast`), the "cast" affordance (`getLegalActions`) and the Bot\'s tap planner (`enumerateCastMoves`) already fold through, so none of them learns about exile grants and none of them can disagree about the price. Validator-rejected alongside `withoutPayingManaCost` (a waived cost has nothing to increase). CONDITION (issue #7295, CR 611.2b): `condition: { kind: "control", filter }` makes the permission an ONGOING effect — "you may play them if you control a Wizard" (Flameshape). Stamped on the exiled card (`CardInstanceState.castableFromExileCondition`, one `CARD_FIELD_LIFECYCLE` row, cleared with the rest of the permission family) and re-read at EVERY cast / play attempt by `exileCastPermitted` (`gre/castCost.ts`), the server-side authority that wraps `exileCastPermission` and evaluates the condition for the caster through `alternativeCostConditionMet` (the same board predicate an alternative cost uses). So the permission is lost when the Wizard leaves and regained when one returns, with nothing cleared in between. Every server consumer asks `exileCastPermitted` — `getLegalActions` (cast and land legs), the payment path (`locateCastSource`), `playLand`, the Bot\'s `enumerateMoves` and choice candidates, and the exile projection, which withholds `legalActions` while the condition fails (what the client\'s Cast button gates on). Only the `control` shape validates. MANA SUBSTITUTION (issue #7228, CR 609.4b / 118.14): `manaSubstitution: "any-color" | "any-type"` is the SpellContext opt of the same name exposed to the DSL — the fixing rides THIS exiled card\'s cast permission and nothing else the caster does (Black Widow, Super Spy: "mana of any type can be spent to cast that spell"; Robber of the Rich is the any-color twin).',
    },
    {
        op: "grantCastFromGraveyard",
        status: "implemented",
        cr: "601.3 / 118.9",
        binding: "SpellContext.grantCastFromGraveyard",
        note: 'Grant cast permission for a graveyard card named by `card`, an EffectObjectSelector: either a bare picks ref (the card a preceding Op bound — typically the just-discarded card from a choice(kind: "choose-hand-card") + discard pair) or an announced target slot `{ target: n }` (CR 601.2c — issue #1650, Emry, Lurker of the Loch: "{T}: Choose target artifact card in your graveyard. You may cast that card this turn."; the slot must still hold a graveyard-card selection or the Op is skipped, CR 608.2b). Optionally ALSO waives its mana cost entirely (CR 601.3 / 118.9, issue #1344 — Malcolm, Alluring Scoundrel: "If there are four or more chorus counters on Malcolm, you may cast the discarded card without paying its mana cost"). A thin declarative Op skin over the SpellContext primitive `grantCastFromGraveyard`, one execution path (ADR 0045) — the graveyard-sourced twin of `grantCastFromExile` (issue #1156), generalizing the SAME per-card grant shape to a second zone rather than adding a card-shaped primitive (ADR 0045 primitive reuse). Always SAME-PLAYER (no `zoneOwnerId` — no cross-player graveyard-cast primitive exists in this engine, `castZoneOwner`\'s doc in `convex/gre/activation.ts`). Stamps `castableFromGraveyardBy` (+ `castFromGraveyardWithoutPayingManaCost` when `withoutPayingManaCost` is set) on the picked `CardInstanceState`, consulted by `castRawManaCost` (`convex/gre/castCost.ts`) and `getLegalActions`\'s graveyard-grant affordability branch (`gre/rules.ts`). `window` mirrors the exile primitive\'s own turn-scoping. DIVERGENCE (issue #1344, out of scope): Malcolm\'s Oracle ruling requires the free cast to happen as part of the triggered ability\'s own resolution, ignoring the card\'s timing restrictions ("you can\'t wait to cast the spell later in the turn"); this Op instead grants an ordinary "this-turn" impulse cast window, the SAME simplification every other impulse-cast card in this engine already uses (Expressive Iteration, Headliner Scarlett). Malcolm itself no longer relies on this Op — it uses `castDuringResolution` (CR 608.2f, issue #1477) for its real "cast as part of resolution" behaviour; this impulse-window Op remains for cards whose Oracle text genuinely grants a later-in-turn window. `exilesOnResolve` (issue #2380) is the second orthogonal rider: the granted cast EXILES the card as it leaves the stack instead of putting it into its owner\'s graveyard (Jace, Telepath Unbound\'s −3: "If that spell would be put into your graveyard, exile it instead."), stamping `CardInstanceState.castFromGraveyardExilesOnResolve`, read at cast-commit by `graveyardCastStackFlags` (`convex/gre/castCost.ts`) and applied through the SAME `exileOnResolve` stack-item flag Flashback\'s CR 702.34a exile already uses — one exile-as-it-leaves-the-stack path, not a parallel one. `includesLand` is the third orthogonal rider, for a grant whose Oracle text says PLAY rather than cast (Tablet of Discovery: "Mill a card. You may play that card this turn."): it stamps `CardInstanceState.castableFromGraveyardIncludesLand`, so a LAND under the grant (otherwise a no-op, CR 116.2a) becomes a legal land-play source from the graveyard for THAT card only (CR 305.1) — read by `hasGraveyardLandPlayGrant` / `graveyardLandPlayPermitted` (`gre/rules.ts`), which the `getLegalActions` land branch, `resolvePlayLandSourceZone` (the `playCard` mutation and both Bot executors) and the `projectPublicState` graveyard Play affordance all share; the play counts the land drop and timing like any land play, and consumes the grant (`consumeGraveyardPlayGrant`, `gre/playLand.ts`) without spending a player-wide graveyard play permission. The per-card twin of `grantGraveyardPlay`\'s player-wide `play-land` action, and the graveyard twin of `grantCastFromExile`\'s `includesLand`.',
    },
    {
        op: "grantFlashback",
        status: "implemented",
        cr: "702.34a / 514.2",
        binding: "SpellContext.grantFlashback",
        note: 'Grant the Flashback keyword until end of turn to an announced graveyard-card target (`card: { target: n }`, CR 115.1), with the flashback cost equal to the card\'s own mana cost — "target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost." (issue #4756 — Snapcaster Mage, Stingcaster Mage, Recoup). A thin declarative skin over the SpellContext primitive `grantFlashback`, one execution path (ADR 0045): it stamps the instance-level `CardInstanceState.grantedFlashback`, so the cast permission, the alternative cost and CR 702.34a\'s exile-whenever-it-would-leave-the-stack are the engine\'s EXISTING flashback path (`convex/gre/flashback.ts`), and the grant ends at cleanup with every "until end of turn" effect (CR 514.2). Skipped when the slot no longer holds a graveyard-card selection or the card left the graveyard (CR 608.2b). The mass form ("each instant and sorcery card in your graveyard gains flashback", Past in Flames) is the same Op on a `forEach { set: "graveyard" }` member, `card: { ref: "$each" }` (re-found in whichever graveyard holds it at the grant, CR 608.2b); hand-written only, the grammar does not read it. Not read: an explicit flashback cost ("gains flashback {2}{R}{G}") — a Grammar Gap.',
    },
    {
        op: "cascade",
        status: "implemented",
        cr: "702.85",
        mechanicId: "cascade",
        binding:
            "SpellContext.getManaValue / getLibraryCards / peekLibraryTop / notifyReveal / moveCardById / putCardsOnBottomInRandomOrder + runCastDuringResolution",
        note: 'Effect Script Op for the CR 702.85a CASCADE keyword (issue #3216): exile cards from the top of `player`\'s library until a nonland card whose mana value is less than the cascading spell\'s is exiled, offer that card as a FREE cast during this same resolution, then put every card exiled this way that was not cast on the BOTTOM of the library in a random order. Emitted ONLY by `expandCascade` (convex/cards/abilities/cascade.ts) from a card\'s bare `cascade` keyword string — a card never writes this Op by hand, exactly the `hideaway` arrangement, so the keyword\'s rules text lives in one place and the keyword can never be printed with nothing enforcing it (the deathtouch/hexproof shape Guard A catches). THREE CLAUSES, ONE OP, because they are one atomic sequence: the middle clause SUSPENDS on a live Cast/Decline and the third has to run after it holding the SAME exiled pile, which no binding can carry across (`revealUntilMatch` had no `bind` then, and `forEach` walks a set fixed up front rather than a library with a stop condition). The nearest neighbour, `castDuringResolution` with `fromTopOfLibrary`, exiles exactly ONE card and stops; widening it to a conditional walk plus a random-order tail would bolt a cascade-shaped mode onto an Op whose contract is "offer one named card" — the mode-flag shape ADR 0045 forbids. THRESHOLD (CR 202.3 / 702.85a): "this spell\'s mana value" is read LIVE off the cascading spell — the trigger sits ABOVE its own spell (CR 603.3b, `collectSelfCastTriggers`), so `getManaValue({ type: "spell", id: ctx.sourceInstanceId })` finds it on the stack with its `chosenX` folded in (CR 202.3b) — never the printed cost baked in at definition time, which would be wrong the day a cascade card with {X} is printed. (A cost printing {X} more than once still reads one X too few — `getManaValue` does not multiply by `ManaCost.xFactor`; pre-existing and not cascade-specific, drafted in `docs/findings/3216-manavalue-ignores-xfactor.md`.) "Less than N" is `manaValueAtMost: N - 1` (mana values are integers) on `matchesCardFilter`, the same filter authority every other hidden-zone selector uses; lands never stop the walk (`excludeType: "Land"`) and go to the bottom with the rest. THE SECOND COMPARISON ("if the resulting spell\'s mana value is less than this spell\'s mana value") is provably vacuous here rather than skipped: the offer is a FREE cast, so X in the waived cost is 0 (CR 107.3b), and a card in exile is read with X = 0 too (CR 202.3b), making the resulting spell\'s mana value EQUAL to the one the walk compared; choosing a mode does not change a mana cost either. The shapes that DO diverge are the faces (a split half, an Adventure, a modal back face): `runCastDuringResolution` hands the threshold to `getCastFaceOptions`, which withholds a face whose own mana value is not below it. VISIBILITY (CR 406.3): the exiled cards are FACE UP and public, and that is achieved by asking for nothing — exile is an open zone, `moveCardById` strips any private `knownTo` grant on the way in (`PUBLIC_ZONES`) and `projectExileCard` shows a `knownTo`-less exiled card to every viewer; `exileFaceDown` (the face-down-exile primitive, whose only callers are the cards whose ORACLE TEXT says "face down" — issue #3001) is the call that would be WRONG here. `notifyReveal` is the separate transient dialog, the `revealUntilMatch` / `explore` one. The cast reuses `runCastDuringResolution` VERBATIM (ADR 0045, one execution path) with the hit handed over as an ordinary picks binding, `source: "exile"`, `free: true` — the Cast/Decline offer, the mode / X / additional-cost / target picks and the CR 601.3a cast gate are all the shipped ones, so a declined or forbidden cast simply leaves the card in exile for the tail. THE TAIL is the new `SpellContext.putCardsOnBottomInRandomOrder`, the set-scoped sibling of `putGraveyardOnBottomOfLibrary`: `seededShuffle` off `rngSeed`/`rngCounter` (never `Math.random` — determinism, ADR 0026-adjacent replay contract), then one `moveCardById` per card in the shuffled order, which appends to the library (index end = bottom). "That weren\'t cast" is the ZONE check rather than a second bookkeeping list — the card that WAS cast is on the stack and is silently skipped (CR 608.2b). Knowledge is cleared on the moved cards even though they were public a moment earlier: both players saw WHICH cards went back, neither knows WHERE. CR 702.85c (multiple instances trigger separately) is the expansion\'s job, not this Op\'s — `expandCascade` injects one trigger per declared instance with distinct ids. CR 702.85b ("as you cascade" riders) is out of scope: no card in the pool prints one. Every miss is a CR 608.2b/101.3 no-op that never suspends: a gone player, an empty library, and a walk that reaches the bottom with no qualifying card (whole library exiled, nothing cast, everything back on the bottom in a random order — CR 609.3, as far as possible).',
    },
    {
        op: "castDuringResolution",
        status: "implemented",
        cr: "608.2g / 601 / 116.2a / 305",
        binding:
            "SpellContext.castChosenSpell + SpellContext.playLandForPlayer",
        note: 'PLAY a card as PART OF a resolving ability (a "you may cast/play <card>" with no stated duration, which per CR 608.2g exists ONLY during that ability\'s resolution — Malcolm, Alluring Scoundrel: "you may cast the discarded card without paying its mana cost"; Shelldock Isle / the Hideaway cycle: "You may play the exiled card without paying its mana cost" — played then and there, never saved for later). Offers the controller an optional Cast/Decline (or Play/Decline) `option-pick` and, on accept, casts the card INLINE via the resolve-time mini-cast `SpellContext.castChosenSpell` (ADR 0037, self-cast: actingPlayer == controller), splicing the spell onto the stack just below the resolving ability so it becomes the new top and resolves next. Collects the cast card\'s own targets/modes/X through the existing resolve-time suspend/resume seam (the same `requestChoice`/`requestOptionChoice` Word of Command uses). Crucially distinct from `grantCastFromGraveyard`/`grantCastFromExile` (which stamp a LATER-in-turn impulse window): NO priority is granted between the offer and the inline cast, the card CANNOT be saved for later, and its own timing / card-type restrictions are ignored — CR 117.1a / 302.1 / 307.1 grant their timing permissions to "a player WHO HAS PRIORITY" and this happens outside priority, so the effect itself is the permission and a creature or sorcery is effectively castable at instant speed, including on the OPPONENT\'s turn (Shelldock Isle flashing in a Wrath of God, issue #1961). CARD SELECTOR: `card` is either a bare picks ref (a card an earlier Op in the same script bound — Malcolm), or `{ exiledWithSource: true }` (CR 607 LINKED abilities, issue #1961 — the card the ability\'s OWN source permanent exiled and stamped via `linkExileToSource`, read back through `getCardsExiledWith`; the only way a second ability can name what a first ability exiled, since a `bind` cannot span two separate resolutions — requires `source: "exile"`), or omitted with `fromTopOfLibrary: true` (Chandra, Torch of Defiance\'s +1). `source` is the play-from zone ("graveyard" — Malcolm; or "exile"); `free` (optional) waives the mana cost. LAND BRANCH (`includesLand`, issue #1961): set it ONLY when the Oracle text says "play" rather than "cast" — playing a land is a SPECIAL ACTION, not casting (CR 116.2a), and CR 305.9 means a land+other-type card can only ever be played as a land. Without the flag a land silently passes (the official Malcolm land ruling, preserved for every "cast" grant). With it, the land branch is genuinely NARROWER than the cast branch rather than instant-speed, gated by `SpellContext.getChosenLandPlayable`: the land CONSUMES the land drop (CR 305.2a — "lands played during the resolution of spells and abilities" count), is NOT playable on the opponent\'s turn (CR 305.3 — "ignore any part of an effect" that says otherwise), is NOT playable with the drop already spent (CR 305.2b), and is blocked by a CR 614 land-play lock (Worms of the Earth); on accept it enters through the canonical `applyPlayLand*` transition (`gre/playLand.ts`) so a resolve-time exile play and a normal hand drop cannot drift. Silent pass (CR 608.2b — no prompt, resolution completes cleanly) when the caster can\'t be resolved, the selector resolved to nothing (binding never captured / the CR 607 source linked nothing), the card is no longer in `source`, or the land legality above fails. The Cast/Play prompt deliberately does NOT name the card: a hideaway card is FACE DOWN (CR 406.3, visible only to its controller) while `pendingChoices` crosses the wire unredacted to both viewers (and the non-chooser\'s client renders `prompt` verbatim), so naming it would leak the hidden identity. The offer DOES carry a `subjectCardId` pin, so the dialog can show the card above the question (issue #3413) — safe only because it is DERIVED, never authored: `SpellContext.getPublicCardIdentity` returns a definition id ONLY for a card whose identity is already public (an open zone, no per-viewer `knownTo` grant, the SAME predicate `projectExileCard` gates the wire on), so a face-down hideaway card pins nothing while a public graveyard/exile card pins its id. A call site that passed the id in by hand would be the leak; nothing does. For the same reason, an `includesLand` grant sends ONE identical prompt string and option list on BOTH branches ("Play / Decline" — CR 116.1\'s "play" covers casting a spell as well as playing a land): differing wording per branch would itself disclose whether the face-down card is a land. ANY NUMBER (`anyNumber: true`, issue #2608 — Etali, Primal Conqueror: "You may cast any number of spells from among the nonland cards exiled this way without paying their mana costs"): `card` names a SET (a bare picks ref), and instead of one Cast/Decline the caster gets a repeated `option-pick` — the still-castable cards plus "Stop casting" — casting zero, some or all in the order they choose. Each pick runs the SAME per-card mode / X / additional-cost / target / commit tail (`castPickedCard`, one execution path shared with the single-card shape and cascade), under per-step choice ids; a card that tail refuses is not cast and the loop goes on; whatever is not cast stays put (the CR 608.2g permission dies with the resolution). Each cast spell becomes the topmost object, so the LAST one cast resolves first; a card in another player\'s exile is cast and controlled by the caster (CR 601.2a / 112.2). Not valid with `fromTopOfLibrary`, `exiledWithSource`, `includesLand`, `resultBind`. FACES (CR 709.3 / 712.8b / 716.3): the permission names the card and no characteristic of it, so it reaches a split half, an Adventure and a modal back face (CR 712.8c); `getCastFaceOptions` lists those the caster can legally cast, each judged against its own subject, and the chosen `alternativeCostId` reaches `castChosenSpell`, which prices, targets and stamps that subject. A split card has no printed row. A PUBLIC card carries the rows in the offer itself; a HIDDEN card keeps the byte-identical Cast / Decline and asks through `requestCastFace` once accepted, as the `anyNumber` loop and Word of Command do. An `alternativeCost` (the miracle cost) is an ability of the printed card and offers no face. COPY OF THIS CARD (`asCopy`, CR 707.12): `card` may also be `{ thisCard: true }` with `source: "exile"` when the ability sits on the exiled card itself (issue #14022, Q, Stacking the Deck: "Create a copy of this card. You may cast the copy") - the copy is created in exile on the accepted offer and the card stays. ANY NUMBER OF COPIES UNDER A TOTAL (CR 707.12a / 202.3): `asCopy` now rides `anyNumber` too — each pick makes its copy in exile at that moment and casts it, the picked card staying put, so the caster decides for each copy whether to cast it — and `totalManaValueAtMost: N` caps the loop: a card is offered only while some face of it fits under what is left of N (the loop reads each cast face\'s mana value, X as 0 for a free cast), and a spell that was not actually cast spends nothing.',
    },
    {
        op: "destroy",
        status: "implemented",
        removesTarget: { field: "target", from: ["battlefield"] },
        cr: "701.8",
        binding: "SpellContext.destroy",
        mechanicId: "destroy",
        note: 'Effect Script Op for the CR 701 keyword action "Destroy" — routes through the regen/indestructible replacement layer like the "destroy-target" shorthand.',
    },
    {
        op: "exile",
        status: "implemented",
        removesTarget: { field: "target", from: ["battlefield"] },
        cr: "701.13",
        binding: "SpellContext.exile",
        mechanicId: "exile",
        note: 'Effect Script Op for the CR 701 keyword action "Exile" — moves the target to its owner\'s exile zone (CR 406). Supports `bind` to snapshot the permanent\'s power/toughness/controller before it leaves (Swords to Plowshares reads the exiled creature\'s power, CR 608.2h). The bind SURVIVES into exile (issue #1401, the "blink" primitive): `resolveObjectRef` learns an exile-zone fallback, so a LATER `moveZone { target: { ref: "$c" }, to: "battlefield" }` in the same script can still resolve the ref and return the just-exiled card in one resolution — see `moveZone`\'s own note.',
    },
    {
        op: "exileSelf",
        status: "implemented",
        cr: "608.2",
        binding: "SpellContext.exileSelf",
        note: 'The resolving spell exiles ITSELF instead of going to its owner\'s graveyard (CR 608.2n default, issue #1097: "Exile Restock" / "Exile Recall"). A thin declarative skin over the pre-existing SpellContext primitive `exileSelf` (previously reachable only from a `resolve()` closure — Recall, `leg/blue.ts`), one execution path (ADR 0045): the primitive flags the CURRENTLY-RESOLVING stack item (`exileOnResolve`), which `finalizeSpellResolution` (convex/gre/state.ts) checks BEFORE the normal graveyard placement. Mirrors `shuffleSelfIntoLibrary` (issue #898) exactly, but redirects to exile instead of a shuffled library — the two are the library/exile siblings of the same self-redirect design. It always applies to the currently-resolving spell card; no-op for an ability (no card to move) or a spell copy (CR 707.10 — a copy ceases to exist, it is never exiled). `withCounters` (CR 122.1, issue #2226) is the counter load the card is exiled WITH ("Exile All Hallow\'s Eve with two scream counters on it"): stamped on the stack item as `exileOnResolveCounters` (persisted for a mid-resolution save) and put on the NEW exile-zone object by `finalizeSpellResolution` after the stack snapshot is wiped, so CR 122.2 never strips it.',
    },
    {
        op: "exileWithAttachments",
        status: "implemented",
        removesTarget: { field: "target", from: ["battlefield"] },
        cr: "701.13",
        binding: "SpellContext.exileWithAttachments",
        mechanicId: "exile",
        note: "Effect Script Op for the O-Ring / Banishing Light / Oblivion Ring / Tawnos's Coffin exile-and-return family (CR 603.7a / 701.13 / ADR 0028). Exiles the announced target permanent keyed to the resolving `$source`, arming an exile-and-return bundle that a later `returnExiledForSource` Op (on the source's leaves/untaps trigger) restores — the host re-enters under its owner's control carrying its noted counters (CR 122). A thin declarative skin over `SpellContext.exileWithAttachments` (ADR 0045, one execution path); the bundle's `sourceId` is ALWAYS `ctx.sourceInstanceId`, never author-supplied — the return must key to the resolving source, so it is not a field. `includeAttachments` (default FALSE, host-only — the O-Ring default where the host's Auras die to the orphan-aura SBA CR 704.5n and its Equipment detaches) bundles the Auras/Equipment to travel WITH the host into exile and return re-attached (CR 701.13 — Tawnos's Coffin / Safe Haven, `true`); `returnTapped` returns the host tapped (Icy Prison); `noteCounters` (issue #3590) returns it WITH the counters it had when exiled (Tawnos's Coffin's “note the number and kind of counters”) — absent, the returning host is a new object with none (CR 122.2). The PAIRED return half is a SEPARATE Op (`returnExiledForSource`) on the source's own leave/untap trigger — the two are always shipped together. `linkToSource` (CR 607.2a) also stamps the exiled host as exiled with the source, for a linked reader of the pile (Assimilation Aegis's copy of \"a creature card exiled with this Equipment\"); set by the compiler's card pass only when such a reader exists. `untilLeaves` (default TRUE) is the CR 610.3b guard of an \"until this leaves the battlefield\" exile: a source already gone exiles nothing. `false` is the printed CR 607.2a pair (Journey to Nowhere's \"exile target creature\" + \"return the exiled card\") and a delayed-trigger return (CR 603.7a, Tawnos's Coffin), which have no duration: a source already gone still exiles the card, and arms no return (CR 400.7).",
    },
    {
        op: "returnExiledForSource",
        status: "implemented",
        cr: "603.7a",
        binding: "SpellContext.returnExiledForSource",
        note: "Effect Script Op for the RETURN half of the exile-and-return family (CR 603.7a / ADR 0028) — the paired counterpart of `exileWithAttachments`. Returns every exile-and-return bundle keyed to the resolving `$source`: the host re-enters under its owner's control (tapped if the bundle noted so, carrying its noted counters, CR 122) and any bundled Auras re-enter attached (CR 303.4). A thin declarative skin over `SpellContext.returnExiledForSource(ctx.sourceInstanceId)` (ADR 0045, one execution path); carries no parameters — the source is always the resolving ability's own source. Lives on the source's \"leaves the battlefield / becomes untapped\" trigger (Banishing Light's leftTrigger, Tawnos's Coffin's untap trigger); a stale fire with nothing held is a harmless no-op (the primitive early-returns), so the `holdsExileBundle` gate is a convenience, not a correctness requirement. No `mechanicId` — the return is a delayed-trigger action (CR 603.7a), not a CR 701 keyword action.",
    },
    {
        op: "captureBinding",
        status: "implemented",
        cr: "608.2h",
        binding: "SpellContext.captureBinding",
        note: "Effect Script Op for the WRITE half of the cross-ability last-known-information channel (CR 608.2h / 400.7, issue #2384). Persists an in-script snapshot binding — the `bindSnapshot` row an earlier `exile`/`destroy`/`moveZone` bind captured — onto the RESOLVING SOURCE permanent's own instance state, so a LATER, SEPARATE ability of that same source can read it back with `recallCapturedBinding`. An ordinary binding lives for exactly one resolution (a `collectedChoices` entry on the stack item); Skyclave Apparition needs one to outlive it, because its enters-the-battlefield exile and its own leaves-the-battlefield trigger can be arbitrarily many turns apart and CR 400.7 has by then made the exiled card a different object. Keyed ALWAYS by `ctx.sourceInstanceId`, never author-supplied — the same `$source`-keyed pairing `exileWithAttachments` / `returnExiledForSource` uses (ADR 0028). The stored unit is a binding ROW, not a scalar, so the recalled binding is indistinguishable from a fresh one to every existing reader (`.manaValue`, `.owner`, `.power`, …) and the channel needs no new ref grammar. Dropped when the source RE-ENTERS the battlefield (CR 400.7 — `markEnteredThisTurn`); no `mechanicId` — this is a resolution-time information channel, not a CR 701 keyword action.",
    },
    {
        op: "recallCapturedBinding",
        status: "implemented",
        cr: "608.2h",
        binding: "SpellContext.recallCapturedBinding",
        note: 'Effect Script Op for the READ half of the cross-ability last-known-information channel (CR 608.2h, issue #2384) — the paired counterpart of `captureBinding`, mirroring `returnExiledForSource`\'s relationship to `exileWithAttachments` (ADR 0028). Restores the row this source captured under `bind` into the CURRENT resolution, DECLARING `bind` as an ordinary snapshot binding the rest of the script reads through the normal ref path. Carries no source field — always `ctx.sourceInstanceId` — and reads the memory from whatever zone the source now occupies, because a leaves-the-battlefield trigger resolves with its source already in a graveyard / exile / hand / library. Nothing captured under that name is a no-op: the binding is simply never declared, so every downstream reader skips (CR 608.2b) — exactly the "the enters-the-battlefield trigger found no legal target, so the leave-trigger makes no token" case. No `mechanicId`.',
    },
    {
        op: "attach",
        status: "implemented",
        cr: "701.3a",
        binding: "SpellContext.attachTo",
        mechanicId: "attach",
        note: 'Effect Script Op for the CR 701.3 keyword action "Attach" (the attach half) — moves $source onto the announced target permanent without leaving the battlefield (ADR 0065\'s unified attachment model, issue #1311). Reconfigure\'s first activated ability (CR 702.151a). Generalizes the Aura-only `reattachAura` primitive so a plain-Equip ability reuses the SAME Op (Lion Sash\'s Equip {2}), including a TARGET that is a `createToken` `bind` snapshot rather than an announced slot — Cori-Steel Cutter\'s (issue #1202) "create a token... you may attach this Equipment to it", the object-selector position accepting either transparently. Optional `attachment` (issue #3248) attaches a NAMED object instead of $source — Thieving Skydiver\'s "If that artifact is an Equipment, attach it to this creature" (`attachment: { target: 0 }`, `target: { ref: "$source" }`); that form re-checks CR 701.3b/301.5c legality at resolution (a non-Aura/Equipment/Fortification does nothing, an Equipment equips only a creature other than itself).',
    },
    {
        op: "unattach",
        status: "implemented",
        cr: "701.3d",
        binding: "SpellContext.detachFrom",
        mechanicId: "attach",
        note: "Effect Script Op for the CR 701.3d keyword action \"Attach\" (the unattach half) — moves $source off whatever it's attached to, remaining on the battlefield (ADR 0065, issue #1311). Reconfigure's second activated ability (CR 702.151a). No target (the CR text names nothing to unattach TO).",
    },
    {
        op: "choice",
        status: "implemented",
        cr: "608.2",
        binding: "SpellContext.requestChoice",
        note: 'Mid-resolution player choice (CR 101.4 / 608.2, issue #805) mapped 1:1 onto the existing Pending Choice zone-pick kinds (EffectChoiceKind ⊂ ZonePickKind) — same enqueue, same generic prompt UI, same submitResolutionChoice mutation. The interpreter SUSPENDS the script at this Op (resolutionStep checkpoints the Op index) and resumes here when the picks are submitted; its required `bind` names the picks for later Ops. Optional `zoneOwnerId` (issue #920, #682) names the zone owner when it differs from the chooser (`player`) — a direct passthrough of the `zoneOwnerId` parameter `SpellContext.requestChoice` already accepted (Leshrac\'s Sigil, Demonic Hordes); unblocks the Thoughtseize/Duress/Inquisition-of-Kozilek "target player reveals their hand, you choose a card from it" template. Optional `id` (issue #1282) overrides `bind` as the wire-visible `PendingChoice.choiceId` — a migration-equivalence affordance letting a migrated card reproduce its `resolve()`-era literal choice id (Bazaar of Baghdad\'s "bazaar-discard"); `bind` still names the picks binding regardless. Optional `candidates` (Barrin\'s Spite) narrows the pick to specific ALREADY-KNOWN objects — an `EffectObjectSelector[]`, in practice the announced targets — instead of a whole zone; `zone: "battlefield"`, or (issue #3205) `zone: "library"` with `kind: "choose-library-card"` — the ONE hidden-zone exception, a set the script itself REVEALED (CR 701.20a: it "remains revealed for as long as necessary to complete the parts of the effect that card is relevant to"), which the validator admits only when a preceding `reveal { cards: { ref } }` in the SAME op list named that binding AND named the pick\'s own zone owner; issue #2600 adds the second, simpler exception: `zone: "graveyard"`/`"exile"` — PUBLIC zones (CR 400.2), so nothing has to be revealed and the candidates are bare PICKS refs an EARLIER Op in the same list declared (a `mill { bindAll }`, a `choice`\'s own bind), which is what makes "mill three cards. You may put a land card from among THEM into your hand" scope to the cards this script just moved rather than to a land milled five turns ago; a bound id that has since left the zone drops out and the count clamps (CR 608.2b), and an uncaptured binding yields an EMPTY set, never the whole zone. `hand` stays refused, because nothing hidden or unordered can otherwise be named ahead of the pick. It is what makes "choose one of THEM" a CLICK ON A CARD instead of a list of prose modes that name neither creature; the battlefield shape\'s own drop rule is the twin of the bound-set one just described — a selector that no longer resolves to a battlefield permanent drops out and the count clamps to the remainder (CR 608.2b) — and in every shape a `filter` narrows the resolved set further. Optional `bindOther` (requires `candidates`) snapshots the ONE candidate NOT picked — the complement no announced slot can name, since which slot it is depends on the choice (Barrin\'s Spite\'s "return THE OTHER to its owner\'s hand"). A normal object snapshot, so every object-acting Op reads it; left UNCAPTURED (and therefore skipped, CR 608.2b) unless exactly one candidate remains unpicked. Optional `superlative` (issue #4247, "sacrifices a creature with the greatest power among creatures they control") narrows a `zone: "battlefield"` pick to the permanents TIED for the greatest (or least) `stat` (`power` | `mana-value`) among the permanents `filter` matches on the zone owner\'s own battlefield: a selection restriction on the candidate list, not a per-candidate predicate, decided ONCE when the choice is raised (CR 608.2h) over the layer-computed stat and carried as the pick\'s `candidateIds`; an empty pool leaves none, a tie leaves every tied permanent. Fail-closed: an unknown stat/extreme is a validation error, it never composes with `candidates`/`allControllers`, and `power` requires `filter: { type: "Creature" }` (CR 208.3). CATEGORISED LIBRARY SELECTION (issue #3808) — `categories`, a `{ label, filter }` list on this Op, valid ONLY with `zone: "library"` and `kind: "search-library"` (CR 701.23a, the chooser looks at every card) or `kind: "choose-library-card"` (CR 701.20a, the set was revealed first). It is `revealAndCategorize`\'s bipartite legality (`gre/categorizedPick.ts`, the INJECTIVE rule — the picks LEAVE the library, so one card can never answer two descriptions the way `chooseCategorized`\'s COVER rule lets a dual land answer two land types it merely keeps sitting under) applied to the one domain neither categorised Op can reach: a whole hidden library, with `choice`\'s own `zoneOwnerId` chooser split, `candidateIds` allow-list and CR 701.23a search entitlement already in place. A FIELD rather than a fourth categorised Op (ADR 0045 "generalize, don\'t add"): everything categorisation adds here is the legality rule. The categories are resolved over the pool `choiceCandidates` produced, so `filter` and `candidates` compose unchanged; `count` then clamps against the MAXIMUM MATCHING rather than the raw candidate count (CR 608.2b — three Forests offer Gaea\'s Balance one card, not three), and `candidateIds` narrows to the union of the categories, so an uncategorised card is looked at but never pickable. Shipped by Gaea\'s Balance (apc/green.ts — `search-library`, CR 701.23b makes every category a "you may", `count: { min: 0, max: 5 }`) and Guided Passage (apc/multicolor.ts — `choose-library-card`, mandatory, an OPPONENT choosing out of the library a preceding `reveal { zone: "library" }` made public). Refused with `superlative` / `allControllers` (battlefield-pool constructs) and on every other zone: a hand/battlefield categorisation is `chooseCategorized`, which owns the cover rule those domains need. PAIRWISE-DISTINCT SEARCH (issue #6475) — `distinctBy: "name" | "power"`, valid ONLY with `zone: "library"` and `kind: "search-library"`: the description is on the SET of found cards ("up to four cards with different names", Gifts Ungiven; "creature cards with different powers"), so no two picks may share the characteristic. The legality is the leaf `gre/distinctPick.ts` (ids and per-card keys in, booleans out), the SINGLE authority for the Op\'s `count` ceiling (the number of distinct keys among the cards `filter` matches — `count` is a ceiling, the searcher may find fewer), the submit validator, the client\'s per-click gate and the Bot\'s candidate generator; the resolved card id → key table rides the PendingChoice as `distinctKeys`. A card with no power (a noncreature) has no key under `"power"` and is never pickable. Composes with `filter` and `candidates`; refused with `categories`, `superlative` and `allControllers`. TOTAL MANA VALUE CAP (CR 202.3) — `maxTotalManaValue: N`, valid ONLY with `zone: "graveyard"`: "return up to two creature cards with total mana value 4 or less from your graveyard to the battlefield" (Lively Dirge). The description is on the SET: a card whose own mana value exceeds N is never pickable, and `count` clamps to how many of the cheapest candidates fit (CR 609.3). The legality is the leaf `gre/totalManaValuePick.ts`, the one authority for the Op\'s ceiling, the submit validator, the client\'s per-click gate and the Bot\'s greedy pick; the cap rides the PendingChoice as a bare number, the graveyard being public (CR 400.2).',
    },
    {
        op: "discard",
        status: "implemented",
        cr: "701.9",
        binding: "SpellContext.discardCard",
        mechanicId: "discard",
        note: 'Effect Script Op for the CR 701 keyword action "Discard" — discards the cards a `choice` Op picked (a bare picks ref, e.g. { ref: "$picked" }). Routes through discardCard so the Library of Leng replacement and CARD_DISCARDED triggers apply (issue #805).',
    },
    {
        op: "counter",
        status: "implemented",
        removesTarget: { field: "target", from: ["stack"] },
        cr: "701.5a",
        binding: "SpellContext.counter",
        mechanicId: "counter",
        note: 'Effect Script Op for the CR 701 keyword action "Counter" — removes the target spell from the stack into its owner\'s graveyard by default. The consequence half of the counter/punisher pattern ("Counter target spell unless its controller pays {N}", issue #806). An optional `destination` (issue #683) redirects a COUNTERED SPELL to exile / the top of its owner\'s library / its owner\'s hand instead — "if that spell is countered this way, exile it / put it on top of its owner\'s library / put it into its owner\'s hand instead" (No More Lies, Memory Lapse, Remand).',
    },
    {
        op: "airbend",
        status: "implemented",
        removesTarget: { field: "target", from: ["battlefield", "stack"] },
        cr: "701.65",
        binding: "SpellContext.exile / moveSpellFromStack + grantCastFromExile",
        mechanicId: "airbend",
        note: 'Effect Script Op for the CR 701 keyword action "Airbend" (issue #3551). Exiles one object, a permanent through `exile` or a spell through the non-counter `moveSpellFromStack` leg (`destination: "exile"`), then grants each card that landed in exile a `while-exiled` cast permission for its OWNER, priced by `castFromExileAlternativeCost`. A token or a copy of a spell ceases to exist and takes no grant (CR 111.7, CR 707.10a); a melded permanent is two cards, each granted (CR 713.8e).',
    },
    {
        op: "moveSpellFromStack",
        status: "implemented",
        removesTarget: { field: "target", from: ["stack"] },
        cr: "400.7",
        binding: "SpellContext.moveSpellFromStack",
        note: 'Effect Script Op for the non-counter stack departure (issue #1205 Subtlety, issue #2605 Reprieve) — moves the target SPELL off the stack into a zone of its OWNER\'s ("return target spell to its owner\'s hand", "put target spell on the top or bottom of its owner\'s library") without countering it. Deliberately NOT a `counter` destination: a counter is shut out by "can\'t be countered" (CR 113.6g) and this is not, and nothing watching for a countered spell sees it. `destination` is REQUIRED ("hand" / "library-top" / "library-bottom") — there is no zone a non-counter move silently belongs in, unlike CR 701.6a\'s graveyard default for a counter. An ability on the stack has no card and simply vanishes (CR 113.7a); a COPY of a spell ceases to exist rather than reaching a zone (CR 707.10a). An owner-picks-the-end clause (Subtlety) composes it: an `optionChoice` raised to the spell\'s player, one literal `destination` per mode. The target is an announced slot or the `$each` spell snapshot of a `forEach { set: "targets", zone: "stack" }` — the open-ended "Exile any number of target spells" (issue #14431), which has no fixed slot.',
    },
    {
        op: "copyResolvingSpell",
        status: "implemented",
        cr: "707.10",
        binding: "SpellContext.copyResolvingSpell + requestCopyRetarget",
        note: 'Effect Script Op for "[player] may copy this spell and may choose new targets for the copy" (CR 707.10 + CR 707.10c, issue #5604). Routes through the two SpellContext primitives the hand-written chain cards already called: `copyResolvingSpell({ controllerId })` clones the RESOLVING spell onto the stack under `player`\'s control, then `requestCopyRetarget` offers that player new targets for the copy. The "may" is not in the Op: the grammar gates it with a cost-free `mayPay` + `if`, and the preceding optional cost (sacrifice a land, pay {R}{R}) is the same `mayPay` + `if`. The copy re-runs the same script, so the chain can recur. Skipped when `player` does not resolve (CR 608.2b). From a spell\'s own cast trigger (CR 113.6k) "this spell" is the trigger\'s source, even one countered in response (CR 113.7a, 608.2h: the cast-time snapshot), and a copy of a permanent spell becomes a token as it resolves (CR 707.10f, 608.3f). Used by Chain of Vapor, Sage of the Skies.',
    },
    {
        op: "copySpell",
        status: "implemented",
        cr: "707.10",
        binding: "SpellContext.copyStackItem + requestCopyRetarget",
        note: 'Effect Script Op for "copy target instant or sorcery spell [you control]. You may choose new targets for the copy" (CR 707.10 + CR 707.10c, issue #8580). `target: { ref: "$event.spell" }` is the other referent, inside a `this-turn-next-instant-sorcery-cast` delayed body ("copy that spell", CR 603.7b), copied from the cast-time snapshot once the spell has left the stack (CR 608.2h). Copies a DIFFERENT spell, announced as a target, onto the stack above the resolving object, under the resolving controller\'s control (CR 707.10), through the same `copyStackItem` primitive Fork calls; `newTargets: true` then offers that player new targets for the copy through `requestCopyRetarget` (CR 707.10c), and without it the copy keeps the original\'s targets. The copy emits `SPELL_COPIED` from the one clone choke point. Skipped when the target already left the stack (CR 608.2b). The same Op copies a triggered ability ("copy target triggered ability you control", Strionic Resonator): the slot\'s `spellStackKind: "triggered-ability"` admits it, and `copyStackItem` clones it as an ability (CR 707.10 — a copy of an ability is itself an ability, with the original\'s source and targets, so it resolves even once that source has left, CR 113.7a) and emits no `SPELL_COPIED`. The sibling of `copyResolvingSpell` ("copy this spell"); it names no other copier and overrides no colour.',
    },
    {
        op: "retarget",
        status: "implemented",
        cr: "115.7a",
        binding: "SpellContext.requestRetarget",
        note: 'Effect Script Op for "change the target of target spell" (CR 115.7a). Routes through `SpellContext.requestRetarget` with NO requirement: the effect\'s controller is raised a `retarget` target selection over the target spell\'s OWN announced requirement (modal-aware), so only a target legal for that spell is offered, and the pick is written onto the ORIGINAL stack item in place. A spell with no other legal target keeps its original (CR 115.7a) and nothing is raised. Skipped when the target already left the stack (CR 608.2b). Underneath, `requestRetarget` changes the targets of any spell or ability with targets, every one or none (CR 115.7a, `PendingTarget.changeEveryTarget`). The printed "with a single target" restriction is also the announced slot\'s `spellSingleTarget` filter (CR 115.7). `chooseNew` is the "you may choose new targets" instruction (CR 115.7d), through `SpellContext.requestChooseNewTargets`: any targeted spell qualifies, several chosen mode instances offered instance by instance (ADR 0094), the number of targets and any division (CR 115.7f) stay what the cast fixed, each current target may stay even if illegal by now beside a changed one, and declining leaves them all unchanged. No kind-narrowed new target ("must be a player" stays `resolve()`). Used by Deflection-class spells and the gain-control-of-a-spell line.',
    },
    {
        op: "gainControlOfSpell",
        status: "implemented",
        cr: "112.2",
        binding: "SpellContext.gainControlOfSpell",
        note: 'Effect Script Op for "gain control of target spell" (CR 112.2). The named player becomes the controller of the announced spell where it sits on the stack: it resolves as theirs, its "you" reads them, and a permanent spell enters under their control (CR 110.2b). The owner does not change, so a spell that leaves the stack still goes to its owner\'s zone. A rebound spell does not rebound for a new controller, because it was not cast from their hand (CR 702.88a). A sibling of `gainControl`, which is a layer 2 effect on a permanent (CR 613.1b). Choosing new targets is a separate `retarget` with `chooseNew`.',
    },
    {
        op: "mayPay",
        status: "implemented",
        cr: "117.3a",
        binding: "SpellContext.requestMayPay",
        note: 'Optional "you may pay {cost}" decision (CR 117.3a / 118.4, issue #806) mapped 1:1 onto the existing `may-pay` Pending Choice pipeline — same enqueue, same generic Pay/Skip prompt UI, same submitMayPay mutation. The interpreter SUSPENDS the script at this Op and resumes here when the player answers; its required `bind` names a BOOLEAN binding (true = paid) read by a later `if` predicate. The counter/punisher primitive: "… unless its controller pays {2}". CR 122.1 (issue #1194) — `cost.energy` is a FIXED-count `MayPayCost` leg ("you may pay {E}{E}{E}", Guide of Souls), the declarative counterpart of the already-shipped `addPlayerCounter` Op\'s generation half: `canPayMayPayCost` gates on `player.energyCounters >= cost.energy`, `payMayPayCost` spends via the existing all-or-nothing `SpellContext.payEnergy` primitive (#697). No new Op — `energy` composes into the SAME cost union `mana`/`life`/`sacrifice`/`discard` already ride. Issue #1958 — the DYNAMIC mana shape (`DynamicMayPayManaCost`, issue #1150) is generalized on both axes it already had implicitly: the base may be a LITERAL `mana` cost as well as a referenced object\'s printed one (`manaCostOf`), and `reducedBy` is now a full `EffectValue` rather than a fixed integer. That covers "pay {10}. This cost is reduced by {2} for each basic land type among lands you control" (Draco) as `{ mana: { X: 10 }, reducedBy: { domain: { of: "controller", times: 2 } } }` — reusing the existing `{ domain }` value member rather than a bespoke reader, and floored at {0} by the same `reduceGenericMana` clamp (CR 118.9). Resolved by the interpreter at Op execution time, so the price is read off the board as the trigger resolves.',
    },
    {
        op: "payVariableMana",
        status: "implemented",
        cr: "107.3f",
        binding: "SpellContext.requestNumberChoice",
        note: 'Variable-amount mana payment whose amount the player NOMINATES as the ability resolves and a later Op READS (issue #1701). CR 107.3f — "if the value of X isn\'t defined, the controller of the spell or ability chooses the value of X at the appropriate time (either as it\'s put on the stack or AS IT RESOLVES)": this Op is the as-it-resolves half, which the cast-time `{X}` machinery (`chosenX` / `getMaxAffordableX`, CR 107.3a) cannot reach because that path keys off a `cardInstanceId` on the CAST/ACTIVATE announcement and a resolving triggered ability never travels it. Two Oracle shapes collapse onto this ONE primitive because they are the same decision — nominate N >= 0, pay N, read N: "you may pay {X}. If you do, …" (Decree of Justice) and "may pay any amount of mana" (Errant Minion, Power Leak). Paying {X} with X = 0 and declining are game-observably identical, so amount 0 IS the decline and no separate accept/decline flag is owed — ONE prompt per decision (Arena parity, issue #2244); composing an `option-pick` over numbers with a `mayPay` was considered and rejected at filing, because the second prompt can decline after the amount is already nominated, which is not CR 107.3f\'s shape. Rides the `number-pick` Pending Choice family (shared with the bare nomination issue #1421 ships) through its own `submitNumberChoice` mutation; `numberChoiceRange` (gre/state.ts) is the ONE authority on the legal range, and for this Op the ceiling is the payer\'s LIVE spendable pool — recomputed at submit, not frozen at enqueue, because the chooser may keep activating mana abilities while the prompt is open (CR 605.3a). The payment itself is the existing may-pay mana path (`canPayMayPayCost` / `payMayPayCost` with a `{ mana: { generic: N } }` leg), so CR 106.6 restricted mana and mana substitutions behave exactly as they do for every other may-pay leg. Required `bind` names a NUMERIC binding — its own binding family, persisted TAGGED so a bare `ref` in a numeric position can never mis-read a boolean/name/snapshot payload as a number. Deliberately NOT built: a FIXED leg beside the variable one ({X}{R} — Flameblast Dragon) and an `EffectValue` cap on the nomination ("X can\'t be greater than the life you gained") — no shipped card needs either, so the axis of variation is not yet shown.',
    },
    {
        op: "chooseNumber",
        status: "implemented",
        cr: "107.1c",
        binding: "SpellContext.requestNumberChoice",
        note: 'Bare numeric nomination — "choose a number" (issue #1421, gap 6a of tracker #1120). CR 107.1c is the rule that authorises it: "If a rule or ability instructs a player to choose \'any number,\' that player may choose any positive number or zero". Two neighbouring rules constrain the answer and are enforced at the submit boundary rather than here: CR 107.1 ("the only numbers the Magic game uses are integers") and CR 107.1b ("you can\'t choose a negative number"). The chosen value costs nothing and is READ by a later Op through the required `bind` (`manaValueEquals: { ref: "$n" }` — Void\'s "Choose a number. Destroy all artifacts and creatures with mana value equal to that number."). Skins `SpellContext.requestNumberChoice` WITHOUT `payMana`, so unlike its paying sibling it opens no CR 608.2g mana window: there is no mana to make, and `isManaPaymentChoiceWindow` (gre/state.ts) says so explicitly. Shares ONE Pending Choice family with `payVariableMana` (CR 107.3f, issue #1701) — the same `number-pick` kind, the same `numberChoiceRange` authority, the same `submitNumberChoice` mutation, the same client affordance and the same bot candidate generator; the two stay DISTINCT Ops because nominating and nominating-then-paying are different decisions with different bot valuations, which is the coordination both issues recorded. `min` / `max` are optional `EffectValue`s resolved at Op execution time (CR 608.2), so a bound can be read off the board as the ability resolves; a bound resolving to `undefined` is dropped rather than read as 0, because a silent 0 ceiling pins the answer to the floor and looks like the card working. Both omitted is the OPEN nomination: the range runs from the floor to `MAX_CHOSEN_NUMBER` (gre/constants.ts), a DECLARED deviation from CR 107.1c applied inside `numberChoiceRange` alone — the nominated value is consumed downstream as an iteration count, so an unbounded answer is an unbounded loop inside a mutation, and 999 is game-irrelevant against a catalogue whose highest mana value is in the teens. The bot narrows that ceiling further for SEARCH only (`openNominationSearchCeiling`, the highest mana value anywhere on board or in any hand), which never narrows what a player may legally answer. Deliberately NOT built: a non-numeric nomination vocabulary (a colour, a card type — those are `chooseCategorized` / `nameCard`) and a "number you haven\'t chosen before" style restriction, which no shipped card asks for.',
    },
    {
        op: "bidLife",
        status: "implemented",
        cr: "119.3",
        binding:
            "SpellContext.requestNumberChoice (bidding) + SpellContext.loseLife",
        note: 'A LIFE BIDDING (issue #15477) — Mages\' Contest: "You and target spell\'s controller bid life. You start the bidding with a bid of 1. In turn order, each player may top the high bid. The bidding ends if the high bid stands. The high bidder loses life equal to the high bid. If you win the bidding, counter that spell." The Comprehensive Rules define no bidding: the card text is the procedure. The controller opens with the literal `openingBid`; the `rival` and the controller then alternate, each answering a `number-pick` flagged `bidding` whose floor is the high bid — the floor lets the bid stand and ends the bidding, a higher answer tops it. One choice id per round (`${bind}#<round>`) makes the replay walk answered rounds without asking. `numberChoiceRange` and `MAX_CHOSEN_NUMBER` bound every bid, so the bidding ends. A rival who is the controller or is gone cannot top the opening bid. The high bidder then loses life equal to the high bid (CR 119.3); `bind` is the boolean "you win the bidding" an `if` reads. Not built: "each player may bid life" with a chosen opening bid and a winner binding (Illicit Auction, Pain\'s Reward). Emitted by the life-bidding sentence run (convex/oracle/grammar/shared/lifeBidding.ts).',
    },
    {
        op: "if",
        status: "implemented",
        cr: "608.2c",
        binding: "interpreter branch selection (no primitive)",
        // Predicate forms: boolean-binding, numeric comparison, picksNonEmpty
        // (#1287), targetIsAnother (#1315), picksMatchFilter (#1343) and
        // boundMatchesFilter (Minsc & Boo). The last two are a deliberate
        // PAIR, not duplicates: `picksMatchFilter` resolves the picked cards
        // through a player's GRAVEYARD (right for connive — CR 701.9 puts
        // every discard there and it stays), or the zone `zone` names;
        // `boundMatchesFilter` reads a
        // `bind` snapshot's CR 608.2h last-known characteristics with no zone
        // lookup at all (right for a sacrifice — a sacrificed TOKEN ceases to
        // exist, CR 704.5d, so there is nothing in any zone to match).
        note: "The `if` structural construct (ADR 0045, issue #806) — NOT an Op verb but the third frozen construct, registered here so the Op-vocabulary coverage guard (registry ⇄ interpreter ⇄ validator ⇄ scenario-assertor, 1:1) counts it. Branches the script on a PREDEFINED predicate form (a boolean-binding test — e.g. a mayPay outcome — a numeric comparison, a `picksNonEmpty` test (issue #1287) reading whether a preceding `choice` Op's picks binding actually captured anything, e.g. Krovikan Sorcerer / Mesmeric Trance's \"draw only if a card was actually discarded\" gate, a `targetIsAnother` test (issue #1315): an object-identity comparison, true iff an announced target slot resolves to a permanent OTHER than the resolving ability's source, Backup's \"if that's ANOTHER creature, it gains …\" gate (CR 702.165a), or — issue #1343 — a `picksMatchFilter` test: true iff at least one picked card, resolved via a named player's graveyard (CR 701.9 — every discard lands there) or, with `zone`, their hand or library (a revealed card still held there), matches an `EffectCardFilter`, connive's \"if you discarded a nonland card\" gate (CR 701.50, Ledger Shredder)), never an arbitrary expression, so the validator and the bot can read the condition. then/else are Op lists; a suspending Op inside a branch suspends/resumes exactly as at the top level.",
    },
    {
        op: "sacrifice",
        status: "implemented",
        removesTarget: { field: "target", from: ["battlefield"] },
        cr: "701.21",
        binding: "SpellContext.sacrifice",
        mechanicId: "sacrifice",
        note: 'Effect Script Op for the CR 701 keyword action "Sacrifice" — sacrifices either the permanents a `choice` Op picked (a bare picks ref `permanents`, e.g. { ref: "$sac" }, the "each player sacrifices …" forEach pattern, Innocent Blood, issue #807) OR a single announced target / snapshot-bound permanent (`target`, e.g. { ref: "$guard" } — "sacrifice that/this creature", Kjeldoran Elite Guard / Phantasmal Mount, issue #731; resolved through the object-ref path with a CR 608.2b battlefield re-check). The `target` form also serves a `delayedTrigger` body\'s captured object (issue #1151): `runDelayedTriggerBody` re-binds a captured battlefield permanent id as a fresh snapshot at fire time, so `{ op: "sacrifice", target: { ref: "$captured" } }` sacrifices the EXACT captured creature — the shape Sneak Attack ("…Sacrifice the creature at the beginning of the next end step") and Goblin Kites need, closing the `sacrificeObject` backlog reservation (EFFECT_OP_BACKLOG never needed a separate Op name for it). Exactly one form per Op. Indestructible does not prevent sacrifice (CR 701.21a); dies-triggers fire as for imperative cards. `bind` (Minsc & Boo) snapshots the sacrificed permanent BEFORE it leaves the battlefield — the same snapshot family destroy/exile/moveZone bind, so a later Op reads CR 608.2h last-known information off it (`{ ref: "$sac.power" }` for "where X is that creature\'s power"); on the `permanents` picks form it binds the FIRST pick (the "sacrifice A creature" shape), mirroring lookDistribute\'s first-kept-card bind.',
    },
    {
        op: "forEach",
        status: "implemented",
        cr: "608.2i",
        binding: "interpreter set iteration (no primitive)",
        note: 'The `forEach` structural construct (ADR 0045, issue #807) — the FOURTH and final frozen construct, closing the grammar. NOT an Op verb; registered here so the Op-vocabulary coverage guard (registry ⇄ interpreter ⇄ validator ⇄ scenario-assertor, 1:1) counts it. Iterates the body over a declaratively-selected set (players in APNAP order CR 101.4, or battlefield permanents by controller/filter), determined ONCE at construct entry (CR 608.2h) and frozen. `$each` is bound per iteration; a `choice` Op inside the body suspends/resumes per iteration through the same Pending Choice pipeline as a top-level choice. `simultaneous: true` (CR 400.7 / 614-batch, issue #1094) — valid ONLY over a `{ set: "graveyard" }` selector with the single-Op body `[{ op: "moveZone", target: { ref: "$each" }, to: "battlefield" }]` — bypasses the per-member walk entirely: the interpreter hands the WHOLE frozen set to `SpellContext.returnCardSetToBattlefield` in one call, so every reanimated permanent stages onto the battlefield (and a reanimated Aura resolves its CR 303.4f host, possibly a NON-AURA SIBLING entering in the same event) before ANY of them runs its grant-application / ETB pass (Replenish). Issue #1872 added the SECOND pairing: `simultaneous: true` over `{ set: "players" }` with the body `[{ op: "choice", …, bind: "$b" }, { op: "sacrifice" | "discard", …: { ref: "$b" } }]`, which is CR 101.4\'s "Then the actions happen simultaneously" — the rule\'s own worked example is Innocent Blood (ody/black.ts). Unlike the graveyard pairing it does NOT bypass `runOpList`: the interpreter walks the SAME body Ops through the SAME shared pre-order cursor, re-sequenced into two passes (every member\'s `choice` in APNAP order, then every member\'s terminal Op), so suspend/resume, position checkpointing and the already-completed-Op skip all keep working unchanged. Shipped by Innocent Blood, Razing Snidd, Urza\'s Guilt and Marsh Crocodile (pls/multicolor.ts) and Liliana of the Veil\'s +1 (isd/black.ts). The validator is FAIL-CLOSED on both pairings: a `simultaneous` whose selector or body it does not recognise is an ERROR, never a silent fall-back to the sequential walk — a card reading "simultaneously" and behaving sequentially is precisely the gap #1872 closed. A `moveZone`-to-battlefield players body (Exhume, usg/black.ts; Show and Tell, usg/blue.ts) is deliberately NOT admitted: deferring the moves fixes the choice half and still fires N separate CR 400.7 entry events, and the batch-entry primitive that would fix it exists only for a whole graveyard SET, not for a per-player pick. Omitted/false keeps the original sequential per-member `moveZone` walk. COUNTED REPETITION (issue #1368): `{ set: "times", count }` iterates the body `count` times — N independent repetitions of one instruction, each with its own choice ("add two mana in any combination of colors", Manamorphose; "add one mana of any color for each charge counter removed this way", Coalition Relic, reading `counters`\' `bindCount`). The count is an `EffectValue` read ONCE at construct entry in the outer scope and frozen with the member set (CR 608.2h); a non-positive or unresolvable count runs none. Its members are iteration indices, not objects: `$each` is never bound and the validator rejects a body that reads it; `simultaneous` is refused. NAMED SET (CR 608.2c, issue #14325): `bindAll` on a battlefield sweep binds the frozen member set as a picks binding, so a later instruction on "those creatures" / "them" iterates it through `{ set: "bound" }` — never the selector read again, which a control change, a strip or a new arrival would answer differently (CR 611.2c). A member gone by then is skipped (CR 608.2b).',
    },
    {
        op: "moveZone",
        status: "implemented",
        removesTarget: {
            field: "target",
            from: ["battlefield", "graveyard", "exile", "hand"],
        },
        cr: "400.7",
        binding:
            "SpellContext.moveCardById / returnToHand / returnToBattlefield / putFromLibraryOntoBattlefield / putFromHandOntoBattlefield / putLibraryCardsOnTop / putIntoLibraryFromBattlefield / tap",
        // issue #4302 — WHOLE-ZONE COUNT: the whole-zone shape accepts
        // `bindCount`, a NUMBER binding holding how many cards the move took
        // out of `from` (the zone size read immediately BEFORE the move; an
        // empty zone binds 0, a legal count rather than a skip). A bare ref in
        // a numeric value position reads it back (`draw`'s `count: { ref }`):
        // "shuffle the cards from your hand into your library, then draw that
        // many cards" cannot recount a hand the move has just emptied. Its own
        // field rather than `bind` for the reason `mill.bindAll` is one — two
        // binding families on one Op, one declaring field each (its schema
        // tag names the family, issue #4451).
        // The `cards` shape takes it too, to a plain zone (validator-enforced):
        // there it counts the picked cards the move PUT into `to` — one no
        // longer in `from` is not moved, one a replacement sent elsewhere did
        // not arrive (CR 603.7c / CR 614.1): "put them into your graveyard, then
        // create a token for each card put into your graveyard this way". A
        // parametrization of the existing Op: no new SpellContext primitive,
        // no structural construct.
        // The `cards` shape's `untilSourceLeaves` declares an "until this leaves
        // the battlefield" exile (CR 610.3b): with the source gone nothing moves,
        // read through `SpellContext.sourceAlreadyLeftBattlefield`, the check
        // `exileWithAttachments` shares. Only with `to: "exile"` + `linkToSource`.
        note: 'General zone movement (CR 400.7, issue #839). A thin declarative skin over three SpellContext primitives, one execution path (ADR 0045): the object\'s CURRENT zone is inferred from its kind (a permanent → returnToHand from the battlefield; a graveyard-card → returnToBattlefield when `to` is the battlefield, else moveCardById from the graveyard). `target` is an announced slot (Unsummon, Raise Dead, Resurrection) or a bare `$source` snapshot (self-bounce — Blinking Spirit); `to` is the destination zone; there is no `from` (it is inferred). Subsumes the returnToHand / moveCardById / returnToBattlefield closures the migration classifier folds here (~35 blocked closures at ship time). SECOND SHAPE (issue #677): `cards` (a bare choice-picks ref) + `player` — the SEARCH half of a tutor/fetch effect. A library card has no announced-target form (CR 400.2 — hidden zone), so a `choice(zone:"library", kind:"search-library")` Op\'s picks are consumed here instead of via `target`: `to: "hand"`/`"graveyard"`/`"exile"` routes through `moveCardById(player, id, "library", to)` (Vampiric Tutor, Entomb), `from: "exile"` (issue #1570, Karn\'s −1 "put a card you own with a silver counter on it from exile into your hand") pairs with a `choice(zone: "exile", filter: { hasCounter })` Op for the Dauthi-Voidwalker-shaped retrieval generalized to a plain zone move — the same `moveCardById` branch, CR 122.2 stripping the counter on leaving exile, `to: "battlefield"` routes through `putFromLibraryOntoBattlefield` (a fetchland\'s "put it onto the battlefield", Natural Order), `to: "library-top"` (issue #1125, `from: "library"` only) routes through `putLibraryCardsOnTop` — the tutor-to-top template ("search…, then shuffle and put that card on top", Vampiric Tutor / Mystical Tutor / Imperial Seal / Sterling Grove): the picked card is relocated from anywhere in the library (not just a known top-N window) to the front, preserving pick order. Pair with a trailing `libraryLook`(shuffle) Op for `to: "hand"/"graveyard"/"exile"`, or a PRECEDING `libraryLook`(shuffle) for `to: "library-top"` (shuffle-then-place, per the oracle text order), as every tutor/fetch card does. `bind` (issue #1151, closing #1120 gap 3) is now also valid on the `cards` shape when `to: "battlefield"` — it snapshots the just-entered permanent so a follow-up Op can act on it (a haste grant, a `delayedTrigger` capture of the exact creature), unblocking Sneak Attack\'s "You may put a creature card from your hand onto the battlefield. That creature gains haste. Sacrifice it…" template. RETURN-A-DEPARTED-OBJECT (issue #1469): the `target` shape may carry an explicit `from: "graveyard" | "exile"` alongside `to: "battlefield"` when `target` is a snapshot `ref` bound by an EARLIER `destroy`/`exile`/`sacrifice` in the same script — the "return each card put into a graveyard THIS WAY" linkage (Sorin, Lord of Innistrad\'s −6). The zone is NOT inferrable from the snapshot kind there (the object already left the battlefield), so it is re-derived FROM THAT ZONE at execution time via `getGraveyardCardOwner`/`getExileCardOwner`; the linkage is the existing `bind` snapshot plus this post-move zone re-check, NOT a list-valued binding. Every miss is a CR 609.3 no-op: a target that survived the destroy (indestructible/regenerated) is still on the battlefield, a `graveyardDestinationFor` exile redirect never reached the graveyard, and a token ceased to exist (CR 704.5d). `tapped` (CR 110.5b) is likewise valid on the `target` shape with `to: "battlefield"` (issue #1469), entering tapped through the same authored entry the `cards` shape uses, so an "enter untapped" replacement applies and nothing becomes tapped. BLINK — exile-then-return IN ONE RESOLUTION (issue #1401): a two-Op script `[{ op: "exile", target, bind: "$c" }, { op: "moveZone", target: { ref: "$c" }, to: "battlefield" }]` needs NO explicit `from` at all — `resolveObjectRef` itself now falls back to an exile-zone lookup (`getExileCardOwner`) after the battlefield/hand checks miss, resolving the ref to the just-exiled card and returning it as the generic graveyard-card carrier. Because that resolution bypasses the #1469 explicit-`from` recovery branch (which is what normally sets the graveyard-vs-exile source zone), the executor re-derives the actual source zone right before calling `returnToBattlefield`/`moveCardById` by checking `getGraveyardCardOwner`/`getExileCardOwner` directly — so a blink and a real graveyard-card target share the exact same executor path with no separate branch. `returnToBattlefield(owner, id, "exile")` is the SAME primitive the resolve() flicker cards already call (Liberate, Flickerwisp, Krovikan Vampire/Seraph) — the returned permanent is a genuinely NEW object (summoning sickness reset, counters/attachments dropped, ETB triggers fire, CR 603). Card migration to this primitive is a separate ticket (#1403); this Op change only unblocks it. FOURTH SHAPE (issue #1104) — a FILTER-DRIVEN bulk sweep across one or more zones, no player choice: `player` + `fromZones` (a non-empty array of plain zones) + `filter` + `to`. Every card in each listed zone matching `filter` moves to `to`, via the SAME `moveCardById` primitive the `cards` shape\'s non-battlefield branch already calls — no new SpellContext primitive. Unblocks "search that player\'s graveyard, hand, and library for all cards with the same name as the chosen card and exile them" (Lobotomy): `filter: { name: { ref: "$chosen" } }` reads the name off an EARLIER `choice` Op\'s picks binding (`resolveNameRef`, resolving the picked INSTANCE ID to its live name via the new `SpellContext.getCardName`, distinct from `EFFECT_OP_BACKLOG`\'s `nameCard`-sourced name-string binding but sharing the same bare-ref grammar position). Restricted to the four PLAIN zones on `to` (no `to: "battlefield"` reanimation branch — that\'s the `forEach { set: "graveyard" }` idiom; no `to: "library-top"` — meaningless with no ordered pick list). POSITIONAL LIBRARY INSERT (issue #1726): the `target` shape accepts `to: "library"` + `position` (1-based from the top — "Put target nonland permanent into its owner\'s library third from the top", Teferi, Hero of Dominaria\'s −3, = 3; 1 = top when omitted — the \'put on top of its owner\'s library\' default; invalid with any other destination, and a graveyard-card target keeps the historical moveCardById shuffle-in path — Worldspine Wurm). Routes through the new SpellContext primitive `putIntoLibraryFromBattlefield` — the SAME LTB funnel as a bounce (`removePermanentTo`), so aura cleanup, counter loss, PERMANENT_LEFT and an `exileOnLeave` redirect all apply; a library shorter than the position puts the card on the BOTTOM (splice clamps — the official Teferi ruling), and the moved card is stamped known-to-all (ADR 0026 — both players watched which card went in and where; a shuffle clears it). LINKED-EXILE SWEEP (issue #1947): the `cards` shape\'s optional `linkToSource: true` flag stamps `linkExileToSource` on every moved card, valid only with `to: "exile"` — "search your library for any number of artifact and/or creature cards, exile them" (Skyship Weatherlight) needs every exiled card linked back to the exiling permanent so a LATER ability can name exactly this pile (`getCardsExiledWith` / the new `randomExileToHand` Op\'s `pickRandomCardExiledWith`), generalizing `hideaway`\'s single-card CR 607 stamp to an arbitrary-count tutor sweep — a parametrization of this EXISTING shape rather than a new Op. FIFTH SHAPE (issue #1967) — a DETERMINISTIC POSITIONAL graveyard pick, no player choice: `target: { zone: "graveyard", position: "top" | "bottom", player?, filter? }` (an `EffectZonePositionSelector`, accepted by this Op and NO other — every other object-acting Op is battlefield-scoped, so widening the shared `isObjectSelector` would let the shape validate and then silently no-op there). "Return the top creature card of your graveyard to the battlefield" (Shallow Grave, `mir/black.ts`; Corpse Dance, `tmp/black.ts`). The graveyard is an ORDERED zone (CR 404.2) and every insertion site in the engine APPENDS (`moveCard` / `removePermanentTo`, `gre/state.ts`), so `player.graveyard` runs oldest-first and the LAST element is the TOP — `position: "top"` scans the array BACKWARDS, `"bottom"` forwards. `filter` makes it a FILTERED positional scan, which is what the oracle wording asks for: "the top **creature** card" is the topmost card MATCHING the filter, not "the top card, if it is a creature" (a Lightning Bolt above a Griselbrand does not make Shallow Grave fizzle); matched through the same `matchesCardFilter` every other hidden-zone filter site uses. `player` defaults to `"controller"` (both shipped cards say "YOUR graveyard"). Once located, execution funnels into the EXACT same graveyard-card executor the announced-target shape uses — no new SpellContext primitive, and `bind`/`controller`/`tapped` keep their meanings; `from` and the numeric library `position` are validator-rejected on this shape. An empty graveyard or a filter matching nothing is a clean CR 609.3 no-op. SINGLE-TARGET LINK (issue #1947, generalized #1323): the announced-slot `target` shape now also accepts `linkToSource?: boolean`, valid only with `to: "exile"` — the single-card twin of the `cards` shape\'s own `linkToSource`, for "exile up to one target card from a graveyard" (Emperor of Bones, `mh3/black.ts`) where the exiled card must be individually linked back to its exiler rather than swept in bulk. SIXTH SHAPE (issue #1319 foundation, generalized #1323) — the linked-exile selector: `target: { exiledWithSource: true }` (the existing `EffectExiledWithSourceSelector`, issue #783, previously wired only into `castDuringResolution`), with an optional sibling `filter` (reusing the FOURTH shape\'s own field) narrowing by type. "Put a creature card exiled with this creature onto the battlefield under your control" (Emperor of Bones\' counter-placement trigger) — every card in ANY player\'s exile currently linked to the resolving source (`getCardsExiledWith`), the first `filter`-matching entry in that stable order. Mirrors the FIFTH shape\'s own "deliberately not a player choice" precedent: exile carries no CR-defined order the way a graveyard does, so a documented deterministic first-match stands in for the general CR 608.2 "appropriate player chooses" default on a 2+-candidate tie (the common case at resolution time is 0 or 1 linked card). Funnels into the SAME graveyard-card executor as every other `target` shape — no new SpellContext primitive; `from`/`position`/`to: "library-top"` are validator-rejected (the source zone is intrinsic). ENTRY TYPE LINE (issue #2993): the `target` shape accepts `entersAs: { types, subtypes }` alongside `to: "battlefield"` — the layer-4 type line the returning permanent ENTERS with (CR 205.1a / 613.1d / 611.2c), for "return it to the battlefield. It\'s an enchantment. (It\'s not a creature.)" (the DSK "Enduring" cycle, `dsk/white.ts`). NOT expressible as a trailing `setCardTypes` + `setSubtype` pair: a graveyard → battlefield entry funnels through `resetBattlefieldTransientState`, whose `revertTypeLine` reverts the whole layer-4 provenance, so a line set BEFORE the move is wiped by the entry — and a line set AFTER it arrives too late for `emitPermanentEntered`, which announced `types: ["Enchantment", "Creature"]` plus a `power` and fired every "whenever a creature enters" watcher off a permanent that is not a creature (CR 603.6a). Threaded to `SpellContext.returnToBattlefield`\'s `opts.entersAs`, which stamps `CardInstanceState.entersAsTypeLine` between the departure from the pile and the entry — the same seam `stampBackFaceForEntry` uses for "exile it, then return it transformed" (issue #2380), not a second entry-mutation model — and `applyEntryTypeLine` consumes it inside `stageReanimatedOnBattlefield`, after the CR 400.7 entry-side reset and before the permanent reaches the battlefield. A STAMP rather than a call argument because the funnel can PARK the card across a real save point (CR 614.12a as-enters choices, ADR 0100), so the field is persisted. BOTH halves are REQUIRED and validator-enforced: the author states the whole line, since layer 4 cannot derive the loss of a subtype whose card type stays (an Aura returning as a non-Aura enchantment), and `[]` is the explicit "no subtypes". The stamp writes through the SAME `applyCardTypeSet` / `applyIndefiniteSubtypeSet` helpers the `setCardTypes` / `setSubtype` Ops write through, so it leaves no storage of its own behind and the CR 400.7 departure revert is the one `revertTypeLine` already performs. Every branch where a stamped card leaves the funnel WITHOUT entering — the CR 614 land block, the CR 614 entry redirect, the CR 303.4g hostless Aura, the CR 614.12a as-enters abort — calls `discardEntryTypeLine`, so no stale stamp is ever consumed by a later, unrelated entry of that card (CR 400.7: a different object). Rejected on every other shape — the `cards` shape\'s battlefield branch and the `forEach { simultaneous }` batch primitive do NOT carry it. HOST-NAMED AURA RETURN (CR 303.4f, issue #6316): the `target` shape accepts `attachTo: <object selector>` alongside `to: "battlefield"` — "return this card from your graveyard to the battlefield attached to that creature". CR 303.4f controller host choice applies only when the effect does not specify what the Aura enchants; `attachTo` is that specification, so the Aura enters already attached with no `choose-aura-host` prompt (threaded to `returnToBattlefield`\'s `opts.attachTo` and into `putReanimatedSetOnBattlefield`\'s per-entry `hostId`, which replaces the candidate scan with `resolveAuraHostCandidate`). A host no longer on the battlefield, or illegal for the Aura\'s enchant ability (CR 303.4c), leaves the Aura where it is (CR 303.4g). A named host already gone ends the Op before the card moves; for a non-Aura card that does move it has no effect; validator-rejected on every other shape and destination. FACE-DOWN WHOLE-ZONE EXILE (issue #3812): the whole-zone shape accepts `faceDown: true` (only with `to: "exile"` and a library/hand/graveyard `from`) — CR 406.3 "exiles all cards from their hand face down" (Suppress, apc/black.ts). Each card goes through `SpellContext.exileFaceDown` with NO knower: the oracle grants no look, so the card "can\'t be examined by any player", its owner included; `isFaceDownExile` reads the `"face-down-exile"` producer for exactly that case, and `moveCardWithGraveyardReplacement` reads it BEFORE the move so a returned card is never granted to every player. `bindAll` (the `mill.bindAll` PICKS family) records every card the move took, which a `delayedTrigger` freezes with a `{ select: { set: "bound", ref } }` list capture for "returns THOSE cards".',
    },
    {
        op: "delayedTrigger",
        status: "implemented",
        cr: "603.7",
        binding: "SpellContext.scheduleDelayedTrigger",
        note: 'Grants a delayed triggered ability (CR 603.7, ADR 0048, issue #838): "At the beginning of the next <boundary>, <do something>". The delayed body is an INLINE nested Effect Script persisted on the DelayedTriggerInstance (self-contained in game state — no card-def lookup at fire time); everything the body needs from scheduling time crosses via the explicit `capture` map, resolved to serializable ids at scheduling and re-bound as the body\'s initial binding environment when the trigger fires. The two grammar gaps ADR 0048 deferred have since closed (ADR 0049): event-field captures ($event.<field> — Battering Ram, Nafs Asp, issue #865) and LIST-valued captures ({ select: EffectListSelector } re-bound as a `string[]` list binding a `forEach { set: "bound" }` iterates — Venomous Breath, issue #866, freeze-at-cast per CR 509.1h). Beyond the phase-boundary timings, an INSTANCE leave-watch timing (`leaves-battlefield` + a `watch` object ref, CR 603.7a / 603.10, issue #731) fires on the watched permanent\'s PERMANENT_LEFT ("when THAT creature leaves the battlefield this turn, …" — Kjeldoran Elite Guard, Kjeldoran Guard, Phantasmal Mount); a pending watch expires unfired at CLEANUP (the "this turn" bound, CR 514.2). Its INDEFINITE twin `leaves-battlefield-indefinite` (issue #1470, earthbend N — "When it dies or is exiled, return it to the battlefield tapped") shares the seams — same required `watch`, same `watchInstanceId` match, same dequeue-on-firing — and differs in two ways: the CLEANUP purge does not list it, so the watch survives end of turn and still fires on a later turn (the purge encodes the "this turn" CLAUSE, not a general rule about leave-watches), and it fires only when the object went to the graveyard or to exile, a departure elsewhere ending it unfired. Its body reads the departed object back through `runDelayedTriggerBody`\'s graveyard/exile binding fallback (the battlefield-scoped seed always misses for a watch that fired precisely because its object left) and returns it with `moveZone`\'s `from:`/`tapped:` shape (issue #1469). A REPEATING combat-event timing (`this-turn-creature-blocks`, CR 603.7b / 603.10, issue #884) fires once per BLOCKERS_CONFIRMED event for the rest of the turn ("Whenever a creature blocks this turn, …"; no card uses it since Battle Cry moved to `this-turn-whenever`) instead of once total: unlike every other timing it is never dequeued by firing (only purged at CLEANUP, regardless of fire count), and — because the firing event is genuinely live at fire time — its body may read `$event.blockerId` directly with no `capture` map at all (validate.ts scopes `$event` legality to this one timing\'s body). A SECOND repeating combat-event timing (`this-turn-creature-deals-combat-damage-to-player`, CR 603.7b, issue #1199) mirrors that shape for Forth Eorlingas!\'s "Whenever one or more creatures you control deal combat damage to one or more players this turn, you become the monarch": it fires at most ONCE per event batch (collapsing simultaneous multi-creature/multi-player hits, per the official ruling) rather than once per matching event, and its body (`[{ op: "becomeMonarch" }]`) needs no `capture`/`$event` at all — `ctx.controller` at fire time already IS the scheduling player (the resolving stack item\'s own `controllerId`, set from the scheduling `DelayedTriggerInstance.controller`). A SECOND instance-scoped watch timing (`attacks-unblocked`, CR 603.7a / 509.1h) mirrors the leave-watch shape on a different event: it requires the same `watch` object ref, matches its `watchInstanceId` against the ATTACKER_UNBLOCKED ids in the firing batch (emitted once per unblocked attacker at blocker confirmation), is dequeued by firing ("when", not "whenever") and is purged at CLEANUP when its creature never attacked unblocked this turn — Delif\'s Cone / Delif\'s Cube\'s "This turn, when target creature you control attacks and isn\'t blocked, …". Unlike a leave-watch its watched instance is still on the battlefield at fire time, so the captured creature re-snapshots live and the body reads its EFFECTIVE power as `{ ref: "$c.power" }` (CR 613) with no power-valued EffectValue member needed. A SIXTH phase-boundary timing `next-cleanup-step` (CR 603.7 / 514.3a, issue #2472) fires at the beginning of the next cleanup step — NOT a synonym for `next-end-step`, since cleanup happens after the end step (CR 514). It is the only timing whose step normally grants no priority (CR 514.3): phases.ts fires it from the CLEANUP arm after the 514.1 hand-size discard and the 514.2 turn-based actions (and again from the discard commit handler, the only continuation of a CLEANUP suspended on a discard prompt), then opens the 514.3a exception window — the ability goes on the stack, the active player gets priority, and once the stack empties and all players pass, another cleanup step begins (a `pendingExtraCleanupStep` flag on GameState carries that obligation across the window and both suppresses advancePhase\'s auto-phase recursion and re-enters CLEANUP). It is deliberately NOT listed in the CLEANUP watch purge — that purge encodes the "this turn" clause of the instance watches, and sweeping a step-boundary timing would delete the instance in the step it fires in. Rejects `targetPlayer` and `watch` like every other phase-boundary timing. No shipped card uses it yet: the slice landed the engine capability ahead of Necromancy (#2392). A THIRD repeating combat-event timing (`until-next-turn-creature-attacks-you`, CR 606 / 603.7a / 506.2, issue #2385) is the "UNTIL YOUR NEXT TURN" twin of `this-turn-creature-blocks` rather than a "this turn" one: "Until your next turn, whenever a creature attacks you or a planeswalker you control, it gets -1/-0 until end of turn" (Tamiyo, Seasoned Scholar\'s +2). It shares the repeating SHAPE (never dequeued by firing, live firing event threaded onto the built StackItem) but is deliberately EXCLUDED from the CLEANUP purge — mirroring `leaves-battlefield-indefinite`\'s precedent for a timing surviving CLEANUP — and is instead purged at the START of the instance\'s OWN controller\'s next turn (`gre/phases.ts` advanceTurn), the same boundary `playerProtectionFromEverything` / `castTimingFlashGrants` use. `ATTACKERS_DECLARED` carries the WHOLE declare-attackers batch as one event (`attackerIds: string[]`), unlike `BLOCKERS_CONFIRMED`\'s one-event-per-pair shape, so `gre/triggers.ts` fires once PER ATTACKER, each carrying a SYNTHETIC single-attacker `ATTACKERS_DECLARED` event built from that one id — reusing the EXISTING `soleAttacker` `EVENT_FIELD_REGISTRY` row (a length-1 `attackerIds` array is exactly what it already flattens) rather than adding a new field. CR 506.2 — during the combat phase of a two-player game, the nonactive player is the defending player, and only that player (or planeswalkers they control) may be attacked, so in this engine\'s 2-player scope `event.attackingPlayerId !== t.controller` already identifies every attacker in the batch as attacking the instance\'s controller (or their planeswalker): no per-attacker `combat.attackTargets` check is needed, mirroring the same 2-player collapse `restrictSpellCasting`\'s `player: "opponent"` selector relies on elsewhere. The card\'s own P/T delta is plain data in its `pump` body (`power: -1, toughness: 0`, `target: { ref: "$event.soleAttacker" }`) — the engine mechanism carries no hardcoded magnitude, so a hypothetical different-magnitude card reuses the identical timing. PLAYER-NEXT-TURN END STEP (issue #3812): `timing: "player-next-turn-end-step"` + required `targetPlayer` is "at the beginning of the end step of THAT PLAYER\'S NEXT turn" (CR 603.7 / 513.1, Suppress) — the instance records `scheduledOnTurn`, and `fireDelayedTriggers` fires it only at an end step whose active player is the target AND whose turn is later than the scheduling one, so a self-target skips the current turn. A `{ target: n }` capture that is also the `targetPlayer` slot is statically a PLAYER binding in the body. LIST CAPTURE `{ select: { set: "bound", ref } }` (same issue) freezes an earlier picks/list binding verbatim. ANY EVENT, FOR THE TURN (issue #14342): `timing: "this-turn-whenever"` + required `head` is "Whenever <event> this turn, …" (CR 603.7b) — the event is a Trigger Head (ADR 0182), expanded by the same `resolveCompiledTrigger` a printed ability goes through, so it fires once per matching event (once per batch behind a "one or more" head), stays queued and is purged at CLEANUP; its body reads the live `$event` of the head and `targetRequirement` is announced at each firing (CR 603.3d). The `dies` timing threads its `CREATURE_DIED` the same way.',
    },
    {
        op: "reflexiveTrigger",
        status: "implemented",
        cr: "603.12",
        binding: "SpellContext.pushReflexiveTrigger",
        note: "Creates a REFLEXIVE triggered ability (CR 603.12) from inside the resolving effect that just performed the action it triggers off: \"Sacrifice a creature. WHEN YOU DO, ~ deals X damage to any target, where X is that creature's power\" (Minsc & Boo, Timeless Heroes). NOT a delayedTrigger — nothing is waited for. The ability is queued as the Op executes and the next trigger drain (`processPendingActionTriggers`) places it on the stack above the object that created it, APNAP-ordered against the other triggers that became waiting during the SAME resolution (CR 603.3b — typically the dies-trigger of the very sacrifice that produced it; `StackItem.reflexiveTrigger` marks it as an orderable PLAIN trigger rather than an engine-internal firing, and keys it per instance so two reflexives are put to a real ordering decision). `targetRequirement` is announced as it goes on the stack (CR 603.3d) via the issue-#1193 machinery, reading from the new `StackItem.inlineTargetRequirement` where a card-def trigger reads `ability.targetRequirement` — which is the POINT of the shape: the target is chosen KNOWING what was sacrificed, and both players get priority before it resolves. Rides the ADR 0048 inline-body machinery whole (`delayedTriggerId: INLINE_DELAYED_TRIGGER_ID` + `delayedEffects` + `delayedPayload`, resolved through `runDelayedTriggerBody`) — no new resolution path. `capture` is the only data crossing into the body; unlike delayedTrigger's capture a BARE binding ref carries the recorded binding VERBATIM instead of flattening it to an instance id, which is what makes CR 608.2h last-known information survive (a `sacrifice`-bound snapshot still reads `$sac.power` from the graveyard, where an id would re-bind to nothing). `{ value }` captures a NUMBER worked out as the ability is created (\"damage equal to that card's mana value\"), and `targetManaValueAtMost` freezes one into the target's own ceiling. Does not nest inside another reflexiveTrigger or a delayedTrigger body (validator-enforced, one deferral level per script).",
    },
    {
        op: "pump",
        status: "implemented",
        cr: "613.4c",
        binding: "SpellContext.addTemporaryPTBuff",
        note: 'Temporary P/T boost until a phase boundary (layer 7c, CR 613.4c, issue #840). A thin declarative skin over SpellContext.addTemporaryPTBuff, one execution path (ADR 0045). `target` is an announced slot (Giant Growth), the resolving source (`$source` — a self-pump activated ability, "~ gets +1/+0 until end of turn"), or a forEach `$each` (a mass pump); `power`/`toughness` are SIGNED values (a negative is a shrink — Weakness; a zero is a one-sided pump); `duration` is the expiry phase boundary (CR 514.2 / 511.3). The source-tapped variant (addSourceTappedPTBuff — Ashnod\'s Battle Gear, "for as long as this remains tapped") uses a state-tied duration outside the DurationSpec grammar and stays resolve() by design. Subsumes the addTemporaryPTBuff closures the migration classifier folds here (~99 blocked closures at ship time).',
    },
    {
        op: "counters",
        status: "implemented",
        cr: "122.1",
        binding: "SpellContext.addCounter / removeCounter",
        note: 'Add or remove counters on a permanent (CR 122, issue #841). A thin declarative skin over two SpellContext primitives, one execution path (ADR 0045): `action: "add"` → addCounter (Sengir Vampire\'s +1/+1 on kill, a charge-counter accrual), `action: "remove"` → removeCounter (a counter-shedding effect, clamped to the counters present). `counter` is the free-form counter type ("+1/+1", "+1/+0", "-1/-1", "charge", "corpse", …; P/T-modifying types read at stat-lookup time by layer 7d). `target` is an announced slot, the resolving source (`$source` — a permanent counter-ing itself), or a forEach `$each` (a mass counter placement); `count` is the number of counters (literal / ref / count). Subsumes the addCounter / removeCounter closures the migration classifier folds here (~80 blocked closures at ship time). `bindCount` (issue #1368) names a NUMBER binding holding how many counters the Op ACTUALLY moved — the clamped count removeCounter reports for a remove (0 when none were present), the before/after difference for an add (CR 614.16 placement replacements included) — so "remove all charge counters … for each charge counter removed this way" (Coalition Relic) reads it back as `{ ref }` after the removal has emptied the live count. Same field and family as `moveZone.bindCount`; a skipped Op leaves it uncaptured. EXILE-ZONE OBJECT (CR 113.6b / 122.1, issue #2226): an ability functioning from exile (`TriggeredAbility.zone: "exile"`) gets its exiled card as `$source` (the generic non-battlefield `graveyard-card` carrier), and `addCounter` / `removeCounter` / `getCounterCount` act on that card in exile — "remove a scream counter from it" (All Hallow\'s Eve). A `permanent` selection never reaches an exiled card. The exile removal emits no `COUNTER_REMOVED` and recomputes nothing: no keyword grant or counter-gated static reads an exiled card.',
    },
    {
        op: "removeAnyCounter",
        status: "implemented",
        cr: "122.1",
        binding:
            "SpellContext.getCounterKinds / requestOptionChoice / removeCounter",
        note: 'One counter, of a kind the resolving controller picks, leaves a permanent (CR 122.1, issue #14340) — "remove a counter from <permanent>" with no kind printed, which the `counters` Op (one named kind) cannot spell. A thin declarative skin over three shipped SpellContext primitives, one execution path (ADR 0045). The kinds offered are those the permanent carries as the Op resolves (CR 608.2d): one is no choice and no prompt, several raise one option-pick, none removes nothing (CR 609.3). `target` is an announced slot, the resolving source (`$source`) or a forEach `$each`. `bindCount` is the `counters` Op\'s field and family: the NUMBER of counters removed (0 or 1), the evidence "If you do" / "When you do" read (CR 118.12, 603.12). Skipped when the permanent is gone (CR 608.2b).',
    },
    {
        op: "moveCounters",
        status: "implemented",
        cr: "122.5",
        binding: "SpellContext.getCounters / removeCounter / addCounter",
        note: 'Every counter, of EVERY kind, from one object onto another (CR 122.5 / 122.8, issue #11428) — the verb the `counters` Op (one named kind) cannot spell, since the kinds are whatever the source carries. A thin declarative skin over SpellContext.getCounters (all kinds, through the same last-known-information branches as getCounterCount) + removeCounter / addCounter, one execution path (ADR 0045). Two shapes, chosen by `source`: an object selector is a MOVE (CR 122.5, "move all counters from target creature onto another target creature") — each kind removed then put, nothing at all when the two are the same object or either is gone; `{ departed: true }` is a PUT (CR 122.8, "when this creature dies, put its counters on target creature you control", "whenever a creature you control leaves the battlefield, … put those counters on ~") — the object whose departure fired the trigger has no counters to move (CR 122.2), so the same number of each kind it LEFT WITH is put on `onto`, read off the firing PERMANENT_LEFT / CREATURE_DIED event\'s `countersBeforeLeave` (CR 603.10a), for the trigger\'s own source or another object. The validator admits `{ departed: true }` only at a trigger site whose every event is a departure. Counter-placement replacements apply to the put (CR 614.16).',
    },
    {
        op: "setLevel",
        status: "implemented",
        cr: "717.2",
        mechanicId: "class-level-bar",
        binding: "SpellContext.setLevel",
        note: 'Set a permanent\'s LEVEL (CR 717.2a, issue #3234) — "this Class\'s level becomes N", the activated half of a class level bar. A thin declarative skin over the SpellContext primitive `setLevel`, one execution path (ADR 0045), which writes `CardInstanceState.classLevel` and emits the `LEVEL_GAINED` event "When this Class becomes level N, ..." triggers listen for. `target` is an announced slot, the resolving source (`$source` — the only shape a class level bar uses, since CR 717.2a\'s ability is printed on the Class it levels) or a forEach `$each`; `level` is a LITERAL integer >= 2 (CR 717.2 prints the number on the bar, so there is nothing to compute, and level 1 is the default CR 717.2d already gives every permanent). NOT the `counters` Op with a "level" counter type: CR 717.4 and CR 711.7 both state class levels and level counters do not interact, so the level must be invisible to every counter-removal, counter-doubling and "for each counter" effect in the pool — different storage with different CR-mandated visibility is not the same primitive wearing different parameters (§ Primitive reuse). Monotonic: the primitive refuses a level that is not strictly greater than the current one, so a "becomes level N" trigger can never be re-armed; today that is unreachable anyway, because the `classLevelBar` activation gate only admits the bar for level current+1. Skipped when the target has left the battlefield (CR 608.2b).',
    },
    {
        op: "becomeSaddled",
        status: "implemented",
        cr: "702.171",
        mechanicId: "saddle",
        binding: "SpellContext.becomeSaddled",
        note: 'Becomes saddled (CR 702.171a) — "This permanent becomes saddled until end of turn", the effect half of Saddle N. A thin declarative skin over the SpellContext primitive `becomeSaddled`, one execution path (ADR 0045), routed through `becomeSaddledOnCard`, the single writer of the CR 702.171b designation `CardInstanceState.saddled` (cleared at cleanup, CR 514.2, and on any zone change, CR 400.7). NOT `animate` (Crew\'s effect half): a Mount is already a creature and saddling changes no characteristic — the designation is a marker other abilities read through `EffectCardFilter.saddled`. `target` is `$source` in the printed form, an announced slot or a forEach `$each`. Already saddled: a legal no-op. Target gone: nothing — the effect does only as much as possible (CR 609.3).',
    },
    {
        op: "becomeSolved",
        status: "implemented",
        cr: "720.3",
        mechanicId: "solved",
        binding: "SpellContext.becomeSolved",
        note: 'Becomes solved (CR 720.3a) — "this Case becomes solved", the effect of a Case\'s "To solve" ability. A thin declarative skin over the SpellContext primitive `becomeSolved`, one execution path (ADR 0045), routed through `becomeSolvedOnCard`, the single writer of the CR 720.3b designation `CardInstanceState.solved`, which lasts until the permanent leaves the battlefield. `target` is `$source` in the printed form, an announced slot or a forEach `$each`. NOT `becomeSaddled`, whose designation ends with the turn and turns no printed ability on: this one starts the continuous effects of the "Solved" section, so the writer recomputes them. Already solved: a legal no-op. Target gone: nothing (CR 609.3).',
    },
    {
        op: "monstrosity",
        status: "implemented",
        cr: "701.37",
        mechanicId: "monstrosity",
        binding: "SpellContext.monstrosity",
        note: 'Monstrosity N (CR 701.37a, issue #3217) — "If this permanent isn\'t monstrous, put N +1/+1 counters on it and it becomes monstrous." A thin declarative skin over the SpellContext primitive `monstrosity`, one execution path (ADR 0045), routed through `becomeMonstrousOnCard`: the counters go through `addCounterToCard` (the shared "put a counter" seam), the designation is `CardInstanceState.monstrous` (CR 701.37b), and the transition emits `PERMANENT_BECAME_MONSTROUS`. NOT the Adapt decomposition (`if` + `counters`, CR 701.46a): the designation is a fact no counter count can stand in for (a monstrous creature that lost its counters is still monstrous) and no existing Op produces the becomes-monstrous event (§ Primitive reuse). `target` is `$source` in every printed form, an announced slot or a forEach `$each`; `count` is an `EffectValue` so "Monstrosity X" composes (CR 701.37c). Already monstrous, or the target left the battlefield (CR 608.2b): no counters, no event.',
    },
    {
        op: "becomePrepared",
        status: "implemented",
        cr: "723.3",
        mechanicId: "prepare",
        binding: "SpellContext.becomePrepared",
        note: '"<This permanent> becomes prepared" (CR 723.3a, issue #3689). A thin declarative skin over the SpellContext primitive `becomePrepared`, one execution path (ADR 0045), routed through `becomePrepared` (`gre/prepare.ts`) — the SAME seam `CardDefinition.entersPrepared` uses, so CR 723.3a\'s two refusals ("can\'t gain this designation unless it has a prepare spell", "can\'t gain this designation if the permanent already has it") and CR 723.3c\'s exiled copy of the prepare spell come from one place: a refused subject is a silent no-op and never makes a second copy. `target` is `$source` in every printed form ("this creature becomes prepared" — Emeritus of Truce\'s entry trigger, Emeritus of Abundance\'s and Emeritus of Ideation\'s attack triggers), an announced slot or a forEach `$each`. Skipped when the permanent has left the battlefield (CR 608.2b). Unpreparing (CR 723.3b) is not this Op: casting the copy does it (CR 601.2i).',
    },
    {
        op: "tapUntap",
        status: "implemented",
        cr: "701.26",
        mechanicId: "tap-and-untap",
        binding: "SpellContext.tap / untap",
        note: 'Tap or untap a permanent (CR 701.26, issue #842). A thin declarative skin over two SpellContext primitives, one execution path (ADR 0045): `action: "tap"` → tap (Icy Manipulator\'s "tap target artifact, creature, or land"), `action: "untap"` → untap (Twiddle\'s untap mode). `target` is an announced slot, the resolving source (`$source` — a permanent tapping itself), or a forEach `$each` (a mass tap). No amount — a permanent is tapped or it isn\'t; the primitives no-op when the permanent is already in the requested state (CR 701.26a/b) and are skipped when it has left the battlefield (CR 608.2b). Optional `bind` (issue #1416) snapshots the permanent\'s power/toughness/controller as last-known information (CR 608.2h) via the shared `bindSnapshot` path — WITHOUT a zone change — so a live target\'s power survives for a trailing effect (Backlash: `$bound.power` damage to `$bound.controller`). Subsumes the tap / untap closures the migration classifier folds here (~68 blocked closures at ship time). `tapAllLands` (Mana Short, Drain Power — a whole-player tap, not a permanent target) stays resolve() by design; it is not a `tap`-on-a-selected-permanent skin.',
    },
    {
        op: "skipNextUntap",
        status: "implemented",
        cr: "502.1",
        binding: "SpellContext.skipNextUntap",
        note: 'A permanent "doesn\'t untap during its controller\'s next untap step" (CR 302.6 / 502.1, PRD #795). A thin declarative skin over the single SpellContext primitive `skipNextUntap`, one execution path (ADR 0045): it stamps a one-shot instance flag consumed by (and cleared after) exactly one untap step — Barl\'s Cage / Elvish Hunter ("target creature doesn\'t untap …", an announced slot), the Homarid dive cycle / Deep Spawn (`$source`, paired with a `tapUntap` tap + a `grantAbility` shroud), and Goblin Rock Sled (`$source`, a self-lock arming trigger). `target` is an announced slot, the resolving source (`$source`), or a forEach `$each`. No amount / duration — the one-shot next-untap scope is intrinsic; skipped when the permanent has left the battlefield (CR 608.2b). Subsumes the `skipNextUntap` closures the migration classifier folds here. The CONTINUOUS source-linked variant (`lockUntapWhileSourceTapped`, "doesn\'t untap as long as … remains tapped") is a distinct primitive and stays `planned` (its own `lockUntap` row).',
    },
    {
        op: "returnToHandAtNextUntap",
        status: "implemented",
        cr: "502.3",
        binding: "SpellContext.returnToHandAtNextUntap",
        note: "A permanent is returned to its OWNER's hand during the resolving controller's NEXT untap step (CR 502.3 turn-based action, no stack; CR 502.4 no priority — a leaves-the-battlefield trigger waits for the next priority window; issue #5509). A thin declarative skin over the single SpellContext primitive `returnToHandAtNextUntap`, one execution path (ADR 0045): it stamps `CardInstanceState.returnToHandAtUntapOf` with the controller's id; `untapStep` returns every marked permanent through `removePermanentTo(.., \"hand\")` as that player's untap begins, unconditionally (whether or not the permanent would untap, so `skipNextUntap` / `untapLockedBy` / depletion do not stop it), then deletes the mark. One-shot; the other player's untap step never consumes it; a zone change clears it (CR 400.7 — a new object). `target` is an announced slot, the resolving source (`$source`) or a forEach `$each`. Skipped when the permanent is gone (CR 609.3). Not a delayed triggered ability (CR 603.7).",
    },
    {
        op: "discardAtRandom",
        status: "implemented",
        cr: "701.8",
        binding: "SpellContext.discardAtRandom",
        note: "A player discards `count` cards chosen AT RANDOM from their hand (CR 701.8a, PRD #795). A thin declarative skin over the single SpellContext primitive `discardAtRandom`, one execution path (ADR 0045): the primitive draws the discarded cards from the game's seeded PRNG so replays stay deterministic. `player` is an announced target slot (Hymn to Tourach's \"target player discards two cards at random\", Mind Twist, Gwendlyn Di Corci's activated ability) or a relative selector; `count` is a literal or an EffectValue (Mind Twist's chosen-cost {X}). DISTINCT from the `discard` Op, which discards a player-CHOSEN set (a `choice`-bound picks ref) or the WHOLE hand — this Op owns the RANDOM selection no `choice` binding can express. No type/subtype filter: the filtered variant (The Fallen's \"discards a creature card at random\", which reveals the hand first) stays resolve() until a real card warrants a filter parameter. Skipped when the player is gone (CR 608.2b); an empty hand is a no-op. Optional `bind` (issue #1123, Aether Rift) snapshots the first discarded card (mirrors `destroy`/`exile`'s `bind` shape) so a later `if`/`boundMatchesFilter` can test what was discarded (\"if you discard a creature card this way\") and a later `moveZone` can reanimate it from the graveyard.",
    },
    {
        op: "randomExileToHand",
        status: "implemented",
        cr: "400.7",
        binding: "SpellContext.pickRandomCardExiledWith / moveCardById",
        note: "Choose a card AT RANDOM from the exile pile linked to the resolving ability's OWN source, and put it into ITS OWNER's hand (issue #1947 — Skyship Weatherlight: \"Choose a card at random that was exiled with Skyship Weatherlight. Put that card into its owner's hand.\"). A thin declarative skin over the single SpellContext primitive `pickRandomCardExiledWith` + the existing `moveCardById`, one execution path (ADR 0045): the primitive scans every owner's exile for the `exiledBySourceId` stamp `linkExileToSource` left behind (the SAME pool `getCardsExiledWith` enumerates for Currency Converter's player-CHOSEN retrieval and `hideaway`'s `{ exiledWithSource: true }` cast-permission selector, issue #791/#783) and draws uniformly from the game's seeded PRNG (mirrors `discardAtRandom`'s determinism precedent) so replays reproduce the same pick. No fields: the pool is always \"the pile linked to $source\" and the destination is always the picked card's own OWNER's hand (CR 400.7 — which may differ from the activating player, the errata-corrected wording modern Oracle text carries). Skipped (CR 608.2b no-op) when the pile is empty — the official 2004-10-04 ruling that the ability is still activatable with nothing exiled, it simply resolves with no effect. Feeds off a companion parametrization of the EXISTING `moveZone` Op (its `cards` shape's new `linkToSource` flag, issue #1947) rather than a second new Op: \"search your library for any number of artifact and/or creature cards, exile them\" stamps every exiled card with this same link via `linkExileToSource`, generalizing `hideaway`'s single-card stamp to an arbitrary-count tutor sweep.",
    },
    {
        op: "selectAtRandom",
        status: "implemented",
        cr: "609.3",
        binding:
            "SpellContext.pickAtRandom (pool via the choice Op's choiceCandidates)",
        note: 'Choose `count` cards AT RANDOM out of a zone pool and bind them as PICKS, moving nothing (issue #1702 — Orcish Librarian, Tersa Lightshatter, Moldgraf Monstrosity, Crabomination). The pool is read in the `choice` Op\'s own vocabulary (`zone` — hand, graveyard, library, exile — `zoneOwnerId`, `filter`) and computed by the SAME `choiceCandidates` the chosen pick uses, so a random pick and a chosen one never disagree about eligibility; `top` (library only) windows the pool to the top N cards ("look at the top eight cards … exile four of them at random"). Each pick is one draw of the seeded PRNG through `pickAtRandom`, without replacement — uniform over the N-subsets, reproduced by a replay. Picks `min(count, pool)` (CR 609.3 — "it does only as much as possible"); an empty pool binds nothing and later `{ ref }` readers skip. The picks feed the existing movers (`moveZone { cards: { ref } }`). No knowledge change: the pick reveals nothing, a card that looks at a library window says so through its own look Op (ADR 0026).',
    },
    {
        op: "grantAbility",
        status: "implemented",
        cr: "613.1f",
        binding: "SpellContext.grantStaticAbility",
        note: 'Grant a keyword static ability to a permanent for a limited duration (layer 6, CR 611.2a / 613.1f, issue #843). A thin declarative skin over one SpellContext primitive, one execution path (ADR 0045): `ability` is the free-form keyword granted ("flying", "trample", "haste", "banding", …; read at combat / rules-check time), `target` is an announced slot, the resolving source (`$source` — a permanent granting itself), or a forEach `$each` (a mass grant), and `duration` is the phase boundary at which the grant expires (CR 611.2 — the phase-boundary purge splices the keyword back out). The primitive appends to `staticAbilities` and is skipped when the permanent has left the battlefield (CR 608.2b). Subsumes the grantStaticAbility closures the migration classifier folds here (~52 blocked closures at ship time). Ability REMOVAL / loss (`removeStaticAbilities`) takes a predicate closure — not JSON-expressible — and stays resolve() by design; the permanent-grant variant (`grantStaticAbilityPermanent`, no duration, Cocoon-style Aura hatch) is not folded here. Two further payloads ride the SAME Op, exactly one set per Op (validator-enforced): `grantedActivatedId` (issue #738, Touch of Vitae) names an activated-ability template on the resolving source\'s `grantTemplates[]`, and `grantedTriggeredId` (issue #1665, Guardian Scalelord\'s Backup 1) names a TRIGGERED-ability template on its `triggeredGrantTemplates[]` — `effectiveTriggeredAbilities` (gre/copy.ts) unions it into the recipient\'s triggers so the collector scans/resolves it as if printed there. All three legs mirror the keyword leg\'s duration split — omitted `duration` = INDEFINITE (CR 611.2a/c): `grantTriggeredAbility` / `grantTriggeredAbilityPermanent` for the triggered leg, and (issue #1880) `grantActivatedAbility` / `grantActivatedAbilityPermanent` for the activated one, whose indefinite primitive Urza\'s Saga chapters I / II need. The triggered leg takes an optional `capture` (CR 611.2c, issue #3379): `delayedTrigger`\'s scalar capture map, resolved at this resolution and frozen onto the grant as its payload (an unresolvable one grants nothing), which a template\'s `{ boundPlayer: "$p" }` phase scope and its body\'s `{ ref: "$p" }` read — the validator refuses a grant that does not capture every key the template\'s `payloadBindings` declares, and any static `triggered-grant` of such a template. A FOURTH payload (issue #1972, CR 508.1d / 613.1f): `attackRequirement: true` grants "This creature attacks each combat if able" through `SpellContext.grantAttackRequirement`, recorded per-instance on `CardInstanceState.grantedAttackRequirements` (omitted `duration` = indefinite, cleared on every CR 400.7 battlefield boundary; a `duration` is spliced by the phase-boundary purge) and read by the single predicate `hasAttackRequirement` (gre/combat.ts) alongside a printed `attack-requirement` — so declaration legality, the Bot\'s enumeration and the projected `mustAttack` client flag all see it. Its bot sign is parametrized (`opBeneficence`): harmful for the attack requirement, beneficial for every other leg. EXILE RECIPIENT (issue #14022, CR 611.2a / 400.7): an INDEFINITE `grantedActivatedId` grant may name a card an earlier Op bound as PICKS (`revealUntilMatch` `bind`) while it sits in EXILE (Q, Stacking the Deck: exile until a nonland card, that card gains the ability). The grant is stamped on the exile object (`grantActivatedAbilityPermanent`, `graveyard-card` carrier), the template should declare `activateFromExile`, and `moveCard` drops the grant when the card leaves exile.',
    },
    {
        op: "loseAbility",
        status: "implemented",
        cr: "613.1f",
        binding: "SpellContext.removeStaticAbilities",
        note: 'A permanent LOSES ONE keyword ability (layer 6, CR 613.1f, issue #2125) — the removal twin of `grantAbility`\'s keyword leg. A thin declarative skin over `SpellContext.removeStaticAbilities` scoped to exactly `ability`, one execution path (ADR 0045). `target` is an announced slot, `$source` or a forEach `$each`; `duration` is the phase boundary at which the removal ends, OMITTED = INDEFINITE (CR 611.2a — "If no duration is stated, it lasts until the end of the game"; Elder Land Wurm\'s "When this creature blocks, it loses defender"). The removal is a layer-6 Continuous Effects Registry `keyword-remove` entry with its own timestamp (CR 613.7b), so a keyword granted AFTER it survives (CR 613.7), and it is purged when the permanent leaves play (CR 400.7). Radjan Spirit / Vertigo ("loses flying until end of turn"), Whiteout over a sweep. SCOPE: ONE named keyword — "loses all abilities" is `loseAllAbilities` (indefinite, every ability, no duration leg: its sentinel-keyed hold has no revert path), and a PREDICATE removal ("all landwalk abilities", "banding and all \'bands with other\'") stays a `resolve()` closure.',
    },
    {
        op: "addSubtype",
        status: "implemented",
        cr: "613.1d",
        binding: "SpellContext.addSubtype",
        note: 'Adds a creature/land/etc. subtype to a target permanent INDEFINITELY, in addition to its other types (layer 4, CR 613.1d, issue #1194 — Guide of Souls: "It becomes an Angel in addition to its other types"). A thin declarative skin over one SpellContext primitive, one execution path (ADR 0045). Distinct from the aura-style `subtype-add` STATIC EFFECT (`StaticEffect.kind === "subtype-add"`, tied to a live source via `applies`/`auraId`, unapplied when the source leaves play): this Op\'s effect is generated by a RESOLVING ability (CR 611.2c), so it does NOT depend on its source (Guide of Souls) remaining on the battlefield — the target stays an Angel even after Guide of Souls dies. Writes the SAME `grantedSubtypesAdd` instance markers the static effect uses, keyed to the `"indefinite"` sentinel source id, mirroring `SpellContext.setSupertype`\'s indefinite CR 205.4a pattern exactly (Arcum\'s Weathervane) — no new storage shape. `target` is an announced slot, the resolving source (`$source`), or a forEach `$each`; `subtype` is the single subtype string added. No-op for a non-permanent target or one that has left the battlefield (CR 608.2b). One optional payload rides the Op (issue #2471): `enchantRestriction` is the enchant clause granted TOGETHER with an `"Aura"` subtype — CR 303.4 "What an Aura can be attached to is defined by its enchant keyword ability", the Necromancy shape "it becomes an Aura with enchant creature". It is stamped on the instance as `CardInstanceState.grantedEnchantRestriction` and read by the single predicate `resolveEnchantRestriction` (gre/state.ts) behind both the CR 303.4c/704.5m attachment SBA and the CR 303.4f non-cast host scan, ALONGSIDE any printed clause rather than in place of it (CR 702.5c: all instances of enchant apply, the host must match every one); without it a permanent flipped to an Aura has no restriction the SBA can read and is binned the instant it attaches. The granted clause is BATTLEFIELD-SCOPED (CR 400.7) — cleared on every departure and before every entry-time legality question, so the offered and the enforced host set never read different data for the same object. Rejected by the validator on any subtype other than `"Aura"`. `types`/`players` mirror the printed `targetRequirement` normalization; `host` is an object selector resolved to a concrete instance id AT GRANT TIME (CR 303.4\'s specific-object form, "enchant creature put onto the battlefield with Necromancy") so the stored restriction stays plain JSON.',
    },
    {
        op: "setColor",
        status: "implemented",
        cr: "613.1e",
        binding: "SpellContext.setColorOverride",
        note: 'Sets a target\'s color(s), replacing all other color derivation (layer 5, CR 613.1e, issue #1083). A thin declarative skin over the SpellContext primitive `setColorOverride`, one execution path (ADR 0045). `target` is an announced slot (a permanent or a spell — "target spell or permanent becomes the color of your choice", Blind Seer), the resolving source (`$source` — a self-color-change activated ability, Rainbow Crow / Tidal Visionary / Metathran Transport), or a forEach `$each` (Sway of Illusion\'s "any number of target creatures", paired with the new `forEach { set: "targets" }` selector below). `duration` (issue #1065) is meaningful for a permanent target only — an "until end of turn" reversion; omitted is indefinite (Dream Coat / Shyft-style, ignored for a spell target). A "choose one of five colors, then set it" modal effect composes with the pre-existing `optionChoice` Op (one mode per color, each a single-Op `setColor` body) — no new choice-kind construct needed (ADR 0045 "generalize, don\'t add"). Was `EFFECT_OP_BACKLOG`\'s `setColor` reservation (CR 613.1e, ~7 blocked closures) — promoted here.',
    },
    {
        op: "addTextChange",
        status: "implemented",
        cr: "612.1 / 613.1c",
        binding: "SpellContext.addTextChange",
        note: 'A one-shot TEXT-CHANGING effect (CR 612.1, layer 3 per CR 613.1c, issue #2763): "change the text of target spell or permanent by replacing all instances of one color word with another[ or one basic land type with another][ until end of turn]" (Sleight of Mind, Magical Hack, Crystal Spray, Mind Bend; Balduvian Shaman\'s activated ability). A thin declarative skin over `SpellContext.addTextChange`, one execution path (ADR 0045), writing one row of the target\'s `textChangeHolds` ledger. The Op owns BOTH picks, made by the resolving controller: the REPLACED word is one the target\'s text actually uses as a word of a family named in `kinds` (`"color-word"`, `"land-type"`; CR 612.2 — read through `getColorWordsPresent` / `getLandTypesPresent`), a lone candidate taken without a prompt and none skipping the Op; then the REPLACEMENT is another word of that same family. `target` is an announced slot (a permanent or a spell), `$source` or a forEach `$each`. `duration` ends the change at a phase boundary (the phase-boundary purge drops the ledger row); OMITTED = INDEFINITE (CR 611.2a), mirroring `setColor`\'s split. SCOPE: colour words and basic land types — a creature-type change (Artificial Evolution) is a different word family this Op does not read.',
    },
    {
        op: "setSubtype",
        status: "implemented",
        cr: "305.7",
        binding: "SpellContext.setSubtypesUntil",
        note: 'Replaces a target land\'s subtypes for a limited duration (layer 4, CR 305.7, issue #1083). A thin declarative skin over the SpellContext primitive `setSubtypesUntil`, one execution path (ADR 0045). Distinct from `addSubtype` above (which ADDS a subtype INDEFINITELY, keeping the printed ones): this Op REPLACES the target\'s subtypes outright and reverts at `duration` when one is given; `duration` is OPTIONAL since issue #1746 and an omitted one replaces INDEFINITELY (CR 611.2a — Figure of Destiny\'s staged respec) — the "target land becomes a Swamp / the basic land type of your choice until end of turn" template (Orcish Farmer / Slimy Kavu precedent `resolve()` closures now composable as a DSL Op; Dream Thrush\'s "{T}: Target land becomes the basic land type of your choice until end of turn" pairs it with `optionChoice`, one mode per basic land type). Was never reserved under its own name in `EFFECT_OP_BACKLOG` — the gap was discovered and closed directly (issue #1083). SOURCE-TRACKED DURATION (issue #10503): `whileSourceRemains: true` (exclusive with `duration`) makes the replacement last "for as long as this creature remains on the battlefield" (CR 611.2b — Tide Shaper\'s "target land becomes an Island …"), routed to `SpellContext.setSubtypesWhileSourceRemains`: a Continuous Effects Registry entry affecting the target with the RESOLVING permanent as its `source` expiry — applied only while that permanent is on the battlefield (`layers2to5EffectsFor`), spliced at its departure or phase-out (`releaseSourceLinkedEffects`, CR 400.7 / 702.26f), and a no-op when the source has already left before resolution (the duration never starts).',
    },
    {
        op: "animate",
        status: "implemented",
        cr: "208.2 / 611.1",
        binding: "SpellContext.animateAsCreature",
        note: 'Turns a permanent into a creature with a given base P/T, optional subtype/additionalTypes/permanently-granted keyword abilities, for `duration` (a temporary Mishra\'s-Factory-style animation, CR 611.2) or INDEFINITELY when `duration` is omitted (CR 611.2a — no revert until the permanent leaves the battlefield). A thin declarative skin over the pre-existing SpellContext primitive `animateAsCreature` (previously reachable only from a `resolve()` closure — Mishra\'s Factory, atq/colorless.ts — never a DSL Op), one execution path (ADR 0045). `target` is an announced slot, the resolving source (`$source`), or a forEach `$each`; `power`/`toughness` are the animation\'s base stats (a later `counters`/`pump` Op still applies on top, CR 613.4). Issue #1317 (Earthbend N, TLA — Badgermole Cub): `animate` (0/0, NO subtype — CR 701.66a grants the card type Creature "in addition to its other types", not a creature subtype; `grantedAbilities: ["haste"]`, no `duration`; corrected in issue #2446 after shipping with an ungranted `subtype: "Elemental"`) composes with the pre-existing `counters` Op (`action: "add"`, "+1/+1", count N) to fully decompose CR 701.66a\'s "Target land you control becomes a 0/0 land creature with haste in addition to its other types. Put N +1/+1 counters on it." — no earthbend-specific Op needed (primitive-reuse mandate). Issue #1470 closed the INDEFINITE animation\'s CR 400.7 end-of-life gap: an animation mutates the instance IN PLACE (`types`/`subtypes`/`power`/`toughness`), and a `duration`-less one has no tick to revert it, so a land that left the battlefield and came back was still a 0/0 creature-land with the granted haste. `resetBattlefieldTransientState` (`gre/state.ts`) — the shared chokepoint for both the hand/library departure and every reanimation-style ENTRY — now calls the exported `revertAnimation` and splices the animation-granted keywords back out of `staticAbilities`, so the returning object is a plain land (also fixing the same class for a bounced manland). Issue #1872 added the OPTIONAL `colors` field — the layer-5 colour clause every coloured manland prints ("becomes a 3/2 BLUE AND BLACK Elemental creature", Creeping Tar Pit; "4/4 white and blue", Celestial Colonnade, wwk/colorless.ts). It is NOT a second colour channel: `animateAsCreature` routes it through `applyColorOverrideToPermanent` (gre/state.ts), the exact write `SpellContext.setColorOverride` — the `setColor` Op\'s primitive — performs, so CR 105.3 ("the new color replaces all previous colors the object had") and CR 613.1e layer 5 hold identically for both, and the colour reverts through the SAME `temporaryColorOverride` record `tickAllDurations` already ticks, at exactly the phase boundary the P/T and type line revert at. It sits INSIDE the one-animation-at-a-time guard, so a second application no-ops like `subtype`/`additionalTypes`. OMITTED leaves the printed colour alone, which is why the four colourless animate call sites (Mishra\'s Factory, Jade Statue, Balduvian Conjurer, Badgermole Cub/earthbend) pass nothing — none of their Oracle lines carries a colour clause (CR 105.2). The validator rejects an EMPTY `colors` array (unlike `setColor`, whose `[]` means "becomes colourless" and is a real template): no animate clause reads that way, so `[]` there is a typo that would silently blank a coloured permanent. See the `earthbend` row below for the keyword\'s own census entry. Issue #10511 added the OPTIONAL `allCreatureTypes: true` field — "becomes a 2/2 creature WITH ALL CREATURE TYPES" (Mutavault, mor/colorless.ts; CR 205.3m): the animation record carries one flag (`addedAllCreatureTypes`), which the layer-4 derivation (`layers2to5EffectsFor`) expands to the whole `CREATURE_SUBTYPES` list in the SAME `subtype-change` add as `subtype`, at the animation\'s own timestamp (CR 613.7), so the types leave with the animation. NOT changeling: CR 702.73a is a definition-level CDA that is never granted. Issue #10555 widened `power`/`toughness` to `EffectValue`s (a literal, 0 included, or a value read off the game — Karn, the Great Creator\'s "power and toughness each equal to its mana value" is `{ manaValue: { of: { target: 0 } } }`): CR 608.2h, the interpreter resolves them ONCE, when the effect is applied, and hands the primitive the locked numbers; a declared stat that cannot be answered (its object gone, CR 608.2b) skips the Op. The Bot valuer grounds them like any amount, so literal animations price as before.',
    },
    {
        op: "setBasePT",
        status: "implemented",
        cr: "613.4b",
        binding: "SpellContext.setBasePT",
        note: 'SET a permanent\'s base power and/or toughness to a fixed characteristic value (CR 613.4b layer 7b), locked at resolution (CR 611.2), for `duration` (issue #1318). A thin declarative skin over the pre-existing SpellContext primitive `setBasePT` (previously reachable only from `resolve()` closures — Sorceress Queen, Island of Wak-Wak, Singing Tree, the 5/5 set), one execution path (ADR 0045). Distinct from `pump` (a layer-7c RELATIVE +N/+N modifier) and from `animate` (a layer-7a base-P/T set that ALSO turns the permanent into a creature): this is the standalone "has base power and toughness N/N" / "has base power 0" set on a permanent that is ALREADY a creature. `power`/`toughness` are each OPTIONAL non-negative-int characteristics (0 is legal, CR 107.4b); an omitted stat is left untouched (Island of Wak-Wak sets only power) — at least one is required. `target` is an announced slot, `$source`, or a forEach `$each`. SCOPE: literal fixed values only — the P/T-snapshot form (Wood Elemental / Sentinel: "base P/T equal to the target\'s power") and the additive-count form (leg/black: "1 plus the creatures in your graveyard") stay resolve(), blocked on a value-from-target ref / additive-count construct, NOT on this Op.',
    },
    {
        op: "addCardType",
        status: "implemented",
        cr: "205.1b / 613.1d",
        binding: "SpellContext.addCardType",
        note: 'ADD one card type to a permanent, keeping every type it already has (CR 205.1b "in addition to its other types"; layer 4, CR 613.1d), for `duration` or INDEFINITELY when it is omitted (CR 611.2a). Issue #3725: Ashnod\'s Transmogrant\'s "That creature becomes an artifact in addition to its other types" (indefinite, and the source is sacrificed as a cost, so the effect must outlive it — CR 611.2c) and Liquimetal Coating\'s "{T}: Target permanent becomes an artifact in addition to its other types until end of turn" (issue #10556). A thin declarative skin over the SpellContext primitive `addCardType`, one execution path (ADR 0045), which writes ONE Continuous Effects Registry entry (ADR 0082): layer 4, `type-change` `add` payload, `duration` or `indefinite` expiry, affected = the one instance — so the registry tick ends a timed one at its boundary and `purgeContinuousEffectsForInstance` drops it when the permanent leaves (CR 400.7), with no instance field. The ADD polarity of `setCardTypes` (which REPLACES the line) and the card-type twin of `addSubtype`; distinct from `animate`, which also sets base P/T (layer 7a) — this Op touches the type line only. Emitted by the `addCardType` verb frame (`convex/oracle/grammar/shared/verbFrames.ts`), artifact only (the only non-"perpetually" card type the corpus adds this way).',
    },
    {
        op: "setCardTypes",
        status: "implemented",
        cr: "205.1a",
        binding: "SpellContext.setCardTypes",
        note: 'SET a permanent\'s card types, REPLACING every type it currently has, INDEFINITELY (CR 205.1a "the new card type(s) replaces any existing card types"; layer 4, CR 613.1d) unless a `duration` is given (CR 611.2a). Issue #2361, Oko, Thief of Crowns\' "+1: Target artifact or creature loses all abilities and becomes a green Elk creature with base power and toughness 3/3" — an artifact target stops being an artifact, per the printed ruling ("The creature keeps any supertypes (such as legendary) it has, but loses any other card types it has (such as artifact)"). A thin declarative skin over the SpellContext primitive `setCardTypes`, one execution path (ADR 0045); the indefinite form writes a `typeLineHolds` row, which `revertTypeProvenance` deletes on a zone change (CR 400.7). DISTINCT from `animate`, which ADDS Creature (plus `additionalTypes`) on top of the printed line — the CR 205.1b "that\'s still a land" template — and sets base P/T in the same breath; this Op replaces and touches P/T not at all (pair it with `setBasePT`). SCOPE: card TYPES only. Supertypes are a separate field and are untouched (CR 205.1a). The CR 205.1a correlated-subtype clause ("If an object\'s card type is removed, the subtypes correlated with that card type ... are also removed") is derived by layer 4 from the card types this Op removes (`correlatedSubtypes`, `gre/layers2to5.ts`), for as long as they are gone: never pair it with `setSubtype []`, only with a `setSubtype` for a subtype the Oracle line names. SCOPE (issue #2993): this Op is the AFTER-THE-FACT form, for a permanent ALREADY on the battlefield (Oko\'s `+1`). A permanent that must ENTER with the new type line ("return it to the battlefield. It\'s an enchantment." — the DSK "Enduring" cycle) is `moveZone`\'s own `entersAs` field, not a trailing call to this Op: the entry-side CR 400.7 reset wipes a line set before the move, and a line set after it arrives too late for `emitPermanentEntered` (CR 603.6a). Both write the SAME provenance through the SAME card-level helper `applyCardTypeSet` (`gre/state.ts`), so there is still ONE layer-4 card-type write in the engine. Issue #10555 added an OPTIONAL `duration` (CR 611.2a): the same whole-line set for a stated duration, as a Continuous Effects Registry layer-4 `type-change { set }` entry with a `duration` expiry that the registry\'s own boundary tick removes, so the printed line returns.',
    },
    {
        op: "loseAllAbilities",
        status: "implemented",
        cr: "613.1f",
        binding: "SpellContext.loseAllAbilities",
        note: 'A target permanent LOSES ALL ABILITIES, INDEFINITELY unless a `duration` is given (CR 613.1f layer 6 — ability-removing effects; CR 611.2c — generated by a RESOLVING ability, so it does not depend on its source and never reverts). Issue #2361, Oko, Thief of Crowns\' "+1: Target artifact or creature loses all abilities ..."; printed ruling: "The effects of Oko\'s second ability lasts indefinitely. It doesn\'t expire during the cleanup step or if you or Oko leave the game." A thin declarative skin over the SpellContext primitive `loseAllAbilities`, one execution path (ADR 0045). The ONE-SHOT arm of a mechanic whose CONTINUOUS arm is the `ability-loss` static effect (Titania\'s Song): both go through the single shared applier `applyAbilityLossHold` (`gre/state.ts`), writing `abilitiesSuppressedBy` plus one `removedKeywords` entry per stripped keyword, so keyword, activated, triggered and intrinsic mana abilities all stop functioning by one mechanism (`abilityLossTimestamp` / `grantOutrankedByAbilityLoss`, `gre/activatedAbilities.ts`), on the client preview too. The hold is keyed to the `"indefinite"` sentinel source id that no live permanent\'s instance id can match, so `stopApplyingStaticEffects` never releases it; each resolution restamps a FRESH layer timestamp, so a LATER grant survives the strip (CR 613.7, printed ruling: "If the affected creature gains an ability after Oko\'s second ability resolves, it will keep that ability"). DURATION (CR 611.2a): with an optional `duration` ("until end of turn") the strip is a layer-6 `ability-loss` entry of the Continuous Effects Registry, which the registry\'s boundary tick ends. SCOPE: no ability filter — a SELECTIVE removal is the `keyword-remove` static effect\'s job.',
    },
    {
        op: "loseAllAbilitiesWhileSourceRemains",
        status: "implemented",
        cr: "613.1f",
        binding: "SpellContext.loseAllAbilitiesWhileSourceRemains",
        note: "A target permanent LOSES ALL ABILITIES for as long as the CURRENTLY-RESOLVING permanent remains on the battlefield (CR 613.1f layer 6; CR 611.2b \"for as long as . . .\" duration) — the SOURCE-KEYED sibling of `loseAllAbilities` immediately above (indefinite, sentinel-keyed, never reverts). Issue #1562, Tishana's Tidebinder (LCI): \"When this creature enters, counter up to one target activated or triggered ability. If an ability of an artifact, creature, or planeswalker is countered this way, that permanent loses all abilities for as long as this creature remains on the battlefield.\" A thin declarative skin over the SpellContext primitive `loseAllAbilitiesWhileSourceRemains`, one execution path (ADR 0045). Goes through the SAME shared applier `applyAbilityLossHold` (`gre/state.ts`) as `loseAllAbilities` and the continuous `ability-loss` static effect (Titania's Song), keyed here to the RESOLVING permanent's OWN battlefield instance id — exactly the call shape `beginApplyingStaticEffects`'s `ability-loss` branch already uses for Titania's Song — so no new persisted field and no bespoke teardown are needed: `stopApplyingStaticEffects`, called unconditionally whenever ANY permanent leaves the battlefield (`removePermanentTo`, the single funnel for every departure path), releases this hold the moment the resolving permanent itself leaves, identically to how it already releases Titania's Song's. `target` is an ANNOUNCED TARGET SLOT (`EffectTargetRef`, the bare `{ target: n }` shape `counter` also uses — not the broader `EffectObjectSelector` every other ability-loss/type-change Op takes): built for the counter-then-rider template, where CR 113.7a's countered-ability stack item borrows its source permanent's own battlefield id, so the slot resolves to the permanent even though its announced kind says \"spell\". Optional `filter` gates the strip on the target's LIVE battlefield characteristics (read through `objectMatchesFilter`'s own `toPermanentFilter`/`getBattlefieldIds` reader) — Tidebinder's \"artifact, creature, or planeswalker\" restriction; omitted applies unconditionally. A FRESH layer timestamp (CR 613.7) lets a LATER grant survive the strip, mirroring `loseAllAbilities`.",
    },
    {
        op: "libraryLook",
        status: "implemented",
        cr: "701.20",
        binding: "SpellContext.shuffleLibrary",
        note: 'Shuffle a player\'s library (CR 701.24, issue #844). A thin declarative skin over the SpellContext primitive `shuffleLibrary`, one execution path (ADR 0045): `action: "shuffle"` → shuffleLibrary (the seeded PRNG reorder that also clears every card\'s persistent knowledge, ADR 0026 — the "then shuffle" tail of a tutor, Winds of Change / Timetwister-style whole-deck randomization). `player` names whose library: the resolving controller (`"controller"`), an announced target-slot player (`{ target: N }`), or a forEach `$each` (a per-player shuffle). SCOPE (issue #844): only the `shuffle` primitive is folded — it is the one CR 401 / 701.24 library primitive expressible as a pure declarative Op (no runtime value read back into the effect). The classifier proposed folding `peekLibraryTop` / `reorderLibraryTop` too, but every closure that calls them either reads an opaque `choice` result back into `reorderLibraryTop` (Ponder, Preordain, Portent, Drafna\'s Restoration — a reorder-FROM-choice the DSL can\'t yet express) or drives a mill loop off the live top id (Millstone, Thought Scour, Ray of Erasure, Deep Spawn — needs a `mill` Op). Both later shipped as their own Ops, `scryReorder` and `mill` (issue #885). SECOND ACTION (issue #11071, CR 701.20e): `action: "look"` + `count` + optional `bind` — the library\'s OWNER privately looks at its top `count` cards (`peekLibraryTop` → `markKnown` to the owner alone → a `notifyReveal` look dialog) and `bind` records that window as a PICKS binding LATER Ops consume, so a decision can sit between the look and the pick (Birthing Ritual: look at seven, THEN may sacrifice, THEN put a creature card "from among those cards"). The pick is the existing `choice { kind: "choose-library-card", candidates: [{ ref }] }`, which the validator admits over a looked window only when its chooser and zone owner are the looker; the remainder goes through `moveZone { cards, from: "library", to: "library-bottom-random" }`. Never suspends.',
    },
    {
        op: "shuffleSelfIntoLibrary",
        status: "implemented",
        cr: "608.2",
        binding: "SpellContext.shuffleSelfIntoLibrary",
        note: "The resolving spell shuffles ITSELF into its owner's library instead of its graveyard (CR 608.2m default / CR 701.24 shuffle, issue #898: \"Shuffle Green Sun's Zenith into its owner's library\"). A thin declarative skin over the single SpellContext primitive `shuffleSelfIntoLibrary`, one execution path (ADR 0045): the primitive flags the CURRENTLY-RESOLVING stack item (`shuffleIntoLibraryOnResolve`), which `finalizeSpellResolution` (convex/gre/state.ts) checks BEFORE the normal graveyard placement — mirroring the existing `exileSelf` self-redirect design (Recall, CR 608.2 \"Exile <this spell>\") exactly, but targeting the library (reusing the same seeded-PRNG shuffle + knowledge-clear as `shuffleLibrary`/`libraryLook`) instead of exile. Unlike `exileSelf` (which has no DSL Op — every card using it is `resolve()`), this IS exposed as an Op because Green Sun's Zenith is a DSL-first card (ADR 0045) with no other reason to fall back to `resolve()`. No parameters: it always applies to the currently-resolving spell card; no-op for an ability (no card to move) or a spell copy (CR 707.10 — a copy ceases to exist, it is never shuffled anywhere).",
    },
    {
        op: "returnSelfToHand",
        status: "implemented",
        cr: "608.2n",
        binding: "SpellContext.returnSelfToHand",
        note: "The resolving spell returns ITSELF to its owner's hand instead of being put into its graveyard as the final part of its resolution (CR 608.2n default, issue #10786: \"If you control a white permanent, return View from Above to its owner's hand\"). The hand sibling of `exileSelf` / `shuffleSelfIntoLibrary`: a thin declarative skin over the SpellContext primitive `returnSelfToHand`, which moves the card to the hand WHERE THE INSTRUCTION IS PRINTED (CR 608.2c — Hanabi Blast's \"then discard a card at random\" can pick it), public knowledge kept (CR 400.2); the stack item stays as the resolution's husk, marked `leftStackDuringResolution` so `finalizeSpellResolution` (convex/gre/state.ts) moves nothing. No-op for an ability or a spell copy (CR 707.10a); flashback's exile-instead rider still exiles it (CR 702.34a). Emitted by the moveZone frame's \"Return {self} to its owner's hand\" at a resolving-spell site (`lowerMoveFrame`).",
    },
    {
        op: "scryReorder",
        status: "implemented",
        cr: "701.22",
        mechanicId: "scry",
        binding: "SpellContext.orderTop",
        note: "Look at / reorder the top of a library (CR 401.4 look, CR 701.22 Scry, CR 701.25 Surveil, order-only; issue #885). A thin declarative skin over the single SpellContext primitive `orderTop` — the reusable drag-picker the imperative scry/surveil/put-back cards already share — one execution path (ADR 0045). SUSPENDS like `choice`/`mayPay`: the first execution raises the `order-top` PendingChoice on the top `count` cards (projected face-up as `libraryPeek`); on resume the KEPT cards return to the top in the chooser's order and the un-kept cards go to `destination` (`library-bottom` = Scry, Preordain; `graveyard` = Surveil; `none` = order-only, Ponder). The reorder-FROM-choice half deferred out of libraryLook (issue #844): its pick is consumed internally by `orderTop`; an optional `bindAll` (surveil only) binds the cards it put into the graveyard as a picks set a later Op reads (issue #15045). The mill loop the same backlog note bundled ships as the separate `mill` Op below (a deterministic move, no choice).",
    },
    {
        op: "exileTopOfLibrary",
        status: "implemented",
        cr: "701.13",
        mechanicId: "exile",
        binding:
            "SpellContext.peekLibraryTop + moveCardById (library \u2192 exile loop) + linkExileToSource",
        note: 'CR 701.13 Exile / CR 406.3 (issue #3235) \u2014 move the top `count` cards of a library to their owner\'s exile, FACE UP. The impulse first leg: "Exile the top three cards of your library. Until the end of your next turn, you may play those cards" (The Legend of Roku, chapter I). A SIBLING of `mill`, deliberately not a widening of it: CR 701.17a defines milling as putting cards "into their graveyard", so a `mill` Op carrying a destination would misname the very action this registry is the name authority for \u2014 one verb, one zone change. Composition only, no new SpellContext primitive (ADR 0045 primitive reuse): the same `peekLibraryTop` window plus a per-card `moveCardById(player, id, "library", "exile")` loop that `lookDistribute`\'s `destination: "exile"` leg already runs, plus the CR 607 `linkExileToSource` stamp `hideaway` uses. It closes the gap Elkin Bottle (ice/colorless.ts) confesses in prose \u2014 "exile-top + cast-from-exile has no Op skin yet" \u2014 which is why that card reaches its impulse through a `resolve()` closure. FACE UP (CR 406.3): every Oracle text that reaches this Op says plainly "exile the top N cards", never "face down", so the open-zone default holds and both players may examine them; a face-down impulse is `hideaway`\'s job and has its own Op. `linkToSource` (CR 607 / 406.6) stamps each exiled card with the resolving source\'s instance id so a later Op \u2014 in this script or in a LINKED second ability \u2014 names exactly these cards through `{ exiledWithSource: true }`; `bindAll` publishes the same set as a picks binding (`mill`\'s own shape, issue #2600) for a consumer in the SAME script. The two are orthogonal and both optional \u2014 a bare "exile the top card" with no follow-up sets neither. `count` defaults to 1 (the unnumbered "exile the top card" shape); a non-positive count, an empty library and a short library are all clean CR 608.2b outcomes \u2014 nothing, nothing, and what is there. FACE DOWN (issue #7295, CR 406.3): `faceDown: true` is the "look at the top N cards of your library and exile them face down" shape (Flameshape) — exactly the top N, known to `player` alone (they looked). The batched `moveCardsById` takes the knower and stamps the SAME `knownTo` + `face-down-exile` marker `SpellContext.exileFaceDown` writes (`exileFaceDownCard`), inside the one batch so the instruction stays ONE `CARDS_EXILED` occurrence. `projectExileCard` re-derives the per-viewer gate: the controller\'s projection carries the real identity, every other viewer\'s the FACE_DOWN_CARD_ID sentinel. `knownTo` (CR 406.3) names a looker other than the library owner ("Target opponent exiles the top X cards of their library face down. You may look at …" — Outrageous Robbery, `knownTo: "controller"`); omitted, the owner is the knower. `knownTo: "nobody"` is a face-down exile that grants no look, the owner included (Doomsday Excruciator). Orthogonal to the permission — pair it with `grantCastFromExile`\'s `{ exiledWithSource: true }` + `condition` to play them.',
    },
    {
        op: "mill",
        status: "implemented",
        cr: "701.17",
        mechanicId: "mill",
        binding: "SpellContext.millCards",
        note: 'Mill: move the top `count` cards of a player\'s library into their graveyard (CR 701.17, issue #885). A thin declarative skin over the single `millCards` SpellContext primitive (issue #1055 — the mill twin of `drawCards`), one execution path (ADR 0045): `millCards` re-reads the LIVE top id each pass and moves it library → graveyard, stopping early when the library empties (CR 701.17a). Deterministic — no player choice, so unlike `scryReorder` it does not suspend. `player` names whose library is milled (an announced target slot — "target player mills N"; the resolving controller; or a forEach `$each`); `count` is the number milled. EMITS a CARD_MILLED event per card (issue #1055) so "when this card is put into your graveyard from your library" self-triggers fire (Gaea\'s Blessing) — the mill choke point, mirroring `drawCards`/CARD_DRAWN. Previously composed peekLibraryTop + moveCardById inline (no event); folded into `millCards` when the mill trigger shipped. Optional `bind` (issue #1095, Loafing Giant: "mill a card. If a land card was milled this way, …") snapshots the FIRST card that genuinely reached the graveyard, mirroring `discardAtRandom`\'s bind shape and family (a graveyard-card snapshot read back by `boundMatchesFilter`). `millCards` returns exactly the ids it emitted CARD_MILLED for, so the binding draws the SAME line that event does: a card a CR 614 graveyard-bound replacement (Yawgmoth\'s Will / Dauthi Voidwalker) redirected to exile was exiled, not milled, and never binds. Nothing binds when the library was empty or every card was redirected (CR 608.2b). Optional `bindAll` (issue #2600) binds that same set WHOLE — every id `millCards` returned, in mill order — as a PICKS binding rather than a snapshot one, written with the plain `noteChoice` a `choice` Op\'s picks use, so it is the identical `string[]` storage every picks consumer already reads (`forEach { set: "bound" }`, a bare `cards` ref, `if { picksNonEmpty }`) and no new binding kind enters the grammar. Its reason to exist is `choice.candidates` in a public zone: "mill three cards. You may put a land card from among them into your hand" scopes the pick to the three cards this Op just moved, where a bare graveyard filter would also reach a land milled five turns ago. The two fields coexist because they are different FAMILIES, not different amounts — `bind` is a CR 608.2h characteristics snapshot of the first card, `bindAll` a set of instance ids — so Loafing Giant\'s shipped first-card semantics are untouched. Optional `repeatWhile` (issue #7204, Grindstone: "If two cards that share a color were milled this way, repeat this process") mills `count` again while the condition holds over the cards the LAST pass genuinely milled — `"sharedColor"` = some two share a colour (CR 105.2; colourless shares none), read in the graveyard (CR 701.17c). A field, not a loop construct (ADR 0045 freezes the four) and not a sibling Op: it is still one mill instruction, and `bind`/`bindAll` cover every pass. Terminates because every pass shrinks the library and a pass milling fewer than two cannot share a colour. Known divergence (CR 701.17c): a card a CR 614 replacement redirected to exile was still milled but is not counted — the `bindAll` gap of docs/findings/3243-milled-card-redirected-out-of-the-graveyard.md.',
    },
    {
        op: "revealTopAndRoute",
        status: "implemented",
        cr: "701.20a",
        binding:
            "SpellContext.peekLibraryTop / getLibraryCards / markKnownToAll / notifyReveal / putFromLibraryOntoBattlefield / moveCardById",
        note: 'Reveal-and-route the top of a library (CR 701.20a reveal + CR 400.7 zone change) — "Reveal the top card of your library. If it\'s a land card, put it onto the battlefield. Otherwise, put it into your hand." (Nadu, Winged Wisdom). A thin declarative COMPOSITION over primitives that already exist — no new SpellContext primitive (ADR 0045 "generalize, don\'t add"): `peekLibraryTop` names the window, `getLibraryCards` snapshots the revealed cards\' characteristics BEFORE any of them move (routing card 1 onto the battlefield mutates the library, so a later card\'s filter must still read what was revealed), `markKnownToAll` + `notifyReveal` make the window public (the SAME persistent-grant + transient-dialog pair `lookDistribute`\'s reveal leg fires), and each card leaves the library through `putFromLibraryOntoBattlefield` (battlefield) or `moveCardById(player, id, "library", …)` (hand / graveyard / exile) — the exact two primitives `moveZone`\'s `cards` shape already dispatches between. DETERMINISTIC: the destination is dictated by the revealed card\'s OWN characteristics, so unlike `lookDistribute` / `scryReorder` / `revealAndCategorize` there is nothing for a player to pick and this Op NEVER suspends — which is precisely the gap it fills, since all three of those end in a pick from a revealed window and none can express "land → battlefield, everything else → hand". `routes` is an ORDERED, non-empty `{ filter, to }` list evaluated FIRST MATCH WINS per revealed card (write the more specific rule first); `fallback` is the Oracle text\'s "Otherwise, …" destination and is REQUIRED, so a non-matching card can never be silently stranded — `"stay"` declares a text with no otherwise-clause, leaving the non-matching card on top, revealed (CR 701.20b — a reveal does not move it; "If it\'s a land card, that player puts it into their hand.", Goblin Guide); `filter` is the same `EffectCardFilter` the hidden-zone `choice`/`count` constructs use, matched through the shared `matchesCardFilter`; `count` (optional, default 1) is how many top cards are revealed. `RevealRouteDestination` deliberately omits `"library"` — the card is already there, and "put it back on top / on the bottom" is `scryReorder`\'s job (it owns the ordering choice this Op has no use for). Every miss is a CR 608.2b no-op: an empty library reveals nothing AND fires no reveal dialog, a non-positive `count` is skipped, and a revealed id no longer in the library when it is routed is passed over.',
    },
    {
        op: "revealUntilMatch",
        status: "implemented",
        cr: "701.20a",
        binding:
            "SpellContext.peekLibraryTop / getLibraryCards / markKnownToAll / notifyReveal / putFromLibraryOntoBattlefield / moveCardById / shuffleLibrary",
        note: 'Reveal from the top of a library UNTIL a matching card is revealed (CR 701.20a reveal + CR 400.7 zone change, issue #2707) — "The first player may reveal cards from the top of their library until they reveal a creature card. If the first player does, that player puts that card onto the battlefield and all other cards revealed this way into their graveyard." (Oath of Druids). The "until" sibling of `revealTopAndRoute`: a thin declarative COMPOSITION over the SAME primitives, no new SpellContext primitive (ADR 0045 "generalize, don\'t add"). ONE `peekLibraryTop` call sized to the whole library names the window — it is the only primitive returning library ids in TOP-DOWN order, which is what "until" means, while `getLibraryCards` (order-agnostic) supplies the size and the characteristics, snapshotted BEFORE anything moves so routing the match onto the battlefield cannot invalidate the rest. `markKnownToAll` + `notifyReveal` make the revealed PREFIX public (the same persistent-grant + transient-dialog pair `revealTopAndRoute` and `explore` fire), and each card leaves the library through `putFromLibraryOntoBattlefield` (battlefield) or `moveCardById(player, id, "library", …)` (hand / graveyard / exile) — the exact two primitives `revealTopAndRoute` already dispatches between. WHY AN OP AND NOT A COMPOSITION (gre-development.md § Primitive reuse): decompose fails — no construct iterates a library top-down with a stop condition, `forEach` walks a FIXED set computed up front and nothing binds the top library card\'s characteristics before it moves; generalize fails — both neighbours take a FIXED window (`revealTopAndRoute` reveals `count` and routes each by what it is; `digMatchingToHand` reveals `look` and splits by a filter), and bolting an "until" mode onto either is the behaviour-changing flag ADR 0045 forbids on an Op whose whole contract is a fixed window; orthogonality holds — this is a zone operation parameterized by a filter and two destinations, not a card-shaped effect. DETERMINISTIC: nothing is chosen, so like `revealTopAndRoute` it NEVER suspends and the reveal dialog can never double-pop. The Oracle "may" is deliberately NOT modelled here — it is an `optionChoice` wrapping this Op, so optionality stays one construct and this Op stays one execution path. `filter` is the same `EffectCardFilter` the hidden-zone `choice`/`count` constructs use, matched through the shared `matchesCardFilter`; the walk stops AT the first match (inclusive — the matching card is itself revealed); `match` is where that card goes and `rest` where every other revealed card goes, both REQUIRED (an absent `rest` would silently strand the revealed prefix in the library, the same reason `revealTopAndRoute.fallback` is required; `match` has no sane default — "onto the battlefield" (Oath) and "into your hand" (Weatherlight) are equally printed). NO MATCH IN THE LIBRARY: the whole library is revealed and all of it goes to `rest` — the uniform behaviour of the "reveal until" family: the `match` leg\'s "that card" has no referent, so that clause is ignored (CR 101.3) while `rest` is carried out as far as possible (CR 609.3); that is precisely why Oath\'s clause is a "may". `bind` (issue #2608, Etali, Primal Conqueror) is a PICKS binding of the matching card\'s id, never a snapshot (a snapshot\'s TargetSelection KIND would vary with `match`); captured only on a match. Declared inside a `forEach` body, it reads past the construct as the UNION of every iteration\'s capture — "the nonland cards exiled this way" across each player\'s walk. Every other miss is the same CR 101.3 no-op: an unresolvable player and an empty library both reveal nothing AND fire no dialog, and a revealed id no longer in the library when it is routed is passed over. SHUFFLE-BACK REST (CR 701.24a, Thicket Elemental): `rest` additionally accepts `"shuffleIntoLibrary"` (`RevealUntilRestDestination`) — "put that card onto the battlefield and shuffle all other cards revealed this way into your library": the other revealed cards never leave the library, and after the match is routed the Op calls `shuffleLibrary` EXACTLY ONCE, which also ends the reveal (CR 701.20d — `shuffleLibrary` clears every library card\'s knowledge). A walk with no match still shuffles (the whole library was revealed, CR 609.3); an empty library reveals and shuffles nothing. The value lives on this Op\'s `rest` only, never on the shared `RevealRouteDestination`: `revealTopAndRoute` leaves reordering to `scryReorder`, and a separate trailing shuffle step would make the shuffle forgettable and separable from the reveal. N MATCHES, TAPPED, RANDOM BOTTOM (issue #10561, U.S.S. Voyager, Lone Wanderer — "reveal cards from the top of your library until you reveal two land cards. Put those land cards onto the battlefield tapped and the rest on the bottom of your library in a random order"): optional `matchCount` (default 1) stops the walk at the Nth match and routes every match to `match` (a library holding fewer is revealed whole and its matches still routed, CR 609.3); optional `tapped` (only with `match: "battlefield"`) is the authored `entersTapped` entry (CR 110.5b); `rest: "libraryBottomRandom"` lifts the rest out of the library and re-appends it below everything else in a seeded random order through `putCardsOnBottomInRandomOrder`\'s in-place `from: "library"` shape, clearing its knowledge (the reveal ends, ADR 0026). The whole rest prefix is routed before any match, so an entering match sees the milled cards already in the graveyard. `bind` captures every match. TOTAL MANA VALUE (Improvisation Capstone — "exile cards from the top of your library until you exile cards with total mana value 4 or greater"): optional `matchTotalManaValue`, exclusive with `matchCount`, stops the walk at the match that brings the matches\' total mana value (CR 202.3) to the number or past it; `filter: {}` counts every card, and a library that never reaches it is walked whole (CR 609.3).',
    },
    {
        op: "explore",
        status: "implemented",
        cr: "701.44",
        mechanicId: "explore",
        binding:
            "SpellContext.peekLibraryTop / getLibraryCards / markKnownToAll / notifyReveal / moveCardById / addCounter / orderTop",
        note: 'CR 701.44 — the Explore keyword action: "Target creature you control explores." A thin declarative COMPOSITION over primitives that already exist — no new SpellContext primitive (ADR 0045 "generalize, don\'t add"): `peekLibraryTop` + `getLibraryCards` name and read the revealed card, `markKnownToAll` + `notifyReveal` make it public (the SAME persistent-grant + transient-dialog pair `revealTopAndRoute` fires), `moveCardById(player, id, "library", "hand")` is the land branch, `addCounter` puts the +1/+1 counter on the exploring permanent, and the "may put the revealed card into their graveyard" tail is `orderTop` at `n: 1, destination: "graveyard"` — the Surveil 1 drag picker (CR 701.25), which is exactly what that clause is, so the keep-or-bin decision reuses the shipped `order-top` PendingChoice, its `libraryPeek` projection and its bot handling instead of growing a fourth binary-choice family. WHY AN OP AND NOT A COMPOSITION (gre-development.md § Primitive reuse): the closest Op, `revealTopAndRoute`, routes a revealed card by WHAT IT IS with nothing to decide and deliberately never suspends — it can neither put a counter on a SECOND object nor raise the graveyard-or-top choice; widening it with a per-route effects body would turn the one deterministic reveal Op into a suspending one and make it card-shaped. A `bind`/`if` composition cannot start either: no construct binds the top LIBRARY card\'s characteristics before it moves. Explore is also a named CR 701 keyword action many printed cards reference BY NAME, so it earns the vocabulary entry. SUSPENDS on the nonland branch, so the executor runs TWICE (CR 608.3 — the interpreter re-enters at THIS Op, not at position 0); the reveal dialog and the +1/+1 counter are fenced behind a `noteChoice` latch keyed by the Op\'s own checkpoint index, so two `explore` Ops in one script never share it and a resumed pass can neither re-pop the dialog nor place a second counter. The counter is placed BEFORE the choice is raised, the order CR 701.44a states. `target` names the exploring PERMANENT; the library, hand and graveyard are all THAT permanent\'s controller\'s (CR 701.44a), never the ability\'s controller\'s. Every clause of CR 701.44a ships whole; the other three subrules are scoped out, and the scope is ENFORCED rather than asserted. CR 701.44b ("explores even if those actions were impossible") is observable only through a "whenever a permanent you control explores" trigger and no such card is in the pool — there is no EXPLORED GameEventType and this Op emits none. CR 701.44c (last known information) and CR 701.44d (the controller\'s CHOICE of which of several simultaneously-exploring permanents goes first) are reachable only by exploring more than one permanent at once — an `explore` inside a `forEach` body — which validateEffectOpList REJECTS outright, because a frozen forEach walk would answer both wrongly (fixed order in place of 701.44d\'s choice; a skipped explore on an uncaptured `$each` in place of 701.44c\'s LKI explore). Failing closed keeps "exactly one permanent" true rather than aspirational: a future "each creature you control explores" card gets a hard error and the 701.44d work it needs. Shipped on the Map token (cards/abilities/tokens/mapToken.ts) and Sentinel of the Nameless City (sets/lci/green.ts).',
    },
    {
        op: "hideaway",
        status: "implemented",
        cr: "702.75",
        mechanicId: "hideaway",
        binding:
            "SpellContext.peekLibraryTop / requestChoice / exileFaceDown / linkExileToSource / reorderLibraryTop",
        note: "Effect Script Op for the CR 702.75a HIDEAWAY keyword (issue #783): look at the top `look` cards of `player`'s library, exile ONE of them FACE DOWN, and put the rest on the bottom of that library in a random order. Emitted ONLY by `expandHideaway` (convex/cards/abilities/hideaway.ts) from a card's bare `hideaway N` keyword string — a card never writes this Op by hand. Structurally `lookDistribute` with the kept card routed to face-down, source-LINKED exile instead of to hand, and it reuses lookDistribute's machinery verbatim: `peekLibraryTop(look)` names the window, ONE suspending `look-distribute` `requestChoice` (candidateIds = the looked-at ids, count EXACTLY 1, `randomizeRest` so the client mounts the simple grid rather than the bottom-ordering drag) drives the pick, and the shared `bottomLookedAtCards` tail bottoms the remainder with `randomBottom` (CR 401.4's random order is unobservable for face-down library cards, so no ordering pick and no `markKnown`). No new SpellContext primitive, per the \"generalize, don't add\" primitive-reuse rule — the two pieces `lookDistribute` lacks already existed: `exileFaceDown` (ADR 0026, PRD #338) grants `knownTo: [controller]` so the exiled card's identity is visible to its controller ALONE and `projectExileCard` re-derives that per-viewer gate on the wire (CR 406.3 — the controller may keep looking until the card leaves exile; every other viewer sees the FACE_DOWN_CARD_ID sentinel, still pinned to the permanent since the association is public but the identity is not), and `linkExileToSource` (issue #791) stamps the CR 607 / 406.6 LINK to the resolving ability's source permanent, which the card's own later \"you may play the exiled card\" ability reads back via `grantCastFromExile`'s `{ exiledWithSource: true }` selector — the only way a SECOND ability can name what a FIRST ability exiled (a `bind` cannot span two separate resolutions). Deliberately UNPARAMETRIZED beyond `look`: exactly one card is exiled (CR 702.75a, so no `take`), any looked-at card is eligible (no `filter`), it is not a \"may\" (no `optional`), the rest always go to the library bottom in a random order (no `destination` / `randomBottom`), the look is private and the exile face down (no `reveal`), and nothing later in the SAME script reads the exiled card (no `bind` — the CR 607 link is the cross-ability channel). SUSPENDS like `choice` / `scryReorder` / `lookDistribute`. Every miss is a CR 608.2b no-op that never suspends: a gone player, `look` <= 0, or an empty library.",
    },
    {
        op: "forage",
        status: "implemented",
        cr: "701.61",
        mechanicId: "forage",
        binding:
            "SpellContext.requestOptionChoice / requestChoice / moveCardsById / sacrifice / noteForaged",
        note: 'Effect Script Op for the CR 701.61a FORAGE keyword action: `player` (default the controller) exiles three cards from their graveyard or sacrifices a Food. Its own Op, not a `mayPay` over a cost leg: the forager CHOOSES the half (an option-pick over the halves they can perform in full, CR 118.3), and the action is an event ("Whenever you forage", FORAGED). The graveyard half is ONE batched exile of three picked cards; the Food half sacrifices one picked Food; a pick with no freedom is made without a prompt. `optional` ("you may forage") adds a decline option. `bind` is the boolean "If you do" / "When you do" evidence — false when declined or impossible. Emitted by the optional-forage sentence (convex/oracle/grammar/shared/effectClause.ts).',
    },
    {
        op: "ringTempts",
        status: "implemented",
        cr: "701.54",
        mechanicId: "the-ring-tempts-you",
        binding:
            "SpellContext.getTheRing / ringBearerCandidates / requestChoice / completeRingTemptation (gre/ring.ts)",
        note: 'Effect Script Op for the CR 701.54 keyword action "the Ring tempts you": `player` (the grammar emits the controller) gets The Ring emblem if they have none (CR 701.54c, `THE_RING_EMBLEM_ID`, cards/emblems.ts), chooses a creature they control as Ring-bearer (a `choose-permanents` pick among several, forced for one), then the temptation completes — the emblem\'s `temptations` count rises and RING_TEMPTED fires even with no creature to choose (CR 701.54d).',
    },
    {
        op: "manifestDread",
        status: "implemented",
        cr: "701.62",
        mechanicId: "manifest-dread",
        binding:
            'SpellContext.peekLibraryTop / requestChoice / putFromLibraryOntoBattlefield (faceDown: "manifest") / moveCardById',
        note: 'Effect Script Op for the CR 701.62a MANIFEST DREAD keyword action (issue #2072): look at the top two cards of `player`\'s library, manifest ONE (face down onto the battlefield as a 2/2, CR 701.40a / 708.3), then put the other into the graveyard. Its own Op rather than a `keepTo` arm on `lookDistribute`, whose valuer prices kept cards as hand selection. The `hideaway` shape: one suspending `look-distribute` pick, the kept card routed to a face-down battlefield entry, the shared `bottomLookedAtCards` tail pointed at the graveyard. CR 608.2b — one card in the library is manifested with no prompt and nothing binned; an empty library or a gone player is a no-op that never suspends. Emitted by the `manifestDread` Verb Frame (convex/oracle/grammar/shared/verbFrames.ts) for the bare sentence "Manifest dread".',
    },
    {
        op: "cloak",
        status: "implemented",
        cr: "701.58",
        mechanicId: "cloak",
        binding:
            'SpellContext.peekLibraryTop / putFromLibraryOntoBattlefield (faceDown: "cloak")',
        note: "Effect Script Op for the CR 701.58a CLOAK keyword action (issue #11962): turn the top card of `player`'s library face down and put it onto the battlefield as a 2/2 with ward {2} (the `cloak` FaceDownProducer, CR 708.3 — face down before it enters). One card per Op (CR 701.58e). `bind` snapshots the cloaked permanent — Cryptic Coat attaches itself to it — and is left undeclared when nothing entered (CR 701.58f: an entry replacement leaves the card face up where it went). CR 608.2b — a gone player or an empty library is a no-op; never suspends.",
    },
    {
        op: "lookDistribute",
        status: "implemented",
        cr: "401.4",
        binding:
            "SpellContext.peekLibraryTop / requestChoice / readOrderedSecond / moveCardById / putLibraryCardsOnTop / reorderLibraryTop / markKnown / markKnownToAll / notifyReveal",
        note: 'Look, then distribute (CR 401.4 "look at", issue #984, extended #1101, renamed + REQUIRED `keepTo` #2070): look at the top `look` cards of a library, put `take` of them (default 1) to `keepTo` — `"hand"` (Impulse, Narset, Reviving Vapors) or `"library-top"` (Thassa\'s Oracle) — and send the rest to `destination` (the library BOTTOM by default, in any order, or the GRAVEYARD — issue #1101, Reviving Vapors); `keepTo` and `destination` are orthogonal, never interacting. A thin declarative skin composed of existing primitives (the Stock Up composition generalized), one execution path (ADR 0045): `peekLibraryTop(look)` reveals the top cards; a single suspending `look-distribute` `requestChoice` over exactly those ids (candidateIds = the looked-at top N, projected face-up as `libraryPeek` — never the whole hidden library, the `search-library` over-exposure) drives the unified KEEP/second pick (count = EXACTLY `keep`); the kept cards move to `keepTo` — library→hand via `moveCardById` for `"hand"`, or straight to the true top (preserving pick order, `picks[0]` ends up topmost) via `putLibraryCardsOnTop` for `"library-top"`, issue #2070; the remaining looked-at cards go to `destination` — bottomed via `reorderLibraryTop` in the player\'s CHOSEN order (read back via `readOrderedSecond`) for the `library-bottom` default, or moved one at a time via `moveCardById` (the SAME graveyard-bound-redirect-eligible move `scryReorder`\'s Surveil leg uses) for `destination: "graveyard"`. NEW legs (issue #1570, Karn, Scion of Urza\'s +1 "an opponent chooses one of them, exile the other with a silver counter"): `chooser` names the player who MAKES the keep pick when it is not the library owner (the scryReorder fateseal seam, issue #1532 — the choice is raised for `chooser` with `zoneOwnerId` = the library owner, so the peek is exposed to the chooser and the moves still run against the owner\'s library); `destination: "exile"` + `counters` moves each un-kept card to its owner\'s exile via `moveCardById` and stamps the counters onto it via `SpellContext.stampCardCounters` (CR 122.1 — the same `hasCounter`-filter retrieval Dauthi Voidwalker\'s shape uses, CR 122.2 stripping the counter when the card later leaves exile). SUSPENDS like `choice`/`scryReorder` — the pick is consumed internally by default. The bottom cards are marked known to the controller via `markKnown` (ADR 0026): the player looked at and PLACED them, so their bottom position is certain and Impulse\'s "in any order" (CR 401.4) is a real choice — the projection exposes them as the contiguous known run from the bottom until a shuffle; a graveyard destination skips `markKnown` (already a public zone). A bot/auto path may submit only the hand picks (empty `secondZoneIds`), and then the rest auto-resolve to `destination` in look order. `player` names whose library; `look` is how many to look at; `take` is how many kept (default 1, clamped to the number looked at). DISTINCT from the exile-and-may-play "impulse draw" (#791): the chosen card enters HAND and the rest leave the library entirely — no exile, no play window. Impulse (MMQ) = look 4, take 1. FOUR optional refinements: `filter` restricts the HAND-eligible subset to looked-at cards matching an `EffectCardFilter` (issue #1266, Narset\'s "noncreature, nonland card", `excludeType: ["Creature","Land"]`) — precomputed as the candidateIds allow-list, exactly like the library branch of `choiceCandidates`; the filtered-out looked-at cards always go to `destination`. `optional` makes the hand pick a "you MAY" (count min 0, up to `take`). `randomBottom` (issue #1266) bottoms the rest WITHOUT a player-ordering pick and WITHOUT `markKnown` — CR 401.4\'s "random order" is unobservable for face-down library cards, so the physical permutation carries no game information and no knowledge is granted (the material half — no player choice of order, no knowledge — is what is honored); meaningless for a graveyard destination (a public zone has nothing to hide). `bind` (issue #1101, mirrors destroy/exile\'s SNAPSHOT-family object bind — NOT a `choice` Op\'s picks list) snapshots the FIRST kept card right after the library→hand move, so a later Op reads it back through the ordinary `EffectObjectSelector` bare-ref path (`manaValue: { of: { ref: "$name" } }` sizing Reviving Vapors\' `gainLife`); the bound object resolves as `TargetSelection.type: "hand-card"` (a new target-selection kind, since the card lives in hand, never becomes a permanent) via `resolveObjectRef`\'s hand-lookup fallback and `SpellContext.getManaValue`\'s matching branch. Narset −2 = look 4, take 1, filter noncreature/nonland, optional, randomBottom. Reviving Vapors = look 3, take 1, destination graveyard, bind the kept card, followed by `gainLife` sized off it. `reveal` (CR 701.20a) upgrades the default PRIVATE look to a PUBLIC reveal — `"window"` reveals the WHOLE looked-at window to every player (a reveal dialog + persistent known-to-all on the KEPT cards only, so un-kept cards heading to a hidden random bottom are never leaked): "Reveal the top N …" (Reviving Vapors, Satyr Wayfinder, Torsten); `"kept"` reveals only the cards actually put into hand, AFTER the pick: "Look at the top N (privately) … you may reveal a card and put it into your hand" (Narset). Omit for a purely private look (Impulse, Domain). The reveal fires exactly ONCE (on the resumed pass, or on the no-suspend keep-0 path) so the dialog never double-pops across the suspend/resume re-entry. `tapped` makes a `keepTo: "battlefield"` keep enter tapped (CR 110.5b, the entry funnel\'s authored `entersTapped`). `otherwise` (`{ keepTo, prompt? }`, needs `optional: true`, refuses `bind`/`reveal`) is "If you don\'t, put a card from among them into your hand" (Planar Genesis): when the first keep took nothing, a second `look-distribute` choice (`choiceId: "dig-otherwise"`) over the SAME window puts exactly `take` unfiltered cards to `otherwise.keepTo`, then the rest go to `destination` (CR 608.2c).',
    },
    {
        op: "revealAndCategorize",
        status: "implemented",
        cr: "701.20a",
        binding:
            "SpellContext.peekLibraryTop / requestChoice / readOrderedSecond / moveCardById / reorderLibraryTop / markKnown / markKnownToAll / notifyReveal + gre/categorizedPick",
        note: 'Categorized reveal-and-keep (CR 701.20a reveal + CR 401.4, issue #1364 — Atraxa, Grand Unifier: "reveal the top ten cards of your library. For each card type, you may put a card of that type from among the revealed cards into your hand. Put the rest on the bottom of your library in a random order."). Reveals a fixed top-N window ONCE and then lets the player keep AT MOST ONE card per category out of that SINGLE shared window, each card claimable by only one category (Gatherer: a card with several card types may be chosen for only one of them). The categorized keep is precisely what `lookDistribute` cannot express — it carries ONE `filter` and ONE `take`, and calling it repeatedly does NOT share a window (each call re-peeks the CURRENT library top, which has already moved after the first call distributed its window). Everything ELSE is deliberately `lookDistribute`\'s vocabulary with identical semantics, and the executor reuses its whole tail verbatim (`bottomLookedAtCards`, the same `look-distribute` `requestChoice`, the same one-shot reveal protocol): `optional` ("you MAY"), `destination` (`library-bottom` default / `graveyard`), `randomBottom` (bottom unordered + unknown — CR 401.4\'s random order is unobservable for face-down library cards, so no knowledge is granted), `reveal` ("window" = the whole revealed window is public, Atraxa; "kept" = only the kept cards; omit for a private look), `prompt`. `categories` is an ordered `{ label, filter }` list — Atraxa spells out the eight card types from its own reminder text; Niv-Mizzet Reborn\'s ten exact-colour pairs are the other shape, each pair an `excludeColor` of the other three colours plus `colorCountAtLeast: 2` (issue #5503). LEGALITY is a bipartite matching, not a greedy per-category scan: a keep-set is legal exactly when an INJECTIVE card → category assignment exists, since seating an artifact creature as "Creature" can otherwise strand a plain creature that had nowhere else to go. That matching lives in the LEAF module `gre/categorizedPick.ts` (plain ids in, booleans out — no GameState, no registry) and is the SINGLE authority used by all three sites: the Op\'s `count.max` (the maximum matching, NOT the category count — ten revealed lands under eight categories can only ever keep ONE, and offering eight would be a pick that cannot be made, CR 608.2b), the submit-path validation (`pendingChoiceSubmit`), and the client\'s per-card click gate (`player-library.tsx`), so the client can never offer a pick the server rejects nor hide one it would accept. SUSPENDS on a single `look-distribute` choice carrying the resolved `categories` (each label plus the revealed ids matching it); auto-resolves with NO prompt when nothing is keepable (no revealed card matched any category), the Arena zero-branch default. No new SpellContext primitive — pure composition over the ones `lookDistribute` already uses, per the "generalize, don\'t add" primitive-reuse rule. KEPT-TO-EXILE (Portent of Calamity — "you may exile a card of that type from among them"): optional `keepTo: "exile"` (default `"hand"`) names where the KEPT cards go, orthogonal to `destination` (the unkept ones); optional `bind` is a PICKS binding of the kept ids (captured only when something was kept), so the clauses after it read "the cards exiled this way" with `setSize`, `choice` and `moveZone`.',
    },
    {
        op: "chooseCategorized",
        status: "implemented",
        cr: "601.2b",
        mechanicId: "chooseCategorized",
        binding:
            "SpellContext.getHandCards / getBattlefieldIds / requestChoice / discardCard / sacrifice / returnToHand + gre/categorizedPick",
        note: 'Per-category choice from an ALREADY-VISIBLE set (CR 601.2b / 701.9, issue #1945 — Noxious Vapors: "Each player reveals their hand, chooses one card of each color from it, then discards all other nonland cards"; Planar Overlay: "Each player chooses a land they control of each basic land type. Return those lands to their owners\' hands."). Reuses `revealAndCategorize`\'s bipartite-matching core (`gre/categorizedPick.ts`) and `categories` vocabulary verbatim, but is its OWN Op rather than a `revealAndCategorize` generalization: that Op is hard-wired to a library-window LOOK (peek + reveal + a forced kept→hand/rest→bottom polarity), while this one operates on a domain that is ALREADY visible (the chooser\'s own hand — reveal, if the Oracle text calls for one, is a SEPARATE preceding `reveal` Op — or their own battlefield, always public) and the two shipped cards need OPPOSITE actions on the picked vs. unpicked halves: Vapors keeps the picks IN PLACE (`onPicked: "keep"`) and discards a REST that is filtered SEPARATELY and more BROADLY than the categorization domain (`sweep.filter: { excludeType: "Land" }` — a colourless nonland card matches no colour category, so it can never be picked, yet is still swept; a land is never swept even if uncategorized); Overlay instead BOUNCES the picks (`onPicked: "returnToHand"`, via `SpellContext.returnToHand`, CR 400.7) and leaves the rest untouched (no `sweep`). Both Oracle texts are MANDATORY ("chooses", not "may choose"): `optional` defaults false. Legality is `categorizedPick.ts`\'s COVER rule, the module\'s SECOND rule and NOT `revealAndCategorize`\'s injective one: each category NOMINATES a member and ONE member may answer SEVERAL categories at once (Gatherer, Planar Overlay: "If you have a land which counts as multiple land types, you can choose that land as each of those types. For example, a dual land could be chosen as two of your land types"; Noxious Vapors\' multicoloured card is the same shape — it may be the card chosen for both its colours). So the offered `count` runs from the SMALLEST covering set (`minCategorizedCover`) up to the maximum matching (`maxCategorizedPicks`), never merely `categories.length` (CR 608.2b — never offer a pick that cannot be made, and never DEMAND one the rules don\'t: pinning the floor to the matching would force a Plains+Tundra player to return two lands where the ruling lets them nominate the Tundra twice and return one). An `optional: true` offer is instead a per-category "you may" and keeps the injective rule at min 0; the chosen rule rides on the PendingChoice as `categoryRule`, so the client Done gate and the server submit check can never disagree. Two auto-resolve paths, both zero-prompt (project convention — auto-resolve a mandatory choice with no real option): a wholly zero-branch pick (nothing matches any category at all) skips straight to the sweep/no-op; a FORCED-but-nonzero pick (every category has at most one candidate, so each nomination is already determined — a lone dual land answering both its types included) also auto-applies via `categorizedPick.ts`\'s `forcedCategorizedCover` — a genuine ADDITION over `revealAndCategorize`, which does not special-case this and still prompts for a forced Atraxa keep. `player` names whose hand/battlefield; `forEach { set: "players" }` wraps this Op for "each player" (CR 601.2b — symmetric, APNAP-ordered, no player chooses for another; the existing `forEach { set: "players" }` + suspending-Op composition already works, issue #807). SUSPENDS on a `choose-categorized` PendingChoice — its OWN `ZonePickKind` member, sharing `categories`/the bipartite core with `look-distribute` but validated on the `hand`/`battlefield` zone branches instead of `library`, and under the COVER rule rather than the injective one (`pendingChoiceSubmit.ts`). No new SpellContext primitive — `getHandCards`/`getBattlefieldIds` resolve the categories, `discardCard`/`returnToHand` apply the two actions, exactly the primitives `discard`/`moveZone` already use (ADR 0045 "generalize, don\'t add").',
    },
    {
        op: "putBack",
        status: "implemented",
        cr: "401.4",
        binding: "SpellContext.moveHandCardToLibraryTop / requestChoice",
        note: "Put N cards from a hand on top of a library, in the player's chosen order (\"put N cards from your hand on top of your library in any order\", CR 401.4, issue #1046 — unblocks Brainstorm's DSL migration). A thin declarative skin over the single SpellContext primitive `moveHandCardToLibraryTop`, one execution path (ADR 0045): raises a suspending `choose-hand-card` `requestChoice` over the resolved player's hand (`count` cards, clamped to hand size — CR 608.2b); on resume each picked card is moved to the top via `moveHandCardToLibraryTop`, which unshifts, so the LAST picked card lands literally on top — the player's pick order IS the resulting top-to-bottom order. SUSPENDS like `choice` / `scryReorder` / `lookDistribute`: the pick is consumed internally, no `bind` read by a later Op — and the checkpoint an EARLIER Op in the same script set (e.g. `draw`) is never re-run on resume (CR 608.3), the exact bug the old Brainstorm `resolveSteps` split fixed by hand. Distinct from `moveZone`'s `to: \"library-top\"` shape (issue #1125), which only moves FROM the library (a tutor-to-top, `putLibraryCardsOnTop`) — this Op moves a chosen HAND subset instead, the gap `moveZone` / `scryReorder` / `libraryLook` / `mill` all left uncovered (checked against the registry at issue time). The moved cards are marked known to the controller (ADR 0026 — the player chose them and their order, so their top position is certain until a shuffle). `player` names whose hand/library (the resolving controller, an announced target slot, or a forEach `$each`); `count` is how many cards to put back.",
    },
    {
        op: "preventDamage",
        status: "implemented",
        cr: "615.1",
        binding:
            "SpellContext.preventNextNDamageToTarget / preventAllCombatDamage / preventAllCombatDamageToAndBy / preventAllDamageFromSources / preventAllDamageToMatching / preventNextNDamageDividedAsChosen",
        note: 'Establish a damage-prevention shield (CR 615, issue #845). A thin declarative skin over three SpellContext prevention primitives, one execution path per `mode` (ADR 0045): `"next-n"` → preventNextNDamageToTarget (a shield on `to` — a permanent, `$source`, a forEach `$each`, or a relative player via `{ player: … }` — absorbing up to `amount` total damage from any source until `duration`, CR 615.1/615.6: Samite Healer, Amulet of Kroog, Conservator, Warding Shard); `"all-combat"` → preventAllCombatDamage (turn-scoped global Fog, cleared at CLEANUP, no target/duration: Fog, Tangle Wire-style combat wipes); `"combat-to-and-by"` → preventAllCombatDamageToAndBy (a per-instance two-way shield preventing all combat damage dealt TO and BY `target` until `duration`, CR 615: Maze of Ith, Ebony Horse, Foxfire). Subsumes the prevention closures the migration classifier folds here (~34 blocked closures at ship time). Source-matched / half-down player shields (`addPlayerDamagePreventionShield`, Dark Sphere / Scarecrow), damage REDIRECTIONS (`addDamageRedirectionShield`, Reverse Damage / Eye for an Eye — a replacement, not a prevention), and `markAssignsNoCombatDamage` (the CR 510.1c spelling of the SAME source-scoped shield list, Farrel\'s Mantle) are distinct primitives NOT folded here. THREE further modes (issue #1955) cover the SOURCE-scoped shape every earlier mode lacked — preventing damage a matched source would deal to ANY recipient, not damage dealt TO one recipient: `"all-from-source"` → preventAllDamageFromSources with an id-scoped shield (`source` names an announced target slot / `$source` / a forEach `$each`; `combatOnly` narrows it to CR 510 combat damage — Falling Timber, Guard Dogs; omit it for the all-damage form, Rith\'s Charm\'s "prevent all damage a source of your choice would deal this turn"); `"all-from-matching"` → the same primitive with a FILTER-scoped shield and NO target named, `match: { colors?, cardType? }` re-evaluated at the moment damage would be dealt so a source that BECOMES blue afterwards is covered too (CR 615.6, Radiant Kavu: "prevent all combat damage blue creatures and black creatures would deal this turn"); `"next-n-divided"` → preventNextNDamageDividedAsChosen, the divide-as-you-choose sibling of `"next-n"` (one shield per announced target, split chosen at ANNOUNCEMENT via `targetRequirement.divideAsChosen` and read back off the stack item\'s `targetAmounts` — the same machinery `dealDamageDividedAsChosen` uses; `total` MUST mirror `divideAsChosen.total`: Pollen Remedy). All source-scoped shields are consumed at ONE place, `runDamageReplacement` (the universal CR 614 pre-application funnel every damage sink calls), and expire at CLEANUP (CR 514.2). CR 615.12 (issue #2395) — every shield this Op establishes is a PREVENTION effect, so a source-side "combat damage can\'t be prevented" static (Questing Beast) overrides it and, per the rule, leaves it UNSPENT; the CR 510.1c assignment restrictions that share the `sourcePreventionShields` list are marked `assignsNone` and are NOT overridden. Restrain, its Oracle twin Warning and Heroism (a resolve() card, so it calls `preventAllDamageFromSources` directly) all moved off `markAssignsNoCombatDamage` onto the CR 615 source-scoped shield in that pass: their Oracle text says "prevent", so per CR 615.1a they are shields, not assignment restrictions. A SEVENTH mode (CR 615.1a, issue #3810) closes the RECIPIENT-side mirror of `"all-from-matching"`: `"all-to-matching"` -> preventAllDamageToMatching, a filter-scoped shield binding no recipient id at all - `match: { controller?, cardType? }` is re-read at the moment damage would be dealt, so a creature that comes under the named player\'s control LATER in the turn is shielded too (CR 615.6, Divine Light: "prevent all damage that would be dealt this turn to creatures you control"). `controller` is an EffectPlayerRef resolved ONCE as the effect is applied (CR 608.2 - "you" is the resolving controller) and stored as a player id; only the membership it selects stays live. It is consumed at the same single place every source-scoped shield is, `runDamageReplacement`, but AFTER the CR 614 replacements rather than before - read against the FINAL recipient, so a redirect ONTO a shielded creature is prevented and a redirect OFF one is not. An EIGHTH mode (CR 609.7a / 615.1a, issue #5601): `"next-from-source"` -> preventNextDamageFromSource, "the next time <source> would deal damage to <player> this turn, prevent that damage" (Circle of Protection, Pentagram of the Ages) - ONE damage event from the chosen source to ONE player, used up by it. `source` is a bare PICKS ref naming a `choice` Op of `kind: "pick-source"` (CR 609.7a: any permanent or any spell on the stack, never targeted), read raw because a stack spell resolves through no battlefield selector; `to` is a player, resolved once; the optional `match` ({ colors?, cardType? }) is the printed qualifier again, RECHECKED when the source would deal damage (CR 609.7b) - no longer met, the damage is dealt and the shield is not used up. A NINTH mode (CR 609.7a, issue #3732): `"all-from-chosen-source"` -> preventAllDamageFromSources with an id-scoped shield keyed on the PICKED source of a `pick-source` choice (`source` is a bare picks ref, read raw like `"next-from-source"`; `combatOnly` optional) - ALL damage that source would deal this turn, to anyone (Rith\'s Charm: "prevent all damage a source of your choice would deal this turn"). Its optional `to` narrows the shield to damage dealt to one player, and `whenPrevented` (CR 603.7a / 603.7b) creates WITH it a this-turn delayed trigger that fires on every `DAMAGE_PREVENTED` event THIS shield emits (`preventionWatchId`), optionally only for a source of `sourceColors` read as the damage is prevented, its body reading the amount as `$event.amount` (Samite Ministration: "Whenever damage from a black or red source is prevented this way this turn, you gain that much life"). `"next-from-source"` takes an optional `then: { dealPreventedAmountTo: "source-controller" }` - the CR 615.5 additional effect of the prevention, NOT a trigger: as the shield prevents N > 0 damage, the resolving object (its last known information, CR 608.2h) immediately deals N damage through the full damage pipeline to the controller of the prevented source (Deflecting Palm: "If damage is prevented this way, {self} deals that much damage to that source\'s controller"); unpreventable damage (CR 615.12) is not prevented, so nothing follows.',
    },
    {
        op: "redirectDamage",
        status: "implemented",
        cr: "614.9",
        binding: "SpellContext.redirectNextNDamage",
        note: 'Establish a RECIPIENT-keyed damage REDIRECTION shield: "the next N damage that would be dealt to <from> this turn is dealt to <to> instead" (CR 614.9, issue #3810, Captain\'s Maneuver). A thin declarative skin over the single SpellContext primitive `redirectNextNDamage`, one execution path (ADR 0045). Its own Op rather than a `preventDamage` mode because redirection and prevention are different rules and the engine already separates them: a redirect is suppressed by `unredirectable` (Lava Burst\'s second clause, Whippoorwill\'s target-bound `lockDamage`) and untouched by `unpreventable` (kicked Urza\'s Rage, Stomp), and the transient-shield kind map classifies each shield into exactly one chapter so the two locks stay independent. `amount` is a POINTS BUDGET, not a charge count: an event larger than what is left SPLITS - the remaining budget is redirected and the rest is still dealt to `from`, as two events, which is what the printed "next N damage" means. Both ends take the recipient vocabulary `dealDamage.to` uses minus its attack-target arm (an announced slot, `$source`, a forEach `$each`, or a relative player), so a `type: "any"` slot lands as a player or a permanent indifferently. CR 614.9 - when the DESTINATION is no longer on the battlefield, or no longer a damageable permanent, at the moment the damage would be redirected, "the effect does nothing": the damage lands on `from` unchanged and the budget is NOT spent (Captain\'s Maneuver\'s own ruling - "the damage is dealt to the first target as if this spell was not cast"), unlike the sibling charge-counting shields, which spend the "next time" either way. Consumed at ONE place, `applyTransientDamageRedirections` inside `runDamageReplacement`, and expires at `duration` (CR 514.2). DISTINCT from `addDamageRedirectionShield`\'s four SOURCE- or self-keyed kinds (Reverse Damage, Jade Monolith, Mirrorwood Treefolk, Eye for an Eye), which bind a source or an owner rather than a chosen pair of recipients, and from `redirectUnblockedCombatDamage` (CR 614.6, Kjeldoran Royal Guard), which is combat-only and board-wide.',
    },
    {
        op: "regenerate",
        status: "implemented",
        cr: "701.19",
        mechanicId: "regenerate",
        binding: "SpellContext.applyRegenerationShield",
        note: 'Stack a regeneration shield on a permanent (CR 701.19 / 701.19, issue #846). A thin declarative skin over the single SpellContext primitive `applyRegenerationShield`, one execution path (ADR 0045): `target` names the permanent to shield — an announced target slot (`{ target: N }` — Death Ward / Niall Silvain / Horror of Horrors "Regenerate target creature"), the resolving source (`$source` — a self-regenerate activated ability: Drudge Skeletons, Sedge Troll, Clay Statue, Zombie Master-granted regen), or a forEach `$each` (a regenerate-each rider). One shield per Op; it is consumed by the next destroy event on that permanent this turn (the shield replaces the destroy with "remove all marked damage, tap, remove from combat", CR 614.5 / 701.19a) and expires unused at CLEANUP (CR 514.2). No amount / duration — a permanent has a shield or it doesn\'t; multiple shields stack via repeated resolutions. The primitive no-ops on a non-permanent selection and off the battlefield (CR 608.2b — the Op is skipped when `resolveObjectRef` returns undefined). Subsumes the applyRegenerationShield closures the migration classifier folds here (~30 blocked closures at ship time). The continuous "if this would be destroyed, regenerate it" REPLACEMENT (`auto-regenerate`, state.ts destroyWithReplacements — a static shield-granting effect, not a one-shot) is a distinct mechanic NOT folded here.',
    },
    {
        op: "phaseOut",
        status: "implemented",
        cr: "702.26",
        binding: "SpellContext.phaseOut",
        note: 'Phase a permanent out (CR 702.26b, issue #4573): "target artifact, creature, or land phases out". A thin declarative skin over the single SpellContext primitive `phaseOut`, one execution path (ADR 0045): `target` names the permanent (an announced slot, `$source`, or a forEach `$each`); the host and every Aura / Equipment attached to it (CR 702.26g) leave the battlefield silently — no leaves-the-battlefield event, no zone change, no triggers (CR 702.26d) — and phase back in before their controller untaps during that controller\'s NEXT untap step (CR 702.26a), which is the `untap-cycle` return the Op fixes. It carries no return-condition field: bare "phases out" prints exactly one, and a source-bound return (Oubliette) is a different clause whose field waits for the card that prints it. Skipped when the referenced permanent is gone (CR 608.2b). This is the phasing EFFECT; the `phasing` keyword ability (CR 702.26a: a permanent with the keyword phases itself every untap step) shares the same state machinery and return.',
    },
    {
        op: "preventRegeneration",
        status: "implemented",
        cr: "701.19",
        binding: "SpellContext.setTargetCantBeRegeneratedThisTurn",
        note: "Flag a creature so it CAN'T be regenerated for the rest of the turn (CR 701.19c, issue #1283) — the inverse of the `regenerate` shield Op. A thin declarative skin over the single SpellContext primitive `setTargetCantBeRegeneratedThisTurn`, one execution path (ADR 0045): it sets the `cantBeRegeneratedThisTurn` per-instance flag (suppressing every regeneration shield AND the auto-regenerate replacement until CLEANUP, CR 514.2). `target` is an announced target slot (`{ target: N }` — Incinerate's \"a creature dealt damage this way can't be regenerated this turn\", Orcish Healer's \"{R}{R}, {T}: Target creature can't be regenerated this turn\"), the resolving source (`$source` — Clergy of the Holy Nimbus's \"{1}: This creature can't be regenerated this turn\", routed through the SAME setTarget primitive with the source's id), or a forEach `$each`. DISTINCT from `destroy`'s `cantBeRegenerated` FLAG, which suppresses regeneration only for that one destroy event — this is a STANDALONE turn-scoped lock with no destroy attached (Bone Shaman rider; the damage-target trigger variants that read the firing $event stay resolve()). Lim-Dûl's Cohort reads the CR 509.1h pair complement declaratively since issue #2762 — `target: { ref: \"$event.otherCombatant\" }`. No-op on a non-creature or a permanent that has left the battlefield (CR 608.2b).",
    },
    {
        op: "fight",
        status: "implemented",
        cr: "701.14",
        mechanicId: "fight",
        binding: "SpellContext.fight",
        note: 'Two creatures fight (CR 701.14a, issue #2013, issue #4572): each deals damage equal to its power to the other, simultaneously, through the normal damage path (prevention, protection, deathtouch, wither and damage triggers all apply; CR 701.14d - not combat damage). A thin declarative skin over the single SpellContext primitive `fight`, one execution path (ADR 0045), with BOTH combatants named: `creature` and `other` are object selectors (an announced slot, `$source`, a forEach `$each`, a bound ref), so "Target creature you control fights target creature an opponent controls" (Triangle of War) and "this creature fights target creature" are one shape. CR 701.14b - if either creature is gone, no longer a creature, or an illegal target at resolution (its slot blanked by the CR 608.2b gate), NEITHER fights: the Op is skipped whole. DISTINCT from a one-way "deals damage equal to its power to target creature" (`dealDamage`), which is not a fight. The hand-written `ctx.fight(target)` cards (Tracker, Karplusan Yeti, Tahngarth) predate the Op and print the two-sentence pre-"fight" template, not "fights".',
    },
    {
        op: "exileOnLeave",
        status: "implemented",
        cr: "614.1a",
        binding: "SpellContext.setExileOnLeave",
        note: 'Arm the persistent replacement "if it would leave the battlefield, exile it instead of putting it anywhere else" on a permanent (CR 614.1a, issue #8165). A thin declarative skin over the single SpellContext primitive `setExileOnLeave`, read by `removePermanentTo`, the one battlefield-departure funnel. Unlike `exileOnDeath` it covers every departure path and has no turn scope; the `exileOnLeave` card field is cleared when the object leaves (CR 400.7), so a card returned later is a new object without it. Emitted by the Unearth keyword line (`unearthAbility`).',
    },
    {
        op: "exileOnDeath",
        status: "implemented",
        cr: "614.1a",
        binding: "SpellContext.setExileOnDeath",
        note: 'Optional `planeswalkers: true` also arms a PLANESWALKER target ("a permanent dealt damage by this spell", CR 614.1a): its zero-loyalty death (CR 704.5i) then goes to exile. Arm a one-shot, turn-scoped death replacement on a permanent: "if it would die this turn, exile it instead" (CR 614.1a, issue #1095). A thin declarative skin over the single SpellContext primitive `setExileOnDeath`, one execution path (ADR 0045) — the DSL skin for the three `resolve()` closures that already call it (Disintegrate `drk/green.ts`, `fin/red.ts`, `lea/red.ts`), plus Scorching Lava\'s kicked rider. `target` is an announced target slot (`{ target: N }`), the resolving source (`$source`), or a forEach `$each`. No duration field — the one-shot, DEATH-only, cleared-at-CLEANUP lifetime (CR 514.2) is intrinsic to the flag, exactly as it is for the sibling `preventRegeneration` lock the same Oracle sentence usually pairs it with. DISTINCT from `SpellContext.setExileOnLeave` (Dreams of the Dead), a PERSISTENT flag covering every battlefield-departure path — bounce, sacrifice, destroy — and surviving across turns; that shape is its own Op, `exileOnLeave`. No-op on a non-permanent target, a non-CREATURE permanent (a planeswalker too unless `planeswalkers` is set), or one already gone (CR 608.2b) — an "any target" spell aimed at a player or a planeswalker does nothing, which is exactly what "that creature" in the Oracle text means.',
    },
    {
        op: "lockDamage",
        status: "implemented",
        cr: "615.12",
        binding: "SpellContext.setDamageLockThisTurn",
        note: "Lock a permanent so that damage which would be dealt TO it for the rest of the turn \"can't be prevented or dealt instead to another permanent or player\" (Whippoorwill; CR 615.12 for the first clause and CR 614.9 for the second, issue #2231). A thin declarative skin over the single SpellContext primitive `setDamageLockThisTurn`, one execution path (ADR 0045): it sets the `damageLockThisTurn` per-instance flag, read by all four damage sinks — the spell/ability path, the permanent-source player path, the fight/redirect marker and the combat-damage step — and cleared at CLEANUP (CR 514.2). `target` is an announced target slot (`{ target: N }`), the resolving source (`$source`), or a forEach `$each`. ONE boolean covers both clauses at this scope: no printed card locks only half of them target-side, and a pair of flags would be two things to forget at each sink. Suppression is applied PER REPLACEMENT EFFECT via `ReplacementEffect.damageEffectKind` / the transient-shield kind map, never by skipping the CR 614 loops wholesale — an amount rewrite that never says \"prevent\" (Divine Presence, Ali from Cairo, Lashknife Barrier) still applies under the lock, and so does Eye for an Eye's reflection, which deals a SECOND amount rather than moving the first. DISTINCT from `dealDamage`'s `unpreventable` / `unredirectable` fields, which lock ONE event dealt BY the resolving spell (Lava Burst) and are split because kicked Urza's Rage wants only the first; and DISTINCT from the `combat-damage-unpreventable` staticEffect (Questing Beast), which is SOURCE-bound, continuous and combat-only. No-op on a non-permanent selection, a non-CREATURE permanent, or one already gone (CR 608.2b).",
    },
    {
        op: "suppressDamagePrevention",
        status: "implemented",
        cr: "615.12",
        binding: "SpellContext.suppressDamagePreventionThisTurn",
        note: 'Make damage unpreventable for the rest of the turn, GAME-wide: from any source, to any recipient (Stomp\'s first line, "Damage can\'t be prevented this turn"; CR 615.12, issue #3303). A thin declarative skin over the single SpellContext primitive `suppressDamagePreventionThisTurn`, one execution path (ADR 0045): it sets the game-scoped `damageUnpreventableThisTurn` flag, ORed into the `unpreventable` boolean all four damage sinks already compute (the spell/ability path, the permanent-source player path, the fight/redirect marker and the combat-damage step) and cleared at CLEANUP (CR 514.2) with the other turn-scoped global flags. No fields: the clause names no source, no recipient and no duration but the turn. DISTINCT from `lockDamage`, which binds the same override to ONE RECIPIENT (Whippoorwill) and also carries the CR 614.9 unredirectable clause; from the `combat-damage-unpreventable` staticEffect (Questing Beast), which binds it to ONE SOURCE and to combat only; and from `dealDamage`\'s `unpreventable` field, which locks ONE event dealt by the resolving spell (Lava Burst). Prevention ONLY — a redirect is not a prevention (CR 614.9), so Harsh Judgment still moves damage dealt under this lock. Per CR 615.12 the suppression is applied PER REPLACEMENT EFFECT, never by skipping the CR 614/615 loops wholesale: an amount rewrite that never says "prevent" (Divine Presence, Ali from Cairo) still applies, and an unspent prevention shield stays unspent rather than being consumed. It is symmetric by construction, which is the point of the flag being on the game: the lock also unprevents damage dealt to its own caster.',
    },
    {
        op: "markAssignsNoCombatDamage",
        status: "implemented",
        cr: "510.1",
        binding: "SpellContext.markAssignsNoCombatDamage",
        note: 'Mark a permanent so it assigns NO combat damage for the rest of the turn (CR 510.1c, issue #1283) — a SOURCE-side combat-damage prevention. A thin declarative skin over the single SpellContext primitive `markAssignsNoCombatDamage`, one execution path (ADR 0045): the marked creature still fights, can be dealt combat damage and die, but deals 0 in every combat-damage step this turn. `target` is a captured/bound ref (`{ ref: "$c" }` — Delif\'s Cone / Delif\'s Cube\'s "it assigns no combat damage this turn", read off the armed attacker), an announced target slot (`{ target: N }`), the resolving source (`$source` — Farrel\'s Zealot\'s "this creature assigns no combat damage this turn", routed through the SAME primitive with the source\'s id), or a forEach `$each`. DISTINCT from the receiver-side prevention Ops `preventNextNDamageToTarget` / `preventAllCombatDamage` (which prevent damage dealt TO a creature) — this suppresses damage dealt BY the marked source. No-op on a permanent that has left the battlefield (CR 608.2b — the Op is skipped when `resolveObjectRef` returns undefined). Multi-step / $event closures that also read the firing combat event (Orcish Squatters\' gain-control rider, Cloak of Confusion\'s and Gaze of Pain\'s attacker triggers) stay resolve(). CR 510.1c is NOT CR 615 prevention, and the difference became observable with source-side unpreventable combat damage (CR 615.12, Questing Beast, issue #2395): entries this primitive writes carry `assignsNone: true` and survive that override, because a creature that assigns no combat damage never produces a damage event to protect. Only cards whose Oracle text actually says "assigns no combat damage" belong here — a card that says "prevent all combat damage that would be dealt by ~" (Restrain, Warning, Heroism, Loafing Giant) is a `preventDamage` `"all-from-source"` shield instead, per CR 615.1a ("effects that use the word prevent are prevention effects").',
    },
    {
        op: "unlockHalf",
        status: "implemented",
        cr: "709.5f",
        binding: "SpellContext.getHalfLockState + SpellContext.unlockHalf",
        note: 'CR 709.5f — "To unlock half of a permanent, a player chooses a locked half of that permanent, and that permanent is given the appropriate unlocked designation." A thin declarative skin over the SpellContext primitives `getHalfLockState` and `unlockHalf` (ADR 0045). The designation rides the presented definition id (ADR 0123 §1), so the write is a layer-1 identity swap in place (`setUnlockedHalves`, gre/unlock.ts). One locked half is taken without a prompt; two raise an option-pick naming the halves. Skipped when the target is gone or is not a permanent split card (CR 608.2b); nothing happens when no half is locked. Emitted by "unlock a locked door of up to one target Room you control" (Ghostly Keybearer). Distinct from the CR 709.5e unlock special action (the `unlock-half` Move, which pays an unlock cost).',
    },
    {
        op: "lockHalf",
        status: "implemented",
        cr: "709.5g",
        binding: "SpellContext.getHalfLockState + SpellContext.lockHalf",
        note: 'CR 709.5g — "To lock half of a permanent, a player chooses an unlocked half of that permanent, and that permanent loses the appropriate unlocked designation." The mirror of `unlockHalf` over the primitive `lockHalf`, with the same skips. Locking triggers nothing (the rule names no lock trigger). Emitted inside an `optionChoice` by "lock or unlock a door of target Room you control" (Keys to the House).',
    },
    {
        op: "transform",
        status: "implemented",
        cr: "701.27",
        mechanicId: "transform",
        binding: "SpellContext.transform",
        note: 'Transform a permanent (CR 701.27 keyword action / CR 712 double-faced permanents, issue #1210, ADR 0067). A thin declarative skin over the single SpellContext primitive `transform`, one execution path (ADR 0045): `target` names the permanent to flip — almost always the resolving source (`$source` — "{2}: Transform this artifact", the Incubator token shape, CR 701.53 Incubate), but an announced target slot or a forEach `$each` member is accepted for generality. CR 712.6a — the SAME toggle flips EITHER direction: front → back if the permanent is currently showing its front, back → front if it\'s already transformed, so a card never needs two Ops. The primitive (`gre/transform.ts`) mirrors the `faceDown.ts` definition-swap pattern: it registers (or reuses) a synthesized back-face `CardDefinition` from `CardDefinition.backFace` / `TokenSpec.backFace`, swaps the instance\'s `card.card.id` to it, and overwrites the mutable characteristic fields (types/subtypes/power/toughness/staticAbilities) in place — so every existing reader (layers, combat, activated-ability discovery, SBA creature-ness checks) observes the new face automatically, no new "effective card" seam needed. Unlike face-down morph (CR 707.4), transform is always PUBLIC information (CR 712.4) — no per-viewer hiding at the projection boundary. No-ops when the target is gone (CR 608.2b) or its current face declares no `backFace` — nothing to flip to/from. SCOPE: only a permanent ALREADY on the battlefield transforming in place is modelled; a full two-sided-card CASTING model (choosing which face to cast, a distinct mana cost per face, CR 711) is out of scope.',
    },
    {
        op: "exileAndReturnTransformed",
        status: "implemented",
        // CR 712.11a — "If a spell or ability puts a double-faced card onto
        // the battlefield 'transformed' or 'converted,' it enters the
        // battlefield with its back face up." That is precisely this Op's
        // return leg. (Quoted from the CR effective 2026-08-07; an older
        // printing numbered this sentence differently — do not renumber it
        // from memory.)
        cr: "712.11a",
        mechanicId: "transform",
        binding: "SpellContext.exileAndReturnTransformed",
        note: 'Exile a permanent and immediately return it to the battlefield showing its BACK face, under its OWNER\'s control (CR 712.11a / 400.7 / 306.5b, issue #2380) — "exile Jace, then return him to the battlefield transformed under his owner\'s control", the ORI flip-walker template (Jace, Vryn\'s Prodigy; Kytheon, Hero of Akros; Liliana, Heretical Healer; Nissa, Vastwood Seer; Chandra, Fire of Kaladesh; Tamiyo, Inquisitive Student). A thin declarative skin over the single SpellContext primitive `exileAndReturnTransformed`, one execution path (ADR 0045): `target` names the permanent — almost always the resolving source (`$source`; every card in the template flips ITSELF), with an announced target slot or a forEach `$each` accepted for generality. SIBLING of the `transform` Op, never a mode of it: `transform` flips a permanent IN PLACE (CR 712.6a) with no zone change, so the SAME object keeps its counters, its Auras/Equipment and its summoning-sickness clock; this Op performs TWO REAL zone changes, so what returns is a NEW object (CR 400.7) — counters gone, attachments fallen off, "enters the battlefield" triggers firing again, stack targets no longer finding it — and a PLANESWALKER back face enters with its own CR 306.5b starting loyalty (`CardBackFace.loyalty`, folded into the back-face definition id so a client-side decode rebuilds it too). Both legs run through the ORDINARY funnels — `removePermanentTo` (the single battlefield-departure path: leave-the-battlefield triggers, Aura unapplication, CR 400.7 transient-state scrubbing) and `putReanimatedOnBattlefield` (the single non-cast battlefield-ENTRY path: CR 614 entry replacements, entry counters, starting loyalty, keyword grants, the ETB trigger scan) — with only the face stamp (`stampBackFaceForEntry`, `gre/transform.ts`) applied in between, while the card sits in exile, so nothing ever observes the front face on the battlefield after the return. The departure funnel itself reverts a permanent that was ALREADY showing its back face to its front face (`revertTransform`, CR 712.6a — a double-faced card in a zone other than the battlefield or stack has only its front face\'s characteristics), the transform sibling of the CR 707.2 copy revert that sits beside it; the two legs of this Op bracket that revert, which is why the stamp runs on the exiled card AFTER it and wins. NOT decomposable into `exile` + `moveZone`: the clause is atomic (nothing may be interposed) and no ordering of the existing zone Ops can make the returning object enter already showing its back face. No-ops when the target has already left the battlefield (CR 608.2b); the return leg is skipped if a replacement effect diverted the card somewhere other than exile. The optional `controller` (issue #2399) names who the permanent returns UNDER: omitted is its OWNER, the ORI template\'s wording and the behaviour of every caller before that issue, while Fable of the Mirror-Breaker\'s chapter III reads "under YOUR control" and passes "controller" — an answer that differs only for a permanent whose controller is not its owner.',
    },
    {
        op: "meld",
        status: "implemented",
        cr: "701.42a",
        mechanicId: "meld",
        binding: "SpellContext.meldPermanents",
        note: 'The CR 701 keyword action "Meld" (issue #3341, ADR 0161). "If you both own and control <this> and <partner>, exile them, then meld them": reads the condition on resolution and hands the source and its counterpart to the atomic engine step `meldPermanents`. A token copy or a non-pair stays in exile (CR 701.42b / 701.42c). One Op, never `exile` + a meld, so the search reads no removal bonus on the player\'s own permanents. Optional `entersTapped` / `entersAttacking` (CR 508.4, issue #8478) are a printed "It enters tapped and attacking", through the funnel a token uses: the `attack-target` as-enters choice, then `joinCombatAttacking`, with a replay marker for the suspended resolution.',
    },
    {
        op: "createToken",
        status: "implemented",
        cr: "701.7",
        mechanicId: "create",
        binding: "SpellContext.createToken",
        note: "Create token permanents (CR 111 / 701.7 keyword action \"Create\", issue #847). A thin declarative skin over the single SpellContext primitive `createToken`, one execution path (ADR 0045): `token` is the JSON-pure token spec (EffectTokenSpec — name + card types required; subtypes, supertypes, P/T, colors, keyword static abilities and token art optional), `controller` names who gets the tokens (the resolving controller — The Hive's Wasp, Master of the Hunt's Wolves, the Saproling / Thrull / Goblin token engines; an announced target-slot player; or a forEach `$each` for a per-player creation), and `count` is an optional EffectValue (default 1; a literal / ref / count for a count-scaled creation, e.g. Goblin Warrens' three Goblins). A non-positive count creates nothing (CR 707.1). SCOPE (issue #847): only the plain spec-driven `createToken` primitive is folded — the JSON-pure spec that carries no closure. `createTokenCopyOf` (create a token that's a COPY of a target creature — Dance of Many) reads a runtime source creature and drives the copy machinery, so it is NOT a pure declarative skin; it stays a `planned` backlog Op (`createTokenCopy` below). A token needing continuous `staticEffects` (Tetravite's \"can't be enchanted\", a predicate closure) is likewise not JSON-expressible — `EffectTokenSpec` omits `staticEffects`, so such a token stays resolve(). No `createdBy` provenance is stamped — provenance-linked token engines (Tetravus, Tawnos's Wand) are multi-Op choice-scoped cards that stay resolve() this wave. `bind` (issue #1202) snapshots the LAST created token — mirrors `destroy`/`exile`/`moveZone`'s own `bind` field, same snapshot-family binding — so a follow-up Op in the same script can act on the just-created permanent with no announced-target form (Cori-Steel Cutter: \"create a 1/1 white Monk creature token with prowess. You may attach this Equipment to it\"). The COPY sibling `createTokenCopyOf` (create a token that's a copy of a runtime source — Dance of Many) ships as the separate `createTokenCopy` Op below (issue #1459). `entersTapped`/`entersAttacking` (CR 508.4, issue #1195) optionally enter the token already tapped and/or already attacking, joining the CURRENT combat directly (Otharri, Suns' Glory precedent stub #920; shipped consumer is the `createTokenCopy` sibling, Satya, Aetherflux Genius).",
    },
    {
        op: "createTokenCopy",
        status: "implemented",
        cr: "707.2",
        mechanicId: "create",
        binding: "SpellContext.createTokenCopyOf",
        note: 'Create one or more tokens that are COPIES of a runtime source permanent (CR 707.2 + 111.1 — Dance of Many, issue #1459). The copy sibling of `createToken`: a thin declarative skin over the single SpellContext primitive `createTokenCopyOf`, one execution path (ADR 0045). Unlike the spec-driven `createToken` Op — a JSON-pure token spec passed verbatim — this Op reads a RUNTIME source permanent and drives the SAME copy machinery Clone uses (`applyCopy`, copying only copiable values, CR 707.2), which is exactly why it is a distinct Op and not a flag on `createToken`. `source` is an object selector accepted in BOTH shapes an Effect Script can produce: an announced target slot (`{ target: N }` — Dance of Many\'s "create a token that\'s a copy of target nontoken creature") and a `ref` to a permanent bound earlier in the SAME script (`{ ref: "$token" }` — "copy the token you just made", the createToken→createTokenCopy bind chain, Ocelot Pride #1461). `controller` names who gets the copies (the resolving controller by default; an announced target-slot / relative player). `count` is an optional EffectValue (default 1; literal / ref / count); a non-positive count creates nothing (CR 707.1). Each copy is stamped with the resolving source\'s `createdBy` provenance (the leave-linkage Dance of Many\'s exile/sacrifice triggers rely on). Skipped when the controller can\'t be resolved, the count is non-positive/unresolved, or the source has left the battlefield (CR 608.2b — the copy fizzles). `bind` snapshots the LAST created copy for a follow-up Op (same snapshot-family binding as `createToken`); `bindAll` names every copy as a picks binding, unioned past an enclosing `forEach` (Kindred Charge, issue #14789). `entersTapped`/`entersAttacking` (CR 508.4, issue #1195) optionally enter the copy already tapped and/or already attacking, joining the CURRENT combat directly — Satya, Aetherflux Genius\'s "create a tapped and attacking token that\'s a copy of…" — passed straight through to the SAME `TokenSpec`-level flags the plain `createToken` Op\'s `EffectTokenSpec` also carries. `except` (CR 707.2\'s "except" clause, issue #2339) declares the copiable values the copy effect OVERRIDES on top of the copied object, mapping 1:1 onto the `CopyEffectOptions` `applyCopy` already interprets so no new execution path exists: `basePower`/`baseToughness` (Eternalize\'s 4/4), `colors`, `additionalSubtypes`, `noManaCost`, `imagePrintId`, and `additionalStaticAbilities` (issue #2399 — Fable of the Mirror-Breaker\'s back face, "except it has haste"). Every one of them is a COPIABLE value rather than a layer-6 grant (CR 707.2), stamped into the copiable characteristics themselves and not onto a layer above them. CR 707.3 ("objects that copy the object will use the new copiable values") holds for every member: applyCopy stamps the resolved clause on the copy as CardInstanceState.copyExcept (CopyExcept, CR 707.9b) and re-reads it from the SOURCE instance when that copy is itself copied, so a Clone of an Eternalize token is a 4/4 black Zombie with no mana cost, and a copy of Fable\'s token has haste. CR 608.2h / 111.12 (ADR 0086, issue #2075) \u2014 a source that has LEFT the battlefield is recovered from `GameState.lastKnownCopiable`, the departure-funnel store of last-known COPIABLE values, so a non-targeted "create a token that\'s a copy of it" (an ETB or dies trigger naming its own source) still creates the token, from what the permanent last was on the battlefield rather than from the printed card `revertCopy` left in the graveyard. Opt-in per call (`createTokenCopyOf`\'s `lastKnownCopiable`), and the Op sets it only where it recovers `{ ref: "$source" }` OUTSIDE exile: an announced `{ target: N }` slot keeps its CR 608.2b fizzle (Dance of Many), and a source found in EXILE is the Eternalize shape above, whose own cost put it there and whose copiable values are the CARD\'s printed ones.',
    },
    {
        op: "becomeCopy",
        status: "implemented",
        cr: "707.2",
        binding: "SpellContext.becomeCopyOf",
        note: 'An EXISTING permanent becomes a copy of another permanent, indefinitely or for a stated duration (CR 707.2 + 611.2a, issue #3236 — Saheeli, Sublime Artificer\'s "−2: Target artifact you control becomes a copy of another target artifact or creature you control until end of turn, except it\'s an artifact in addition to its other types"). The existing-permanent sibling of `createTokenCopy`, and a thin declarative skin over the SAME SpellContext primitive Clone and Vesuvan Doppelganger use, `becomeCopyOf`, via its `recipient` form — one copy execution path (ADR 0045). `target` is the recipient and `source` the copied object, each an object selector (announced slot, `$source`, bound ref). `source` may be an announced graveyard-card slot (Shifting Woodland\'s "target permanent card in your graveyard"): a card off the battlefield contributes its printed values (CR 707.2). `except` is the shared `EffectCopyExcept` clause (CR 707.9), now also carrying `additionalTypes` and `additionalSupertypes` (CR 707.9b — Absorbing Man\'s "he\'s a legendary 4/4 Human Villain creature in addition to his other types", issue #8167) and `additionalActivatedAbilityIds` (CR 707.9a, issue #7207 — Thespian\'s Stage\'s "except it has this ability"): ids of activated abilities printed on the card that prints the RESOLVING ability (`SpellContext.abilityCardId` — the granting card for a granted or copy-gained ability), resolved at execution to `{ sourceCardId, abilityId }` references stamped on the copy\'s `CopyExcept` as `additionalActivatedAbilities`. A copiable value, not a layer-6 grant: `getEffectiveActivatedAbilities` lists it beside the presented definition\'s own abilities (lost with them to a "loses all abilities" effect), it is inherited by a copy of the copy (CR 707.3), and it ends with the copy effect. `duration` omitted is indefinite; given, the copy reverts at that boundary while the permanent stays on the battlefield: every timed copy effect is its own `CardInstanceState.timedCopyEffects` entry with its own expiry (never a single slot, issues #2254 / #2936), ticked in `tickAllDurations`, and on expiry layer 1 is re-materialised from the copy effect the timed ones covered plus the latest survivor (CR 613.7), replaying every noncopy effect (CR 707.4). The ledger is dropped on any battlefield departure (`revertCopy`, CR 400.7) and by a later INDEFINITE copy effect, whose timestamp outranks them. Skipped when either object is gone (CR 608.2b) or both name the same permanent. Distinctness of the two ANNOUNCED targets ("another target") is a targeting rule, declared on the requirement as `excludePriorTargets` (CR 115.3). Not a keyword action, so no `mechanicId`. `forAsLongAs: "source-remains-attached"` (CR 611.2b) is the other duration: the copy lasts while the resolving ability\'s source stays attached to the recipient — a ledger entry with a `condition` in place of a phase, ended by `checkTimedCopyConditions` in the SBA pass when the source is moved, unattached or gone (CR 701.3d); a source not attached as the effect would begin starts nothing. `source` may also be the linked exile pile narrowed to card types (`{ exiledWithSource: true, types }`, CR 607.2a): the one matching card is copied, the controller choosing among several.',
    },
    {
        op: "emblem",
        status: "implemented",
        cr: "114.2",
        binding: "SpellContext.createEmblem",
        notGrammarEmittable:
            "`emblem` names an entry of `convex/cards/emblems.ts`, whose abilities are closures; a Grammar Rule could only mint a key per planeswalker (ADR 0162).",
        note: "Create a command-zone emblem (CR 114, issue #1221). A thin declarative skin over the single SpellContext primitive `createEmblem`, one execution path (ADR 0045). `emblem` is a KEY into the emblem registry (`convex/cards/emblems.ts`) — the granted continuous/triggered abilities carry closures (`applies`/`matches`/`resolve`), so they can't be inlined in a JSON-pure Op body (ADR 0046); the emblem is referenced by id exactly as a token references its synthesized card def, and game state stores only the pure-data `EmblemInstance` (key + owner + display fields). `controller` (default \"controller\") is the emblem's owner (CR 114.3). The emblem's OWN body reuses existing machinery: a continuous ability is a `pt-buff`/other `StaticEffect` collected owner-scoped by the layer system with no permanent source (Sorin, Lord of Innistrad's \"Creatures you control get +1/+0\" anthem, the shipped tracer); a triggered ability is collected owner-scoped by the trigger scanner and resolves through the same interpreter seam as any trigger — so the emblem's effect can itself be an Effect Script of existing sub-Ops. Emblems can't be targeted/removed and persist the rest of the game (CR 114.4), so there is no permanent source to leave play. Not a CR-701 keyword action, so no `mechanicId` (like `dealDamage`).",
    },
    {
        op: "becomeMonarch",
        status: "implemented",
        cr: "726.1",
        binding: "SpellContext.becomeMonarch",
        note: 'Crown a player the Monarch (CR 726, issue #1199). Monarch is an ability-word / game-state designation (GameState.monarchId), NOT a CR 702 keyword — no MECHANICS_REGISTRY keyword row, only this Op row. A thin declarative skin over the single SpellContext primitive `becomeMonarch`, one execution path (ADR 0045): `controller` (default "controller") names who is crowned — the resolving controller (Forth Eorlingas!\'s "You become the monarch", Palace Jailer\'s ETB) or an announced target-slot / relative player. The primitive is idempotent (already-the-monarch is a no-op, CR 726.3) and self-reassigning (crowning someone new displaces the prior holder for free — a single scalar, no separate "stop being monarch" Op). The two CR 726.2 SYSTEM triggered abilities are engine-owned (no card declares them): the "combat damage to the monarch steals it" one is an immediate hook in `applyOneCombatDamage`\'s player branch, while "at the beginning of the monarch\'s end step, that player draws a card" is pushed onto the STACK as a source-less inline-body triggered ability (`buildMonarchDrawStackItem`, triggers.ts, fired from `END_STEP` phase entry) so both players may respond before it resolves — CR-correct, and the pinned monarch draws even if the designation changes before resolution. Used by Forth Eorlingas! (LTC) and Palace Jailer (CN2).',
    },
    {
        op: "gainControl",
        status: "implemented",
        cr: "613.1b",
        mechanicId: "control-change",
        binding: "SpellContext.gainControl",
        note: 'Change control of a permanent (CR 613.1b layer-2 control change, issue #848). A thin declarative skin over the single SpellContext primitive `gainControl`, one execution path (ADR 0045): `target` names the permanent whose control changes — an announced target slot (`{ target: N }` — Aladdin / Old Man of the Sea / Thrull Champion / Infernal Denizen\'s activated "gain control of target …"), the resolving source (`$source`), or a forEach `$each`. `controller` names who gains control (the resolving controller / an announced target-slot player / a relative player). `duration` is the JSON-pure GainControlDuration discriminator, mapped 1:1 onto ControlChangeCondition (CR 611.2b): omitted = an INDEFINITE reassignment (CR 611.2a; no condition, the Ghazbán Ogre shape — never reverts on its own); `while-you-control-source` → controller-controls-source (Aladdin, Thrull Champion); `while-source-tapped` → source-tapped (Preacher, Seasinger); `while-source-tapped-and-power-ge` → source-tapped-and-power-ge (Old Man of the Sea). The conditional durations install the conditional-control SBA that reverts the change when the condition lapses. Skipped when the target is gone / not a permanent or the controller cannot be resolved (CR 608.2b). `until-end-of-turn` installs no condition: the cleanup step ends it (CR 611.2a + CR 514.2, issue #14048, SpellContext.gainControlUntilEndOfTurn). SCOPE: the "when you lose control of it, tap it" rider (Ray of Command / Magus of the Unseen) is not expressible, so it stays resolve() (issue #730). The "and destroy on untap/leave" rider (Merieke Ri Berit) and runtime-computed recipients / parity guards (Ghazbán Ogre, Chaos Lord) also stay resolve() — see per-card NOT-migratable notes.',
    },
    {
        op: "optionChoice",
        status: "implemented",
        cr: "700.2",
        binding: "SpellContext.requestOptionChoice",
        note: 'Modal "choose one" effect (CR 700.2 / 601.2b, issue #849). A thin declarative skin over the single SpellContext primitive `requestOptionChoice`, one execution path (ADR 0045): `modes` is a non-empty ordered list of `{ label, effects }` — each mode a labelled nested `EffectOp[]` (the bullet clauses of a "Choose one —" spell). The chooser picks exactly one mode; the interpreter runs that mode\'s `effects` through the SAME `runOpList` path an `if` branch uses, so a mode body composes bind / ref / if / forEach and even a further suspending Op (a nested `choice` / `mayPay`). `player` (optional) names the chooser — the resolving `"controller"` by default; an announced target-slot / relative player otherwise. NOT for a CR 700.2 SPELL mode (issue #1274): a modal spell picks its mode as it is CAST (CR 601.2b), before it goes on the stack, so its bullet clauses belong on the cast-time `modes[]` framework (`SpellMode`), not here — this Op runs at RESOLUTION and would leave the mode hidden from a responding opponent. Use it for a resolution-time branch that is genuinely NOT a spell mode: an ability site, or a "choose a colour/type/number" sub-choice (CR 608.2). The catalogue guard `convex/cards/__tests__/modalSpells.test.ts` enforces the split. `prompt` is the choice header. Like `if` / `forEach` it is a structural construct that always re-descends on a re-walk (in the interpreter\'s runOpList skip-exception), so a suspension inside the chosen mode resumes correctly. A SINGLE-mode Op auto-resolves — runs the one mode with no prompt (no real choice, Arena-style). Skipped when the chooser is gone (CR 608.2b). SCOPE (issue #849): the "choose one" form only, and it stays there (ADR 0089 / ADR 0094). "Choose two" / "choose one or more" / "You may choose the same mode more than once" on a PRINTED modal spell or activated ability are announce-time cardinality — `ModeSelection` next to `CardDefinition.modes` / `ActivatedAbility.modes` (convex/gre/modeSelection.ts), never a count on this Op.',
    },
    {
        op: "drainManaPool",
        status: "implemented",
        cr: "106.4",
        binding: "SpellContext.drainManaPool",
        note: 'A player loses all unspent mana (CR 106.4, issue #5260). A thin declarative skin over the SpellContext primitive `drainManaPool`, one execution path (ADR 0045): `player` names whose pool empties, fungible and restricted units alike. The primitive returns the drained record; this Op drops it, so "you add the mana lost this way" (Drain Power) stays outside the Op. Skipped when the player cannot be resolved (CR 608.2b). First card: Mana Short.',
    },
    {
        op: "addMana",
        status: "implemented",
        cr: "106.1",
        binding: "SpellContext.addManaTo / addMana",
        note: 'Add mana to a player\'s mana pool (CR 106.1, issue #850). A thin declarative skin over the SpellContext mana-add primitives `addManaTo` / `addMana` (the self-caster form `addMana(cost)` is `addManaTo(controllerId, cost)`), one execution path (ADR 0045): `mana` is the JSON-pure per-colour amount map (EffectManaPool — WUBRGC, each a positive integer or an EffectValue such as a `count` or `ref`, read at resolution; an unresolvable or non-positive amount adds nothing, CR 106.1), passed to the primitive as a CardManaCost (which ignores the X/generic slots). "Add {R} for each creature you control" is the emitting Grammar Rule (`ADD_MANA_FOR_EACH`); "any one color" composes from `optionChoice`, one `addMana` mode per colour. `player` names whose pool receives it — the resolving `"controller"` by default (a ritual adds to its caster\'s pool, CR 106.4: Dark Ritual "Add {B}{B}{B}"); an announced target-slot / relative player otherwise. Skipped when the player cannot be resolved (CR 608.2b). SCOPE (issue #850): "Add one mana of any colour" is NOT a field of this Op — it is a runtime colour choice, composed as an `optionChoice` over `colorChoiceModes` whose every mode is one fixed-pip `addMana` (The Legend of Roku\'s chapter II); N such mana ("any combination of colors", "one mana of any color for each …") wraps that in `forEach { set: "times", count }` (issue #1368, Manamorphose / Coalition Relic). Restriction-riders ("spend only on …", addRestrictedMana) are NOT folded — no free card demands them this wave; they stay resolve() until a card needs them. Most `addMana` call sites are activated MANA abilities (`effect:`, useStack:false — Black Lotus, Llanowar Elves), which the migration classifier does not count; the folded closures are the one-shot mana rituals.',
    },
    {
        op: "addManaOfProducedType",
        status: "implemented",
        cr: "106.1b",
        binding: "SpellContext.requestOptionChoice + addManaTo",
        note: 'Add one mana of any TYPE the firing tap produced (CR 106.1b the six types, CR 605.4a the triggered mana ability resolving at once): Mana Flare "that player adds one mana of any type that land produced", Kinnan "add one mana of any type that permanent produced". The types are the PERMANENT_TAPPED event\'s `manaProduced` entries; one type adds it with no choice, several raise an `option-pick` for the recipient offering only those types. `player` names whose pool receives it (the resolving controller by default; `$event.controllerId` for "that player"). Adds exactly one mana; nothing for a tap that produced none or another event. Emitted by the produced-type clause rule (`effectClause.ts`).',
    },
    {
        op: "coinFlip",
        status: "implemented",
        cr: "705.2",
        binding: "SpellContext.requestCoinFlip",
        note: "Flip a coin, then run the win / loss branch (CR 705, issue #851). A thin declarative skin over the single SpellContext primitive `requestCoinFlip` (the suspending reveal flip, ADR 0023: `requestFlipSequence` as a sequence of one), one execution path (ADR 0045): the bit is drawn ONCE from the seeded PRNG, PAUSES resolution to animate the coin landing (WIN/LOSE reveal overlay), and on resume the persisted outcome short-circuits the re-run (no re-roll: the engine runs each instruction once; CR 608.2c orders them). `win` / `loss` are each `{ consequence, effects }` — a labelled nested `EffectOp[]` run through the SAME `runOpList` path an `if` branch / optionChoice mode uses, so a branch composes bind / ref / if / forEach and even a further suspending Op (Goblin Kites' delayed-body sacrifice-on-loss, Orcish Captain's +2/+0-or--0/-2 buff, Bottle of Suleiman's create-token-or-take-5, Goblin Lyre's creature-count damage). `player` (optional) names the player who flips and calls (CR 705.2) — the resolving `\"controller\"` by default; an announced target-slot / relative player otherwise. Like `if` / `optionChoice` it is a structural construct that always re-descends on a re-walk (in the interpreter's runOpList skip-exception), so a suspension inside the taken branch resumes correctly. Skipped when the flipper is gone (CR 608.2b). SCOPE (issue #851): the suspending reveal flip only — and the DEFAULT for every coin-flip card, because this is the Op the client animates. Goblin Artisans briefly used a synchronous sibling Op (issue #1281, retired by issue #5521) and lost its animation as a result; it is back on this Op. The TRUE repeat-until-lose / doubling-stake loop cards (Mana Clash, Game of Chaos) are still NOT folded by this Op: they need an unbounded loop + arithmetic value the frozen grammar does not carry, so they stay resolve() until demanded. Note Mijae Djinn / Ydwen Efreet use THIS same `requestCoinFlip` primitive (not a separate synchronous flip) yet remain resolve() for an unrelated reason — they are blocked on combat-manipulation Ops (removeFromCombat / unblock), not on the coin flip. A branch's `effects` MAY be empty (issue #1367) — a deliberate no-op for a flip that only does something on ONE outcome (Mana Crypt — 'if you LOSE, deal 3 damage', win branch does nothing); before this relaxation the only workaround was padding the otherwise-empty branch with a placeholder Op (Chaotic Strike's unconditional draw riding in both branches, `inv/red.ts`, left as-is — retiring that workaround is a separate, behaviour-sensitive cleanup).",
    },
    {
        op: "coinFlipSeries",
        status: "implemented",
        cr: "705.2",
        binding: "SpellContext.requestFlipSequence",
        note: 'Flip a SERIES of coins and bind its results as numbers (CR 705.1\u2013705.2, issue #3813, ADR 0144) \u2014 "flip a coin that many times or until you lose a flip" (Squee\'s Revenge), "flip a coin until you lose a flip", "flip X coins". The bounded loop lives INSIDE this Op, never in the grammar: ADR 0045\'s four structural constructs stay frozen, and the payoff is written with them (`if` over a comparison on the bound counts, a `scaled` value reading them). A thin declarative skin over the single SpellContext primitive `requestFlipSequence` (the Flip Sequence, ADR 0023 Amendment I, issue #5519: the whole series is drawn ONCE from the seeded PRNG, persisted, and revealed in ONE suspension that both seats watch), one execution path (ADR 0045). Ends after `count` flips or, with `untilLoss`, at the first lost flip; binds `bindFlips` / `bindWins` / `bindLosses` as NUMBER bindings (the `chooseNumber` family). The bindings are written after the ack of the reveal. A leaf: it suspends at its own position and re-runs there on resume reading the stored faces (no re-roll, CR 608.3); a re-walk after a LATER suspension skips it by position, so it never re-flips (the engine runs each instruction once; CR 608.2c orders them). Deliberately NOT: a per-flip body, a voluntary stop (Fiery Gambit), a no-call heads flip (CR 705.2).',
    },
    {
        op: "bringFromOutsideGame",
        status: "implemented",
        cr: "400.11b",
        binding:
            "SpellContext.getOutsideGameCards / requestOutsideGameCard / bringFromOutsideGameToHand / markKnownToAll / notifyReveal",
        note: "Bring a card in from outside the game (CR 400.11b) and reveal it (CR 701.20a) — \"You may reveal a sorcery card you own from outside the game and put it into your hand.\" (the Wish cards; Burning Wish). The pool is `outsideGamePool` (`gre/outsideGame.ts`): the `PlayerState.outsideGame` holder built at game init from the Match deck's sideboard snapshot (CR 400.11a), plus the companion while its slot is unspent (taking it spends the slot, as the summon special action does). CR 400.11 — outside the game is NOT a zone, which is why this is an Op and not `choice` + `reveal` + `moveZone`: each of those is keyed on a zone, and the pool's hidden-information exposure (`outsideGamePeek`, the chooser alone) and its submit check are its own. `filter` is precomputed into the `choose-outside-game-card` pick's `candidateIds` through the shared `matchesCardFilter` over the registry characteristics, exactly as a hidden library search's is. Optional by construction (count 0..1: every printed form says \"you may\"); a pool with no match still raises the pick with an empty allow-list, and the projection hides the allow-list from non-choosers, so neither the pick nor its size tells the other players what the hidden sideboard holds. The pick suspends once; on the replay the card moves to hand and is then revealed to every player (`markKnownToAll` stamps hand/library cards only, so the reveal follows the move).",
    },
    {
        op: "reveal",
        status: "implemented",
        cr: "701.20",
        mechanicId: "reveal",
        binding: "SpellContext.markKnownToAll / notifyReveal",
        note: 'Reveal to every player (CR 701.20a, issue #920 / #682 — promoted from the `planned` backlog; issue #945 — extended to a searched-and-found card). A thin declarative skin over the single SpellContext primitive `markKnownToAll` (ADR 0026), one execution path (ADR 0045): the named card(s) are stamped with every player in `knownTo`, so the wire projection (`convex/gameProjections.ts`) shows the real card instead of nulling the slot. A third shape, `zone: "library"`, shows the whole library or, with `count`, its top cards alone, which stay where they are and are named by `bind`. TWO mutually-exclusive shapes: (a) `zone: "hand"` — reveal `player`\'s WHOLE hand (Thoughtseize / Duress / Inquisition of Kozilek / Grief\'s "target player reveals their hand"), no-op on an empty hand (CR 608.2b); (b) `cards: <bare picks ref>` (issue #945) — reveal the SPECIFIC card(s) a preceding search-library `choice` bound, the tutor "search …, reveal it, put it into your hand, then shuffle" clause (Spellseeker, Stoneforge Mystic, Brightglass Gearhulk, Expedition Map). `markKnownToAll` already accepts arbitrary instance ids and scans library+hand, so the reveal is placed BEFORE the moveZone/shuffle: the picked card is stamped while still in the library, keeps its all-players knowledge through the move into hand, and survives the trailing shuffle (which only clears knowledge of cards still in the library, CR 701.20). No-op when the choice found nothing (CR 608.2b). SCOPE: only the ALL-PLAYERS reveal is folded. A private "look" (ONE knower, e.g. Word of Command\'s "look at target opponent\'s hand") is a DIFFERENT, narrower primitive (`SpellContext.markKnown`) and stays resolve() — Word of Command\'s control-transfer protocol has other reasons to stay resolve() regardless (ADR 0037). A single library-top reveal-to-hand (Dark Confidant, Caustic Bronco) is NOT this Op either: it is `digMatchingToHand` with `look: 1` and a match-all filter, which owns its reveal dialog. TWO HALVES, ONE REVEAL (ADR 0026, issue #3425): alongside the persistent `markKnownToAll` grant the Op fires `notifyReveal` (kind "reveal", audience = every player) — CR 701.20a\'s "show that card to all players for a brief time", the transient dialog every sibling reveal-shaped Op (`revealTopAndRoute`, `revealUntilMatch`, `digMatchingToHand`, `explore`) had fired all along. It was opt-in until #3425 on the argument that a reveal followed by a picker (Thoughtseize) shows the picker instead; that covered the PICKER\'s owner only, and the revealed player — plus every onlooker — saw nothing, across all 31 shipped cards. BOTH shapes notify, and the pairing lives in the executor, so no card definition opts in and none can forget. It is NOT folded into `markKnownToAll` itself: `lookDistribute`, `revealAndCategorize` and the `library-top` set selector call that primitive while owning their own dialog (or none), so folding would double-pop. The notification also doubles as the in-resolution record of what is public — `SpellContext.putLibraryCardsOnTop` reads it back so the tutor-to-top template (reveal → shuffle → put on top: Sterling Grove — the sibling tutors of that family put the card in HAND and never reach that primitive) keeps the all-players knowledge the shuffle wiped instead of collapsing to owner-only. THIRD SHAPE (issue #3808): `zone: "library"` — the WHOLE-LIBRARY reveal ("Reveal the cards in your library", Guided Passage). The same `markKnownToAll` + `notifyReveal` pair over `getLibraryCards(player)` instead of the hand, so every library card is stamped known to every player: `knownLibraryIndices` (`gre/libraryKnownRuns.ts`) then hands the whole pile to every viewer face-up with no new wire channel, and `determinize` stops re-dealing it for the bot\'s search. CR 400.2 still calls the ZONE hidden ("even if all the cards in one such zone happen to be revealed"), which is why this is a knowledge stamp and not a zone change, and CR 701.20d is why it dies at the trailing shuffle (`shuffleLibrary` clears every library card\'s knowledge). Its optional `bind` records the revealed ids as a PICKS binding — the only `reveal` shape that binds, and the reason it does is that a following `choice { kind: "choose-library-card", candidates: [{ ref }] }` must name a set CR 701.20a actually made public: with the reveal binding its own output, that invariant holds by construction and the validator checks it rather than trusting the author to pair the right ref. No-op on an empty library (CR 608.2b).',
    },
    {
        op: "winGame",
        status: "implemented",
        cr: "104.2a",
        binding: "SpellContext.winGame",
        note: 'Designate the winning player (CR 104.2a, issue #1066 — Coalition Victory). A thin declarative skin over the single SpellContext primitive `winGame`, one execution path (ADR 0045): sets `state.gameOver` through the SAME seam State-Based Actions use (`checkGameOverSBA`, `gre/sba.ts`) — winnerId = the resolved `player`, loserId = the opponent, reason "alternate-win" (the only `gameOver.reason` with no CR 704.5 "why the loser lost" story, since there is none — the winner is DESIGNATED, not the loser defeated). No-op if the game already ended (mirrors `drawGame`\'s guard). The Op itself carries no predicate — Coalition Victory gates it behind nested `if`s (a `{ domain: { of } } >= 5` land-of-each-basic-type check, five `count` checks for a creature of each color) built entirely from EXISTING constructs, so the win condition needed no new predicate grammar. SCOPE (issue #1066): the 2-player `state.gameOver` seam only — no "can\'t win the game" replacement hook (Platinum Angel) exists yet; noted as a future extension point, not built (no INV card needs it).',
    },
    {
        op: "loseGame",
        status: "implemented",
        cr: "104.3e",
        binding: "SpellContext.loseGame",
        note: 'The named player loses the game (CR 104.3e, "an effect may state that a player loses the game"), issue #8583. The loss-side twin of `winGame`: a thin declarative skin over the existing `SpellContext.loseGame` primitive, one execution path (ADR 0045), which ends the game through `endGame` (first writer wins, so a decided game is never re-decided). The Op carries no predicate: the Pact cycle (Slaughter Pact, Summoner\'s Pact, Pact of Negation, Pact of the Titan) gates it inside a `delayedTrigger` body behind a `mayPay` and an `if { not }` ("At the beginning of your next upkeep, pay {2}{B}. If you don\'t, you lose the game."). Not routed through the CR 614 lose-game replacement loop: the only shipped "you don\'t lose the game" replacement (Lich) is scoped to the CR 704.5a life loss.',
    },
    {
        op: "sacrificeAndReturn",
        status: "implemented",
        cr: "701.21",
        binding:
            "SpellContext.sacrifice + SpellContext.returnCardSetToBattlefield",
        note: 'Sacrifice one announced permanent and return one announced graveyard card to the battlefield TOGETHER, only when BOTH targets are still legal (CR 701.21a sacrifice, CR 608.2b target legality, CR 400.7 zone change; issue #7206 — Goblin Welder: "Choose target artifact a player controls and target artifact card in that player\'s graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield"). A thin declarative skin over two existing SpellContext primitives (ADR 0045): `sacrifice` for the `sacrificed` slot and `returnCardSetToBattlefield` (a one-entry batch) for the `returned` slot. Both fields are announced `{ target: N }` slots. ALL-OR-NOTHING — the reason this is an Op and not `sacrifice` + `moveZone`: CR 608.2b resolves a multi-target ability partially when one target is illegal, while the printed "if both targets are still legal" gate forbids that, so a blanked slot, a permanent that left the battlefield or a card that left the graveyard skips BOTH halves. Both moves run inside one executor with no SBA, priority or trigger resolution between them, so the leaves-the-battlefield and enters-the-battlefield triggers of the swap are put on the stack together. The companion target-group directive `zoneOwnerOfPriorPermanentController` (`TargetRequirement`) binds the graveyard group to "that player\'s graveyard" — the CONTROLLER of the permanent the earlier group announced — via the same `zoneOwnerId` lowering as `zoneOwnerOfPriorPlayerTarget`. The returned card enters under its owner\'s control (the graveyard owner is the sacrificing player by that binding).',
    },
    {
        op: "divideIntoPiles",
        status: "implemented",
        cr: "608.2",
        binding: "SpellContext.requestChoice + SpellContext.requestPickPile",
        note: "CR-generic \"separate a set of objects into two piles, another player chooses one\" divide-then-choose cycle (ADR 0053, pile division, issue #1067 — Fact or Fiction, Do or Die, Death or Glory, Bend or Break, Fight or Flight, Stand or Fall). Drives a new two-step `DividePilesKind` pending-choice family riding the existing persisted `pendingChoices` array (no new top-level GameState key): step 1 (`divide-piles`) reuses the ordinary zone-pick `requestChoice` shape for the divider's total 2-way partition of `objects`; step 2 (`pick-pile`) is the new `requestPickPile` primitive for the chooser over the completed piles. `chosenEffect` / `otherEffect` (ordinary EffectOp[] reusing `destroy` / `moveZone` / `forEach` / `restrictCombat`) then run against `chosenBind` / `otherBind` — LIST bindings (ADR 0049's family) naming the two pile id lists. One Op, six cards, DSL-first (ADR 0045) — no card needed a `resolve()` closure.",
    },
    {
        op: "restrictCombat",
        status: "implemented",
        cr: "508.1a",
        binding:
            "SpellContext.setCantAttackThisTurn / setCantBlockThisTurn / setCantBeBlockedThisTurn / setAllCreaturesCantAttack / setAllCreaturesCantBlockThisTurn / setMustBlockAttacker / setCantBeBlockedExceptByThisTurn",
        note: 'Grant a turn-scoped combat restriction: "can\'t attack" (CR 508.1c), "can\'t block" (CR 509.1a — both from ADR 0053 pile division: Fight or Flight\'s unchosen attacking pile, Stand or Fall\'s unchosen blocking pile), "can\'t be blocked" (CR 509.1b — the evasion side, `setCantBeBlockedThisTurn`: Teleport, Trailblazer, Tawnos\'s Wand, Runed Arch, Creeping Tar-Pit\'s animate-then-unblockable), all three PERMANENT-scoped via a `target`. A fourth mode, `"cant-attack-all"` (CR 508.1c / 611.2c, issue #2002 — Orim\'s Chant\'s kicked mode: "creatures can\'t attack this turn"), is GAME-scoped instead: no `target`, sets `GameState.cantAttackThisTurn` via `setAllCreaturesCantAttack`, read by `validateAttackerEligibility` alongside the per-instance flag — CR 611.2c is why it also covers a creature entering the battlefield LATER the same turn (a rules-modifying effect, not a characteristic-modifying one, applies to objects that did not exist when it began) — a case a `forEach` sweep over the per-instance flag cannot reach. A thin declarative skin over four SpellContext primitives, one execution path (ADR 0045) — the same restriction-grant reuse `tapUntap` already established for tap/untap. Cleared at CLEANUP (CR 514.2) like every other "this turn" combat flag; its `scope: "combat"` (Overencumbered\'s "creatures can\'t attack this combat") sets `GameState.cantAttackThisCombat` instead, cleared by `endCombatStep` (CR 511.3). A fifth mode, `"must-block"` (CR 509.1c, issue #3713 \u2014 Rampant Elephant: "Target creature blocks this creature this turn if able"), is the ATTACKER-NAMED requirement: `target` is the BLOCKER, `attacker` the object it must block (`$source` for the Elephant), routed to `setMustBlockAttacker` \u2192 `CardInstanceState.mustBlockAttackersThisTurn`, enforced by `getRequiredBlockerAssignments` (so the declaration fold, the maximum-requirements backstop and the Bot all obey it) only while the named attacker is attacking and the block is legal. Provoke (CR 702.39a) is the next consumer, adding its untap half and `scope: "combat"`: the requirement lasts that combat only (`mustBlockAttackersThisCombat`, cleared by `endCombatStep`), where the default lasts every declare-blockers step of the turn.',
    },
    {
        op: "nameCard",
        status: "implemented",
        cr: "201.4",
        binding: "SpellContext.requestNameCard",
        note: 'Names a card as part of resolution (CR 201.4, issue #1085 — Desperate Research: "Choose a card name other than a basic land card name"). A thin declarative skin over the single SpellContext primitive `requestNameCard`, one execution path (ADR 0045): SUSPENDS like `choice` / `mayPay` — the binding name doubles as the choiceId, so the stored chosen name IS the picks-family binding (a single-element string array, the identical runtime shape a `choice` Op\'s picks use) a later `EffectCardFilter.name` bare ref reads back. `player` names the chooser; `bind` is REQUIRED (a name choice nothing reads back is meaningless); `nameRestriction` (CR 201.4a — `no-basic-land`, "other than a basic land card name"; `no-land`, Cabal Therapy\'s "a nonland card name"; `land-only`, "a land card name") is checked at SUBMIT time (`applyNameCardSubmit`) — the chooser is asked again on an illegal name, exactly like every other rejection in that pipeline. `recordOnSource` (CR 607.2d) also writes the name onto the source permanent\'s `chosenName`, the field its linked "the chosen name" abilities read. Was `EFFECT_OP_BACKLOG`\'s `nameCard` reservation (CR 201.4, ~3 blocked closures) — promoted here.',
    },
    {
        op: "chooseCreatureType",
        status: "implemented",
        cr: "205.3m",
        binding: "SpellContext.requestOptionChoice",
        note: "Chooses a CREATURE TYPE as part of resolution (CR 205.3m, issue #3721 \u2014 Tsabo's Decree: \"Choose a creature type. Target player reveals their hand and discards all creature cards of that type. Then destroy all creatures of that type that player controls.\"). The `nameCard` sibling for types, and `chooseNumber`'s for a non-numeric answer. The engine already had this choice, but ONLY as a permanent enters (`entersWith.asEnters: { kind: \"subtypes\" }` \u2192 `CardInstanceState.chosenSubtypes`, Engineered Plague / Conspiracy), which a resolving instant or sorcery cannot use: there is no permanent to stamp the answer on, and it must live on the STACK ITEM until the script that asked for it finishes. A thin declarative skin over the EXISTING `SpellContext.requestOptionChoice` primitive, one execution path (ADR 0045) \u2014 NOT a new Pending Choice kind: the option list is CR 205.3m's table, each option carrying `subtype`, which is the channel the as-enters family already uses, so the client combobox (`subtype-option-combobox.tsx`) and the bot prior `subtypeModePrior` (`gre/ai/choicePriors.ts`, which ranks the types actually on the battlefield so a ~280-option list does not collapse to the first eight alphabetically) both serve it unchanged. Deliberately NOT `optionChoice`: that Op carries one `effects[]` body per mode, so a creature-type pick would be ~280 duplicated bodies and still could not BIND the answer. SUSPENDS like `nameCard` / `choice` / `mayPay` \u2014 the binding name doubles as the choiceId, so the stored option id (which IS the subtype string) is the picks-family binding an `EffectCardFilter.subtype` bare ref reads back (issue #3721 widened that field from `string | string[]` to admit `{ ref }`, mirroring `name`'s literal-or-ref pair; every matcher resolves it FAIL-CLOSED \u2014 an unresolved ref yields the empty subtype list, which matches nothing, because the fail-open reading would discard a whole hand and destroy a whole board). `bind` is REQUIRED: a type choice nothing reads back is a prompt with no effect. Named for the MECHANIC and the CR wording rather than a generic `chooseSubtype { family }` (issue #1917): card #1 names it, and the generic SHAPE waits for card #2 to show the axis of variation \u2014 a land type or an artifact type would be that second card, and neither is shipped.",
    },
    {
        op: "chooseLandType",
        status: "implemented",
        cr: "205.3i",
        binding: "SpellContext.requestOptionChoice",
        note: 'Chooses a LAND TYPE as part of resolution (CR 205.3i, issue #5173 \u2014 Vision Charm: "Choose a land type and a basic land type. Each land of the first chosen type becomes the second chosen type until end of turn."). The land-type sibling of `chooseCreatureType`, sharing its executor core: a thin declarative skin over `SpellContext.requestOptionChoice`, one execution path (ADR 0045), whose options are CR 205.3i\'s land-type table (or, with `basic: true`, CR 305.6\'s five basic land types), each carrying `subtype` so the client combobox and the bot prior `subtypeModePrior` serve it unchanged. SUSPENDS like `chooseCreatureType`; the binding name doubles as the choiceId, and the stored subtype string is the picks-family binding a bare `{ ref }` reads back in an `EffectCardFilter.subtype` ("each land of the first chosen type") or in `setSubtype.subtypes` with `family: "land"` ("becomes the second chosen type"). `bind` is REQUIRED. Not `optionChoice` over the basics: "a land type" is the whole CR 205.3i table, and an `optionChoice` cannot bind its answer for a later filter to read.',
    },
    {
        op: "vote",
        status: "implemented",
        cr: "701.38",
        binding: "SpellContext.requestChoice",
        mechanicId: "vote",
        note: "Votes for an OBJECT (CR 701.38, issue #2071 \u2014 Council's Judgment: \"Starting with you, each player votes for a nonland permanent you don't control. Exile each permanent with the most votes or tied for most votes.\"). CR 701.38a: each player, starting with the resolving controller and proceeding in turn order, chooses one candidate. The Op COLLECTS the votes and BINDS the candidates with the most votes or tied for most (the pure `tallyVotes`, gre/voteTally.ts) as a picks binding; it never acts on them \u2014 the following Op does (Council's Judgment: `forEach { set: \"bound\" }` + `exile`), so the next object vote reuses it with a different tail and there is no `outcome:` field. `candidates` is the `forEach` permanents selector, resolved by the same `selectForEachMembers` and frozen at the Op's entry (CR 608.2h): a non-targeted sweep, so hexproof, protection and ward never narrow it (CR 115.1). A thin declarative skin over the EXISTING `requestChoice` (`choose-permanents` over a `candidateIds` allow-list on every battlefield) \u2014 no new Pending Choice kind, so the submit validator, the board-click UI and the Bot's `choose-permanents` candidate generator serve it unchanged. SUSPENDS once per voter under a choiceId keyed by the Op's checkpoint (the `castDuringResolution` several-suspends shape); each prompt lists the votes already cast, because a vote is public. One candidate \u2192 no prompt (Arena parity); none \u2192 no vote, binding uncaptured (CR 609.3). Deliberately NOT: option votes (CR 701.38b's \"words with no rules meaning\" \u2014 Capital Punishment, Council's dilemma cards) and CR 701.38d's extra votes, which is why the `vote` keyword-action row stays `planned`.",
    },
    {
        op: "digMatchingToHand",
        status: "implemented",
        cr: "701.20a",
        binding:
            "SpellContext.peekLibraryTop / markKnownToAll / notifyReveal / getLibraryCards / moveCardById",
        note: 'CR 701.20a reveal / CR 401.4 look (issue #1085 — Desperate Research: "Reveal the top seven cards of your library and put all of them with that name into your hand. Exile the rest."). Deterministic sibling of `lookDistribute`: reveals the top `look` cards of `player`\'s library to EVERY player (unlike `lookDistribute`\'s PRIVATE per-chooser look) — a two-part public reveal (ADR 0026): `markKnownToAll` is the PERSISTENT grant (the card keeps a face-up "eye" for its controller and stays visible in the opponent\'s view even after it rides into hand) and `notifyReveal` (kind "reveal", audience = all) pops the TRANSIENT reveal dialog on both clients. It then puts EVERY looked-at card matching `filter` into hand with NO player choice (the filter alone decides — CR 608.2b, zero matches is a no-op for the hand leg), and sends every non-matching looked-at card to `destination` ("exile" — Desperate Research; "graveyard" — a Surveil-shaped future card). A thin declarative composition over existing SpellContext primitives, one execution path (ADR 0045); `filter` is REQUIRED but MAY be the match-all `{}` — a PUBLIC reveal-and-keep-all (Dark Confidant: "reveal the top card and put it into your hand") that `lookDistribute`\'s PRIVATE keep-all (`take` = `look`) cannot express, so this is NOT redundant with it. `bind` (optional) snapshots the FIRST card put into hand, mirrors `lookDistribute`\'s own `bind`. No new SpellContext primitive — pure composition, per the "generalize, don\'t add" primitive-reuse rule.',
    },
    {
        op: "lookRandomHand",
        status: "implemented",
        cr: "400.2",
        binding: "SpellContext.lookRandomHandCard / notifyReveal",
        note: "CR 400.2 look (Urza's Bauble) — \"Look at a card at random in target player's hand\". The PRIVATE-look counterpart the `reveal` Op's note called out as NOT folded (a single-knower look, vs `reveal`'s all-players CR 701.20 grant). Folds two SpellContext primitives, one execution path (ADR 0045): `lookRandomHandCard` (a private sibling of the public `revealRandomHandCard` — same seeded-PRNG pick, but `grantKnowledge` to the looker ALONE so only they see the real card on the wire) and `notifyReveal` (the transient look dialog, audience = the looker). `player` is the hand owner (an announced target slot on Urza's Bauble); `looker` (optional) defaults to the resolving controller (CR 113.7). No-op on an empty hand (CR 608.2b). Distinct from Word of Command's private full-hand look, which stays resolve() for its control-transfer protocol (ADR 0037). A single library-top reveal-to-hand (Dark Confidant, Caustic Bronco) composes from `digMatchingToHand` (`look: 1`, match-all filter).",
    },
    {
        op: "lookHand",
        status: "implemented",
        cr: "400.2",
        mechanicId: "reveal",
        binding: "SpellContext.markKnown / notifyReveal",
        note: "CR 400.2 look (issue #2383, Elite Spellbinder) — \"Look at target opponent's hand\": a PRIVATE look at the WHOLE hand. The whole-hand sibling of `lookRandomHand` (Urza's Bauble, one random card) and the private counterpart of the public `reveal` Op (CR 701.20, `markKnownToAll` — every player); it is the full-hand private look the `reveal` row calls out as NOT folded there, which until now forced a card into resolve() (Word of Command, which stays resolve() anyway for its ADR 0037 control-transfer protocol). Folds two SpellContext primitives, one execution path (ADR 0045): `markKnown` (ADR 0026 — every card currently in `player`'s hand stamped known to the looker ALONE, so the wire projection shows the real cards to that one viewer and card backs to everyone else) and `notifyReveal` (the transient look dialog, audience = the looker). `player` is the hand owner (an announced target slot on Elite Spellbinder); `looker` (optional) defaults to the resolving controller (CR 113.7). NOT redundant with the pick that usually follows it: a `choice(zone: \"hand\", zoneOwnerId: <that player>)` already exposes that hand to its chooser for as long as the pick is head-of-queue (`handPickExposed`, issue #1698, `convex/gameProjections.ts`), but the look is its OWN game action — it happens even when the filtered pick never raises (CR 608.2b: an all-lands hand under Elite Spellbinder's nonland filter still gets looked at), and the knowledge it grants OUTLIVES the pick window while the #1698 exposure ends with it. The Thoughtseize/Duress template instead makes the hand visible with a PUBLIC `reveal`, a different game action with a different audience. Knowledge persists past the resolution until an uncertainty event clears it (ADR 0026), which is the paper behaviour: you looked, you know. No-op on an empty hand (CR 608.2b).",
    },
    {
        op: "restrictAttackers",
        status: "implemented",
        cr: "508.1",
        binding: "SpellContext.restrictAttackers",
        note: "Island Sanctuary's player-scoped \"until your next turn, you can't be attacked except by creatures with flying and/or islandwalk\" protection (CR 508.1c, issue #1283). A thin declarative skin over the single SpellContext primitive `restrictAttackers`, one execution path (ADR 0045): sets `state.playerAttackRequirements` to `player`'s id, read by the attack-declaration legality check (`gre/combat.ts`) and cleared at the START of that player's next turn (`gre/phases.ts`) — mirroring `grantCastTiming`'s \"until your next turn\" boundary, NOT CLEANUP. Distinct from `restrictCombat`, which is PERMANENT-scoped (a target creature can't attack/block/be-blocked) with no \"except by\" qualifier — this is a PLAYER-scoped protection with the flying/islandwalk carve-out baked into the primitive itself. The SHAPE stays narrow (no second printed card has shown the axis of variation yet, so no generalized \"can't be attacked except by …\" grammar), but the NAME is the mechanic's, never the card's (issue #1917): a second such card generalizes the shape without renaming the Op. Skipped when the player cannot be resolved.",
    },
    {
        op: "setProtectionFromEverything",
        status: "implemented",
        cr: "702.16i",
        binding: "SpellContext.setPlayerProtectionFromEverything",
        note: 'The One Ring\'s player-scoped "you gain protection from everything until your next turn" (CR 702.16b/e/i applied to a player via CR 115.4, issue #674). A thin declarative skin over the single SpellContext primitive `setPlayerProtectionFromEverything`, one execution path (ADR 0045): appends `player`\'s id to `state.playerProtectionFromEverything` (a LIST, not a slot — both players can hold the protection at once when each casts their own copy on successive turns), and the grantee\'s entry is dropped at the START of their OWN next turn (`gre/phases.ts` advanceTurn) — mirroring `restrictAttackers` / `grantCastTiming`\'s "until your next turn" boundary, NOT CLEANUP, because the protection must survive the whole intervening opponent turn. Exactly two of protection\'s clauses have a player analogue and this Op wires both through ONE predicate, `playerHasProtectionFromEverything` (`gre/protection.ts`): CR 702.16b targeting — read by BOTH `getLegalTargets` (the offered set) and the `selectTarget` mutation (the accepted set), so offered and accepted can\'t diverge; and CR 702.16e damage — read at the top of `applyPlayerDamagePrevention`, the single chokepoint every player-damage sink (spell/ability, redirect, combat) already routes through, checked BEFORE the shield walk so no finite shield is spent on damage that never lands. Damage flagged unpreventable bypasses it exactly as it bypasses every other prevention (those sinks skip the function). The remaining clauses (can\'t be blocked / enchanted / equipped, CR 702.16c/d/f) are permanent-only; being ATTACKED stays legal (protection prevents the damage, it does not bar the attack). UNCONDITIONAL, unlike every other protection surface: the card-scoped keyword (`staticAbilities: ["protection from <colour>"]`) is colour-parametrized and lives on a permanent, `preventDamage` establishes a FINITE / source-matched shield — protection from EVERYTHING is protection from each and every object regardless of characteristics with no controller exception (the protected player\'s OWN spells and sources are barred too), so there is nothing to parametrize and the Op stays a single-purpose skin rather than a generalized "player gains protection from Q" grammar (ADR 0045 "generalize, don\'t add" — The One Ring is the only printed card with this shape). Duration is intrinsic, so no `duration` field. Skipped when the player cannot be resolved (CR 608.2b).',
    },
    {
        op: "grantPlayerKeyword",
        status: "implemented",
        cr: "611.2a",
        binding: "SpellContext.grantPlayerKeywordUntilEndOfTurn",
        note: 'A PLAYER gains a targeting keyword until end of turn (CR 611.2a / 514.2): "You gain shroud until end of turn" (Gilded Light), "You gain hexproof until end of turn", "You gain hexproof from blue and from black until end of turn" (two Ops, CR 702.11f). A thin declarative skin over the single SpellContext primitive `grantPlayerKeywordUntilEndOfTurn`, one execution path (ADR 0045): `keyword` lands on `PlayerState.keywordsUntilEndOfTurn` and is read by ONE predicate, `playerKeywordBarsTargeting` (`gre/permanentGuard.ts`), at every player-target gate — `getLegalTargets` (offered), `selectTarget` (accepted), the CR 608.2b resolution re-check and the client nameplate — so they cannot diverge. `keyword` is `"shroud"` (CR 702.18a, every source), `"hexproof"` (CR 702.11c, an opponent\'s source) or `"hexproof from <quality>"` (CR 702.11d read on a player: an opponent\'s [quality] spell or an ability from an opponent\'s [quality] source; a quality `parseHexproofQuality` cannot name is refused by the validator, fail-closed). Cleared at CLEANUP (CR 514.2) with the player\'s other "until end of turn" effects; rides the public projection on the player object. Duration intrinsic, no `duration` field. DISTINCT from `grantAbility` (a permanent\'s layer-6 ability), from the `player-guard` static (a permanent\'s continuous grant, gone with its source; its `hexproof` clause, CR 702.11c "You have hexproof", is read by the same predicate) and from `setProtectionFromEverything` (also blanks damage, until your next turn). Skipped when the player cannot be resolved (CR 608.2b).',
    },
    {
        op: "grantSpellCounterImmunity",
        status: "implemented",
        cr: "611.2c",
        binding: "SpellContext.grantSpellCounterImmunityThisTurn",
        note: "Turn-scoped \"Spells you control can't be countered this turn\" (Veil of Summer; CR 611.2c — a rules-modifying effect, so it covers spells cast after it began; CR 101.2 — the \"can't\" beats the instruction to counter). A thin declarative skin over the single SpellContext primitive `grantSpellCounterImmunityThisTurn`, one execution path (ADR 0045): `player` is listed on `GameState.spellCounterImmunityThisTurn`, read at the ONE counter choke point (`SpellContext.counter()` through `isSpellCounterImmuneThisTurn`, `gre/spellCounterImmunity.ts`) and cleared at CLEANUP (CR 514.2). Every spell the player controls is covered (no spell filter); abilities never are (CR 113.9). Targeting is untouched — a counterspell still targets the spell and fails to counter it. Duration intrinsic, no `duration` field. `next: true` (CR 611.2a, Mistrise Village — \"The next spell you cast this turn can't be countered\") parks the player on `GameState.nextSpellCounterImmunityThisTurn` instead; the player's next cast spends the entry (`consumeNextSpellCounterImmunity` at cast commit) and stamps that one spell `dynamicCantBeCountered`, and an unspent grant lapses at CLEANUP. DISTINCT from the `spell-counter-immunity` static (a permanent's continuous ability, gone with its source) and from `CardDefinition.cantBeCountered` (a spell's own text). Skipped when the player cannot be resolved (CR 608.2b).",
    },
    {
        op: "rangedTopdeck",
        status: "implemented",
        cr: "118.4",
        binding:
            "SpellContext.getDrawnThisTurnIds / getHandIds / getLife / requestChoice / moveHandCardToLibraryTop / loseLife",
        note: 'Sylvan Library\'s single ranged 0..N "cards drawn this turn" hand pick, with a per-NOT-chosen life cost (CR 119.4 pay-or-put-back / can\'t-pay-life-you-don\'t-have clamp, CR 121.1 draw-adjacent, issue #1283). A thin declarative COMPOSITION over existing SpellContext primitives — no new primitive (ADR 0045 "generalize, don\'t add"): `pool` names the candidate set (only `"drawn-this-turn"` today — `getDrawnThisTurnIds` filtered to still being in hand); `max` is the "choose N" cap (Sylvan Library\'s printed "choose two", CR 608.2b-clamped to the pool size); `costPerKept` is the life paid PER pool member NOT put on top — the card\'s printed "pay 4 life or put the card on top of your library" per-card choice is collapsed into ONE ranged pick because the two options are reachable-outcome-identical (keep both = pay 8, topdeck both = pay 0, mix = pay 4). The Op computes the CR 119.4 floor(life / costPerKept) clamp itself before raising a `choose-hand-card` `requestChoice` (a fixed `"ranged-topdeck"` choiceId, mirroring `putBack`\'s `"put-back"`), moves each picked card to the library top via `moveHandCardToLibraryTop` (mirrors `putBack`), and charges `loseLife` for the pool members NOT picked. SUSPENDS like `choice` / `putBack`: the pick is consumed internally (no `bind`), and — because `runOpList` checkpoints THIS Op\'s own pre-order position — an earlier Op in the same script (the "draw two" `draw` Op that precedes it) is skipped on resume (CR 608.3), the exact isolation the card\'s OLD `resolveSteps` split used to need by hand.',
    },
];

// `boundCount` (`{ boundCount: { of, controller?, owner? } }`, issue #3289) IS a new
// value-grammar member, with `setSize`'s non-Op, non-ADR-0045-reopening
// status: HOW MANY iterations of an earlier `forEach` captured a body snapshot
// binding, optionally only those whose last-known controller (CR 608.2h) or owner
// (CR 108.3) is a player. A body binding is iteration-scoped and never leaks past the
// construct, so "for each creature exiled this way, its controller searches"
// had no reader once the sweep was over — and CR 701.23h collapses those
// per-creature searches into one per player. The validator declares a body's
// snapshot bindings after the construct in their own `iterated` family, which
// only this member reads. `choice.count`'s range `max` widened alongside it: a
// computed CEILING, `min: 0` only, raising nothing at or below zero.

/** Demand-driven Op backlog. Every row is a `planned` reservation: an Op real
 *  cards are known to need but which has no interpreter binding yet — today
 *  `/new-op` Branch B's IOU, its note naming the open Grammar Gap (ADR 0137);
 *  first populated by the retired resolve()→effects[] migration census (PRD
 *  #826). This is the machine-visible
 *  IOU list — the demand-driven analogue of the CR-total keyword census in
 *  `MECHANICS_REGISTRY` (Ops are engine primitives with no enumerable CR list,
 *  so the backlog is populated from measured demand, never speculatively).
 *
 *  These rows are deliberately kept OUT of `EFFECT_OP_REGISTRY` so:
 *    - `isRegisteredEffectOp` never accepts a planned Op — a card cannot
 *      reference one, and `validateEffectScript` rejects it (a planned Op is a
 *      reservation, not usable vocabulary);
 *    - the registry↔interpreter↔validator↔scenario coverage guards, which
 *      require a live executor/schema/assertor for every `EFFECT_OP_REGISTRY`
 *      row, are not tripped by an unbuilt stub.
 *
 *  When an Op ships, its row moves here → `EFFECT_OP_REGISTRY` with
 *  `status: "implemented"` and a real `binding`. The `note` records the
 *  SpellContext primitive(s) the Op folds, so the demand link stays legible.
 *
 *  Wave-1 Op sequence (architecture-setting first, then by blocked-closure
 *  frequency, as measured at #826 authoring time). `X` is intentionally absent — it is a fifth
 *  `EffectValue` grammar member (the chosen-cost value, `{ X: true }`, a thin
 *  skin over SpellContext.getX()), not an Op. It SHIPPED as a
 *  value-grammar member (EffectValue = literal | ref | count | X); adding it did
 *  NOT reopen ADR 0045 (only a fifth STRUCTURAL construct would) and it earns no
 *  EFFECT_OP_REGISTRY row (PRD #826). `counters` (CR 122.6) is
 *  likewise a value-grammar member and NOT an Op — the number of counters of a
 *  type on a selected object (`{ counters: { of, type } }`), a thin skin over
 *  SpellContext.getCounterCount. It extends the value grammar to
 *  `literal | ref | count | X | counters`; like `X` it does NOT reopen ADR 0045
 *  (not a structural construct) and earns no EFFECT_OP_REGISTRY row. It unblocks
 *  the "value equal to the number of <type> counters on it" class (Powder Keg's
 *  MV-matched sweep). The `count` value's `times` multiplier and
 *  the `EffectCardFilter.excludeSupertype` field (CR 122 / 205.4a)
 *  are likewise NOT Ops and NOT new grammar members — they are REFINEMENTS of
 *  the existing `count` value (a fixed literal scaling factor and a
 *  supertype-exclusion filter, the "nonbasic land" selector), mirroring the
 *  already-shipped `excludeType` / `acrossAllPlayers` refinements. Neither
 *  reopens ADR 0045 (no structural construct, no arithmetic composition — a
 *  constant baked into one count) and neither earns an EFFECT_OP_REGISTRY row.
 *  They unblock the "damage/value equal to TWICE the number of nonbasic lands"
 *  class (Price of Progress). `negate` (`{ negate:
 *  <value> }`) is likewise NOT an Op and NOT a new grammar member — it is a
 *  unary sign flip scoped to the SIGNED value grammar (`EffectSignedValue`,
 *  today only `pump`'s power/toughness), not a tenth `EffectValue` member, so
 *  it earns neither an EFFECT_OP_REGISTRY row nor a MECHANICS_REGISTRY row
 *  (unlike Domain, it names no CR keyword or ability word). It unblocks
 *  "-X/-X" style pump amounts driven off a non-negative-by-nature value
 *  member (Toxic Deluge's chosen-cost X, CR 118.4 / 119.4 pay-X-life).
 *  `EffectCardFilter.enteredThisTurn` (CR 302.6) is likewise NOT
 *  an Op and NOT a new grammar member — it is a REFINEMENT of the existing
 *  card-filter shape (a plain boolean clause, mirroring `isToken`'s own shape
 *  and battlefield-only scope exactly), read straight off the engine's
 *  `isSummoningSick` control-continuity flag (`markEnteredThisTurn`) with NO
 *  new bookkeeping. It earns no EFFECT_OP_REGISTRY row. Reaches every site a
 *  card filter is read for a battlefield set — the `count` construct and
 *  `forEach { set: "permanents" }` (both route through `toPermanentFilter` →
 *  `ctx.getBattlefieldIds`) — and composes with every other clause,
 *  including `isToken`. Deliberately shipped with no card consumer of its
 *  own; its first consumer is Ocelot Pride.
 *  `TargetRequirement.putIntoGraveyardThisTurn` (issue #7209) is NOT an Op
 *  either: an announced-target filter on the card kind of the target-filter
 *  registry, earning no EFFECT_OP_REGISTRY row.
 *  `EffectCardFilter.controlledSinceTurnStart` (Keldon Twilight)
 *  is its sibling and likewise NOT an Op and NOT a new grammar member — a
 *  plain boolean card-filter clause, battlefield-only, mirroring
 *  `enteredThisTurn`'s shape and scope exactly and earning no
 *  EFFECT_OP_REGISTRY row. It differs from `enteredThisTurn` in what it reads:
 *  the entry stamp AND the new turn-scoped `GameState.controlChangedThisTurn`
 *  ledger (`gre/controlContinuity.ts`), so a creature whose CONTROLLER changed
 *  mid-turn without changing zones is excluded — the one thing zone-based
 *  clauses cannot see. The Effect Script validator admits it only at
 *  battlefield-guaranteed selector sites (`allowControlledSinceTurnStart`,
 *  the `hasAbility`/`isAttacking` opt-IN gate), since a card in a hidden zone
 *  has no controller at all (CR 108.4).
 *  `EffectCountSpec.zone: "hand"` (CR 402) is likewise NOT an Op
 *  and NOT a new grammar member — it is a REFINEMENT of the existing `count`
 *  value, the twin of the already-shipped `library` zone member (#783): a
 *  hidden zone (CR 402.3) whose SIZE is public information, therefore a pure
 *  CARDINALITY read. It earns no EFFECT_OP_REGISTRY row. A later change lifted
 *  ONE of its two restrictions: a `filter` is now legal on `zone: "hand"`
 *  (still refused on `library`), because CR 701.20a's `reveal { player, zone:
 *  "hand" }` makes the whole hand public within the same script and "the
 *  number of cards of that color revealed this way" (Darigaaz, the Igniter)
 *  counts exactly that public set — read through the same `matchesCardFilter`
 *  over `getHandCards` that the `discard { player, filter }` hand sweep
 *  (#2713, Cabal Therapy) already uses. Pairing the count with the reveal is
 *  the card author's obligation: the grammar has no "only after a reveal"
 *  predicate. `countTypes` stays rejected on both hidden zones (Delirium is
 *  an ability word with no CR entry of its own, CR 207.2c, and is a
 *  graveyard reading).
 *  `EffectCountSpec.picks` is the same class again: a REFINEMENT
 *  of the existing `count` value, not an Op and not a new grammar member. It
 *  narrows the counted set to a picks-family binding an earlier Op captured —
 *  "3 life for each land card discarded this way" (Gerrard's Verdict) — and
 *  reuses this spec's own `filter` and `times` rather than carrying its own,
 *  which is why "count of a bound batch matching a filter" needed no
 *  `setSize` widening and no fifteenth value member: `setSize` carries no
 *  multiplier, so that route would also have had to widen
 *  `EffectScaledOperand` to wrap it in a `scaled`. Validator-restricted to
 *  `zone: "graveyard"` with a `controller`, and `countTypes` refused. It earns
 *  no EFFECT_OP_REGISTRY row.
 *  `difference` (`{ difference: { from, minus } }`) IS a new
 *  value-grammar member — the THIRTEENTH — and the only one that performs
 *  arithmetic between two operands. It earns no EFFECT_OP_REGISTRY row (not an
 *  Op) and it does NOT reopen ADR 0045: the frozen set is the four STRUCTURAL
 *  constructs (bind/ref/if/forEach), and this is a value member exactly like
 *  `X` (#852), `counters` (#1015), `domain` (#1066) and `lifeGainedThisTurn`
 *  (#1457) before it. What keeps it from being the thin end of an expression
 *  grammar is its OPERAND type: `EffectDifferenceOperand` is a literal or a
 *  `count` — a TERMINAL, never an `EffectValue` — so nesting is
 *  unrepresentable in the type system and the value grammar stays depth-1.
 *  One operator, two operands, no recursion. It unblocks the "X is A minus B"
 *  class the `count`'s `times` multiplier cannot reach (that scales ONE count
 *  by a constant; here there are two independent counts): Dark Suspicions
 *  (PLS, hand-count minus hand-count) is the shipped consumer, with The Rack
 *  (ATQ) and Storm World (LEG) — both "N minus the number of cards in their
 *  hand" — the literal-minus-count variants the operand union also covers.
 *  A `max` / nested difference is deliberately absent and is a NEW design
 *  decision with its own issue, not an implied widening of this row; addition
 *  became its own member, `plus` (below).
 *  `scaled` (`{ scaled: { value, times } }`) IS a new
 *  value-grammar member — the FOURTEENTH — and the value grammar's ONE
 *  multiplication operator, `difference`'s sibling (subtraction). Same
 *  non-Op, non-ADR-0045-reopening status: a value member, not a structural
 *  construct. Its operand type, `EffectScaledOperand`, is
 *  `EffectDifferenceOperand` PLUS the chosen-cost `X`, a numeric ref and a
 *  bound set's `setSize` — a SEPARATE type, not a
 *  widening of `EffectDifferenceOperand` in place, because `difference` was
 *  deliberately shipped X-free (its own test rejects an `X` operand) and
 *  `scaled` exists specifically to give X a multiplier
 *  (`EffectXValue`'s own doc comment: "nothing composes it" — until now).
 *  Reason to exist: Pest Infestation (C21, #2369) is "create twice X 1/1 Pest
 *  tokens" — `EffectDomainValue.times` is the nearest shipped multiplier
 *  precedent, but it is baked into ONE member (Domain); generalizing that
 *  `{ of/value, times }` shape to any terminal, rather than a card-shaped
 *  `{ twiceX: true }`, is "generalize, don't add". One operator, one
 *  non-literal operand, that operand a TERMINAL — the value grammar stays
 *  depth-1 exactly as `difference` keeps it.
 *  `divide` (`{ divide: { value, by, rounding } }`) IS a new
 *  value-grammar member — the FIFTEENTH — and the value grammar's ONE
 *  division operator, `scaled`'s inverse (`difference` subtracts, `scaled`
 *  multiplies, `divide` divides). Same non-Op, non-ADR-0045-reopening
 *  status as every member since `X`. Its operand type is
 *  `EffectDivideOperand` (a literal, a `count`, the reserved
 *  `$source.chosenXOnCast` ref, CR 400.7d, or a cost-`sacrificed` read,
 *  CR 608.2h) — narrower than
 *  `EffectScaledOperand`, deliberately: no shipped divide card needs a spell's
 *  `{ X: true }` as the dividend, and a sibling type keeps `difference`
 *  X-free. Reason to exist: Tamiyo, Seasoned
 *  Scholar (MH3, #2385) is "draw cards equal to half the number of cards in
 *  your library, rounded up" — a `count` divided by a constant, which no
 *  existing member reaches (`scaled` only MULTIPLIES). `by` is a plain
 *  positive-integer literal divisor (mirrors `scaled.times`); `rounding`
 *  (`"up" | "down"`) is MANDATORY with no default, per CR 107.1a — the
 *  Oracle text always states which way a fractional result rounds, and
 *  requiring the field forces every card author to transcribe that instead
 *  of the grammar silently assuming one. One operator, one non-literal
 *  operand, that operand a TERMINAL — the value grammar stays depth-1
 *  exactly as `difference`/`scaled` keep it.
 *  `playerCounters` (`{ playerCounters: { of, type } }`) IS a new
 *  value-grammar member — the SIXTEENTH — and the PLAYER-scoped sibling of the
 *  object-scoped `counters` (#1015): `of` is an `EffectPlayerRef`, `type` a
 *  member of the CLOSED `PLAYER_COUNTER_KINDS` vocabulary (poison / energy /
 *  experience), each a dedicated `PlayerState` scalar (ADR 0032). Same non-Op,
 *  non-ADR-0045-reopening status as every member since `X`: a depth-1 read of
 *  one number, nothing composes it. Reason to exist: CR 122.1 counters sit on
 *  PLAYERS as well as objects, and no member could read one — Otharri, Suns'
 *  Glory (ONC) is "create a token for each experience counter you have". It is
 *  deliberately kind-parametrized rather than an experience-only reader, so
 *  poison and energy became readable in the same change ("generalize, don't
 *  add"). Its WRITE half IS an Op — `addPlayerCounter`, itself the
 *  generalization of the energy-only `getEnergy` Op.
 *  `sacrificed` (`{ sacrificed: { read, plus? } }`) IS a new
 *  value-grammar member — the SEVENTEENTH — and like every member since `X`
 *  (#852) it is NOT an Op and NOT a structural construct, so it earns no
 *  EFFECT_OP_REGISTRY row and does not reopen ADR 0045. It reads a
 *  characteristic (mana value / power / toughness) of the permanent SACRIFICED TO PAY the
 *  resolving spell or ability's additional cost, as LAST KNOWN INFORMATION off
 *  the stack item's `additionalSacrificeSnapshot` (CR 601.2f / 608.2h).
 *  Reason to exist: the existing `manaValue` member's `of` is an object
 *  selector that resolves a LIVE battlefield permanent, and a cost-sacrificed
 *  permanent is in the graveyard before the ability is ever on the stack —
 *  unreachable by construction, which is why the snapshot accessors
 *  (`SpellContext.getAdditionalSacrificeMv` / `getAdditionalSacrificePower`)
 *  already existed and why three shipped `resolve()` cards (Priest of Yawgmoth,
 *  Freyalise Supplicant, Homarid Spawning Bed) read them imperatively. No `of`
 *  selector for the COST form, for `abilityResolutionCount`'s reason: one
 *  snapshot per stack item, nothing to select. An optional `of: { ref }`
 *  (issue #11071) reads an EFFECT-time `sacrifice` Op's `bind` snapshot
 *  instead — "then you may sacrifice a creature … X is 1 plus the sacrificed
 *  creature's mana value" (Birthing Ritual) — the snapshot a bare
 *  `$sac.manaValue` ref already reads, but with `plus`. `plus` is a fixed non-negative integer literal
 *  folded into this ONE member (Broadside Bombardiers' "2 plus the sacrificed
 *  permanent's mana value"), exactly the shape `EffectDomainValue.times` /
 *  `EffectCountSpec.times` already ship — NOT a general addition operator and
 *  NOT a widening of `difference`'s OPERAND set (see the next paragraph for
 *  the one change that did widen it).
 *  `cardsDrawnThisTurn` (`{ cardsDrawnThisTurn: { of } }`) IS a
 *  new value-grammar member — the EIGHTEENTH — and like every member since
 *  `X` (#852) it is NOT an Op and NOT a structural construct, so it earns no
 *  EFFECT_OP_REGISTRY row and does not reopen ADR 0045. CR 121.1: how many
 *  cards a PLAYER has drawn so far this turn, a thin skin over
 *  SpellContext.getCardsDrawnThisTurn reading back
 *  `PlayerState.drawnThisTurn.length` — the exact twin of `lifeGainedThisTurn`
 *  one zone over, with the same PLAYER `of` selector. Reason to exist: the
 *  retrospective draw question no CARD_DRAWN event can answer, as an AMOUNT
 *  (Proft's Eidetic Memory's "X ... where X is the number of cards you've
 *  drawn this turn minus one"); the "if you've drawn more than one card this
 *  turn" half is a CR 603.4 intervening-if over `TriggerStateView`, not an
 *  effect, so it never reaches the interpreter.
 *  It is also the ONE member that widened `difference`: its "minus one" needs
 *  a tally as the minuend, so `EffectDifferenceTallyOperand` was added as a
 *  SIBLING of `EffectDifferenceOperand` (the `EffectScaledOperand` precedent,
 *  #2366) rather than a widening in place — `divide` keeps its own narrower type,
 *  and `X` stays excluded from both. The grammar is still depth-1: this member
 *  is a leaf read with no nested value slot.
 *  `sacrificedThisTurn` (`{ sacrificedThisTurn: { of, filter? } }`) IS a new
 *  value-grammar member, same non-Op, non-ADR-0045-reopening status: CR
 *  701.21a, the permanents a PLAYER sacrificed this turn by last known type
 *  line, a thin skin over SpellContext.getSacrificedThisTurn. Reason to exist:
 *  "where X is the number of permanents you've sacrificed this turn"
 *  (Obsessive Pursuit), which no `count` can read — the permanents are gone.
 *  `opponentsAttackedThisCombat` (`{ opponentsAttackedThisCombat: { of } }`) IS a new value-grammar member,
 *  with the same non-Op, non-ADR-0045-reopening status: CR 702.121a, how many
 *  opponents a PLAYER attacked with a creature this combat, a thin skin over
 *  SpellContext.getOpponentsAttackedThisCombat. Reason to exist: melee's amount,
 *  which no `count` can read, since it survives the attacker leaving combat.
 *  `speed` (`{ speed: { of } }`) IS a new value-grammar member, with the same
 *  non-Op, non-ADR-0045-reopening status: CR 702.179f, a PLAYER's speed (0 for
 *  a player with none), a thin skin over SpellContext.getSpeed. Reason to
 *  exist: "equal to your speed" / "where X is your speed", a number no `count`
 *  can read because it is the player's, not a set of objects'.
 *  `setSize` (`{ setSize: { of } }`) IS a new value-grammar member
 *  — the cardinality sibling of `sum` (#3243) — with the same non-Op,
 *  non-ADR-0045-reopening status: HOW MANY ids a picks binding holds, the X of
 *  a resolution-time "you may tap X untapped <things>" cost (CR 118.12, Myr
 *  Battlesphere). Uncaptured reads 0. It is also a legal `scaled` operand ("2
 *  damage for each of those cards that are still exiled"). The same slice added two non-value
 *  shapes, neither an Op: the `dealDamage.to` recipient
 *  `{ attackTargetOf }` (CR 506.2 — "the player or planeswalker it's
 *  attacking", untargeted, over `SpellContext.getAttackTarget`) and the
 *  battlefield-only `EffectCardFilter.tapped` status field (CR 110.5), gated in
 *  the validator exactly like `isAttacking`.
 *  `plus` (`{ plus: { value, add } }`) IS a new value-grammar member —
 *  `difference`'s addition counterpart — with the same non-Op,
 *  non-ADR-0045-reopening status. Its operands are `EffectDifferenceOperand`
 *  terminals (a positive-int literal or one `count`), so it stays depth-1:
 *  one operator, two leaves, no nesting. Reason to exist: "damage equal to 2
 *  plus the number of Lesson cards in your graveyard" (Combustion Technique)
 *  is a literal plus a count, which `count.times` (one count scaled) and
 *  `difference` (subtraction) cannot write. NOT `sacrificed.plus`, a literal
 *  folded into one reading member; this adds two independent terminals.
 *  CR 107.1b: both operands are non-negative, so the sum needs no clamp.
 *  `choice.count` as a computed `EffectValue` is NOT an Op and
 *  NOT a new value member: the existing `choice` Op's exact count widened
 *  from a literal to any non-literal `EffectValue`, resolved once as the
 *  choice is raised (a non-positive result raises nothing). It is the
 *  cross-player minimum count Balance's "the rest" needed, written with
 *  members that already existed — `difference` of the chooser's own `count`
 *  and the `smallestAcrossPlayers` one. It earns no
 *  EFFECT_OP_REGISTRY row. */
export const EFFECT_OP_BACKLOG: EffectOpRow[] = [
    // --- Architecture-setting foundations (implemented before the skins) ---
    // delayedTrigger SHIPPED (ADR 0048) and moveZone SHIPPED
    // — both moved to EFFECT_OP_REGISTRY above.
    // --- High-frequency skins (by blocked-closure count) ---
    // pump SHIPPED — addTemporaryPTBuff is now COVERED live via
    // EFFECT_OP_REGISTRY; row moved there with status "implemented".
    // counters SHIPPED — addCounter / removeCounter are now
    // COVERED live via EFFECT_OP_REGISTRY; row moved there with status
    // "implemented".
    // tapUntap SHIPPED — tap / untap are now COVERED live via
    // EFFECT_OP_REGISTRY; row moved there with status "implemented".
    // grantAbility SHIPPED — grantStaticAbility is now COVERED
    // live via EFFECT_OP_REGISTRY; row moved there with status "implemented".
    // Single-keyword removal SHIPPED as `loseAbility` (issue #2125); a
    // PREDICATE removal (`removeStaticAbilities` with a closure — "all
    // landwalk abilities") stays residual.
    // libraryLook SHIPPED — shuffleLibrary is now COVERED live
    // via EFFECT_OP_REGISTRY; row moved there with status "implemented". Only
    // the shuffle primitive was folded (the one pure declarative library
    // primitive); peekLibraryTop / reorderLibraryTop stayed backlogged as
    // scryReorder — which SHIPPED as TWO orthogonal Ops now live
    // in EFFECT_OP_REGISTRY: `scryReorder` (the choice-driven look/reorder skin
    // over SpellContext.orderTop — Ponder, Preordain, Surveil) and `mill` (the
    // deterministic library→graveyard loop — Millstone, Thought Scour).
    // preventDamage SHIPPED — preventNextNDamageToTarget /
    // preventAllCombatDamage / preventAllCombatDamageToAndBy are now COVERED
    // live via EFFECT_OP_REGISTRY; row moved there with status "implemented".
    // regenerate SHIPPED — applyRegenerationShield is now COVERED
    // live via EFFECT_OP_REGISTRY; row moved there with status "implemented".
    // createToken SHIPPED — the plain spec-driven `createToken`
    // primitive is now COVERED live via EFFECT_OP_REGISTRY with status
    // "implemented". Only the JSON-pure spec form was folded.
    // createTokenCopy SHIPPED — the copy form
    // (`createTokenCopyOf`, a runtime source read driving the Clone copy path)
    // is now COVERED live via EFFECT_OP_REGISTRY with status "implemented";
    // row moved there. Dance of Many migrated to `effects[]` as the consumer.
    // gainControl SHIPPED — SpellContext.gainControl is now COVERED
    // live via EFFECT_OP_REGISTRY with status "implemented". The full duration
    // grammar the primitive's ControlChangeCondition supports (indefinite + the
    // three "for as long as" conditions) is folded, and "until end of turn"
    // (issue #14048); the tap rider of Ray of Command / Magus of the Unseen
    // is not, and stays resolve().
    // optionChoice SHIPPED — SpellContext.requestOptionChoice is
    // now COVERED live via EFFECT_OP_REGISTRY with status "implemented". The
    // "choose one" modal form is folded (each mode a nested EffectOp[] run
    // through the same runOpList path an `if` branch uses). A PRINTED
    // "choose two" / "choose one or more" / repeatable mode list is
    // announce-time cardinality — `ModeSelection` (ADR 0094,
    // gre/modeSelection.ts) — not a count on this Op.
    // addMana SHIPPED — SpellContext.addManaTo / addMana are now
    // COVERED live via EFFECT_OP_REGISTRY with status "implemented". Only the
    // fixed-produced-mana forms were folded (a ritual's static per-colour
    // amount). "Add one mana of any colour" (a runtime colour choice) and the
    // spend-restriction rider (addRestrictedMana, "spend only on …") are NOT
    // folded — the former is not a static amount, the latter has no free card
    // demanding it this wave; both stay resolve() until a card needs them.
    // coinFlip SHIPPED — SpellContext.requestCoinFlip is now
    // COVERED live via EFFECT_OP_REGISTRY with status "implemented". Only the
    // suspending reveal flip (`requestCoinFlip`) is folded (win / loss each a
    // nested EffectOp[] run through the same runOpList path an `if` branch uses).
    // NOT folded by coinFlip itself: the TRUE repeat-until-lose / doubling
    // loop cards (Mana Clash, Game of Chaos) stay resolve() — they need an
    // unbounded loop + arithmetic value the frozen grammar does not carry.
    // Goblin Artisans (single win/loss, no loop) briefly shipped a synchronous
    // flip via a since-retired sibling Op and lost its
    // coin-flip animation as a result; it is back on `coinFlip`, which is the
    // default for any card that flips. Mijae Djinn / Ydwen Efreet DO use this same `requestCoinFlip`
    // primitive but stay resolve() for a different reason: they are blocked on
    // combat-manipulation Ops (removeFromCombat / unblock), not on the flip.
    // --- Low-frequency long-tail (surfaced by the classifier, PRD #826 §Out
    //     of Scope — recorded as reservations, filed as issues only on demand
    //     past wave-1). ---
    // `reveal` SHIPPED —
    // SpellContext.markKnownToAll is now COVERED live via EFFECT_OP_REGISTRY
    // with status "implemented". The ALL-PLAYERS reveal is folded in two
    // shapes: the whole-hand reveal (`zone: "hand"` — Thoughtseize / Duress /
    // Inquisition of Kozilek / Grief) and the searched-and-found card reveal
    // (`cards: <picks ref>` — the tutor "reveal it" clause:
    // Spellseeker, Stoneforge Mystic, Brightglass Gearhulk, Expedition Map).
    // A private single-knower "look" (Word of Command) and a library-top
    // reveal (Caustic Bronco-class) are NOT folded — see the registry note.
    // `setColor` SHIPPED — SpellContext.setColorOverride is now
    // COVERED live via EFFECT_OP_REGISTRY with status "implemented". Unblocks
    // Blind Seer / Rainbow Crow / Tidal Visionary / Metathran Transport / Sway
    // of Illusion (INV) via a "choose one of five colors" `optionChoice` +
    // one-mode-per-color `setColor` composition (no new choice-kind Op
    // needed). `setSubtype` (land-type-change twin, `setSubtypesUntil`) SHIPPED
    // alongside it in the same slice — see the EFFECT_OP_REGISTRY row; it was
    // never reserved in this backlog under its own name (Dream Thrush).
    // `nameCard` SHIPPED — SpellContext.requestNameCard is now
    // COVERED live via EFFECT_OP_REGISTRY with status "implemented". Unblocks
    // Desperate Research (INV) paired with the new `digMatchingToHand` Op
    // (also shipped in the same slice, never reserved here under its own
    // name — a filter-driven reveal-and-split composition, not a new
    // SpellContext primitive).
    {
        op: "lockUntap",
        status: "planned",
        cr: "502.3",
        note: 'CONTINUOUS source-linked untap-step restriction ("doesn\'t untap as long as … remains tapped", CR 502.3). Folds SpellContext.lockUntapWhileSourceTapped (~3 blocked closures). Long-tail. The ONE-SHOT "doesn\'t untap during its controller\'s next untap step" half (`skipNextUntap`) has SHIPPED as its own `skipNextUntap` Op (status "implemented", PRD #795) — this row no longer folds it.',
    },
    // `sacrificeObject` (issue #1151) CLOSED — removed from this backlog, not
    // promoted to EFFECT_OP_REGISTRY as a separate Op. Its design sketch
    // ("likely a parametrization of the existing `sacrifice` Op with an
    // object-selector form, resolved through resolveObjectRef like `destroy`")
    // is exactly what shipped: the `sacrifice` row above already documents the
    // single-object `target` form (CR 701.21, issue #731, Kjeldoran Elite
    // Guard / Phantasmal Mount) that this reservation was holding a name for.
    // A distinct `sacrificeObject` Op name was never needed. See the
    // `sacrifice` row's note for the shipped shape.
];

/** True if `name` is a registered, USABLE Effect Script Op (ADR 0045). The
 *  single vocabulary authority consulted by `validateEffectScript`. Only
 *  `implemented` Ops count — a `planned` backlog reservation
 *  (`EFFECT_OP_BACKLOG`) is NOT usable vocabulary, so a card that references
 *  one fails validation. (Backlog rows live in a separate array, so the
 *  `status` guard here is belt-and-suspenders against a future refactor that
 *  merges the two lists.) */
export function isRegisteredEffectOp(name: string): boolean {
    return EFFECT_OP_REGISTRY.some(
        (row) => row.op === name && row.status === "implemented"
    );
}

/** True if `value` (a literal `staticAbilities` string as declared on a
 *  CardDefinition or TokenSpec) resolves to a known mechanic — a CR 701/702
 *  census row (by plain lowercase name, exact `binding`, or
 *  `bindingPattern`) or an engine-internal marker. This is a NAME check, not
 *  an implementation check: a card may legally declare a `planned` keyword
 *  (e.g. "haste") — the registry's job is to reject invented names, not to
 *  gate on implementation status. The single authority the registry-wide
 *  guard test consults; see `__tests__/mechanicsRegistry.test.ts`. */
export function isNamedMechanic(value: string): boolean {
    const lower = value.toLowerCase();
    return (
        MECHANICS_REGISTRY.some(
            (row) =>
                lower === row.name.toLowerCase() ||
                row.binding === value ||
                row.bindingPattern?.test(value)
        ) ||
        ENGINE_INTERNAL_MARKERS.some(
            (m) => m.binding === value || m.bindingPattern?.test(value)
        )
    );
}

/** CR 122.1c / 613.4d (issue #1194) — "Some counters are named for keyword
 *  abilities... An object with such a counter has the keyword ability with
 *  the same name as the counter, in addition to any abilities it has that
 *  are printed on it or that it gains from other effects." A counter
 *  GRANTS its matching keyword only when the counter's TYPE case-
 *  insensitively equals a `kind: "keyword-ability"` row's plain `name`
 *  (Flying, Vigilance, …) AND that row is `status: "implemented"` — a
 *  `flying` counter is inert unless the engine actually enforces flying, and
 *  a counter naming a `planned`/`out-of-scope` keyword grants nothing (same
 *  gate as Guard A, `KEYWORD_ALLOWLIST`, for a card's OWN `staticAbilities`).
 *  Deliberately excludes `bindingPattern` rows (protection, rampage N,
 *  landwalk, "bands with other …") — a bare counter TYPE STRING has no
 *  parameter slot to carry "from red" / "2", so only the plain, unparametrized
 *  keyword-ability rows are eligible. Returns the canonical LOWERCASE keyword
 *  string (`target.staticAbilities`'s casing convention, e.g. "flying") to
 *  push, or `undefined` when `counterType` doesn't name a grantable keyword
 *  (the vast majority of counter types — +1/+1, charge, poison, ...). Consumed
 *  by `SpellContext.addCounter` / `removeCounter` (`gre/state.ts`) to keep
 *  `staticAbilities` in sync with keyword-named counters, mirroring the
 *  mutation-sync discipline every other keyword-grant channel
 *  (`grantStaticAbility`, aura `keyword-grant` static effects) already uses. */
export function getKeywordCounterGrant(
    counterType: string
): string | undefined {
    const lower = counterType.toLowerCase();
    const row = MECHANICS_REGISTRY.find(
        (r) =>
            r.kind === "keyword-ability" &&
            r.status === "implemented" &&
            !r.bindingPattern &&
            lower === r.name.toLowerCase()
    );
    return row ? row.name.toLowerCase() : undefined;
}

// --- Event field registry (ADR 0049, issue #865) -----------------------------
// Lives in `./eventFields.ts` (issue #4127 — kept out of the client bundle);
// re-exported here so this file stays the single name authority.
export {
    EVENT_FIELD_REGISTRY,
    getEventFieldRow,
    isRegisteredEventField,
    type EventFieldFamily,
    type EventFieldRow,
} from "./eventFields";
