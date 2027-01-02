// Shared, pure play-land core (CR 305 / CR 302.6).
//
// Playing a land (or any permanent via the play-land action) is the ONE board
// transition that two distinct call sites must keep byte-identical:
//   * the authoritative `playCard` mutation in `convex/game.ts`, and
//   * the Bot's 1-ply move simulator `applyMoveForSearch` in `applyMove.ts`.
//
// Before this helper the two sequences had drifted: `applyMove.ts` called
// `markEnteredThisTurn` (so a manland animated the turn it was played read
// summoning-sick), while `game.ts` did not — so in a REAL game a Mishra's
// Factory played and animated turn 1 could illegally attack. Consolidating the
// canonical sequence here makes the drift structurally impossible: both paths
// call `applyPlayLand`, so they cannot diverge again.
//
// This is a leaf primitive: it performs the zone move + bookkeeping + trigger
// scan + SBA pass, but NOT the caller's surrounding concerns (game.ts owns
// validation / seq / persistence; applyMove owns its search framing).

import { retireDamageSource } from "./damageSourceIdentity";
import {
    bringIntoHandFromOutsideGame,
    findOutsideGamePlayable,
    spendOutsideGamePlay,
} from "./outsideGame";
import { findPermanent } from "./lookup";
import { isFaceDownExile } from "./faceDown";
import type {
    CardInstanceState,
    GameState,
    LandEntrySourceZone,
    PlayLandSourceZone,
    PlayerState,
    StagedEntry,
    StagedEntryAnswers,
} from "./state";
import {
    moveCard,
    markEnteredThisTurn,
    emitPermanentEntered,
    processPendingActionTriggers,
    shouldEnterTapped,
    shouldEnterUntapped,
    applyEntersWithCounters,
    applyExistingGrantsTo,
    beginApplyingStaticEffects,
    getPlayer,
    payMayPayCost,
    normalizeMayPayCost,
    mayPayBeholdPickCandidateIds,
    resetBattlefieldTransientState,
    applyEntryGrantRiders,
    clearExileLinksToEnteringSource,
    dropDelayedCapturesOfNewObject,
    forgetDamageToEnteringObject,
    unattachFromEnteringObject,
    stageAsEntersEntry,
    stagedEntryAnswers,
    restoreStagedEntryAnswers,
} from "./state";
import { clearZoneCharacteristics } from "./zoneCharacteristics";
import { checkStateBasedActions } from "./sba";
import {
    graveyardLandPlayPermitted,
    hasGraveyardLandPlayGrant,
    isPlayableLibraryTopLand,
    spendGraveyardPlayPermission,
    stampGraveyardPermissionRider,
} from "./rules";
import { exileGrantPermitted } from "./castCost";
import { mayhemLandPlayPermitted } from "./mayhem";
import { linkedExilePlayGrant } from "./linkedExilePlay";
import { checkStaticDesignationGrants } from "./designationGrants";
import { tryGetDefinition } from "../cards";
import { addGameCount } from "./gameRecord";
import type { MayPayCost } from "../cards/types";
import { playLandFaceDefinition, type PlayLandFace } from "./modalLandPlay";
import { stampModalBackFace } from "./transform";
import { applyEntersPrepared } from "./prepare";
import { beholdLegText } from "./behold";

/** CR 712.9 — the entry replacement the CHOSEN FACE declares ("as this land
 *  enters, you may pay 3 life…"), or `undefined` when that face declares none.
 *
 *  One helper for all four origins because the question each of them asks is
 *  the same one and it is now about a FACE, not about the card: an ordinary
 *  land answers off its own definition exactly as before (`face` defaults to
 *  `"front"`), and a modal card answers off the registered twin
 *  (`gre/modalLandPlay.ts`). Reading `def.entersTappedUnlessPay` off the
 *  PARENT for a modal play would have asked Sink into Stupor — an instant with
 *  no entry clause — and let Soporific Springs enter untapped for free, the
 *  exact shape of issue #1980 one layout over. */
function landEntryCostForFace(
    card: CardInstanceState,
    face: PlayLandFace
): MayPayCost | undefined {
    return playLandFaceDefinition(card, face)?.entersTappedUnlessPay;
}

/** CR 614.12 / 616.1 — the land-entry pay-choice the PLAYED face still owes,
 *  or `undefined` when there is none to ask.
 *
 *  An "enter untapped" replacement (Spelunking, CR 614.1d) applied last makes
 *  the land enter untapped whatever the controller answers, so paying the cost
 *  would buy nothing: the prompt is not raised, nothing is paid and the play
 *  takes the plain entry, whose `shouldEnterTapped` then answers "untapped".
 *  The replacement is asked about the face being PLAYED, read off its
 *  definition, because the instance in hand still wears its front face until
 *  `stampChosenFace` runs past the window (CR 712.6a). */
function landEntryCostOwed(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    face: PlayLandFace
): MayPayCost | undefined {
    const cost = landEntryCostForFace(card, face);
    if (!cost) return undefined;
    const faceDef =
        face === "front" ? undefined : playLandFaceDefinition(card, face);
    const entering = {
        ...card,
        controllerId: player.id,
        ...(faceDef
            ? {
                  types: faceDef.types.slice(),
                  subtypes: (faceDef.subtypes ?? []).slice(),
              }
            : {}),
    };
    return shouldEnterUntapped(state, entering) ? undefined : cost;
}

/** CR 712.9 / 614.12 — the NAME the land-entry prompt gives the land, for
 *  the face being played.
 *
 *  Resolved from the definition registry, never from the instance payload:
 *  production instances carry only `{ id }` (`CardInstanceState.card`), so a
 *  `name` read off the payload is always absent. For a modal play the prompt
 *  names the back face that is entering ("…, Soporific Springs enters
 *  tapped."), not the instant in hand; it degrades to the front-face name
 *  when the twin does not resolve, and to `undefined` (the generic wording)
 *  when neither does. */
function landPromptName(
    card: CardInstanceState,
    face: PlayLandFace
): string | undefined {
    return (
        playLandFaceDefinition(card, face)?.name ??
        playLandFaceDefinition(card, "front")?.name
    );
}

/** CR 712.9 — put `card` into the face its controller chose, immediately
 *  before the zone move that ends in `settleEnteredLand`.
 *
 *  A no-op for `"front"`, which is every land that is not modal. For `"back"`
 *  it stamps the twin identity (`stampModalBackFace`, `gre/transform
 *  .ts`), which is what makes every downstream reader — `shouldEnterTapped`,
 *  the entry counters, the CR 611.2 grant passes, the ETB trigger scan, the
 *  mana ability the client will offer — see the LAND rather than the instant
 *  in hand, with no per-reader conditional.
 *
 *  Called between the face choice and the move, inside one synchronous
 *  transition: nothing ever observes a card in a hidden zone wearing its back
 *  face, so CR 712.6a stays true at every point a projection could run. */
function stampChosenFace(
    state: GameState,
    card: CardInstanceState,
    face: PlayLandFace
): void {
    if (face === "back") stampModalBackFace(state, card);
}

