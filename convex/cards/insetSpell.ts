// CR 716 / 723 — the INSET SPELL, as a registered TWIN `CardDefinition`
// (ADR 0120).
//
// An adventurer card prints two sets of characteristics, and CR 716.4 is what
// makes that cheap to model: "in every zone except the stack, and while on the
// stack not as an Adventure, an adventurer card has only its NORMAL
// characteristics." No zone ever shows two faces at once, so nothing that
// reads a hand, a graveyard, a library or a battlefield learns anything new —
// this is not layout work, and there is no `faces[]` schema.
//
// What DOES need an object is the half itself: the spell on the stack while it
// is an Adventure (CR 716.3b — "the spell has only its alternative
// characteristics"), and CR 723.3c's exiled copy, "which has only the
// characteristics of that permanent's prepare spell" as its NORMAL ones. Both
// are definitions. So the half is built into a real `CardDefinition` under the
// derived id `${parentId}#${kind}` and registered in the id-resolvable registry
// Map (`registry.ts`) that tokens and transform back faces already live in —
// and NOT in `catalogue.ts`'s enumerable `allCards`, which deck legality, the
// Limited pool and the card index read. Resolvable everywhere; invisible to
// every enumerator (CR 716.2c — one card is one card).
//
// The rejected alternative — a nested half read through at ~20 sites (`if it is
// an Adventure, read def.insetSpell instead`) — is recorded in ADR 0120 §2:
// every one of those conditionals fails OPEN when forgotten, which is the
// recurring bug class `.claude/rules/gre-development.md` § Frontend wiring
// analysis names.
//
// Unlike `registerBackFaceDefinition`, whose `tokenDefinitionId` ENCODES its
// spec into the id, this id is a plain derivation: client and server import
// this same module, so both resolve the twin's name, cost and art from the
// parent's own definition with no codec — which an `EffectOp[]` could not pass
// through anyway.

import type {
    CardDefinition,
    InsetSpellKind,
    InsetSpellResolution,
} from "./types";
import {
    isTwinDefinitionId,
    parentIdOfTwin,
    TWIN_ID_SEPARATOR,
    twinDefinitionId,
} from "./twinId";

/** @deprecated alias of {@link TWIN_ID_SEPARATOR} — kept because this module's
 *  own history named it, and because `insetSpell.test.ts` asserts on the name.
 *  The separator belongs to the twin-id namespace, which split cards share
 *  (`cards/twinId.ts`, ADR 0121). */
export const INSET_SPELL_ID_SEPARATOR = TWIN_ID_SEPARATOR;

/** Per-kind facts the rest of the engine keys on. `Record<InsetSpellKind, …>`
 *  is the guard ADR 0120 §1 asks for: a second kind cannot be added to the
 *  union without answering, here, whether the PARENT offers a cast option for
 *  it — CR 716.3 says yes for an Adventure, CR 723.3 says never for a prepare
 *  spell. A surface that asks "may this be cast?" reads this table rather than
 *  string-matching the kind. */
export const INSET_SPELL_KINDS: Record<
    InsetSpellKind,
    {
        /** CR 716.3 vs CR 723.3 — whether playing the parent card offers the
         *  choice of casting the inset half. */
        castableFromParent: boolean;
        /** What the RULES call the inset frame's half (CR 716.2a "Adventure",
         *  CR 723.2a "prepare spell") — the label a surface prints when it
         *  names that half. Here rather than at the surface for the same reason
         *  `castableFromParent` is: a kind added to the union must answer it,
         *  and a `kind === "adventure"` literal in a component is exactly the
         *  drift this table exists to prevent (PR #3302 review finding 6). */
        insetLabel: string;
        /** What the rules call the CARD carrying that inset frame (CR 716.1
         *  "adventurer card", CR 723.1 "preparation card") — the label a
         *  surface prints when it names the OTHER half, i.e. when the object
         *  being described is the inset spell itself (CR 716.3b). */
        cardLabel: string;
        /** Where the card goes as the inset spell RESOLVES, in place of its
         *  owner's graveyard: CR 716.3d exiles an Adventure with a permission
         *  to play it, CR 721.3d shuffles an Omen into its owner's library. A
         *  kind that can never be cast from the parent (CR 723.3) never
         *  resolves as its inset spell, so it answers `"graveyard"`. A
         *  COUNTERED inset spell never reaches this choice: it goes to the
         *  graveyard by the ordinary path, whatever the kind. */
        resolvesTo: InsetSpellResolution;
    }
> = {
    adventure: {
        castableFromParent: true,
        insetLabel: "Adventure",
        cardLabel: "Adventurer card",
        resolvesTo: "exile-playable",
    },
    omen: {
        castableFromParent: true,
        insetLabel: "Omen",
        cardLabel: "Omen card",
        resolvesTo: "library-shuffled",
    },
    prepare: {
        castableFromParent: false,
        insetLabel: "Prepare spell",
        cardLabel: "Preparation card",
        resolvesTo: "graveyard",
    },
};

/** The registry id of `parentId`'s inset spell of `kind`. Derived, stable, and
 *  the ONLY shape this engine mints — `parentIdOfInsetSpell` is its inverse. */
