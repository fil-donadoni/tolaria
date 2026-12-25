/** The sections of `/admin/verdicts` (issue #13801), one tab each, in order.
 *  The first is the page's default and stays out of the address. */
export const VERDICTS_TABS = [
    { id: "playbook", label: "Playbook review" },
    { id: "disagreements", label: "Disagreements" },
    { id: "contested", label: "Contested" },
] as const;

export type VerdictsTab = (typeof VERDICTS_TABS)[number]["id"];

export type VerdictsSearch = { tab?: Exclude<VerdictsTab, "playbook"> };

/** `?tab=` as the page reads it: an unknown value is dropped. */
export function verdictsSearch(
    search: Record<string, unknown>
): VerdictsSearch {
    const { tab } = search;
    return tab === "disagreements" || tab === "contested" ? { tab } : {};
}
