// /design-system — the living design-system census (phase 3). Every macro and
// micro element of the Tolaria UI: tokens with live WCAG ratios, chrome,
// component variants, and the phase-3 unification map. PERMANENT — unlike
// /prototype/* spikes this page is kept and evolves with the system.
import AmbientPageGround from "@/components/ui/ambient-page-ground";
import SurfaceReadyMarker from "@/components/ui/surface-ready-marker";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import TraceBench from "@/components/debug/trace-prototype/trace-bench";
import { FoundationsSections } from "./design-system/sections-foundations";
import { ButtonsSection } from "./design-system/sections-buttons";
import { BannersSection } from "./design-system/sections-banners";
import { PanelsDialogsSections } from "./design-system/sections-panels-dialogs";
import { ChipsSections } from "./design-system/sections-chips";
import { BoardDeadSections } from "./design-system/sections-board-dead";
import { V3Sections } from "./design-system/sections-v3";
import { IdentityV4Sections } from "./design-system/sections-identity-v4";
import { BoardDialogsSection } from "./design-system/sections-board-dialogs";
import { OverlaysSection } from "./design-system/sections-overlays";
import { CastPickersSection } from "./design-system/sections-cast-pickers";
import { CardTilesSection } from "./design-system/sections-card-tiles";
import { DeckTileSection } from "./design-system/sections-deck-tile";
import { FormControlsSection } from "./design-system/sections-form-controls";
import { MenusLoadingSection } from "./design-system/sections-menus-loading";
import { PageModelSection } from "./design-system/sections-page-model";

const TOC: Array<[string, string]> = [
    ["palette", "01 Palette & contrast"],
    ["signal-hues", "02 Signal hues"],
    ["typography", "03 Typography"],
    ["scales", "04 Radius · scrim · z"],
    ["catalogue-scale", "04b Catalogue scale"],
    ["buttons", "05 Buttons"],
    ["banners", "06 Banners"],
    ["panels", "07 Panel & atoms"],
    ["dialogs", "08 Modal languages"],
    ["chips", "10 Chips & rings"],
    ["board-chrome", "11 Board chrome"],
    ["dead-layer", "12 Dead layer"],
    ["application-map", "13 Application map"],
    ["v3-tokens", "14 Design system v3"],
    ["identity-v4", "15 Identity v4"],
    ["board-dialogs", "16 Board dialogs"],
    ["overlays", "17 Cross-cutting overlays"],
    ["cast-pickers", "18 Cast pickers"],
    ["deck-tile", "19 Deck tile"],
    ["form-controls", "20 Form controls"],
    ["menus-loading", "21 Menus, confirm, badge, loading"],
    ["page-model", "22 Page model"],
    ["card-tiles", "23 Card tiles"],
];

export default function DesignSystemRoute() {
    useDocumentTitle("Design System");
    // PROTOTYPE (throwaway, issue #15005): `?trace=all|A|B|C`.
    if (new URLSearchParams(window.location.search).has("trace"))
        return <TraceBench />;
    return (
        <div className="relative flex-1 bg-surface-base text-text">
            <SurfaceReadyMarker />
            <AmbientPageGround />
            <div className="relative z-10 mx-auto max-w-6xl px-4 py-10 sm:px-8">
                <header>
                    <p className="text-label">reference — identity v4</p>
                    <h1 className="heading-panel mt-1 text-left text-3xl">
                        Design system census
                    </h1>
                    <span className="panel-rule mt-3 block h-px w-full" />
                    <p className="mt-3 max-w-3xl text-sm text-text-muted">
                        Every element of the Tolaria UI, wearing identity v4
                        (ADR 0103): the retired recipes (
                        <span className="rounded-sm bg-surface-elevated px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-text-muted uppercase">
                            now
                        </span>
                        ) vs the unified phase-3 variant (
                        <span className="rounded-sm bg-accent-soft/50 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-accent-strong uppercase">
                            next
                        </span>
                        ). Contrast ratios computed live (WCAG). Source:
                        docs/superpowers/specs/2026-07-20-ui-ux-revamp-design.md.
                        This page is permanent — update it when the system
                        changes.
                    </p>
                    <nav className="mt-4 flex flex-wrap gap-x-4 gap-y-1">
                        {TOC.map(([id, label]) => (
                            <a
                                key={id}
                                href={`#${id}`}
                                className="text-xs text-accent-strong underline-offset-4 hover:underline"
                            >
                                {label}
                            </a>
                        ))}
                    </nav>
                </header>

                <main className="mt-10 flex flex-col gap-14">
                    <FoundationsSections />
                    <ButtonsSection />
                    <BannersSection />
                    <PanelsDialogsSections />
                    <ChipsSections />
                    <BoardDeadSections />
                    <V3Sections />
                    <IdentityV4Sections />
                    <BoardDialogsSection />
                    <OverlaysSection />
                    <CastPickersSection />
                    <DeckTileSection />
                    <FormControlsSection />
                    <MenusLoadingSection />
                    <PageModelSection />
                    <CardTilesSection />
                </main>
            </div>
        </div>
    );
}
