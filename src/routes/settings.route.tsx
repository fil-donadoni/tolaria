// /settings (issue #2595, PRD #2405 slice 16/16, ADR 0101) — the single
// surface for the app's per-user knobs: density, motion, the board pod's
// phase stops, the battlefield grouping, and the card-preview Oracle/Printed
// default. Each concern is its own Panel section (`src/components/settings/`);
// this route is layout only, through the page model (`PageContainer`, issue
// #11635): ground, width, padding and the one header come from there.
import PageContainer from "@/components/ui/page-container";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import SettingsAvatarSection from "@/components/settings/settings-avatar-section";
import SettingsAutoOrderSection from "@/components/settings/settings-auto-order-section";
import SettingsBoardSection from "@/components/settings/settings-board-section";
import SettingsControlsSection from "@/components/settings/settings-controls-section";
import SettingsDensitySection from "@/components/settings/settings-density-section";
import SettingsMotionSection from "@/components/settings/settings-motion-section";
import SettingsPhaseStopsSection from "@/components/settings/settings-phase-stops-section";
import SettingsPreviewSection from "@/components/settings/settings-preview-section";

export default function SettingsRoute() {
    useDocumentTitle("Settings");
    return (
        <PageContainer
            width="narrow"
            title="Settings"
            subtitle="How the app looks and plays."
        >
            <SettingsAvatarSection />
            <SettingsDensitySection />
            <SettingsMotionSection />
            <SettingsPhaseStopsSection />
            <SettingsBoardSection />
            <SettingsAutoOrderSection />
            <SettingsControlsSection />
            <SettingsPreviewSection />
        </PageContainer>
    );
}
