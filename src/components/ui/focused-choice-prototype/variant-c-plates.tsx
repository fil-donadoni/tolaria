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
            <div className="grid shrink-0 grid-cols-2 items-start gap-2 p-3 sm:grid-cols-[1fr_auto_1fr] sm:p-4 short-viewport:p-2">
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
                <ProtoHeading
                    {...p}
                    className="items-center text-center max-sm:order-last max-sm:col-span-2 max-sm:pt-4"
                />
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
            <div className="flex min-h-0 flex-1 flex-col overflow-auto p-2">
                <div className="my-auto flex w-full min-w-0 flex-col gap-6 short-viewport:gap-2 [&_.opening-hand-stage]:h-[min(26rem,50dvh)]! sm:px-4">
                    {p.children}
                </div>
            </div>
            <div className="mx-auto grid w-full max-w-3xl shrink-0 grid-cols-2 items-stretch gap-3 p-3 sm:pb-8 short-viewport:pb-2">
                {p.alternative ? (
                    <AnswerPlate action={p.alternative} />
                ) : (
                    <span
                        aria-live="polite"
                        className="self-center text-center type-section-title tabular-nums text-text"
                    >
                        {p.counter}
                    </span>
                )}
                {p.confirm && <AnswerPlate action={p.confirm} primary />}
            </div>
        </>
    );
}