/**
 * Canonical play-land transition. Moves `cardInstanceId` from the player's hand
 * to the battlefield and runs the full post-entry bookkeeping. Pure: mutates
 * the passed-in `state` / `player` in place (callers clone first) and returns
 * the now-on-battlefield instance.
 *
 * Sequence (must match both call sites — that's the whole point):
 *   1. moveCard hand → battlefield
 *   2. CR 305.2 — record the land drop (only when the card is a Land; the
 *      legality check upstream already enforces the per-turn limit, this just
 *      records the spend so the next getLegalActions returns no "play").
 *   3. CR 302.6 — start the control-continuity clock on EVERY played permanent
 *      via `markEnteredThisTurn`. Inert for noncreatures, but meaningful the
 *      moment the permanent becomes a creature: a manland (Mishra's Factory)
 *      animated the same turn it was played then correctly reads summoning-sick,
 *      while one controlled continuously since a prior turn (flag cleared at the
 *      prior cleanup) does not. Untap precedes the first main phase, so the flag
 *      survives into declare-attackers on turn 1.
 *   4. CR 614.1c — a land with its own `entersTapped`/`entersTappedUnless`
 *      (Nevinyrral's-Disk-style unconditional tap, fast lands, Arena of Glory,
 *      Starting Town) or forced tapped by a battlefield-scanned opponent
 *      replacement (Kismet) enters tapped. Evaluated via the SAME
 *      `shouldEnterTapped` oracle every other ETB site (resolved spell,
 *      reanimation, token creation) uses — and, like every one of those sites,
 *      evaluated BEFORE the card joins `player.battlefield` (captured from
 *      hand pre-move), so a board-conditional predicate counting "other
 *      lands" never double-counts the entering land against itself. A land
 *      played directly can never drift from a land that enters via casting
 *      an artifact-land or similar.
 *   5. CR 611.2 — absorb existing battlefield sources' keyword-grant /
 *      type-add / subtype-add static effects (Urborg, Tomb of Yawgmoth
 *      already in play makes a freshly PLAYED land a Swamp too), then push
 *      this land's OWN static effects out to every matching permanent already
 *      on the battlefield (Urborg/Yavimaya played AFTER other lands must
 *      still turn them into Swamps/Forests). Mirrors the identical two-call
 *      sequence `finalizeSpellResolution` runs for a CAST permanent — lands
 *      never go through that path (they're played, not cast), so without this
 *      a land-shaped static effect would silently never apply.
 *   6. CR 603.6a — emit PERMANENT_ENTERED so ETB triggers (e.g. Ankh of Mishra)
 *      see the land enter, then process pending action triggers.
 *   7. CR 704 — run state-based actions to a stable point.
 */
export function applyPlayLand(
    state: GameState,
    player: PlayerState,
    cardInstanceId: string,
    /** CR 712.9 — the face chosen before the card is put onto the
     *  battlefield. Defaults to `"front"`, the only face an ordinary land
     *  has. */
    face: PlayLandFace = "front",
    /** CR 614.12a — set only by `resumePlayedLandEntry`, replaying the play
     *  once the land's "as it enters" choices are answered: it does not park a
     *  second time, and the answers are carried to the settlement (through
     *  the pay-choice, when the land declares one). */
    asEntersAnswers?: StagedEntryAnswers
): CardInstanceState | null {
    // CR 614.1c — tapped-on-entry is decided from the PRE-move board (the
    // card is still in hand here), so a board-conditional predicate counting
    // "other lands" (fast lands) doesn't double-count the entering land
    // against itself once `moveCard` below pushes it onto the battlefield.
    const handCard = player.hand.find((c) => c.id === cardInstanceId);

    // CR 614.1c / 614.12a — "as this land enters, choose …" is answered
    // BEFORE anything else about the entry, the pay-choice below included
    // (Multiversal Passage: "choose a basic land type. Then you may pay 2
    // life", issue #2672).
    if (
        handCard &&
        !asEntersAnswers &&
        parkPlayedLandOnAsEnters(state, player, handCard, "hand", face)
    ) {
        return null;
    }

    // CR 614.12 / ADR 0051 — a land carrying a land-entry pay-choice (shock
    // lands) suspends BEFORE the zone move on a stackless `land-entry-tapped`
    // PendingChoice. The card stays in hand for the choice window; priority is
    // frozen, so nothing observes the not-yet-entered land. `finalizeLandEntry`
    // completes the entry once the controller answers. Returns null (no
    // on-battlefield instance yet) — both callers (`playCard`, search
    // `applyMove`) ignore the return.
    const entryCost = handCard
        ? landEntryCostOwed(state, player, handCard, face)
        : undefined;
    if (handCard && entryCost) {
        enqueueLandEntryChoice(
            state,
            player.id,
            handCard.id,
            entryCost,
            landPromptName(handCard, face),
            "hand",
            face,
            asEntersAnswers
        );
        return null;
    }

    // CR 712.9 — the face is chosen BEFORE the card is put onto the
    // battlefield, so the stamp precedes every read of it, `shouldEnterTapped`
    // included (a Kismet-style replacement asks about the LAND that is
    // entering, not about the instant printed on the front).
    if (handCard) stampChosenFace(state, handCard, face);
    const willEnterTapped = handCard
        ? shouldEnterTapped(state, handCard)
        : false;

    const card = moveCard(player, cardInstanceId, "hand", "battlefield");
    return settleEnteredLand(
        state,
        player,
        card,
        willEnterTapped,
        asEntersAnswers
    );
}

/** CR 400.7 / 305.1-analog (issue #1156) — moves a single card from `from`'s zone on
 *  ONE player to `to`'s zone on a DIFFERENT player (`moveCard`'s cross-player
 *  counterpart — that primitive only moves within a single player's own
 *  zones). Used exactly once: a cross-player exile grant (Dauthi Voidwalker,
 *  Robber of the Rich) lets a card leave an OPPONENT's exile straight onto
 *  the CASTER's battlefield. Both `"exile"` and `"battlefield"` are public
 *  zones (CR 400.2/403), so `knownTo` is unconditionally cleared, mirroring
 *  `moveCard`'s `PUBLIC_ZONES` branch for this specific from/to pair. Throws
 *  if the card isn't in `fromPlayer`'s `from` zone (mirrors `moveCard`). */
function moveCardAcrossPlayers(
    fromPlayer: PlayerState,
    toPlayer: PlayerState,
    cardInstanceId: string,
    from: "exile",
    to: "battlefield"
): CardInstanceState {
    const sourceZone = fromPlayer[from];
    const cardIndex = sourceZone.findIndex((c) => c.id === cardInstanceId);
    if (cardIndex === -1) {
        throw new Error(`Card ${cardInstanceId} not found in ${from}`);
    }
    const [card] = sourceZone.splice(cardIndex, 1);
    card.zone = to;
    // CR 110.2 / 110.2a (issue #3000) — "a permanent's controller is, by
    // default, the player under whose control it entered the battlefield."
    // This helper exists for exactly the cross-player case (Dauthi Voidwalker's
    // void-countered opponent LAND, played under the grant), so `toPlayer` is
    // the player it enters under and `card.controllerId` still names the owner:
    // the identical inheritance the CAST path had (`removeFromZone` /
    // `finalizeSpellResolution`, `gre/state.ts`). Without this stamp the land
    // sits in the caster's battlefield array claiming the owner as its
    // controller, and every downstream consumer — "lands you control" counts,
    // the layer-2 base, `{T}` mana legality, the client projection — reads the
    // wrong player. Ownership is untouched (CR 400.3).
    card.controllerId = toPlayer.id;
    delete card.knownTo;
    // CR 122.1e / 400.7 — leaving exile makes a new object with no counters;
    // a cross-player play (Dauthi Voidwalker's void-countered opponent land)
    // must not carry the void counter onto the caster's battlefield. Mirrors
    // the same clear in `moveCard`.
    delete card.counters;
    toPlayer[to].push(card);
    // CR 113.6c — mirrors `moveCard`'s battlefield branch: a static ability
    // that functions only OUTSIDE the battlefield switches off on arrival, so
    // the printed characteristics are restored. A no-op for every card
    // declaring none. Runs before the caller's `settleEnteredLand`, hence
    // before any entry-path layer-4 `type-add` grant it could clobber.
    clearZoneCharacteristics(card);
    return card;
}

