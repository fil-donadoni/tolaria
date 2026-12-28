// Determinization for the vs-AI Bot's ISMCTS search (ADR 0000, issue #112).
//
// Information-set Monte Carlo Tree Search reasons over the bot's OBSERVED
// state, where the opponent's hand + both players' library orders are hidden.
// `determinize(state, observerId, rng)` samples ONE plausible concrete world
// consistent with everything the observer knows: it re-deals the hidden cards
// uniformly at random into the hidden zones, while leaving every PUBLIC fact
// untouched. ISMCTS re-determinizes once per iteration so the tree is not
// overfit to a single guessed world (CR has no bearing here — this is a search
// device, never an authoritative state).
//
// What is hidden vs known, from `observerId`'s point of view:
//   * Observer's OWN hand     → known (kept exactly).
//   * Observer's OWN library  → contents may be known but ORDER generally is
//                               not; shuffle — EXCEPT the positions the
//                               observer legitimately knows (issue #1524).
//   * Opponent's hand         → hidden; its cards are indistinguishable from the
//                               opponent's library, so the two zones are pooled
//                               and re-dealt (a card the observer can't see could
//                               equally be in either zone).
//   * Opponent's library      → hidden; pooled with the opponent's hand.
//
// Public zones (battlefields, graveyards, exile, the stack, life totals, combat)
// are never touched. Zone COUNTS are always preserved: the opponent ends with
// the same hand size and library size, the observer with the same library size.
//
// PURE: clones via `cloneGameState`, draws only from the injected `rng`, never
// mutates the input. Given the same `rng` sequence it returns the same world.
//
// NOTE on the production projection: the bot consults its OWN wire viewpoint.
//   * The OBSERVER's library — since the state adapter rebuilds it
//     from the bot's real decklist (own-deck content is public to its owner),
//     so `determinizeObserver`'s shuffle does real work here: it hides the
//     ORDER the bot must not know while keeping the content the bot legitimately
//     does, re-sampling a plausible draw/fetch order every ISMCTS iteration.
//   * The OPPONENT's hidden zones arrive as counts with no identities (the
//     adapter fills them with opaque placeholders). BLIND — no entry in
//     `deckKnowledge` — pooling and re-dealing them is a faithful no-op, and
//     the bot searches without inventing specific opponent cards.
// Fed a full-information state (as the unit tests do), it re-deals for real.
//
// INFORMED SEATS (PRD #2787). When the caller supplies deck
// knowledge for a seat OTHER than the observer, that seat's hidden zones stop
// being re-dealt and start being SAMPLED from the cards its decklist still
// admits (`unseenRemainder`). This is the difference between imagining an
// opponent who has surrendered — placeholders resolve to no `CardDefinition`,
// so the simulated opponent never casts anything from this moment to the end
// of the game, a systematic optimism no search budget can correct — and one who
// holds real cards and plays them.
//
// The sample REPLACES the seat's current hidden contents rather than permuting
// them, and that is the point on a full-information state: the observer is not
// entitled to what is actually in that hand, so re-deriving it from the
// decklist is what models the observer's ignorance faithfully. On a
// wire-projected state there is nothing to discard — those slots held
// placeholders.
//
// Except where the observer HAS been shown a hidden card (`knownTo`): a
// face-up-revealed hand card, a scry-kept top card, a searched pile. Those keep
// their real instances and are struck from the pool, so the sample fills only
// the slots that are genuinely unknown. Overwriting them would be strictly
// worse than the blind path — which at least MOVES the real instance rather
// than deleting it — and would have the bot forget a card it is looking at.
//
// The observer's OWN seat never takes this path even when it has an entry: the
// bot sees its own hand, and re-sampling it would DESTROY information the bot
// legitimately has (`determinizeObserver` keeps the hand and shuffles only the
// library order).

