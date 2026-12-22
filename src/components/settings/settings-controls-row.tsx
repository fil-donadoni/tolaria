import { useEffect } from "react";
import { Button } from "~/components/ui/button";
import { Keycap } from "~/components/ui/keycap";
import { keyFromEvent, type Hotkey } from "~/lib/hotkeys";

type BindableKey = NonNullable<ReturnType<typeof keyFromEvent>>;

/**
 * One action in Settings → Controls (issue #7426): its label and the key it is
 * bound to. Click, then press the new key; Escape cancels. While capturing it
 * swallows the keystroke in the capture phase, so the board's own handlers
 * (and the browser) never see the key being bound.
 */
export default function SettingsControlsRow({
    label,
    hotkey,
    capturing,
    disabled,
    onStart,
    onKey,
    onCancel,
}: {
    label: string;
    /** The action's CURRENT binding (default or remap). */
    hotkey: Hotkey;
    capturing: boolean;
    disabled: boolean;
    onStart: () => void;
    onKey: (key: BindableKey) => void;
    onCancel: () => void;
}) {
    useEffect(() => {
        if (!capturing) return;
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Tab") return;
            e.preventDefault();
            e.stopPropagation();
            if (e.repeat) return;
            if (e.key === "Escape") {
                onCancel();
                return;
            }
            const key = keyFromEvent(e);
            if (key) onKey(key);
        }
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [capturing, onKey, onCancel]);

    return (
        <div
            className="flex items-center justify-between gap-3"
            data-hotkey-action={label}
        >
            <span className="text-sm">{label}</span>
            <Button
                type="button"
                variant="secondary"
                aria-label={`Change key for ${label}`}
                disabled={disabled}
                onClick={capturing ? onCancel : onStart}
                className="min-w-24"
            >
                {capturing ? "Press a key…" : <Keycap hotkey={hotkey} />}
            </Button>
        </div>
    );
}
