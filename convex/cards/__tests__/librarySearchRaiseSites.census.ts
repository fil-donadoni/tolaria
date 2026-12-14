// The `isSearch` producer census — the rows `librarySearchRaiseSites.test.ts`
// checks every `search-library` raise site against (issue #3753).
//
// `LIBRARY_SEARCHED` fires on the commit of a `search-library` PendingChoice
// only when the choice carries `PendingChoice.isSearch`, and that flag is set
// by hand at the raise site. Each row here is the recorded DECISION for one
// site: is it a CR 701.23a search ("look at all cards in that zone") or a
// look-pick that reuses the kind for part of the library?

/**
 * - `search`: a CR 701.23a search of the whole library. The site sets
 *   `isSearch: true`; `LIBRARY_SEARCHED` fires.
 * - `look-pick`: looks at part of the library (the top N) and picks. The site
 *   sets no `isSearch`; `LIBRARY_SEARCHED` must not fire.
 * - `dispatch`: an engine site whose `kind` is a runtime value; it sets
 *   `isSearch` under its own condition (the DSL `choice` handler — one row
 *   for every DSL card at once).
 * - `forward`: a `requestChoice` wrapper that passes the caller's request
 *   through a spread, `kind` and `isSearch` included.
 */
export type RaiseSiteClassification =
    | "search"
    | "look-pick"
    | "dispatch"
    | "forward";

export interface LibrarySearchRaiseSite {
    /** `<file>::<top-level declaration>#<n>` — the n-th raise site inside
     *  that declaration, file relative to the repo root. */
    readonly key: string;
    readonly classification: RaiseSiteClassification;
    /** What the site raises, in one line. */
    readonly semantics: string;
}

export const LIBRARY_SEARCH_RAISE_SITES: readonly LibrarySearchRaiseSite[] = [
    // ── Engine ─────────────────────────────────────────────────────────────
    {
        key: "convex/gre/effects/interpreter.ts::OP_EXECUTORS#1",
        classification: "dispatch",
        semantics:
            "DSL `choice` Op handler: `isSearch` only for kind search-library over a whole-zone library pool",
    },
    {
        key: "convex/gre/effects/interpreter.ts::scopedContext#1",
        classification: "forward",
        semantics:
            "forEach/mode scoping wrapper: re-keys choiceId, passes kind and isSearch through",
    },
    // ── Imperative genuine searches ────────────────────────────────────────
    {
        key: "convex/cards/sets/atq/blue.cards.ts::transmuteArtifact#1",
        classification: "search",
        semantics:
            "Transmute Artifact: search your library for an artifact card",
    },
    {
        key: "convex/cards/sets/con/white.cards.ts::pathToExile#1",
        classification: "search",
        semantics:
            "Path to Exile: the exiled creature's controller may search for a basic land card",
    },
    {
        key: "convex/cards/sets/ice/colorless.cards.ts::jestersMask#1",
        classification: "search",
        semantics:
            "Jester's Mask: search the opponent's library for cards to make their new hand",
    },
    {
        key: "convex/cards/sets/ice/multicolor.cards.ts::altarOfBone#1",
        classification: "search",
        semantics: "Altar of Bone: search your library for a creature card",
    },
    {
        key: "convex/cards/sets/sos/white.cards.ts::erode#1",
        classification: "search",
        semantics:
            "Erode: the destroyed permanent's controller may search for a basic land card",
    },
    {
        key: "convex/cards/sets/wth/black.cards.ts::doomsday#1",
        classification: "search",
        semantics: "Doomsday: search your library and graveyard for five cards",
    },
    // ── Look-picks reusing the kind (no CR 701.23a search) ─────────────────
    {
        key: "convex/cards/sets/ice/multicolor.cards.ts::diabolicVision#1",
        classification: "look-pick",
        semantics:
            "Diabolic Vision: look at the top five cards, put one into your hand",
    },
    {
        key: "convex/cards/sets/stx/multicolor.cards.ts::expressiveIteration#1",
        classification: "look-pick",
        semantics:
            "Expressive Iteration: of the top three, pick the card put into your hand",
    },
    {
        key: "convex/cards/sets/stx/multicolor.cards.ts::expressiveIteration#2",
        classification: "look-pick",
        semantics:
            "Expressive Iteration: of the rest, pick the card put on the bottom",
    },
];