/** CR 305.1-analog — play a LAND from exile under a play-from-exile permission
 *  (Headliner Scarlett / Expressive Iteration exiling a land, "you may play that
 *  card this turn"). Moves `cardInstanceId` from the player's exile to the
 *  battlefield and runs the identical land-entry settlement as {@link
 *  applyPlayLand} (records the CR 305.2 land drop, ETB triggers, SBAs). The
 *  caller (`playCard`) has already validated the permission (`findCastableExileCard`)
 *  and the "play" legality (land-drop count, sorcery timing). The stale
 *  cast-from-exile flags are dropped as the card leaves exile.
 *
 *  The interactive `entersTappedUnlessPay` pay-choice (shock lands, CR 614.12)
 *  IS wired here, exactly as on the hand and library-top origins: the entry
 *  suspends BEFORE the zone move and `finalizeLandEntry` completes it. It
 *  reaches this origin through any play-from-exile permission — hideaway
 *  (CR 702.75) can exile ANY card off the top four of your own library — and
 *  skipping it let such a land enter untapped for free (issue #1980). */
export function applyPlayLandFromExile(
    state: GameState,
    player: PlayerState,
    cardInstanceId: string,
    /** CR 712.9 — see {@link applyPlayLand}. */
    face: PlayLandFace = "front",
    /** CR 614.12a — see {@link applyPlayLand}. */
    asEntersAnswers?: StagedEntryAnswers
): CardInstanceState | null {
    // CR 305.1-analog / 400.7 (issue #1156) — the card may sit in a DIFFERENT
    // player's exile than the one playing it (a cross-player grant — Dauthi
    // Voidwalker's opponent-owned void-countered land, Robber of the Rich's
    // opponent-library land). `moveCard` only moves within a single player's
    // zones, so locate the actual exile owner first; falls back to `player`
    // for the ordinary same-player case (Headliner Scarlett / Expressive
    // Iteration exile their OWN card).
    const exileOwner =
        state.players.find((p) =>
            p.exile.some((c) => c.id === cardInstanceId)
        ) ?? player;
    const exileCard = exileOwner.exile.find((c) => c.id === cardInstanceId);
    if (!exileCard) return null;

    // CR 614.12a — the as-enters choices come first (see `applyPlayLand`).
    if (
        !asEntersAnswers &&
        parkPlayedLandOnAsEnters(
            state,
            player,
            exileCard,
            "exile",
            face,
            exileOwner
        )
    ) {
        return null;
    }

    // CR 614.12 / ADR 0051 (issue #1980) — a land carrying the pay-choice
    // suspends BEFORE the zone move, exactly like the hand and library-top
    // origins. The card stays in exile (still face down if hideaway put it
    // there) for the choice window and `finalizeLandEntry` moves it, so the
    // grant flags below are consumed there instead — see
    // `consumeExilePlayGrant`.
    const exileEntryCost = landEntryCostOwed(state, player, exileCard, face);
    if (exileEntryCost) {
        enqueueLandEntryChoice(
            state,
            player.id,
            exileCard.id,
            exileEntryCost,
            // CR 406.3 — a hideaway-exiled card is FACE DOWN, readable only by
            // the players its `knownTo` names, while `pendingChoices` crosses
            // `projectPublicState` unredacted to BOTH viewers. Naming the land
            // in the prompt would therefore disclose the hidden card to the
            // opponent, the same leak `castDuringResolution`'s own Play/Decline
            // offer avoids by never naming it (`effects/interpreter.ts`).
            // Passing `undefined` falls back to the generic "this land"
            // wording. An ordinary face-up exile permission (Expressive
            // Iteration, Headliner Scarlett — no `knownTo` stamped, CR 406.3's
            // default) names the land like every other origin.
            isHiddenInExile(exileCard)
                ? undefined
                : landPromptName(exileCard, face),
            "exile",
            face,
            asEntersAnswers
        );
        return null;
    }

    // CR 712.9 — the chosen face is stamped before anything reads it.
    stampChosenFace(state, exileCard, face);
    // CR 614.1c — tapped-on-entry is decided from the PRE-move board.
    const willEnterTapped = shouldEnterTapped(state, exileCard);

    const card =
        exileOwner === player
            ? moveCard(player, cardInstanceId, "exile", "battlefield")
            : moveCardAcrossPlayers(
                  exileOwner,
                  player,
                  cardInstanceId,
                  "exile",
                  "battlefield"
              );
    consumeExilePlayGrant(card);
    return settleEnteredLand(
        state,
        player,
        card,
        willEnterTapped,
        asEntersAnswers
    );
}

/** CR 406.3 — is this exiled card still FACE DOWN, i.e. examinable only by the
 *  players its `knownTo` names? Exiled cards are face UP by default (an empty
 *  / absent `knownTo`); hideaway (CR 702.75a) and friends stamp the restricted
 *  list. Used to decide whether a land-entry prompt may name the card, since
 *  `pendingChoices` reach both viewers unredacted (issue #1980). */
function isHiddenInExile(card: CardInstanceState): boolean {
    // The shared predicate (issue #3812 — a knower-less face-down exile has
    // no `knownTo` at all).
    return isFaceDownExile(card);
}

/** CR 305.1-analog — the play-from-exile permission is consumed the moment the card
 *  leaves exile for the battlefield; drop the now-stale grant flags. Shared by
 *  the immediate exile play (`applyPlayLandFromExile`) and the DELAYED one
 *  that resumes out of a CR 614.12 pay-choice (`finalizeLandEntry`), so the
 *  suspended path cannot leave a consumed permission behind (issue #1980). */
function consumeExilePlayGrant(card: CardInstanceState): void {
    delete card.castableFromExileBy;
    delete card.castableFromExileUntilTurn;
    delete card.castableFromExileUntilOwnTurn;
    delete card.castableFromExileUntilOwnUpkeep;
    // CR 702.185a (issue #1268) — the LOWER bound and the "warped card in
    // exile" referent ride the same consumed permission.
    delete card.castableFromExileFromTurn;
    delete card.castableFromExileFromOwnTurn;
    delete card.warpExiledOnTurn;
    // CR 702.170d — the plotted designation, likewise.
    delete card.plottedOnTurn;
    delete card.foretold;
    delete card.foretoldOnTurn;
    delete card.grantedForetellCost;
    // issue #1156 — the free-cast waiver (Dauthi Voidwalker) rides the same
    // permission window; a land has no mana cost to waive, but drop the stale
    // flag for hygiene, mirroring `removeFromZone`'s spell-side cleanup.
    delete card.castFromExileWithoutPayingManaCost;
    // CR 305.9 (issue #1689) — the land-inclusive marker rides the same
    // permission window; drop it too now that the grant is consumed.
    delete card.castableFromExileIncludesLand;
    // CR 609.4b (issue #2890) — the "spend mana as though any
    // color/type" marker rides the SAME permission window; consumed
    // together, so a stale one can never outlive its grant.
    delete card.castFromExileManaSubstitution;
    // CR 601.2f (issue #2383) — the object-scoped cost tax rides the same
    // permission window; a land is never cast so it has no tax to pay, but
    // drop the stale marker for hygiene like every sibling above.
    delete card.castFromExileCostIncrease;
    // CR 118.9 — the grant's stated alternative cost, the same hygiene.
    delete card.castFromExileAlternativeCost;
    // CR 611.2b (issue #7295) — the permission's board condition rides the
    // same window; cleared with it.
    delete card.castableFromExileCondition;
}

/** CR 305.1 / 400.7 — the per-card graveyard play grant
 *  (`castableFromGraveyardBy` + its land-inclusive marker) is consumed the
 *  moment the land is played out of the graveyard; drop every flag riding it,
 *  as the cast-commit clear does for a card cast under the same grant. */
function consumeGraveyardPlayGrant(card: CardInstanceState): void {
    delete card.castableFromGraveyardBy;
    delete card.castableFromGraveyardUntilTurn;
    delete card.castableFromGraveyardIncludesLand;
    delete card.castFromGraveyardWithoutPayingManaCost;
    delete card.castFromGraveyardExilesOnResolve;
}

