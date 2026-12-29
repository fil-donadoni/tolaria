// PROTOTYPE — one host with its attachments, drawn by the chosen variant.
import { useState, type ReactNode } from "react";
import type { CardInstance } from "~/types/game";
import { usePlainPriorityWindow } from "~/hooks/usePlainPriorityWindow";
import { actionableRingClass } from "~/lib/card-actionable";
import CardsPile from "../cards-pile";
import type { AttachedRow, AttachedVariantProps } from "./att-proto-types";
import VariantASpread from "./variant-a-spread";
import VariantBShelf from "./variant-b-shelf";
import VariantCMedallions from "./variant-c-medallions";

export default function AttachedHost({
    variant,
    host,
    hostName,
    rows,
    renderCard,
    canAct,
    onPileCardClick,
}: {
    variant: string;
    host: CardInstance;
    hostName: string;
    rows: AttachedRow[];
    renderCard: (card: CardInstance) => ReactNode;
    canAct: (card: CardInstance) => boolean;
    onPileCardClick: (card: CardInstance) => void;
}) {
    const [pile, setPile] = useState(false);
    const windowOpen = usePlainPriorityWindow();
    const props: AttachedVariantProps = {
        host,
        hostName,
        rows: rows.map((r) => ({
            ...r,
            ringClass:
                r.ringClass ||
                actionableRingClass(windowOpen && canAct(r.card)),
        })),
        renderCard,
        openPile: () => setPile(true),
    };
    return (
        <div className="relative w-full h-full">
            {variant === "A" && <VariantASpread {...props} />}
            <div className="relative z-10 w-full h-full">
                {renderCard(host)}
            </div>
            {variant === "B" && <VariantBShelf {...props} />}
            {variant === "C" && <VariantCMedallions {...props} />}
            <CardsPile
                cards={rows.map((r) => r.card)}
                title={`Attached to ${hostName}`}
                layout="grid"
                open={pile}
                onOpenChange={setPile}
                onCardClick={onPileCardClick}
                captionFor={(c) =>
                    `Attached to: ${rows.find((r) => r.card.id === c.id)?.on}`
                }
            />
        </div>
    );
}
