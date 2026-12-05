/**
 * The declared-variant vocabulary of `DeckBuilderShell` (ADR 0075 § "One
 * shell, three declared variants", PRD #1617, issue #1623).
 *
 * The shell renders the WHOLE deckbuilder screen — header band, source-panel
 * slot, both zone surfaces, the split, the drag context, the legality panel
 * and the save bar — and it never asks which builder it is rendering for.
 * Every difference between the variants arrives here instead, as a slot
 * (`ReactNode`) or as data. That is the point of the slice: the two surfaces
 * stop being ABLE to drift, rather than being kept in step by convention.
 *
 * The rule the shell obeys, and the one review test that matters:
 *
 *   **No identity discriminant.** There is no `variant` / `isLimited` /
 *   `kind` field here and none inside the shell. A conditional on whether a
 *   SLOT was supplied (`sourcePanel && …`) is fine — the shell learns nothing
 *   about who supplied it, and the third variant gets the same treatment for
 *   free. A conditional on WHO is rendering is the thing this file exists to
 *   make unnecessary; if one seems needed, the vocabulary below is wrong.
 *
 * The three declared variants (ADR 0075 §1 and §6):
 *
 *  1. **Constructed** (`lobby/deck-builder/deck-builder.tsx`) — supplies the
 *     card-search source panel, its persistence sinks and its Format's
 *     legality. Uses every field below.
 *  2. **Limited build** (`pool-deck-builder-form.tsx`) — no source panel (the
 *     Pool zone IS the source), a basics bar, `limited` legality, and its
 *     Pins persisted on the seat's Pool Arrangement (detached from its event,
 *     ADR 0106: on the deck row, over the deck's own Deck Pool).
 *  3. **Draft-time Pool** (ADR 0075 §6, a later slice) — the reduced-bar
 *     variant: Grouping + Ordering in `headerActions`, no `sourcePanel`, no
 *     `legality`, no `saveBar` (a draft pick persists per move, there is no
 *     deck to name or save). Those three are optional here for exactly that
 *     reason — a two-variant vocabulary would have to be reopened for it.
 */
import type { ReactNode } from "react";
import type { FormatId, Reason } from "@convex/formats";
import type {
    ColumnId,
    GroupingKind,
    OrderingKind,
    StoredDeckColumnLayout,
} from "@convex/deckLayout";
import type { DeckCard, ZoneCard } from "~/types/game";
import type { DeckZoneDragHandlers } from "./deckZoneDrag";
import type { DeckZoneSelection } from "./deckZoneSelection";

/**
 * The deck a variant is editing, in the ONE shape both the shared workspace
 * hook (`useDeckWorkspace`) and the shell agree on. `format` is fixed per
 * variant (`limited` for a Pool build); `featuredCardId` is the Featured Card
 * override (PRD #589), left `undefined` by a variant that offers no such
 * affordance.
 *
 * Deliberately carries no `colors`: the deck's colour identity is DERIVED from
 * its cards, and a variant's persistence sink derives it at write time (a
 * Tabletop deck needs the Full Catalogue to resolve cards the registry doesn't
 * know, ADR 0080 — which is the variant's business, not the workspace's).
 * Keeping a derived field in the working state is what let the two builders
 * disagree about WHEN to recompute it.
 */
export interface WorkingDeck {
    name: string;
    format: FormatId;
    /** {@link ZoneCard}, not `DeckCard`: an entry may carry the per-copy
     *  identity its Card Pin is recorded under (issue #1626). A variant that
     *  mints none (Constructed) simply leaves the field unset. */
    cards: ZoneCard[];
    sideboard: ZoneCard[];
    featuredCardId?: string;
    /** The deck's persisted Column Layout (ADR 0075 §4, issue #1626) — manual
     *  Columns, deleted Columns, Card Pins. It lives in the WORKING DECK, not
     *  beside it, because it IS deck data: every column edit then rides the
     *  same debounced autosave as a card edit, with no second save path to
     *  keep in step. `undefined` = the player has not touched the arrangement
     *  in this session, which the sinks read as "leave the stored layout
     *  alone".
     *
     *  Grouping and Ordering are deliberately NOT in here: they are per-user
     *  view preferences (`localStorage`), so a variant holds them separately
     *  and merges the two halves through `fromStoredDeckColumnLayout`. */
    layout?: StoredDeckColumnLayout;
}

/**
 * `localStorage` namespaces and responsive sizing for the zone pair.
 *
 * The namespaces stay EXPLICIT rather than being derived from one id: the two
 * builders' saved split and zoom already live under distinct keys
 * (`tolaria:deckbuilderSplit:deckbuilder` vs `…:pool`), and collapsing them
 * onto a shared key would silently merge two independent layouts — while
 * renaming them would silently discard a preference a user already set.
 */