/** CR 305 / 305.1-analog — play a LAND from the GRAVEYARD under an
 *  unconditional, player-wide play-from-graveyard permission (Icetill
 *  Explorer, issue #1190; see `canPlayLandsFromGraveyard` in `rules.ts`).
 *  Moves `cardInstanceId` from the player's graveyard to the battlefield and
 *  runs the identical land-entry settlement as {@link applyPlayLand} /
 *  {@link applyPlayLandFromExile}. The caller (`playCard`) has already
 *  validated the permission and the "play" legality (land-drop count, sorcery
 *  timing) — this function only performs the zone move + bookkeeping. Unlike
 *  the exile path, there is no per-card grant to clear: the permission is
 *  read live off the battlefield every time, so nothing on the card itself
 *  needs to be consumed.
 *
 *  Like every other origin this wires the interactive `entersTappedUnlessPay`
 *  pay-choice (shock lands, CR 614.12), suspending BEFORE the zone move
 *  (issue #1980). The graveyard is a public zone (CR 400.2), so the prompt can
 *  always name the land. */
export function applyPlayLandFromGraveyard(
    state: GameState,
    player: PlayerState,
    cardInstanceId: string,
    /** CR 712.9 — see {@link applyPlayLand}. */
    face: PlayLandFace = "front",
    /** CR 614.12a — see {@link applyPlayLand}. */
    asEntersAnswers?: StagedEntryAnswers
): CardInstanceState | null {
    const graveyardCard = player.graveyard.find((c) => c.id === cardInstanceId);
    if (!graveyardCard) return null;

    // CR 614.12a — the as-enters choices come first (see `applyPlayLand`).
    if (
        !asEntersAnswers &&
        parkPlayedLandOnAsEnters(
            state,
            player,
            graveyardCard,
            "graveyard",
            face
        )
    ) {
        return null;
    }

    // CR 614.12 / ADR 0051 — suspend on the pay-choice BEFORE the zone move,
    // exactly like the hand, library-top and exile paths; the land stays in
    // the graveyard for the window.
    const graveEntryCost = landEntryCostOwed(
        state,
        player,
        graveyardCard,
        face
    );
    if (graveEntryCost) {
        enqueueLandEntryChoice(
            state,
            player.id,
            graveyardCard.id,
            graveEntryCost,
            landPromptName(graveyardCard, face),
            "graveyard",
            face,
            asEntersAnswers
        );
        return null;
    }

    // CR 712.9 — the chosen face is stamped before anything reads it.
    stampChosenFace(state, graveyardCard, face);
    // CR 614.1c — tapped-on-entry is decided from the PRE-move board, exactly
    // like the hand and exile play paths.
    const willEnterTapped = shouldEnterTapped(state, graveyardCard);

    const card = moveCard(
        player,
        cardInstanceId,
        "graveyard",
        "battlefield",
        state
    );
    return settleEnteredLand(
        state,
        player,
        card,
        willEnterTapped,
        asEntersAnswers
    );
}

/** CR 305 / 305.1-analog — play a LAND from the TOP of the player's own
 *  library under an unconditional, player-wide play-from-top permission
 *  (Courser of Kruphix; see `canPlayLandsFromTopOfLibrary` /
 *  `isPlayableLibraryTopLand` in `rules.ts`). Moves `cardInstanceId` from
 *  index 0 of the library to the battlefield and runs the identical land-entry
 *  settlement as {@link applyPlayLand} / {@link applyPlayLandFromExile} /
 *  {@link applyPlayLandFromGraveyard}. The caller has already validated the
 *  permission and the "play" legality (land-drop count, sorcery timing); like
 *  the graveyard path there is no per-card grant to consume, the permission
 *  being re-derived off the battlefield every time.
 *
 *  Defensively re-checks that `cardInstanceId` is still index 0 — the whole
 *  permission is positional (CR 400.2 keeps the rest of the library hidden),
 *  so a stale client id naming a card the library has since moved must be a
 *  no-op rather than a play from the middle of the deck.
 *
 *  Unlike the exile path, the interactive `entersTappedUnlessPay` pay-choice
 *  (shock lands, CR 614.12) IS wired here: Courser plus a shock land is a
 *  mainstream interaction, and letting it enter untapped for free would be a
 *  rules bug, not a deferral. The land stays at index 0 for the choice window
 *  (priority is frozen on the chooser, so nothing can reorder the library) and
 *  `finalizeLandEntry` completes the entry from there. */
export function applyPlayLandFromLibraryTop(
    state: GameState,
    player: PlayerState,
    cardInstanceId: string,
    /** CR 712.9 — see {@link applyPlayLand}. */
    face: PlayLandFace = "front",
    /** CR 614.12a — see {@link applyPlayLand}. */
    asEntersAnswers?: StagedEntryAnswers
): CardInstanceState | null {
    const top = player.library[0];
    if (!top || top.id !== cardInstanceId) return null;

    // CR 614.12a — the as-enters choices come first (see `applyPlayLand`).
    if (
        !asEntersAnswers &&
        parkPlayedLandOnAsEnters(state, player, top, "library-top", face)
    ) {
        return null;
    }

    // CR 614.12 / ADR 0051 — suspend on the pay-choice BEFORE the zone move,
    // exactly like the hand path; the land stays on top for the window.
    const topEntryCost = landEntryCostOwed(state, player, top, face);
    if (topEntryCost) {
        enqueueLandEntryChoice(
            state,
            player.id,
            top.id,
            topEntryCost,
            landPromptName(top, face),
            "library-top",
            face,
            asEntersAnswers
        );
        return null;
    }

    // CR 712.9 — the chosen face is stamped before anything reads it.
    stampChosenFace(state, top, face);
    // CR 614.1c — tapped-on-entry is decided from the PRE-move board, exactly
    // like the hand, exile and graveyard play paths.
    const willEnterTapped = shouldEnterTapped(state, top);

    const card = moveCard(player, cardInstanceId, "library", "battlefield");
    return settleEnteredLand(
        state,
        player,
        card,
        willEnterTapped,
        asEntersAnswers
    );
}

/** The zone a play-land action is sourcing its card from (CR 305.9 — hand
 *  unless an effect explicitly says otherwise). Defined in `gre/state.ts`
 *  (where `PendingChoice.landSourceZone` needs it) and re-exported here, this
 *  module's historic home, so every existing importer is unaffected. */
export type { PlayLandSourceZone, LandEntrySourceZone } from "./state";

/** Where a land play starts: one of the {@link PlayLandSourceZone} zones, or
 *  `"outside-game"` — CR 400.11, not a zone — for a land played from its
 *  owner's outside-the-game pool under an outside-game play permission. Never
 *  a PARK origin: `applyPlayLandFromAnyZone` brings that card into its owner's
 *  hand as the play begins, so every entry choice it raises finds it in a
 *  zone. */
export type PlayLandOrigin = PlayLandSourceZone | "outside-game";

/** Resolves WHICH zone `cardInstanceId` is being played from, or `null` when
 *  no permitted source holds it. The permission checks are the same ones
 *  `getLegalActions` uses, so this never widens legality — it only answers
 *  "given that the play is legal, which `applyPlayLandFrom*` performs it".
 *
 *  Exists because the three play-land call sites (`playCard` in game.ts, the
 *  Bot's `applyMoveForSearch` in applyMove.ts, and the ISMCTS coarse leaf in
 *  search.ts) each used to hard-code their own source resolution — the latter
 *  two hard-coded `"hand"` outright, so a bot holding a play-from-graveyard or
 *  play-from-top permission could never use it and, worse, `moveCard` threw
 *  `Card <id> not found in hand` if a move for one ever reached them. Routing
 *  all three through one resolver is what keeps the authoritative and
 *  simulated paths from drifting, exactly as `applyPlayLand` itself does for
 *  the settlement. */
