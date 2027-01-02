// The name prompt when its list of names cannot load (issue #15612): the
// player's tab was open across a release, the list was gone, and the only way
// on was to concede.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import CardNameInput from "~/components/board/card-name-input";
import NewVersionBanner from "~/components/ui/new-version-banner";
import { compiledIndexUrl } from "~/lib/catalogue/compiled-shards";
import { resetStaleBuildForTests } from "~/lib/stale-build";

// The client graph: no name is bundled, the prompt has to fetch the list.
vi.mock(
    "@convex/cards/compiledPool",
    () => import("~/lib/catalogue/compiled-pool.browser")
);
vi.mock(
    "@convex/cards/setModules",
    () => import("~/lib/catalogue/set-modules.browser")
);

const OLD = "/assets/index-OLD.js";
const NEW = "/assets/index-NEW.js";
const NAME = "Stale Build Test Card";
const ID = "00000000-0000-4000-8000-000000015612";

const shell = (entry: string) =>
    new Response(
        `<!doctype html><script type="module" src="${entry}"></script>`
    );
const nameList = () =>
    Response.json({
        ids: [ID],
        names: [NAME],
        setCodes: ["tst"],
        lookups: {
            twinNames: {},
            chooseableNames: {},
            backFaceTriggers: {},
        },
    });

/** The server: the build it serves now, and its answer for the name list. */
function serve(entry: string, list: () => Response): void {
    vi.stubGlobal("fetch", (url: string) => {
        if (url === "/") return Promise.resolve(shell(entry));
        if (url === compiledIndexUrl) return Promise.resolve(list());
        return Promise.reject(new Error(`unexpected fetch: ${url}`));
    });
}

const onSubmit = vi.fn();

function renderPrompt(): void {
    render(
        <>
            <NewVersionBanner />
            <CardNameInput disabled={false} onSubmit={onSubmit} />
        </>
    );
}

beforeEach(() => {
    resetStaleBuildForTests();
    onSubmit.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
    document.head.innerHTML = `<script type="application/json" src="${OLD}"></script>`;
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.head.innerHTML = "";
});

// Order matters: the last test makes the names resident for this file's graph.
it("offers a reload when a release took the list of names away", async () => {
    serve(NEW, () => shell(NEW));
    renderPrompt();
    expect(await screen.findByText(/Card names failed to load/)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Reload" })).toBeTruthy();
});

it("loads the names on Retry when the same build failed once", async () => {
    let up = false;
    serve(OLD, () => (up ? nameList() : new Response("", { status: 503 })));
    renderPrompt();
    const retry = await screen.findByRole("button", { name: "Retry" });

    up = true;
    fireEvent.click(retry);
    const input = screen.getByLabelText<HTMLInputElement>("Card name");
    await waitFor(() => expect(input.disabled).toBe(false));
    fireEvent.change(input, { target: { value: NAME.toLowerCase() } });
    fireEvent.click(screen.getByRole("button", { name: "Name it" }));
    expect(onSubmit).toHaveBeenCalledWith(NAME);
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
});
