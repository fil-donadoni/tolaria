import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Avatar } from "@convex/lib/avatar";
import { Panel, PanelHeader, PanelBody } from "~/components/ui/panel";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import AvatarArtResults from "~/components/avatar/avatar-art-results";
import AvatarCropEditor from "~/components/avatar/avatar-crop-editor";
import PlayerAvatar from "~/components/avatar/player-avatar";
import { useCurrentUser } from "~/hooks/useCurrentUser";

/**
 * Avatar Settings section (PRD #11670, issue #11678): pick the art of any
 * card, frame it in the circle, save. The stored value is a print reference
 * plus the crop — no upload. It shows on the header, on the seat and on the
 * opponent's view of that seat.
 */
export default function SettingsAvatarSection() {
    const user = useCurrentUser();
    const setAvatar = useMutation(api.users.setAvatar);
    const clearAvatar = useMutation(api.users.clearAvatar);
    const [query, setQuery] = useState("");
    const [draft, setDraft] = useState<Avatar | null>(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (!user) return null;
    const saved = user.avatar ?? null;

    const run = async (write: () => Promise<unknown>) => {
        setPending(true);
        setError(null);
        try {
            await write();
            setDraft(null);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to save avatar"
            );
        } finally {
            setPending(false);
        }
    };

    return (
        <Panel>
            <PanelHeader
                title="Avatar"
                subtitle="Pick the art of any card for your portrait, then frame it. Shown in the header, on your seat and to your opponent."
            />
            <PanelBody>
                <div className="flex flex-col gap-4">
                    <div className="flex items-center gap-4">
                        <div
                            data-avatar-saved
                            className="relative flex size-16 shrink-0 items-center justify-center rounded-round border-2 border-accent bg-surface-elevated text-xl font-bold text-parchment"
                        >
                            <PlayerAvatar
                                avatar={saved}
                                initial={user.nickname.charAt(0).toUpperCase()}
                            />
                        </div>
                        {saved && (
                            <Button
                                variant="ghost"
                                disabled={pending}
                                onClick={() => void run(() => clearAvatar({}))}
                            >
                                Remove avatar
                            </Button>
                        )}
                    </div>
                    {draft ? (
                        <>
                            <AvatarCropEditor
                                avatar={draft}
                                onChange={setDraft}
                            />
                            <div className="flex gap-2">
                                <Button
                                    disabled={pending}
                                    onClick={() =>
                                        void run(() =>
                                            setAvatar({ avatar: draft })
                                        )
                                    }
                                >
                                    Save avatar
                                </Button>
                                <Button
                                    variant="secondary"
                                    disabled={pending}
                                    onClick={() => setDraft(null)}
                                >
                                    Choose other art
                                </Button>
                            </div>
                        </>
                    ) : (
                        <>
                            <Input
                                aria-label="Search card art"
                                placeholder="Search a card by name"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                            />
                            <AvatarArtResults
                                query={query}
                                onPick={(printId) =>
                                    setDraft({
                                        printId,
                                        x: 0.5,
                                        y: 0.5,
                                        zoom: 1,
                                    })
                                }
                            />
                        </>
                    )}
                    {error && (
                        <p role="alert" className="text-sm text-danger">
                            {error}
                        </p>
                    )}
                </div>
            </PanelBody>
        </Panel>
    );
}