export function resolvePlayLandSourceZone(
    state: GameState,
    player: PlayerState,
    cardInstanceId: string
): PlayLandOrigin | null {
    if (player.hand.some((c) => c.id === cardInstanceId)) return "hand";
    // CR 400.11b / 116.2a — a land the player owns outside the game, under an
    // outside-game play permission.
    if (findOutsideGamePlayable(state, player, cardInstanceId)) {
        return "outside-game";
    }
    if (isPlayableLibraryTopLand(state, player, cardInstanceId)) {
        return "library-top";
    }
    const graveyardLand = player.graveyard.find((c) => c.id === cardInstanceId);
    if (
        graveyardLand &&
        graveyardLandPlayPermitted(state, player, graveyardLand)
    ) {
        return "graveyard";
    }
    const exileCard = state.players
        .flatMap((p) => p.exile)
        .find((c) => c.id === cardInstanceId);
    if (
        exileCard &&
        ((exileGrantPermitted(state, exileCard, player.id) &&
            exileCard.castableFromExileIncludesLand === true) ||
            // CR 607.2b / 305.1 — "you may play cards exiled with this".
            linkedExilePlayGrant(state, exileCard, player.id) !== undefined)
    ) {
        return "exile";
    }
    return null;
}

/** Play a land from whichever permitted zone currently holds it — the single
 *  entry point every play-land call site should use. Dispatches to the
 *  matching `applyPlayLandFrom*` (or `applyPlayLand` for the ordinary hand
 *  drop); returns `null` when no permitted source holds the card, or when the
 *  entry suspended on a CR 614.12 pay-choice. */
export function applyPlayLandFromAnyZone(
    state: GameState,
    player: PlayerState,
    cardInstanceId: string,
    /** CR 712.9 — see {@link applyPlayLand}. */
    face: PlayLandFace = "front"
): CardInstanceState | null {
    switch (resolvePlayLandSourceZone(state, player, cardInstanceId)) {
        case "hand":
            return applyPlayLand(state, player, cardInstanceId, face);
        case "library-top":
            return applyPlayLandFromLibraryTop(
                state,
                player,
                cardInstanceId,
                face
            );
        case "graveyard": {
            // CR 305.1-analog (ADR 0093) — a graveyard source resolves here
            // ONLY under a graveyard play permission, so this is the one place
            // a land play spends one (a no-op unless once-per-turn). Spent as
            // the special action is taken, before any CR 614.12 pay-choice
            // parks the entry: that choice decides how the land enters, never
            // whether it was played. An effect that itself licenses the play
            // (`playLandForPlayer`) calls `applyPlayLandFromGraveyard`
            // directly and spends nothing.
            const graveyardCard = player.graveyard.find(
                (c) => c.id === cardInstanceId
            );
            // CR 305.1 / 400.7 — a per-card play grant on THIS land ("you may
            // play that card this turn") is the permission used, before any
            // player-wide one: it names the card and dies with the turn, so
            // using it never spends a once-per-turn permission the player
            // still has. Consumed as the special action is taken — the land
            // leaving the graveyard is a new object (CR 400.7) the grant no
            // longer names, so nothing may stay stamped on it.
            if (
                graveyardCard &&
                hasGraveyardLandPlayGrant(graveyardCard, player.id)
            ) {
                consumeGraveyardPlayGrant(graveyardCard);
            } else if (
                graveyardCard &&
                // CR 702.187c — the land's own costless mayhem licenses the
                // play and spends no player-wide permission.
                !mayhemLandPlayPermitted(state, player, graveyardCard)
            ) {
                // Issue #1239 — the spent permission's rider rides
                // the land through any CR 614.12 park to its entry.
                stampGraveyardPermissionRider(
                    graveyardCard,
                    spendGraveyardPlayPermission(
                        state,
                        player,
                        "play-land",
                        graveyardCard
                    )
                );
            }
            return applyPlayLandFromGraveyard(
                state,
                player,
                cardInstanceId,
                face
            );
        }
        case "exile":
            return applyPlayLandFromExile(state, player, cardInstanceId, face);
        case "outside-game":
            // CR 400.11b / 116.2a — the permission is spent as the special
            // action is taken, like a graveyard play permission above. Outside
            // the game is no zone (CR 400.11), so the land passes through its
            // owner's hand on the way in: the hand play is then the one
            // transition that puts it onto the battlefield, counts the land
            // drop (CR 305.2) and parks any CR 614.12 / 614.1c entry choice
            // with the card in a zone. Nothing observes the hand in between.
            spendOutsideGamePlay(state, player.id);
            if (!bringIntoHandFromOutsideGame(player, cardInstanceId)) {
                return null;
            }
            return applyPlayLand(state, player, cardInstanceId, face);
        case null:
            return null;
    }
}

/** Post-move land-entry bookkeeping (steps 2–7 of `applyPlayLand`), shared by
 *  the normal path and the land-entry-choice finalizer so a shock land and a
 *  plain land settle through byte-identical logic. Assumes `card` is already
 *  on `player.battlefield`. */
