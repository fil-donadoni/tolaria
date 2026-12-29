// ADR 0026 / PRD #338 — WHICH library positions a given viewer legitimately
// knows. ONE derivation, two consumers (issue #1524).
//
// A library is a hidden zone (CR 400.2), but a scry keep, a Brainstorm
// put-back, an Impulse/Stock Up bottoming, a public insert and the CR 401.5
// continuous top reveal all leave the viewer knowing a card AND its position.
// This module turns the per-card records into the set of INDICES the viewer is
// entitled to. Identity and position are separate facts, and two rules follow:
//
//   A PLACEMENT RECORD DECIDES ALONE. `libraryPositionKnownTo` names who saw
//   the card put where it is (a public insert: everyone; a private put-back:
//   its owner). A player it names knows the position at any depth, because a
//   witnessed placement stays trackable through ordinary library traffic. A
//   player it omits does not, even one in `knownTo`: an opponent who saw a card
//   revealed in hand knows what it is, but not where a put-back put it.
//
//   WITH NO RECORD, ONLY THE ENDS COUNT. A look, scry or reveal grants through
//   `knownTo`, and only the two CONTIGUOUS runs from each END honour it — the
//   run from the TOP and the run from the BOTTOM. A scry-known card pushed into
//   the middle by a later Stock Up is contiguous with neither end, so it reads
//   as a face-down back again. The instance keeps its `knownTo` (nothing
//   mutates); the derivation simply stops granting it.
//
// WHY THIS IS A MODULE AND NOT TWO COPIES. The wire projection
// (`projectLibrary`) decides what a client is shown; `determinize` decides
// what the bot's ISMCTS search is allowed to keep pinned across iterations.
// Those two must agree exactly: a search that pinned MORE than the projection
// granted would be reasoning about cards the viewer was never shown, and one
// that pinned less would throw away knowledge the viewer demonstrably has
// (the pre-#1524 behaviour — the bot forgot a card it had just scryed to the
// top). Two parallel derivations of "what does this viewer know" is precisely
// the drift this file exists to make impossible.

import type { CardInstanceState, PendingChoice } from "./state";

/** ADR 0026 — the indices of `library` that `viewerId` legitimately knows: the
 *  contiguous run from the top, then the contiguous run from the bottom, then
 *  every other position the placement records grant the viewer.
 *
 *  Returned TOP RUN ASCENDING, BOTTOM RUN DESCENDING, then the rest ascending —
 *  the runs in the order `PublicLibrary.known[]` has always been emitted in.
 *  Each index appears exactly once: the bottom scan stops at the top run's
 *  boundary, and the last pass covers only what lies between the two runs.
 *
 *  `topRevealed` is the CR 401.5 continuous reveal, symmetric or asymmetric, a
 *  second SOURCE of the same knowledge rather than a second mechanism: it makes
 *  index 0 — and only index 0 — known independently of the records. It is
 *  derived from the battlefield on every call (`libraryReveal.ts`), never
 *  stored, so it cannot go stale.
 *
 *  `peekedTop` is the THIRD such source (issue #2996): while a top-N look
 *  choice is OPEN, the chooser is staring at those cards in the picker — the
 *  wire projection hands them over face-up as `libraryPeek`
 *  (`exposeLibraryPeek`, `gameProjections.ts`) — but nothing has stamped
 *  `knownTo` yet, because the scry / surveil grant only happens when the
 *  choice is APPLIED. Without it `determinize` re-deals the very cards the
 *  open choice's `candidateIds` name, and the resume path then throws
 *  ("Card … not in kept top of library") because the kept cards are no longer
 *  the library's top run. It makes indices `[0, peekedTop)` known
 *  independently of the records, so the run scan continues past them into any
 *  genuinely-known card beneath — see {@link openPeekTopCount}. */
