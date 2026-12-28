import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { withSymbols } from "~/lib/oracle-text";

const MARK_CLASS = {
    model: "text-signal-self",
    bot: "text-signal-opponent",
    you: "text-parchment",
    /** The player whose game is reviewed: their own side's green. */
    player: "text-signal-self",
} as const;

/** Who stands behind a move, written after it in that party's colour. */
export type ReviewMoveMark = {
    by: keyof typeof MARK_CLASS;
    text: string;
};

/** One move of a decision review as a full-width button, the parties that
 *  chose it marked in line. The admin Playbook review and the post-game
 *  review (issue #15020) both draw their options with it. */
export default function ReviewMoveButton({
    marks = [],
    selected,
    variant = "secondary",
    className,
    children,
    ...props
}: ComponentProps<typeof Button> & {
    marks?: readonly ReviewMoveMark[];
    /** Set where a press selects the move instead of answering with it. */
    selected?: boolean;
}) {
    return (
        <Button
            type="button"
            size="large"
            variant={variant}
            {...(selected === undefined ? {} : { "aria-pressed": selected })}
            className={cn(
                "h-auto w-full justify-start whitespace-normal break-words text-left",
                selected && "border-accent bg-accent/10 text-parchment",
                className
            )}
            {...props}
        >
            <span className="min-w-0">
                {withSymbols(children)}
                {marks.map((mark) => (
                    <span key={mark.by} className={MARK_CLASS[mark.by]}>
                        {" "}
                        · {mark.text}
                    </span>
                ))}
            </span>
        </Button>
    );
}