function settleEnteredLand(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    willEnterTapped: boolean,
    /** CR 614.1c — the land's own as-enters answers, made before it entered
     *  (`resumePlayedLandEntry`, or the pay-choice's `landEntryAnswers`). */
    asEntersAnswers?: StagedEntryAnswers
): CardInstanceState {
    // CR 400.7 — the entering permanent is a NEW object. `moveCard` clears the
    // battlefield-only transient block ONLY on a departure to hand/library; a
    // battlefield→graveyard/exile departure deliberately PRESERVES it as
    // last-known information for death/LTB triggers. So a land played from the
    // graveyard (Icetill Explorer, Crucible of Worlds, Ramunap Excavator) or
    // from exile arrives still carrying `isTapped` / `damageMarked` /
    // `hasAttackedThisTurn` / granted abilities from its previous life — a land
    // that died TAPPED re-entered tapped. Every reanimation-style entry already
    // funnels through this same helper (`stageReanimatedOnBattlefield`); the
    // play-a-land entry is the one that didn't, so do it here, at the shared
    // settlement, rather than per-source. A from-hand play is a no-op (the card
    // has no battlefield history). Runs FIRST: `markEnteredThisTurn` and the
    // `willEnterTapped` write below must not be undone by the reset.
    //
    // CR 614.1c vs CR 400.7 (issue #2672) — except for the land's own "as it
    // enters" ANSWERS, which are part of how THIS object enters: re-applied on
    // the far side of the reset, ahead of the static passes that read them
    // (Multiversal Passage's `subtype-set`).
    // Issue #1239 — read before the reset below clears it: the
    // rider of the graveyard play permission this land was played with.
    const entryRiders = card.entryGrantRiders;
    resetBattlefieldTransientState(card, state);
    if (asEntersAnswers) restoreStagedEntryAnswers(card, asEntersAnswers);
    // CR 400.7 / 608.2h (issue #2001) — this is a genuine battlefield entry
    // (every `applyPlayLandFrom*` origin funnels here with the card already
    // moved to the battlefield). If this instance id held the battlefield
    // before and stamped an exile provenance link (a bounced-and-replayed
    // hideaway land, CR 702.75), that link belongs to a previous object —
    // drop it now, on THIS new object's entry, not at its departure. See
    // `clearExileLinksToEnteringSource`'s doc in state.ts. A land carrying
    // as-enters answers was parked, and `stageAsEntersEntry` cleared then:
    // clearing again would erase its own as-enters exile pile (CR 614.12a).
    if (!asEntersAnswers) clearExileLinksToEnteringSource(state, card.id);
    dropDelayedCapturesOfNewObject(state, card.id, {
        resolvingItemPopped: false,
    });
    retireDamageSource(state, card.id);
    forgetDamageToEnteringObject(state, card.id);
    unattachFromEnteringObject(state, card.id);

    // CR 305.2 — track the land drop.
    if (card.types.includes("Land")) {
        player.landsPlayedThisTurn = (player.landsPlayedThisTurn ?? 0) + 1;
        // CR 305.1 — the end-of-game count of lands played.
        addGameCount(player, "landsPlayed", 1);
    }

    // CR 302.6 — control-continuity clock (summoning sickness for manlands).
    markEnteredThisTurn(card, state.turn);

    // CR 702.131b / 702.131d — continuous Ascend check (`gre/cityBlessing.ts`),
    // run BEFORE the trigger scan below: "after a player gets the city's
    // blessing, continuous effects are reapplied before the game checks to see
    // if the game state or preceding events have matched any trigger
    // conditions". Gatherer (Ascend): "if your tenth permanent is a land you
    // play, players can't respond before you get the city's blessing".
    checkStaticDesignationGrants(state);

    // CR 616.1 — the as-enters "enter tapped" answer is a replacement too, so
    // an "enter untapped" one (Spelunking) applied after it wins.
    if (
        willEnterTapped ||
        (asEntersAnswers?.entersTapped && !shouldEnterUntapped(state, card))
    ) {
        card.isTapped = true;
    }

    // CR 121.6 / 614.1c (issue #1693) — the entry-counters self-replacement
    // applies at THIS entry site too. Every one of this helper's callers
    // (`applyPlayLand`, `applyPlayLandFromExile`, `applyPlayLandFromGraveyard`,
    // `applyPlayLandFromLibraryTop`, `finalizeLandEntry`'s play-source branch)
    // is a full permanent entry, so it
    // must run before the grant/static passes and before `emitPermanentEntered`
    // scans triggers — nothing may observe the permanent at zero counters.
    // Latent today (no shipped Land declares `entersWith`), wired so the site
    // cannot be the one that drifts when one does. The effect-entry branch of
    // `finalizeLandEntry` does NOT come through here — that land already got
    // its counters inside `stageReanimatedOnBattlefield`, so there is no
    // double application.
    // CR 702.44b (issue #2378) — a PLAYED land is never cast (CR 305.1: playing
    // a land uses no stack and is not a spell), so no mana was spent to cast
    // it and a sunburst count here is 0 by rule, not by accident. Stated
    // explicitly because `EntersWithCastValues.manaSpentToCast` is required.
    const cardId = (card.card as { id?: string } | undefined)?.id;
    applyEntersWithCounters(
        card,
        cardId ? (tryGetDefinition(cardId) ?? undefined) : undefined,
        { manaSpentToCast: {} },
        state
    );

    // CR 611.2 — two-way static-effect reconciliation (see step 5 above).
    applyExistingGrantsTo(state, card);
    beginApplyingStaticEffects(state, card);

    // CR 603.6a — ETB triggers see the permanent enter. CR 305.2 — `wasPlayed`
    // marks this as a PLAYED land (vs. one put onto the battlefield by an
    // effect) so "whenever you play a land" triggers (Fastbond, City of
    // Traitors) fire here but NOT on a fetch/tutor/reanimation entry.
    // CR 723.3a — "enters prepared", at every entry site.
    applyEntersPrepared(state, card);
    // Issue #1239 — "if you do, it gains '…'": granted as the
    // land enters, before the ETB scan.
    applyEntryGrantRiders(state, card, entryRiders);
    emitPermanentEntered(state, card, { wasPlayed: true });
    processPendingActionTriggers(state);

    // CR 704 — settle state-based actions.
    checkStateBasedActions(state);

    return card;
}

/** The zone array a play-land source zone names. */
function playSourceArray(
    holder: PlayerState,
    zone: PlayLandSourceZone
): CardInstanceState[] {
    switch (zone) {
        case "hand":
            return holder.hand;
        case "library-top":
            return holder.library;
        case "graveyard":
            return holder.graveyard;
        case "exile":
            return holder.exile;
    }
}

/** CR 614.1c / 614.12a (ADR 0100, issue #2672) — a land being PLAYED whose
 *  chosen face declares "as this land enters, choose …" makes those choices
 *  BEFORE it enters, and before anything else about the entry — its CR 614.12
 *  pay-choice included (Multiversal Passage: "choose a basic land type. Then
 *  you may pay 2 life"). Lifts the card out of the zone it is played from and
 *  parks it on the shared as-enters seam (`stageAsEntersEntry`, origin
 *  `"play"`); `resumePlayedLandEntry` replays the play once every choice is
 *  answered. Returns false, touching nothing, for a land that declares none.
 *
 *  The parking stack item is the top of the stack, exactly as for an effect
 *  park: empty for a land played at priority (CR 305.1 needs an empty stack,
 *  so the finalize hands priority back itself), the resolving item for a land
 *  played mid-resolution (`playLandForPlayer` — Word of Command, hideaway),
 *  which the finalize resumes (ADR 0100 D5). */
function parkPlayedLandOnAsEnters(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    sourceZone: PlayLandSourceZone,
    face: PlayLandFace,
    /** The player whose zone holds the card — differs from `player` only for
     *  a cross-player exile grant (issue #1156). */
    holder: PlayerState = player
): boolean {
    const owed = playLandFaceDefinition(card, face)?.entersWith?.asEnters;
    if (!owed || owed.length === 0) return false;
    const zone = playSourceArray(holder, sourceZone);
    const index = zone.findIndex((c) => c.id === card.id);
    if (index === -1) return false;
    zone.splice(index, 1);
    stageAsEntersEntry(
        state,
        card,
        player.id,
        "play",
        owed,
        state.stack[state.stack.length - 1]?.id,
        {
            playEntry: {
                sourceZone,
                sourcePlayerId: holder.id,
                ...(face === "front" ? {} : { face }),
            },
        }
    );
    return true;
}

/** The `"play"` entry tail (issue #2672): every "as it enters" choice of a
 *  parked played land is answered. Puts the card back where it was played from
 *  — the top of the library for a play-from-top, the zone's end otherwise —
 *  and replays the SAME `applyPlayLandFrom*` transition with
 *  its answers, so the land then raises its CR 614.12 pay-choice (the
 *  card back in its source zone, exactly where that park expects it) or
 *  settles. The permission was already checked and spent when the play began,
 *  so the replay dispatches on the recorded zone, never through
 *  `resolvePlayLandSourceZone`. */
export function resumePlayedLandEntry(
    state: GameState,
    entry: StagedEntry
): void {
    const play = entry.playEntry;
    if (!play) throw new Error("play-origin staged entry has no playEntry");
    const player = getPlayer(state, entry.controllerId);
    const holder = getPlayer(state, play.sourcePlayerId);
    const card = entry.card;
    const face = play.face ?? "front";
    // Snapshotted BEFORE the card goes back: a hidden zone's codec (the
    // library) keeps no instance state across a save point, so the answers
    // travel beside the card, never on it.
    const answers: StagedEntryAnswers = {
        ...stagedEntryAnswers(card),
        ...(entry.authoredEntry?.entersTapped ? { entersTapped: true } : {}),
    };
    switch (play.sourceZone) {
        case "hand":
            card.zone = "hand";
            holder.hand.push(card);
            break;
        case "library-top":
            card.zone = "library";
            holder.library.unshift(card);
            break;
        case "graveyard":
            card.zone = "graveyard";
            holder.graveyard.push(card);
            break;
        case "exile":
            card.zone = "exile";
            holder.exile.push(card);
            break;
    }
    replayLandPlay(state, player, card.id, play.sourceZone, face, answers);
}

/** CR 305.1 — the play of a land that sits in `sourceZone`, replayed through
 *  the `applyPlayLandFrom*` transition of that zone. The permission was
 *  checked and spent when the play began, so the replay dispatches on the
 *  zone, never through `resolvePlayLandSourceZone`. Shared by the `"play"`
 *  entry tail and by a rebuilt position that declares the entry in progress
 *  (`spec.landEntry`, issue #15033): either way the land parks on its "as it
 *  enters" choices or raises its CR 614.12 pay-choice exactly as the play
 *  did. */
