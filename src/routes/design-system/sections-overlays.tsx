// Cross-cutting overlay specimens — the census's live mounts for the four
// overlays that belong to no one page (issue #4423, slice of the `check:ui`
// coverage census debt issue #4402).
//
// WHY THIS SECTION EXISTS. The legal disclaimer (every new account is shown
// it), the bug-report form (reachable from every screen), the modal Inspect
// overlay (opened from a Peek rail and from the Draft table) and the Scenarios
// page's "a game is already running" confirm were measured at no viewport. None
// of them is a page a walk can land on: each sits behind an opener on some
// other surface, and two of those openers need state the lane does not have (a
// fresh account; an active game at the moment a scenario is launched). All four
// render from plain props, which is what this section hands them.
//
// A FIFTH, ON THE SAME TERMS (issue #6066): the Limited antechamber's
// unseated-Start confirm sits behind a state the lane's `open` fixture never
// holds (a creator with no Seat), so it is mounted here too.
//
// ONE AT A TIME, BY DESIGN — the same rule as § 16 Board dialogs
// (`sections-board-dialogs.tsx`): each of these is a portal overlay at
// `position: fixed`, so the page mounts exactly the one its opener selected,
// and `scripts/ui-gate/surfaces.ts` walks one `dlg-*` surface per opener.
//
// THE PROPS ARE FIXTURES. The bug-report form reads the signed-in account
// (the lane is signed in) and only spends a mutation on Submit, which no walk
// presses; the scenario confirm's `activeGame` is a specimen row whose ids go
// nowhere, because its two buttons only close the specimen here.
import type { Id } from "@convex/_generated/dataModel";
import type { Player } from "~/types/game";
import type { ActiveGameInfo } from "~/hooks/useScenarioTestGame";
import BugReportDialog from "~/components/bug-report/bug-report-dialog";
import DisclaimerDialog from "~/components/legal/disclaimer-dialog";
import InspectOverlay from "~/components/editing/inspect-overlay";
import ScenarioActiveGameDialog from "~/components/admin/scenario-active-game-dialog";
import LimitedStartUnseatedDialog from "~/components/limited/limited-start-unseated-dialog";
import MulliganPrompt from "~/components/board/mulligan-prompt";
import CardSearchOverlay from "~/components/cards/card-search-overlay";
import DeckFocusSheet from "~/components/lobby/deck-page/deck-focus-sheet";
import { focusOn } from "~/lib/deck-page/deckFocus";
import { Section } from "./lib";
import DeckReaderSpecimen from "./deck-reader-specimen";
import FocusedChoiceSpecimen from "./focused-choice-specimen";
import { GAME_ID, ME, OPP, PRINT, card } from "./specimen-fixtures";
import OverlaySpecimens, { type OverlaySpecimen } from "./overlay-specimens";

/* ── Fixtures ─────────────────────────────────────────────────────────── */

/** Lightning Bolt's registry id (`convex/cards/sets/lea/red.ts`) — a real
 *  definition with art on every deployment the lane walks, so the overlay
 *  measures the real face and oracle text, not a fallback name. */
const BOLT = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a";

/** A specimen active game: the shape `api.gameReads.myActiveGame` returns. A
 *  2-player game with a named opponent, so the confirm's subtitle is its
 *  longest variant — the one worth photographing on a phone. */
const ACTIVE_GAME: ActiveGameInfo = {
    gameId: "specimen-game" as unknown as Id<"games">,
    matchId: "specimen-match" as unknown as Id<"matches">,
    name: "Specimen game",
    status: "playing",
    matchStatus: "playing",
    solo: false,
    vsAi: false,
    mode: null,
    opponentName: "Rival",
    limitedEventId: null,
    limitedRound: null,
    matchScore: { wins: 0, losses: 0 },
};

/** A seven-card opening hand: the scene at its fullest (issue #11682). */
const OPENING_HAND = [
    PRINT.mountain,
    PRINT.mountain,
    PRINT.mountain,
    PRINT.bolt,
    PRINT.goblin,
    PRINT.hillGiant,
    PRINT.minotaur,
].map((printId, i) => card(`opening-${i}`, printId, "hand"));

const OPENING_PLAYERS: Player[] = [ME, OPP].map((id) => ({
    id,
    name: id === ME ? "You" : "Rival",
    bgColor: "#000",
    life: 20,
    hand: id === ME ? OPENING_HAND : [],
    library: { count: 53 },
    graveyard: [],
    exile: [],
    battlefield: [],
    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
}));