export function insetSpellDefinitionId(
    parentId: string,
    kind: InsetSpellKind
): string {
    return twinDefinitionId(parentId, kind);
}

/** `true` when `cardId` names a twin rather than a printed card.
 *
 *  Answers for EVERY twin, not only an inset spell's: a split card's half
 *  (CR 709.3b) shares the namespace, and the two consumers of this predicate —
 *  `tryGetPlaceableCardByName` and the scenario builder — must exclude both or
 *  they exclude neither. Re-exported here under its historical name;
 *  `isTwinDefinitionId` (`cards/twinId.ts`) is the one to call from new code. */
export const isInsetSpellDefinitionId = isTwinDefinitionId;

/** CR 716.4 — the id of the card a twin id belongs to, i.e. the identity the
 *  object reverts to the moment it stops being on the stack as an Adventure.
 *  `undefined` for an ordinary card id. */
export const parentIdOfInsetSpell = parentIdOfTwin;

/** The twin `CardDefinition` for `parent`'s inset spell, or `undefined` when
 *  the card has none.
 *
 *  Pure and cheap: `preloadDefinitions` calls it once per catalogue card at
 *  hydration, and nothing calls it on a hot path — every later reader resolves
 *  the twin through `tryGetDefinition` like any other card.
 *
 *  What the twin does NOT inherit is as load-bearing as what it does. CR 716.3b
 *  — "while on the stack as an Adventure, the spell has only its ALTERNATIVE
 *  characteristics" — so the parent's keywords, statics, triggers, activated
 *  abilities, P/T and alternative costs are all absent by construction: the
 *  twin is built from the inset record alone. It carries the parent's `rarity`
 *  and `imagePrintId` because neither is a characteristic (CR 206.1 / 111.1) —
 *  they are the print's, and the print is one card. */
export function insetSpellTwinDefinition(
    parent: CardDefinition
): CardDefinition | undefined {
    const inset = parent.insetSpell;
    if (!inset) return undefined;
    return {
        id: insetSpellDefinitionId(parent.id, inset.kind),
        name: inset.name,
        rarity: parent.rarity,
        types: inset.types.slice(),
        ...(inset.subtypes ? { subtypes: inset.subtypes.slice() } : {}),
        ...(inset.manaCost ? { manaCost: inset.manaCost } : {}),
        oracleText: inset.oracleText,
        ...(inset.effects ? { effects: inset.effects } : {}),
        ...(inset.targetRequirement
            ? { targetRequirement: inset.targetRequirement }
            : {}),
        // CR 716.2c / 111.1 — one card is one card, and one card is one
        // PRINTING: the inset half has no illustration of its own, so its art
        // is the adventurer card's. `?? parent.id` is the load-bearing half —
        // a hand-written card's `id` IS its home printing's Scryfall id and
        // almost none of them declare `imagePrintId`, so copying that field
        // alone left the twin with NO art id at all. It then fell through to
        // the "the id is the print id" path, where the twin's own `#`-bearing
        // id reached the Scryfall URL builder and truncated it at the fragment
        // delimiter into a 404 (issue #3321).
        imagePrintId: parent.imagePrintId ?? parent.id,
    };
}

/** CR 716.3 vs CR 723.3 — the inset kind `def` declares, but ONLY when the
 *  parent may cast it. `undefined` for a card with no inset spell and for one
 *  whose kind can never be cast from the parent (a prepare spell, CR 723.3).
 *
 *  THE castability authority, and the reason {@link INSET_SPELL_KINDS} is a
 *  `Record` rather than prose: every surface that offers or accepts an inset
 *  cast reaches the table through this, so a kind added to the union cannot
 *  reach a cast path without a row saying whether it may. It was possible to
 *  add one and have every cast site keep working off a literal
 *  `kind === "adventure"` check — the drift this module's header claims to
 *  prevent (PR #3302 review finding 6). */
export function castableInsetKind(
    def: CardDefinition | undefined
): InsetSpellKind | undefined {
    const kind = def?.insetSpell?.kind;
    if (kind === undefined) return undefined;
    return INSET_SPELL_KINDS[kind].castableFromParent ? kind : undefined;
}

/** CR 716.2a — "if an effect refers to a card, spell, or permanent that 'has an
 *  Adventure', it refers to an object that has the alternative characteristics
 *  of an Adventure spell, EVEN IF the object currently doesn't use them."
 *
 *  So this is a question about the CARD, answered off the printed declaration,
 *  and it stays true for a Brazen Borrower sitting in a graveyard as a plain
 *  3/1 Faerie.
 *
 *  A question about the KIND, deliberately NOT routed through
 *  {@link castableInsetKind}: 716.2a is about what the object HAS, and stays
 *  true for a half that could never be cast from the parent at all. Castability
 *  is the other predicate's job. */
export function hasAdventure(def: CardDefinition | undefined): boolean {
    return def?.insetSpell?.kind === "adventure";
}

/** @deprecated CR 716.5 — the inset half's contribution to the name-choice
 *  domain. Superseded by `chooseableNamesOf` (`cards/cardNames.ts`), which
 *  answers for CR 709.4a's split card too; kept as an alias because this
 *  module's own history named it. */
export { chooseableNamesOf as chooseableCardNames } from "./cardNames";
