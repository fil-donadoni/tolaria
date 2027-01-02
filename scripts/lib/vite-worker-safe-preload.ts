// Vite's preload helper, made to work in a Worker (issue #15646).
//
// Vite wraps every `import()` in one helper. When the import fails it raises
// `vite:preloadError` through `window.dispatchEvent` and rethrows; the Brain
// worker runs the same helper (a chunk of the page's build, issue #5617) and
// has no `window`, so the real error was replaced by `window is not defined`.
// `globalThis` is the same object on the page, and in a Worker an event
// target nobody listens to. The other page-only half of the helper, the
// preload list, is emptied by `workerSafePreloadDependencies`
// (`./vite-brain-worker-chunk`).
import type { Plugin } from "vite";

const PAGE_ONLY = "window.dispatchEvent(";

/** The helper's source with the page-only call replaced; throws when Vite
 *  changed it, so an upgrade fails the build instead of the Bot. */
export function patchPreloadHelper(code: string): string {
    if (!code.includes(PAGE_ONLY)) {
        throw new Error(
            `Vite's preload helper no longer calls ${PAGE_ONLY}…) — review scripts/lib/vite-worker-safe-preload.ts`
        );
    }
    return code.replaceAll(PAGE_ONLY, "globalThis.dispatchEvent(");
}

export function workerSafePreload(): Plugin {
    let patched = false;
    return {
        name: "worker-safe-preload",
        apply: "build",
        buildStart() {
            patched = false;
        },
        transform: {
            filter: { id: /vite\/preload-helper/ },
            handler(code) {
                patched = true;
                return { code: patchPreloadHelper(code), map: null };
            },
        },
        generateBundle() {
            if (!patched) {
                this.error(
                    "Vite's preload helper was not found — review scripts/lib/vite-worker-safe-preload.ts"
                );
            }
        },
    };
}
