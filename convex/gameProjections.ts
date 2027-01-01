import {
    offBoardSourceCandidates,
    type OffBoardSourceCandidate,
} from "./gre/damageSourceChoice";
import { redactHiddenPicks } from "./gre/hiddenPicks";
import { effectScriptOfStackItem } from "./gre/stackItemScript";
import { eventSubjectOf, type EventSubject } from "./gre/eventObjectSubject";
import { redactSecretNumbers } from "./gre/numberBinding";
import type {
    CardInstanceState,
    CastFromZone,
    GameState,
    GrantedAbilityInstance,
    PhasedOutBundle,
    PlayerState,
    StackItem,
} from "./gre/state";
import { getPendingChoiceMax, getPlayer } from "./gre/state";
import type { CardAction } from "./gre/types";
import type { ChoiceAnnouncement, Duration, PendingChoice } from "./gre/state";
import type { WireCharacteristics } from "./gre/wireCharacteristics";
import {
    applyWireCharacteristics,
    deriveWireCharacteristics,
} from "./gre/wireCharacteristics";
import type { ActivatedAbility, ManaCost, TextChange } from "./cards/types";
import {
    canCastFromGraveyardByPermission,
    graveyardPermissionRefusals,
    graveyardPermissionCastLegal,
    selectGraveyardPlayPermission,
    canPlayLandsFromGraveyard,
    libraryTopAnnouncementChoices,
    libraryTopCastGrant,
    libraryTopReplacementChoices,
    isCastableLibraryTopSpell,
    isPlayableLibraryTopLand,
    getLegalActions,
    phyrexianLifePipOptions,
    flashSurchargeRequired,
    castPermissionRequiredFor,
} from "./gre/rules";
import { PLACEHOLDER_CARD_ID, liveStaticDefinition } from "./gre/constants";
import { canSummonCompanion } from "./gre/companion";
import { projectFeedbackEvents } from "./gre/feedbackEvents";
import { outsideGamePlaysRemaining, outsideGamePool } from "./gre/outsideGame";
import { mayPayManaAutoTappable } from "./gre/mayPayAutoTap";
import { canTurnFaceUp } from "./gre/morph";
import { unlockableHalvesOf } from "./gre/unlock";
import type { SplitHalfSide } from "./cards/splitCard";
import { canPlot } from "./gre/plot";
import { canForetell } from "./gre/foretell";
import { canSuspend, isSuspendedCard } from "./gre/suspend";
import { isRequiredAttacker } from "./gre/combat";
import {
    activationManaProbe,
    unaffordableAbilityIds,
} from "./gre/activationManaAffordability";
import { getEffectiveActivatedAbilities } from "./gre/activatedAbilities";
import { isFaceDownExile } from "./gre/faceDown";
import {
    exileCastPermitted,
    exileCastRidesGrant,
    exileCastRouteChoice,
    graveyardCastMechanism,
    graveyardMechanismKeepsManaCost,
    graveyardPermissionCastChoice,
    ownScopedGraveyardCastId,
    requiredGraveyardAlternativeCostId,
    type ExileCastRouteChoice,
} from "./gre/castCost";
import { linkedExilePlayHolder } from "./gre/linkedExilePlay";
import {
    computeLibraryTopLookedAtPlayers,
    computeLibraryTopRevealedPlayers,
} from "./gre/libraryReveal";
import { knownLibraryIndices } from "./gre/libraryKnownRuns";
import { flashbackExileEligibleCount, hasFlashback } from "./gre/flashback";
import { hasEscape } from "./gre/escape";
import { hasHarmonize } from "./gre/harmonize";
import { liveMayhem, mayhemLandPlayPermitted } from "./gre/mayhem";
import { canPayRetraceDiscard, hasRetrace } from "./gre/retrace";
import { hasJumpStart } from "./gre/jumpStart";
import {
    FACE_DOWN_CARD_ID,
    getInstanceManaCost,
    tryGetDefinition,
} from "./cards";
import { offersPrintedCast } from "./gre/splitCast";
import { escapeReservedFieldNames } from "./gre/reservedFieldNames";

/** CardInstanceState with the static card def stripped to { id } only. */
export type SlimCardInstance = Omit<CardInstanceState, "card"> & {
    card: { id: string };
};

/** Hand card in projected state: slim + legalActions attached. ADR 0026 — own
 *  hand cards carry a derived `seenByOpponent` flag (≥1 non-owner in `knownTo`)
 *  driving the Arena-style eye icon. Raw `knownTo` is stripped before this. */
export type SlimHandCard = SlimCardInstance & {
    legalActions: CardAction[];
    seenByOpponent?: boolean;
    /** CR 602.2b / 601.2g (issue #10370) — this card's hand-activated
     *  abilities whose mana cost the viewer cannot fund right now
     *  (`activationManaProbe`). Absent when there are none. */
    unaffordableAbilityIds?: string[];
    /** CR 107.4f — the affordable mana-vs-life split choices for a castable
     *  Phyrexian-mana card in the viewer's OWN hand, as the distinct `lifePips`
     *  values the caster could pay (0 = all pips with mana … totalPips = all with
     *  2 life). Present ONLY when there are TWO OR MORE affordable options — i.e.
     *  a REAL choice (both mana and life are payable for at least one pip). The
     *  client shows the split picker exactly when this is present, sending the
     *  chosen value as `announceCast`'s `phyrexianLifePips`; a degenerate
     *  zero-branch cost carries no field and the engine auto-resolves it. */
    phyrexianOptions?: number[];
    /** CR 601.3c — true when casting THIS card from the viewer's OWN hand right
     *  now would owe its conditional-flash surcharge ("You may cast this spell
     *  as though it had flash if you pay {2} more to cast it" — the Invasion
     *  cycle, issue #2146). Server-authoritative, from the same
     *  `flashSurchargeRequired` predicate `announceCast` charges on: the client
     *  never re-derives cast timing (it has no `castTimingFlashGrants`, no
     *  stack/priority reasoning), so without this field a card whose ONLY cost
     *  decision is this rider — no X, no kicker, no buyback — would skip the
     *  cast-cost dialog entirely and be surcharged with no warning. Absent
     *  (never `false`) when nothing is owed, so the dialog is not opened to
     *  offer a pointless {2} at sorcery speed. */
    flashSurchargeRequired?: true;
    /** CR 601.3c / 118.9b (issue #3280) — true when casting THIS card from the
     *  viewer's OWN hand right now is licensed ONLY by a board permission that
     *  waives its mana cost (Aluren, off the caster's sorcery window), so the
     *  printed-cost cast is NOT one of the options: the permission's
     *  alternative cost is mandatory. Server-authoritative, from the same
     *  `castPermissionRequiredFor` predicate `announceCast` rejects on and the
     *  Bot's enumerator suppresses the printed-cost move on — the client never
     *  re-derives cast timing (ADR 0074). Without it the cast-option picker
     *  rendered an unconditional "Pay mana cost" row whose click was a
     *  guaranteed mutation rejection. Absent (never `false`) when the printed
     *  cast IS available, exactly like `flashSurchargeRequired`.
     *
     *  CR 709.3 (ADR 0121) — also true for a SPLIT card, whose two halves are
     *  the whole cast menu. One flag for both, because the picker's question
     *  is the same one and a second field is a second thing to forget. */
    printedCostCastUnavailable?: true;
    /** CR 116.2k / 702.170a (issue #3219) — true when the viewer may take the
     *  PLOT special action on this own-hand card right now (`canPlot`,
     *  `gre/plot.ts` — the predicate the `plotCard` mutation and the Bot's
     *  enumerator read). Absent (never `false`) otherwise. */
    canPlot?: true;
    /** CR 116.2h / 702.143a (issue #2096) — true when the viewer may take the
     *  FORETELL special action on this own-hand card right now
     *  (`canForetell`, `gre/foretell.ts` — the predicate the `foretellCard`
     *  mutation and the Bot's enumerator read). Absent (never `false`)
     *  otherwise. */
    canForetell?: true;
    /** CR 116.2f / 702.62a (issue #10495) — true when the viewer may take the
     *  SUSPEND special action on this own-hand card right now (`canSuspend`,
     *  `gre/suspend.ts` — the predicate the `suspendCard` mutation and the
     *  Bot's enumerator read). Absent (never `false`) otherwise. */
    canSuspend?: true;
};

/** Exile card in projected state: slim, plus `legalActions` when the viewer may
 *  cast it from exile (CR 601.3 — Ice Cauldron's noted card). The field is
 *  present only on the viewer's own `castableFromExileBy` cards and drives the
 *  Cast affordance's enabled state, exactly as `SlimHandCard.legalActions` gates
 *  a hand card — so an unaffordable exile cast (e.g. noted mana of the wrong
 *  colour) disables the button instead of throwing at the cast mutation. */
export type SlimExileCard = SlimCardInstance & {
    legalActions?: CardAction[];
    /** CR 601.3c — mirrors `SlimHandCard.flashSurchargeRequired`: this cast
     *  owes the card's conditional-flash surcharge right now. */
    flashSurchargeRequired?: true;
    /** CR 601.2b — the VIEWER's permission route for this cast, where it asks
     *  anything of the picker: a price other than the printed cost, or a second
     *  route to choose (`exileCastRouteChoice`). */
    exileCastRouteChoice?: ExileCastRouteChoice;
    /** CR 607.2b — the player who may play this card because it was exiled with
     *  a permanent they control that says so ("you may play cards exiled with
     *  this", `linkedExilePlayHolder`), whether or not the permission is open
     *  right now. Public to every viewer, like the link itself; the client's
     *  Play/Cast affordance appears for that player. */
    linkedExilePlayBy?: string;
    /** CR 118.9 / 107.3b — the viewer's default route for this cast pays life
     *  rather than its mana cost (a linked-exile permission), so no other
     *  alternative cost and no X may be announced. Mirrors
     *  `SlimLibraryCard.castManaCostReplaced`; read only under `legalActions`. */
    castManaCostReplaced?: true;
    /** Instance id of the battlefield permanent this exiled card is associated
     *  with — the permanent that exiled / holds it. Unifies every exile-linkage
     *  mechanism (Banishing Light / Tawnos's Coffin exile-and-return bundles,
     *  Ice Cauldron's noted card, future Dauthi-Voidwalker-style exilers) so the
     *  client can pin the exiled card to that permanent (Arena treatment). Set
     *  for all viewers; present only when the host permanent is on a
     *  battlefield. See {@link buildExileAssociation}. */
    exiledByPermanentId?: string;
    /** CR 702.62b (issue #10495) — true when this exiled card is SUSPENDED:
     *  it has suspend and a time counter on it (`isSuspendedCard`,
     *  `gre/suspend.ts`). Public to every viewer — the card was exiled face up
     *  by a special action both players saw; its `counters.time` is the clock.
     *  Absent (never `false`) otherwise. */
    suspended?: true;
    /** CR 709.3 (issue #3344) — true when this card has NO printed cast, so
     *  the cast-option picker must not offer a "Pay mana cost" row: a SPLIT
     *  card, whose two halves are the whole menu ("a player chooses which half
     *  of a split card they are casting BEFORE putting it onto the stack").
     *  Stamped by `withCastCostHints` alongside the cast affordance
     *  itself, and read by the client exactly as the hand card's identically
     *  named field is. Mirrors `SlimHandCard.printedCostCastUnavailable`, whose
     *  own doc covers the OTHER reason it can be set (CR 118.9b — a covering
     *  board permission's mandatory free cast, which is hand-only by
     *  construction). */
    printedCostCastUnavailable?: true;
};

/** What {@link SlimGraveyardCard.castPermissionChoice} tells the client. */
export type GraveyardPermissionChoiceView = {
    forage?: true;
    additionalLife?: number;
    ownCastUnavailable?: true;
};

/** Graveyard card in projected state: slim, plus `legalActions` when the viewer
 *  may cast it from the graveyard via Flashback (CR 702.34), escape (CR
 *  702.138), a graveyard play permission licensing `cast` (CR 601.3, ADR 0093 —
 *  Yawgmoth's Will, Lurrus of the Dream-Den), a SPECIFIC-CARD graveyard-cast
 *  grant (CR 601.3 / 118.9, Malcolm, Alluring Scoundrel, issue #1344), or
 *  play it as a LAND under a graveyard play permission licensing `play-land`
 *  (CR 305.1-analog — Crucible of Worlds, Icetill Explorer, Yawgmoth's Will).
 *  Present only on the
 *  viewer's own graveyard cards; drives the Flashback / Escape / Cast / Play
 *  affordance's enabled state, exactly like {@link SlimExileCard.legalActions}
 *  for an exile cast. */
export type SlimGraveyardCard = SlimCardInstance & {
    legalActions?: CardAction[];
    /** CR 601.3c — mirrors `SlimHandCard.flashSurchargeRequired`: this cast
     *  owes the card's conditional-flash surcharge right now. */
    flashSurchargeRequired?: true;
    /** CR 702.34 / 702.138 / 702.81 / 305.1-analog / 118.9 — which
     *  graveyard-cast mechanism surfaced this card's affordance, so the UI
     *  labels the button "Flashback" / "Escape" / "Retrace" / "Cast". Present
     *  only alongside `legalActions` for a CAST affordance — a land tagged under
     *  a play-from-graveyard permission carries `legalActions` with NO
     *  `castKind` (it's a "play", not a keyword cast).
     *
     *  Widening this union is a FAIL-OPEN change on the client: the label
     *  dispatch in `graveyard-flashback-button.tsx` is an `if`/`===` chain with
     *  a "Flashback" default, so an unhandled new member renders the wrong
     *  label with no type error. Every new member must be handled there in the
     *  same change (and mirrored in `src/types/game.ts`'s re-export). */
    castKind?:
        | "flashback"
        | "escape"
        | "graveyard-permission"
        | "graveyard-grant"
        | "graveyard-intrinsic"
        | "retrace"
        | "jump-start"
        | "mayhem"
        | "harmonize";
    /** CR 118.9a (issue #12195) — set when this graveyard cast IS an alternative
     *  cost (flashback, escape, harmonize, a free-cast waiver), so the card's
     *  OWN alternative costs may not ride beside it and the client's cast
     *  picker must not offer them. Absent for a mechanism that pays the mana
     *  cost (retrace, jump-start, a permission), where they stay open. */
    ownAlternativeCostsClosed?: true;
    /** CR 601.3e — the cast options (by `alternativeCostId`) the graveyard play
     *  permission does not allow: an Adventure or a bestowed cast under a
     *  creature-spell permission. The picker drops them. */
    castOptionsRefused?: string[];
    /** CR 118.9b — the cast options (by `alternativeCostId`) the card's OWN
     *  scoped permission licenses rather than the graveyard play permission
     *  (Detective's Phoenix's bestow cast under a creature-spell permission):
     *  they owe none of that permission's costs. */
    castOptionsOwnPermission?: string[];
    /** CR 601.2b / 701.61a — this permission cast owes a forage: the client
     *  asks which half before announcing it. */
    castCostsForage?: true;
    /** CR 601.2b / 119.4 — life this permission cast owes beside the card's
     *  own costs. */
    castAdditionalLife?: number;
    /** CR 601.3 / 601.2b — a graveyard play permission that charges a cost
     *  also allows this cast, beside the card's own retrace or "you may cast
     *  this card from your graveyard": the caster chooses which applies
     *  (`announceCast`'s `viaGraveyardPermission`). Names what the permission
     *  charges, and `ownCastUnavailable` when only its cast is open now. */
    castPermissionChoice?: GraveyardPermissionChoiceView;
    /** CR 702.34a / 118.5 / 107.3 — the maximum {X} the caster may announce on
     *  THIS flashback cast, bounded by its `flashbackExileFromGraveyard`
     *  additional cost ("Exile X blue cards from your graveyard", Flash of
     *  Insight): the count of eligible cards in the viewer's own graveyard,
     *  excluding the flashback card itself (CR 601.2a). Present ONLY on a
     *  `castKind: "flashback"` card that carries this cost, so the client X
     *  stepper caps at a payable value instead of letting the caster announce
     *  an X the exile cost can't cover (which the server rejects at commit).
     *  Absent for a flashback with no graveyard-exile cost (X uncapped). */
    flashbackExileMaxX?: number;
    /** CR 709.3 (issue #3344) — true when this card has NO printed cast, so
     *  the cast-option picker must not offer a "Pay mana cost" row: a SPLIT
     *  card, whose two halves are the whole menu ("a player chooses which half
     *  of a split card they are casting BEFORE putting it onto the stack").
     *  Stamped by `withCastCostHints` alongside the cast affordance
     *  itself, and read by the client exactly as the hand card's identically
     *  named field is. Mirrors `SlimHandCard.printedCostCastUnavailable`, whose
     *  own doc covers the OTHER reason it can be set (CR 118.9b — a covering
     *  board permission's mandatory free cast, which is hand-only by
     *  construction). */
    printedCostCastUnavailable?: true;
};

