// Vite's preload helper in a Worker (issue #15646): a failed chunk import must
// reject with its own error, not with `window is not defined`.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Rolldown } from "vite";
import {
    patchPreloadHelper,
    workerSafePreload,
} from "../lib/vite-worker-safe-preload";

let root: string;

beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), "worker-safe-preload-"));
    writeFileSync(path.join(root, "lazy.js"), "export const x = 1;");
    writeFileSync(
        path.join(root, "entry.js"),
        "export const load = () => import('./lazy.js');"
    );
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("workerSafePreload", () => {
    it("builds a helper that raises vite:preloadError without reading `window`", async () => {
        const result = (await build({
            root,
            configFile: false,
            logLevel: "silent",
            plugins: [workerSafePreload()],
            build: {
                write: false,
                minify: false,
                rollupOptions: {
                    input: path.join(root, "entry.js"),
                    preserveEntrySignatures: "strict",
                },
            },
        })) as Rolldown.RolldownOutput;
        const code = result.output
            .map((file) => (file.type === "chunk" ? file.code : ""))
            .join("\n");
        expect(code).toContain("vite:preloadError");
        expect(code).toContain("globalThis.dispatchEvent(");
        expect(code).not.toContain("window.dispatchEvent(");
    });

    it("refuses a helper it does not recognise", () => {
        expect(() =>
            patchPreloadHelper("export const __vitePreload = 1;")
        ).toThrow(/preload helper/);
    });
});
