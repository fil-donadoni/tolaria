import { useEffect, useRef, useState } from "react";
import { useGameContext } from "~/hooks/useGameContext";
import { Panel } from "~/components/ui/panel";
import { X } from "lucide-react";
import { Button } from "~/components/ui/button";
import RevealDrainBar from "./reveal-drain-bar";
import CardImage from "~/components/cards/card-image";

/** How long a look/reveal box stays up (draining bar). The server clears
 *  `pendingReveals` on its next resolution, but that can be many priority
 *  passes away, so the client times the box out on its own. */
export const REVEAL_NOTIFICATION_MS = 5000;

/** Timed, non-blocking box, top-left, for a private look or public reveal
 *  (`SpellContext.notifyReveal`, ADR 0026 / CR 400.2 look / CR 701.20
 *  reveal), or a public fail-to-find notice (CR 701.23b — a library search
 *  that found nothing; it carries no cards, only its heading). Issue #11644:
 *  it is no longer a centred modal — no scrim, no key capture, no layout
 *  shift (it floats over the board), a bar draining over
 *  {@link REVEAL_NOTIFICATION_MS}, dismissible with ×. The projection has
 *  already filtered `pendingReveals` to the entries this viewer may see — a
 *  private look (Urza's Bauble) reaches only the looker, a public reveal
 *  reaches everyone — so every entry here is for us to show.
 *
 *  Each reveal id is shown ONCE: dismissed by × or after the timeout, tracked
 *  in a client-only `dismissed` set. A reactive re-render of the same server
 *  snapshot therefore never re-pops an already-seen reveal, while the next
 *  resolution's fresh batch (new ids) shows again. The persistent visibility
 *  of a looked card (it stays face-up in its zone) is the separate `knownTo`
 *  grant the caller also performs — this box is only the momentary "here is
 *  what you saw". An announcement of the same resolution is a news line of the
 *  notice column, not part of this box. */
export default function RevealNotificationOverlay() {
    const { pendingReveals, pendingChoices, playerId } = useGameContext();
    const [dismissed, setDismissed] = useState<ReadonlySet<string>>(
        () => new Set()
    );

    // A viewer who is being PROMPTED right now sees the cards in the picker
    // itself (a hand reveal followed by its own picker — Thoughtseize,
    // CR 701.20a), so the box stays down (issue #3425).
    const prompted =
        pendingChoices !== undefined &&
        pendingChoices.length > 0 &&
        pendingChoices[0].playerId === playerId;

    // The most recent still-undismissed reveal (entries are enqueued in order,
    // so the last one is the newest); the next tick surfaces the one below
    // once this is dismissed.
    const active = prompted
        ? undefined
        : (pendingReveals ?? []).filter((r) => !dismissed.has(r.id)).at(-1);

    const activeId = active?.id;
    const dismiss = (id: string) =>
        setDismissed((prev) => new Set(prev).add(id));
    const dismissRef = useRef(dismiss);
    useEffect(() => {
        dismissRef.current = dismiss;
    });
    useEffect(() => {
        if (activeId === undefined) return;
        const timer = setTimeout(
            () => dismissRef.current(activeId),
            REVEAL_NOTIFICATION_MS
        );
        return () => clearTimeout(timer);
    }, [activeId]);

    if (!active) return null;

    const multiple = active.cards.length > 1;
    // CR 701.23b — the fail-to-find notice carries NO cards: the whole message
    // is that a library search ended with nothing found, which is why it needs
    // a heading of its own rather than "Revealed cards" over an empty row.
    const heading =
        active.kind === "fail-to-find"
            ? "No card found"
            : active.kind === "look"
              ? multiple
                  ? "You look at these cards"
                  : "You look at this card"
              : multiple
                ? "Revealed cards"
                : "Revealed card";

    return (
        <div
            data-testid="reveal-box"
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed left-2 top-2 z-modal max-w-[calc(50vw-0.5rem)] sm:max-w-sm"
        >
            <Panel
                density="compact"
                className="pointer-events-auto flex flex-col gap-2 overflow-hidden"
            >
                <div className="flex items-center justify-between gap-3">
                    <p className="text-display text-sm text-text">{heading}</p>
                    <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => dismiss(active.id)}
                        aria-label="Dismiss reveal"
                        className="min-h-[max(var(--touch-min),1.5rem)] min-w-[max(var(--touch-min),1.5rem)] px-1"
                    >
                        <X aria-hidden className="size-4" />
                    </Button>
                </div>
                {active.kind === "fail-to-find" ? (
                    <p className="max-w-64 text-sm text-text-muted">
                        A library search ended without finding a card.
                    </p>
                ) : (
                    <div className="flex flex-wrap items-center gap-2">
                        {active.cards.map((c) => (
                            <div
                                key={c.instanceId}
                                className="w-16 aspect-5/7 sm:w-24"
                            >
                                <CardImage
                                    card={{ id: c.cardId }}
                                    sizes="96px"
                                    includeThumb={false}
                                />
                            </div>
                        ))}
                    </div>
                )}
                <RevealDrainBar
                    key={active.id}
                    durationMs={REVEAL_NOTIFICATION_MS}
                />
            </Panel>
        </div>
    );
}