export function knownLibraryIndices(
    library: readonly CardInstanceState[],
    viewerId: string,
    topRevealed: boolean = false,
    peekedTop: number = 0
): number[] {
    const sawPlacement = (card: CardInstanceState): boolean =>
        card.libraryPositionKnownTo?.includes(viewerId) ?? false;
    const knows = (card: CardInstanceState, index: number): boolean =>
        (topRevealed && index === 0) ||
        index < peekedTop ||
        (card.libraryPositionKnownTo
            ? sawPlacement(card)
            : (card.knownTo?.includes(viewerId) ?? false));

    const indices: number[] = [];
    // Top run: [0, topEnd).
    let topEnd = 0;
    while (topEnd < library.length && knows(library[topEnd], topEnd)) {
        indices.push(topEnd);
        topEnd++;
    }
    // Bottom run: [bottomStart, length), scanning up but never crossing topEnd.
    let bottomStart = library.length;
    while (
        bottomStart > topEnd &&
        knows(library[bottomStart - 1], bottomStart - 1)
    ) {
        bottomStart--;
        indices.push(bottomStart);
    }
    // Between the runs only a witnessed placement counts.
    for (let index = topEnd; index < bottomStart; index++) {
        if (sawPlacement(library[index])) indices.push(index);
    }
    return indices;
}

/** ADR 0026 — whether answering an `order-top` look over `windowSize` cards
 *  leaves every player knowing exactly what they knew before it. A ONE-card
 *  window whose only alternative to staying on top is a PUBLIC zone (CR 400.2:
 *  the graveyard — Surveil 1, CR 701.25a; Explore's "may put the revealed
 *  card into their graveyard", CR 701.44a) or no move at all (`"none"`)
 *  creates no hidden fact: every player sees whether the card reached the
 *  graveyard, so a player who knew it on top still knows it there. A window
 *  of two or more hides the kept ORDER, so it narrows to the chooser; a
 *  library-bottom alternative (Scry 1) keeps that narrowing too. */
export function orderTopAnswerIsPublic(
    windowSize: number,
    destination: string | undefined
): boolean {
    return (
        windowSize === 1 &&
        (destination === "graveyard" || destination === "none")
    );
}

/** Issue #2996 — how many TOP cards of `libraryOwnerId`'s library `viewerId`
 *  is looking at right now through an OPEN top-N look choice, for
 *  {@link knownLibraryIndices}' `peekedTop`. 0 when there is no such choice.
 *
 *  `choice` is the pending-choice QUEUE HEAD, which is the only choice anyone
 *  can be answering (`applyPendingChoiceSubmit` and `enumerateMoves` both read
 *  the head and nothing else), and the peek is exposed to the CHOOSER
 *  (`head.playerId`) over the ZONE OWNER's library (`zoneOwnerId ?? playerId`)
 *  — the fateseal split (CR 701.29, Jace's +2: the controller looks into the
 *  target player's library).
 *
 *  Only the kinds whose `candidateIds` ARE the top N qualify, plus a library
 *  search narrowed to the top cards, which carries its own count. `reorder-library`
 *  and `divide-piles` also expose a peek, but their candidates may sit anywhere
 *  in the library (`gameProjections.ts` says so where it builds
 *  `peekCandidateIds`), so they are not a top RUN and this function's index
 *  model cannot express them. The one the search does read, the ordering of a
 *  REMADE library, shows every card of it, so `projectedToGameState` takes the
 *  peek for the whole library and needs no index. Pinning the others needs an
 *  index-set derivation rather than a run length — deliberately not invented
 *  here for a caller that does not exist. */
export function openPeekTopCount(
    choice: PendingChoice | undefined,
    libraryOwnerId: string,
    viewerId: string
): number {
    if (!choice || choice.zone !== "library") return 0;
    if (choice.playerId !== viewerId) return 0;
    if ((choice.zoneOwnerId ?? choice.playerId) !== libraryOwnerId) return 0;
    switch (choice.kind) {
        case "order-top":
        case "look-distribute":
        case "draw-look-keep":
            return choice.candidateIds?.length ?? 0;
        // CR 701.23f — a search narrowed to the top cards looks at that run;
        // an ordinary one sees the whole library, which is not a top run.
        case "search-library":
            return choice.searchTopCount ?? 0;
        default:
            return 0;
    }
}