/** Companion slot (CR 702.139, ADR 0064) projected to the wire: `instance`
 *  slimmed like every other card, `used` carried verbatim, revealed to BOTH
 *  players (CR 702.139c — the wire-format equivalent of "carried unchanged
 *  through the projection, never hidden like a hand/library card"). */
export type SlimCompanionSlot = {
    instance: SlimCardInstance;
    used: boolean;
    /** CR 116.2 / 702.139a — true iff the `summon-companion` special action
     *  is legal for the VIEWER right now (`canSummonCompanion`, gre/
     *  companion.ts). Present ONLY on the viewer's own player — mirrors
     *  every other viewer-scoped affordance field (`SlimHandCard.
     *  legalActions`, etc.); the opponent's companion is visible but never
     *  carries an affordance for someone else's special action. */
    canSummon?: boolean;
};

/** A viewer-known library card, optionally carrying the play affordance.
 *  `legalActions` is attached ONLY to the viewer's OWN library top (index 0)
 *  while they hold a play-lands-from-top-of-library permission (Courser of
 *  Kruphix, CR 305.1-analog). Mirrors `SlimGraveyardCard`'s land branch: the
 *  board never sees the GRE, so a playable card must arrive already tagged for
 *  the UI to offer — and gate — the Play button. No `castKind`: this is a
 *  "play", not a keyword cast. Never attached to an opponent's library, whose
 *  top card can legitimately be known (the CR 401.5 reveal is symmetric) but is
 *  never playable by the viewer. */
export type SlimLibraryCard = SlimCardInstance & {
    legalActions?: CardAction[];
    /** CR 601.3c — mirrors `SlimHandCard.flashSurchargeRequired`: this cast
     *  owes the card's conditional-flash surcharge right now. */
    flashSurchargeRequired?: true;
    /** CR 118.9-analog / 107.3b / 601.2b (issue #2398) — true when the
     *  cast-from-top permission covering THIS card replaces its mana cost
     *  wholesale (Bolas's Citadel: "pay life equal to its mana value rather
     *  than pay its mana cost"), rather than letting it be cast for the printed
     *  cost (Vizier of the Menagerie's shape).
     *
     *  The client has no view of the permission at all — it sees only this
     *  projected card — and two announcement choices are ILLEGAL on such a
     *  cast, so both must be suppressed where they are OFFERED and not only
     *  rejected at the mutation: an `{X}` value (CR 107.3b — "the only legal
     *  choice for X is 0") and an alternative cost (CR 601.2b — "a player can't
     *  apply two alternative methods of casting … to a single spell"; the
     *  Adventure is none, `ridesManaCostReplacement`, issue #7570). Derived
     *  from the GRANT's `manaCostReplacement` being present at all, so a future
     *  replacement shape inherits both suppressions without a second field. */
    castManaCostReplaced?: true;
    /** CR 601.2b / 118.9 / 601.3 (issue #7525) — true when this cast may ALSO
     *  be made under a covering permission that KEEPS the mana cost, beside
     *  the one that replaces it (Mystic Forge beside Bolas's Citadel, an
     *  artifact on top): the caster picks "pay life" or "pay mana", and the
     *  picker offers both rows. Set only alongside `castManaCostReplaced`;
     *  the second row announces `declineManaCostReplacement`. About the PRINTED
     *  cast alone (issue #7570): a grant keeping the cost of the Adventure only
     *  licenses no printed "pay mana" row, and the picker asks each option's
     *  own choices (`libraryTopCastChoices`). */
    castManaCostReplacementDeclinable?: true;
    /** CR 709.3 (issue #3344) — true when this card has NO printed cast, so
     *  the cast-option picker must not offer a "Pay mana cost" row: a SPLIT
     *  card, whose two halves are the whole menu ("a player chooses which half
     *  of a split card they are casting BEFORE putting it onto the stack").
     *  Stamped by `withCastCostHints` alongside the cast affordance
     *  itself, and read by the client exactly as the hand card's identically
     *  named field is. Mirrors `SlimHandCard.printedCostCastUnavailable`, whose
     *  own doc covers the OTHER reason it can be set (CR 118.9b — a covering
     *  board permission's mandatory free cast, which is hand-only by
     *  construction). Also true (CR 601.3e, issue #7526) when the top card's
     *  printed cast is covered by no grant while its Adventure or face-down
     *  morph cast is, or (CR 119.4) when its life is more than the caster has
     *  while the Adventure's is not
     *  (`libraryTopAnnouncementChoices`). */
    printedCostCastUnavailable?: true;
};

/** ADR 0026 / PRD #338 — one viewer-known library card, projected sparsely.
 *  `index` is the position from the top of the library (0 = top). */
export type KnownLibraryCard = { index: number; card: SlimLibraryCard };

/** Projected library wire shape (ADR 0026). `count` is the full size; `known`
 *  carries only the cards the viewer legitimately knows (`viewer ∈ knownTo`),
 *  each at its top-relative `index`. Empty `known` for a fully hidden library. */
export type PublicLibrary = { count: number; known: KnownLibraryCard[] };

/** StackItem slimmed to { id } card ref. `knownCardId` (issue #1735) mirrors
 *  `SlimBattlefieldCard.knownCardId`: present ONLY for the caster's own view
 *  of their own face-down spell, carrying the real definition id, while
 *  `card.card.id` stays the sentinel for every viewer (including the caster)
 *  so id-derived rules reads (e.g. a spell-target mvFilter) never see through
 *  the face-down state. */
export type SlimStackItem = Omit<StackItem, "card"> & {
    card: { id: string };
    knownCardId?: string;
    /** The permanent a trigger's firing event named, when its effect acts on
     *  it (`$event.<field>`): the row shows its name so two triggers of one
     *  ability can be told apart. No `cardId` when it is face down (CR 708.2). */
    eventSubject?: EventSubject;
};

/** Granted ability hydrated with its template data so clients can render
 *  oracle text and cost without loading the backend card registry. */
export type PublicGrantedAbility = {
    id: string;
    sourceCardId: string;
    abilityId: string;
    oracleText: string;
    cost: ActivatedAbility["cost"];
    useStack: boolean;
    manaProduced?: ManaCost;
    duration: GrantedAbilityInstance["duration"];
};

/** PlayerState as seen through the public projection (library hidden, opponent hand nulled).
 *  `library` is always `{ count }` on the wire. When the viewer is the chooser
 *  of an active `search-library` pending choice (CR 401.4 / 701.23), the
 *  searched library is additionally exposed as `librarySearch` — a slim card
 *  list rendered face-up to the searcher. The flag does not alter the
 *  library shape so existing consumers (and tests asserting `library.count`)
 *  are unaffected. */
export type PublicPlayer = Omit<
    PlayerState,
    | "hand"
    | "library"
    | "graveyard"
    | "exile"
    | "battlefield"
    | "grantedAbilities"
    | "companion"
    | "outsideGame"
> & {
    hand: (SlimHandCard | null)[];
    library: PublicLibrary;
    librarySearch?: SlimCardInstance[];
    libraryPeek?: SlimCardInstance[];
    revealedHand?: SlimCardInstance[];
    /** The CR 400.11b pick — set only on the pick owner's player, in the CHOOSER's
     *  view, while a `choose-outside-game-card` pick is head-of-queue: the
     *  candidates it may bring in (`outsideGamePeek`). The holder itself
     *  crosses the wire to its owner alone (`outsideGame`). */
    outsideGamePeek?: SlimCardInstance[];
    /** CR 400.11a — the viewer's OWN outside-the-game holder (their
     *  sideboard), set only on the viewer's player; never another's. */
    outsideGame?: SlimCardInstance[];
    /** CR 400.11b — while the viewer holds an outside-game play
     *  permission ("you may play a card you own from outside the game this
     *  turn"), every card of their outside-the-game pool (`outsideGamePool`:
     *  the holder, then an unspent companion) with its `legalActions`, so the
     *  board can offer Cast / Play. Set on the requester's own player only,
     *  never through a borrowed view (CR 724.4); the opponent sees nothing. */
    outsideGamePlayable?: SlimHandCard[];
    graveyard: SlimGraveyardCard[];
    exile: SlimExileCard[];
    battlefield: SlimBattlefieldCard[];
    grantedAbilities?: PublicGrantedAbility[];
    companion?: SlimCompanionSlot;
};

/** PlayerState in the full debug projection (everything visible, card defs slimmed). */
export type FullPlayer = Omit<
    PlayerState,
    | "hand"
    | "library"
    | "graveyard"
    | "exile"
    | "battlefield"
    | "grantedAbilities"
    | "companion"
    | "outsideGame"
> & {
    hand: SlimHandCard[];
    library: SlimCardInstance[];
    /** Set only on the chooser's player while a `search-library` choice is
     *  active (CR 401.4 / 701.23) — the library exposed face-up for the picker.
     *  Mirrors `PublicPlayer.librarySearch` so the same UI gate works in the
     *  full debug view. */
    librarySearch?: SlimCardInstance[];
    /** Mirrors `PublicPlayer.libraryPeek` — the looked-at top N cards of the
     *  zone owner's library during an active `reorder-library` /
     *  `draw-look-keep` choice (CR 401.4), so the picker pile opens in the
     *  full debug view too (#262). */
    libraryPeek?: SlimCardInstance[];
    /** Mirrors `PublicPlayer.revealedHand` — the zone owner's hand during an
     *  active `reveal-hand` choice (CR 401.4), for the full debug view (#262). */
    revealedHand?: SlimCardInstance[];
    /** The CR 400.11b pick — set only on the pick owner's player, in the CHOOSER's
     *  view, while a `choose-outside-game-card` pick is head-of-queue: the
     *  candidates it may bring in (`outsideGamePeek`). The holder itself
     *  crosses the wire to its owner alone (`outsideGame`). */
    outsideGamePeek?: SlimCardInstance[];
    graveyard: SlimGraveyardCard[];
    exile: SlimExileCard[];
    battlefield: SlimBattlefieldCard[];
    grantedAbilities?: PublicGrantedAbility[];
    companion?: SlimCompanionSlot;
};

/** CR 702.26 — a phased-out bundle projected to the wire: host + attachments
 *  slimmed. Phasing is public information (the set-aside permanents stay
 *  face-up), so identity is not hidden beyond the normal face-down rule that
 *  `projectBattlefieldCard` already applies per card. */
export type SlimPhasedOutBundle = Omit<PhasedOutBundle, "cards"> & {
    cards: SlimBattlefieldCard[];
};

/** A battlefield permanent on the wire. Adds the ONE server-derived affordance
 *  the client cannot compute for itself: whether its controller may take the
 *  CR 116.2b / 702.37e turn-face-up special action on it right now. Absent
 *  (rather than `false`) whenever the action is unavailable, so the flag costs
 *  nothing on the overwhelming majority of permanents, which are face up.
 *
 *  `knownCardId` (issue #1735) is the controller's face-down identification
 *  affordance: present ONLY on the controller's own view of their own
 *  face-down permanent, carrying the REAL definition id. `card.card.id`
 *  itself stays the face-down sentinel for EVERY viewer — every id-derived
 *  rules read (colour, mana value, supertypes, activated abilities) must see
 *  the CR 708.2 vanilla 2/2, never the real card, even for the controller. */
export type SlimBattlefieldCard = SlimCardInstance & {
    canTurnFaceUp?: boolean;
    /** CR 709.5e — the locked halves of this permanent split card its
     *  CONTROLLER may unlock right now (`unlockableHalvesOf`), on the
     *  controller's own view only. Absent when there are none. */
    unlockableHalves?: SplitHalfSide[];
    /** CR 602.2b / 601.2g (issue #10370) — the activated abilities on this
     *  permanent the VIEWER may activate but cannot fund the mana cost of right
     *  now (`activationManaProbe`). Absent when there are none. */
    unaffordableAbilityIds?: string[];
    /** CR 508.1d (issue #1972) — during the declare-attackers step, this
     *  creature is required to attack and able to, so it cannot be left out of
     *  the declaration. Server-derived through `isRequiredAttacker`, the call
     *  the `toggleAttacker` deselect refusal makes, so the client never
     *  re-derives the requirement (printed, granted or this-turn) itself.
     *  Absent (never `false`) outside that step or when nothing forces it. */
    mustAttack?: true;
    knownCardId?: string;
    /** CR 613.4c (ADR 0082, PRD #2064 S6) — the until-boundary P/T
     *  modifications applying to this permanent, DERIVED from
     *  `state.continuousEffects` by `gre/wireCharacteristics.ts`. It is the one
     *  wire characteristic with no `CardInstanceState` field behind it any
     *  more: S6 deleted the instance ledger, and ADR 0082 decision 4 keeps the
     *  client's materialised snapshot rather than making it re-derive. Read by
     *  `isAltered` (`src/lib/battlefield-stacks.ts`) and the preview's cache
     *  signature — never for P/T itself, which the client computes from the
     *  registry through the same layer walk the server uses. */
    temporaryPTMods?: { power: number; toughness: number }[];
    /** CR 613 (ADR 0082 decision 4, PRD #2064 S6b-part-2) — the derived
     *  characteristics that no longer have a `CardInstanceState` field behind
     *  them either. The engine derives them per read; the client keeps this
     *  materialised snapshot and does not re-derive, so its 53 call sites stay
     *  untouched. Produced by `gre/wireCharacteristics.ts`, which is also where
     *  the full list and its shapes live (`WireCharacteristics`). */
    textChanges?: TextChange[];
    grantedTypes?: { type: string; auraId: string }[];
    suppressedTypes?: { type: string; sourceId: string }[];
    grantedSubtypes?: { subtypes: string[]; sourceId: string; seq?: number }[];
    grantedSubtypesAdd?: { subtype: string; auraId: string; seq?: number }[];
    printedSubtypes?: string[];
    grantedStaticAbilities?: {
        ability: string;
        auraId?: string;
        seq?: number;
        duration?: Duration;
    }[];
    removedKeywords?: { keyword: string; sourceId: string; seq?: number }[];
};

/** A **Pending Choice** as it crosses the wire. */
export type PublicPendingChoice = PendingChoice & {
    /** CR 608.2g / 118.3 — on the head `may-pay`, for its chooser: the pool is
     *  short of the mana leg and an Auto-Tap plan over the untapped sources
     *  makes up the difference, so `submitMayPay` can pay it
     *  (`mayPayManaAutoTappable`, the planner that mutation taps by). Derived
     *  per projection, never stored. */
    manaAutoTappable?: true;
    /** CR 609.7a — on a `pick-source` choice: the candidates that are neither
     *  a permanent nor a spell on the stack (a sacrificed creature whose
     *  ability is on the stack, an emblem), with the card each one shows and
     *  where it is now. Every one is public. Derived per projection
     *  (`offBoardSourceCandidates`), never stored; absent when there is none. */
    offBoardCandidates?: OffBoardSourceCandidate[];
};

export type PublicGameState = Omit<
    GameState,
    "players" | "stack" | "phasedOut" | "pendingTriggerBatch" | "pendingChoices"
> & {
    seq: number;
    pendingChoices?: PublicPendingChoice[];
    players: PublicPlayer[];
    stack: SlimStackItem[];
    phasedOut?: SlimPhasedOutBundle[];
    // CR 603.3b / ADR 0058 — off-stack simultaneous-trigger batch, slimmed.
    pendingTriggerBatch?: SlimStackItem[];
};

export type FullGameState = Omit<
    GameState,
    "players" | "stack" | "phasedOut" | "pendingTriggerBatch" | "pendingChoices"
