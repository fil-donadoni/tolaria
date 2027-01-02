// A Brain or judge Worker whose SCRIPT a release took away (issue #15646): the
// page asks which build the server runs, so the player is told to reload.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PublicGameState } from "@convex/gameProjections";
import { hasNewerBuild, resetStaleBuildForTests } from "~/lib/stale-build";
import { disposeBrain, warmBrain } from "../brain-client";
import { openJudgeBrain } from "../judge-brain";

/** The event a module Worker fires when its script does not load. */
class GoneWorker {
    onmessage: unknown = null;
    onerror: ((e: unknown) => void) | null = null;
    constructor() {
        void Promise.resolve().then(() => this.onerror?.({ type: "error" }));
    }
    postMessage() {}
    terminate() {}
}

beforeEach(() => {
    resetStaleBuildForTests();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("Worker", GoneWorker);
    document.head.innerHTML = `<script type="application/json" src="/assets/index-OLD.js"></script>`;
    vi.stubGlobal("fetch", () =>
        Promise.resolve(
            new Response(
                `<script type="module" src="/assets/index-NEW.js"></script>`
            )
        )
    );
});

afterEach(() => {
    disposeBrain();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.head.innerHTML = "";
});

it("the Brain worker", async () => {
    warmBrain();
    await vi.waitFor(() => expect(hasNewerBuild()).toBe(true));
});

it("the judge worker", async () => {
    const judge = openJudgeBrain(1);
    void judge.consult({
        state: {} as PublicGameState,
        botId: "me",
        iterations: 1,
        seed: 1,
    });
    await vi.waitFor(() => expect(hasNewerBuild()).toBe(true));
    judge.close();
});
