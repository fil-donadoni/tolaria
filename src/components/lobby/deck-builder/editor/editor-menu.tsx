// surface-form: dialog
import { EllipsisVertical } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import GameDialog from "~/components/ui/game-dialog";
import { copyText } from "~/lib/clipboard";
import { deckToText } from "~/lib/deckImport";
import type { DeckEditor } from "./useDeckEditor";

/** What the header has no room for: the automatic deck art, a preset's slug,
 *  Delete. */
export default function EditorMenu({
    editor,
    onDelete,
}: {
    editor: DeckEditor;
    onDelete?: () => Promise<void>;
}) {
    const [confirming, setConfirming] = useState(false);
    const { deck, identity, kind } = editor;
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={
                        <Button
                            variant="ghost"
                            size="icon-large"
                            aria-label="More actions"
                        />
                    }
                >
                    <EllipsisVertical />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                    {kind === "preset" && identity !== null && (
                        <DropdownMenuGroup>
                            <DropdownMenuLabel>
                                Slug: {identity}. It never changes on rename.
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                        </DropdownMenuGroup>
                    )}
                    {/* The header's own Export hides on a phone. */}
                    <DropdownMenuItem
                        className="sm:hidden"
                        disabled={editor.empty}
                        onClick={() => void copyText(deckToText(deck))}
                    >
                        Copy decklist
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        disabled={editor.empty}
                        onClick={editor.clearArt}
                    >
                        Choose the deck art automatically
                    </DropdownMenuItem>
                    {onDelete && (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setConfirming(true)}
                            >
                                Delete deck
                            </DropdownMenuItem>
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
            <GameDialog
                open={confirming}
                onOpenChange={setConfirming}
                title={`Delete "${deck.name}"?`}
                subtitle="This action cannot be undone."
            >
                <div className="mt-4 flex justify-end gap-2">
                    <Button
                        size="large"
                        variant="secondary"
                        onClick={() => setConfirming(false)}
                    >
                        Cancel
                    </Button>
                    <Button
                        size="large"
                        variant="destructive"
                        onClick={() => {
                            setConfirming(false);
                            void onDelete?.();
                        }}
                    >
                        Delete
                    </Button>
                </div>
            </GameDialog>
        </>
    );
}