> & {
    seq: number;
    pendingChoices?: PublicPendingChoice[];
    players: FullPlayer[];
    stack: SlimStackItem[];
    phasedOut?: SlimPhasedOutBundle[];
    // CR 603.3b / ADR 0058 — off-stack simultaneous-trigger batch, slimmed.
    pendingTriggerBatch?: SlimStackItem[];
};

function slimCard<
    T extends { card: { id?: string } | Record<string, unknown> },
>(instance: T): Omit<T, "card"> & { card: { id: string } } {
    const id = (instance.card as { id?: string }).id ?? "";
    const slimmed = { ...instance, card: { id } };
    // ADR 0026 — the raw per-viewer knowledge set must NEVER cross the wire;
    // identity is gated upstream and the eye flag is derived separately.
    delete (slimmed as { knownTo?: string[] }).knownTo;
    delete (slimmed as { libraryPositionKnownTo?: string[] })
        .libraryPositionKnownTo;
    // Cast-Copy (CR 702.40 Storm / CR 702.56 Replicate, ADR 0052) —
    // `castCopySnapshot` is a resolution-time
    // engine artifact (a full nested StackItem with its OWN fat `card`
    // field) the client has no use for; ship the trigger item itself (and
    // `castCopiesRemaining`, useful for a "N copies left" hint) but drop
    // the snapshot rather than doubling the payload with a duplicate,
    // un-slimmed card.
    delete (slimmed as { castCopySnapshot?: unknown }).castCopySnapshot;
    // CR 608.2h / 113.7a (issue #2042) — `sourceLki`, the departure-time
    // snapshot of a trigger's source permanent, is the same shape hazard as
    // `castCopySnapshot` directly above and gets the same treatment: it is a
    // resolution-time engine artifact (a full nested `CardInstanceState` with
    // its OWN fat `card` field and its own `knownTo`) that no client renders,
    // so it is stripped rather than shipped. Everything it holds WAS public
    // battlefield state, so this is payload and drift hygiene rather than a
    // privacy boundary — but stripping is the fail-closed default: a field
    // that never crosses the wire cannot leak a future non-public one
    // (#1977/#1982), and the engine reads it server-side only.
    delete (slimmed as { sourceLki?: unknown }).sourceLki;
    delete (slimmed as { sourceLkiPower?: unknown }).sourceLkiPower;
    // CR 608.2h / 400.7 (issue #2384) — `capturedBindings`, the cross-ability
    // binding memory one of this permanent's abilities left for a later one, is
    // the third field of exactly the `sourceLki` shape and gets the same
    // treatment. No client reads it; the engine reads it server-side only, at
    // `recallCapturedBinding`. Everything Skyclave Apparition puts there is
    // already-public exile-zone information, so this is payload hygiene TODAY —
    // but a future card capturing a binding to a card in a HIDDEN zone (a hand
    // card snapshot carries its id, name and mana value) would leak it to the
    // opponent through a field nothing renders, and stripping is the
    // fail-closed default that makes that impossible (#1977/#1982).
    delete (slimmed as { capturedBindings?: unknown }).capturedBindings;
    return slimmed;
}

/** ADR 0026 — true iff a non-owner currently knows this card's identity. Drives
 *  the own-hand eye icon (`seenByOpponent`). */
function hasNonOwnerKnower(card: CardInstanceState): boolean {
    return (card.knownTo ?? []).some((id) => id !== card.ownerId);
}

/** ADR 0026 / PRD #338 — projects a library to the sparse wire shape for one
 *  viewer: `count` is the full size, `known` carries only the positions
 *  `knownLibraryIndices` grants, each at its top-relative `index` (0 = top). The
 *  owner does NOT auto-know their own order. Raw `knownTo` and
 *  `libraryPositionKnownTo` never cross the wire (each card is slimmed).
 *
 *  A card with a placement record is exposed at any depth to exactly the players
 *  it names (a public insert: everyone; a Brainstorm put-back: its owner).
 *  Otherwise only the two CONTIGUOUS known runs from each END are exposed — the
 *  run from the TOP (scry kept on top) and the run from the BOTTOM (scry /
 *  Impulse / Stock Up cards the controller looked at and PLACED at the bottom in
 *  a chosen order, so their position is certain). Iteration from each end stops
 *  at the first position the viewer doesn't know. A card whose `knownTo`
 *  survived on the instance but which a later reorder/bottoming buried BETWEEN
 *  unknown cards (e.g. a scry-known top card pushed down by a subsequent Stock
 *  Up) is contiguous with NEITHER end, so it reads as a face-down back again —
 *  position certainty is lost once an unknown card straddles it, and the flag
 *  effectively disappears in the UI without mutating the instance. Cards kept on
 *  top and merely reordered (Diabolic Vision) stay in the top run and stay
 *  known; cards ordered onto the bottom (CR 701.22 "in any order") stay in the
 *  bottom run and stay known. The two runs never overlap: the bottom scan stops
 *  at the top run's boundary, so an all-known library is emitted exactly once.
 *
 *  CR 401.5 (issue #1095) — `topRevealed` is the continuous
 *  "play with the top card of your library revealed" static (Goblin Spy,
 *  `CardDefinition.revealsLibraryTop`, derived live by
 *  `computeLibraryTopRevealedPlayers`). It makes index 0 — and ONLY index 0 —
 *  known to EVERY viewer, independently of `knownTo`: a symmetric, both-seats
 *  reveal riding the SAME sparse `known[]` channel a scry-to-top already uses,
 *  so no new wire field and no new client rendering path is needed. It is a
 *  second SOURCE of knowledge, not a second shape. Because it is recomputed on
 *  every projection it cannot go stale: after a draw / shuffle / mill / put-on-
 *  top the new index 0 is the revealed card (CR 401.6, CR 701.20d), and when
 *  the source leaves the battlefield the flag is simply false again. An EMPTY
 *  library reveals nothing (the loop never runs) — `known` stays `[]`.
 *
 *  CR 401.5 (issue #2398) — the same `topRevealed` channel also carries the
 *  ASYMMETRIC "you may look at the top card of your library" permission
 *  (Bolas's Citadel, `CardDefinition.looksAtLibraryTop`): the caller ORs it in
 *  only when the library belongs to the VIEWER, so a looked-at top card
 *  reaches its own controller and nobody else. This function stays
 *  viewer-independent — it is told whether index 0 is known to THIS viewer,
 *  never why.
 *
 *  CR 305.1-analog / 601.3 — `topLegalActions`, when supplied, is attached to the
 *  index-0 entry as its `legalActions`: the viewer's OWN library top is a
 *  playable land under a play-lands-from-top-of-library permission (Courser of
 *  Kruphix). Computed by the caller (which alone knows whether this library
 *  belongs to the viewer) and re-derived every projection, so the affordance
 *  disappears the instant the granting source leaves play, the land drop is
 *  spent, or a draw/shuffle moves a different card to the top. It rides the
 *  card object rather than a new wire field, exactly as the graveyard land
 *  affordance does (`SlimGraveyardCard`), so the client's per-card action
 *  overlay needs no new plumbing. It carries "cast" instead of "play" when the
 *  top card is a nonland spell the viewer may cast from there (issue #2398,
 *  Bolas's Citadel) — one field, whichever action the permission grants. Only emitted when index 0 is ALSO known —
 *  which is why it never leaks identity: it is an affordance on a card the
 *  viewer can already see, never a signal about a hidden one. */
function projectLibrary(
    library: CardInstanceState[],
    viewerId: string,
    topRevealed: boolean = false,
    /** The whole index-0 affordance bundle (`legalActions` plus the CR
     *  118.9-analog cost-replacement flag), or `undefined` when the top card
     *  carries no affordance for this viewer. Spread verbatim onto the
     *  projected top card so a new affordance field never needs a new
     *  positional parameter here. */
    topAffordance?: Omit<SlimLibraryCard, keyof SlimCardInstance>,
    /** CR 724.4 (ADR 0181) — every seat whose knowledge this viewer reads:
     *  the viewer, plus the seats sharing information with them under Turn
     *  Control. A position known to any of them crosses the wire. */
    knowers: readonly string[] = [viewerId]
): PublicLibrary {
    // The placement records, the two contiguous runs and the CR 401.5 index-0
    // carve-out are derived by `knownLibraryIndices` — ONE authority, shared
    // with `determinize`, so the bot's search can never pin a position this
    // projection did not grant
    // (issue #1524).
    const indices = new Set<number>();
    for (const knower of knowers) {
        for (const index of knownLibraryIndices(library, knower, topRevealed))
            indices.add(index);
    }
    const known: KnownLibraryCard[] = [...indices]
        .sort((a, b) => a - b)
        .map((index) => {
            const slim = slimCard(library[index]);
            return {
                index,
                card:
                    index === 0 && topAffordance !== undefined
                        ? { ...slim, ...topAffordance }
                        : slim,
            };
        });
    return { count: library.length, known };
}

/** Strips from a slimmed face-down object the two fields that would name the
 *  card underneath, for a viewer the rules do not let look at it (CR 708.5 on
 *  the battlefield and stack, CR 406.3 in exile): `faceDownOf`, the real id,
 *  `imagePrintId`, the chosen printing (ADR 0140 §6, issue #4119), and
 *  `sourcePrintId`, the printing a token was made from (issue #4120) — a
 *  print id is a Scryfall id, so it identifies the card as surely as the
 *  definition id does. ONE helper for all three face-down legs, so a field
 *  added here is hidden everywhere at once. */
function hideFaceDownIdentity(slimmed: {
    faceDownOf?: string;
    imagePrintId?: string;
    preCopyImagePrintId?: string;
    sourcePrintId?: string;
    copyExcept?: unknown;
}): void {
    delete slimmed.faceDownOf;
    // CR 708.5 — a copy effect's "except" clause names what the card copied
    // and, through a gained ability's `sourceCardId`, the card underneath.
    delete slimmed.copyExcept;
    delete slimmed.imagePrintId;
    delete slimmed.preCopyImagePrintId;
    delete slimmed.sourcePrintId;
}

/** Projects one battlefield permanent for a given viewer. The battlefield is
 *  public EXCEPT for the identity of a face-down permanent (CR 708.2,
 *  ADR 0013): `card.card.id` stays the face-down sentinel for EVERY viewer,
 *  controller included — issue #1735. Every id-derived characteristic
 *  (`supertypeFilter`, `colorFilter`, `mvFilter`, `getEffectiveActivatedAbilities`,
 *  …) resolves off this id, and the underlying game OBJECT genuinely has none
 *  of the real card's characteristics while face down; restoring the real id
 *  for the controller used to make those reads see the face-up card while the
 *  engine still enforced the face-down 2/2, the exact Karakas-style divergence
 *  the issue fixes. The controller's identification affordance (they may look
 *  at their own face-down card) rides the SEPARATE `knownCardId` field
 *  instead, which no id-derived filter reads — `faceDownOf` ALSO still rides
 *  the wire for the controller (unchanged, pre-existing behaviour) carrying
 *  the same real id, so nothing downstream that already reads it regresses.
 *  Every other viewer gets neither field, so the real identity never crosses
 *  the wire to them. */
function projectBattlefieldCard(
    card: CardInstanceState,
    viewerId: string,
    state?: GameState,
    /** CR 613 (PRD #2064 S5) — this permanent's characteristics as DERIVED from
     *  the Continuous Effects Registry by `deriveWireCharacteristics`, computed
     *  once per projection for the whole board. Applied over the slimmed card
     *  so every characteristic on the wire is a read of the registry, not of
     *  whatever `syncLayers2to5` / `syncLayer6` last cached on the instance —
     *  the field PRD #2064 S6 deletes. Absent for a PHASED-OUT permanent
     *  (CR 702.26b: not on the battlefield, so no continuous effect applies and
     *  there is nothing to derive). */
    characteristics?: WireCharacteristics,
    /** CR 724.4 (ADR 0181) — the seats whose face-down permanents this viewer
     *  may look at: their own, plus a player's they control. */
    knowers: readonly string[] = [viewerId],
    /** Issue #10370 — `unaffordableAbilityIds` for this viewer, computed by
     *  the caller's per-projection mana probe. */
    unaffordable?: string[]
): SlimBattlefieldCard {
    // CR 116.2b / 702.37e (issue #2705) — the turn-face-up affordance. Derived
    // server-side and carried on the wire for the same reason the companion's
    // `canSummon` is: the board never runs the GRE, so it cannot ask whether
    // this face-down permanent has a morph cost (it does not even know which
    // card it is when the viewer is the opponent) nor whether that cost is
    // affordable. Only ever true for the CONTROLLER — `canTurnFaceUp` checks
    // control — so it leaks nothing: an opponent already knows the permanent is
    // face down, and the flag says nothing about which card it is.
    //
    // `state` is optional and absent for PHASED-OUT bundles, which is deliberate
    // rather than an oversight: a phased-out permanent is treated as though it
    // does not exist (CR 702.26b), so no special action may be taken on it and
    // the affordance must not appear.
    const turnUp =
        state !== undefined &&
        card.faceDown === true &&
        canTurnFaceUp(state, getPlayer(state, card.controllerId), card);
    // CR 709.5e — the unlock affordance, derived server-side for the reason
    // the turn-up one is: the board never runs the GRE. Controller-only, like
    // every special action; a phased-out bundle (no `state`) offers none.
    const unlockable =
        state !== undefined && viewerId === card.controllerId && !card.faceDown
            ? unlockableHalvesOf(
                  state,
                  getPlayer(state, card.controllerId),
                  card
              )
            : [];
    // CR 508.1d (issue #1972) — the must-attack affordance. Public, like the
    // attack declaration it constrains; asked only while attackers are being
    // declared, for the active player's permanents.
    const requiredAttacker =
        state !== undefined &&
        state.phase === "DECLARE_ATTACKERS" &&
        state.combat?.confirmed !== true &&
        card.controllerId === state.activePlayerId &&
        isRequiredAttacker(card, state);
    const decorate = (slim: SlimBattlefieldCard): SlimBattlefieldCard => {
        let out: SlimBattlefieldCard = requiredAttacker
            ? { ...slim, mustAttack: true }
            : slim;
        if (unaffordable)
            out = { ...out, unaffordableAbilityIds: unaffordable };
        if (unlockable.length > 0)
            out = { ...out, unlockableHalves: unlockable };
        return turnUp && viewerId === card.controllerId
            ? { ...out, canTurnFaceUp: true }
            : out;
    };
    // The derivation is applied to the INSTANCE and `slimCard` runs last, so
    // its privacy strip can never be undone by a patch field (see
    // `applyWireCharacteristics`).
    const slim = (): SlimBattlefieldCard =>
        slimCard(applyWireCharacteristics(card, characteristics));
    if (!card.faceDown) return decorate(slim());
    // slimCard returns a fresh object, so deleting the marker below never
    // mutates live state. `card.card.id` is ALREADY the sentinel in raw state
    // (turnFaceDown swaps it there, not per-viewer) — it needs no
    // special-casing here at all, only `faceDownOf` is viewer-gated.
    const slimmed = slim();
    if (knowers.includes(card.controllerId) && card.faceDownOf) {
        // The controller knows what they cast — `faceDownOf` keeps carrying
        // the real id (pre-existing wire shape, unchanged), and `knownCardId`
        // is the SAME value under the name every id-derived filter is
        // guaranteed never to read, so a future filter reusing the "obvious"
        // field name can't reintroduce this bug.
        return decorate({ ...slimmed, knownCardId: card.faceDownOf });
    }
    // Opponents/spectators: hide the true identity entirely.
    hideFaceDownIdentity(slimmed);
    return decorate(slimmed);
}

/** The hand and library cards of `state` whose identity `players`, their
 *  projection, withholds from the viewer. Read off the projected zones, so
 *  what a player may see is decided in one place. */
function withheldCardIds(
    state: GameState,
    players: readonly PublicPlayer[]
): ReadonlySet<string> {
    const withheld = new Set<string>();
    for (const player of state.players) {
        for (const card of player.hand) withheld.add(card.id);
        for (const card of player.library) withheld.add(card.id);
    }
    for (const player of players) {
        for (const card of player.hand) if (card) withheld.delete(card.id);
        for (const { card } of player.library.known) withheld.delete(card.id);
        for (const card of player.librarySearch ?? []) withheld.delete(card.id);
        for (const card of player.libraryPeek ?? []) withheld.delete(card.id);
        for (const card of player.revealedHand ?? []) withheld.delete(card.id);
    }
    return withheld;
}

