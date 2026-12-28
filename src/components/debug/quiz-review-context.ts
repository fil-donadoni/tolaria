import { createContext, useContext } from "react";

/** True inside the post-game review (issue #15020), where the verdict quiz
 *  wears the design system's sizes; false in the debug panel, whose 293px
 *  sheet keeps the compact ones. */
export const QuizReviewContext = createContext(false);

export const useQuizReview = () => useContext(QuizReviewContext);

/** The quiz's two text sizes: a `line` it asks or answers with, and a `note`
 *  beside it. */
export function useQuizText(): { line: string; note: string } {
    return useQuizReview()
        ? { line: "type-body", note: "type-secondary" }
        : { line: "text-[11px]", note: "text-[10px]" };
}