// BLINDED SEATS (issue #2791, PRD #2787) — the ladder's information-REMOVAL
// knob, and the only caller is a `SearchVariant`. `opponentModel: "blind"`
// gives every non-observer seat opaque placeholders in every slot the observer
// has not been shown, whatever the state holds.
//
// It exists because the two paths above are near-indistinguishable on the state
// the ladder actually plays: headless self-play searches the FULL-INFORMATION
// state, where `determinizeOpponent` pools the opponent's real hand with its
// real library and re-deals — i.e. it samples the TRUE remainder, which is what
// `unseenRemainder` reconstructs. So the ladder's default seat is ALREADY
// deck-informed, and measuring "informed vs blind" there needs the blind arm to
// be manufactured. (The two are not exactly equal — the informed path also
// KEEPS `knownTo` hand cards, and its pool does not rule out copies the
// observer cannot read — but neither difference is the opponent-modelling
// ceiling; `searchVariant.ts` § `opponent-blind` carries the derivation.) Live
// play gets its blindness for free from the wire projection and never sets
// this.

import { sampleSecretNumbers } from "./numberBinding";
import type { CardInstanceState, GameState, PlayerState } from "./state";
import { cloneGameState } from "./clone";
import { PLACEHOLDER_CARD_ID } from "./constants";
import { tryGetDefinition } from "../cards";
import {
    knowledgeFor,
    unseenRemainder,
    type DeckKnowledgeBySeat,
} from "./deckKnowledge";
import {
    assertTrueHandModel,
    type OpponentModel,
    type TrueHandModel,
} from "./ai/searchVariant";
import {
    computeLibraryTopLookedAtPlayers,
    computeLibraryTopRevealedPlayers,
} from "./libraryReveal";
import { knownLibraryIndices, openPeekTopCount } from "./libraryKnownRuns";
import { derivedSeed, sampleWithRng, shuffleWithRng } from "./rng";

/** Re-tag an instance's zone so the world stays internally consistent after a
 *  card is dealt into a different hidden zone. */
function inZone(
    card: CardInstanceState,
    zone: CardInstanceState["zone"]
): CardInstanceState {
    card.zone = zone;
    return card;
}

/** Sample one plausible world consistent with `observerId`'s observations.
 *  Public state is identical to the input; hidden zones are re-dealt uniformly
 *  at random while preserving every zone's card count. Pure.
 *
 *  `deckKnowledge` names the seats whose decklist the search is allowed to
 *  know (issue #2789). A seat listed here, other than the observer, has its
 *  hidden zones SAMPLED from that decklist's unseen remainder instead of
 *  re-dealt from its own contents; every other seat is unchanged, so a call
 *  without this argument behaves exactly as it did before it existed.
 *
 *  `opponentModel` is the ladder-only override (issue #2791): `"blind"` gives
 *  every non-observer seat opaque placeholders in the slots the observer has
 *  not been shown, whatever the state holds and whatever `deckKnowledge` says.
 *  `undefined`/`null` — live play and every test that installs no variant —
 *  leaves the branch below exactly as it was. A `TrueHandModel` makes THIS
 *  world a true-hand world: the caller picks which worlds those are
 *  (`worldOpponentModel`), and every non-observer seat must have its Hand
 *  supplied, or the call throws. */
