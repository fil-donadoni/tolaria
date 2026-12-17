import type { ReactNode } from "react";
import { useCurrentUser } from "~/hooks/useCurrentUser";
import { CapabilitiesAccessContext } from "~/hooks/capabilitiesAccessContext";
import { canViewCapabilities } from "@/lib/adminGating";

// Resolves `canViewCapabilities` once for the app shell (issue #13164) so every
// card preview surface reads a boolean from context instead of each running
// the current-user query.
export default function CapabilitiesAccessProvider({
    children,
}: {
    children: ReactNode;
}) {
    const user = useCurrentUser();
    return (
        <CapabilitiesAccessContext.Provider value={canViewCapabilities(user)}>
            {children}
        </CapabilitiesAccessContext.Provider>
    );
}
