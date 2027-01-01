// PROTOTYPE (issue #15260): variant C's answer, a large button with a line
// saying what it does.
import { Button } from "~/components/ui/button";
import { Keycap } from "~/components/ui/keycap";
import { ariaKeyShortcuts, HOTKEYS } from "~/lib/hotkeys";
import { withSymbols } from "~/lib/oracle-text";
import type { ProtoAction } from "./layout-props";

export default function AnswerPlate({
    action,
    primary = false,
}: {
    action: ProtoAction;
    primary?: boolean;
}) {
    const key = primary ? HOTKEYS.passPriority : action.keycap;
    return (
        <Button
            aria-keyshortcuts={key && ariaKeyShortcuts(key)}
            variant={primary ? "primary" : "secondary"}
            size="large"
            onClick={action.onClick}
            disabled={action.disabled}
            className={`min-h-16 w-[calc(50%-0.375rem)] sm:w-80 flex-col gap-0.5 whitespace-normal short-viewport:min-h-12 ${primary ? "" : "bg-surface-base/80"}`}
        >
            <span className="inline-flex items-center gap-2 type-panel-title">
                <span>{withSymbols(action.label)}</span>
                {key && (
                    <Keycap hotkey={key} className="hidden md:inline-flex" />
                )}
            </span>
            {action.hint && (
                <span className="font-sans type-secondary opacity-80">
                    {withSymbols(action.hint)}
                </span>
            )}
        </Button>
    );
}