export function replayLandPlay(
    state: GameState,
    player: PlayerState,
    cardInstanceId: string,
    sourceZone: PlayLandSourceZone,
    face: PlayLandFace,
    answers?: StagedEntryAnswers
): void {
    switch (sourceZone) {
        case "hand":
            applyPlayLand(state, player, cardInstanceId, face, answers);
            return;
        case "library-top":
            applyPlayLandFromLibraryTop(
                state,
                player,
                cardInstanceId,
                face,
                answers
            );
            return;
        case "graveyard":
            applyPlayLandFromGraveyard(
                state,
                player,
                cardInstanceId,
                face,
                answers
            );
            return;
        case "exile":
            applyPlayLandFromExile(
                state,
                player,
                cardInstanceId,
                face,
                answers
            );
            return;
    }
}

/** CR 614.12 — re-raises the pay-choice of a land an effect put onto the
 *  battlefield (`stageReanimatedOnBattlefield`'s deferred entry): the land is
 *  already there, tapped provisionally, its entry not yet announced. The cost
 *  is read off its definition, as that park reads it. False, touching
 *  nothing, for a permanent whose definition declares no such cost. */
export function reraiseEffectLandEntryChoice(
    state: GameState,
    controllerId: string,
    card: CardInstanceState
): boolean {
    const defId = (card.card as { id?: string }).id;
    const def = defId ? tryGetDefinition(defId) : undefined;
    if (!def?.entersTappedUnlessPay) return false;
    enqueueLandEntryChoice(
        state,
        controllerId,
        card.id,
        def.entersTappedUnlessPay,
        def.name,
        "battlefield"
    );
    return true;
}

/** Human-readable label for a land-entry pay-choice cost (CR 614.12). Kept
 *  minimal — the client renders the button from `choice.cost`; this is the
 *  secondary prompt text. Covers the life / mana / sacrifice legs the shock
 *  cycle and any future `entersTappedUnlessPay` land might carry. */
function payCostText(cost: MayPayCost): string {
    const norm = normalizeMayPayCost(cost);
    const parts: string[] = [];
    if (norm.life !== undefined && norm.life > 0)
        parts.push(`${norm.life} life`);
    if (norm.mana) {
        const symList = ["W", "U", "B", "R", "G", "C"] as const;
        for (let j = 0; j < symList.length; j++) {
            const sym = symList[j];
            const n = norm.mana[sym] ?? 0;
            for (let i = 0; i < n; i++) parts.push(`{${sym}}`);
        }
        const generic =
            (typeof norm.mana.X === "number" ? norm.mana.X : 0) +
            (norm.mana.C ?? 0);
        if (generic > 0 && !norm.mana.C) parts.unshift(`{${generic}}`);
    }
    if (norm.permanent) {
        // CR 118 threshold mode ("sacrifice any number … total power ≥ N") vs.
        // the fixed-cardinal "sacrifice N" (shock lands, cumulative upkeep) vs.
        // the return-to-hand leg (CR 400.7 / 118.9, ADR 0079).
        const leg = norm.permanent;
        parts.push(
            typeof leg.count === "object"
                ? `sacrifice creatures with total power ${leg.count.minTotalPower}`
                : leg.action === "return"
                  ? `return ${leg.count}`
                  : `sacrifice ${leg.count}`
        );
    }
    return parts.join(", ") || "the cost";
}

/** CR 614.12 / ADR 0051 — enqueue the stackless land-entry pay-choice for a
 *  shock land entering under `playerId`'s control. Freezes priority on the
 *  chooser. `landName` is the entering land's name, written into the prompt —
 *  pass `undefined` when the card's identity must stay hidden (a
 *  still-face-down exiled card, CR 406.3), which falls back to the generic
 *  "this land" wording.
 *
 *  `sourceZone` is REQUIRED and is recorded on the choice as
 *  `PendingChoice.landSourceZone`: the explicit, fail-closed discriminator
 *  `finalizeLandEntry` reads to find the land again on submit. It is a
 *  parameter rather than something the finalizer re-derives because a sniff
 *  cannot distinguish "not in any zone I thought to look in" from "not
 *  suspended at all" — the hand-then-library-top sniff it replaced silently
 *  could not see an exile or graveyard origin, which is why neither dared
 *  raise this choice and a shock land played from exile entered untapped for
 *  free (issue #1980). Requiring it means a NEW play origin breaks the build
 *  here instead of falling through to a wrong zone. */
export function enqueueLandEntryChoice(
    state: GameState,
    playerId: string,
    landInstanceId: string,
    cost: MayPayCost,
    landName: string | undefined,
    sourceZone: LandEntrySourceZone,
    /** CR 712.9 — the face this play chose, carried across the choice window
     *  so `finalizeLandEntry` puts the same face onto the battlefield the
     *  player named. Defaults to `"front"` (every land that is not modal). */
    face: PlayLandFace = "front",
    /** CR 614.1c / 614.12a (issue #2672) — the land's own as-enters answers,
     *  already made; recorded as `PendingChoice.landEntryAnswers`. */
    asEntersAnswers?: StagedEntryAnswers
): void {
    const name = landName ?? "this land";
    state.pendingChoices = state.pendingChoices ?? [];
    state.pendingChoices.push({
        stackItemId: "",
        step: 0,
        choiceId: `land-entry-${landInstanceId}`,
        playerId,
        zoneOwnerId: playerId,
        kind: "land-entry-tapped",
        landInstanceId,
        landSourceZone: sourceZone,
        ...(face === "front" ? {} : { landEntryFace: face }),
        ...(asEntersAnswers ? { landEntryAnswers: asEntersAnswers } : {}),
        cost,
        count: 1,
        prompt: `${landEntryOfferText(cost)}. If you don't, ${name} enters tapped.`,
        // CR 701.4a — a behold clause whose dominant pick (a permanent) runs
        // short and whose hand candidates differ asks WHICH card to reveal:
        // the payer's hand lights up exactly as for a may-pay hand pick.
        ...beholdPickFields(state, playerId, cost),
    });
    state.priorityPlayerId = playerId;
}

/** CR 614.12 / 701.4a — the offer half of the land-entry prompt: "You may pay
 *  2 life" for a pay clause, "You may behold a Jace" for a behold clause. */
function landEntryOfferText(cost: MayPayCost): string {
    const behold = normalizeMayPayCost(cost).behold;
    return behold
        ? `You may ${beholdLegText(behold)}`
        : `You may pay ${payCostText(cost)}`;
}

/** CR 701.4a — the `zone`/`candidateIds` pick fields of a behold clause that
 *  asks a pick, or none. */
function beholdPickFields(
    state: GameState,
    playerId: string,
    cost: MayPayCost
): { zone?: "hand"; candidateIds?: string[] } {
    const ids = mayPayBeholdPickCandidateIds(state, playerId, cost);
    return ids.length > 0 ? { zone: "hand", candidateIds: ids } : {};
}

/** The land a suspended `land-entry-tapped` choice is waiting on, together
 *  with the player whose zone currently holds it. `owner` differs from the
 *  acting player only for the cross-player exile grant (CR 400.7 / 305.1-analog,
 *  issue #1156 — Dauthi Voidwalker letting a card leave an OPPONENT's exile
 *  straight onto the caster's battlefield). */
type SuspendedLandSource = {
    card: CardInstanceState;
    owner: PlayerState;
    zone: "hand" | "library" | "graveyard" | "exile";
};

/** Locates the card a suspended `land-entry-tapped` choice is waiting on, in
 *  whichever zone it was being PLAYED from (CR 305) when the choice
 *  interrupted the entry. Driven by the choice's own `landSourceZone`
 *  discriminator, NOT by a search: each origin suspends before its zone move,
 *  so the card is exactly where its enqueue site said it was.
 *
 *  Returns `undefined` for `"battlefield"` (the effect-entry case: the land is
 *  already in play, so `finalizeLandEntry` falls through to its
 *  already-on-battlefield completion) and for a zone that no longer holds the
 *  card at all. `undefined` for the DISCRIMINATOR itself means a choice
 *  persisted before the field existed (issue #1980): fall back to the exact
 *  hand-then-library-top sniff that shipped before, which is what such a
 *  choice was enqueued under. */
