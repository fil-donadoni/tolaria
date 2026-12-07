import { Button } from "~/components/ui/button";
import { Keycap } from "~/components/ui/keycap";
import { HOTKEYS, ariaKeyShortcuts } from "~/lib/hotkeys";
import { cn } from "~/lib/utils";
import { withSymbols } from "~/lib/oracle-text";
import { symbolsToSpokenText } from "~/lib/symbol-names";

/** One-line stand-in for a collapsed prompt (issue #7425): the prompt's title
 *  and a "C to expand" hint. Clicking expands too. */
export default function CollapsedPromptPill({
    title,
    onExpand,
    className,
}: {
    title: string;
    onExpand: () => void;
    className?: string;
}) {
    return (
        <Button
            type="button"
            onClick={onExpand}
            aria-label={`Expand: ${symbolsToSpokenText(title)}`}
            aria-keyshortcuts={ariaKeyShortcuts(HOTKEYS.collapsePrompt)}
            variant="secondary"
            size="large"
            className={cn("pointer-events-auto", className)}
        >
            <span className="text-display">{withSymbols(title)}</span>
            {/* The `C` hint (issue #9833): the shared keycap, from the
                declaration `usePromptCollapseHotkey` matches; hidden with
                its caption under a coarse pointer. */}
            <span
                aria-hidden
                className="inline-flex items-center gap-1 type-secondary text-text-muted pointer-coarse:hidden"
            >
                <Keycap hotkey={HOTKEYS.collapsePrompt} />
                to expand
            </span>
        </Button>
    );
}
