import type { ReactElement } from "react";
import { ariaKeyShortcuts, type Hotkey } from "~/lib/hotkeys";
import { Keycap } from "./keycap";
import { hasVisibleText } from "./has-visible-text";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import { withSymbols } from "~/lib/oracle-text";

/** A control's hover tooltip (issue #9835): its name, a 5–8 word description
 *  in small type under it, and — for an ICON-ONLY control — its hotkey's
 *  keycap. A labelled control already draws its keycap after the label
 *  (issue #9833), so it passes no `hotkey` here.
 *
 *  It opens at once on an icon-only trigger (the tooltip is its only label)
 *  and after 300 ms beside visible text (issue #11626) — `iconOnly`, which
 *  defaults from whether the trigger shows any text — and closes on leave.
 *
 *  `trigger` is the control itself, rendered as the tooltip trigger (base-ui
 *  `render`), so it keeps its own props, children and `aria-label`; a
 *  `hotkey` also adds `aria-keyshortcuts` from the declaration the cap
 *  draws. */
export function ControlTooltip({
    label,
    description,
    hotkey,
    trigger,
    side = "top",
    iconOnly = !hasVisibleText(trigger),
}: {
    label: string;
    description?: string;
    hotkey?: Hotkey;
    trigger: ReactElement;
    side?: "top" | "bottom" | "left" | "right";
    iconOnly?: boolean;
}) {
    return (
        <Tooltip iconOnly={iconOnly}>
            <TooltipTrigger
                render={trigger}
                // Spread, never `={undefined}`: a labelled trigger carries its
                // own `aria-keyshortcuts`, which an explicit undefined would
                // merge away.
                {...(hotkey
                    ? { "aria-keyshortcuts": ariaKeyShortcuts(hotkey) }
                    : {})}
            />
            <TooltipContent side={side}>
                <span className="flex flex-col gap-0.5">
                    <span data-control-tooltip-label>{withSymbols(label)}</span>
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
        </Tooltip>
    );
}
