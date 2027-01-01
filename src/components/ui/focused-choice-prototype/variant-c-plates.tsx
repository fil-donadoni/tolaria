// PROTOTYPE (issue #15260) variant C, "Answer plates": ways out on top, the
// content in the middle, and at the bottom only answers, each a large plate
// that says what it does.
import { ArrowLeft, Eye, Menu } from "lucide-react";
import { Button } from "~/components/ui/button";
import { HOTKEYS } from "~/lib/hotkeys";
import AnswerPlate from "./answer-plate";
import type { LayoutProps } from "./layout-props";
import ProtoHeading from "./proto-heading";

export default function VariantCPlates(p: LayoutProps) {
    return (
        <>
            <div className="flex shrink-0 items-start justify-between gap-2 p-3 sm:p-4 short-viewport:p-2 short-viewport:pointer-events-none short-viewport:absolute short-viewport:inset-x-0 short-viewport:top-0 short-viewport:z-10 short-viewport:*:pointer-events-auto">
                <div className="flex gap-2">
                    {p.cancel && (
                        <Button
                            variant="secondary"
                            size="large"
                            onClick={p.cancel.onClick}
                            disabled={p.cancel.disabled}
                        >
                            <ArrowLeft />
                            {p.cancel.label}
                        </Button>
                    )}
                    {p.onMenu && (
                        <Button
                            variant="secondary"
                            size="large"
                            onClick={p.onMenu}
                        >
                            <Menu />
                            Game menu
                        </Button>
                    )}
                </div>
                <div className="flex justify-end">
                    <Button
                        variant="secondary"
                        size="large"
                        keycap={HOTKEYS.collapsePrompt}
                        onClick={p.onCollapse}
                        className="max-sm:px-2"
                    >
                        <Eye />
                        Look at the board
                    </Button>
                </div>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-auto p-1.5 sm:p-2">
                <div className="my-auto flex w-full min-w-0 flex-col gap-8 short-viewport:gap-3 [&_.opening-hand-stage]:h-[min(26rem,50dvh)]! sm:px-4">
                    <ProtoHeading
                        {...p}
                        className="items-center px-4 text-center"
                    />
                    {p.children}
                </div>
            </div>
            <div className="flex shrink-0 flex-col items-center gap-3 p-3 sm:pb-8 short-viewport:gap-1.5 short-viewport:pb-2">
                {p.counter && (
                    <span
                        aria-live="polite"
                        className="text-center type-panel-title tabular-nums text-text"
                    >
                        {p.counter}
                    </span>
                )}
                <div className="flex w-full items-stretch justify-center gap-3">
                    {p.alternative && <AnswerPlate action={p.alternative} />}
                    {p.confirm && <AnswerPlate action={p.confirm} primary />}
                </div>
            </div>
        </>
    );
}
