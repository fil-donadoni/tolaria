/**
 * The shared models `check:ui` walks by specimen + one control page (issue
 * #11640, PRD #11621 § E, ADR 0131 amendment).
 *
 * A page model or catalogue component that most pages render sits in nearly
 * every surface's closure, so the closure rule would walk every importer for a
 * restyle of it. Instead a diff to the module itself walks two surfaces: its
 * SPECIMEN on `/admin/design-system` (the model alone, every variant on
 * screen) and one real CONTROL page (the model in context, under real data).
 * The full walk (`check:ui --all`, by hand) is what sees the other importers.
 *
 * The scoper honours a row only while both surfaces' closures hold the module
 * (`computeUiScope`): a stale row falls back to the closure rule, so it walks
 * more, never less. `ui-scope-shared-models.test.ts` pins every row against
 * the real tree, so a row the closures contradict is red, not silently dead.
 *
 * Only the declared module narrows. A module in its closure (the ambient
 * ground under the page container) is placed by its own importers.
 *
 * A new row: a module under `src/components/ui/`, its specimen surface, and a
 * control page that renders it in a real body — the page a reviewer would
 * open to see the model in context, not one that merely imports it.
 */
import type { SharedModelScope } from "../lib/ui-scope.ts";

/** The design-system census page: every page-model specimen is on it
 *  (`src/routes/design-system/sections-page-model.tsx`). */
const DESIGN_SYSTEM = "design-system";

export const SHARED_MODEL_SCOPE: readonly SharedModelScope[] = [
    // Page model 1 (issue #11635): Settings renders the container and its one
    // header on every walk.
    {
        module: "src/components/ui/page-header.tsx",
        specimen: DESIGN_SYSTEM,
        control: "settings",
    },
    {
        module: "src/components/ui/page-container.tsx",
        specimen: DESIGN_SYSTEM,
        control: "settings",
    },
    // Page model 5 (issue #11635): the three states. A real page shows a state
    // only when its data is empty, loading or failed, so the specimen carries
    // the form; the control page is the one that renders it in a real body.
    {
        module: "src/components/ui/empty-state.tsx",
        specimen: DESIGN_SYSTEM,
        control: "limited-list",
    },
    {
        module: "src/components/ui/loading-state.tsx",
        specimen: DESIGN_SYSTEM,
        control: "limited-deck-archive",
    },
    {
        module: "src/components/ui/error-state.tsx",
        specimen: DESIGN_SYSTEM,
        control: "deck-builder",
    },
];
