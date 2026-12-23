// CR 712.3 / 712.6a / 712.9 — the MODAL double-faced card, as its FRONT face
// plus a registered back TWIN (ADR 0122).
//
// CR 712.6a is what makes this the cheapest of the four multi-faced layouts,
// not the dearest: "while a double-faced card is outside the game or in a zone
// other than the battlefield or stack, it has only the characteristics of its
// front face." Nothing is combined (unlike CR 709.4's split card) and nothing
// is derived — so the flat `CardDefinition` IS the front face and it is right
// in every zone by construction. Deck legality, the Limited pool,
// `check:index`, the card-index lockfile, tutors, mill/discard and the Bot's
// valuation are untouched, not by a conditional at each reader (the shape that
// fails OPEN when forgotten — `.claude/rules/gre-development.md` § Frontend
// wiring analysis) but because the object those readers hold never has a
// second face to miss.
//
// What DOES need an object is the back face while it is face up on the
// battlefield (CR 712.6e — "while a modal double-faced permanent is on the
// battlefield, it has only the characteristics of the face that's up"). A
// modal back face is a whole card face — Soporific Springs carries an entry
// replacement AND a mana ability — so it is built into a real
// `CardDefinition` under `${parentId}#back` and registered in the
// id-resolvable registry (`registry.ts`), NOT in `catalogue.ts`'s enumerable
// `allCards`. Resolvable everywhere; invisible to every enumerator. That is
// ADR 0120 §2's twin mechanism, reused verbatim.
//
// It is deliberately NOT transform's `registerBackFaceDefinition`
// (`gre/transform.ts`), whose `tokenDefinitionId` ENCODES the face's spec into
// the id it returns: that codec carries a `TokenSpec`'s fields and nothing
// else, so an entry replacement (`entersTappedUnlessPay`, a `MayPayCost`)
// would be silently lost the first time a client rebuilt the face from its id.
// The twin needs no codec at all — client and server import THIS module.

import type {
    CardBackFace,
    CardBackFaceKind,
    CardDefinition,
    CardType,
    ExpandedCardBackFace,
    ExpandedCardDefinition,
} from "./types";
import { PERMANENT_TYPES } from "./types";
import { resolveTokenStaticEffects } from "./tokenStaticEffects";
import { parentIdOfTwin, twinDefinitionId } from "./twinId";

/** The twin-id suffix a modal back face is registered under. One word, in the
 *  shared twin namespace (`cards/twinId.ts`) that an inset spell's
 *  `#adventure` and a split half's `#left` already live in — the vocabulary is
 *  shared because its CONSUMERS are (`tryGetPlaceableCardByName`, the scenario
 *  builder), and neither has any business asking which rule minted an id. */
export const MODAL_BACK_FACE_SUFFIX = "back";

/** Per-kind facts about a {@link CardBackFace}, keyed by the door
 *  the face is reached through (CR 712.1, and CR 713.1 for meld).
 *
 *  A `Record<CardBackFaceKind, …>` rather than a pair of predicates, for
 *  ADR 0120 §1's reason and ADR 0122 §1's restatement of it: a third kind
 *  cannot be added to the union without answering, here, how the face is
 *  REGISTERED — and a `kind === "modal"` literal scattered across the
 *  registration sites is exactly the drift this table exists to prevent. */
export const CARD_BACK_FACE_KINDS: Record<
    CardBackFaceKind,
    {
        /** How the face becomes a resolvable `CardDefinition`.
         *
         *  `"token-codec"` — CR 712.2's transform face, synthesized on demand
         *  by `registerBackFaceDefinition` (`gre/transform.ts`) under a
         *  content-derived `tokenDefinitionId`, so a client decodes it from
         *  the id alone with no registration call. Bounded by what a
         *  `TokenSpec` can carry.
         *
         *  `"twin"` — CR 712.3's modal face, a module-registered twin under
         *  `${parentId}#back` (ADR 0120 §2). Unbounded by the codec, and the
         *  only registration that can carry a face's entry replacement. */
        registration: "token-codec" | "twin";
        /** CR 712.16 — whether the face's name joins the card's name-choice
         *  domain today ("the player may choose the name of either face of a
         *  double-faced card but not both").
         *
         *  The RULE does not distinguish the kinds; this engine does, and the
         *  reason is registration rather than rules. A choosable name must
         *  RESOLVE through `tryGetCardByName` — the server's own name-card
         *  submit gate — or the button offers a name the mutation refuses (PR
         *  #3302 review finding 4). A modal face is a module-registered twin
         *  with a stable `${parentId}#back` id, so it resolves; a NONMODAL
         *  face has no definition at all until some permanent transforms and
         *  `registerBackFaceDefinition` synthesizes one on the fly, so there
         *  is nothing for a name to resolve to at choice time. Turning it on
         *  for the 401 transform cards is the record that retires that id
         *  codec (ADR 0122 § Consequences), not this one — and the flag is
         *  here, false and argued, rather than absent, so that record has to
         *  flip it deliberately. */
        contributesChooseableName: boolean;
    }
