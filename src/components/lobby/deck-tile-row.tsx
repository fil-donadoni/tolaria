import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { FORMAT_RULES } from "@convex/formats";
import type { LobbyDeck } from "~/lib/deckTypes";
import { cn } from "~/lib/utils";
import { Badge } from "~/components/ui/badge";
import ManaSymbol from "../cards/mana-symbol";
import FeaturedDeckArt from "./featured-deck-art";
import type { DeckRowActivation } from "./deck-tile";

export type DeckRowContext = "pick" | "archive";

function cardCountLabel(deck: LobbyDeck): string {
    const main = `${deck.cards.length} ${deck.cards.length === 1 ? "card" : "cards"}`;
    const side = deck.sideboard?.length ?? 0;
    return side > 0 ? `${main} + ${side} side` : main;
}

/** The row's text and badges — shared by both activation shapes. */
function RowBody({
    deck,
    selected,
    context,
    nameId,
}: {
    deck: LobbyDeck;
    selected: boolean;
    context: DeckRowContext;
    nameId: string;
}) {
    const archive = context === "archive";
    return (
        <>
            <FeaturedDeckArt
                featuredCardId={deck.featuredCardId}
                dim
                className="h-12 w-12 shrink-0 rounded-sm ring-1 ring-black/40"
            />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2">
                    <span
                        id={nameId}
                        className="truncate type-body font-medium text-parchment"
                    >
                        {deck.name}
                    </span>
                    <span className="flex shrink-0 items-center gap-0.5">
                        {deck.colors.map((c) => (
                            <ManaSymbol key={c} symbol={c} className="size-4" />
                        ))}
                    </span>
                    {selected && (
                        <Badge
                            variant="secondary"
                            className="h-auto rounded-sm"
                        >
                            Selected
                        </Badge>
                    )}
                    {!deck.isLegal ? (
                        <Badge
                            variant="destructive"
                            className="h-auto rounded-sm bg-danger/20 text-danger-strong"
                        >
                            Illegal
                        </Badge>
                    ) : (
                        archive && (
                            <span className="shrink-0 text-xs font-semibold text-success-strong">
                                Legal
                            </span>
                        )
                    )}
                </span>
                {!archive && deck.description && (
                    <span className="truncate text-xs text-text-muted">
                        {deck.description}
                    </span>
                )}
                <span className="flex gap-1 text-xs text-text-muted">
                    <span>{cardCountLabel(deck)}</span>
                    {!archive && (
                        <span>· {FORMAT_RULES[deck.format].label}</span>
                    )}
                </span>
                {archive && !deck.isLegal && deck.reasons.length > 0 && (
                    <span className="flex flex-col text-xs text-text-muted">
                        {deck.reasons.map((reason) => (
                            <span key={reason.code + reason.message}>
                                {reason.message}
                            </span>
                        ))}
                    </span>
                )}
            </span>
        </>
    );
}

/**
 * The `row` variant of the deck tile: a Featured-art thumbnail beside the
 * deck's name, colours, legality and card count (issues #512, #600, #8409).
 *
 * A LINK row (the archive) is one anchor around its content. A FOCUS row (the
 * join list) carries trailing actions, so the row-wide gesture is an OVERLAY
 * button sized from the ROW and named by the deck-name text — never a
 * `role=button` wrapper around other controls (axe `nested-interactive`,
 * issue #2593), and never an `::after` off the squeezed label (a 4px-wide hit
 * area, `ctrlsZero`). The actions sit at `z-10` above it.
 */
export default function DeckTileRow({
    deck,
    selected,
    activation,
    context,
    actions,
}: {
    deck: LobbyDeck;
    selected: boolean;
    activation: DeckRowActivation;
    context: DeckRowContext;
    actions: ReactNode;
}) {
    const nameId = `deck-name-${deck.presetId}`;
    // Micro-motion (#598): `data-deck-row` + `data-selected` drive the
    // selected-Deck pulse, `deck-row-liftable` the hover-lift; both are gated
    // behind prefers-reduced-motion in index.css.
    const frame = cn(
        "deck-row-liftable group relative flex items-center gap-3 rounded-sm border px-3 py-2.5 text-left",
        selected
            ? "border-accent/60 bg-accent-soft/30"
            : "border-border-subtle bg-surface-elevated hover:border-border-accent/60",
        !deck.isLegal && "border-danger! bg-danger/20"
    );

    if (activation.kind === "link") {
        return (
            <Link
                data-deck-row
                data-limited-archive-deck=""
                data-selected={selected}
                to="/decks/$slug"
                params={{ slug: deck.presetId }}
                className={cn(frame, "h-full")}
            >
                <RowBody
                    deck={deck}
                    selected={selected}
                    context={context}
                    nameId={nameId}
                />
            </Link>
        );
    }

    return (
        <div data-deck-row data-selected={selected} className={frame}>
            <button
                type="button"
                onClick={() => activation.onFocus(deck.presetId)}
                aria-labelledby={nameId}
                className="absolute inset-0 rounded-sm"
            />
            <RowBody
                deck={deck}
                selected={selected}
                context={context}
                nameId={nameId}
            />
            {actions && (
                <div
                    className="relative z-10 flex shrink-0 items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                >
                    {actions}
                </div>
            )}
        </div>
    );
}