function locateSuspendedLandSource(
    state: GameState,
    player: PlayerState,
    landInstanceId: string,
    sourceZone: LandEntrySourceZone | undefined
): SuspendedLandSource | undefined {
    switch (sourceZone) {
        case "hand": {
            const card = player.hand.find((c) => c.id === landInstanceId);
            return card ? { card, owner: player, zone: "hand" } : undefined;
        }
        case "library-top": {
            // Position-strict (index 0), mirroring the play-from-top
            // permission itself (CR 400.2 keeps the rest of the library
            // hidden). Priority is frozen on the chooser for the whole choice
            // window, so nothing can reorder the library underneath it.
            const top = player.library[0];
            return top && top.id === landInstanceId
                ? { card: top, owner: player, zone: "library" }
                : undefined;
        }
        case "graveyard": {
            const card = player.graveyard.find((c) => c.id === landInstanceId);
            return card
                ? { card, owner: player, zone: "graveyard" }
                : undefined;
        }
        case "exile": {
            // CR 400.7 / 305.1-analog (issue #1156) — exile is the one origin whose
            // owner may not be the acting player, so resolve it by search
            // rather than assuming `player`, exactly as
            // `applyPlayLandFromExile` does on its immediate path.
            const owner = state.players.find((p) =>
                p.exile.some((c) => c.id === landInstanceId)
            );
            const card = owner?.exile.find((c) => c.id === landInstanceId);
            return owner && card ? { card, owner, zone: "exile" } : undefined;
        }
        case "battlefield":
            return undefined; // effect entry — already in play
        case undefined: {
            const handCard = player.hand.find((c) => c.id === landInstanceId);
            if (handCard) {
                return { card: handCard, owner: player, zone: "hand" };
            }
            const top = player.library[0];
            if (top && top.id === landInstanceId) {
                return { card: top, owner: player, zone: "library" };
            }
            return undefined;
        }
    }
}

/** Whether the head choice is a land entry whose land is nowhere in `state`.
 *  True only of a view that hides it: a played land waits in its source zone
 *  (CR 614.12a), so an opponent's projection of a land played from hand names a
 *  card it cannot show, and {@link finalizeLandEntry} could not complete it. */
export function suspendedLandIsHidden(state: GameState): boolean {
    const head = state.pendingChoices?.[0];
    if (head?.kind !== "land-entry-tapped" || !head.landInstanceId) {
        return false;
    }
    return (
        !locateSuspendedLandSource(
            state,
            getPlayer(state, head.playerId),
            head.landInstanceId,
            head.landSourceZone
        ) && !findPermanent(state, head.landInstanceId)
    );
}

/** CR 614.12 / ADR 0051 — complete a suspended land-entry after the controller
 *  answers the pay-choice. `accept` pays the cost (caller/validator has already
 *  gated affordability) to skip the land's OWN tapped clause; declining taps
 *  it. Any OTHER tapped source (Kismet) still applies independently, so the
 *  final tapped bit is `shouldEnterTapped(state, card) || !accept` — the land's
 *  own contribution is the pay-choice, everything else comes through the shared
 *  oracle. `sourceZone` is the choice's own `PendingChoice.landSourceZone` —
 *  the caller reads it off the pending choice before shifting it out of the
 *  queue. Mutates `state`; returns the now-on-battlefield land. */
export function finalizeLandEntry(
    state: GameState,
    playerId: string,
    landInstanceId: string,
    cost: MayPayCost,
    accept: boolean,
    sourceZone?: LandEntrySourceZone,
    /** CR 712.9 — the choice's own `PendingChoice.landEntryFace`, read off
     *  the pending choice by the caller beside `landSourceZone`. Absent means
     *  `"front"`. */
    face: PlayLandFace = "front",
    /** CR 614.1c (issue #2672) — the choice's own
     *  `PendingChoice.landEntryAnswers`: the land's as-enters answers, made
     *  before this pay-choice. */
    asEntersAnswers?: StagedEntryAnswers,
    /** CR 701.4a — the hand card(s) the player chose to reveal for a behold
     *  clause, validated at the submit boundary. */
    beholdIds?: string[]
): CardInstanceState {
    const player = getPlayer(state, playerId);
    if (accept) {
        payMayPayCost(
            state,
            playerId,
            cost,
            undefined,
            undefined,
            undefined,
            undefined,
            beholdIds
        );
    }

    // Play-land path (CR 305): the land is still in the zone it is being PLAYED
    // from for the choice window — hand, the top of the library (Courser of
    // Kruphix), the graveyard (Icetill Explorer) or exile (a hideaway /
    // impulse-draw play permission). All four suspend before their zone move
    // and settle identically; only the zone the move reads differs, and
    // `locateSuspendedLandSource` reads it off the choice's own discriminator
    // instead of sniffing (issue #1980).
    const playSource = locateSuspendedLandSource(
        state,
        player,
        landInstanceId,
        sourceZone
    );
    if (playSource) {
        // Move it and run the full land-entry settlement (records the land
        // drop). Kismet-style forced-tapped is read from the PRE-move board.
        // A shock land declares no own `entersTapped(Unless)`, so
        // `shouldEnterTapped` returns only the battlefield-scanned replacement.
        // CR 712.9 — the face was chosen before the entry began and the
        // choice window sits inside that entry, so the stamp lands here, on
        // the far side of the window and still before the zone move. Same
        // ordering as the unsuspended paths: `shouldEnterTapped` below asks
        // about the LAND that is entering.
        stampChosenFace(state, playSource.card, face);
        const forcedTapped = shouldEnterTapped(state, playSource.card);
        // CR 616.1 — an "enter untapped" replacement outranks the declined
        // pay-choice too (the prompt is normally not raised under one).
        // Asked under the PLAYER's control: a cross-player exile card still
        // names its owner until `moveCardAcrossPlayers` re-stamps it.
        const willEnterTapped =
            forcedTapped ||
            (!accept &&
                !shouldEnterUntapped(state, {
                    ...playSource.card,
                    controllerId: player.id,
                }));
        const card =
            playSource.owner === player
                ? moveCard(
                      player,
                      landInstanceId,
                      playSource.zone,
                      "battlefield",
                      state
                  )
                : moveCardAcrossPlayers(
                      playSource.owner,
                      player,
                      landInstanceId,
                      "exile",
                      "battlefield"
                  );
        // CR 305.1-analog — the delayed exile play consumes its permission on
        // arrival, exactly like the immediate one; without this the grant
        // survives on the now-on-battlefield card (issue #1980).
        if (playSource.zone === "exile") consumeExilePlayGrant(card);
        return settleEnteredLand(
            state,
            player,
            card,
            willEnterTapped,
            asEntersAnswers
        );
    }

    // Effect-entry path (CR 614.12): the land was put onto the battlefield by an
    // effect (tutor / reanimation) and is ALREADY there, entered provisionally
    // tapped with its ETB deferred by `putReanimatedOnBattlefield`. Commit the
    // final tapped bit (paying skips only the land's OWN clause; Kismet still
    // applies independently, CR 616) and NOW emit the entry — but do NOT record
    // a land drop: only PLAYING a land does (CR 305.2).
    const card = findPermanent(state, landInstanceId);
    if (!card) {
        throw new Error("land-entry target is no longer on the battlefield");
    }
    const forcedTapped = shouldEnterTapped(state, card);
    card.isTapped =
        forcedTapped || (!accept && !shouldEnterUntapped(state, card));
    // CR 723.3a — "enters prepared", at every entry site.
    applyEntersPrepared(state, card);
    emitPermanentEntered(state, card);
    processPendingActionTriggers(state);
    checkStateBasedActions(state);
    return card;
}