> = {
    nonmodal: {
        registration: "token-codec",
        contributesChooseableName: false,
    },
    modal: { registration: "twin", contributesChooseableName: true },
    // CR 713.1 (ADR 0161) — the combined back face registers as a twin
    // under `${parentId}#meld` (`cards/meld.ts`). CR 713.9 lets a player
    // choose its name, so it joins the name-choice DOMAIN
    // (`chooseableDomainNamesOf`, `cards/cardNames.ts`) — and only the
    // domain: CR 713.1b keeps the face from determining a meld card's
    // characteristics, so the OBJECT predicate (`chooseableNamesOf`) never
    // reads this flag (issue #7640).
    meld: { registration: "twin", contributesChooseableName: true },
};

/** CR 712.2 — `true` when `backFace` is reached through the content-derived
 *  TOKEN CODEC (`registerBackFaceDefinition`, `gre/transform.ts`) rather than
 *  a registered twin: the nonmodal transform face, and nothing else. THE
 *  question every "is this id a synthesized back face?" site asks, so a new
 *  twin kind (modal, meld) can never fall into the token bucket by being
 *  "not modal". */
export function isTokenCodecBackFace(backFace: CardBackFace): boolean {
    return (
        CARD_BACK_FACE_KINDS[backFaceKind(backFace)].registration ===
        "token-codec"
    );
}

/** CR 712.1 — the kind of `backFace`, with the documented default: absent
 *  means `"nonmodal"`, which is what every card carrying the field meant
 *  before the modal kind existed. */
export function backFaceKind(backFace: CardBackFace): CardBackFaceKind {
    return backFace.kind ?? "nonmodal";
}

/** CR 712.3 — `true` when `def` is a MODAL double-faced card.
 *
 *  THE predicate every surface asks, rather than each site testing
 *  `def.backFace?.kind === "modal"`: the question has consequences at the land
 *  play (712.9), at the put-onto-battlefield chokepoint (712.11b), at the
 *  name-choice seam (712.16) and in the compiler, and one named predicate is
 *  what keeps those four agreeing. */
export function isModalDoubleFaced(def: CardDefinition | undefined): boolean {
    return (
        def?.backFace !== undefined && backFaceKind(def.backFace) === "modal"
    );
}

/** The registry id of `parentId`'s modal back face. Derived, stable, and the
 *  ONLY shape this engine mints — `parentIdOfTwin` (`cards/twinId.ts`) is its
 *  inverse. */
export function modalBackFaceDefinitionId(parentId: string): string {
    return twinDefinitionId(parentId, MODAL_BACK_FACE_SUFFIX);
}

/** The inverse of {@link modalBackFaceDefinitionId}: the FRONT face's id when
 *  `cardId` is a modal back face's twin id, `undefined` for any other id — an
 *  ordinary card, an inset spell's `#adventure` or a split half's `#left`.
 *
 *  Keyed on the suffix alone, like `splitSideOfDefinitionId`: the twin
 *  namespace is shared, the vocabulary is not, and only this module mints
 *  `#back`. It is what lets a name → card resolver tell the one twin that IS
 *  placeable (CR 712.6e — a modal permanent can be on the battlefield with its
 *  back face up) from the ones that are not (CR 716.4 / 709.4). */
export function modalBackFaceParentId(cardId: string): string | undefined {
    const parent = parentIdOfTwin(cardId);
    return parent !== undefined && cardId === modalBackFaceDefinitionId(parent)
        ? parent
        : undefined;
}

/** CR 712.6e — the twin `CardDefinition` for `parent`'s modal back face, or
 *  `undefined` when the card has no modal back face.
 *
 *  Pure and cheap: `preloadDefinitions` calls it once per catalogue card at
 *  hydration, and nothing calls it on a hot path — every later reader resolves
 *  the twin through `tryGetDefinition` like any other card.
 *
 *  What the twin does NOT inherit is as load-bearing as what it does. "While a
 *  modal double-faced permanent is on the battlefield, it has only the
 *  characteristics of the face that's up", so the parent's cost, types,
 *  keywords, statics, triggers, P/T and effects are all absent by
 *  construction: the twin is built from the back-face record alone. Its mana
 *  cost is the BACK face's own printed one (CR 712.6e leaves the front's cost
 *  behind with the front's other characteristics): absent on a land back,
 *  the cost CR 712.8b's cast pays on a spell back.
 *
 *  It carries the parent's `rarity` because rarity is a property of the
 *  PRINTING (CR 206.1), and one modal double-faced card is one printing. Art
 *  is that same printing's BACK face: a real double-faced Scryfall print
 *  serves both faces under one id, each on its own `front/`/`back/` CDN path,
 *  which is what `imagePrintFace: "back"` selects (issue #1595). The
 *  `?? parent.id` fallback is load-bearing for the same reason it is on the
 *  inset and split twins: a hand-written card's `id` IS its home printing's
 *  Scryfall id and almost none declare `imagePrintId`, so without it the
 *  twin's own `#`-bearing id would reach the Scryfall URL builder and truncate
 *  at the fragment delimiter into a 404 (issue #3321). */
