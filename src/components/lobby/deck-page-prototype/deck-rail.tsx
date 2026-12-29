// PROTOTYPE — throwaway. Sideboarding's inspector column for the whole page:
// the card under the pointer, and under it the cards of the clicked chart.
import { X } from "lucide-react";
import SideboardCardPreview from "~/components/board/sideboarding/sideboard-card-preview";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import { cn } from "~/lib/utils";
import FocusList from "./focus-list";
import type { ViewProps } from "./deck-model";

export default function DeckRail({
    model,
    focus,
    setFocus,
    reader,
    fallbackId,
}: ViewProps & { fallbackId: string | undefined }) {
    const listed = focus && !focus.inPlace ? focus : null;
    const shown = reader.current ?? fallbackId;
    return (
        <aside className="hidden w-80 shrink-0 lg:block">
            <div
                className={cn(
                    "sticky top-4 flex flex-col gap-3",
                    listed
                        ? "h-[calc(100dvh-8rem)]"
                        : "max-h-[calc(100dvh-17rem)]"
                )}
            >
                {shown && (
                    <SideboardCardPreview
                        cardId={shown}
                        view={reader.view}
                        onViewChange={reader.setView}
                        className={cn(
                            "min-h-0",
                            listed && "max-h-[60%] shrink-0"
                        )}
                    />
                )}
                {listed && (
                    <Panel
                        density="compact"
                        className="min-h-0 flex-1 overflow-y-auto"
                    >
                        <div className="flex min-h-8 items-center justify-between gap-2 px-2">
                            <h3 className="type-panel-title text-parchment">
                                {listed.title}
                            </h3>
                            <Button
                                variant="ghost"
                                size="icon-regular"
                                aria-label="Clear the selection"
                                onClick={() => setFocus(null)}
                            >
                                <X />
                            </Button>
                        </div>
                        <FocusList
                            focus={listed}
                            rows={model.main}
                            reader={reader}
                        />
                    </Panel>
                )}
            </div>
        </aside>
    );
}
