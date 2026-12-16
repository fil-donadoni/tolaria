import { useState } from "react";
import type { Avatar } from "@convex/lib/avatar";
import { avatarImageRect } from "~/lib/avatar-crop";
import { ART_CROP_H, ART_CROP_W, getArtCropImageUrl } from "~/lib/imageUrls";

/** A player's portrait (PRD #11670, issue #11678): the chosen card art, cropped
 *  by the stored centre and zoom, filling its nearest `relative` parent — or,
 *  with none set (or art that fails to load), the nickname's initial.
 *
 *  It draws its own clip, so a parent that carries an outside badge need not
 *  clip itself. Decorative: the name is always written beside it.
 *  `scrim` darkens the art under text drawn over it (a life total). */
export default function PlayerAvatar({
    avatar,
    initial,
    scrim = false,
}: {
    avatar: Avatar | null | undefined;
    initial: string;
    scrim?: boolean;
}) {
    const [failed, setFailed] = useState<string | null>(null);
    if (!avatar || failed === avatar.printId) {
        return <span aria-hidden>{initial}</span>;
    }
    const rect = avatarImageRect(avatar, ART_CROP_W, ART_CROP_H);
    return (
        <span
            aria-hidden
            data-player-avatar
            className="absolute inset-0 overflow-hidden rounded-round"
        >
            <img
                src={getArtCropImageUrl(avatar.printId)}
                alt=""
                draggable={false}
                onError={() => setFailed(avatar.printId)}
                className="absolute max-w-none select-none"
                style={{
                    left: `${rect.left}%`,
                    top: `${rect.top}%`,
                    width: `${rect.width}%`,
                    height: `${rect.height}%`,
                }}
            />
            {scrim && <span className="absolute inset-0 bg-black/55" />}
        </span>
    );
}
