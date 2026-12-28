import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";
import DebugButton from "./debug-button";
import { useQuizReview } from "./quiz-review-context";

/** A verdict quiz action: the shared `Button` in the post-game review, the
 *  debug panel's compact one everywhere else (issue #15020). */
export default function QuizButton({
    onClick,
    disabled = false,
    primary = false,
    className,
    children,
}: {
    onClick: () => void;
    disabled?: boolean;
    primary?: boolean;
    className?: string;
    children: ReactNode;
}) {
    if (!useQuizReview()) {
        return (
            <DebugButton
                onClick={onClick}
                disabled={disabled}
                variant={primary ? "primary" : "default"}
                className={className}
            >
                {children}
            </DebugButton>
        );
    }
    return (
        <Button
            type="button"
            variant={primary ? "primary" : "secondary"}
            onClick={onClick}
            disabled={disabled}
            className={className}
        >
            {children}
        </Button>
    );
}
