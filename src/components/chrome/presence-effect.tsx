import { useEffect, useRef } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { SEEN_THROTTLE_MS } from "@convex/lib/userActivity";
import { useSurfaceClass } from "~/hooks/useSurfaceClass";

/**
 * Renders nothing. Tells the server the signed-in app is open (issue #15571):
 * at mount, every `SEEN_THROTTLE_MS` while the page is visible, and when it
 * comes back into view after longer than that. A hidden tab says nothing, so
 * a forgotten one is not a visit. Mounted once at the router root, inside
 * `<AuthGate>`.
 */
export default function PresenceEffect() {
    const markSeen = useMutation(api.adminUsers.markSeen);
    const phone = useSurfaceClass() === "phone";
    const device = phone ? "phone" : "desktop";
    const lastSent = useRef(0);

    useEffect(() => {
        const send = () => {
            if (document.visibilityState !== "visible") return;
            // The timer may fire a few milliseconds early.
            if (Date.now() - lastSent.current < SEEN_THROTTLE_MS - 1000) return;
            lastSent.current = Date.now();
            // Nothing the player does depends on it.
            void markSeen({ device }).catch(() => undefined);
        };
        send();
        const timer = setInterval(send, SEEN_THROTTLE_MS);
        document.addEventListener("visibilitychange", send);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", send);
        };
    }, [markSeen, device]);

    return null;
}