/** Projects one STACK item for a given viewer (CR 702.37c / 708.2, issues
 *  #2705 / #1735). Exactly the battlefield rule, applied to the zone that had
 *  no rule at all: a face-down morph spell sits on the stack for a whole
 *  priority round before it resolves, and `state.stack.map(slimCard)` was
 *  viewer-blind — the sentinel `card.card.id` is correct for everyone (it is
 *  mutated in place at `turnFaceDown` time, not derived per viewer) and MUST
 *  stay that way for every viewer, caster included: `mvOfStackItem` and the
 *  spell-target filter registry resolve characteristics off this id, and a
 *  restored real id there reproduces the same Karakas-style divergence #1735
 *  fixed on the battlefield, one zone over. The caster's identification
 *  affordance rides `knownCardId` (a new field, alongside the pre-existing
 *  `faceDownOf`, both carrying the same real id) instead, exactly like the
 *  battlefield.
 *
 *  Also applied to `pendingTriggerBatch` (the off-stack CR 603.3b ordering
 *  batch). A triggered ability is not itself a face-down OBJECT, but its
 *  StackItem is built by `buildTriggerItem` spreading `...self` from the
 *  source permanent, so it inherits that permanent's `faceDown` /
 *  `faceDownOf`. A face-down permanent CAN have a trigger: a granted one
 *  (`grantedTriggeredAbilities`, layer 6 — leg/white.cards.ts, ice/blue.cards.ts,
 *  m12/blue.cards.ts) survives the layer replay `turnFaceDown` performs, so the
 *  source's identity is NOT public and must be gated per viewer here too.
 *  `castById` is the source's controller (`buildTriggerItem`), so the
 *  controller keeps seeing their own card and the opponent does not. */
function projectStackItem(
    item: StackItem,
    /** The hand and library cards this projection hides ({@link
     *  withheldCardIds}); asked only for an object holding answers. */
    withheld: () => ReadonlySet<string>,
    viewerId: string,
    /** CR 724.4 (ADR 0181) — see `projectBattlefieldCard`. */
    knowers: readonly string[] = [viewerId],
    state?: GameState
): SlimStackItem {
    const slimmed: SlimStackItem = slimCard(item);
    const subject = state && stackItemEventSubject(state, item);
    if (subject) slimmed.eventSubject = subject;
    if (slimmed.collectedChoices) {
        // CR 101.1 over 101.4b — another player's hidden number stays hidden.
        // CR 101.4a — so does a picked card the viewer cannot see now.
        slimmed.collectedChoices = redactHiddenPicks(
            item,
            redactSecretNumbers(slimmed.collectedChoices, knowers),
            withheld()
        );
    }
    if (!item.faceDown) return slimmed;
    if (knowers.includes(item.castById) && item.faceDownOf) {
        // The caster knows what they cast — `faceDownOf` keeps carrying the
        // real id (pre-existing wire shape, unchanged) and `knownCardId` is
        // the same value under the name id-derived filters never read.
        return { ...slimmed, knownCardId: item.faceDownOf };
    }
    hideFaceDownIdentity(slimmed);
    return slimmed;
}

/** The object a triggered ability's event named and its effect acts on. */
function stackItemEventSubject(
    state: GameState,
    item: StackItem
): EventSubject | undefined {
    if (!item.triggeredAbilityId || !item.triggerEvent) return undefined;
    const effects = effectScriptOfStackItem(item);
    if (!effects) return undefined;
    return eventSubjectOf(
        state,
        item.triggerEvent,
        item.triggerSourceId ?? item.id,
        effects
    );
}

/** ADR 0026 / PRD #338 (slice 6) — projects one exile card for a given viewer.
 *  Exile is normally a public, open zone (CR 406): every viewer sees the real
 *  identity, so `knownTo` is stripped on a face-up exile move and this returns
 *  the card unchanged. The exception is a FACE-DOWN exile (impulse-draw,
 *  CR 406.3): the impulse primitive leaves a non-empty `knownTo` on the
 *  instance, marking it secret. For those, identity is gated per-viewer exactly
 *  like a hidden zone — a viewer in `knownTo` sees the real id; everyone else
 *  sees the face-down sentinel with the true id (and `faceDownOf`, defensively)
 *  stripped, so it never crosses the wire. */
/** Maps each exiled card instance id → the battlefield permanent it is visually
 *  associated with (the permanent that exiled / holds it). Unifies every
 *  exile-linkage mechanism so the UI can pin the exiled card to that permanent
 *  (Arena / Banishing Light treatment), independent of WHY it is linked:
 *   - exile-and-return bundles (ADR 0028 — Tawnos's Coffin, Banishing Light
 *     style), keyed by the holding permanent's `sourceId`;
 *   - noted-mana batteries (Ice Cauldron), via `notedMana.castableCardId`.
 *  Only associations whose host permanent is currently on a battlefield are
 *  emitted (otherwise there is nothing to pin to). New exilers reuse this by
 *  contributing their own linkage here — the projected field and the client
 *  rendering stay mechanism-agnostic. */
function buildExileAssociation(state: GameState): Map<string, string> {
    const onBattlefield = new Set<string>();
    for (const p of state.players)
        for (const c of p.battlefield) onBattlefield.add(c.id);
    const map = new Map<string, string>();
    for (const bundle of state.exileHeld ?? []) {
        if (!onBattlefield.has(bundle.sourceId)) continue;
        map.set(bundle.hostId, bundle.sourceId);
        for (const a of bundle.attached) map.set(a.id, bundle.sourceId);
    }
    for (const p of state.players) {
        for (const c of p.battlefield) {
            const linked = c.notedMana?.castableCardId;
            if (linked) map.set(linked, c.id);
        }
    }
    // issue #791 — per-source exile provenance (`exiledBySourceId`, Currency
    // Converter). A card exiled "with" a battlefield permanent pins to it,
    // exactly like the exile-and-return bundles above. Only emit when the
    // source is still on a battlefield (nothing to pin to otherwise).
    for (const p of state.players) {
        for (const c of p.exile) {
            const src = c.exiledBySourceId;
            if (src && onBattlefield.has(src)) map.set(c.id, src);
            // CR 702.99b — a card encoded on a permanent pins to it the same way.
            const host = c.encodedOn?.permanentId;
            if (host && onBattlefield.has(host)) map.set(c.id, host);
        }
    }
    return map;
}

/** The optional `CardInstanceState` fields a non-knower of a face-down exiled
 *  card may see (CR 406.3). Everything not named here, or set above, is hidden. */
const FACE_DOWN_EXILE_PUBLIC_KEYS = [
    "faceDownBy",
    "exiledBySourceId",
    "castableFromExileBy",
    "castableFromExileIncludesLand",
    "castableFromExileUntilTurn",
    "castableFromExileUntilOwnTurn",
    "castableFromExileUntilOwnUpkeep",
    "castableFromExileFromTurn",
    "castableFromExileFromOwnTurn",
    // CR 702.143e — that a face-down card is FORETOLD (and so which of a
    // player's face-down exiles are foretold cards) is public: everyone saw
    // the special action. Its identity is not.
    "foretold",
] as const satisfies readonly (keyof CardInstanceState)[];

function projectExileCard(
    card: CardInstanceState,
    viewerId: string,
    opts?: {
        legalActionsFor?: () => CardAction[];
        exiledByPermanentId?: string;
        /** CR 607.2b — see `SlimExileCard.linkedExilePlayBy`. */
        linkedExilePlayBy?: string;
        /** CR 702.185a / 611.2b (issues #1268, #7295) — whether the VIEWER
         *  holds the cast permission right now: the window (`turn` against the
         *  grant's lower bound) AND the grant's board condition, both answered
         *  by `exileCastPermitted`. Passed rather than derived: this projector
         *  takes a CARD, not the state. */
        castPermitted?: boolean;
        /** The viewer's route for this cast; read only under `castPermitted`. */
        routeFor?: () => {
            choice: ExileCastRouteChoice | undefined;
            ridesGrant: boolean;
        };
        /** CR 724.4 (ADR 0181) — see `projectBattlefieldCard`. */
        knowers?: readonly string[];
    }
): SlimExileCard {
    // CR 601.3 — the viewer's own card it may cast from exile carries
    // `legalActions` so the Cast affordance gates on real legality (timing,
    // affordability incl. noted/restricted mana), exactly like a hand card. The
    // flag rides the controller's view only; opponents never get it. The
    // `exiledByPermanentId` link is visible to ALL viewers (both sides see the
    // exiled card pinned to its permanent — face-down for the opponent).
    const decorate = (slim: SlimExileCard): SlimExileCard => {
        let out = slim;
        if (opts?.exiledByPermanentId !== undefined) {
            out = { ...out, exiledByPermanentId: opts.exiledByPermanentId };
        }
        if (opts?.linkedExilePlayBy !== undefined) {
            out = { ...out, linkedExilePlayBy: opts.linkedExilePlayBy };
        }
        // CR 702.185a (issue #1268) — through the shared authority, not a bare
        // field read: a warp grant exists on the card from the moment it is
        // exiled but does not OPEN until the following turn, and the client's
        // Cast button is gated on exactly this `legalActions` array. Reading
        // `castableFromExileBy` alone here would arm the button for a cast the
        // mutation refuses.
        if (opts?.legalActionsFor && opts.castPermitted === true) {
            out = { ...out, legalActions: opts.legalActionsFor() };
            const route = opts.routeFor?.();
            if (route?.choice) {
                out = { ...out, exileCastRouteChoice: route.choice };
                // CR 118.9a — a life payment replacing the mana cost is the
                // cast's one alternative cost (`announceCast` refuses another).
                if (route.choice.price === "life") {
                    out = { ...out, castManaCostReplaced: true };
                }
            }
            // CR 716.3d — "it can't be cast as an Adventure THIS WAY" rides the
            // grant: under another permission the client's picker offers it.
            if (route && !route.ridesGrant) {
                out = { ...out };
                delete out.castFromExileNotAsAdventure;
            }
        }
        return out;
    };
    // No knowledge stamped → ordinary face-up exile, public to all. The
    // predicate is shared with the re-exile knowledge decision (`moveCardTo`)
    // and the disclosure gate (`getPublicCardIdentity`) — three sites asking
    // the same question, and drifting apart is the one way the face-down leak
    // reopens (issue #3413).
    if (!isFaceDownExile(card)) {
        const slim = decorate(slimCard(card));
        return isSuspendedCard(card) ? { ...slim, suspended: true } : slim;
    }
    // A viewer allowed to look sees the real card, and since issue #2904 is
    // also TOLD it is face down: every card reaching this branch is one whose
    // ORACLE TEXT says "face down" (Memory Jar, Necropotence, Headliner
    // Scarlett, CR 702.75a hideaway), and CR 406.3 gives its knower a LOOK —
    // the preview's second face — not a pile tile stating the identity
    // outright. Unconditional since issue #3001 retired the impulse idiom's
    // knowledge stamp: `knownTo` on an exiled card no longer backs two
    // mechanics with opposite answers, so there is no producer to gate on.
    //
    // `faceDown` is the same marker the battlefield leg carries; the exile
    // instance never sets it in raw state (CR 406.3 hides a CARD, it does not
    // make a 2/2 permanent), so it is added here, on the wire. It is what lets
    // the client branch on a projected field instead of inferring face-down-ness
    // from the ABSENCE of a sentinel id.
    const knowers = opts?.knowers ?? [viewerId];
    if (card.knownTo?.some((id) => knowers.includes(id))) {
        return decorate({ ...slimCard(card), faceDown: true });
    }
    // Everyone else sees a face-down card with the identity hidden — but still
    // pinned to its permanent (the association is public; the identity is not).
    // Built from an ALLOW-LIST, never spread-then-subtract: characteristics
    // live on the INSTANCE (`convex/gre/state.ts`), and a face-down exile card
    // keeps its real ones in state (the knower must see the real card, unlike a
    // face-down PERMANENT whose 2/2 body `turnFaceDown` already wrote, CR 708.2).
    // CR 406.3 — a face-down card in exile is "a card" with no characteristics
    // to show, so a field added to `CardInstanceState` later is hidden by
    // default instead of exposed.
    const slimmed: SlimExileCard = {
        id: card.id,
        card: { id: FACE_DOWN_CARD_ID },
        controllerId: card.controllerId,
        ownerId: card.ownerId,
        zone: card.zone,
        isTapped: card.isTapped,
        types: [],
        subtypes: [],
        staticAbilities: [],
        // issue #2904 — the same explicit marker the entitled leg gets, so ONE
        // client predicate covers both viewers.
        faceDown: true,
    };
    // `faceDownBy` names the MECHANIC, never the card, so it leaks nothing an
    // opponent watching the exile did not see. The cast-from-exile grant is the
    // viewer-independent window the client's Cast button gates on.
    for (const key of FACE_DOWN_EXILE_PUBLIC_KEYS) {
        if (card[key] !== undefined) {
            (slimmed as Record<string, unknown>)[key] = card[key];
        }
    }
    return opts?.exiledByPermanentId !== undefined
        ? { ...slimmed, exiledByPermanentId: opts.exiledByPermanentId }
        : slimmed;
}

/** CR 702.34 flashback / 702.138 escape / 305.1-analog — projects a graveyard card, attaching
 *  `legalActions` when the card is the viewer's own and currently has a
 *  Flashback cost (printed or granted), an Escape cost, OR is a LAND while the
 *  controller holds an unconditional play-lands-from-graveyard permission
 *  (Icetill Explorer, issue #1190 — `canPlayLandsFromGraveyard`). This is what
 *  carries the affordance to the client: the board never sees the GRE, so a
 *  graveyard card must arrive already tagged `legalActions` for the UI to
 *  offer (and gate) the Flashback/Escape cast or the graveyard land Play —
 *  mirroring the `castableFromExileBy` exile-cast affordance. Every other
 *  graveyard card (and every opponent's graveyard) gets a plain slim card (no
 *  affordance). */
function projectGraveyardCard(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    isOwnGraveyard: boolean,
    legalActionsFor: () => CardAction[],
    graveyardLandPlayable: boolean
): SlimGraveyardCard {
    const slim = projectGraveyardCardBase(
        state,
        player,
        card,
        isOwnGraveyard,
        legalActionsFor,
        graveyardLandPlayable
    );
    if (!isOwnGraveyard || slim.castKind === undefined) return slim;
    // CR 118.9a (issue #12195) — the one mechanism authority, so the picker
    // drops exactly the rows `announceCast` refuses.
    const mechanism = graveyardCastMechanism(state, player, card, player.id);
    const closed =
        mechanism !== undefined &&
        !graveyardMechanismKeepsManaCost(mechanism, card)
            ? { ...slim, ownAlternativeCostsClosed: true as const }
            : slim;
    const choice = graveyardPermissionChoiceView(state, player, card);
    return choice ? { ...closed, castPermissionChoice: choice } : closed;
}

/** CR 601.3 / 601.2b — the charging graveyard play permission the caster may
 *  cast `card` under instead of its own mechanism, when that cast is legal
 *  now (`graveyardPermissionCastLegal`, the gate `announceCast` asks). */
function graveyardPermissionChoiceView(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): GraveyardPermissionChoiceView | undefined {
    if (!graveyardPermissionCastLegal(state, player, card)) return undefined;
    const permission = graveyardPermissionCastChoice(state, player, card);
    if (!permission) return undefined;
    // CR 702.81a — the retrace cast owes a land card from hand.
    const ownCastUnavailable =
        graveyardCastMechanism(state, player, card, player.id) === "retrace" &&
        !canPayRetraceDiscard(player, card.id);
    return {
        ...(permission.additionalCost === "forage"
            ? { forage: true as const }
            : {}),
        ...(permission.additionalLife !== undefined
            ? { additionalLife: permission.additionalLife }
            : {}),
        ...(ownCastUnavailable ? { ownCastUnavailable: true as const } : {}),
    };
}

