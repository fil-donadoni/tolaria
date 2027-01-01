// PROTOTYPE (issue #15260) variant A, "Action bar": content on the whole
// screen, every control in one full-width bar. Left = leave the choice (look,
// menu, cancel), right = answer it.
import { Eye, Menu, X } from "lucide-react";
import { Button } from "~/components/ui/button";
import { HOTKEYS } from "~/lib/hotkeys";
import type { LayoutProps } from "./layout-props";
import ProtoHeading from "./proto-heading";

export default function VariantABar(p: LayoutProps) {
    return (
        <>
            <div className="flex min-h-0 flex-1 flex-col overflow-auto p-2">
                <div className="my-auto flex w-full min-w-0 flex-col gap-8 short-viewport:gap-3 [&_.opening-hand-stage]:h-[min(24rem,50dvh)]! sm:px-4">
                    <ProtoHeading
                        {...p}
                        className="items-center px-4 text-center"
                    />
                    {p.children}
                </div>
            </div>
            <div className="shrink-0 border-t border-[var(--hairline)] bg-surface-base/80 px-3 py-3 sm:px-6 short-viewport:py-2">
                <div className="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-2 sm:mr-auto">
                        <Button
                            variant="secondary"
                            size="large"
                            keycap={HOTKEYS.collapsePrompt}
                            onClick={p.onCollapse}
                            className="max-sm:flex-1 max-sm:px-2"
                        >
                            <Eye />
                            Look at the board
                        </Button>
                        {p.onMenu && (
                            <Button
                                variant="secondary"
                                size="large"
                                onClick={p.onMenu}
                                className="max-sm:flex-1 max-sm:px-2"
                            >
                                <Menu />
                                Game menu
                            </Button>
                        )}
                        {p.cancel && (
                            <Button
                                variant="secondary"
                                size="large"
                                onClick={p.cancel.onClick}
                                disabled={p.cancel.disabled}
                                className="max-sm:flex-1 max-sm:px-2"
                            >
                                <X />
                                {p.cancel.label}
                            </Button>
                        )}
                    </div>
                    <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:gap-3">
                        {p.alternative ? (
                            <Button
                                variant="secondary"
                                size="large"
                                onClick={p.alternative.onClick}
                                disabled={p.alternative.disabled}
                                className="sm:min-w-44"
                            >
                                {p.alternative.label}
                            </Button>
                        ) : (
                            <span
                                aria-live="polite"
                                className="min-w-16 text-center type-body tabular-nums text-text"
                            >
                                {p.counter}
                            </span>
                        )}
                        {p.confirm && (
                            <Button
                                size="large"
                                onClick={p.confirm.onClick}
                                disabled={p.confirm.disabled}
                                keycap={HOTKEYS.passPriority}
                                className="col-start-2 sm:min-w-44"
                            >
                                {p.confirm.label}
                            </Button>
                        )}
                    </div>
                </div>
            </div>
        </>
    );
}