export function determinize(
    state: GameState,
    observerId: string,
    rng: () => number,
    deckKnowledge?: DeckKnowledgeBySeat,
    opponentModel?: OpponentModel | null
): GameState {
    const next = cloneGameState(state);

    // CR 401.5 (issue #1095) — a library whose top card is continuously
    // revealed (Goblin Spy) is PUBLIC at index 0 to every player, the observer
    // included. That card must survive determinization pinned where it is:
    // re-sampling it would have the search reason about a top card the bot can
    // plainly see is something else. Derived from the (public) battlefield, so
    // the observer is entitled to it whichever side the source is on.
    const topRevealed = computeLibraryTopRevealedPlayers(next);
    // CR 401.5 (issue #2398) — the ASYMMETRIC half: "you may look at the top
    // card of your library" (Bolas's Citadel) is not public, so it pins the
    // top card only for the OBSERVER'S OWN library. Pinning an opponent's
    // looked-at top would hand the search information the bot cannot have;
    // NOT pinning the observer's own would have it re-sample a card it is
    // looking at right now.
    const topLookedAt = computeLibraryTopLookedAtPlayers(next);
    // Issue #2996 — the OPEN top-N look choice (scry / surveil / Explore's
    // keep-or-bin, Impulse). Its looked-at cards are face-up in the observer's
    // own picker but carry no `knownTo` until the choice is applied, so
    // re-dealing them would have the search decide "keep this card on top"
    // about a card that is not there — and the resume path then throws,
    // because the kept cards are no longer the library's top run. The queue
    // head is the only answerable choice, so it is read once here.
    const headChoice = next.pendingChoices?.[0];

    // Issue #3533 — a `blind` world may carry no decklist knowledge of any
    // kind, and the root's colour evidence (`GameState.deckColorKnowledge`,
    // stamped once by `searchWithTrace`) rides in on the clone above. The
    // search never stamps a root under this model, so this is the invariant
    // held from the second end rather than a live path: a world this function
    // returns is blind or it is not, whatever reached it.
    if (opponentModel === "blind") next.deckColorKnowledge = undefined;
    const trueHands =
        opponentModel && opponentModel !== "blind"
            ? suppliedTrueHands(opponentModel)
            : null;

    // A number another player chose hidden is as unknown as their Hand.
    for (let i = 0; i < next.stack.length; i++) {
        const item = next.stack[i];
        if (!item.collectedChoices) continue;
        item.collectedChoices = sampleSecretNumbers(
            item.collectedChoices,
            observerId,
            rng
        );
    }

    const playerList = next.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const pinTop =
            topRevealed.has(player.id) ||
            (player.id === observerId && topLookedAt.has(player.id));
        // ADR 0026 (issue #1524) — every position this observer legitimately
        // knows, from the SAME derivation the wire projection grants them
        // with (`knownLibraryIndices`): the witnessed placements, the contiguous
        // known run from the top, the contiguous known run from the bottom, and
        // the CR 401.5 index-0 carve-out above. Re-sampling any of them would have the search
        // reason about a card the bot can plainly see is something else — the
        // scry-to-top the bot instantly forgot, before this.
        const pinned = new Set(
            knownLibraryIndices(
                player.library,
                observerId,
                pinTop,
                openPeekTopCount(headChoice, player.id, observerId)
            )
        );
        if (player.id === observerId) {
            // Own hand is known; only the UNKNOWN library order is hidden.
            determinizeObserver(player, rng, pinned);
            continue;
        }
        // CR 400.11a — another seat's sideboard is hidden and is no zone a
        // re-deal could sample: the observer knows nothing of it, so the
        // world holds none (a full-information search state must not let the
        // bot simulate the opponent's Wish with perfect knowledge).
        delete player.outsideGame;
        // The ladder's information-removal knob wins over everything below
        // (issue #2791): a blinded seat holds nothing the observer has not
        // been shown, so neither its real contents nor a decklist may leak in.
        if (opponentModel === "blind") {
            determinizeBlindedOpponent(player, observerId, rng, pinned);
            continue;
        }
        // A decklist for this seat turns the re-deal into a SAMPLE from what
        // that decklist still admits (issue #2789).
        const deckCardIds = knowledgeFor(deckKnowledge, player.id);
        if (trueHands) {
            determinizeTrueHandOpponent(
                next,
                player,
                trueHandFor(trueHands, player.id),
                deckCardIds,
                observerId,
                rng,
                pinned
            );
        } else if (deckCardIds) {
            determinizeInformedOpponent(
                next,
                player,
                deckCardIds,
                observerId,
                rng,
                pinned
            );
        } else {
            // Opponent hand + library are both hidden and interchangeable.
            determinizeOpponent(player, observerId, rng, pinned);
        }
    }

    return next;
}

