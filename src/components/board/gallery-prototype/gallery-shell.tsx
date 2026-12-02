// PROTOTYPE (throwaway) — the four shells around the same gallery content.
//   0  today: centred modal, blurred scrim, board gone
//   A  tray: a band rising from the bottom, no scrim, board visible above
//   B  drawer: a column on the right (over piles + controller pod), no scrim
//   C  out of the zone: the cards spread out of their own pile, light dim
// All four use the shared Panel frame and the shared Button.
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
    Panel,
    PanelBody,
    PanelFooter,
    PanelHeader,
} from "@/components/ui/panel";
import type { GalleryKey } from "../board-ground-prototype/ground-proto-params";

type GalleryShellProps = {
    variant: Exclude<GalleryKey, "off">;
    title: string;
    subtitle: string;
    counter: string;
    canConfirm: boolean;
    /** screen rect of the source pile (variant C) */
    zone: DOMRect | null;
    onMinimize: () => void;
    children: ReactNode;
};

const WRAP: Record<GalleryShellProps["variant"], string> = {
    "0": "fixed inset-0 z-[1900] flex items-center justify-center modal-scrim",
    A: "pointer-events-none fixed bottom-0 left-0 right-[348px] z-[1900] flex justify-center px-3 pb-3",
    B: "pointer-events-none fixed bottom-3 right-3 top-3 z-[1900] flex",
    C: "fixed inset-0 z-[1900] bg-black/35",
};

export default function GalleryShell({
    variant,
    title,
    subtitle,
    counter,
    canConfirm,
    zone,
    onMinimize,
    children,
}: GalleryShellProps) {
    const actions = (
        <>
            <Button variant="ghost" size="sm" onClick={onMinimize}>
                Look at the board
            </Button>
            <Button variant="secondary" size="sm">
                Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={!canConfirm}>
                Confirm {counter}
            </Button>
        </>
    );

    // A: one line of chrome, one line of cards — as low as it can be.
    if (variant === "A")
        return (
            <div className={WRAP.A}>
                <Panel
                    density="compact"
                    className="pointer-events-auto w-full max-w-[min(100%,1180px)] shadow-[0_-12px_40px_rgba(0,0,0,0.6)]"
                >
                    <div className="flex items-center gap-3 px-3 pt-2">
                        <span className="text-sm font-semibold text-text-primary">
                            {title}
                        </span>
                        <span className="truncate text-xs text-text-secondary">
                            {subtitle}
                        </span>
                        <span className="ml-auto flex shrink-0 items-center gap-2">
                            {actions}
                        </span>
                    </div>
                    <div className="overflow-x-auto px-3 pb-3 pt-3">
                        {children}
                    </div>
                </Panel>
            </div>
        );

    const body = (
        <>
            <PanelHeader title={title} subtitle={subtitle} />
            <PanelBody className="min-h-0 flex-1 overflow-auto">
                {children}
            </PanelBody>
            <PanelFooter>{actions}</PanelFooter>
        </>
    );

    if (variant === "B")
        return (
            <div className={WRAP.B}>
                <Panel
                    density="compact"
                    className="pointer-events-auto flex w-[340px] flex-col shadow-[-12px_0_40px_rgba(0,0,0,0.6)]"
                >
                    {body}
                </Panel>
            </div>
        );

    if (variant === "C") {
        // grows up-and-left from the pile the cards belong to
        const right = zone ? window.innerWidth - zone.right : 12;
        const bottom = zone ? window.innerHeight - zone.top + 10 : 120;
        return (
            <div className={WRAP.C}>
                {zone && (
                    <div
                        className="absolute rounded-[8px]"
                        style={{
                            left: zone.left - 4,
                            top: zone.top - 4,
                            width: zone.width + 8,
                            height: zone.height + 8,
                            boxShadow:
                                "0 0 0 2px var(--color-accent-strong), 0 0 24px var(--color-accent-strong)",
                        }}
                    />
                )}
                <div
                    className="absolute flex max-h-[70vh] max-w-[62vw]"
                    style={{ right, bottom }}
                >
                    <Panel density="compact" className="flex flex-col">
                        {body}
                    </Panel>
                </div>
            </div>
        );
    }

    return (
        <div className={WRAP["0"]}>
            <Panel size="wide" className="flex max-h-[86vh] w-[880px] flex-col">
                {body}
            </Panel>
        </div>
    );
}
