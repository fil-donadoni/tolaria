import { useId } from "react";
import { Button } from "~/components/ui/button";
import type { FocusedChoiceAction } from "~/components/ui/focused-choice";
import { Keycap } from "~/components/ui/keycap";
import { ariaKeyShortcuts } from "~/lib/hotkeys";
import { withSymbols } from "~/lib/oracle-text";

/** One answer of a Focused Choice: a large plate with its label, its key and a
 *  line saying what it does. The line describes the button; it is never part
 *  of its name. */
export default function FocusedChoiceAnswer({
    action,
    primary = false,
}: {
    action: FocusedChoiceAction;
    primary?: boolean;
}) {
    const id = useId();
    const { label, hint, keycap } = action;
    return (
        <Button
            type="button"
            aria-labelledby={`${id}-label`}
            aria-describedby={hint ? `${id}-hint` : undefined}
            aria-keyshortcuts={keycap && ariaKeyShortcuts(keycap)}
            variant={primary ? "primary" : "secondary"}
            size="large"
            onClick={action.onClick}
            disabled={action.disabled}
            className={`min-h-16 w-[calc(50%-0.375rem)] flex-col gap-0.5 whitespace-normal sm:w-80 short-viewport:min-h-12 ${primary ? "" : "bg-surface-base/80"}`}
        >
            <span className="inline-flex items-center gap-2 type-panel-title">
                <span id={`${id}-label`}>{withSymbols(label)}</span>
                {keycap && (
                    <Keycap hotkey={keycap} className="hidden md:inline-flex" />
                )}
            </span>
            {hint && (
                <span
                    id={`${id}-hint`}
                    className="font-sans type-secondary opacity-80"
                >
                    {withSymbols(hint)}
                </span>
            )}
        </Button>
    );
}