/** The opponent model world `worldIndex` of a search runs under. Only a
 *  true-hand model varies by world: a world holds the true Hand iff
 *  floor((k+1)·share) > floor(k·share), so the first n worlds hold it exactly
 *  floor(n·share) times, spread evenly, and which worlds they are depends on
 *  the index alone — never on the rng stream, so a Dose Arm's share is the
 *  same for every seed. Exact for a share floating point holds exactly (the
 *  arms' 1, 0.5, 0.25); another share may land one world off. A world that does not hold it runs the
 *  ordinary Determinization (`null`). */
export function worldOpponentModel(
    model: OpponentModel | null,
    worldIndex: number
): OpponentModel | null {
    if (model === null || model === "blind") return model;
    const { share } = model;
    return Math.floor((worldIndex + 1) * share) > Math.floor(worldIndex * share)
        ? model
        : null;
}

/** Give `world` a future of its own: a PRNG seed derived from the state's
 *  seed and `worldIndex`, so a coin flip, a random discard or a shuffle the
 *  playout reaches draws a fresh outcome in each world.
 *
 *  The game's future random outcomes are hidden from every player like a
 *  library's order. A world that kept the real `rngSeed`/`rngCounter` handed
 *  every playout the SAME draw, the one the game will actually make. The search
 *  then read the result of a coin flip before choosing to flip it, and the
 *  verdict followed the seed instead of the odds: a spell whose two arms were
 *  worth casting on average was passed over whenever the real flip lost.
 *  Mutates `world` (a determinized clone). The index is supplied by the caller,
 *  so the derivation draws from no stream and leaves every other sample of the
 *  world as it was. */
export function resampleWorldFuture(
    world: GameState,
    worldIndex: number
): void {
    world.rngSeed = derivedSeed(world.rngSeed, worldIndex);
}

/** Split a library into the cards held at `pinned` indices (keyed by index) and
 *  the rest, in order. The two together always account for every card, so a
 *  caller that re-deals `unpinned` and hands it back to `placeAtPinned` cannot
 *  change the library's SIZE — which is a public fact the deck-out SBA reads
 *  (CR 704.5b). */
function splitPinned(
    library: CardInstanceState[],
    pinned: ReadonlySet<number>
): {
    held: Map<number, CardInstanceState>;
    unpinned: CardInstanceState[];
} {
    const held = new Map<number, CardInstanceState>();
    const unpinned: CardInstanceState[] = [];
    library.forEach((card, index) => {
        if (pinned.has(index)) held.set(index, card);
        else unpinned.push(card);
    });
    return { held, unpinned };
}

/** Rebuild a library of `length` cards with every pinned index holding exactly
 *  the card it held before, and `fill` (already re-dealt) flowing into the gaps
 *  in order. `fill.length` must be `length - held.size`, which `splitPinned`
 *  guarantees for every caller here. */
function placeAtPinned(
    length: number,
    held: Map<number, CardInstanceState>,
    fill: CardInstanceState[]
): CardInstanceState[] {
    if (fill.length !== length - held.size) {
        // Fail LOUD. A short `fill` would leave `undefined` in a library slot
        // rather than throw, and a hole there is a corrupt world the search
        // would happily keep expanding — the deck-out SBA (CR 704.5b) still
        // counts the slot, so nothing downstream notices.
        throw new Error(
            `determinize: ${fill.length} card(s) to fill ${length - held.size} unpinned library slot(s)`
        );
    }
    const out: CardInstanceState[] = [];
    let next = 0;
    for (let index = 0; index < length; index++) {
        const kept = held.get(index);
        out.push(kept ?? fill[next++]);
    }
    return out;
}

/** The observer keeps its hand; its library keeps its size but the positions it
 *  does NOT know are reshuffled. `pinned` holds every position it DOES know
 *  (issue #1524) — a scry keep, a Brainstorm put-back, cards ordered onto the
 *  bottom, and the CR 401.5 continuously-revealed top — in place, because none
 *  of that is hidden information and re-sampling it would delete knowledge the
 *  bot legitimately has. */