export interface DeckBuilderViewSpec {
    /** Responsive base card width (`cardBase()`), the zoom multipliers scale it. */
    cardBase: string;
    /** `useSplitRatio` namespace + the default Maindeck share of the split. */
    splitZone: string;
    splitDefault: number;
    /** `useCardZoom` namespaces, one per zone, and their shared initial value. */
    mainZoomZone: string;
    sideZoomZone: string;
    zoomInitial: number;
}

/** Zone copy and the Sideboard's cap (Constructed `0–15`; Limited uncapped). */
export interface DeckZonePresentation {
    mainTitle?: string;
    sideTitle?: string;
    /** SHORT names for the phone Pane Tabs and the Peek Panel's "→" CTAs
     *  (issue #2584). A tab on a 390px screen has room for one word, and
     *  "→ Pool (Sideboard)" does not fit a CTA button either. Default to
     *  `Main`/`Side`; the Limited build declares `Pool` for its second zone,
     *  which is what that zone actually is. Data, never derived from who is
     *  rendering. */
    mainTabLabel?: string;
    sideTabLabel?: string;
    mainEmptyMessage: string;
    sideEmptyMessage: string;
    /** Tile tooltip per zone — must name the click's real effect. Absent =
     *  Constructed's `Remove …` (`deckCardTitle` / `deckSideCardTitle`). */
    mainCardTitle?: (card: DeckCard) => string;
    sideCardTitle?: (card: DeckCard) => string;
    /** e.g. `/15`. Absent = uncapped. */
    sideCountSuffix?: string;
    /** Soft-limit warning shown beside the Sideboard count. */
    sideWarning?: string | null;
    /** Draw the zones with the phone piles layout and let Split creatures
     *  apply on a phone (issue #5400): wrapping piles in portrait, one
     *  sideways row over a Sideboard strip in landscape. Absent = the
     *  pre-#5400 phone rows. */
    phonePiles?: boolean;
}

/**
 * Every gesture the zones (and a draggable source panel) can raise.
 *
 * `onAddToMaindeck` / `onAddToSideboard` are optional because they only exist
 * where cards can enter the deck from OUTSIDE the two zones — the Constructed
 * search results. A Limited seat's cards all start in one zone or the other,
 * so omitting the handler makes that drag a no-op by construction rather than
 * by a check inside the shell.
 */
export interface DeckZoneActions extends DeckZoneDragHandlers {
    /** The clicked entry, not merely its card id — a zone holds several
     *  identical cards and the handler must be able to act on the COPY the
     *  player actually tapped (issue #1626). */
    onMainCardClick: (card: ZoneCard) => void;
    onSideCardClick: (card: ZoneCard) => void;
    /** The same two moves raised by the Peek Panel's "→" CTA (issue #5400) —
     *  the phone's move path. Optional: a host that animates a click-move
     *  animates this one, with the selected copy's identity in hand. Absent →
     *  the plain `onMoveTo*` handlers above. */
    onSelectionMoveToSideboard?: (selection: DeckZoneSelection) => void;
    onSelectionMoveToMaindeck?: (selection: DeckZoneSelection) => void;
    /** Per-zone Grouping/Ordering control callbacks (PRD #1617, issue #1624).
     *  Every variant supplies all four — unlike `onAdd*` above, there is no
     *  variant whose zones lack these controls. */
    onMainGroupingChange: (grouping: GroupingKind) => void;
    onSideGroupingChange: (grouping: GroupingKind) => void;
    onMainOrderingChange: (ordering: OrderingKind) => void;
    onSideOrderingChange: (ordering: OrderingKind) => void;
    /** Manual-Column management for the MAINDECK (ADR 0075 §2, issue #1626).
     *
     *  Optional as a TRIO, and the surface renders the affordances only when
     *  they are supplied — the reduced draft-time bar (ADR 0075 §6) declares
     *  none, because adding and deleting columns is a workbench gesture, not a
     *  timed-draft one. Supplied for the Maindeck and not the Sideboard: the
     *  Sideboard is a single whole-pane drop target (`dropModel: "pane"`), so a
     *  manual Column there could never receive a card.
     *
     *  `onAddColumn` takes the raw label — the engine normalises it and mints
     *  the collision-free `custom:` id, so no caller has to. */
    onAddColumn?: (label: string) => void;
    onRenameColumn?: (columnId: ColumnId, label: string) => void;
    onDeleteColumn?: (columnId: ColumnId) => void;
}

/** The Featured Card affordance (PRD #589). Absent = not offered. */
export interface FeaturedCardSpec {
    /** The card supplying the deck's art right now — `effectiveFeatured`'s
     *  resolved value. Drives the tile's indicator ring. */
    cardId: string | null;
    /** The explicit override stored on the working deck, if any. `undefined`
     *  means the deck is on the automatic pick (first Maindeck card), which is
     *  a state the deck-detail picker shows as `Auto` and can return to
     *  (issue #2584). */
    explicitCardId?: string;
    /** Pick a card as Featured — or pass `null` to drop the override and hand
     *  the choice back to the automatic pick. */
    onSet: (cardId: string | null) => void;
}

