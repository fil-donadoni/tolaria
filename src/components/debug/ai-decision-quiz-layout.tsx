import type { ReactNode } from "react";

/**
 * The quiz's frame (issue #14913). Without a `board` the controls stand alone,
 * exactly as the debug panel has always drawn them. With one — the post-game
 * review's real board — a desktop puts the board beside the question and
 * a narrow screen stacks it above, the controls reachable by scrolling. The
 * board is OUTSIDE the controls, so it stays while a move is ruled wrong.
 * While the position is rebuilt there are no controls yet: the board's column
 * keeps its width, so the board lands where its loader was.
 */
export default function AiDecisionQuizLayout({
    board,
    children,
}: {
    board?: ReactNode;
    children?: ReactNode;
}) {
    if (!board) {
        return (
            <div className="flex flex-col gap-1.5 rounded-sm border border-border-accent/30 p-1.5">
                {children}
            </div>
        );
    }
    return (
        <div
            data-testid="quiz-board-layout"
            className="flex min-w-0 flex-col lg:grid lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]"
        >
            <div className="min-w-0 lg:min-h-0 lg:overflow-auto">{board}</div>
            <div className="flex min-w-0 flex-col gap-3 border-[var(--hairline)] bg-surface p-3 lg:min-h-0 lg:overflow-y-auto lg:border-l">
                {children}
            </div>
        </div>
    );
}