export function modalBackTwinDefinition(
    parent: CardDefinition
): CardDefinition | undefined {
    const back = parent.backFace;
    if (!back || backFaceKind(back) !== "modal") return undefined;
    return backFaceTwinDefinition(
        parent,
        back,
        modalBackFaceDefinitionId(parent.id)
    );
}

/** The registered twin definition of `back`, `parent`'s back face, under
 *  `id` — the face's printed characteristics as a flat `CardDefinition`
 *  (CR 712.6e for a modal face, CR 713.5c for a meld pair's combined back
 *  face), shared by every `registration: "twin"` kind so the two can never
 *  disagree about which fields a face carries. */
export function backFaceTwinDefinition(
    parent: CardDefinition,
    back: CardBackFace,
    id: string
): CardDefinition {
    const backStaticEffects = resolveTokenStaticEffects(back.staticEffectKeys);
    return {
        id,
        name: back.name,
        rarity: parent.rarity,
        types: back.types.slice(),
        ...(back.manaCost ? { manaCost: back.manaCost } : {}),
        ...(back.subtypes ? { subtypes: back.subtypes.slice() } : {}),
        ...(back.supertypes ? { supertypes: back.supertypes.slice() } : {}),
        ...(back.power !== undefined ? { power: back.power } : {}),
        ...(back.toughness !== undefined ? { toughness: back.toughness } : {}),
        ...(back.loyalty !== undefined ? { loyalty: back.loyalty } : {}),
        ...(back.colors ? { colors: back.colors.slice() } : {}),
        ...(back.staticAbilities
            ? { staticAbilities: back.staticAbilities.slice() }
            : {}),
        // CR 611 — the face's continuous effects, rebuilt through the SAME
        // shared factory table `registerBackFaceDefinition` resolves them with
        // (`cards/tokenStaticEffects.ts`). Carried rather than dropped because
        // the drop would be silent: a modal back face declaring a
        // `staticEffectKeys` entry would register a twin without it and the
        // face would simply not have the ability, which is the failure mode
        // this whole module exists to avoid (PR #3412 review).
        ...(backStaticEffects.length > 0
            ? { staticEffects: backStaticEffects }
            : {}),
        ...(back.activatedAbilities
            ? { activatedAbilities: back.activatedAbilities }
            : {}),
        // An EXPANDED parent's face holds its triggers already rebuilt; a raw
        // one's holds the descriptors below. The twin carries whichever it has.
        ...((back as ExpandedCardBackFace).triggeredAbilities
            ? {
                  triggeredAbilities: (back as ExpandedCardBackFace)
                      .triggeredAbilities,
              }
            : {}),
        // ADR 0182 §2 — the face's Trigger Descriptors ride the twin as data;
        // `expandDefinition` rebuilds them like any card's, so a face authored
        // as descriptors is not a twin with no triggers.
        ...(back.triggerDescriptors
            ? { triggerDescriptors: back.triggerDescriptors.slice() }
            : {}),
        ...(back.entersTappedUnlessPay
            ? { entersTappedUnlessPay: back.entersTappedUnlessPay }
            : {}),
        // CR 614.1d (issue #9467) — "This land enters tapped." on the face.
        ...(back.entersTapped ? { entersTapped: true } : {}),
        // CR 712.8b — what a cast back face does and aims at (issue #7200).
        ...(back.effects ? { effects: back.effects } : {}),
        ...(back.targetRequirement
            ? { targetRequirement: back.targetRequirement }
            : {}),
        ...(back.oracleText ? { oracleText: back.oracleText } : {}),
        imagePrintId: back.imagePrintId ?? parent.imagePrintId ?? parent.id,
        imagePrintFace: "back",
    };
}

/** CR 712.16 — the modal back face's contribution to the name-choice domain
 *  ("the player may choose the name of either face of a double-faced card but
 *  not both"), or `undefined` for a card with no such face.
 *
 *  The card's OWN name is its front face's (CR 712.6a), which is `def.name`
 *  and needs nothing here — this adds the second entry, and the caller
 *  (`chooseableNamesOf`, `cards/cardNames.ts`) is the single seam every
 *  name-choice consumer reads. */
