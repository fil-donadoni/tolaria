import type { EligibleGraveyard } from "~/lib/graveyard-targets";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

/** Persistent graveyard switcher for the graveyard target dialog (issue #314).
 *  Shown whenever more than one graveyard is eligible (`controller: "any"` and
 *  both graveyards hold ≥1 legal card). Unlike a one-shot choice screen, the tab
 *  strip stays visible above the card picker so the chooser can switch
 *  graveyards at any time without cancelling the spell (Arena parity). Each
 *  tab labels the owner and its legal-card count; `children` is the active
 *  graveyard's panel. Tabs disable while a mutation is in flight. */
export default function GraveyardTabs({
    graveyards,
    activeId,
    onSelect,
    isPending,
    children,
}: {
    graveyards: EligibleGraveyard[];
    activeId: string;
    onSelect: (playerId: string) => void;
    isPending: boolean;
    children: React.ReactNode;
}) {
    return (
        <Tabs value={activeId} onValueChange={(next) => onSelect(String(next))}>
            <TabsList aria-label="Graveyard">
                {graveyards.map((gy) => (
                    <TabsTrigger
                        key={gy.playerId}
                        value={gy.playerId}
                        disabled={isPending}
                    >
                        {gy.isMine ? "My graveyard" : "Opponent's graveyard"}
                        <span className="text-xs text-text-disabled">
                            {gy.cards.length}
                        </span>
                    </TabsTrigger>
                ))}
            </TabsList>
            <TabsContent value={activeId}>{children}</TabsContent>
        </Tabs>
    );
}
