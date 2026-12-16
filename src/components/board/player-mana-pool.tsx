import type { Color } from "~/types/cards";
import { colors } from "~/types/cards";
import type { Player, RestrictedMana } from "~/types/game";
import { useGameContext } from "~/hooks/useGameContext";
import { cardDefName, restrictedManaLabel } from "~/lib/restricted-mana";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** Resolves the printed name of the card a `castableCardId` (instance id) refers
 *  to by locating that instance in the player's exile and mapping it to its def
 *  id. Returns undefined when the instance can't be found (e.g. already cast). */
function resolveExiledCardName(
    player: Player,
    instanceId: string
): string | undefined {
    const inst = player.exile.find((c) => c.id === instanceId);
    return inst ? cardDefName(inst.card.id) : undefined;
}

export default function PlayerManaPool({
    player,
    placement,
}: {
    player: Player;
    /** Where the pool hangs off its anchor. Omitted ⇒ by seat: the viewer's
     *  above-start, the opponent's below-end. A phone's left-rail ring
     *  (issue #13112) asks explicitly, so the pool grows along the rail and
     *  never off the screen's left edge. */
    placement?: "above" | "below";
}) {
    const { playerId } = useGameContext();
    const isMe = player.id === playerId;
    const colorsWithMana = colors.filter(
        (color) => (player.manaPool[color] ?? 0) > 0
    );

    // Restricted mana (CR 106.6, ADR 0022 / 0042) floats in a parallel pool and
    // is invisible in the ordinary `manaPool`. Surface it here so the player can
    // see that activating e.g. Ice Cauldron's second ability produced mana — and
    // why that mana is set apart (its spend restriction).
    const restricted: RestrictedMana[] = player.restrictedMana ?? [];

    if (!colorsWithMana.length && restricted.length === 0) {
        return null;
    }

    // Local player sits at the bottom of the viewport, so the pool hovers above
    // their life cell. The opponent sits at the top with the side-row mirrored
    // (flex-col-reverse): anchor the pool below their life cell so it stays
    // on-screen instead of being clipped above the viewport edge.
    const positionClass =
        placement === "above"
            ? "left-0 bottom-full mb-2"
            : placement === "below"
              ? "left-0 top-full mt-2"
              : isMe
                ? "left-0 bottom-full mb-2"
                : "right-0 top-full mt-2";

    // Purely informational (no click handler, anywhere) — floating above the
    // nameplate it can still visually stray into the battlefield's own
    // territory (e.g. several colors + restricted mana units stacked), which
    // the reserved portrait nameplate band does not size for. `pointer-events-
    // none` (review fixup, #1814) makes that harmless: a click always falls
    // through to whatever card is underneath instead of the pool silently
    // eating the tap (the same class of bug the nameplate collision was).
    return (
        <div
            data-testid="mana-pool"
            className={`pointer-events-none absolute ${positionClass} z-20 inline-flex w-max flex-col gap-1 bg-black/60 px-2 py-1 rounded-md whitespace-nowrap`}
        >
            {colorsWithMana.length > 0 && (
                <div className="inline-flex gap-2">
                    {colorsWithMana.map((color: Color, key) => (
                        <div
                            className="flex items-center gap-1 shrink-0"
                            key={key}
                        >
                            <img
                                src={`/img/symbols/${color}.svg`}
                                className="size-5 shrink-0"
                            />
                            <p className="font-bold text-sm text-white">
                                {player.manaPool[color] ?? 0}
                            </p>
                        </div>
                    ))}
                </div>
            )}
            {restricted.map((unit, key) => (
                <ControlTooltip
                    key={`restricted-${key}`}
                    label={restrictedManaLabel(unit, (id) =>
                        resolveExiledCardName(player, id)
                    )}
                    trigger={
                        <div
                            className="pointer-events-auto flex items-center gap-1 shrink-0 rounded border border-accent/70 bg-accent/10 px-1"
                            data-restricted-mana
                        >
                            <img
                                src={`/img/symbols/${unit.color}.svg`}
                                className="size-4 shrink-0"
                            />
                            <p className="font-bold text-xs text-accent-strong">
                                {unit.amount}
                            </p>
                            <span className="type-secondary text-accent-strong/90">
                                {restrictedManaLabel(unit, (id) =>
                                    resolveExiledCardName(player, id)
                                )}
                            </span>
                        </div>
                    }
                />
            ))}
        </div>
    );
}
