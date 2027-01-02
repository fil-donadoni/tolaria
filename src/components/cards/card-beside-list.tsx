import type { ReactNode } from "react";
import type { CardInstance } from "~/types/game";
import CardImage from "~/components/cards/card-image";
import { Panel } from "~/components/ui/panel";

/** The body of a choice about one card being cast (issue #15260): the card
 *  large, and beside it one list of what there is to choose. With no list the
 *  card stands alone and the two answers below are the choice. */
export default function CardBesideList({
    card,
    children,
}: {
    card?: CardInstance | { id: string };
    children?: ReactNode;
}) {
    return (
        <div className="mx-auto flex w-full max-w-3xl flex-col items-center justify-center gap-4 px-3 sm:flex-row sm:gap-8">
            {card && (
                <div
                    className={`relative aspect-[5/7] shrink-0 ${children ? "h-[max(6.3rem,min(22rem,26dvh))] sm:h-[max(6.3rem,min(22rem,50dvh))]" : "h-[max(6.3rem,min(26rem,50dvh))]"}`}
                >
                    <CardImage card={card} sizes="320px" />
                </div>
            )}
            {children && (
                <Panel
                    density="comfortable"
                    className="w-full sm:flex-1 short-viewport:py-1"
                >
                    {children}
                </Panel>
            )}
        </div>
    );
}