function determinizeObserver(
    player: PlayerState,
    rng: () => number,
    pinned: ReadonlySet<number>
): void {
    if (pinned.size === 0) {
        player.library = shuffleWithRng(player.library, rng);
        return;
    }
    const { held, unpinned } = splitPinned(player.library, pinned);
    player.library = placeAtPinned(
        player.library.length,
        held,
        shuffleWithRng(unpinned, rng)
    );
}

/** Pool the opponent's hand + library — indistinguishable to the observer —
 *  shuffle, then re-deal the hand's unknown slots and the library, preserving
 *  both counts.
 *
 *  `pinned` withholds those library positions from the pool ENTIRELY and puts
 *  their real cards straight back at their own indices: a card the observer has
 *  been shown (a CR 401.5 revealed top, a fateseal, a surveil aimed at this
 *  opponent) can neither move nor turn up in the opponent's hand (issue
 *  #1524). Every unpinned position is still pooled and re-dealt exactly as
 *  before.
 *
 *  A HAND card the observer has been shown (`knownTo` names it — a look-at-hand
 *  effect, a reveal) is withheld the same way and stays in the hand with its
 *  own instance id (issue #10436, ADR 0026): what the observer was shown is a
 *  fact, not a guess — the entitlement `fillHiddenZonesFrom` already grants on
 *  the informed and blinded paths. Pooling it was what had a "look at their
 *  hand, you may take a card" pick decline every time: the open choice's
 *  `candidateIds` named cards the world had dealt into the library. */
function determinizeOpponent(
    player: PlayerState,
    observerId: string,
    rng: () => number,
    pinned: ReadonlySet<number>
): void {
    const keptHand = player.hand.filter(
        (c) => c.knownTo?.includes(observerId) === true
    );
    if (pinned.size === 0 && keptHand.length === 0) {
        // The production norm — opponent library and hand knowledge are rare,
        // and this runs once per seat per ISMCTS iteration. Same short-circuit
        // `determinizeObserver` takes.
        const handSize = player.hand.length;
        const pool = shuffleWithRng(player.hand.concat(player.library), rng);
        player.hand = pool.slice(0, handSize).map((c) => inZone(c, "hand"));
        player.library = pool.slice(handSize).map((c) => inZone(c, "library"));
        return;
    }
    const unknownHand =
        keptHand.length === 0
            ? player.hand
            : player.hand.filter(
                  (c) => c.knownTo?.includes(observerId) !== true
              );
    const handSlots = unknownHand.length;
    const { held, unpinned } = splitPinned(player.library, pinned);
    const pool = shuffleWithRng(unknownHand.concat(unpinned), rng);
    player.hand = keptHand
        .concat(pool.slice(0, handSlots))
        .map((c) => inZone(c, "hand"));
    const fill = pool.slice(handSlots).map((c) => inZone(c, "library"));
    player.library = placeAtPinned(player.library.length, held, fill);
}

/** One imagined hidden card, hydrated from its definition so a simulated
 *  draw → cast reads a fully-formed card — the same shape the state adapter's
 *  `makeRealInstance` builds for a known library.
 *
 *  The instance id is namespaced `imagined:` and carries the zone plus the
 *  slot, so it can never collide with a real instance id, with the adapter's
 *  `libcard:` / `placeholder:` ids, or with the SAME seat's other hidden zone
 *  at the same index — instance ids key the search's choice candidates and its
 *  dominance memo, and two cards sharing one id there is a silent mis-match. */
function imagineCard(
    playerId: string,
    zone: "hand" | "library",
    index: number,
    cardId: string
): CardInstanceState {
    const def = tryGetDefinition(cardId);
    return {
        id: `imagined:${zone}:${playerId}:${index}`,
        card: { id: cardId },
        types: def?.types ?? [],
        subtypes: def?.subtypes ?? [],
        power: def?.power,
        toughness: def?.toughness,
        staticAbilities: def?.staticAbilities ?? [],
        controllerId: playerId,
        ownerId: playerId,
        zone,
        isTapped: false,
    };
}

