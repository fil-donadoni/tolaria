import { useState } from "react";
import { Switch } from "~/components/ui/switch";
import { Panel, PanelHeader, PanelBody } from "~/components/ui/panel";
import SettingsOptionGroup from "./settings-option-group";
import { useUserPreferences } from "~/hooks/useUserPreferences";
import {
    MOTION_PREFERENCE_OPTIONS,
    type MotionPreference,
} from "~/lib/user-preferences";

/**
 * Motion Settings section (issue #2595, ADR 0101 §2). "System" leaves the
 * `@media (prefers-reduced-motion: reduce)` query in `src/index.css` in
 * charge; "Reduced" forces the same collapsed durations regardless of what
 * the OS reports (`[data-motion="reduced"]`, same file). JS-driven animation
 * asks `useMotionAllowed` (issue #11672), the same two conditions.
 */
export default function SettingsMotionSection() {
    const { motion, setMotion, effects, setEffects, isLoading } =
        useUserPreferences();
    const [pending, setPending] = useState(false);

    function handleChange(next: MotionPreference) {
        setPending(true);
        void setMotion(next).finally(() => setPending(false));
    }

    function handleEffects(on: boolean) {
        setPending(true);
        void setEffects(on ? "on" : "off").finally(() => setPending(false));
    }

    return (
        <Panel>
            <PanelHeader
                title="Motion"
                subtitle="Reduced switches off every animation and transition — card flights, glows, fades, counters; changes still happen, instantly. Fast halves the duration of interface transitions and glows. Reduced applies when you choose it or your OS asks for reduced motion."
            />
            <PanelBody>
                <SettingsOptionGroup
                    legend="Motion"
                    legendVisible={false}
                    options={MOTION_PREFERENCE_OPTIONS}
                    value={motion}
                    onChange={handleChange}
                    disabled={isLoading || pending}
                />
                <label className="mt-4 flex items-center gap-3 text-sm">
                    <Switch
                        checked={effects === "on"}
                        onCheckedChange={handleEffects}
                        disabled={isLoading || pending}
                    />
                    <span>
                        <span className="block font-medium">
                            Visual effects
                        </span>
                        <span className="block text-text-muted">
                            Card tilt and arrival glow. Off keeps every
                            state-bearing animation.
                        </span>
                    </span>
                </label>
            </PanelBody>
        </Panel>
    );
}
