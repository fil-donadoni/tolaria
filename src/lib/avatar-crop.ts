// Crop maths for the profile avatar (PRD #11670, issue #11678). Pure: the
// picker's live preview and every rendered avatar place the art through this
// one function, so what the player framed is what the opponent sees.

import {
    AVATAR_ZOOM_MAX,
    AVATAR_ZOOM_MIN,
    type Avatar,
} from "@convex/lib/avatar";

export type AvatarCrop = Pick<Avatar, "x" | "y" | "zoom">;

/** The art's box inside the circle, in percent of the circle's diameter. */
export type AvatarImageRect = {
    left: number;
    top: number;
    width: number;
    height: number;
};

function clamp(n: number, min: number, max: number, fallback: number): number {
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

/** Pulls a crop into range; a non-finite field falls back to its neutral
 *  value (centre, zoom 1). */
export function clampAvatarCrop(crop: AvatarCrop): AvatarCrop {
    return {
        x: clamp(crop.x, 0, 1, 0.5),
        y: clamp(crop.y, 0, 1, 0.5),
        zoom: clamp(crop.zoom, AVATAR_ZOOM_MIN, AVATAR_ZOOM_MAX, 1),
    };
}

/** Where to draw an `imgW`×`imgH` image so the crop's point sits at the
 *  circle's centre. Zoom 1 fits the image's SHORT side to the circle; the box
 *  is then shifted by the centre and clamped so it always covers the circle —
 *  a crop can never show an empty edge. */
export function avatarImageRect(
    crop: AvatarCrop,
    imgW: number,
    imgH: number
): AvatarImageRect {
    const { x, y, zoom } = clampAvatarCrop(crop);
    const short = Math.min(imgW, imgH);
    const width = (imgW / short) * zoom * 100;
    const height = (imgH / short) * zoom * 100;
    return {
        width,
        height,
        left: Math.min(0, Math.max(100 - width, 50 - x * width)),
        top: Math.min(0, Math.max(100 - height, 50 - y * height)),
    };
}