export function chooseableModalBackName(
    def: CardDefinition
): string | undefined {
    const back = def.backFace;
    if (!back) return undefined;
    return CARD_BACK_FACE_KINDS[backFaceKind(back)].contributesChooseableName &&
        isModalDoubleFaced(def)
        ? back.name
        : undefined;
}

/** CR 713.9 — a meld pair's COMBINED back face name ("the player may choose
 *  the name of the combined back face of a meld pair"), or `undefined` for a
 *  card with no `"meld"` face.
 *
 *  A name-choice DOMAIN entry only. CR 713.1b — the back face "fails to
 *  determine its characteristics" outside a melded permanent — means the meld
 *  CARD does not have this name, so the object predicate
 *  (`chooseableNamesOf`) must not read it; only the melded permanent, which
 *  presents the `#meld` twin, is called by it. */
export function chooseableMeldBackName(
    def: CardDefinition
): string | undefined {
    const back = def.backFace;
    if (!back || backFaceKind(back) !== "meld") return undefined;
    return CARD_BACK_FACE_KINDS.meld.contributesChooseableName
        ? back.name
        : undefined;
}

/** CR 713.1b — the combined back face of `front`'s meld pair, read as a
 *  stand-in definition for the characteristics a NAME restriction or filter
 *  looks at (types, supertypes, subtypes), or `undefined` for a card with no
 *  `"meld"` face. Not a registered twin and carries no cost: a filter keyed on
 *  mana value reads none. */
export function meldBackFaceStandIn(
    front: ExpandedCardDefinition
): ExpandedCardDefinition | undefined {
    const back = front.backFace;
    if (!back || backFaceKind(back) !== "meld") return undefined;
    const rest: Partial<ExpandedCardDefinition> = { ...front };
    delete rest.manaCost;
    delete rest.backFace;
    return {
        ...(rest as ExpandedCardDefinition),
        name: back.name,
        types: back.types,
        ...(back.subtypes
            ? { subtypes: back.subtypes }
            : { subtypes: undefined }),
        ...(back.supertypes
            ? { supertypes: back.supertypes }
            : { supertypes: undefined }),
    };
}

/** CR 712.9 — the faces of a modal double-faced card, in the order a face
 *  picker should show them: front first, as printed. */
export const PLAY_LAND_FACES = ["front", "back"] as const;

/** Which FACE of a card a `play-land` action puts onto the battlefield
 *  (CR 712.9 — "chooses one of its faces that's a land before putting it onto
 *  the battlefield. It enters the battlefield with that face up").
 *
 *  Absent on a Move / mutation argument means `"front"`, which is what every
 *  land play meant before modal cards existed — an ordinary Forest is played
 *  as its only face and carries no marker. */
export type PlayLandFace = (typeof PLAY_LAND_FACES)[number];

/** CR 712.11b — `true` when `def`'s FRONT face is a permanent card.
 *
 *  "If a player is instructed to put a double-faced card onto the battlefield
 *  with an instant or sorcery face up, that card stays in its current zone."
 *  It would enter front face up (CR 712.11), so the front face answers. Read
 *  at the shared put-onto-battlefield chokepoint
 *  (`stageReanimatedOnBattlefield`, `gre/state.ts`); Sink into Stupor's front
 *  face is an instant, so the clause has a live subject on day one.
 *
 *  Asked of the DEFINITION, never of the instance's `types`: 712.6a means a
 *  modal card outside the battlefield and the stack has only its front face's
 *  characteristics, so the instance in a graveyard or a library already
 *  reports them — but a continuous effect that added a type to the card there
 *  (Song of the Dryads on a card is not a thing; a type-adding effect on a
 *  nonpermanent card in a graveyard is) must not turn "its front face isn't a
 *  permanent card" into "it is now". The rule speaks about the printed face. */
export function modalFrontFaceIsPermanentCard(def: CardDefinition): boolean {
    return isPermanentTypeLine(def.types);
}

/** CR 701.27e / 712.11b — does this type line belong to a PERMANENT card?
 *
 *  THE predicate both clauses read, and they are the same question asked of
 *  two faces: 712.11b about the FRONT face at the put-onto-battlefield
 *  chokepoint, 701.27e about whichever face a transform would turn up. Two
 *  copies of a `PERMANENT_TYPES.some(...)` would let one direction be enforced
 *  and the other forgotten, which is exactly what nearly shipped (PR #3412
 *  review). */
export function isPermanentTypeLine(types: readonly CardType[]): boolean {
    return types.some((t: CardType) =>
        (PERMANENT_TYPES as readonly CardType[]).includes(t)
    );
}
