import { useMemo, useState } from "react";
import { FORMAT_RULES } from "@convex/formats";
import { limitedOriginLabel } from "@convex/limited/limitedOrigin";
import type { LobbyDeck } from "~/lib/deckTypes";
import { cardBase } from "~/lib/cardSizing";
import { computeDeckStats } from "~/lib/deckStats";
import ManaSymbol from "../cards/mana-symbol";
import { ArrowLeft } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Banner } from "../ui/banner";
import GameDialog from "../ui/game-dialog";
import DeckStatsCurveChart from "../deckbuilder/deck-stats-curve-chart";
import ManaPileView from "./mana-pile-view";
import SurfaceReadyMarker from "../ui/surface-ready-marker";

// Issue #2056 defect 1: this was a bare, un-floored three-way CSS clamp —
// the same shape that collapsed the deckbuilder's tiles below legibility on
// a short-and-wide viewport, just with a plain viewport-height unit instead
// of the dynamic one (which is why the original four-site sweep's
// dvh-specific guard missed it; the widened guard now catches every
// viewport-height unit). Routes through the shared floor like every other
// card-size clamp.
const CARD_BASE = cardBase("8rem", "20vw", "19vh");

interface DeckDetailProps {
    deck: LobbyDeck;
    isSelected: boolean;
    onBack: () => void;
    onSelect: () => void;
    onDelete?: () => void;
    /** Opens the deck editor (`/decks/$slug/edit` for a user deck,
     *  `/presets/$slug/edit` for a preset, admin-gated by the route). Absent
     *  for a preset when the viewer isn't an admin — same gate the "My
     *  Decks"/"Preset Decks" panels apply (`lobby.tsx`'s `renderPresetActions`). */
    onEdit?: () => void;
}

export default function DeckDetail({
    deck,
    isSelected,
    onBack,
    onSelect,
    onDelete,
    onEdit,
}: DeckDetailProps) {
    const [confirmDelete, setConfirmDelete] = useState(false);

    // Mana curve (PRD #2405 D15, issue #2591): the same pure stat the
    // deckbuilder's Stats dialog computes, reused rather than re-derived. A
    // Manual (Cockatrice) deck's catalogue-only cards aren't in the card
    // registry `computeDeckStats` reads (ADR 0080 — no `CardDefinition` is
    // ever hydrated for one), so only its implemented cards chart, by the same
    // "unresolvable contributes nothing" rule the Stats dialog already
    // follows — not a bug, just all there is to chart for a format the engine
    // never validates.
    const curve = useMemo(
        () => computeDeckStats(deck.cards).curve,
        [deck.cards]
    );

    // Provenance (issue #2818): where a Limited deck came from, readable
    // without the event. A deck with no recorded origin says so plainly.
    const provenance = deck.limitedOrigin
        ? (limitedOriginLabel(deck.limitedOrigin) ?? "Origin unknown")
        : "Origin unknown";

    return (
        <div className="flex w-full flex-col gap-4 p-6 text-text">
            <SurfaceReadyMarker />
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-4">
                <div className="flex items-center gap-3">
<<<<<<< HEAD
                    <Button size="large" variant="ghost" onClick={onBack}>
                        <ArrowLeft aria-hidden />
                        Back
                    </Button>
                    <h1 className="text-xl font-bold text-display text-parchment">
||||||| parent of 15722d8ec (Migrate text sizes, radii, shadows and heading recipes to the catalogue tokens outside the board (issue #11631))
                    <ActionButton
                        onClick={onBack}
                        label="← Back"
                        tone="ghost"
                    />
                    <h1 className="text-xl font-bold text-display text-parchment">
=======
                    <ActionButton
                        onClick={onBack}
                        label="← Back"
                        tone="ghost"
                    />
                    <h1 className="type-section-title text-parchment">
>>>>>>> 15722d8ec (Migrate text sizes, radii, shadows and heading recipes to the catalogue tokens outside the board (issue #11631))
                        {deck.name}
                    </h1>
                    <div className="flex items-center gap-1 text-xl">
                        {deck.colors.map((c) => (
                            <ManaSymbol key={c} symbol={c} />
                        ))}
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 md:flex-1">
                    <span className="text-xs text-text-muted">
                        {deck.cards.length} cards ·{" "}
                        {FORMAT_RULES[deck.format].label}
                    </span>
                    {deck.format === "limited" && (
                        <span
                            className="text-xs text-text-muted"
                            data-deck-provenance=""
                        >
                            {provenance}
                        </span>
                    )}
                    {deck.description && (
                        <p className="text-sm text-text-muted">
                            {deck.description}
                        </p>
                    )}
                    <div className="flex items-center gap-2 md:ml-auto">
                        {onEdit && (
                            <Button
                                size="large"
                                variant="secondary"
                                onClick={onEdit}
                            >
                                Edit
                            </Button>
                        )}
                        {onDelete && (
                            <Button
                                size="large"
                                variant="destructive"
                                onClick={() => setConfirmDelete(true)}
                            >
                                Delete
                            </Button>
                        )}
                        <Button
                            size="large"
                            variant="primary"
                            onClick={onSelect}
                            // The walk seam for this page's primary action
                            // (issue #3650). An attribute, not the visible
                            // text: the plate reads "Play" or "Selected"
                            // depending on whether this deck is the lobby's
                            // active one — state an earlier surface in the
                            // same run can have set (`selectPlayableDeck`) —
                            // so a role+name promise here would name an
                            // element that exists only half the time.
                            data-deck-detail-play=""
                            disabled={isSelected}
                        >
                            {isSelected ? "Selected" : "Play"}
                        </Button>
                    </div>
                </div>
            </div>

            {/* Legality (PRD #2405 D15, issue #2591) — same reasons list the
                Play box's illegal-deck banner shows, so a deck reads
                identically wherever its legality is surfaced. A Manual
                (Cockatrice) deck validates nothing (ADR 0080) and is always
                "legal", so this never renders for one. */}
            {!deck.isLegal && (
                <Banner tone="danger" role="status" aria-live="polite">
                    <p className="font-semibold">
                        This deck is not legal for its format.
                    </p>
                    <ul className="mt-1 flex flex-col gap-0.5">
                        {deck.reasons.map((r) => (
                            <li
                                key={`${r.code}:${r.message}`}
                                className="text-danger-strong/90"
                            >
                                {r.message}
                            </li>
                        ))}
                    </ul>
                </Banner>
            )}

            <div className="flex flex-col gap-1">
                <h2 className="text-xs font-semibold uppercase tracking-caps text-text-muted">
                    Mana Curve
                </h2>
                <DeckStatsCurveChart curve={curve} />
            </div>

            <div
                style={
                    {
                        "--card-w": CARD_BASE,
                        "--card-h": `calc(${CARD_BASE} * 7 / 5)`,
                    } as React.CSSProperties
                }
            >
                <ManaPileView
                    cards={deck.cards}
                    catalogueBacked={deck.format === "manual"}
                />
            </div>

            <GameDialog
                open={confirmDelete}
                onOpenChange={setConfirmDelete}
                title={`Delete "${deck.name}"?`}
                subtitle="This action cannot be undone."
            >
                <div className="flex justify-end gap-2 mt-4">
                    <Button
                        size="large"
                        variant="secondary"
                        onClick={() => setConfirmDelete(false)}
                    >
                        Cancel
                    </Button>
                    <Button
                        size="large"
                        variant="destructive"
                        onClick={() => {
                            setConfirmDelete(false);
                            onDelete?.();
                        }}
                    >
                        Delete
                    </Button>
                </div>
            </GameDialog>
        </div>
    );
}