/** The "we ran out of decklist" filler. Deck accounting drifts (a card that
 *  left the game, a sideboard swap, a token that was never in the deck), and
 *  the zone COUNTS are public facts that must survive regardless: an imagined
 *  library one card short would deck the opponent out early (CR 704.5b) and
 *  hand the bot a phantom win. Opaque on purpose — a placeholder resolves to
 *  no `CardDefinition`, so `getLegalActions` never offers it as a move. */
function unknownCard(
    playerId: string,
    zone: "hand" | "library",
    index: number
): CardInstanceState {
    return {
        id: `imagined:${zone}:${playerId}:${index}`,
        card: { id: PLACEHOLDER_CARD_ID },
        controllerId: playerId,
        ownerId: playerId,
        zone,
        types: [],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
    };
}

/** Sample an INFORMED opponent's hidden zones from their decklist (issue
 *  #2789). Hand and library are filled from the unseen remainder — the
 *  decklist minus every copy already accounted for in a public zone — so the
 *  bot reasons about an opponent holding cards that deck could still be
 *  holding, and never a fifth copy of a four-of.
 *
 *  Both hidden zones are drawn from ONE shuffled pool, exactly as the blind
 *  path pools hand and library: a card the observer cannot see could equally be
 *  in either zone, and splitting the draws would make the hand and the library
 *  independently sampled from the same finite multiset — which double-counts.
 *
 *  `pinned` withholds those library positions from the sample entirely and puts
 *  their real cards straight back AT THEIR OWN INDICES (issue #1524): a card
 *  the observer has been shown — the CR 401.5 continuously-revealed top, a
 *  fateseal, a surveil aimed at this opponent — can neither move nor be
 *  replaced by a guess. Their identities are also struck from the remainder
 *  first, or a card the observer is looking at right now could be dealt a
 *  second time into the hand. */
function determinizeInformedOpponent(
    state: GameState,
    player: PlayerState,
    deckCardIds: readonly string[],
    observerId: string,
    rng: () => number,
    pinned: ReadonlySet<number>
): void {
    // A hidden-zone card the observer HAS been shown is not a guess to make —
    // it is a fact to keep. `knownTo` is the engine's record of exactly that
    // (a look effect adds the looker, a reveal adds everyone, face-down exile
    // adds the controller), and it is how a face-up-revealed hand card, a
    // scry-kept top card and a searched pile all reach here.
    //
    // Replacing one of those with a sampled guess is strictly worse than the
    // blind path, which at least MOVES the real instance instead of deleting
    // it: the bot would forget a card it is looking at right now — and it bites
    // hardest exactly when it matters, since a revealed opponent hand is
    // usually revealed because the bot is mid-decision over it.
    //
    // For the LIBRARY that fact now includes the card's POSITION, so the kept
    // cards come from the pinned-index split rather than a `filter` that
    // collapsed them all to the front.
    //
    // THE TRADE that split makes (issue #1524). A known card BURIED between
    // unknowns is contiguous with neither end, so ADR 0026 does not grant its
    // position and it is no longer kept: its id goes back in the pool and can
    // be re-dealt into the hand, i.e. the observer loses "X is in the LIBRARY"
    // as well as "X is 4th". That is a smaller false belief than the one it
    // replaces — the old filter FABRICATED a near-top position for it, which
    // the bot would then value its next draw against — and it makes this path
    // agree with the blind `determinizeOpponent`, which has always pooled such
    // cards with the hand. Keeping the zone while re-sampling the position is
    // a third behaviour NEITHER path has; it belongs to both at once, not
    // here.
    fillHiddenZonesFrom(
        player,
        unseenRemainder(state, player, deckCardIds, observerId),
        observerId,
        rng,
        pinned
    );
}