/* ── The specimen table ───────────────────────────────────────────────── */

const SPECIMENS: readonly OverlaySpecimen[] = [
    {
        slug: "disclaimer",
        label: "Legal & Disclaimer",
        file: "legal/disclaimer-dialog.tsx",
        render: (close) => (
            <DisclaimerDialog
                open
                onOpenChange={(next) => {
                    if (!next) close();
                }}
            />
        ),
    },
    {
        slug: "bug-report",
        label: "Report a bug",
        file: "bug-report/bug-report-dialog.tsx",
        render: (close) => (
            <BugReportDialog
                open
                onOpenChange={(next) => {
                    if (!next) close();
                }}
            />
        ),
    },
    {
        slug: "inspect-overlay",
        label: "Inspect overlay",
        file: "editing/inspect-overlay.tsx",
        // The Draft table's shape: a primary Pick CTA and both step arrows,
        // so the header row and the action row are both on the photograph.
        render: (close) => (
            <InspectOverlay
                cardId={BOLT}
                actions={[
                    { label: "Pick", onSelect: close, primary: true },
                    { label: "Move to…", onSelect: () => {} },
                ]}
                onStep={{ previous: () => {}, next: () => {} }}
                onClose={close}
            />
        ),
    },
    {
        slug: "scenario-active-game",
        label: "Concede active game?",
        file: "admin/scenario-active-game-dialog.tsx",
        render: (close) => (
            <ScenarioActiveGameDialog
                activeGame={ACTIVE_GAME}
                busy={false}
                onCancel={close}
                onConfirm={close}
            />
        ),
    },
    {
        // The Limited antechamber's Start confirm for a creator with no Seat
        // (issue #5665): the `open` fixture seats the lane, so no walk of the
        // real page reaches it (issue #6066).
        slug: "limited-start-unseated",
        label: "Start without playing?",
        file: "limited/limited-start-unseated-dialog.tsx",
        render: (close) => (
            <LimitedStartUnseatedDialog
                open
                onOpenChange={(next) => {
                    if (!next) close();
                }}
                onConfirm={close}
                pending={false}
            />
        ),
    },
    {
        // The keep-or-mulligan scene (issue #11682): the lane's solo board
        // answers it in passing and never photographs it.
        slug: "opening-hand",
        label: "Opening hand",
        file: "board/mulligan-prompt.tsx",
        render: (close) => (
            <FocusedChoiceSpecimen>
                <MulliganPrompt
                    gameId={GAME_ID}
                    viewerId={ME}
                    mulligan={{
                        mulligansTaken: [0, 1],
                        declarations: [null, null],
                        locked: [false, false],
                        declaringPlayerId: ME,
                        bottoming: false,
                    }}
                    allPlayers={OPENING_PLAYERS}
                    onOpenMenu={close}
                />
            </FocusedChoiceSpecimen>
        ),
    },
    {
        // The global card search (issue #12184): opened by Mod + K or the nav
        // search icon, over every page but the game.
        slug: "card-search",
        label: "Card search",
        file: "cards/card-search-overlay.tsx",
        render: (close) => (
            <CardSearchOverlay
                open
                onOpenChange={(next) => {
                    if (!next) close();
                }}
                onSearch={close}
            />
        ),
    },
    {
        slug: "deck-focus-sheet",
        label: "Deck page: picked cards",
        file: "lobby/deck-page/deck-focus-sheet.tsx",
        render: (close) => (
            <DeckReaderSpecimen>
                {(rows, reader) => (
                    <DeckFocusSheet
                        focus={focusOn("Spells", rows)}
                        rows={rows}
                        reader={reader}
                        onClose={close}
                    />
                )}
            </DeckReaderSpecimen>
        ),
    },
];

export function OverlaysSection() {
    return (
        <Section
            id="overlays"
            index="17"
            title="Cross-cutting overlays"
            blurb={
                <>
                    The overlays that belong to no one page — the legal
                    disclaimer, the bug-report form, the Inspect overlay, the
                    Scenarios page&apos;s active-game confirm, the Limited
                    unseated-Start confirm, the opening-hand scene, the card
                    search and the deck page&apos;s picked cards — mounted from
                    fixture props (issue #4423). One at a time, as § 16:
                    <code>check:ui</code> walks one <code>dlg-*</code> surface
                    per opener.
                </>
            }
        >
            <OverlaySpecimens
                specimens={SPECIMENS}
                openerAttribute="data-overlay-specimen"
                wrap={(mounted) => mounted}
            />
        </Section>
    );
}
