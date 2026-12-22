import { useState } from "react";
import { Panel, PanelHeader, PanelBody } from "~/components/ui/panel";
import { Button } from "~/components/ui/button";
import { useUserPreferences } from "~/hooks/useUserPreferences";
import {
    HOTKEYS,
    REMAPPABLE_HOTKEYS,
    bindHotkey,
    resolveHotkey,
    type RemappableHotkeyId,
} from "~/lib/hotkeys";
import SettingsControlsRow from "./settings-controls-row";

/**
 * Controls Settings section (issue #7426): remap the board hotkeys. One row
 * per remappable action (`REMAPPABLE_HOTKEYS`); a key another action on the
 * same surface already holds is refused inline. Saved per user through
 * `userSettings.hotkeys` — only the deviations from the defaults.
 */
export default function SettingsControlsSection() {
    const { hotkeys, setHotkeys, isLoading } = useUserPreferences();
    const [capturing, setCapturing] = useState<RemappableHotkeyId | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, setPending] = useState(false);

    function save(next: typeof hotkeys) {
        setPending(true);
        void setHotkeys(next).finally(() => setPending(false));
    }

    function handleKey(
        id: RemappableHotkeyId,
        key: Parameters<typeof bindHotkey>[2]
    ) {
        const bound = bindHotkey(hotkeys, id, key);
        if (!bound.ok) {
            setError(
                `${key} is already "${HOTKEYS[bound.conflict].label}". Pick another key.`
            );
            return;
        }
        setError(null);
        setCapturing(null);
        save(bound.overrides);
    }

    function stopCapture() {
        setCapturing(null);
        setError(null);
    }

    return (
        <Panel>
            <PanelHeader
                title="Controls"
                subtitle="Click a key, then press its replacement. Escape cancels."
            />
            <PanelBody>
                <div className="flex flex-col gap-2">
                    {REMAPPABLE_HOTKEYS.map((id) => (
                        <SettingsControlsRow
                            key={id}
                            label={HOTKEYS[id].label}
                            hotkey={resolveHotkey(id, hotkeys)}
                            capturing={capturing === id}
                            disabled={isLoading || pending}
                            onStart={() => {
                                setError(null);
                                setCapturing(id);
                            }}
                            onKey={(key) => handleKey(id, key)}
                            onCancel={stopCapture}
                        />
                    ))}
                </div>
                {error && (
                    <p role="alert" className="mt-2 text-sm text-danger-strong">
                        {error}
                    </p>
                )}
                <div className="mt-3">
                    <Button
                        variant="ghost"
                        disabled={
                            isLoading ||
                            pending ||
                            Object.keys(hotkeys).length === 0
                        }
                        onClick={() => {
                            stopCapture();
                            save({});
                        }}
                    >
                        Reset to defaults
                    </Button>
                </div>
            </PanelBody>
        </Panel>
    );
}