function projectGraveyardCardBase(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    isOwnGraveyard: boolean,
    legalActionsFor: () => CardAction[],
    graveyardLandPlayable: boolean
): SlimGraveyardCard {
    const slim = slimCard(card);
    // CR 702.34a — tag any flashback-castable card, including a purely non-mana
    // flashback (Lava Dart) whose mana portion is absent. CR 702.138 escape — likewise
    // tag any escape-castable card (Uro/Phlage/Nethergoyf, or a card granted
    // escape by Underworld Breach) so the client can offer + gate the escape
    // cast (the board never sees the GRE).
    if (isOwnGraveyard && hasFlashback(card)) {
        // CR 702.34a / 118.5 / 107.3 — cap the announceable X to the payable
        // `flashbackExileFromGraveyard` cost (Flash of Insight: "Exile X blue
        // cards from your graveyard"), so the client stepper can't offer an X
        // the exile cost can't cover. Only attached when the card carries that
        // cost; a plain flashback leaves X uncapped.
        const fbExile = tryGetDefinition(
            (card.card as { id?: string }).id ?? ""
        )?.additionalCosts?.flashbackExileFromGraveyard;
        return {
            ...slim,
            legalActions: legalActionsFor(),
            castKind: "flashback",
            ...(fbExile
                ? {
                      flashbackExileMaxX: flashbackExileEligibleCount(
                          player,
                          fbExile.color,
                          card.id
                      ),
                  }
                : {}),
        };
    }
    if (isOwnGraveyard && hasEscape(state, card)) {
        return { ...slim, legalActions: legalActionsFor(), castKind: "escape" };
    }
    // CR 702.187b/c — a nonland card the viewer discarded this turn, with
    // mayhem: castable from the graveyard for its mayhem cost. After escape,
    // as in `graveyardCastMechanism` (a mayhem land is PLAYED: no castKind,
    // the graveyard land Play affordance below).
    if (
        isOwnGraveyard &&
        !card.types.includes("Land") &&
        liveMayhem(state, card, player.id)
    ) {
        return { ...slim, legalActions: legalActionsFor(), castKind: "mayhem" };
    }
    // CR 702.180a — a card with harmonize, castable from the graveyard for its
    // harmonize cost; the client asks which creature (if any) to tap.
    if (isOwnGraveyard && hasHarmonize(card)) {
        return {
            ...slim,
            legalActions: legalActionsFor(),
            castKind: "harmonize",
        };
    }
    // CR 601.3 / 118.9 (issue #1344) — a card sitting in the viewer's own
    // graveyard tagged with a per-card grant (Malcolm, Alluring Scoundrel —
    // `castableFromGraveyardBy`; a land only under a land-inclusive one,
    // handled first below), reached only when the card has neither
    // Flashback nor Escape (those branches return first).
    // Distinct `castKind` from `"graveyard-permission"` so the client could
    // label it differently later, though both currently render the same
    // "Cast" affordance.
    if (isOwnGraveyard && card.castableFromGraveyardBy === player.id) {
        // CR 305.1 / 305.9 — a LAND under a land-inclusive per-card grant
        // ("you may PLAY that card", `hasGraveyardLandPlayGrant`) is PLAYED,
        // never cast: no `castKind`, so the client renders the graveyard
        // land Play affordance, gated by the same `legalActions`.
        if (card.types.includes("Land")) {
            return { ...slim, legalActions: legalActionsFor() };
        }
        return {
            ...slim,
            legalActions: legalActionsFor(),
            castKind: "graveyard-grant",
        };
    }
    // CR 601.3 (ADR 0093, issue #2244) — a NON-LAND card sitting in the
    // viewer's own graveyard while a live graveyard play permission covers
    // casting it (Yawgmoth's Will, Lurrus of the Dream-Den, …). Re-derived
    // live every projection through the SAME resolver the legality branch
    // reads, so the affordance disappears the instant the permission lapses —
    // its source leaves play, its once-per-turn use is spent, CLEANUP clears a
    // turn-scoped grant, or it is not the viewer's turn for a `yourTurnOnly`
    // permission (a FLASH permanent under Lurrus is not castable on the
    // opponent's turn, here or in `getLegalActions`). Only reached when no
    // keyword or per-card grant claimed the card (the branches above return
    // first), matching `graveyardCastMechanism`'s precedence.
    if (
        isOwnGraveyard &&
        canCastFromGraveyardByPermission(state, player, card)
    ) {
        const permission = selectGraveyardPlayPermission(
            state,
            player,
            "cast",
            card
        );
        // CR 601.3e — the faces and options no permission allows.
        const refusals = graveyardPermissionRefusals(state, player, card);
        // CR 118.9b — the cast the card's own scoped permission keeps.
        const ownScopedId = ownScopedGraveyardCastId(player, card);
        const ownPermissionCast =
            ownScopedId !== undefined &&
            selectGraveyardPlayPermission(state, player, "cast", card, {
                alternativeCostId: ownScopedId,
            }) === undefined;
        return {
            ...slim,
            legalActions: legalActionsFor(),
            castKind: "graveyard-permission",
            ...(refusals.printed
                ? { printedCostCastUnavailable: true as const }
                : {}),
            ...(refusals.optionIds.length > 0
                ? { castOptionsRefused: refusals.optionIds }
                : {}),
            ...(ownPermissionCast
                ? { castOptionsOwnPermission: [ownScopedId] }
                : {}),
            ...(permission?.additionalCost === "forage"
                ? { castCostsForage: true as const }
                : {}),
            ...(permission?.additionalLife !== undefined
                ? { castAdditionalLife: permission.additionalLife }
                : {}),
        };
    }
    // CR 601.3 (issue #1338, Hogaak) — the card's OWN intrinsic
    // permission ("You may cast this card from your graveyard"), and its
    // CR 118.9b SCOPED form (Detective's Phoenix: "… using its bestow
    // ability", issue #2074). Asked through `graveyardCastMechanism`, the
    // precedence `locateCastSource` and the Bot share, so a broad permission
    // that also covers the card keeps its own branch above. A scoped
    // permission licenses no printed-cost cast, so the client's picker must
    // drop its "Pay mana cost" row (`printedCostCastUnavailable`).
    if (
        isOwnGraveyard &&
        graveyardCastMechanism(state, player, card, player.id) === "intrinsic"
    ) {
        return {
            ...slim,
            legalActions: legalActionsFor(),
            castKind: "graveyard-intrinsic",
            ...(requiredGraveyardAlternativeCostId(state, player, card) !==
            undefined
                ? { printedCostCastUnavailable: true as const }
                : {}),
        };
    }
    // CR 702.81a (issue #2358) — a NONLAND card in the viewer's own graveyard
    // that currently has RETRACE, printed or granted (Wrenn and Six's emblem):
    // castable for its printed mana cost PLUS discarding a land card. Re-derived
    // live every projection, so a "during your turn" grant's affordance appears
    // and disappears with the turn, no stale flag.
    //
    // LAST among the cast branches, matching `locateCastSource`'s own ordering
    // (convex/gre/activation.ts): retrace costs the caster strictly more than any
    // mechanism above (they replace or waive the mana cost; retrace ADDS a
    // discarded land), so a card qualifying for two of them must surface the
    // cheaper one. Projection order and cast-source order agreeing is what keeps
    // the label the client shows equal to the mechanism the server actually
    // charges for.
    if (isOwnGraveyard && hasRetrace(state, card)) {
        return {
            ...slim,
            legalActions: legalActionsFor(),
            castKind: "retrace",
        };
    }
    // CR 702.133a — a jump-start card: its printed mana cost plus a discard.
    // After retrace, matching `locateCastSource`.
    if (isOwnGraveyard && hasJumpStart(card)) {
        return {
            ...slim,
            legalActions: legalActionsFor(),
            castKind: "jump-start",
        };
    }
    // CR 305.1-analog — a LAND sitting in the viewer's own graveyard while
    // `canPlayLandsFromGraveyard` holds (re-derived live from the battlefield
    // every projection, so the affordance disappears the instant the granting
    // source leaves play, no stale flag). No `castKind`: this is a "play", not
    // a keyword cast.
    if (
        isOwnGraveyard &&
        card.types.includes("Land") &&
        (graveyardLandPlayable ||
            // CR 702.187c — the land's own costless mayhem, this turn.
            mayhemLandPlayPermitted(state, player, card))
    ) {
        return { ...slim, legalActions: legalActionsFor() };
    }
    return slim;
}

/** CR 305.1-analog (Courser of Kruphix) — the affordance bundle to attach to
 *  the viewer's OWN library top when they currently hold a play/cast-from-top
 *  permission covering it, or `undefined` when the affordance doesn't apply at
 *  all. `legalActions` is returned even when it is EMPTY: that still tells the
 *  client "this card is playable in principle, just not right now" (no land
 *  drop left, not your main phase), which is what renders the Play/Cast button
 *  DISABLED rather than absent — the same present-but-empty convention the
 *  graveyard land affordance uses.
 *
 *  Gated on `player.id === viewerId`: an opponent's library top can legitimately
 *  be known (the CR 401.5 reveal is symmetric — both seats see it) but is never
 *  playable by the viewer, so it must never carry an affordance. */
/** CR 709.3 (issue #3344) — stamp `printedCostCastUnavailable` onto a NON-hand
 *  cast affordance whose card has no printed cast at all: a SPLIT card, whose
 *  two halves are the whole cast menu ("a player chooses which half of a split
 *  card they are casting BEFORE putting it onto the stack", CR 709.3). Without
 *  it the client's picker renders a "Pay mana cost" row whose click is a
 *  guaranteed `announceCast` rejection — the affordance-that-cannot-be-taken
 *  shape every offering surface here exists to prevent.
 *
 *  Applied to the PROJECTED card rather than inside each zone's projector,
 *  because `projectGraveyardCard` alone has six returns and a seventh would
 *  forget: the same reason `enumerateCastMoves` stamps `castFromZone` once at
 *  its own exit. The HAND computes the flag inline because it carries a second,
 *  unrelated reason for it (CR 118.9b, a covering permission's mandatory free
 *  cast) — and a `cast-permission` is hand-only by construction
 *  (`collectCastPermissions`), so nothing is missing on this side.
 *
 *  The same exit stamps `flashSurchargeRequired` (CR 601.3c) for a cast from
 *  `castFromZone` by `casterId`, off the predicate `announceCast` charges on:
 *  without it the client surcharges the caster with no warning.
 *
 *  A no-op without a cast affordance: a cost hint on an uncastable card is
 *  noise, exactly as `phyrexianOptions` is gated on the hand card actually
 *  being castable. */
function withCastCostHints<
    T extends {
        legalActions?: CardAction[];
        printedCostCastUnavailable?: true;
        flashSurchargeRequired?: true;
    },
>(
    projected: T,
    card: CardInstanceState,
    state: GameState,
    casterId: string,
    castFromZone: CastFromZone
): T {
    if (!projected.legalActions?.includes("cast")) return projected;
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    return {
        ...projected,
        ...(offersPrintedCast(def ?? undefined)
            ? {}
            : { printedCostCastUnavailable: true as const }),
        ...(flashSurchargeRequired(state, casterId, card, castFromZone)
            ? { flashSurchargeRequired: true as const }
            : {}),
    };
}

function libraryTopAffordance(
    state: GameState,
    player: PlayerState,
    viewerId: string,
    allActions: boolean
): Omit<SlimLibraryCard, keyof SlimCardInstance> | undefined {
    if (player.id !== viewerId) return undefined;
    const top = player.library[0];
    if (!top) return undefined;
    // CR 305.1-analog / 601.3 (issue #2398) — the two halves of a
    // top-of-library permission are orthogonal fields on different cards
    // (Courser of Kruphix plays lands; Vizier of the Menagerie casts spells;
    // Bolas's Citadel does both), so the affordance exists when EITHER covers
    // the top card. `getLegalActions` then decides which action it actually
    // is — the two branches are mutually exclusive by card type (CR 305.9: a
    // land is played, never cast).
    const castable = isCastableLibraryTopSpell(state, player, top.id);
    if (!isPlayableLibraryTopLand(state, player, top.id) && !castable) {
        return undefined;
    }
    // CR 118.9-analog / 107.3b / 601.2b (issue #2398) — tell the client when
    // THIS cast's mana cost is replaced wholesale by the permission, so the
    // affordance suppresses the X dialog and the alternative-cost picker
    // instead of offering choices `announceCast` then rejects. Read live off
    // the grant, like every other field here — the flag disappears with the
    // granting permanent. Never set on the LAND half (a land is played, not
    // cast, CR 305.9), hence the `castable` gate. Read off the WHOLE card's
    // grant (issue #7205): a split card's halves may sit under different
    // grants, but its affordance opens the half picker regardless and each
    // half is priced per announcement server-side (`libraryTopCastGrant`).
    const replaced =
        castable &&
        libraryTopCastGrant(state, player, top)?.manaCostReplacement !==
            undefined;
    // CR 601.2b / 118.9 (issue #7525) — and when another covering grant
    // KEEPS the mana cost, the caster may decline the replacement: the picker
    // then offers "pay life" and "pay mana" side by side.
    const declinable =
        replaced &&
        libraryTopReplacementChoices(state, player, top, undefined).includes(
            true
        );
    // CR 601.3e (issue #7526) — the PRINTED cast is one announcement among
    // several off the top: under a Melek-shaped grant Giant Killer is castable
    // only as Chop Down, and under a creature-only grant a noncreature morph
    // card only face down. The picker then omits its "Pay mana cost" row,
    // exactly as for a split card (`withCastCostHints`).
    const printedUnlicensed =
        castable &&
        libraryTopAnnouncementChoices(state, player, top, undefined).length ===
            0;
    const projected = withCastCostHints(
        {
            legalActions: getLegalActions(state, player, top, allActions),
            ...(replaced ? { castManaCostReplaced: true as const } : {}),
            ...(declinable
                ? { castManaCostReplacementDeclinable: true as const }
                : {}),
        },
        top,
        state,
        player.id,
        "library"
    );
    return printedUnlicensed && projected.legalActions?.includes("cast")
        ? { ...projected, printedCostCastUnavailable: true as const }
        : projected;
}

/** Hydrate a granted ability instance with its template data for the wire. */
function hydrateGrantedAbility(
    instance: GrantedAbilityInstance
): PublicGrantedAbility {
    const cardDef = tryGetDefinition(instance.sourceCardId);
    const ability = cardDef?.activatedAbilities?.find(
        (a) => a.id === instance.abilityId
    );
    return {
        id: instance.id,
        sourceCardId: instance.sourceCardId,
        abilityId: instance.abilityId,
        oracleText: ability?.oracleText ?? "",
        cost: ability?.cost ?? {},
        useStack: ability?.useStack ?? false,
        manaProduced: ability?.manaProduced,
        duration: instance.duration,
    };
}

function hydrateGrantedAbilities(
    grants: GrantedAbilityInstance[] | undefined
): PublicGrantedAbility[] | undefined {
    if (!grants || grants.length === 0) return undefined;
    return grants.map(hydrateGrantedAbility);
}

/** Resolved peek/reveal exposure derived from the head pending choice, scoped
 *  to a single chooser. Shared by the public and full projections so both views
 *  open the same picker piles (CR 401.4 / 701.23). All fields are `undefined`
 *  when the chooser is not the head choice's player. */
