// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Command, CommandInput } from "@/components/ui/command";

const h = vi.hoisted(() => ({
    state: {
        entries: [] as unknown[],
        idle: false,
        loading: false,
        error: null as string | null,
    },
}));

vi.mock("~/components/lobby/deck-builder/useCardSearch", () => ({
    DEFAULT_FILTERS: {},
    MIN_TEXT_QUERY_LENGTH: 3,
    useCardSearch: () => h.state,
}));

import CardSearchPreview from "../card-search-preview";

const ENTRY = {
    cardId: "a",
    name: "Alpha",
    supertypes: [],
    types: ["Creature"],
    subtypes: [],
};

function expectControlsResolve() {
    const { container } = render(
        <Command>
            <CommandInput />
            <CardSearchPreview
                query="abc"
                onSearch={vi.fn()}
                onPick={vi.fn()}
            />
        </Command>
    );
    const input = container.querySelector("input");
    const id = input?.getAttribute("aria-controls");
    expect(id).toBeTruthy();
    const list = container.querySelector(`[id="${id}"]`);
    expect(list).not.toBeNull();
    // A listbox may hold only options and groups (axe aria-required-children):
    // any text outside its options is a state message in the wrong place.
    const optionText = Array.from(
        list?.querySelectorAll('[role="option"]') ?? []
    )
        .map((o) => o.textContent)
        .join("");
    expect(list?.textContent).toBe(optionText);
    expect(list?.querySelector('[role="status"]')).toBeNull();
}

afterEach(cleanup);

describe("CardSearchPreview: the input's aria-controls resolves (issue #12459)", () => {
    const cases: [string, Partial<typeof h.state>][] = [
        ["idle", { idle: true }],
        ["loading", { loading: true }],
        ["error", { error: "boom" }],
        ["no match", {}],
        ["rows", { entries: [ENTRY] }],
    ];
    it.each(cases)("%s", (_name, patch) => {
        h.state = {
            entries: [],
            idle: false,
            loading: false,
            error: null,
            ...patch,
        };
        expectControlsResolve();
    });
});
