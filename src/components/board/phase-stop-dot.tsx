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
    // WCAG 2.5.8 requires a 24×24 hit area. The dot visually stays 10×10 so
    // the tracker keeps its compact vertical density; the button expands its
    // interactive surface with padding and collapses the surplus via negative
    // margin so surrounding layout (gap-1 between dot and label) is unchanged.
    return (
        <Tooltip iconOnly>
            <TooltipTrigger
                render={<button type="button" />}
                onClick={onClick}
                aria-label={ariaLabel}
                aria-pressed={active}
                className="group grid place-items-center h-6 w-6 -m-2.25 shrink-0 cursor-pointer"
            >
                <span
                    className={`block h-2.5 w-2.5 rounded-full border transition-colors ${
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