/** The validated Hands of a true-hand model. */
function suppliedTrueHands(
    model: TrueHandModel
): NonNullable<TrueHandModel["hands"]> {
    assertTrueHandModel(model);
    return model.hands!;
}

/** The supplied true Hand of seat `playerId`; a seat the harness supplied
 *  none for refuses, never falls back to the ordinary draw. */
function trueHandFor(
    hands: NonNullable<TrueHandModel["hands"]>,
    playerId: string
): readonly string[] {
    const hand = hands.find((h) => h.playerId === playerId);
    if (!hand) {
        throw new Error(
            `determinize: the true-hand opponent model holds no true Hand ` +
                `for seat ${playerId} (supplied: ` +
                `${hands.map((h) => h.playerId).join(", ")}).`
        );
    }
    return hand.cardIds;
}

/** A true-hand world for an opponent seat (the Arm Census's Clairvoyant and
 *  Dose arms): the hand holds exactly the supplied true Hand, and the library
 *  is sampled from what is left once that Hand is struck.
 *
 *  What is left is the Unseen Remainder when the seat's decklist is known
 *  (the wire viewpoint the production client searches, where the state's own
 *  hidden cards are placeholders), else the seat's own hidden cards (a
 *  full-information state, where they ARE the remainder; on a wire state
 *  with no decklist they are placeholders, and the library stays unknown
 *  cards, as on the informed path when a list runs out). Hand cards the
 *  observer was shown and pinned library positions keep their real
 *  instances, exactly as on the informed path; the library's unpinned order
 *  is re-sampled. A Hand that cannot be this seat's — the wrong size, or
 *  missing a card the observer was shown — throws: the harness supplied the
 *  wrong one, and searching on would measure a different position. */
function determinizeTrueHandOpponent(
    state: GameState,
    player: PlayerState,
    trueHand: readonly string[],
    deckCardIds: readonly string[] | undefined,
    observerId: string,
    rng: () => number,
    pinned: ReadonlySet<number>
): void {
    if (trueHand.length !== player.hand.length) {
        throw new Error(
            `determinize: the supplied true Hand for ${player.id} holds ` +
                `${trueHand.length} card(s); the hand holds ${player.hand.length}.`
        );
    }
    const keptHand: CardInstanceState[] = [];
    const unknownHand: CardInstanceState[] = [];
    for (let i = 0; i < player.hand.length; i++) {
        const card = player.hand[i];
        if (card.knownTo?.includes(observerId) === true) keptHand.push(card);
        else unknownHand.push(card);
    }
    const toPlace = [...trueHand];
    for (let i = 0; i < keptHand.length; i++) {
        const id = String(keptHand[i].card.id ?? "");
        const at = toPlace.indexOf(id);
        if (at < 0) {
            throw new Error(
                `determinize: the observer was shown ${id} in ${player.id}'s ` +
                    `hand, and the supplied true Hand lacks it.`
            );
        }
        toPlace.splice(at, 1);
    }

    const { held, unpinned } = splitPinned(player.library, pinned);
    let remainder: string[];
    if (deckCardIds) {
        remainder = unseenRemainder(state, player, deckCardIds, observerId);
        strikeCardIds(
            remainder,
            [...held.values(), ...keptHand].map((c) => String(c.card.id ?? ""))
        );
    } else {
        remainder = unknownHand
            .concat(unpinned)
            .map((c) => String(c.card.id ?? ""))
            .filter((id) => id !== PLACEHOLDER_CARD_ID);
    }
    strikeCardIds(remainder, toPlace);

    const pool = sampleWithRng(remainder, unpinned.length, rng);
    player.hand = keptHand
        .map((c) => inZone(c, "hand"))
        .concat(toPlace.map((id, i) => imagineCard(player.id, "hand", i, id)));
    const fill = Array.from({ length: unpinned.length }, (_, i) =>
        i < pool.length
            ? imagineCard(player.id, "library", i, pool[i])
            : unknownCard(player.id, "library", i)
    );
    player.library = placeAtPinned(player.library.length, held, fill);
}

