import { cn } from "@/lib/utils";
import { useCardMenu } from "~/hooks/useCardMenu";
import type { PileAction } from "~/hooks/usePileActionsContext";
import { planFromVerbs } from "~/lib/card-click-plan";

/** A pile tile and its verbs (library, graveyard, exile): a left click opens
 *  the Card Menu of `actions` beside the tile. With none, the tile keeps its
 *  own click. */
export default function PileVerbMenu({
    actions,
    children,
}: {
    actions: readonly PileAction[];
    children: React.ReactNode;
}) {
    const { menu, ...handlers } = useCardMenu({
        plan: () =>
            planFromVerbs(
                actions.map(({ key, label }) => ({
                    id: key,
                    oracleText: label,
                }))
            ),
        onActivate: (key) => actions.find((a) => a.key === key)?.onSelect(),
    });
    return (
        <>
            <div
                className={cn(
                    "relative",
                    actions.length > 0 && "cursor-pointer select-none"
                )}
                {...handlers}
            >
                {children}
            </div>
            {menu}
        </>
    );
}
