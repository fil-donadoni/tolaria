import type { Avatar } from "@convex/lib/avatar";
import { AVATAR_ZOOM_MAX, AVATAR_ZOOM_MIN } from "@convex/lib/avatar";
import { Slider } from "~/components/ui/slider";
import PlayerAvatar from "./player-avatar";

const STEP = 0.01;

function one(value: number | readonly number[]): number {
    return typeof value === "number" ? value : (value[0] ?? 0);
}

/** The crop step of the avatar picker (issue #11678): a circle previewing
 *  the art exactly as every seat will draw it, with the centre (across, down)
 *  and zoom as sliders. */
export default function AvatarCropEditor({
    avatar,
    onChange,
}: {
    avatar: Avatar;
    onChange: (next: Avatar) => void;
}) {
    const field = (
        key: "x" | "y" | "zoom",
        label: string,
        min: number,
        max: number
    ) => (
        <div className="flex flex-col gap-1 text-sm text-text-muted">
            {label}
            <Slider
                aria-label={label}
                min={min}
                max={max}
                step={STEP}
                value={avatar[key]}
                onValueChange={(v) => onChange({ ...avatar, [key]: one(v) })}
            />
        </div>
    );
    return (
        <div className="flex flex-wrap items-center gap-6">
            <div
                data-avatar-crop-preview
                className="relative size-32 shrink-0 rounded-round border-2 border-accent bg-surface-elevated"
            >
                <PlayerAvatar avatar={avatar} initial="" />
            </div>
            <div className="flex min-w-48 flex-1 flex-col gap-3">
                {field("x", "Centre across", 0, 1)}
                {field("y", "Centre down", 0, 1)}
                {field("zoom", "Zoom", AVATAR_ZOOM_MIN, AVATAR_ZOOM_MAX)}
            </div>
        </div>
    );
}