/** Remove one copy of each of `ids` from the multiset `remainder` (a copy it
 *  does not hold is skipped: deck accounting drifts). Mutates `remainder`. */
function strikeCardIds(remainder: string[], ids: readonly string[]): void {
    for (let i = 0; i < ids.length; i++) {
        const at = remainder.indexOf(ids[i]);
        if (at >= 0) remainder.splice(at, 1);
    }
}

/** Blind an opponent seat outright (issue #2791) — the LADDER's
 *  information-removal knob, never a production path.
 *
 *  It is `determinizeInformedOpponent` with an EMPTY remainder, and that is
 *  the whole implementation: every hidden slot the observer has not been shown
 *  falls through to `unknownCard`, exactly as it does when a real decklist runs
 *  out. What comes back is the live client's own epistemic state — the wire
 *  projection fills an opponent's hidden zones with opaque placeholders, and a
 *  placeholder resolves to no `CardDefinition`, so the simulated opponent never
 *  casts anything again.
 *
 *  Why it must exist as a knob at all: the ladder plays HEADLESS on the
 *  full-information state, where the blind path pools the opponent's REAL hand
 *  with its REAL library and re-deals — i.e. it already samples from the true
 *  remainder. Without this, "informed vs blind" is unmeasurable there, because
 *  both arms are informed (`searchVariant.ts` § `opponent-blind`).
 *
 *  `pinned` and `knownTo` still hold: a card the observer has been SHOWN is a
 *  fact, not a guess, and blinding is about what it was never shown. */
function determinizeBlindedOpponent(
    player: PlayerState,
    observerId: string,
    rng: () => number,
    pinned: ReadonlySet<number>
): void {
    fillHiddenZonesFrom(player, [], observerId, rng, pinned);
}

/** Fill a non-observer seat's unknown hidden slots from `remainder` (a card-id
 *  multiset, drawn in random order), keeping every slot the observer is
 *  entitled to see. Shared by the informed and blinded paths above — they
 *  differ ONLY in what they put in the pool, so the accounting below is
 *  written once. `remainder` is mutated. */
function fillHiddenZonesFrom(
    player: PlayerState,
    remainder: string[],
    observerId: string,
    rng: () => number,
    pinned: ReadonlySet<number>
): void {
    const { held, unpinned } = splitPinned(player.library, pinned);
    const keptHand = player.hand.filter(
        (c) => c.knownTo?.includes(observerId) === true
    );
    const handSlots = player.hand.length - keptHand.length;
    const librarySlots = unpinned.length;

    // Strike every already-placed card from the pool, or it could be dealt a
    // SECOND time into a slot the observer cannot see.
    const cList = [...held.values(), ...keptHand];
    for (let j = 0; j < cList.length; j++) {
        const c = cList[j];
        const at = remainder.indexOf(String(c.card.id ?? ""));
        if (at >= 0) remainder.splice(at, 1);
    }

    // Draw only as many cards as there are slots to fill: a partial
    // Fisher-Yates over the remainder, never a shuffle of all of it. Where the
    // slots cover the whole remainder (the usual case — hand plus library is
    // most of the decklist) it is the same shuffle, call for call.
    const pool = sampleWithRng(remainder, handSlots + librarySlots, rng);
    let taken = 0;
    const draw = (zone: "hand" | "library", index: number) =>
        taken < pool.length
            ? imagineCard(player.id, zone, index, pool[taken++])
            : unknownCard(player.id, zone, index);

    // Known cards keep their real instances (and their real ids, which a move
    // naming one must round-trip to the server with); the unknown slots around
    // them are sampled.
    player.hand = keptHand
        .map((c) => inZone(c, "hand"))
        .concat(Array.from({ length: handSlots }, (_, i) => draw("hand", i)));
    const fill = Array.from({ length: librarySlots }, (_, i) =>
        draw("library", i)
    );
    player.library = placeAtPinned(player.library.length, held, fill);
}
