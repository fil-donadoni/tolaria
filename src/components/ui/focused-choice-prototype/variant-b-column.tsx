// PROTOTYPE (issue #15260) variant B, "Side column": the content takes the
// left, one column on the right says what is asked and stacks the answers. On a
// portrait phone the column splits: the question above, the answers below.
import { Eye, Menu } from "lucide-react";
import CardImage from "~/components/cards/card-image";
import { Button } from "~/components/ui/button";
import { HOTKEYS } from "~/lib/hotkeys";
import type { LayoutProps } from "./layout-props";
import ProtoHeading from "./proto-heading";

export default function VariantBColumn(p: LayoutProps) {
    return (
        <div className="flex min-h-0 flex-1 flex-col sm:grid sm:grid-cols-[minmax(0,1fr)_17rem] sm:grid-rows-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="flex items-start gap-3 border-[var(--hairline)] bg-surface-base/80 p-4 max-sm:border-b sm:col-start-2 sm:row-start-1 sm:min-h-0 sm:flex-col sm:gap-5 sm:overflow-auto sm:border-l sm:p-6 short-viewport:p-4">
                <ProtoHeading {...p} className="max-sm:flex-1" />
                {p.art && (
                    <div className="relative aspect-[5/7] w-20 shrink-0 max-sm:order-first sm:w-full sm:max-w-56 short-viewport:hidden">
                        <CardImage card={{ id: p.art }} sizes="240px" />
                    </div>
                )}
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-auto p-3 sm:col-start-1 sm:row-span-2 sm:row-start-1 sm:p-6 short-viewport:p-3">
                <div className="my-auto flex w-full min-w-0 flex-col gap-6 [&_.opening-hand-stage]:h-[min(40rem,46dvh)]! sm:[&_.opening-hand-stage]:h-[min(44rem,82dvh)]!">
                    {p.children}
                </div>
            </div>
            <div className="flex flex-col gap-2 border-[var(--hairline)] bg-surface-base/80 p-3 max-sm:border-t sm:col-start-2 sm:row-start-2 sm:border-l sm:px-6 sm:pb-6 short-viewport:px-4 short-viewport:pb-3">
                {p.counter && (
                    <span
                        aria-live="polite"
                        className="text-center type-body tabular-nums text-text"
                    >
                        {p.counter}
                    </span>
                )}
                {p.cancel && (
                    <Button
                        variant="secondary"
                        size="large"
                        onClick={p.cancel.onClick}
                        disabled={p.cancel.disabled}
                    >
                        {p.cancel.label}
                    </Button>
                )}
                {p.alternative && (
                    <Button
                        variant="secondary"
                        size="large"
                        onClick={p.alternative.onClick}
                        disabled={p.alternative.disabled}
                    >
                        {p.alternative.label}
                    </Button>
                )}
                {p.confirm && (
                    <Button
                        size="large"
                        onClick={p.confirm.onClick}
                        disabled={p.confirm.disabled}
                        keycap={HOTKEYS.passPriority}
                    >
                        {p.confirm.label}
                    </Button>
                )}
                <div className="mt-1 flex gap-2 border-t border-[var(--hairline)] pt-3 short-viewport:pt-2">
                    <Button
                        variant="secondary"
                        onClick={p.onCollapse}
                        className="flex-1"
                    >
                        <Eye />
                        Board
                    </Button>
                    {p.onMenu && (
                        <Button
                            variant="secondary"
                            onClick={p.onMenu}
                            className="flex-1"
                        >
                            <Menu />
                            Game menu
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
}
