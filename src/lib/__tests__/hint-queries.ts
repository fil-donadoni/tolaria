import {
    buildQueries,
    queryHelpers,
    type Matcher,
    type MatcherOptions,
} from "@testing-library/react";

/** Find a control by what its shared tooltip says to assistive tech
 *  (`ControlTooltip`'s `aria-description`) — what `getByTitle` was. */
const queryAllByHint = (
    container: HTMLElement,
    hint: Matcher,
    options?: MatcherOptions
) =>
    queryHelpers.queryAllByAttribute(
        "aria-description",
        container,
        hint,
        options
    );

const [queryByHint, getAllByHint, getByHint] = buildQueries(
    queryAllByHint,
    (_, hint) => `Found several elements hinting ${String(hint)}`,
    (_, hint) => `Unable to find an element hinting ${String(hint)}`
);

export { getAllByHint, getByHint, queryAllByHint, queryByHint };
