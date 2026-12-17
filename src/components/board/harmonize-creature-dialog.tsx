// surface-form: focused-choice
import type { CardInstance } from "~/types/game";
import { getDefinition } from "@convex/cards";
import { useState } from "react";
import FocusedChoice from "~/components/ui/focused-choice";
import { useLocalFocusedChoice } from "~/hooks/useLocalFocusedChoice";
import CardImage from "~/components/cards/card-image";
import { PILE_GRID_TILE_W } from "~/lib/card-layout";
import { pickerRingClass } from "~/lib/picker-ring";
import { displayCardId } from "~/lib/card-utils";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** CR 702.180a/b — the Harmonize creature picker, asked BEFORE the cast is
 *  announced: "tapping up to one untapped creature you control", whose power
 *  reduces the generic part of the harmonize cost. The choice is part of the
 *  announcement (CR 601.2b), so this dialog dispatches nothing itself — the
 *  pick rides `announceCast`'s `harmonizeCreatureId` through `onPick`, and
 *  "Don't tap" announces the cast with no creature. Dismissing abandons the
 *  cast before anything reached the server. */
export default function HarmonizeCreatureDialog({
    creatures,
    onPick,
    onCancel,
}: {
    /** The caster's untapped creatures, each with its live power. */
    creatures: { card: CardInstance; power: number }[];
    onPick: (creatureId: string | undefined) => void;
    onCancel: () => void;
}) {
    const [picked, setPicked] = useState<string | undefined>();
    const { collapsed, collapse } = useLocalFocusedChoice("Harmonize");
    return (
        <FocusedChoice
            collapsed={collapsed}
            onCollapse={collapse}
            title="Harmonize"
            subtitle="Tap up to one untapped creature you control — its power reduces the generic mana of the harmonize cost"
            cancel={{ label: "Cancel", onClick: onCancel }}
            confirm={{
                label: picked ? "Tap creature" : "Don't tap a creature",
                onClick: () => onPick(picked),
            }}
        >
            <div className="flex flex-wrap justify-center gap-2 p-1">
                {creatures.map(({ card, power }) => (
                    <ControlTooltip
                        key={card.id}
                        label={`${getDefinition(displayCardId(card)).name} — reduces the cost by ${Math.max(0, power)}`}
                        trigger={
                            <button
                                type="button"
                                aria-pressed={picked === card.id}
                                onClick={() =>
                                    setPicked(
                                        picked === card.id ? undefined : card.id
                                    )
                                }
                                aria-label={`Tap ${getDefinition(displayCardId(card)).name} (power ${power})`}
                                className={`relative ${PILE_GRID_TILE_W} aspect-5/7 overflow-hidden transition-all cursor-pointer ${pickerRingClass(picked === card.id)}`}
                            >
                                <CardImage card={card} />
                            </button>
                        }
                    />
                ))}
            </div>
        </FocusedChoice>
    );
}
