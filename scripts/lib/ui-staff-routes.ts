/**
 * A route entry that is staff-only tooling (ADR 0131 amendment, issue #5075):
 * a page of the admin layout, except the design-system page — which lives
 * outside `src/routes/admin/` and stays walked, since its specimen rows are how
 * in-game dialogs and pickers are measured — plus `/admin/draft-lab`, mounted
 * under the same layout from a top-level route module. The layout module
 * itself frames the design-system page too, so it is not staff-only.
 *
 * Read by the UI census (`ui-census.ts`), which exempts staff-only routes.
 */
export function isStaffOnlyRouteEntry(path: string): boolean {
    return (
        /^src\/routes\/admin\/(?!admin-layout\.)[^/]+\.route\.tsx$/.test(
            path
        ) || path === "src/routes/draft-lab.route.tsx"
    );
}

/** The module that mounts every route. A surface entry must be one of its
 *  imports (`ui-gate-surface-entries.test.ts`). */
export const ROUTER_MODULE = "src/router.tsx";

/** `src/routes/**\/*.route.tsx` — the naming the router's route modules carry. */
export function isRouteModulePath(path: string): boolean {
    return /^src\/routes\/(?:[^/]+\/)*[^/]+\.route\.tsx$/.test(path);
}
