import type { FocusedChoiceAction } from "~/components/ui/focused-choice";

/** How a pile pick (a search, a look, a reveal, a zone pick) is answered. */
export type PilePickAnswer =
    /** Pick between `min` and `max` cards. */
    | { mode: "pick"; min: number; max: number }
    /** A look with nothing to pick: Done acknowledges it. */
    | { mode: "acknowledge" }
    /** The graveyard leg of a may-pay (CR 118.12a): return `required` cards or
     *  decline to pay. */
    | { mode: "may-pay-return"; required: number };

/** The footer's counter, "1 of 2"; absent when nothing is counted. */
export function pilePickCounter(
    answer: PilePickAnswer,
    selected: number
): string | undefined {
    switch (answer.mode) {
        case "pick":
            return answer.max > 0 ? `${selected} of ${answer.max}` : undefined;
        case "may-pay-return":
            return `${selected} of ${answer.required}`;
        case "acknowledge":
            return undefined;
    }
}

/** The label and enabled state of a `pick` answer's confirm button.
 *
 *  `max === 0` is the no-hit library search (CR 701.23b / 701.24a): the filter
 *  matched nothing, so the chooser gets the look they are entitled to with
 *  every card inert, and the only thing left to do is shuffle. Naming the
 *  button for that beats a bare "Skip", which reads as a pick being declined.
 *  An optional pick with nothing chosen reads "Skip". */
export function pilePickConfirm(
    answer: Extract<PilePickAnswer, { mode: "pick" }>,
    selected: number
): Pick<FocusedChoiceAction, "label" | "disabled"> & { isSkip: boolean } {
    const label =
        answer.max === 0
            ? "Shuffle"
            : answer.min === 0 && selected === 0
              ? "Skip"
              : "Done";
    return {
        label,
        isSkip: label === "Skip",
        disabled: selected < answer.min || selected > answer.max,
    };
}
