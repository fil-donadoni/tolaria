// A tab open across a release (issue #15646): a build file that fails to load
// asks the server which build it serves, and only another build is a notice.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
    CHECK_COOLDOWN_MS,
    dismissNewerBuild,
    hasNewerBuild,
    noteBuildFileFailure,
    resetStaleBuildForTests,
    watchPreloadErrors,
} from "../stale-build";
import { resampleFace, type ResampleWorker } from "../faceBitmaps";
import { loadFullCatalogue } from "../fullCatalogue";
import { fetchJsonAsset } from "../fetchJsonAsset";
import { receiveWorkerError } from "../diagnostics/handled-errors";
import { WORKER_ERROR } from "../diagnostics/worker-errors";

const shell = (entry: string) =>
    `<!doctype html><html><head><script type="module" crossorigin src="${entry}"></script></head></html>`;
const OLD = "/assets/index-OLD11111.js";
const NEW = "/assets/index-NEW22222.js";

const served = vi.fn<typeof fetch>();

/** What the server answers for the app shell. */
function serve(body: string, status = 200): void {
    served.mockImplementation(() =>
        Promise.resolve(new Response(body, { status }))
    );
}

/** The entry script of the build this tab runs. A data type, so happy-dom does
 *  not try to fetch it. */
function runBuild(entry: string): void {
    document.head.innerHTML = `<script type="application/json" src="${entry}"></script>`;
}

beforeEach(() => {
    resetStaleBuildForTests();
    served.mockReset();
    vi.stubGlobal("fetch", served);
    runBuild(OLD);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.head.innerHTML = "";
});

describe("noteBuildFileFailure", () => {
    it("reports a newer build when the served shell runs another entry", async () => {
        serve(shell(NEW));
        await noteBuildFileFailure();
        expect(hasNewerBuild()).toBe(true);
        expect(served).toHaveBeenCalledWith("/", { cache: "no-store" });
    });

    it("says nothing while the server still serves this build", async () => {
        serve(shell(OLD));
        await noteBuildFileFailure();
        expect(hasNewerBuild()).toBe(false);
    });

    it("says nothing when the server cannot be reached or answers an error page", async () => {
        served.mockRejectedValue(new TypeError("Failed to fetch"));
        await noteBuildFileFailure();
        expect(hasNewerBuild()).toBe(false);

        resetStaleBuildForTests();
        serve(shell(NEW), 503);
        await noteBuildFileFailure();
        expect(hasNewerBuild()).toBe(false);

        resetStaleBuildForTests();
        serve("<!doctype html><p>Captive portal</p>");
        await noteBuildFileFailure();
        expect(hasNewerBuild()).toBe(false);
    });

    it("never asks under the dev server, whose entry is a source module", async () => {
        runBuild("/src/main.tsx");
        serve(shell(NEW));
        await noteBuildFileFailure();
        expect(served).not.toHaveBeenCalled();
    });

    it("asks once for a burst of failures, and again after the cooldown", async () => {
        vi.useFakeTimers();
        serve(shell(OLD));
        await Promise.all([noteBuildFileFailure(), noteBuildFileFailure()]);
        await noteBuildFileFailure();
        expect(served).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(CHECK_COOLDOWN_MS);
        serve(shell(NEW));
        await noteBuildFileFailure();
        expect(hasNewerBuild()).toBe(true);
    });

    it("comes back after a dismissal when another file fails", async () => {
        vi.useFakeTimers();
        serve(shell(NEW));
        await noteBuildFileFailure();
        dismissNewerBuild();
        expect(hasNewerBuild()).toBe(false);
        vi.advanceTimersByTime(CHECK_COOLDOWN_MS);
        await noteBuildFileFailure();
        expect(hasNewerBuild()).toBe(true);
    });
});

describe("who notes a failure", () => {
    it("a chunk import the page could not load", async () => {
        serve(shell(NEW));
        const stop = watchPreloadErrors();
        window.dispatchEvent(new Event("vite:preloadError"));
        await vi.waitFor(() => expect(hasNewerBuild()).toBe(true));
        stop();
    });

    it("an error the Brain worker posted", async () => {
        serve(shell(NEW));
        receiveWorkerError({
            kind: WORKER_ERROR,
            cause: new TypeError("Failed to fetch dynamically imported module"),
            source: "brain-prime",
        });
        await vi.waitFor(() => expect(hasNewerBuild()).toBe(true));
    });

    it("a JSON asset answered with the app shell", async () => {
        serve(shell(NEW));
        await expect(
            fetchJsonAsset("/assets/shard-x.json", "compiled shard")
        ).rejects.toThrow();
        await vi.waitFor(() => expect(hasNewerBuild()).toBe(true));
    });
});

describe("who notes a failure: the other build files", () => {
    it("the Full Catalogue", async () => {
        serve(shell(NEW));
        await expect(loadFullCatalogue()).rejects.toThrow();
        await vi.waitFor(() => expect(hasNewerBuild()).toBe(true));
    });

    it("the face Worker's script", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        serve(shell(NEW));
        const worker: ResampleWorker = {
            postMessage: () => worker.onerror?.({}),
            onmessage: null,
            onerror: null,
            terminate: () => {},
        };
        await resampleFace("https://art.test/a.jpg", 10, 10, () => worker);
        await vi.waitFor(() => expect(hasNewerBuild()).toBe(true));
    });
});

describe("vercel.json", () => {
    it("the SPA rewrite answers every app route and no asset", () => {
        const { rewrites } = JSON.parse(
            readFileSync(
                path.resolve(__dirname, "../../../vercel.json"),
                "utf8"
            )
        ) as { rewrites: { source: string; destination: string }[] };
        const spa = rewrites.filter((r) => r.destination === "/index.html");
        expect(spa).toHaveLength(1);
        const matches = (url: string) =>
            new RegExp(`^${spa[0].source}$`).test(url);
        for (const route of ["/", "/game", "/decks/a-b", "/limited/x/draft"]) {
            expect(matches(route), route).toBe(true);
        }
        expect(matches("/assets/card-set-lea-GONE0000.js")).toBe(false);
    });
});
