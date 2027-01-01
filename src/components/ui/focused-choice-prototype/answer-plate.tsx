// PROTOTYPE (issue #15260): variant C's answer, a large button with a line
// saying what it does.
import { Button } from "~/components/ui/button";
import { withSymbols } from "~/lib/oracle-text";
import type { ProtoAction } from "./layout-props";

export default function AnswerPlate({
    action,
    primary = false,
}: {
    action: ProtoAction;
    primary?: boolean;
}) {
    return (
        <Button
            variant={primary ? "primary" : "secondary"}
            size="large"
            onClick={action.onClick}
            disabled={action.disabled}
            className={`col-span-1 min-h-16 w-full flex-col gap-0.5 whitespace-normal short-viewport:min-h-12 ${primary ? "col-start-2" : "bg-surface-base/80"}`}
        >
            <span className="type-panel-title">
                {withSymbols(action.label)}
            </span>
            {action.hint && (
                <span className="font-sans type-secondary opacity-80">
                    {withSymbols(action.hint)}
                </span>
            )}
        </Button>
    );
}
