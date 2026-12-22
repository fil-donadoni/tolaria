// surface-form: dialog
import { Keyboard } from "lucide-react";
import { buttonVariants } from "~/components/ui/button";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { Keycap } from "~/components/ui/keycap";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "~/components/ui/popover";
import { useHotkeyOverrides } from "~/hooks/useHotkeyOverrides";
import { hotkeysForScope, type HotkeyScope } from "~/lib/hotkeys";

/** The hotkeys legend (issue #9833): every binding DECLARED live on this
 *  board, read from `~/lib/hotkeys` — the same rows the handlers match and
 *  the controls' keycaps draw. It used to be its own hand-written list, which
 *  could miss a new binding or advertise a dead one. */
export default function HotkeysLegend({
    scope = "board",
}: {
    /** The board the pod sits on: the GRE board's bindings or the Manual
     *  Board's (`ControllerState.hotkeyScope`). */
    scope?: HotkeyScope;
}) {
    useHotkeyOverrides(); // redraw when a remap lands (issue #7426)
    const rows = hotkeysForScope(scope);
    return (
        <Popover>
            <ControlTooltip
                label="Keyboard shortcuts"
                trigger={
                    <PopoverTrigger
                        className={buttonVariants({
                            variant: "ghost",
                            size: "icon-large",
                        })}
                        aria-label="Show hotkeys"
                    >
                        <Keyboard className="size-5" />
                    </PopoverTrigger>
                }
            />
            <PopoverContent>
                <div className="mb-2 type-label font-semibold leading-none text-text-muted">
                    Hotkeys
                </div>
                <div className="flex flex-col gap-1.5">
                    {rows.map((row) => (
                        <div
                            key={row.label}
                            data-hotkey-row={row.label}
                            className="flex items-center gap-2"
                        >
                            <Keycap hotkey={row} />
                            <span className="text-text-muted">{row.label}</span>
                        </div>
                    ))}
                </div>
            </PopoverContent>
        </Popover>
    );
}