interface ChoiceExposure {
    /** `search-library`: expose THIS player's whole library face-up (the
     *  searched zone's owner — `zoneOwnerId ?? playerId`, which is the chooser
     *  for a normal search and the controlled opponent for a Word of Command
     *  controlled cast, ADR 0037 / #580). */
    searchZoneOwner: string | undefined;
    /** A search narrowed to the library's top cards exposes only this many
     *  (CR 701.23f); `undefined` = the whole library. */
    searchTopCount: number | undefined;
    /** `reorder-library` / `draw-look-keep`: library owner whose top N is shown. */
    peekZoneOwner: string | undefined;
    /** Number of top cards to expose for the peek (0 when no peek). */
    peekCount: number;
    /** `reorder-library` only: the EXACT cards to reorder (the choice's
     *  `candidateIds`), when the card pins them. The reorder picker must show
     *  precisely these — a card may reorder cards that aren't the current top N
     *  (Drafna's Restoration moves cards graveyard → library bottom, then lets
     *  the player put them on top), so a blind top-N slice would surface the
     *  wrong cards. `undefined` for count-only reorders (Natural Selection) and
     *  every other peek kind, which fall back to the top-N slice. */
    peekCandidateIds: string[] | undefined;
    /** `reveal-hand`: hand owner whose hand is shown to the chooser. */
    revealZoneOwner: string | undefined;
    /** `choose-outside-game-card` (the CR 400.11b pick): the player whose
     *  outside-the-game candidates (`candidateIds`) are shown to the chooser
     *  on `outsideGamePeek`. The holder is hidden information (CR 400.11a —
     *  the sideboard): beyond this pick, only its owner ever sees it. */
    outsideGamePeekOwner: string | undefined;
    outsideGamePeekIds: string[] | undefined;
    /** ANY cross-player hand-zone pick (issue #1698, widened by #1719 review
     *  finding 1): hand owner whose hand is exposed, face-up, on the
     *  ORDINARY `hand` wire field (not `revealedHand` — that's
     *  `reveal-hand`'s dedicated look-only view field) to the chooser alone,
     *  for as long as this pick is head-of-queue. The discriminator is
     *  `zoneOwnerId !== playerId` (chooser ≠ hand owner) — NOT `kind`.
     *  "Look at target player's hand and choose a card from it"
     *  (`choose-hand-card`, Seer's Vision / Thoughtseize) and "look at that
     *  player's hand and choose N cards from it, that player discards them"
     *  (`discard-hand`, Mind Warp / Leshrac's Sigil — the CASTER, not the
     *  hand's owner, is the chooser) are the exact same "chooser must see a
     *  foreign zone" shape as search-library / reorder-library / pick-pile /
     *  reveal-hand above; gating on `kind` alone missed `discard-hand`
     *  entirely (both cards hung with no reachable UI). `reveal-hand` is
     *  deliberately EXCLUDED here — it already has its own dedicated
     *  exposure (`revealZoneOwner` → `revealedHand`) and its own modal
     *  (`RevealHandView`); folding it into this field too would double-expose
     *  it. This exposure is scoped independently of any OTHER visibility
     *  mechanism (an explicit `reveal` Op, or a continuous `revealsHand`
     *  static), which are incidental and, for a self-sacrificing source,
     *  provably gone by the time this exact choice is raised (`convex/game.ts`
     *  pays activation costs before the ability ever reaches the stack).
     *  NOTE (known narrowing, out of scope): this exposes the ZONE OWNER'S
     *  WHOLE hand even when the pick's `candidateIds`/`filter` narrows
     *  eligibility to a subset (e.g. Thoughtseize's nonland-only filter) —
     *  correct for every card shipped today (each looks at/reveals the
     *  entire hand before narrowing which cards are pickable), but would be
     *  wrong for a hypothetical future card whose Oracle text only reveals a
     *  FILTERED subset of the hand (e.g. "reveal the creature cards in their
     *  hand"). No behavior change here — flagged for whoever builds that
     *  card. */
    handPickZoneOwner: string | undefined;
}

/** The looked-at cards a peek/reorder picker renders: the pinned `candidateIds`
 *  (in their chosen order, wherever they sit in the library) when the choice
 *  supplies them, else the top `peekCount` cards. Shared by both projections so
 *  the picker pile is identical in the public and full views. */
function projectLibraryPeek(
    library: CardInstanceState[],
    peekCount: number,
    candidateIds: string[] | undefined
): SlimCardInstance[] {
    if (candidateIds) {
        const byId = new Map(library.map((c) => [c.id, c]));
        return candidateIds
            .map((id) => byId.get(id))
            .filter((c): c is CardInstanceState => c !== undefined)
            .map(slimCard);
    }
    return library.slice(0, peekCount).map(slimCard);
}

/** `value` once the game is over, else `undefined`: the end-of-game record
 *  (`GameState.lifeSeries`, `PlayerState.gameCounts`) is for the end-of-game
 *  screen only. */
function endOfGameOnly<T>(
    state: GameState,
    value: T | undefined
): T | undefined {
    return state.gameOver !== undefined ? value : undefined;
}

/** CR 400.11 — the outside-the-game holder is hidden information: the
 *  `...player` spread would otherwise carry it onto the wire whole, to every
 *  viewer. The public projection re-adds it for its owner alone. */
function withoutOutsideGame(
    player: PlayerState
): Omit<PlayerState, "outsideGame"> {
    const { outsideGame: _hidden, ...rest } = player;
    void _hidden;
    return rest;
}

/** CR 400.11b — the owner's outside-the-game pool with each card's
 *  `legalActions`, while they hold an outside-game play permission; else
 *  `undefined`. `getLegalActions` owns the legality (its outside-game
 *  branches), exactly as for a hand card. */
function projectOutsideGamePlayable(
    state: GameState,
    player: PlayerState,
    allActions: boolean
): SlimHandCard[] | undefined {
    if (outsideGamePlaysRemaining(state, player.id) <= 0) return undefined;
    const pool = outsideGamePool(player);
    if (pool.length === 0) return undefined;
    return pool.map((c) =>
        withCastCostHints(
            {
                ...slimCard(c),
                legalActions: getLegalActions(state, player, c, allActions),
            },
            c,
            state,
            player.id,
            "outsideGame"
        )
    );
}

/** The chooser's view of a pending CR 400.11b pick from outside the game: the
 *  candidates (in `candidateIds` order) that are still in the pool. */
function projectOutsideGamePeek(
    player: PlayerState,
    ownerId: string | undefined,
    candidateIds: string[] | undefined
): SlimCardInstance[] | undefined {
    if (ownerId === undefined || player.id !== ownerId) return undefined;
    const byId = new Map(outsideGamePool(player).map((c) => [c.id, c]));
    return (candidateIds ?? [])
        .map((id) => byId.get(id))
        .filter((c): c is CardInstanceState => c !== undefined)
        .map(slimCard);
}

/** Computes the peek/reveal exposure for the chooser `chooserId` from the head
 *  pending choice. Returns all-`undefined` when `chooserId` is not the chooser
 *  of an exposing choice. Centralizes the head-inspection so the public and
 *  full projections stay in lockstep (#239, #262). */
function computeChoiceExposure(
    state: GameState,
    chooserId: string | undefined
): ChoiceExposure {
    const head = state.pendingChoices?.[0];
    const isChooser = head !== undefined && head.playerId === chooserId;

    // CR 401.4 / 701.23: search-library exposes the SEARCHED library to the
    // chooser. The searched zone's owner is `zoneOwnerId ?? playerId` — for a
    // normal Demonic Tutor that's the chooser's own library, but for a
    // controlled cast (Word of Command, ADR 0037 / #580) the chooser is the
    // Acting Player while the library belongs to the controlled opponent, so the
    // exposed pile must follow `zoneOwnerId`, NOT `playerId`.
    const searchZoneOwner =
        isChooser && head.kind === "search-library" && head.zone === "library"
            ? (head.zoneOwnerId ?? head.playerId)
            : undefined;
    const searchTopCount =
        searchZoneOwner === undefined ? undefined : head?.searchTopCount;

    // CR 401.4: reorder-library exposes the top N cards of the zone owner's
    // library to the chooser so the UI can render them for reordering;
    // draw-look-keep (Aladdin's Lamp) exposes the looked-at top X so the
    // chooser can pick the one to keep.
    const exposeLibraryPeek =
        isChooser &&
        (head.kind === "reorder-library" ||
            head.kind === "draw-look-keep" ||
            // order-top (scry/surveil/ponder drag picker, #942) — exposes the
            // looked-at top N (`candidateIds`) so the picker can render them.
            head.kind === "order-top" ||
            // look-distribute (Impulse / Stock Up / Thassa's Oracle) — same
            // top-N peek, rendered by the unified KEEP/BOTTOM drag picker
            // (KEEP lands in hand or on the library top per
            // `PendingChoice.keepTo`, issue #2070 — the peek itself doesn't
            // care which).
            head.kind === "look-distribute" ||
            // divide-piles (Fact or Fiction, ADR 0053) — the DIVIDER separates
            // the revealed cards of the library owner's library into two piles.
            // Only the LIBRARY-zone divide is hidden (battlefield / graveyard
            // divides are already public); expose exactly the divided
            // `candidateIds` face-up so the pile picker can render them.
            head.kind === "divide-piles" ||
            // choose-library-card (Intuition, issue #3205) — pick one of the
            // cards a preceding step REVEALED (CR 701.20a). It exposes exactly
            // its `candidateIds`, never the whole library: the zone stays
            // hidden (CR 400.2) and only the revealed cards became public, so
            // this rides `libraryPeek` rather than the `librarySearch` channel
            // `search-library` uses. The chooser may be a FOREIGN player
            // ("Target opponent chooses one") — `peekZoneOwner` below already
            // follows `zoneOwnerId`, so the exposed pile is the LIBRARY
            // owner's, projected into the CHOOSER's view.
            head.kind === "choose-library-card" ||
            // meld-arrange (CR 713.8a, ADR 0161) — the owner arranges the
            // two cards of a melded permanent they just put into their
            // library; they saw both cards go, and only those two are shown.
            head.kind === "meld-arrange") &&
        head.zone === "library";
    // reorder-library shows `count` cards; draw-look-keep and
    // order-top show all the looked-at cards named in `candidateIds`.
    const peekCount = !exposeLibraryPeek
        ? 0
        : head.kind === "reorder-library"
          ? getPendingChoiceMax(head.count)
          : (head.candidateIds?.length ?? 0);
    const peekZoneOwner = exposeLibraryPeek
        ? (head.zoneOwnerId ?? head.playerId)
        : undefined;
    // A pinned `reorder-library` / `divide-piles` exposes exactly its
    // `candidateIds` (they may sit anywhere in the library), not a blind top-N
    // slice.
    const peekCandidateIds =
        exposeLibraryPeek &&
        (head.kind === "reorder-library" ||
            head.kind === "divide-piles" ||
            // choose-library-card (issue #3205) — the revealed cards were
            // found by a SEARCH, so they sit wherever they sat in the library,
            // not in a top-N window. Pinned like the two kinds above.
            head.kind === "choose-library-card" ||
            head.kind === "meld-arrange")
            ? head.candidateIds
            : undefined;

    // pick-pile (Fact or Fiction step 2, ADR 0053) — the CHOOSER sees both
    // completed piles face-up before picking. The pile cards still sit in the
    // library owner's library (the zone moves run only after the pick), so
    // expose exactly pileA∪pileB from whichever library holds them. When the
    // piles are public (battlefield / graveyard divides) no library holds them
    // and no exposure is needed.
    let pickPeekOwner: string | undefined;
    let pickPeekIds: string[] | undefined;
    if (isChooser && head.kind === "pick-pile") {
        const ids = [...(head.pileA ?? []), ...(head.pileB ?? [])];
        if (ids.length > 0) {
            const owner = state.players.find((p) =>
                p.library.some((c) => c.id === ids[0])
            );
            if (owner) {
                pickPeekOwner = owner.id;
                pickPeekIds = ids;
            }
        }
    }

    // CR 401.4: reveal-hand exposes the zone owner's hand to the chooser.
    const exposeRevealHand =
        isChooser && head.kind === "reveal-hand" && head.zone === "hand";
    const revealZoneOwner = exposeRevealHand
        ? (head.zoneOwnerId ?? head.playerId)
        : undefined;

    // CR 401.4 (issue #1698, generalized by #1719 review finding 1) — ANY
    // hand-zone pick whose chooser differs from the hand's owner exposes that
    // owner's hand on the ordinary `hand` field (see `handPickZoneOwner` doc
    // above). Deliberately its OWN check, not folded into
    // `exposeRevealHand`/`revealZoneOwner`: those feed the `revealedHand`
    // field, which `RevealHandView` gates strictly on `kind === "reveal-hand"`
    // — reusing them here would leak an unused-but-populated field into the
    // wire for every cross-player hand pick without helping `HandCardPick`,
    // which reads `hand`, not `revealedHand`. The discriminator is
    // "chooser ≠ zone owner", NOT `kind` — the original #1698 fix keyed on
    // `kind === "choose-hand-card"` and missed the identical `discard-hand`
    // shape (Mind Warp, Leshrac's Sigil: the caster picks which of the
    // TARGET's cards get discarded). `reveal-hand` is excluded on purpose —
    // it already owns its own dedicated exposure/modal (see doc above).
    const exposeHandPick =
        isChooser &&
        head.kind !== "reveal-hand" &&
        head.zone === "hand" &&
        head.zoneOwnerId !== undefined &&
        head.zoneOwnerId !== head.playerId;
    const handPickZoneOwner = exposeHandPick ? head.zoneOwnerId : undefined;

    // The CR 400.11b pick shows its CHOOSER the matching cards they
    // own from outside the game, and nothing else of the holder.
    const exposeOutsideGame =
        isChooser && head.kind === "choose-outside-game-card";

    return {
        outsideGamePeekOwner: exposeOutsideGame
            ? (head.zoneOwnerId ?? head.playerId)
            : undefined,
        outsideGamePeekIds: exposeOutsideGame ? head.candidateIds : undefined,
        searchZoneOwner,
        searchTopCount,
        peekZoneOwner: pickPeekOwner ?? peekZoneOwner,
        peekCount: pickPeekIds ? pickPeekIds.length : peekCount,
        peekCandidateIds: pickPeekIds ?? peekCandidateIds,
        revealZoneOwner,
        handPickZoneOwner,
    };
}

/** Player ids whose hand is projected face-up to their opponents by a
 *  continuous "plays with hand revealed" static (CR 702-adjacent — Zur's
 *  Weirding, Enduring Renewal; issue #735). Scans every battlefield permanent
 *  for a `revealsHand` flag: `"controller"` reveals that permanent's
 *  controller's hand (permanents live in their controller's battlefield array,
 *  so the array owner IS the controller); `"all-players"` reveals every
 *  player's hand; `"opponents"` (issue #1104, Seer's Vision) reveals every
 *  OTHER player's hand — the flipped-polarity mirror of `"controller"`, not a
 *  new mechanism (2-player games have exactly one "other" player, so this
 *  reveals precisely the controller's one opponent). Read live from the
 *  battlefield so the reveal ends the instant the source leaves play — no
 *  stale flag, no `GameState` field. */
function computeHandRevealedPlayers(state: GameState): Set<string> {
    const revealed = new Set<string>();
    for (const player of state.players) {
        for (const card of player.battlefield) {
            // CR 613.1f — a source that lost its abilities reveals nothing.
            const scope = liveStaticDefinition(card)?.revealsHand;
            if (!scope) continue;
            if (scope === "all-players") {
                // Maximal reveal — every hand is exposed; nothing more to add.
                for (const p of state.players) revealed.add(p.id);
                return revealed;
            }
            if (scope === "opponents") {
                for (const p of state.players) {
                    if (p.id !== player.id) revealed.add(p.id);
                }
                continue;
            }
            revealed.add(player.id);
        }
    }
    return revealed;
}

/**
 * Projects GameState into the public view: viewer's own hand has slim cards + legalActions,
 * opponent's hand is an array of nulls of equal length, libraries are reduced to { count }.
 */
/** May `viewerId` act for the chooser of `choice`? The SAME predicate the
 *  board uses to render a choice as actionable (`isChooser` in
 *  `<PendingChoicePrompt>`: the rendered seat is the chooser). It holds in a
 *  solo game too, where one user drives both seats: the projection's viewer
 *  there is `computeSoloViewerId`, which follows the HEAD choice's chooser,
 *  so the seat that owes a private choice is always the seat it is projected
 *  to — the board and this filter never disagree about who may answer. */
export function viewerMayActForChooser(
    choice: Pick<PendingChoice, "playerId">,
    viewerId: string
): boolean {
    return choice.playerId === viewerId;
}

/** Whether `choice` reaches `viewerId`'s projection at all: every choice
 *  does, except a PRIVATE CHOICE (`privateToChooser`) the viewer cannot act
 *  for. */
export function choiceVisibleTo(
    choice: Pick<PendingChoice, "playerId" | "privateToChooser">,
    viewerId: string
): boolean {
    return !choice.privateToChooser || viewerMayActForChooser(choice, viewerId);
}

