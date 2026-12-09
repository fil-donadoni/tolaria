import { cloneElement, type ReactElement, type ReactNode } from "react";
import { cn } from "~/lib/utils";
import { ariaKeyShortcuts, type Hotkey } from "~/lib/hotkeys";
import { Keycap } from "./keycap";
import { hasVisibleText } from "./has-visible-text";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import { withSymbols } from "~/lib/oracle-text";
import { symbolsToSpokenText } from "~/lib/symbol-names";

/** A control's tooltip — hover, focus or touch long press: its name, a 5–8 word description
 *  in small type under it, and — for an ICON-ONLY control — its hotkey's
 *  keycap. A labelled control already draws its keycap after the label, so it passes no `hotkey` here.
 *
 *  It opens at once on an icon-only trigger (the tooltip is its only label)
 *  and after 300 ms beside visible text (issue #11626) — `iconOnly`, which
 *  defaults from whether the trigger shows any text — and closes on leave.
 *
 *  `trigger` is the control itself, rendered as the tooltip trigger (base-ui
 *  `render`), so it keeps its own props, children and `aria-label`; a
 *  `hotkey` also adds `aria-keyshortcuts` from the declaration the cap
 *  draws.
 *
 *  It is also what a native `title=` was (issue #11632): the `label` reaches
 *  assistive tech as the trigger's `aria-description`, or as its name when
 *  the trigger is a button or component with no text or `aria-label`. No
 *  `label` renders the trigger with no popup, keeping the tree stable.
 *
 *  `disabledHost` is for a control whose tooltip says WHY it is disabled: a
 *  disabled control gets no reliable hover or touch, so it is wrapped in a
 *  `<span>` with these classes (its box in the layout) which owns the
 *  gesture. */
export function ControlTooltip({
    label,
    description,
    hotkey,
    trigger,
    side = "top",
    iconOnly = !hasVisibleText(trigger),
    disabledHost,
}: {
    label: string | undefined;
    description?: string;
    hotkey?: Hotkey;
    trigger: ReactElement;
    side?: "top" | "bottom" | "left" | "right";
    iconOnly?: boolean;
    disabledHost?: string;
}) {
    const own = trigger.props as {
        "aria-label"?: string;
        children?: ReactNode;
        className?: string;
    };
    const spoken = label ? symbolsToSpokenText(label) : undefined;
    // A name only where ARIA allows one: never on a generic `<div>`/`<span>`.
    const names =
        iconOnly &&
        (typeof trigger.type !== "string" || trigger.type === "button") &&
        !own["aria-label"] &&
        !hasVisibleText(own.children);
    const described: Record<string, string> = !spoken
        ? {}
        : names
          ? { "aria-label": spoken }
          : spoken === own["aria-label"]
            ? {}
            : { "aria-description": spoken };
    return (
        <Tooltip iconOnly={iconOnly} disabled={!label}>
            <TooltipTrigger
                render={
                    disabledHost === undefined ? (
                        trigger
                    ) : (
                        <span className={disabledHost}>
                            {cloneElement(trigger, {
                                ...described,
                                className: cn(
                                    own.className,
                                    "disabled:pointer-events-none"
                                ),
                            } as Partial<unknown>)}
                        </span>
                    )
                }
                // Spread, never `={undefined}`: a labelled trigger carries its
                // own `aria-keyshortcuts`, which an explicit undefined would
                // merge away.
                {...(hotkey
                    ? { "aria-keyshortcuts": ariaKeyShortcuts(hotkey) }
                    : {})}
                {...(disabledHost === undefined ? described : {})}
            />
            {label && (
                <TooltipContent side={side}>
                    <span className="flex flex-col gap-0.5">
                        <span
                            data-control-tooltip-label
                            className="whitespace-pre-line"
                        >
                            {withSymbols(label)}
                        </span>
                        {description && (
                            <span
                                data-control-tooltip-description
                                className="text-[10px] leading-tight opacity-75"
                            >
                                {withSymbols(description)}
                            </span>
                        )}
                    </span>
                    {hotkey && <Keycap hotkey={hotkey} />}
                </TooltipContent>
            )}
        </Tooltip>
    );
}
