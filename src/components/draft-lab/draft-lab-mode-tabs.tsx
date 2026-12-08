// Synthetic / Replay mode switcher (issue #1613, ADR 0074: "Two modes —
// Synthetic ... Replay"). A mode switch in place, no routing — both modes
// live on the SAME `/draft-lab` route.
import SegmentedControl from "~/components/ui/segmented-control";

export type DraftLabMode = "synthetic" | "replay";

const OPTIONS: readonly { value: DraftLabMode; label: string }[] = [
    { value: "synthetic", label: "Synthetic" },
    { value: "replay", label: "Replay" },
];

export default function DraftLabModeTabs({
    mode,
    onChange,
}: {
    mode: DraftLabMode;
    onChange: (mode: DraftLabMode) => void;
}) {
    return (
        <SegmentedControl
            options={OPTIONS}
            value={mode}
            onChange={onChange}
            ariaLabel="Draft Lab mode"
        />
    );
}