/** CR 616.1 (ADR 0190) — a `replacement-order` choice reaches the
 *  non-chooser as the pause and the event (`prompt`) only: the option list
 *  is the chooser's to act on, and the ledger key names the unit's events by
 *  instance id. The producer already never names a face-down permanent in
 *  either (CR 708.2), so the chooser's copy hides nothing from them. */
export function redactReplacementOrderFor<C extends PendingChoice>(
    choice: C,
    viewerId: string
): C {
    if (
        choice.kind !== "replacement-order" ||
        viewerMayActForChooser(choice, viewerId)
    )
        return choice;
    return { ...choice, options: undefined, replacementOrder: undefined };
}

/** An emptied list as `undefined`, so a field the projection filtered to
 *  nothing stays absent on the wire. */
function nonEmpty<T>(list: T[] | undefined): T[] | undefined {
    return list && list.length > 0 ? list : undefined;
}

/** Issue #8956 — strip the chooser-only library names for any other viewer. */
function projectChoiceAnnouncement(
    notice: ChoiceAnnouncement | undefined,
    knowers: readonly string[]
): ChoiceAnnouncement | undefined {
    if (!notice || knowers.includes(notice.chooserId)) return notice;
    const stripped = { ...notice };
    delete stripped.chooserNames;
    return stripped;
}

/** Stamps `manaAutoTappable` on the head choice for its chooser. Only the head
 *  can be answered, and only its chooser answers it. */
function withMayPayAutoTap(
    state: GameState,
    choice: PendingChoice,
    viewerId: string
): PublicPendingChoice {
    return choice === state.pendingChoices?.[0] &&
        viewerMayActForChooser(choice, viewerId) &&
        mayPayManaAutoTappable(state, choice)
        ? { ...choice, manaAutoTappable: true }
        : choice;
}

/** Stamps `offBoardCandidates` on a source pick that has any. */
function withOffBoardSources(
    state: GameState,
    choice: PublicPendingChoice
): PublicPendingChoice {
    if (choice.kind !== "pick-source" || !choice.candidateIds) return choice;
    const offBoardCandidates = offBoardSourceCandidates(
        state,
        choice.candidateIds
    );
    return offBoardCandidates.length > 0
        ? { ...choice, offBoardCandidates }
        : choice;
}

export function projectPublicState(
    state: GameState,
    seq: number,
    viewerId: string,
    allActions: boolean = false,
    /** CR 724.4 (ADR 0181) — the seats whose hidden GAME information the
     *  requester sees besides the viewer seat's: while one player controls
     *  another, "information about an object in the game [that] would be
     *  visible to the player being controlled" is visible to both — the hand,
     *  face-down permanents and spells, cards known in a library or in exile.
     *  Computed by the caller, which alone knows who is asking
     *  (`informationSeatsFor`); empty for every ordinary view. */
    informationSeats: readonly string[] = [],
    /** The seat of the player actually asking. Differs from `viewerId` in one
     *  case: a controller viewing the seat they control (`computeViewerSeat`).
     *  CR 724.4 — "information about cards outside the game [that] would be
     *  visible to the player being controlled … is visible only to that
     *  player, not the controller": the outside-the-game holder and a Wish
     *  pick's candidates are gated on THIS id, never on a borrowed
     *  `viewerId`. */
    requesterId: string = viewerId
): PublicGameState {
    const knowers = [viewerId, ...informationSeats];
    const borrowedView = requesterId !== viewerId;
    // CR 401.4 / 701.23: while the viewer is the chooser of an active
    // search-library / reorder-library / draw-look-keep / reveal-hand
    // choice, expose the looked-at zone face-up so the UI can render its picker
    // pile.
    // CR 724.4 — what an information seat's player would see is visible to
    // the requester too, so a chooser among the information seats exposes
    // its looked-at cards here as the viewer's own would. Information about
    // cards OUTSIDE the game stays the chooser's alone: that exposure is
    // taken only when the viewer itself is the chooser.
    const exposureSeat =
        knowers.find((id) => state.pendingChoices?.[0]?.playerId === id) ??
        viewerId;
    const exposure = computeChoiceExposure(state, exposureSeat);
    const {
        searchZoneOwner,
        searchTopCount,
        peekZoneOwner,
        peekCount,
        peekCandidateIds,
        revealZoneOwner,
        handPickZoneOwner,
    } = exposure;
    const outsideGamePeekOwner =
        exposureSeat === viewerId ? exposure.outsideGamePeekOwner : undefined;
    const outsideGamePeekIds =
        exposureSeat === viewerId ? exposure.outsideGamePeekIds : undefined;
    // Exiled-card → holding-permanent links (mechanism-agnostic), so the client
    // pins each exiled card to its permanent (Arena treatment).
    const exileAssoc = buildExileAssociation(state);

    // CR 702-adjacent (issue #735) — players forced to play with their hands
    // revealed; their hand identities cross the wire to opponents (below).
    const handRevealedPlayers = computeHandRevealedPlayers(state);

    // CR 613 (ADR 0082, PRD #2064 S5) — every battlefield permanent's
    // characteristics, DERIVED from `state.continuousEffects` once for the whole
    // board, so the wire carries a read of the registry rather than the
    // materialised fields the syncs cache on each instance. Those fields are
    // what S6 deletes; a projection still reading them would ship nothing the
    // day they go, and the client-side engine run (ADR 0074) would silently
    // lose every granted and every removed keyword. The registry itself rides
    // the `...state` spread below, so a client derivation has the same input.
    const characteristics = deriveWireCharacteristics(state);

    // CR 401.5 (issue #1095) — players playing with the top card of their
    // library revealed (Goblin Spy). Derived live off the battlefield, once per
    // projection; the top card then crosses the wire to BOTH seats (below).
    const libraryTopRevealedPlayers = computeLibraryTopRevealedPlayers(state);
    // CR 401.5 (issue #2398) — players who may LOOK at their own library top
    // (Bolas's Citadel). Same live battlefield derivation as the reveal above,
    // but ASYMMETRIC: the card crosses the wire only to its own controller, so
    // this set is intersected with the viewer below rather than merged into
    // the reveal set. A player in both is simply revealed.
    const libraryTopLookedAtPlayers = computeLibraryTopLookedAtPlayers(state);

    // CR 602.2b / 601.2g (issue #10370) — the viewer's activation mana probe,
    // one lazy census for every ability this projection asks about.
    const viewerPlayer = state.players.find((p) => p.id === viewerId);
    const manaProbe = viewerPlayer
        ? activationManaProbe(state, viewerPlayer)
        : undefined;
    const unaffordableOnBattlefield = (
        c: CardInstanceState
    ): string[] | undefined => {
        if (!manaProbe) return undefined;
        // CR 602.1a — the viewer activates its own permanents'
        // abilities, and on another player's only the ones open to it.
        const own = c.controllerId === viewerId;
        const abilities = getEffectiveActivatedAbilities(c)
            .map(({ ability }) => ability)
            .filter(
                (a) =>
                    own ||
                    a.activatableByAnyPlayer ||
                    a.activatableByOpponentsOnly ||
                    a.activatableByEnchantedController
            );
        return unaffordableAbilityIds(manaProbe, c, abilities);
    };

    const players = state.players.map((player): PublicPlayer => {
        const librarySearch =
            player.id === searchZoneOwner
                ? player.library.slice(0, searchTopCount).map(slimCard)
                : undefined;
        const libraryPeek =
            peekZoneOwner !== undefined && player.id === peekZoneOwner
                ? projectLibraryPeek(
                      player.library,
                      peekCount,
                      peekCandidateIds
                  )
                : undefined;
        const revealedHand =
            revealZoneOwner !== undefined && player.id === revealZoneOwner
                ? player.hand.map(slimCard)
                : undefined;
        // CR 305.1-analog — read live off THIS player's battlefield once per
        // projection (Icetill Explorer, issue #1190); passed into every
        // graveyard card below instead of re-scanning per card.
        const graveyardLandPlayable = canPlayLandsFromGraveyard(state, player);
        const common = {
            ...withoutOutsideGame(player),
            // The end-of-game counts cross the wire once the game is over,
            // never during it (`gre/gameRecord.ts`).
            gameCounts: endOfGameOnly(state, player.gameCounts),
            // CR 702.34 / 702.138 / 305.1-analog — the viewer's own graveyard
            // cards carry `legalActions` when they have a Flashback cost, an
            // Escape cost, or (for a LAND) an active play-from-graveyard
            // permission, so the client can offer + gate the affordance (the
            // board never sees the GRE).
            graveyard: player.graveyard.map((c) =>
                withCastCostHints(
                    projectGraveyardCard(
                        state,
                        player,
                        c,
                        player.id === viewerId,
                        () => getLegalActions(state, player, c, allActions),
                        graveyardLandPlayable
                    ),
                    c,
                    state,
                    player.id,
                    "graveyard"
                )
            ),
            // ADR 0026 — face-down exile (impulse-draw) is gated per-viewer by
            // `knownTo`; ordinary face-up exile is public to all.
            exile: player.exile.map((c) =>
                withCastCostHints(
                    projectExileCard(c, viewerId, {
                        knowers,
                        castPermitted: exileCastPermitted(state, c, viewerId),
                        routeFor: () => ({
                            choice: exileCastRouteChoice(state, c, viewerId),
                            ridesGrant: exileCastRidesGrant(state, c, viewerId),
                        }),
                        // CR 601.3 (issue #1156) — `casterId` disambiguates a
                        // CROSS-PLAYER grant (Robber of the Rich, Dauthi
                        // Voidwalker): the card lives in `player`'s exile, but
                        // the caster may be a DIFFERENT player, whose
                        // priority/mana/targets must gate the "cast" affordance,
                        // not this zone owner's. Only asked once `castPermitted`
                        // holds, which makes the viewer that caster.
                        legalActionsFor: () =>
                            getLegalActions(
                                state,
                                player,
                                c,
                                allActions,
                                viewerId
                            ),
                        exiledByPermanentId: exileAssoc.get(c.id),
                        linkedExilePlayBy: linkedExilePlayHolder(state, c),
                    }),
                    c,
                    state,
                    viewerId,
                    "exile"
                )
            ),
            battlefield: player.battlefield.map((c) =>
                projectBattlefieldCard(
                    c,
                    viewerId,
                    state,
                    characteristics.get(c.id),
                    knowers,
                    unaffordableOnBattlefield(c)
                )
            ),
            // ADR 0026 — sparse library: only cards the viewer knows
            // (`viewer ∈ knownTo`) cross the wire, each at its top-relative
            // index. Raw `knownTo` is never emitted. The owner does NOT
            // auto-know their own order — gating is purely by `knownTo`,
            // PLUS the CR 401.5 continuous top reveal (issue #1095), which is
            // symmetric: every viewer sees the top card, nobody sees more.
            library: projectLibrary(
                player.library,
                viewerId,
                libraryTopRevealedPlayers.has(player.id) ||
                    (knowers.includes(player.id) &&
                        libraryTopLookedAtPlayers.has(player.id)),
                libraryTopAffordance(state, player, viewerId, allActions),
                knowers
            ),
            librarySearch,
            libraryPeek,
            revealedHand,
            // CR 724.4 — never through a borrowed view: a controller answers
            // the controlled player's Wish without seeing what it could fetch.
            outsideGamePeek: projectOutsideGamePeek(
                player,
                borrowedView ? undefined : outsideGamePeekOwner,
                borrowedView ? undefined : outsideGamePeekIds
            ),
            // CR 400.11a — a player knows their own sideboard: the holder
            // crosses the wire to its OWNER only (the Bot's search needs it
            // to value a Wish at all), never to anyone else — the player
            // asking, not the seat they view (CR 724.4).
            outsideGame:
                player.id === requesterId && player.outsideGame?.length
                    ? player.outsideGame.map(slimCard)
                    : undefined,
            outsideGamePlayable:
                player.id === requesterId && !borrowedView
                    ? projectOutsideGamePlayable(state, player, allActions)
                    : undefined,
            grantedAbilities: hydrateGrantedAbilities(player.grantedAbilities),
            // CR 702.139c (ADR 0064) — the companion slot is revealed to BOTH
            // players; only the viewer's own slot carries the `canSummon`
            // affordance (mirrors every other viewer-scoped legality field).
            companion: player.companion
                ? {
                      instance: slimCard(player.companion.instance),
                      used: player.companion.used,
                      ...(player.id === viewerId
                          ? {
                                canSummon: canSummonCompanion(state, player),
                            }
                          : {}),
                  }
                : undefined,
        };
        if (player.id === viewerId) {
            return {
                ...common,
                hand: player.hand.map((card): SlimHandCard | null => {
                    // CR 400.2 (issue #3452) — a card with NO identity, the
                    // shape a `hiddenHand` scenario seeds and the search's own
                    // hidden-hand placeholder. It is nulled for its OWN
                    // controller too, because there is no identity to show
                    // anyone: the client renders the same back it renders for
                    // an opponent's hand, and no client `getDefinition` is
                    // reached for an id the registry cannot resolve (the crash
                    // class issue #2347 fixed for Manual hands). The slot, and
                    // so the hand SIZE, is preserved.
                    if (
                        (card.card as { id?: string }).id ===
                        PLACEHOLDER_CARD_ID
                    ) {
                        return null;
                    }
                    const legalActions = getLegalActions(
                        state,
                        player,
                        card,
                        allActions
                    );
                    // CR 107.4f — surface the Phyrexian mana-vs-life split
                    // choices to the caster's own client, but only for a
                    // castable card with a REAL branch (≥ 2 affordable
                    // `lifePips` values). A degenerate zero-branch cost carries
                    // no field (the engine auto-resolves it, no prompt).
                    const rawCost = legalActions.includes("cast")
                        ? getInstanceManaCost(card)
                        : undefined;
                    // `phyrexianLifePipOptions` self-guards (returns [] for a
                    // non-Phyrexian cost), so this is O(1) for ordinary cards.
                    // `state` is forwarded (issue #1757) so a board-dependent
                    // mana source (Mox Opal's Metalcraft) is visible to this
                    // picker exactly like it is to `solvePhyrexianSplit`'s
                    // auto-resolve — otherwise the picker could under-offer a
                    // life-pip branch the real board actually affords.
                    const phyrexianOptions = rawCost
                        ? phyrexianLifePipOptions(
                              player,
                              card,
                              rawCost,
                              undefined,
                              state
                          )
                        : [];
                    // CR 602.2b (issue #10370) — the hand-activated
                    // abilities (Cycling) whose mana the viewer can't fund.
                    const handUnaffordable = manaProbe
                        ? unaffordableAbilityIds(
                              manaProbe,
                              card,
                              (
                                  tryGetDefinition(
                                      (card.card as { id?: string }).id ?? ""
                                  )?.activatedAbilities ?? []
                              ).filter((a) => a.activateFromHand)
                          )
                        : undefined;
                    return {
                        ...slimCard(card),
                        legalActions,
                        ...(handUnaffordable
                            ? { unaffordableAbilityIds: handUnaffordable }
                            : {}),
                        // ADR 0026 — eye icon: any non-owner knows this card.
                        ...(hasNonOwnerKnower(card)
                            ? { seenByOpponent: true }
                            : {}),
                        ...(phyrexianOptions.length >= 2
                            ? { phyrexianOptions }
                            : {}),
                        // CR 601.3c — surface the MANDATORY conditional-flash
                        // surcharge to the caster's own client, and only when
                        // the cast is actually castable and actually owes it.
                        // Gated on `legalActions.includes("cast")` for the
                        // same reason `phyrexianOptions` is: a cost hint on an
                        // uncastable card is noise.
                        ...(legalActions.includes("cast") &&
                        flashSurchargeRequired(state, player.id, card)
                            ? { flashSurchargeRequired: true as const }
                            : {}),
                        // CR 601.3c / 118.9b (issue #3280) — the printed-cost
                        // cast is off the table when a board permission is the
                        // only thing licensing this cast right now. Same gate
                        // and same hand-only scope as the surcharge above
                        // (`castPermissionRequiredFor` is hand-only by
                        // construction — it returns `false` for every other
                        // `castFromZone`), so the picker can drop its
                        // "Pay mana cost" row instead of offering a click the
                        // mutation is guaranteed to refuse.
                        //
                        // CR 709.3 (ADR 0121) — and it is off the table
                        // outright for a SPLIT card: "a player chooses which
                        // half of a split card they are casting BEFORE putting
                        // it onto the stack", so its CR 709.4b summed cost is
                        // a characteristic in a zone and never a price. Same
                        // flag, because the picker's question is the same one
                        // ("is 'Pay mana cost' a row?") and a second field
                        // would be a second thing to forget.
                        ...(legalActions.includes("cast") &&
                        (castPermissionRequiredFor(state, player.id, card) ||
                            !offersPrintedCast(
                                tryGetDefinition(
                                    (card.card as { id?: string }).id ?? ""
                                ) ?? undefined
                            ))
                            ? { printedCostCastUnavailable: true as const }
                            : {}),
                        ...(canPlot(state, player, card)
                            ? { canPlot: true as const }
                            : {}),
                        ...(canForetell(state, player, card)
                            ? { canForetell: true as const }
                            : {}),
                        ...(canSuspend(state, player, card)
                            ? { canSuspend: true as const }
                            : {}),
                    };
                }),
            };
        }
        // ADR 0026 — opponent hand: known slots carry identity, the rest stay
        // null. Length is preserved so the back-count is unchanged. Issue #735 —
        // a player forced to play with their hand revealed exposes EVERY hand
        // card's identity to opponents (a maximal, continuous form of the
        // per-card `knownTo` reveal).
        const handRevealed = handRevealedPlayers.has(player.id);
        // issue #1698 — a hand pick of ANY kind (`choose-hand-card`,
        // `discard-hand`, …) anchored on THIS player's hand exposes it
        // face-up to the chooser ALONE for exactly as long as the choice is
        // head-of-queue (`handPickZoneOwner`, gated above on the viewer or
        // an information seat being that choice's chooser). The gate keys on
        // chooser≠owner, NOT on `kind` — keying on kind is what let Mind Warp
        // and Leshrac's Sigil (`discard-hand`) hang. `reveal-hand` is the one
        // deliberate exclusion: it has its own `revealedHand` path — independent of
        // `handRevealed`/`knownTo`, which stay whatever incidental mechanism
        // (a continuous static, an explicit prior `reveal`) put them there.
        const handPickExposed = player.id === handPickZoneOwner;
        return {
            ...common,
            hand: player.hand.map((card): SlimHandCard | null =>
                // CR 724.4 — a controlled player's hand is visible to the
                // player controlling them, and theirs stays visible to them
                // while they view the controlled seat.
                informationSeats.includes(player.id) ||
                handRevealed ||
                handPickExposed ||
                card.knownTo?.some((id) => knowers.includes(id))
                    ? { ...slimCard(card), legalActions: [] }
                    : null
            ),
        };
    });

    let withheldIds: ReadonlySet<string> | undefined;
    const withheld = () => (withheldIds ??= withheldCardIds(state, players));

    // The wire form: a `$`-led key is refused by Convex as a query value
    // (`gre/reservedFieldNames.ts`); `projectedToGameState` reads it back.
    return escapeReservedFieldNames({
        ...state,
        seq,
        players,
        // CR 400.2 — the announcement window's record names library cards by
        // instance id, which a hidden zone never ships; the reveal it gates is
        // already applied to `players[].library` above (CR 401.5).
        announcementLibraryTops: undefined,
        // CR 616.1 (ADR 0190) — a choice answer suspended on its
        // replacement-order choices keeps the answered choice off the queue;
        // it crosses the wire only through `pendingChoices`' own redaction,
        // so the kept copy never ships.
        ...(state.suspendedCostPayment?.answeredChoice
            ? {
                  suspendedCostPayment: {
                      ...state.suspendedCostPayment,
                      answeredChoice: undefined,
                  },
              }
            : {}),
        // The end-of-game life series, once the game is over: until then a
        // reader skips its companion on the writer's proof
        // (`publicViewNeedsLifeSeries`), which holds because of this gate.
        lifeSeries: endOfGameOnly(state, state.lifeSeries),
        stack: state.stack.map((item) =>
            projectStackItem(item, withheld, viewerId, knowers, state)
        ),
        // CR 603.3b / ADR 0058 — the off-stack simultaneous-trigger batch is
        // public (the triggers are going on the stack); slim it like `stack` so
        // the ordering picker can render card art without the raw `...state`
        // spread leaking fat card defs.
        //
        // CR 708.2 (issue #2705) — projected through `projectStackItem`, not
        // `slimCard`, because a trigger CAN be a face-down object: a granted
        // trigger (`grantedTriggeredAbilities`, layer 6) survives
        // `turnFaceDown`'s layer replay, and `buildTriggerItem` spreads
        // `...self`, so a batch item inherits `faceDown` / `faceDownOf` from
        // the face-down permanent that is its source. A bare `slimCard` sent
        // that permanent's real card id straight to the opponent.
        pendingTriggerBatch: state.pendingTriggerBatch?.map((i) =>
            projectStackItem(i, withheld, viewerId, knowers, state)
        ),
        // CR 702.50a — an epic trigger's spell is a full stack item; the raw
        // spread would ship its fat card def.
        ...(state.delayedTriggers
            ? {
                  delayedTriggers: state.delayedTriggers.map((t) =>
                      t.spellToCopy
                          ? {
                                ...t,
                                spellToCopy: projectStackItem(
                                    t.spellToCopy,
                                    withheld,
                                    viewerId
                                ),
                            }
                          : t
                  ),
              }
            : {}),
        // CR 702.26 — phased-out permanents are public (set aside face-up), so
        // project them for the wire (the raw `...state` spread would leak the
        // fat card defs). Per-card face-down hiding still applies via
        // `projectBattlefieldCard`.
        phasedOut: state.phasedOut?.map((b) => ({
            ...b,
            cards: b.cards.map((c) =>
                projectBattlefieldCard(
                    c,
                    viewerId,
                    undefined,
                    undefined,
                    knowers
                )
            ),
        })),
        // Reveal dialog — each viewer sees only the notifications addressed to
        // them (a private look never leaks to the other seat). Dropped entirely
        // when none apply so the field stays absent on the wire.
        pendingReveals: state.pendingReveals?.filter((r) =>
            r.audience.some((id) => knowers.includes(id))
        ),
        // PRD #11621 § A — this save's Feedback Events. Every field is
        // public (ids already on the board, amounts, zones; never a card's
        // identity), so every seat gets the same list, rebuilt field by field.
        feedbackEvents: projectFeedbackEvents(state.feedbackEvents),
        feedbackDraft: undefined,
        // Issue #8956 — the names of the cards left in the library are the
        // chooser's alone (CR 401.2); every seat keeps the counts.
        lastChoiceAnnouncement: projectChoiceAnnouncement(
            state.lastChoiceAnnouncement,
            knowers
        ),
        // CR 400.11a — a Wish pick's allow-list counts the matching cards in
        // its owner's sideboard: hidden information, so a viewer who is not
        // the chooser gets the pick without it.
        // CR 400.2 / 701.23a (issue #6475) — a distinct search's key table
        // names every pickable library card, hidden information: only the
        // searching player receives it. So with the allow-list of a search
        // narrowed to the top cards (CR 701.23f): it names a library's top run.
        //
        // A PRIVATE CHOICE (`privateToChooser` — the Miracle reveal window,
        // CR 702.94a) is dropped outright for a viewer who cannot act for its
        // chooser: its existence is the leak. Dropped, never emptied, so the
        // field stays absent when nothing else is queued.
        pendingChoices: nonEmpty(
            state.pendingChoices
                ?.filter((c) => choiceVisibleTo(c, viewerId))
                .map((c) => withMayPayAutoTap(state, c, viewerId))
                .map((c) => withOffBoardSources(state, c))
                .map((c) =>
                    c.kind === "choose-outside-game-card" &&
                    c.playerId !== viewerId
                        ? { ...c, candidateIds: undefined }
                        : c.distinctKeys && c.playerId !== viewerId
                          ? {
                                ...c,
                                distinctKeys: undefined,
                                ...(c.searchTopCount !== undefined
                                    ? { candidateIds: undefined }
                                    : {}),
                            }
                          : c.searchTopCount !== undefined &&
                              c.playerId !== viewerId
                            ? { ...c, candidateIds: undefined }
                            : c
                )
                .map((c) => redactReplacementOrderFor(c, viewerId))
        ),
        // CR 613 (ADR 0082, PRD #2064 S5) — the Continuous Effects Registry
        // crosses the wire. It is PUBLIC by construction: every entry describes
        // a characteristic-changing effect applying to objects in public zones,
        // which is exactly what the projected characteristics above already
        // state; nothing here is knowledge a viewer does not already hold.
        //
        // Restated explicitly rather than left to the `...state` spread above,
        // which already carries it: the client-side engine run (ADR 0074 —
        // `src/lib/ai/state-adapter.ts`, `src/lib/effective-stats.ts`) is
        // DEFINED against this field, and a field nothing names is a field the
        // next `Omit` on `PublicGameState` silently removes. The wire-format
        // test pins it for the same reason.
        continuousEffects: state.continuousEffects,
        // Issue #3533 — the searching Bot's decklist colour evidence. It is
        // PRIVILEGED and search-only: `determinize` stamps it on the world the
        // client-side Brain walks, and nothing on the authoritative path ever
        // produces one, so this is defence-in-depth rather than a live leak.
        // Named explicitly anyway, because the `...state` spread above is the
        // exact mechanism by which a field nobody named would reach the wire —
        // and this one would hand a viewer the colour composition of the other
        // seat's decklist.
        deckColorKnowledge: undefined,
        autoOrderSeatIds: undefined,
    });
}

