/**
 * A route entry that is staff-only tooling (ADR 0131 amendment, issue #5075):
 * a page of the admin layout, except the design-system page — which lives
 * outside `src/routes/admin/` and stays walked, since its specimen rows are how
 * in-game dialogs and pickers are measured — plus `/admin/draft-lab`, mounted
 * under the same layout from a top-level route module. The layout module
 * itself frames the design-system page too, so it is not staff-only.
 *
 * Its own module so both the scope (`ui-scope.ts`) and the router-edit rules
 * (`ui-route-registration-edits.ts`, which `ui-scope.ts` imports) read it.
 */
export function isStaffOnlyRouteEntry(path: string): boolean {
    return (
        /^src\/routes\/admin\/(?!admin-layout\.)[^/]+\.route\.tsx$/.test(
            path
        ) || path === "src/routes/draft-lab.route.tsx"
    );
}
