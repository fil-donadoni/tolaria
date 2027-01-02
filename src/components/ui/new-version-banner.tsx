import { useSyncExternalStore } from "react";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { CloseButton } from "@/components/ui/close-button";
import {
    dismissNewerBuild,
    hasNewerBuild,
    subscribeNewerBuild,
} from "~/lib/stale-build";

/**
 * "A new version is out" (issue #15646): this tab was open across a release
 * and a file of its build is gone (`~/lib/stale-build`). Mounted once at the
 * router root, like `OfflineBanner`. The player reloads, never the page: a
 * game is saved on the server, but a choice in progress is not.
 */
export default function NewVersionBanner() {
    const newer = useSyncExternalStore(subscribeNewerBuild, hasNewerBuild);
    if (!newer) return null;

    return (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-modal flex justify-center px-4 pt-[max(env(safe-area-inset-top),0.5rem)]">
            <Banner
                tone="prominent"
                role="status"
                aria-live="polite"
                className="pointer-events-auto w-full max-w-md items-center"
            >
                <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1">
                        Tolaria has a new version. Reload to keep playing.
                    </span>
                    <Button
                        size="small"
                        onClick={() => window.location.reload()}
                    >
                        Reload
                    </Button>
                    <CloseButton
                        aria-label="Dismiss"
                        onClick={dismissNewerBuild}
                    />
                </div>
            </Banner>
        </div>
    );
}