/**
 * Live legality as DATA, not as a rendered node.
 *
 * The acceptance criteria call this one of the three things a wrapper
 * supplies, and it is — but what it supplies is the RESULT of validating
 * against its own Format, never the panel. A `ReactNode` slot here would
 * re-open exactly the drift the slice closes: the two builders already showed
 * different amounts of legality (only Limited folded it into `SaveDeckBar`'s
 * compact chip on a short viewport). One shell rendering both the panel and
 * the chip from one record makes that impossible.
 */
export interface DeckLegalitySpec {
    formatLabel: string;
    isLegal: boolean;
    reasons: Reason[];
}

/**
 * The save bar. Optional: a variant with no deck to name or save (the
 * draft-time Pool) omits it and the shell renders none.
 */
export interface DeckUndoSpec {
    canUndo: boolean;
    onUndo: () => void;
}

export interface DeckSaveBarSpec {
    name: string;
    cardCount: number;
    onChangeName: (name: string) => void;
    onDelete?: () => void;
    /** Undo of the last add / remove / move (issue #11657). Omit for a
     *  variant with no undo stack. */
    undo?: DeckUndoSpec;
    /** The compact, short-viewport-only twin of a header `foldableActions`
     *  control (issue #1631 fixup) — rendered exactly like `onBack`/
     *  `legality` already are, hidden except under `short-viewport:`. Omit
     *  it and the shell falls back to `DeckBuilderSlots.headerFoldableActions`
     *  itself (issue #1631 fixup R-F7) — pass a DIFFERENT element here only
     *  when the twin genuinely needs to differ (e.g. a `short-viewport:`
     *  compact `className` the header copy doesn't need). */
    foldableActions?: ReactNode;
}

/** Slots — the builder-specific REGIONS of the screen. */
export interface DeckBuilderSlots {
    /** Header-band controls beyond Back + title (import/export, Format select,
     *  cube filter, banlist panel, search box, a preset's slug chip). Its
     *  presence keeps the header band on screen under `short-viewport:`
     *  (`DeckBuilderHeader`'s `carriesControls` rule) — use
     *  `headerFoldableActions` instead for a control not worth that trade. */
    headerActions?: ReactNode;
    /** A header-band control that does NOT keep the band on screen under
     *  `short-viewport:` (issue #1631 fixup) — passed through to
     *  `DeckBuilderHeader`'s `foldableActions` slot. The shell defaults
     *  `saveBar.foldableActions` to this value when the caller omits it
     *  (issue #1631 fixup R-F7), so the control folds into `SaveDeckBar`
     *  automatically once the band hides — a caller only needs
     *  `saveBar.foldableActions` explicitly when the twin must differ from
     *  the header copy. The Limited pool builder's Stats button is the
     *  reference case: its header carries no other controls, so #2056's
     *  hidden-band budget (~39px handed back to the card zones) must stay
     *  intact. */
    headerFoldableActions?: ReactNode;
    /** A second, full-width header row (the Constructed search filters). */
    headerFilters?: ReactNode;
    /** Where new cards come FROM, and how its PANE presents itself (issue
     *  #2584). Absent for a variant whose zones are the only source — which
     *  is also what makes that variant's pane strip two panes wide instead of
     *  three, with no `kind` check anywhere (`deckPanes.ts`). */
    sourcePanel?: DeckSourcePaneSpec;
    /** The basic-lands bar (generalised to Constructed in a later slice). */
    basicsBar?: ReactNode;
    /** Dialogs the wrapper owns (deck import, delete confirmation). */
    overlays?: ReactNode;
}

/**
 * The Source pane (issue #2584) — its content AND the data its Pane Tab
 * needs. One record rather than a `ReactNode` slot beside two loose fields:
 * a tab with no pane, or a pane with no tab, are both unrepresentable.
 */
export interface DeckSourcePaneSpec {
    /** Tab text — one short word (`Search`). */
    label: string;
    /** Count shown on the tab (how many results are on offer). */
    count: number;
    content: ReactNode;
}

/** Constructed Maindeck tile: a click removes the card from the deck. */
export function deckCardTitle(card: DeckCard): string {
    return `Remove ${card.cardName} (drag to move zone)`;
}

/** Constructed Sideboard tile: a click removes the card from the Sideboard. */
export function deckSideCardTitle(card: DeckCard): string {
    return `Remove ${card.cardName} from the Sideboard (drag to move zone)`;
}

/** Limited Maindeck tile: a click MOVES the card to the Sideboard. */
export function moveToSideboardCardTitle(card: DeckCard): string {
    return `Move ${card.cardName} to Sideboard (drag to move zone)`;
}

/** Limited Sideboard tile: a click ADDS the card to the Maindeck. */
export function moveToMaindeckCardTitle(card: DeckCard): string {
    return `Add ${card.cardName} to Maindeck (drag to move zone)`;
}
