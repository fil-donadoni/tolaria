// The path-only half of the `check:ui` walk-owed rule (issue #12059): a leaf
// module with no imports, so a caller outside the UI gate (the issue cost
// estimate, reached by the convex tsconfig) never drags `ui-scope`'s closure.
// `ui-scope.ts` re-exports `owedByPath`; the rule lives here once.

export const SHELL_ENTRY_PATH = "src/main.tsx";
export const ROUTER_MODULE_PATH = "src/router.tsx";

const OVERLAY_NAME =
    /(?:dialog|modal|popover|overlay|portal|sheet|drawer|tooltip|dropdown|menu|toast)/i;
const RESPONSIVE_NAME = /(?:viewport|responsive|breakpoint|media-?query)/i;
/** The rule that owes a walk for `path` by its name alone, or `null`. */
export function owedByPath(path: string): string | null {
    if (/\.css$/.test(path)) return "a stylesheet";
    if (path === "index.html") return "the HTML document every route loads";
    if (path.startsWith("public/")) return "a public asset";
    if (path === "src/lib/design-tokens.ts") return "a design-token source";
    if (
        path === SHELL_ENTRY_PATH ||
        path === "src/app-router.tsx" ||
        path === ROUTER_MODULE_PATH ||
        path.startsWith("src/components/chrome/")
    ) {
        return "the app shell / chrome";
    }
    const base = path.slice(path.lastIndexOf("/") + 1);
    if (/layout/i.test(base)) return "a layout component";
    if (path.startsWith("src/components/ui/")) return "a shared UI primitive";
    if (OVERLAY_NAME.test(base))
        return "an overlay / popover / dialog component";
    if (RESPONSIVE_NAME.test(base)) return "a viewport / responsive module";
    return null;
}