/** Projects GameState into the full debug view: every zone is visible, card defs are slimmed. */
export function projectFullState(
    state: GameState,
    seq: number,
    allActions: boolean = false
): FullGameState {
    // CR 401.4 / 701.23: an active search-library / reorder-library /
    // draw-look-keep / reveal-hand choice exposes the looked-at zone
    // face-up so the picker pile can open. The full debug view shows every zone,
    // but the
    // pickers still key off these fields — mirror the public projection so the
    // dialogs work in "show all cards" mode too, not only via getPublicState
    // (#239, #262). There is no single viewer here, so the chooser is the head
    // choice's own player.
    const head = state.pendingChoices?.[0];
    const {
        searchZoneOwner,
        searchTopCount,
        peekZoneOwner,
        peekCount,
        peekCandidateIds,
        revealZoneOwner,
        outsideGamePeekOwner,
        outsideGamePeekIds,
    } = computeChoiceExposure(state, head?.playerId);
    const exileAssoc = buildExileAssociation(state);
    // CR 613 (ADR 0082, PRD #2064 S5) — see `projectPublicState`.
    const characteristics = deriveWireCharacteristics(state);

    const players = state.players.map(
        (player): FullPlayer => ({
            ...withoutOutsideGame(player),
            hand: player.hand.map(
                (card): SlimHandCard => ({
                    ...slimCard(card),
                    legalActions: getLegalActions(
                        state,
                        player,
                        card,
                        allActions
                    ),
                })
            ),
            library: player.library.map(slimCard),
            librarySearch:
                player.id === searchZoneOwner
                    ? player.library.slice(0, searchTopCount).map(slimCard)
                    : undefined,
            libraryPeek:
                peekZoneOwner !== undefined && player.id === peekZoneOwner
                    ? projectLibraryPeek(
                          player.library,
                          peekCount,
                          peekCandidateIds
                      )
                    : undefined,
            revealedHand:
                revealZoneOwner !== undefined && player.id === revealZoneOwner
                    ? player.hand.map(slimCard)
                    : undefined,
            outsideGamePeek: projectOutsideGamePeek(
                player,
                outsideGamePeekOwner,
                outsideGamePeekIds
            ),
            // Full debug view has no single viewer — attach Flashback / Escape
            // / graveyard-land-Play legalActions for the graveyard owner so
            // every affordance gates the same way as the public projection
            // (CR 702.34 / 702.138 / 305.1-analog, issue #1190).
            graveyard: player.graveyard.map((c) =>
                withCastCostHints(
                    projectGraveyardCard(
                        state,
                        player,
                        c,
                        true,
                        () => getLegalActions(state, player, c, allActions),
                        canPlayLandsFromGraveyard(state, player)
                    ),
                    c,
                    state,
                    player.id,
                    "graveyard"
                )
            ),
            // Full debug view has no single viewer — attach exile legalActions
            // for the card's own controller so the Cast affordance gates the
            // same way it does in the public projection (CR 601.3), and stamp
            // the mechanism-agnostic permanent association for pinning.
            exile: player.exile.map((c) => {
                // CR 601.3 (issue #1156) — same `casterId` disambiguation as
                // the public projection above (cross-player grants).
                // CR 702.185a (issue #1268) — through the shared authority, like
                // the public projection: a grant can be stamped and not yet
                // OPEN, and `getLegalActions`' final cast branch is zone-blind,
                // so a raw field read here showed a warped card as castable on
                // the turn it was warped out while the public view (correctly)
                // did not.
                // CR 702.170d — the grantee, or else a plotted card's owner.
                const caster = [c.castableFromExileBy, c.ownerId].find(
                    (id) => id !== undefined && exileCastPermitted(state, c, id)
                );
                const out: SlimExileCard =
                    caster !== undefined
                        ? {
                              ...slimCard(c),
                              legalActions: getLegalActions(
                                  state,
                                  player,
                                  c,
                                  allActions,
                                  caster
                              ),
                          }
                        : slimCard(c);
                const host = exileAssoc.get(c.id);
                return withCastCostHints(
                    host !== undefined
                        ? { ...out, exiledByPermanentId: host }
                        : out,
                    c,
                    state,
                    caster ?? player.id,
                    "exile"
                );
            }),
            // CR 613 (PRD #2064 S5) — same registry derivation as the public
            // projection, so the debug view and the wire never disagree about a
            // permanent's characteristics.
            battlefield: player.battlefield.map((c) =>
                slimCard(applyWireCharacteristics(c, characteristics.get(c.id)))
            ),
            grantedAbilities: hydrateGrantedAbilities(player.grantedAbilities),
            // CR 702.139c (ADR 0064) — full debug view has no single viewer,
            // so every player's own companion carries its `canSummon`
            // affordance (mirrors the graveyard/exile treatment above).
            companion: player.companion
                ? {
                      instance: slimCard(player.companion.instance),
                      used: player.companion.used,
                      canSummon: canSummonCompanion(state, player),
                  }
                : undefined,
        })
    );

    // The wire form: a `$`-led key is refused by Convex as a query value
    // (`gre/reservedFieldNames.ts`); `projectedToGameState` reads it back.
    return escapeReservedFieldNames({
        ...state,
        seq,
        players,
        stack: state.stack.map(slimCard),
        // CR 603.3b / ADR 0058 — slim the off-stack simultaneous-trigger batch so
        // the raw `...state` spread never leaks fat card defs (mirror of the
        // public projection).
        pendingTriggerBatch: state.pendingTriggerBatch?.map(slimCard),
        // No single viewer here: the head choice is its own chooser's.
        ...(state.pendingChoices
            ? {
                  pendingChoices: state.pendingChoices.map((c) =>
                      withOffBoardSources(
                          state,
                          withMayPayAutoTap(state, c, c.playerId)
                      )
                  ),
              }
            : {}),
        ...(state.delayedTriggers
            ? {
                  delayedTriggers: state.delayedTriggers.map((t) =>
                      t.spellToCopy
                          ? { ...t, spellToCopy: slimCard(t.spellToCopy) }
                          : t
                  ),
              }
            : {}),
        // CR 702.26 phasing — full debug view reveals everything; slim the phased-out
        // bundle cards to match the battlefield treatment (line above).
        phasedOut: state.phasedOut?.map((b) => ({
            ...b,
            cards: b.cards.map(slimCard),
        })),
        // Issue #3533 — mirror of the public projection: the searching Bot's
        // decklist colour evidence is search-only and never crosses the wire.
        // The debug view reveals every ZONE, which is a different claim from
        // revealing a searcher's privileged knowledge, and the `...state`
        // spread above is exactly how an unnamed field would ride out anyway.
        deckColorKnowledge: undefined,
        autoOrderSeatIds: undefined,
    });
}
