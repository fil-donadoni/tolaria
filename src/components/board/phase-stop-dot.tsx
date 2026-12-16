import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "~/components/ui/tooltip";

type PhaseStopDotProps = {
    active: boolean;
    onClick: () => void;
    ariaLabel: string;
    tooltip: React.ReactNode;
};

export default function PhaseStopDot({
    active,
    onClick,
    ariaLabel,
    tooltip,
}: PhaseStopDotProps) {
    // The button fills its whole cell (issue #11654): a 14px dot inside a
    // 40×32 hit area, so a stop is easy to hit and the dot never has to be.
    return (
        <Tooltip iconOnly>
            <TooltipTrigger
                render={<button type="button" />}
                onClick={onClick}
                aria-label={ariaLabel}
                aria-pressed={active}
                className="group grid h-full w-full place-items-center shrink-0 cursor-pointer"
            >
                <span
                    className={`block h-3.5 w-3.5 rounded-full border transition-colors ${
                        active
                            ? "bg-transparent border-white"
                            : "bg-transparent border-white/15 group-hover:border-white/40"
                    }`}
                />
            </TooltipTrigger>
            <TooltipContent
                side="right"
                className="items-start gap-0 px-2 py-1"
            >
                {tooltip}
            </TooltipContent>
        </Tooltip>
    );
}
